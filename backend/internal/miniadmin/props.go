package miniadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"
)

type Prop struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	Unlock  int    `json:"unlockPrice"`
	Use     int    `json:"usePrice"`
	Sort    int    `json:"sortOrder"`
	Updated int64  `json:"updatedAt"`
}
type PropLimits struct {
	Cooldown int `json:"cooldownMs"`
	Burst    int `json:"burstLimit"`
	Window   int `json:"burstWindowSec"`
}
type PropConfig struct {
	Revision int          `json:"revision"`
	Settings PropLimits   `json:"settings"`
	Items    []Prop       `json:"items"`
	Changes  []PropChange `json:"changes,omitempty"`
}
type PropChange struct {
	Operator string          `json:"operatorId"`
	At       int64           `json:"at"`
	Before   json.RawMessage `json:"before"`
	After    json.RawMessage `json:"after"`
}
type PropCatalog struct {
	Props   []Prop     `json:"props"`
	Limits  PropLimits `json:"limits"`
	Owned   []string   `json:"ownedProps"`
	Balance int        `json:"balance"`
}

var propSeeds = []Prop{
	{"tomato", "砸番茄", true, 0, 1, 1, 0}, {"cappuccino", "倒卡布奇诺", true, 10, 2, 2, 0},
	{"rose", "献玫瑰", true, 0, 1, 3, 0}, {"egg", "扔鸡蛋", true, 0, 1, 4, 0},
	{"splash", "泼冷水", true, 10, 2, 5, 0}, {"bomb", "小炸弹", true, 20, 3, 6, 0},
	{"cheers", "干杯碰杯", true, 0, 1, 7, 0}, {"chicken", "抓小鸡", true, 10, 2, 8, 0},
}
var (
	ErrPropInvalid  = errors.New("prop_invalid")
	ErrPropConfig   = errors.New("prop_config_invalid")
	ErrPropConflict = errors.New("prop_config_changed")
	ErrPropDisabled = errors.New("prop_disabled")
	ErrPropPrice    = errors.New("prop_price_changed")
	ErrPropOwned    = errors.New("prop_owned")
	ErrPropLocked   = errors.New("prop_locked")
	ErrPropLogin    = errors.New("prop_login_required")
	ErrPropReused   = errors.New("prop_request_reused")
)

func migrateProps(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`CREATE TABLE IF NOT EXISTS mini_prop_configs(
 prop_id TEXT PRIMARY KEY,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 unlock_price INTEGER NOT NULL CHECK(unlock_price BETWEEN 0 AND 100000),
 use_price INTEGER NOT NULL CHECK(use_price BETWEEN 0 AND 10000), sort_order INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mini_prop_settings(singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 cooldown_ms INTEGER NOT NULL CHECK(cooldown_ms BETWEEN 500 AND 10000),
 burst_limit INTEGER NOT NULL CHECK(burst_limit BETWEEN 1 AND 10),
 burst_window_sec INTEGER NOT NULL CHECK(burst_window_sec BETWEEN 3 AND 60),
 revision INTEGER NOT NULL,updated_by TEXT NOT NULL,updated_at INTEGER NOT NULL);
 INSERT OR IGNORE INTO mini_prop_settings VALUES(1,800,3,5,1,'',unixepoch()*1000);
 CREATE TABLE IF NOT EXISTS mini_prop_config_changes(id INTEGER PRIMARY KEY,operator_id TEXT NOT NULL,
 previous_snapshot TEXT NOT NULL,next_snapshot TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mini_prop_ownership(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 prop_id TEXT NOT NULL REFERENCES mini_prop_configs(prop_id), created INTEGER NOT NULL, PRIMARY KEY(user_id,prop_id));
 CREATE TABLE IF NOT EXISTS mini_prop_transactions(id INTEGER PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 prop_id TEXT NOT NULL REFERENCES mini_prop_configs(prop_id), kind TEXT NOT NULL,request_id TEXT NOT NULL,room_ref TEXT NOT NULL,
 delta INTEGER NOT NULL CHECK((kind IN ('unlock','use') AND delta<0) OR (kind='refund' AND delta>0)),
 created INTEGER NOT NULL,after_point_id INTEGER NOT NULL,after_topup_id INTEGER NOT NULL,after_guide INTEGER NOT NULL,after_task_id INTEGER NOT NULL,
 UNIQUE(user_id,kind,request_id));
 CREATE INDEX IF NOT EXISTS mini_prop_tx_user ON mini_prop_transactions(user_id,id DESC);`)
	if err != nil {
		return err
	}
	for _, p := range propSeeds {
		if _, err = tx.Exec("INSERT OR IGNORE INTO mini_prop_configs VALUES(?,1,?,?,?,?)", p.ID, p.Unlock, p.Use, p.Sort, time.Now().UnixMilli()); err != nil {
			return err
		}
	}
	return tx.Commit()
}
func ownedProps(ctx context.Context, tx *sql.Tx, uid string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, "SELECT prop_id FROM mini_prop_ownership WHERE user_id=? ORDER BY created DESC", uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
func readProps(ctx context.Context, tx *sql.Tx) (cfg PropConfig, err error) {
	l := &cfg.Settings
	err = tx.QueryRowContext(ctx, "SELECT revision,cooldown_ms,burst_limit,burst_window_sec FROM mini_prop_settings").Scan(&cfg.Revision, &l.Cooldown, &l.Burst, &l.Window)
	if err != nil {
		return
	}
	for _, p := range propSeeds {
		err = tx.QueryRowContext(ctx, "SELECT enabled,unlock_price,use_price,sort_order,updated_at FROM mini_prop_configs WHERE prop_id=?", p.ID).Scan(&p.Enabled, &p.Unlock, &p.Use, &p.Sort, &p.Updated)
		if err != nil {
			return
		}
		cfg.Items = append(cfg.Items, p)
	}
	sort.SliceStable(cfg.Items, func(i, j int) bool { return cfg.Items[i].Sort < cfg.Items[j].Sort })
	return
}
func (s *Store) PropCatalog(ctx context.Context, uid string) (c PropCatalog, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	cfg, err := readProps(ctx, tx)
	if err != nil {
		return
	}
	c.Props = []Prop{}
	c.Limits = cfg.Settings
	for _, p := range cfg.Items {
		if p.Enabled {
			c.Props = append(c.Props, p)
		}
	}
	c.Owned, err = ownedProps(ctx, tx, uid)
	if err == nil && uid != "" {
		var w Wallet
		w, err = summary(ctx, tx, uid, time.Now())
		c.Balance = w.Balance
	}
	return
}
func (s *Store) PropConfig(ctx context.Context) (cfg PropConfig, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	cfg, err = readProps(ctx, tx)
	if err != nil {
		return
	}
	rows, err := tx.QueryContext(ctx, "SELECT operator_id,created_at,previous_snapshot,next_snapshot FROM mini_prop_config_changes ORDER BY id DESC LIMIT 10")
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var change PropChange
		var a, b string
		if err = rows.Scan(&change.Operator, &change.At, &a, &b); err != nil {
			return
		}
		change.Before = json.RawMessage(a)
		change.After = json.RawMessage(b)
		cfg.Changes = append(cfg.Changes, change)
	}
	return cfg, rows.Err()
}
func (s *Store) UpdateProps(ctx context.Context, op string, in PropConfig) error {
	l := in.Settings
	if len(in.Items) != len(propSeeds) || l.Cooldown < 500 || l.Cooldown > 10000 || l.Burst < 1 || l.Burst > 10 || l.Window < 3 || l.Window > 60 {
		return ErrPropConfig
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	old, err := readProps(ctx, tx)
	if err != nil {
		return err
	}
	if old.Revision != in.Revision {
		return ErrPropConflict
	}
	now := time.Now().UnixMilli()
	res, err := tx.ExecContext(ctx, `UPDATE mini_prop_settings SET revision=revision+1,updated_by=?,updated_at=?,cooldown_ms=?,burst_limit=?,burst_window_sec=? WHERE revision=?`, op, now, l.Cooldown, l.Burst, l.Window, in.Revision)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrPropConflict
	}
	seen := map[string]bool{}
	for _, p := range in.Items {
		if seen[p.ID] || p.Unlock < 0 || p.Unlock > 100000 || p.Use < 0 || p.Use > 10000 || p.Sort < 0 || p.Sort > 100000 {
			return ErrPropConfig
		}
		seen[p.ID] = true
		res, err = tx.ExecContext(ctx, "UPDATE mini_prop_configs SET enabled=?,unlock_price=?,use_price=?,sort_order=?,updated_at=? WHERE prop_id=?", p.Enabled, p.Unlock, p.Use, p.Sort, now, p.ID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrPropConfig
		}
	}
	next, err := readProps(ctx, tx)
	if err != nil {
		return err
	}
	a, _ := json.Marshal(old)
	b, _ := json.Marshal(next)
	if _, err = tx.ExecContext(ctx, "INSERT INTO mini_prop_config_changes(operator_id,previous_snapshot,next_snapshot,created_at) VALUES(?,?,?,?)", op, string(a), string(b), now); err != nil {
		return err
	}
	return tx.Commit()
}

type PropOrder struct {
	ID       string
	Request  string
	Room     string
	Expected *int
}

func propEntry(ctx context.Context, tx *sql.Tx, uid string, o PropOrder, kind string, delta int) error {
	// Preserve the order of all five sources even when timestamps coincide.
	_, err := tx.ExecContext(ctx, `INSERT INTO mini_prop_transactions(user_id,prop_id,kind,request_id,room_ref,delta,created,after_point_id,after_topup_id,after_guide,after_task_id)
 SELECT ?,?,?,?,?,?,?, COALESCE(MAX(point_id),0),COALESCE(MAX(topup_id),0),COALESCE(MAX(guide_order),0),COALESCE(MAX(task_id),0)
 FROM mini_points_ledger WHERE user_id=?`, uid, o.ID, kind, o.Request, o.Room, delta, time.Now().Unix(), uid)
	return err
}

func (s *Store) UnlockProp(ctx context.Context, uid string, o PropOrder) error {
	_, err := s.buyProp(ctx, uid, o, "unlock")
	return err
}
func (s *Store) UseProp(ctx context.Context, uid string, o PropOrder) (int, error) {
	return s.buyProp(ctx, uid, o, "use")
}

func (s *Store) buyProp(ctx context.Context, uid string, o PropOrder, kind string) (int, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	price, err := chargeProp(ctx, tx, uid, o, kind)
	if err != nil {
		return 0, err
	}
	return price, tx.Commit()
}

// Both stores normally point at the same SQLite file. When they do, use
// the event's transaction so a crash cannot separate delivery and payment.
// A separate wallet store commits independently and requires compensation.
func (s *Store) ChargeForEvent(ctx context.Context, tx *sql.Tx, uid string, o PropOrder) (int, bool, error) {
	const query = "SELECT file FROM pragma_database_list WHERE name='main'"
	var wallet, game string
	if err := s.db.QueryRowContext(ctx, query).Scan(&wallet); err != nil {
		return 0, false, err
	}
	if err := tx.QueryRowContext(ctx, query).Scan(&game); err != nil {
		return 0, false, err
	}
	if wallet != "" && game == wallet {
		price, err := chargeProp(ctx, tx, uid, o, "use")
		return price, false, err
	}
	price, err := s.UseProp(ctx, uid, o)
	return price, err == nil && price > 0, err
}
func chargeProp(ctx context.Context, tx *sql.Tx, uid string, o PropOrder, kind string) (int, error) {
	var err error

	if strings.TrimSpace(o.Request) == "" || len(o.Request) > 96 || o.Expected == nil || *o.Expected < 0 {
		return 0, ErrPropInvalid
	}
	var id, room string
	var delta int
	err = tx.QueryRowContext(ctx, "SELECT prop_id,room_ref,delta FROM mini_prop_transactions WHERE user_id=? AND kind=? AND request_id=?", uid, kind, o.Request).Scan(&id, &room, &delta)
	if err == nil {
		if id != o.ID || room != o.Room || delta != -*o.Expected {
			return 0, ErrPropReused
		}
		if kind == "unlock" {
			return 0, nil
		}
		// Only score receipts may acknowledge a replay. Never spend an old debit again.
		return 0, ErrPropReused
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	var enabled, owned bool
	var unlock, use int
	err = tx.QueryRowContext(ctx, `SELECT enabled,unlock_price,use_price,EXISTS(SELECT 1 FROM mini_prop_ownership WHERE user_id=? AND prop_id=?) FROM mini_prop_configs WHERE prop_id=?`, uid, o.ID, o.ID).Scan(&enabled, &unlock, &use, &owned)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrPropInvalid
	}
	if err != nil {
		return 0, err
	}
	if !enabled {
		return 0, ErrPropDisabled
	}
	if uid == "" && (kind == "unlock" || unlock+use > 0) {
		return 0, ErrPropLogin
	}
	price := use
	if kind == "unlock" {
		price = unlock
	}
	if *o.Expected != price {
		return 0, ErrPropPrice
	}
	if kind == "unlock" && (owned || unlock == 0) {
		return 0, ErrPropOwned
	}
	if kind == "use" && unlock > 0 && !owned {
		return 0, ErrPropLocked
	}
	if price == 0 {
		return 0, nil
	}
	w, err := summary(ctx, tx, uid, time.Now())
	if err != nil {
		return 0, err
	}
	if w.Balance < price {
		return 0, ErrInsufficient
	}
	if kind == "unlock" {
		if _, err = tx.ExecContext(ctx, "INSERT INTO mini_prop_ownership VALUES(?,?,?)", uid, o.ID, time.Now().Unix()); err != nil {
			return 0, err
		}
	}
	if err = propEntry(ctx, tx, uid, o, kind, -price); err != nil {
		return 0, err
	}
	return price, nil
}
func (s *Store) RefundPropUse(ctx context.Context, uid, req string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	o := PropOrder{Request: req}
	var amount int
	err = tx.QueryRowContext(ctx, `SELECT prop_id,room_ref,-delta FROM mini_prop_transactions WHERE user_id=? AND kind='use' AND request_id=? AND NOT EXISTS(SELECT 1 FROM mini_prop_transactions WHERE user_id=? AND kind='refund' AND request_id=?)`, uid, req, uid, req).Scan(&o.ID, &o.Room, &amount)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err = propEntry(ctx, tx, uid, o, "refund", amount); err != nil {
		return err
	}
	return tx.Commit()
}
