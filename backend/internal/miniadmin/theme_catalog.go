package miniadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

var (
	ErrThemeConfig   = errors.New("theme_config_invalid")
	ErrThemeConflict = errors.New("theme_config_changed")
	ErrThemeDisabled = errors.New("theme_disabled")
	ErrThemePrice    = errors.New("theme_price_changed")
)

var roleThemeIDs = []string{
	"role-tanjiro", "role-zenitsu", "role-inosuke", "role-giyu", "role-rengoku", "role-shinobu",
	"role-uzui", "role-mitsuri", "role-muichiro", "role-himejima", "role-sanemi", "role-iguro",
	"role-kokushibo", "role-doma", "role-akaza", "role-nakime", "role-kaigaku",
}

// ThemePrice returns the legacy points price and the WeChat product price.
// Actual points redemptions must use listedThemePrice inside the transaction.
func ThemePrice(id string) (points, fen int) {
	switch {
	case slices.Contains(festivalThemeIDs, id):
		return 10, 10
	case slices.Contains(roleThemeIDs, id):
		return 50, 0
	}
	return 0, 0
}

type ThemeItem struct {
	ID      string `json:"id"`
	Enabled bool   `json:"enabled"`
	Price   int    `json:"price"`
}

type ThemeConfig struct {
	Revision int           `json:"revision"`
	Items    []ThemeItem   `json:"items"`
	Changes  []ThemeChange `json:"changes,omitempty"`
}

type ThemeChange struct {
	Operator string      `json:"operatorId"`
	At       int64       `json:"at"`
	Before   ThemeConfig `json:"before"`
	After    ThemeConfig `json:"after"`
}

// Each publication is one immutable snapshot. The latest revision is the
// live catalog, so the history and the storefront cannot diverge.
const themeCatalogSchema = `
CREATE TABLE IF NOT EXISTS mini_theme_catalog (
 revision INTEGER PRIMARY KEY CHECK(revision>=1), operator_id TEXT NOT NULL,
 created_at INTEGER NOT NULL, items TEXT NOT NULL
);
`

func seedThemeCatalog(tx *sql.Tx) error {
	var items []ThemeItem
	for _, id := range slices.Concat(festivalThemeIDs, roleThemeIDs) {
		price, _ := ThemePrice(id)
		items = append(items, ThemeItem{ID: id, Enabled: true, Price: price})
	}
	data, err := json.Marshal(items)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO mini_theme_catalog(revision,operator_id,created_at,items)
		VALUES(1,'',0,?) ON CONFLICT(revision) DO NOTHING`, string(data))
	return err
}

// Every published list must be a complete permutation within each group.
// New themes cannot be inserted by an old client or by changing an ID.
func validThemeItems(items []ThemeItem) bool {
	if len(items) != len(festivalThemeIDs)+len(roleThemeIDs) {
		return false
	}
	seen := make(map[string]bool, len(items))
	for i, item := range items {
		group := festivalThemeIDs
		if i >= len(festivalThemeIDs) {
			group = roleThemeIDs
		}
		if item.Price < 0 || item.Price > 100000 || seen[item.ID] || !slices.Contains(group, item.ID) {
			return false
		}
		seen[item.ID] = true
	}
	return true
}

func readThemeCatalog(ctx context.Context, db reader, limit int) (ThemeConfig, error) {
	rows, err := db.QueryContext(ctx, `SELECT revision,operator_id,created_at,items
		FROM mini_theme_catalog ORDER BY revision DESC LIMIT ?`, limit)
	if err != nil {
		return ThemeConfig{}, err
	}
	defer rows.Close()
	var cfg ThemeConfig
	var newer ThemeChange
	for rows.Next() {
		var version ThemeConfig
		var operator, data string
		var at int64
		if err := rows.Scan(&version.Revision, &operator, &at, &data); err != nil {
			return ThemeConfig{}, err
		}
		if err := json.Unmarshal([]byte(data), &version.Items); err != nil {
			return ThemeConfig{}, err
		}
		if !validThemeItems(version.Items) {
			return ThemeConfig{}, ErrThemeConfig
		}
		if cfg.Revision == 0 {
			cfg = version
		} else {
			newer.Before = version
			cfg.Changes = append(cfg.Changes, newer)
		}
		newer = ThemeChange{Operator: operator, At: at, After: version}
	}
	if err := rows.Err(); err != nil {
		return ThemeConfig{}, err
	}
	if cfg.Revision == 0 {
		return ThemeConfig{}, sql.ErrNoRows
	}
	return cfg, nil
}

func (s *Store) ThemeCatalog(ctx context.Context) (ThemeConfig, error) {
	return readThemeCatalog(ctx, s.db, 1)
}

func (s *Store) ThemeConfig(ctx context.Context) (ThemeConfig, error) {
	// Eleven snapshots describe the ten most recent transitions.
	return readThemeCatalog(ctx, s.db, 11)
}

// Take SQLite's writer lock before reading permissions, prices or ownership.
// Otherwise two connections can both read the old state and fail to upgrade
// their transactions when publishing or redeeming concurrently.
func (s *Store) beginThemeWrite(ctx context.Context) (*sql.Tx, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE mini_theme_catalog SET revision=revision WHERE 0"); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func (s *Store) UpdateThemes(ctx context.Context, operator string, cfg ThemeConfig) error {
	if !validThemeItems(cfg.Items) {
		return ErrThemeConfig
	}
	tx, err := s.beginThemeWrite(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	grant, err := getGrant(ctx, tx, operator)
	if err != nil {
		return err
	}
	if !slices.Contains(grant.Permissions, ThemesManage) {
		return ErrPermissionInvalid
	}
	current, err := readThemeCatalog(ctx, tx, 1)
	if err != nil {
		return err
	}
	if current.Revision != cfg.Revision {
		return ErrThemeConflict
	}
	if slices.Equal(current.Items, cfg.Items) {
		return nil
	}
	data, err := json.Marshal(cfg.Items)
	if err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO mini_theme_catalog(revision,operator_id,created_at,items)
		VALUES(?,?,?,?) ON CONFLICT(revision) DO NOTHING`, cfg.Revision+1, operator, time.Now().UnixMilli(), string(data))
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return ErrThemeConflict
	}
	return tx.Commit()
}

func listedThemePrice(ctx context.Context, tx *sql.Tx, id string) (int, error) {
	cfg, err := readThemeCatalog(ctx, tx, 1)
	if err != nil {
		return 0, err
	}
	return cfg.ListedPrice(id)
}

func (cfg ThemeConfig) ListedPrice(id string) (int, error) {
	for _, item := range cfg.Items {
		if item.ID == id {
			if !item.Enabled {
				return 0, ErrThemeDisabled
			}
			return item.Price, nil
		}
	}
	return 0, ErrThemeInvalid
}
