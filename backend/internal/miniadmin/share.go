package miniadmin

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"time"
)

const shareSchema = `
CREATE TABLE IF NOT EXISTS mini_share_codes (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 code TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS mini_share_rewards (
 id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 invitee_id TEXT NOT NULL CHECK(invitee_id <> user_id), day TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount IN (0,10,100)), created INTEGER NOT NULL,
 after_point_id INTEGER NOT NULL, after_topup_id INTEGER NOT NULL, after_guide INTEGER NOT NULL,
 after_task_id INTEGER NOT NULL, after_prop_id INTEGER NOT NULL, after_ad_id INTEGER NOT NULL,
 UNIQUE(invitee_id,day)
);
CREATE INDEX IF NOT EXISTS mini_share_daily ON mini_share_rewards(user_id,day,amount);
`

// ShareCode is stable so previously sent cards keep working across logins.
// Neither the account ID nor a session credential appears in a shared URL.
func (s *Store) ShareCode(ctx context.Context, uid string) (string, error) {
	var code string
	const lookup = "SELECT code FROM mini_share_codes WHERE user_id=?"
	err := s.db.QueryRowContext(ctx, lookup, uid).Scan(&code)
	if !errors.Is(err, sql.ErrNoRows) {
		return code, err
	}
	var raw [18]byte
	if _, err = rand.Read(raw[:]); err != nil {
		return "", err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO mini_share_codes(user_id,code) VALUES(?,?)
        ON CONFLICT(user_id) DO NOTHING`, uid, base64.RawURLEncoding.EncodeToString(raw[:]))
	if err != nil {
		return "", err
	}
	err = s.db.QueryRowContext(ctx, lookup, uid).Scan(&code)
	return code, err
}

// CreditShare takes the registration result from the login service only.
// One SQLite write both reserves today's first attribution and checks its
// independent cap. A capped invite still consumes the visit, not ledger space.
func (s *Store) CreditShare(ctx context.Context, code, invitee string, registered bool, now time.Time) error {
	if len(code) != 24 || invitee == "" {
		return nil
	}
	amount, limit := 10, 100
	if registered {
		amount, limit = 100, 2000
	}
	_, err := s.db.ExecContext(ctx, `WITH inviter AS (
        SELECT user_id FROM mini_share_codes WHERE code=?1 AND user_id<>?2
        AND NOT EXISTS(SELECT 1 FROM mini_share_rewards WHERE invitee_id=?2 AND day=?3)
    )
    INSERT INTO mini_share_rewards(user_id,invitee_id,day,created,amount,
        after_point_id,after_topup_id,after_guide,after_task_id,after_prop_id,after_ad_id)
    SELECT i.user_id,?2,?3,?4,
        CASE WHEN (SELECT COUNT(*) FROM mini_share_rewards
            WHERE user_id=i.user_id AND day=?3 AND amount=?5) < ?6 THEN ?5 ELSE 0 END,
        (SELECT COALESCE(MAX(id),0) FROM mini_points WHERE user_id=i.user_id),
        (SELECT COALESCE(MAX(id),0) FROM mini_points_topups WHERE user_id=i.user_id),
        EXISTS(SELECT 1 FROM mini_add_guide WHERE user_id=i.user_id),
        (SELECT COALESCE(MAX(id),0) FROM mini_task_claims WHERE user_id=i.user_id),
        (SELECT COALESCE(MAX(id),0) FROM mini_prop_transactions WHERE user_id=i.user_id),
        (SELECT COALESCE(MAX(id),0) FROM mini_ad_rewards WHERE user_id=i.user_id)
    FROM inviter i WHERE true ON CONFLICT(invitee_id,day) DO NOTHING`,
		code, invitee, now.In(beijing).Format(time.DateOnly), now.Unix(), amount, limit/amount)
	return err
}
