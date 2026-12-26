package miniadmin

import (
	"context"
	"time"
)

type ThemeOrder struct {
	ID, User, Theme, OpenID, Product, WXID, State string
	Fen                                           int
}

func (s *Store) CreateThemeOrder(ctx context.Context, appID string, o ThemeOrder, now time.Time) error {
	_, fen := ThemePrice(o.Theme)
	if fen == 0 || o.Fen != fen || o.Product == "" || o.OpenID == "" {
		return ErrPayment
	}
	tx, err := s.beginThemeWrite(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Availability applies to new orders only. Delivery and refunds must
	// continue to use the original order even if the catalog has changed.
	price, err := listedThemePrice(ctx, tx, o.Theme)
	if err != nil {
		return err
	}
	if price == 0 {
		return ErrThemePrice
	}
	var bound bool
	if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM wechat_identities WHERE user_id=? AND appid=? AND openid=?)", o.User, appID, o.OpenID).Scan(&bound); err != nil {
		return err
	}
	if !bound {
		return ErrBinding
	}
	if err = checkAvailable(ctx, tx, o.User, o.Theme, now); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_theme_orders(id,user_id,theme,openid,product,fen,created) VALUES(?,?,?,?,?,?,?)`, o.ID, o.User, o.Theme, o.OpenID, o.Product, fen, now.Unix())
	if err != nil {
		return err
	}
	return tx.Commit()
}

const selectOrder = `SELECT id,user_id,theme,openid,product,fen,COALESCE(wx_order_id,''),state FROM mini_theme_orders `

func scanOrder(r interface{ Scan(...any) error }) (ThemeOrder, error) {
	var o ThemeOrder
	err := r.Scan(&o.ID, &o.User, &o.Theme, &o.OpenID, &o.Product, &o.Fen, &o.WXID, &o.State)
	return o, err
}
func (s *Store) ThemeOrder(ctx context.Context, uid, id string) (ThemeOrder, error) {
	return scanOrder(s.db.QueryRowContext(ctx, selectOrder+"WHERE id=? AND user_id=?", id, uid))
}

// Notifications and query_order use the same atomic, idempotent delivery path.
func (s *Store) Deliver(ctx context.Context, id, wxid, openid, product string, fen int, notify bool) error {
	if wxid == "" {
		return ErrPayment
	}
	tx, err := s.beginThemeWrite(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	o, err := scanOrder(tx.QueryRowContext(ctx, selectOrder+"WHERE id=?", id))
	if err != nil {
		return err
	}
	_, price := ThemePrice(o.Theme)
	if price == 0 || price != fen || o.Fen != fen || o.OpenID != openid || o.Product != product {
		return ErrPayment
	}
	if o.WXID != "" {
		if o.WXID != wxid {
			return ErrPayment
		}
		return nil
	}
	if o.State != "pending" {
		return ErrPayment
	}
	state := "delivered"
	if notify {
		state = "ack_pending"
	}
	_, err = tx.ExecContext(ctx, "UPDATE mini_theme_orders SET state=?,wx_order_id=? WHERE id=?", state, wxid, id)
	if err != nil {
		return err
	}
	// A late payment may arrive after the pending window and an independent
	// points/free claim. Its refund must not revoke that permanent grant.
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_theme_ownership(user_id,theme,order_id,created)
		SELECT ?1,?2,?3,?4 WHERE NOT EXISTS (
			SELECT 1 FROM mini_theme_ownership WHERE user_id=?1 AND theme=?2 AND order_id IS NULL
		)`, o.User, o.Theme, id, time.Now().Unix())
	if err != nil {
		return err
	}
	return tx.Commit()
}
func (s *Store) Refund(ctx context.Context, id, wxid, openid, refundID string, fen int) error {
	if wxid == "" || refundID == "" {
		return ErrPayment
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE mini_theme_orders SET state='refunded', refund_id=?, wx_order_id=?
 WHERE id=? AND openid=? AND fen=? AND (wx_order_id IS NULL OR wx_order_id=?) AND (refund_id IS NULL OR refund_id=?)`, refundID, wxid, id, openid, fen, wxid, refundID)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return ErrPayment
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM mini_theme_ownership WHERE order_id=?", id); err != nil {
		return err
	}
	return tx.Commit()
}
func (s *Store) PendingOrders(ctx context.Context, now time.Time) ([]ThemeOrder, error) {
	rows, err := s.db.QueryContext(ctx, selectOrder+`WHERE state IN ('pending','ack_pending') AND created>=? AND checked<=? ORDER BY checked,created LIMIT 100`, now.Add(-7*24*time.Hour).Unix(), now.Add(-5*time.Minute).Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var orders []ThemeOrder
	for rows.Next() {
		o, err := scanOrder(rows)
		if err != nil {
			return nil, err
		}
		orders = append(orders, o)
	}
	return orders, rows.Err()
}
func (s *Store) Checked(ctx context.Context, id string, closed bool) error {
	_, err := s.db.ExecContext(ctx, `UPDATE mini_theme_orders SET checked=?,state=CASE WHEN ? AND state='pending' THEN 'closed' ELSE state END WHERE id=? AND state IN ('pending','ack_pending')`, time.Now().Unix(), closed, id)
	return err
}

func (s *Store) Acknowledge(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE mini_theme_orders SET state='delivered' WHERE id=? AND state='ack_pending'", id)
	return err
}
