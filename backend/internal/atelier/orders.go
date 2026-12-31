package atelier

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

type Order struct {
	Scope
	ID        string `json:"id"`
	Days      int    `json:"days"`
	Expected  *int   `json:"expectedPrice"`
	Request   string `json:"requestId"`
	Recipient string `json:"recipientId,omitempty"`
	Wish      string `json:"wish,omitempty"`
}

// Theme is deliberately smaller than Order. Only a successful first deal may
// charge a table theme. The game supplies owner, receipt and room identity.
type Theme struct {
	ID       string `json:"id"`
	Expected *int   `json:"expectedPrice"`
}

type receipt struct {
	payer, recipient, scope, room, seat, target, kind, label string
	price                                                    int
	event                                                    bool
}

func (o Order) valid() bool {
	return o.ID != "" && o.Expected != nil && *o.Expected >= 0 && strings.TrimSpace(o.Request) != "" && len(o.Request) <= 128 &&
		len(o.Recipient) <= 100 && len(o.RoomID) <= 64 && len(o.MeetupID) <= 100 && slices.Contains(wishes, o.Wish) &&
		(o.Wish == "" || o.Recipient != "")
}

func replay(ctx context.Context, tx *sql.Tx, uid string, o Order) (bool, error) {
	var saved string
	err := tx.QueryRowContext(ctx, `SELECT fingerprint FROM atelier_orders WHERE user_id=? AND request_id=?`, uid, o.Request).Scan(&saved)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if saved != o.fingerprint() {
		return false, ErrReused
	}
	return true, nil
}

func (o Order) fingerprint() string {
	// The input struct only contains strings and integers. Normalize field order,
	// not semantics: a retry with a different price or recipient is not a replay.
	raw, _ := json.Marshal(o)
	return string(raw)
}

func (s *Store) Buy(ctx context.Context, uid string, o Order, lookup Lookup, now time.Time) error {
	p, ok := products[o.ID]
	if !ok || p.usage == theme || !o.valid() {
		return ErrInvalid
	}
	tx, err := s.begin(ctx, true)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = s.check(ctx, tx, uid, p.Feature, ""); err != nil {
		return err
	}
	if ok, err := replay(ctx, tx, uid, o); err != nil || ok {
		return err
	}
	if p.SaleUntil > 0 && p.SaleUntil <= now.UnixMilli() {
		return ErrExpired
	}
	price, err := p.price(o.Days)
	if err != nil {
		return err
	}
	r := receipt{payer: uid, kind: p.Kind, label: p.Name, price: price}
	if err = s.resolve(ctx, tx, &r, p, o, lookup, now); err != nil {
		return err
	}
	owner := uid
	if r.recipient != "" {
		owner = r.recipient
	}
	current, err := owns(ctx, tx, owner, r.scope, now.UnixMilli())
	if err != nil {
		return err
	}
	grants := []string{p.ID}
	switch p.usage {
	case set:
		var complete bool
		r.price, complete = p.setPrice(current)
		if complete {
			return ErrOwned
		}
		grants = setParts
	case gift, friend:
		grants = nil
	default:
		if owned, ok := current[p.ID]; ok && owned.Until == 0 {
			return ErrOwned
		}
	}
	if err = record(ctx, tx, r, p, o, now.UnixMilli()); err != nil {
		return err
	}
	for _, id := range grants {
		until := int64(0)
		if o.Days > 0 {
			until = max(current[id].Until, now.UnixMilli()) + int64(o.Days)*86400000
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO atelier_ownership(user_id,item,scope,until_ms)
   VALUES(?,?,?,?) ON CONFLICT(user_id,scope,item) DO UPDATE SET until_ms=excluded.until_ms`, owner, id, r.scope, until)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) resolve(ctx context.Context, tx *sql.Tx, r *receipt, p Product, o Order, lookup Lookup, now time.Time) error {
	if (o.RoomID != "" && p.usage != gift && p.usage != friend && p.usage != poster) ||
		(o.MeetupID != "" && p.usage != invitation) || (o.Year != 0 && p.usage != year) ||
		(o.Recipient != "" && p.usage != personal && p.usage != friend) ||
		(p.usage == friend && o.Recipient == "") {
		return ErrInvalid
	}
	if target := p.destination(); target != "" {
		if _, err := s.destination(ctx, tx, r.payer, target); err != nil {
			return err
		}
	}
	switch p.usage {
	case pass:
		return s.check(ctx, tx, r.payer, Wardrobe, "")
	case year:
		if o.Year == 0 {
			return ErrInvalid
		}
		var err error
		r.scope, err = yearKey(o.Year, now)
		return err
	case invitation:
		if o.MeetupID == "" {
			return ErrInvalid
		}
		var ok bool
		err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM meetups WHERE id=? AND host_id=? AND status='open' AND starts_at>?)`, o.MeetupID, r.payer, now.Unix()-86400).Scan(&ok)
		if err != nil {
			return err
		}
		if !ok {
			return ErrForbidden
		}
		r.scope = "meetup:" + o.MeetupID
		return nil
	case personal, friend:
		if o.RoomID == "" {
			if o.Recipient == "" {
				return nil
			}
			if p.usage == friend {
				if err := s.check(ctx, tx, r.payer, Wardrobe, ""); err != nil {
					return err
				}
				if err := s.check(ctx, tx, o.Recipient, Wardrobe, ""); err != nil {
					return ErrForbidden
				}
			}
			if o.Recipient == r.payer {
				return ErrForbidden
			}
			var ok bool
			err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM friendships WHERE user_one_id=? AND user_two_id=?)`, min(o.Recipient, r.payer), max(o.Recipient, r.payer)).Scan(&ok)
			if err != nil {
				return err
			}
			if !ok {
				return ErrForbidden
			}
			if err = s.check(ctx, tx, o.Recipient, p.Feature, ""); err != nil {
				return ErrForbidden
			}
			r.recipient = o.Recipient
			r.kind = "好友礼物"
			r.label = "赠送 · " + p.Name
			return nil
		}
	}
	if p.usage != gift && p.usage != friend && p.usage != poster {
		return nil
	}
	if o.RoomID == "" {
		return ErrInvalid
	}
	if p.usage == friend {
		if _, err := s.destination(ctx, tx, r.payer, "three-card"); err != nil {
			return err
		}
	}
	room, err := lookup(ctx, tx, r.payer, o.RoomID, now.UnixMilli())
	if err != nil {
		return err
	}
	if !room.Started || room.Locked {
		return ErrForbidden
	}
	r.room = room.Key
	r.seat = room.Self
	if p.usage == poster {
		if !room.Final || !room.Participated {
			return ErrForbidden
		}
		r.scope = room.posterScope()
		return nil
	}
	if p.usage == friend {
		recipient := room.Users[o.Recipient]
		if recipient == "" || recipient == r.payer {
			return ErrForbidden
		}
		r.target = o.Recipient
	}
	r.event = true
	var recent bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM atelier_orders WHERE user_id=? AND event=1 AND created_ms>?)`, r.payer, now.UnixMilli()-2000).Scan(&recent); err != nil {
		return err
	}
	if recent {
		return ErrRate
	}
	return nil
}

func record(ctx context.Context, tx *sql.Tx, r receipt, p Product, o Order, at int64) error {
	if r.price != *o.Expected {
		return ErrPrice
	}
	if r.price > 0 {
		available, err := balance(ctx, tx, r.payer)
		if err != nil {
			return err
		}
		if available < r.price {
			return ErrInsufficient
		}
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO atelier_orders(user_id,request_id,fingerprint,item,label,kind,days,created_ms,recipient,wish,room,sender_seat,target_seat,event,theme)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, r.payer, o.Request, o.fingerprint(), p.ID, r.label, r.kind, o.Days, at, r.recipient, o.Wish, r.room, r.seat, r.target, r.event, p.themeNumber())
	if err != nil {
		return err
	}
	seq, err := res.LastInsertId()
	if err != nil {
		return err
	}
	// A bundle's last piece can be fully offset. The receipt still exists, but
	// zero-value entries must not appear as debits, rewards, or extra sales.
	if r.price != 0 {
		_, err = tx.ExecContext(ctx, `INSERT INTO mini_points(user_id,atelier_order,delta,created) VALUES(?,?,?,?)`, r.payer, seq, -r.price, at/1000)
	}
	return err
}

// StartTheme runs under the score service's transaction and receipt lock.
// It never owns a transaction, so a failed deal cannot leave a paid room.
func (s *Store) StartTheme(ctx context.Context, tx *sql.Tx, uid, room, request string, in Theme, now int64) error {
	p := products[in.ID]
	o := Order{ID: in.ID, Expected: in.Expected, Request: request, Scope: Scope{RoomID: room}}
	if p.usage != theme || uid == "" || room == "" || !o.valid() {
		return ErrInvalid
	}
	if _, err := s.destination(ctx, tx, uid, p.destination()); err != nil {
		return err
	}
	if ok, err := replay(ctx, tx, uid, o); err != nil || ok {
		return err
	}
	var exists bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM atelier_orders WHERE room=? AND theme>0)`, room).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return ErrOwned
	}
	return record(ctx, tx, receipt{payer: uid, room: room, price: p.Prices[0], label: p.Name, kind: p.Kind}, p, o, now)
}
