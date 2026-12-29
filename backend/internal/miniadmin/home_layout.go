package miniadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

// IDs are in reading order. Length selects the only valid shape: bottom,
// middle pair, pair + bottom, or top + pair + bottom. No empty/duplicate slots.
type HomeLayout struct {
	IDs      []string `json:"ids"`
	Revision int      `json:"revision"`
}

// Layout membership never grants feature access. Party is a direct tool and
// the ledger inherits its discover policy, just like the existing local pins.
func validHomeCard(id string) bool {
	switch id {
	case "three-card", "holdem", "sichuan", "sangong", "joker", "gomoku", "xiangqi", "junqi", "zombie", "fishing", "paws", "panda",
		"listening", "notebook", "memes", "meetups", "gift-ledger", "holidays", "party", "website":
		return true
	default:
		return false
	}
}

func validHomeCards(ids []string) bool {
	if len(ids) < 1 || len(ids) > 4 {
		return false
	}
	for i, id := range ids {
		if !validHomeCard(id) || slices.Contains(ids[:i], id) {
			return false
		}
	}
	return true
}

func (s *Store) HomeLayout(ctx context.Context) (HomeLayout, error) {
	var layout HomeLayout
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT revision, cards FROM mini_home_layout_changes WHERE version=? ORDER BY revision DESC LIMIT 1`, FeatureVersion(ctx)).Scan(&layout.Revision, &raw)
	if err == nil {
		if err := json.Unmarshal([]byte(raw), &layout.IDs); err != nil {
			return HomeLayout{}, err
		}
		// Omit retired cards without changing the published revision or audit trail.
		layout.IDs = slices.DeleteFunc(layout.IDs, func(id string) bool { return !validHomeCard(id) })
	} else if !errors.Is(err, sql.ErrNoRows) {
		return HomeLayout{}, err
	}
	if len(layout.IDs) == 0 {
		layout.IDs = []string{"three-card", "gomoku", "xiangqi", "holidays"}
	}
	return layout, nil
}

func (s *Store) UpdateHomeLayout(ctx context.Context, operatorID string, layout HomeLayout) (HomeLayout, error) {
	if layout.Revision < 0 || !validHomeCards(layout.IDs) {
		return HomeLayout{}, ErrFeatureInvalid
	}
	current, err := s.HomeLayout(ctx)
	if err != nil {
		return HomeLayout{}, err
	}
	if current.Revision != layout.Revision {
		return HomeLayout{}, ErrFeatureChanged
	}
	if slices.Equal(current.IDs, layout.IDs) {
		return current, nil
	}
	// The primary key makes the publication and audit entry one atomic
	// compare-and-swap, including two editors publishing revision 1.
	layout.Revision++
	raw, _ := json.Marshal(layout.IDs)
	result, err := s.db.ExecContext(ctx, `INSERT INTO mini_home_layout_changes(version,revision,cards,operator_id,created_at)
		VALUES(?,?,?,?,?) ON CONFLICT(version,revision) DO NOTHING`, FeatureVersion(ctx), layout.Revision, string(raw), operatorID, time.Now().UnixMilli())
	if err != nil {
		return HomeLayout{}, err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return HomeLayout{}, err
	}
	if rows == 0 {
		return HomeLayout{}, ErrFeatureChanged
	}
	return layout, nil
}
