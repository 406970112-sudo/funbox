package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"

	"my-first-expo-app/backend/internal/atelier"
	"my-first-expo-app/backend/internal/pointtasks"
	"my-first-expo-app/backend/internal/roles"
)

var (
	ErrInsufficient = errors.New("积分不足")
	ErrOwned        = errors.New("已拥有该主题")
	ErrPending      = errors.New("有待确认订单，请稍后重试")
	ErrPayment      = errors.New("订单信息不匹配")
	ErrBinding      = errors.New("请先在账号设置中绑定当前微信")
	beijing         = pointtasks.Beijing
)

const pointsSchema = `
CREATE TABLE IF NOT EXISTS mini_points (
 id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 day TEXT, theme TEXT, delta INTEGER NOT NULL, created INTEGER NOT NULL,
 match_id TEXT, game TEXT, atelier_order INTEGER UNIQUE REFERENCES atelier_orders(seq),
 UNIQUE(user_id,day), UNIQUE(user_id,theme), UNIQUE(user_id,match_id),
 CHECK ((atelier_order IS NULL AND match_id IS NULL AND game IS NULL AND (
        (day IS NOT NULL AND theme IS NULL AND delta IN (10,20,30,60)) OR
        (day IS NULL AND theme IS NOT NULL AND typeof(delta)='integer' AND delta BETWEEN -100000 AND -1))) OR
        (day IS NULL AND theme IS NULL AND match_id IS NULL AND game IS NULL AND atelier_order IS NOT NULL AND typeof(delta)='integer' AND delta BETWEEN -100000 AND -1) OR
        (day IS NULL AND theme IS NULL AND atelier_order IS NULL AND match_id IS NOT NULL AND game IS NOT NULL AND game IN ('three-card','holdem','sichuan','sangong','joker')))
);
CREATE INDEX IF NOT EXISTS mini_points_latest ON mini_points(user_id,id);
`
const rewardSchema = atelier.Schema + taskSchema + adSchema + shareSchema + pointsSchema + pointsBatchSchema + themeCatalogSchema + `
CREATE TABLE IF NOT EXISTS mini_match_holds (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 match_id TEXT NOT NULL, member_id INTEGER NOT NULL, amount INTEGER NOT NULL CHECK(amount>=10),
 UNIQUE(match_id,member_id)
);
CREATE TABLE IF NOT EXISTS mini_points_topups (
 id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 operator_id TEXT NOT NULL CHECK(operator_id <> user_id), request_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 1000000), reason TEXT NOT NULL,
 created INTEGER NOT NULL, after_point_id INTEGER NOT NULL,
 UNIQUE(operator_id,request_id)
);
CREATE INDEX IF NOT EXISTS mini_topups_latest ON mini_points_topups(user_id,id);
CREATE TABLE IF NOT EXISTS mini_add_guide (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created INTEGER NOT NULL, after_point_id INTEGER NOT NULL, after_topup_id INTEGER NOT NULL,
 amount INTEGER NOT NULL DEFAULT 500 CHECK(amount=500)
);
CREATE TABLE IF NOT EXISTS mini_theme_orders (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), theme TEXT NOT NULL,
 openid TEXT NOT NULL, product TEXT NOT NULL, fen INTEGER NOT NULL CHECK(fen=10),
 wx_order_id TEXT UNIQUE, state TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL,
 checked INTEGER NOT NULL DEFAULT 0, refund_id TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS mini_orders_pending ON mini_theme_orders(state,checked);
CREATE INDEX IF NOT EXISTS mini_orders_user ON mini_theme_orders(user_id,theme,state);
CREATE TABLE IF NOT EXISTS mini_theme_ownership (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, theme TEXT NOT NULL,
 order_id TEXT UNIQUE REFERENCES mini_theme_orders(id), created INTEGER NOT NULL,
 PRIMARY KEY(user_id,theme)
);`

// Keep existing credits and request IDs intact. The view must change atomically
// with the column so a debit can never be counted as a credit.
func migratePointsLedger(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var hasDirection bool
	if err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_table_info('mini_points_topups') WHERE name='direction')`).Scan(&hasDirection); err != nil {
		return err
	}
	if !hasDirection {
		_, err = tx.Exec(`ALTER TABLE mini_points_topups ADD COLUMN direction INTEGER NOT NULL DEFAULT 1
			CHECK(direction=1 OR (direction=-1 AND length(trim(reason))>0));`)
		if err != nil {
			return err
		}
	}
	if err = migratePointsBatches(tx); err != nil {
		return err
	}
	// SQLite CHECK constraints require a table rebuild. Preserve IDs (used
	// by every other source) and the actual amounts of all historic rewards.
	var upgraded bool
	if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM pragma_table_info('mini_points') WHERE name='match_id')").Scan(&upgraded); err != nil {
		return err
	}
	if !upgraded {
		_, err = tx.Exec(`DROP VIEW IF EXISTS mini_points_ledger;
			ALTER TABLE mini_points RENAME TO mini_points_old;
			DROP INDEX IF EXISTS mini_points_latest;` + pointsSchema + `
			INSERT INTO mini_points(id,user_id,day,theme,delta,created)
			SELECT id,user_id,day,theme,delta,created FROM mini_points_old;
			DROP TABLE mini_points_old;
			ALTER TABLE mini_task_claims RENAME TO mini_task_claims_old;` + claimSchema + `
			INSERT INTO mini_task_claims SELECT * FROM mini_task_claims_old;
			DROP TABLE mini_task_claims_old;`)
		if err != nil {
			return err
		}
	}
	// Preserve point IDs while extending the debit constraint to atelier orders.
	var currentSchema bool
	if err = tx.QueryRow(`SELECT instr(sql, 'sichuan')>0 AND instr(sql, 'sangong')>0 AND instr(sql, 'joker')>0
        AND instr(sql, 'theme IS NOT NULL AND typeof(delta)=''integer'' AND delta BETWEEN -100000 AND -1')>0 AND instr(sql, 'atelier_order')>0
        FROM sqlite_master WHERE type='table' AND name='mini_points'`).Scan(&currentSchema); err != nil {
		return err
	}
	if !currentSchema {
		// Some databases have the new source already but older constraints.
		var hasOrders bool
		if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM pragma_table_info('mini_points') WHERE name='atelier_order')").Scan(&hasOrders); err != nil {
			return err
		}
		oldOrder := "NULL"
		if hasOrders {
			oldOrder = "atelier_order"
		}
		if _, err = tx.Exec(`DROP VIEW IF EXISTS mini_points_ledger;
            ALTER TABLE mini_points RENAME TO mini_points_previous;
            DROP INDEX IF EXISTS mini_points_latest;` + pointsSchema + `
            INSERT INTO mini_points(id,user_id,day,theme,delta,created,match_id,game,atelier_order)
            SELECT id,user_id,day,theme,delta,created,match_id,game,` + oldOrder + ` FROM mini_points_previous;
            DROP TABLE mini_points_previous;`); err != nil {
			return err
		}
	}
	if err = seedThemeCatalog(tx); err != nil {
		return err
	}
	// Each new source anchors to all earlier sources for stable balances
	// even when sign, redemption, adjustment and rewards share a timestamp.
	_, err = tx.Exec(`DROP VIEW IF EXISTS mini_points_ledger;
		CREATE VIEW mini_points_ledger AS
		SELECT p.user_id, p.day, p.theme, p.delta, p.created, p.id AS point_id, 0 AS topup_id,
			0 AS guide_order, 0 AS task_id, '' AS task, CASE WHEN p.atelier_order IS NOT NULL THEN 'atelier' WHEN p.match_id IS NOT NULL THEN 'match-'||p.game ELSE '' END AS source,
        COALESCE(o.item,'') AS prop_id, COALESCE(o.label,'') AS prop_kind, 0 AS prop_tx_id, 0 AS ad_tx_id, 0 AS share_tx_id
        FROM mini_points p LEFT JOIN atelier_orders o ON o.seq=p.atelier_order
		UNION ALL
		SELECT user_id, NULL, NULL, direction*amount, created, after_point_id, id, 0, 0, '', 'admin','','',0,0,0 FROM mini_points_topups
		UNION ALL
		SELECT user_id, NULL, NULL, amount, created, after_point_id, after_topup_id, 1, 0, '', 'add-guide','','',0,0,0 FROM mini_add_guide
		UNION ALL
		SELECT user_id, NULL, NULL, amount, created, after_point_id, after_topup_id, after_guide, id, task, 'task','','',0,0,0
        FROM mini_task_claims
        UNION ALL
        SELECT user_id,NULL,NULL,delta,created,after_point_id,after_topup_id,after_guide,after_task_id,'','prop_'||kind,prop_id,kind,id,0,0
        FROM mini_prop_transactions
        UNION ALL
        SELECT user_id,NULL,NULL,amount,paid_ms/1000,after_point_id,after_topup_id,after_guide,after_task_id,'','rewarded-ad','','',after_prop_id,id,0
        FROM mini_ad_rewards
        UNION ALL
        SELECT user_id,NULL,NULL,amount,created,after_point_id,after_topup_id,after_guide,after_task_id,'',
            CASE amount WHEN 100 THEN 'share-new' ELSE 'share-existing' END,'','',after_prop_id,after_ad_id,id
        FROM mini_share_rewards WHERE amount>0`)
	if err != nil {
		return err
	}
	return tx.Commit()
}

type PointsEntry struct {
	PropID   string `json:"propId,omitempty"`
	PropKind string `json:"propKind,omitempty"`

	TaskLabel string `json:"taskLabel,omitempty"`
	Delta     int    `json:"delta"`
	Source    string `json:"source,omitempty"`
	Theme     string `json:"theme,omitempty"`
	Time      string `json:"time"`
}
type Wallet struct {
	Held       int                 `json:"held,omitempty"`
	RewardedAd *RewardedAdProgress `json:"rewardedAd,omitempty"`
	OwnedProps []string            `json:"ownedProps"`
	Tasks      TaskProgress        `json:"tasks"`
	Balance    int                 `json:"balance"`
	Signed     bool                `json:"signed"`
	Days       int                 `json:"days"`
	Reward     int                 `json:"reward"`
	History    []PointsEntry       `json:"history"`
	Owned      []string            `json:"owned"`
}

func summary(ctx context.Context, tx *sql.Tx, uid string, now time.Time) (Wallet, error) {
	var w Wallet
	var count int
	err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(delta),0),COUNT(day),COALESCE(MAX(day=?),0),
		COALESCE((SELECT amount FROM mini_match_holds WHERE user_id=?2),0)
		FROM mini_points_ledger WHERE user_id=?2`, now.In(beijing).Format(time.DateOnly), uid).Scan(&w.Balance, &count, &w.Signed, &w.Held)
	w.Days = count % 7
	if w.Signed && w.Days == 0 {
		w.Days = 7
	}
	w.Reward = 20
	if w.Days == 6 {
		w.Reward = 60
	}
	return w, err
}

type reader interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func owned(ctx context.Context, q reader, uid string) ([]string, error) {
	rows, err := q.QueryContext(ctx, "SELECT theme FROM mini_theme_ownership WHERE user_id=? ORDER BY created DESC", uid)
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
func (s *Store) Owned(ctx context.Context, uid string) ([]string, error) {
	return owned(ctx, s.db, uid)
}
func (s *Store) Wallet(ctx context.Context, uid string, now time.Time) (Wallet, error) {
	return s.WalletForRole(ctx, uid, "", now)
}

func (s *Store) WalletForRole(ctx context.Context, uid string, role roles.Role, now time.Time) (Wallet, error) {
	var w Wallet
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return w, err
	}
	defer tx.Rollback()
	w, err = summary(ctx, tx, uid, now)
	if err != nil {
		return w, err
	}
	w.Balance -= w.Held // Only the public wallet reports spendable points.
	w.Owned, err = owned(ctx, tx, uid)
	if err != nil {
		return w, err
	}
	w.OwnedProps, err = ownedProps(ctx, tx, uid)
	if err != nil {
		return w, err
	}
	w.Tasks, err = taskProgress(ctx, tx, uid, now)
	if err != nil {
		return w, err
	}
	if roles.IsValid(role) {
		w.RewardedAd, err = adProgress(ctx, tx, uid, role, now)
		if err != nil {
			return w, err
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT delta,COALESCE(theme,''),created,source,task,prop_id,prop_kind
		FROM mini_points_ledger WHERE user_id=? ORDER BY point_id DESC, topup_id DESC, guide_order DESC, task_id DESC, prop_tx_id DESC, ad_tx_id DESC, share_tx_id DESC LIMIT 100`, uid)
	if err != nil {
		return w, err
	}
	defer rows.Close()
	w.History = []PointsEntry{}
	for rows.Next() {
		var e PointsEntry
		var ts int64
		var task string
		if err = rows.Scan(&e.Delta, &e.Theme, &ts, &e.Source, &task, &e.PropID, &e.PropKind); err != nil {
			return w, err
		}
		e.TaskLabel = taskLabel(task)
		if e.Source == "atelier" {
			e.TaskLabel = e.PropKind
		}
		e.Time = time.Unix(ts, 0).In(beijing).Format("2006-01-02 15:04")
		w.History = append(w.History, e)
	}
	return w, rows.Err()
}
func (s *Store) Sign(ctx context.Context, uid string, now time.Time) (int, error) {
	var awarded int
	err := s.db.QueryRowContext(ctx, `INSERT INTO mini_points(user_id,day,delta,created)
 SELECT ?,?,CASE WHEN COUNT(day)%7=6 THEN 60 ELSE 20 END,? FROM mini_points WHERE user_id=?
 ON CONFLICT(user_id,day) DO NOTHING RETURNING delta`, uid, now.In(beijing).Format(time.DateOnly), now.Unix(), uid).Scan(&awarded)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return awarded, err
}

func checkAvailable(ctx context.Context, tx *sql.Tx, uid, id string, now time.Time) error {
	var has, pending bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM mini_theme_ownership WHERE user_id=? AND theme=?),
 EXISTS(SELECT 1 FROM mini_theme_orders WHERE user_id=? AND theme=? AND state='pending' AND created>?)`, uid, id, uid, id, now.Unix()-120).Scan(&has, &pending)
	if err != nil {
		return err
	}
	if has {
		return ErrOwned
	}
	if pending {
		return ErrPending
	}
	return nil
}
func (s *Store) Redeem(ctx context.Context, uid, id string, now time.Time) error {
	return s.RedeemTheme(ctx, uid, id, nil, now)
}

// Older clients omit expected and can only have shown the original price.
func (s *Store) RedeemTheme(ctx context.Context, uid, id string, expected *int, now time.Time) error {
	tx, err := s.beginThemeWrite(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	price, err := listedThemePrice(ctx, tx, id)
	if err != nil {
		return err
	}
	displayed, _ := ThemePrice(id)
	if expected != nil {
		displayed = *expected
	}
	if displayed != price {
		return ErrThemePrice
	}
	if err = checkAvailable(ctx, tx, uid, id, now); err != nil {
		return err
	}
	// A free claim grants the same permanent ownership without a ledger debit.
	if price > 0 {
		w, err := summary(ctx, tx, uid, now)
		if err != nil {
			return err
		}
		if w.Balance-w.Held < price {
			return ErrInsufficient
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO mini_points(user_id,theme,delta,created) VALUES(?,?,?,?)", uid, id, -price, now.Unix()); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO mini_theme_ownership(user_id,theme,created) VALUES(?,?,?)", uid, id, now.Unix()); err != nil {
		return err
	}
	return tx.Commit()
}

// Atelier shares this wallet connection. A purchase and its eligibility check
// must use the same snapshot as the corresponding points debit.
func (s *Store) Atelier() *atelier.Store { return atelier.New(s.db, checkAtelier) }

func checkAtelier(ctx context.Context, tx *sql.Tx, uid, id, placement string) (string, error) {
	if id == atelier.Stats {
		if err := checkPointsOperator(ctx, tx, uid); err != nil {
			return "", err
		}
	}
	f, err := getFeature(ctx, tx, id)
	if err != nil {
		return "", err
	}
	if f.Maintenance {
		return "", atelier.ErrMaintenance
	}
	if !f.Enabled || len(f.VisiblePlacements) == 0 {
		return "", atelier.ErrRestricted
	}
	if placement == "" {
		// Prefer the existing discovery routes. Fall back to another active
		// link when an operator has disabled just one of the entry positions.
		placement = f.VisiblePlacements[0]
		for _, preferred := range []string{"discover", "home", "profile", "recent"} {
			if slices.Contains(f.VisiblePlacements, preferred) {
				placement = preferred
				break
			}
		}
	}
	if !slices.Contains(f.Placements, placement) || !slices.Contains(f.VisiblePlacements, placement) {
		return "", atelier.ErrRestricted
	}
	var role roles.Role
	if err = tx.QueryRowContext(ctx, "SELECT role FROM users WHERE id=?", uid).Scan(&role); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", atelier.ErrRestricted
		}
		return "", err
	}
	if !f.Allows(role) {
		return "", atelier.ErrRestricted
	}
	return placement, nil
}

func (s *Store) AtelierReport(ctx context.Context, uid string, days int, now time.Time) (atelier.Report, error) {
	names := make(map[string]string, len(propSeeds))
	for _, p := range propSeeds {
		names[p.ID] = p.Name
	}
	return s.Atelier().Report(ctx, uid, days, names, now)
}
