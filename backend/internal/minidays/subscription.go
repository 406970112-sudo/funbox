package minidays

import (
	"context"
	"database/sql"
	"errors"
	"regexp"
)

// Only WeChat knows the actual consent and balance. This local estimate prevents
// sending without an opt-in, or using the same one-time grant twice.
const subscriptionSchema = `
CREATE TABLE IF NOT EXISTS mini_days_subscriptions (
    user_id TEXT NOT NULL, appid TEXT NOT NULL, openid TEXT NOT NULL,
    template_id TEXT NOT NULL, mode TEXT NOT NULL,
    remaining INTEGER NOT NULL, revision INTEGER NOT NULL,
    PRIMARY KEY(user_id, appid, openid, template_id, mode),
    FOREIGN KEY(appid,openid) REFERENCES wechat_identities(appid,openid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mini_days_subscription_requests (
    user_id TEXT NOT NULL, request_id TEXT NOT NULL,
    PRIMARY KEY(user_id, request_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);`

type Subscription struct {
	AppID      string
	TemplateID string
	Mode       string
}

var requestIDPattern = regexp.MustCompile(`^[a-zA-Z0-9._-]{8,80}$`)

func (s *Store) SubscriptionStatus(ctx context.Context, userID string, sub Subscription) (int, bool, error) {
	var remaining int
	err := s.db.QueryRowContext(ctx, `
		SELECT coalesce(s.remaining, 0)
		FROM wechat_identities w LEFT JOIN mini_days_subscriptions s
		ON s.user_id=w.user_id AND s.appid=w.appid AND s.openid=w.openid
		   AND s.template_id=? AND s.mode=?
		WHERE w.appid=? AND w.user_id=?`,
		sub.TemplateID, sub.Mode, sub.AppID, userID).Scan(&remaining)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	return remaining, err == nil, err
}

func (s *Store) RegisterSubscription(ctx context.Context, userID string, sub Subscription, requestID string, accepted bool) error {
	if !requestIDPattern.MatchString(requestID) {
		return ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `
		INSERT INTO mini_days_subscription_requests(user_id,request_id) VALUES(?,?)
		ON CONFLICT DO NOTHING`, userID, requestID)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return err
	}
	// Grant only against the signed-in account's current WeChat binding. An
	// explicit opt-out invalidates the whole template, including unused grants.
	res, err = tx.ExecContext(ctx, `
		INSERT INTO mini_days_subscriptions(user_id,appid,openid,template_id,mode,remaining,revision)
		SELECT user_id,appid,openid,?,?,?,1 FROM wechat_identities WHERE appid=? AND user_id=?
		ON CONFLICT DO UPDATE SET
			remaining=CASE WHEN excluded.remaining=0 OR excluded.mode='longterm' THEN excluded.remaining
				ELSE min(remaining+1,9999) END,
			revision=revision+1`, sub.TemplateID, sub.Mode, accepted, sub.AppID, userID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrInvalid
	}
	return tx.Commit()
}

type Reservation struct {
	OpenID   string
	userID   string
	sub      Subscription
	revision int
}

// Reserve before contacting WeChat, without holding a database lock over HTTP.
// A missing grant, an unbound account, or a changed binding all skip delivery.
func (s *Store) ReserveSubscription(ctx context.Context, userID string, sub Subscription) (Reservation, error) {
	r := Reservation{userID: userID, sub: sub}
	err := s.db.QueryRowContext(ctx, `
		UPDATE mini_days_subscriptions
		SET remaining=CASE mode WHEN 'once' THEN remaining-1 ELSE remaining END
		WHERE user_id=? AND appid=? AND template_id=? AND mode=? AND remaining>0
		AND openid=(SELECT openid FROM wechat_identities WHERE user_id=? AND appid=?)
		RETURNING openid,revision`,
		userID, sub.AppID, sub.TemplateID, sub.Mode, userID, sub.AppID).Scan(&r.OpenID, &r.revision)
	if errors.Is(err, sql.ErrNoRows) {
		return Reservation{}, nil
	}
	return r, err
}

// Resolve only explicit rejections. For an unknown outcome we retain the debit.
// A later user decision always wins over a delayed response.
func (s *Store) RejectSubscription(ctx context.Context, r Reservation, revoked bool) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE mini_days_subscriptions SET
			remaining=CASE WHEN ? THEN 0 WHEN mode='once' THEN remaining+1 ELSE remaining END,
			revision=revision+?
		WHERE user_id=? AND appid=? AND openid=? AND template_id=? AND mode=? AND revision=?`,
		revoked, revoked, r.userID, r.sub.AppID, r.OpenID, r.sub.TemplateID, r.sub.Mode, r.revision)
	return err
}
