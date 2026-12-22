package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"

	"github.com/google/uuid"
	"my-first-expo-app/backend/internal/roles"
)

const adSchema = `
CREATE TABLE IF NOT EXISTS mini_ad_tickets (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, session_key BLOB NOT NULL,
 ticket TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, started_ms INTEGER NOT NULL,
 PRIMARY KEY(user_id,session_key)
);
CREATE INDEX IF NOT EXISTS mini_ad_expiry ON mini_ad_tickets(started_ms);
CREATE TABLE IF NOT EXISTS mini_ad_rewards (
 id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 ticket TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, reward_day TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 10000), paid_ms INTEGER NOT NULL,
 after_point_id INTEGER NOT NULL, after_topup_id INTEGER NOT NULL, after_guide INTEGER NOT NULL,
 after_task_id INTEGER NOT NULL, after_prop_id INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mini_ad_daily ON mini_ad_rewards(user_id,reward_day);
CREATE INDEX IF NOT EXISTS mini_ad_last ON mini_ad_rewards(user_id,paid_ms);`

const adTicketLife = 15 * time.Minute

var (
	ErrAdUnavailable = errors.New("广告任务已关闭或设置已更新，请刷新")
	ErrAdLimit       = errors.New("今日已领满或尚在观看间隔内")
	ErrAdTicket      = errors.New("本次观看凭证无效或已过期")
)

type RewardedAdProgress struct {
	RewardedAdSettings
	Revision    int `json:"revision"`
	Watched     int `json:"watched"`
	Earned      int `json:"earned"`
	WaitSeconds int `json:"waitSeconds"`
}

func adProgress(ctx context.Context, tx *sql.Tx, uid string, role roles.Role, now time.Time) (*RewardedAdProgress, error) {
	f, err := getFeature(ctx, tx, RewardedAdID)
	if err != nil || !f.Enabled || f.Maintenance || f.RewardedAd == nil || !f.RewardedAd.valid(true) || !slices.Contains(f.VisiblePlacements, "points") {
		return nil, err
	}
	if f.Audience == "mini_admin" {
		grant, err := getGrant(ctx, tx, uid)
		if err != nil || (!grant.Owner && len(grant.Permissions) == 0) {
			return nil, err
		}
	} else if !f.Allows(role) {
		return nil, nil
	}
	p := &RewardedAdProgress{RewardedAdSettings: *f.RewardedAd, Revision: f.Revision}
	var last int64
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*), COALESCE(SUM(amount),0),
		COALESCE((SELECT MAX(paid_ms) FROM mini_ad_rewards WHERE user_id=?),0)
		FROM mini_ad_rewards WHERE user_id=? AND reward_day=?`, uid, uid, now.In(beijing).Format(time.DateOnly)).Scan(&p.Watched, &p.Earned, &last)
	if err != nil {
		return nil, err
	}
	if last > 0 {
		p.WaitSeconds = max(0, int((last+int64(p.CooldownSeconds)*1000-now.UnixMilli()+999)/1000))
	}
	return p, nil
}

// Reserve the SQLite writer before checking quota, including across processes.
func adTransaction(ctx context.Context, db *sql.DB, now time.Time) (*sql.Tx, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM mini_ad_tickets WHERE started_ms<=?", now.Add(-adTicketLife).UnixMilli()); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func eligibleAd(ctx context.Context, tx *sql.Tx, uid string, role roles.Role, revision int, now time.Time) (*RewardedAdProgress, error) {
	p, err := adProgress(ctx, tx, uid, role, now)
	if err != nil {
		return nil, err
	}
	if p == nil || p.Revision != revision {
		return nil, ErrAdUnavailable
	}
	if p.Watched >= p.DailyLimit || p.WaitSeconds > 0 {
		return nil, ErrAdLimit
	}
	return p, nil
}

func (s *Store) StartAd(ctx context.Context, uid string, role roles.Role, session [32]byte, revision int, now time.Time) (string, error) {
	tx, err := adTransaction(ctx, s.db, now)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if _, err = eligibleAd(ctx, tx, uid, role, revision, now); err != nil {
		return "", err
	}
	ticket := uuid.NewString()
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_ad_tickets(user_id,session_key,ticket,revision,started_ms)
		VALUES(?,?,?,?,?) ON CONFLICT(user_id,session_key) DO UPDATE SET
		ticket=excluded.ticket,revision=excluded.revision,started_ms=excluded.started_ms`, uid, session[:], ticket, revision, now.UnixMilli())
	if err != nil {
		return "", err
	}
	return ticket, tx.Commit()
}

// WeChat's isEnded is a client observation. Tickets limit replay and rapid
// claims but do not authenticate playback. Never give simulated ads a ticket.
func (s *Store) ClaimAd(ctx context.Context, uid string, role roles.Role, session [32]byte, ticket string, now time.Time) (int, error) {
	tx, err := adTransaction(ctx, s.db, now)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var revision int
	var started int64
	err = tx.QueryRowContext(ctx, `SELECT revision,started_ms FROM mini_ad_tickets
		WHERE user_id=? AND session_key=? AND ticket=?`, uid, session[:], ticket).Scan(&revision, &started)
	if errors.Is(err, sql.ErrNoRows) {
		var paid bool
		err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM mini_ad_rewards WHERE user_id=? AND ticket=?)", uid, ticket).Scan(&paid)
		if err == nil && !paid {
			return 0, ErrAdTicket
		}
		return 0, err
	}
	if err != nil {
		return 0, err
	}
	if now.UnixMilli()-started < 2000 {
		return 0, ErrAdTicket
	}
	p, err := eligibleAd(ctx, tx, uid, role, revision, now)
	if err != nil {
		return 0, err
	}
	// Count a cross-midnight completion on the day of actual credit. The day
	// column of the wallet view remains NULL, so this never counts as a sign-in.
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_ad_rewards(user_id,ticket,revision,reward_day,amount,paid_ms,
		after_point_id,after_topup_id,after_guide,after_task_id,after_prop_id)
		SELECT ?,?,?,?,?,?,COALESCE(MAX(point_id),0),COALESCE(MAX(topup_id),0),COALESCE(MAX(guide_order),0),
			COALESCE(MAX(task_id),0),COALESCE(MAX(prop_tx_id),0) FROM mini_points_ledger WHERE user_id=?`,
		uid, ticket, revision, now.In(beijing).Format(time.DateOnly), p.Reward, now.UnixMilli(), uid)
	if err != nil {
		return 0, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM mini_ad_tickets WHERE user_id=?", uid); err != nil {
		return 0, err
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return p.Reward, nil
}
