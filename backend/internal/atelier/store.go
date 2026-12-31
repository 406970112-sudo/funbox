package atelier

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strconv"
	"time"

	"my-first-expo-app/backend/internal/pointtasks"
)

var (
	ErrInvalid      = errors.New("atelier_invalid")
	ErrInsufficient = errors.New("points_insufficient")
	ErrPrice        = errors.New("atelier_price_changed")
	ErrForbidden    = errors.New("atelier_forbidden")
	ErrOwned        = errors.New("atelier_owned")
	ErrExpired      = errors.New("atelier_expired")
	ErrReused       = errors.New("atelier_request_reused")
	ErrRate         = errors.New("rate_limited")
	ErrRestricted   = errors.New("mini_feature_restricted")
	ErrMaintenance  = errors.New("mini_feature_maintenance")
)

// Monetary amounts live in mini_points only. Orders are permanent receipts for
// retries, gifts, and room events. Room scopes use the private immutable table
// instance key, never the reusable six-digit invitation code.
const Schema = `
CREATE TABLE IF NOT EXISTS atelier_orders (
 seq INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, item TEXT NOT NULL, label TEXT NOT NULL,
 kind TEXT NOT NULL, days INTEGER NOT NULL, created_ms INTEGER NOT NULL, recipient TEXT NOT NULL DEFAULT '',
 wish TEXT NOT NULL DEFAULT '', room TEXT NOT NULL DEFAULT '', sender_seat TEXT NOT NULL DEFAULT '',
 target_seat TEXT NOT NULL DEFAULT '', event INTEGER NOT NULL DEFAULT 0, theme INTEGER NOT NULL DEFAULT 0,
 UNIQUE(user_id,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS atelier_one_theme ON atelier_orders(room) WHERE theme>0;
CREATE INDEX IF NOT EXISTS atelier_room_events ON atelier_orders(room,seq) WHERE event=1;
CREATE INDEX IF NOT EXISTS atelier_recipient ON atelier_orders(recipient,seq DESC) WHERE recipient<>'';
CREATE INDEX IF NOT EXISTS atelier_sender ON atelier_orders(user_id,created_ms) WHERE event=1;
CREATE TABLE IF NOT EXISTS atelier_ownership (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, item TEXT NOT NULL,
 scope TEXT NOT NULL, until_ms INTEGER NOT NULL DEFAULT 0 CHECK(until_ms>=0),
 PRIMARY KEY(user_id,scope,item)
);
CREATE TABLE IF NOT EXISTS atelier_equipped (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, slot TEXT NOT NULL,
 item TEXT NOT NULL, PRIMARY KEY(user_id,slot)
);
CREATE TABLE IF NOT EXISTS atelier_favorites (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, item TEXT NOT NULL,
 PRIMARY KEY(user_id,item)
);`

// Check returns a valid entry placement on the transaction's SQLite snapshot.
// It must never open another database connection.
type Check func(context.Context, *sql.Tx, string, string, string) (string, error)
type Store struct {
	db     *sql.DB
	access Check
}

func New(db *sql.DB, check Check) *Store { return &Store{db, check} }

func (s *Store) check(ctx context.Context, tx *sql.Tx, uid, feature, placement string) error {
	_, err := s.access(ctx, tx, uid, feature, placement)
	return err
}

func (s *Store) destination(ctx context.Context, tx *sql.Tx, uid, target string) (string, error) {
	if target == "three-card" {
		if err := s.check(ctx, tx, uid, Rooms, "three-card"); err != nil {
			return "", err
		}
	} else if err := s.check(ctx, tx, uid, Wardrobe, "points"); err != nil {
		// The game and notebook hosts read their equipped skins only when
		// both points entries are visible. Extras has a single "points" entry.
		return "", err
	}
	return s.access(ctx, tx, uid, target, "")
}

type Scope struct {
	RoomID   string `json:"roomId,omitempty"`
	MeetupID string `json:"meetupId,omitempty"`
	Year     int    `json:"year,omitempty"`
}

type Ownership struct {
	Until int64 `json:"until"`
}
type Gift struct {
	ID         string `json:"id"`
	Seq        int64  `json:"seq"`
	SenderID   string `json:"senderId"`
	SenderName string `json:"senderName"`
	Wish       string `json:"wish"`
	Days       int    `json:"days"`
	CreatedAt  int64  `json:"createdAt"`
}
type State struct {
	Balance  int                  `json:"balance"`
	Owned    map[string]Ownership `json:"owned"`
	Equipped map[string]string    `json:"equipped"`
	Saved    []string             `json:"saved"`
	Gifts    []Gift               `json:"gifts"`
	Catalog  []Product            `json:"catalog"`
	Now      int64                `json:"now"`
}

func (s *Store) begin(ctx context.Context, write bool) (*sql.Tx, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	if write {
		// Acquire SQLite's write lock before reading wallet, receipt or ownership.
		// This also serializes concurrent requests on separate application instances.
		if _, err = tx.ExecContext(ctx, "UPDATE atelier_orders SET seq=seq WHERE 0"); err != nil {
			tx.Rollback()
			return nil, err
		}
	}
	return tx, nil
}

func balance(ctx context.Context, tx *sql.Tx, uid string) (int, error) {
	var n int
	err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(delta),0)-COALESCE((SELECT amount FROM mini_match_holds WHERE user_id=?1),0)
 FROM mini_points_ledger WHERE user_id=?1`, uid).Scan(&n)
	return n, err
}

func yearKey(y int, now time.Time) (string, error) {
	current := now.In(pointtasks.Beijing).Year()
	if y == 0 {
		y = current
	}
	if y < current-1 || y > current {
		return "", ErrInvalid
	}
	return "year:" + strconv.Itoa(y), nil
}

func owns(ctx context.Context, tx *sql.Tx, uid, scope string, now int64) (map[string]Ownership, error) {
	rows, err := tx.QueryContext(ctx, `SELECT item,until_ms FROM atelier_ownership WHERE user_id=? AND scope=? AND (until_ms=0 OR until_ms>?)`, uid, scope, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]Ownership{}
	for rows.Next() {
		var id string
		var o Ownership
		if err = rows.Scan(&id, &o.Until); err != nil {
			return nil, err
		}
		out[id] = o
	}
	return out, rows.Err()
}

func wearing(ctx context.Context, tx *sql.Tx, uid string, owned map[string]Ownership, personalOnly bool) (map[string]string, error) {
	out := map[string]string{}
	rows, err := tx.QueryContext(ctx, "SELECT slot,item FROM atelier_equipped WHERE user_id=?", uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var slot, id string
		if err = rows.Scan(&slot, &id); err != nil {
			return nil, err
		}
		if p, ok := products[id]; ok && p.Slot == slot && (!personalOnly || p.usage == personal) && p.available(owned) {
			out[slot] = id
		}
	}
	return out, rows.Err()
}

func (s *Store) State(ctx context.Context, uid string, scope Scope, lookup Lookup, now time.Time) (State, error) {
	tx, err := s.begin(ctx, false)
	if err != nil {
		return State{}, err
	}
	defer tx.Rollback()
	return s.state(ctx, tx, uid, scope, lookup, now)
}

func (s *Store) state(ctx context.Context, tx *sql.Tx, uid string, scope Scope, lookup Lookup, now time.Time) (State, error) {
	out := State{Saved: []string{}, Gifts: []Gift{}, Now: now.UnixMilli()}
	allowed := map[string]bool{}
	var denied error
	for _, feature := range []string{Wardrobe, Extras, Rooms} {
		err := s.check(ctx, tx, uid, feature, "")
		if err == nil {
			allowed[feature] = true
			continue
		}
		if err != ErrRestricted && err != ErrMaintenance {
			return State{}, err
		}
		if denied == nil || err == ErrMaintenance {
			denied = err
		}
	}
	if len(allowed) == 0 {
		return State{}, denied
	}
	var err error
	out.Balance, err = balance(ctx, tx, uid)
	if err != nil {
		return State{}, err
	}
	out.Owned, err = owns(ctx, tx, uid, "", out.Now)
	if err != nil {
		return State{}, err
	}
	y, err := yearKey(scope.Year, now)
	if err != nil {
		return State{}, err
	}
	scopes := []string{y}
	if scope.MeetupID != "" {
		scopes = append(scopes, "meetup:"+scope.MeetupID)
	}
	if scope.RoomID != "" {
		if err = s.check(ctx, tx, uid, Rooms, "three-card"); err != nil {
			return State{}, err
		}
		room, err := lookup(ctx, tx, uid, scope.RoomID, out.Now)
		if err != nil {
			return State{}, err
		}
		scopes = append(scopes, room.posterScope())
	}
	for _, key := range scopes {
		o, err := owns(ctx, tx, uid, key, out.Now)
		if err != nil {
			return State{}, err
		}
		for id, v := range o {
			out.Owned[id] = v
		}
	}
	visible := func(p Product) bool {
		if !allowed[p.Feature] {
			return false
		}
		switch p.usage {
		case pass, friend:
			return allowed[Wardrobe]
		case poster:
			return allowed[Rooms]
		default:
			return true
		}
	}
	for id := range out.Owned {
		if !visible(products[id]) {
			delete(out.Owned, id)
		}
	}
	// Resolve each destination once. A temporary game closure blocks new
	// purchases without hiding a purchased item or clearing its equipped slot.
	placements := map[string]string{}
	for _, p := range catalog {
		if !visible(p) {
			continue
		}
		if key := p.destination(); key != "" {
			if _, seen := placements[key]; !seen {
				placement, err := s.destination(ctx, tx, uid, key)
				if err != nil && err != ErrRestricted && err != ErrMaintenance {
					return State{}, err
				}
				placements[key] = placement
			}
			p.TargetPlacement = placements[key]
			p.Unavailable = p.TargetPlacement == ""
		}
		if p.usage == set {
			price, all := p.setPrice(out.Owned)
			p.OriginalPrice = p.Prices[0]
			p.Prices = []int{price}
			if all {
				out.Owned[p.ID] = Ownership{}
			}
		}
		out.Catalog = append(out.Catalog, p)
	}
	out.Equipped, err = wearing(ctx, tx, uid, out.Owned, false)
	if err != nil {
		return State{}, err
	}
	if !allowed[Wardrobe] {
		for slot, id := range out.Equipped {
			if products[id].Feature == Wardrobe {
				delete(out.Equipped, slot)
			}
		}
	}
	rows, err := tx.QueryContext(ctx, "SELECT item FROM atelier_favorites WHERE user_id=? ORDER BY rowid DESC", uid)
	if err != nil {
		return State{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return State{}, err
		}
		if visible(products[id]) {
			out.Saved = append(out.Saved, id)
		}
	}
	if err = rows.Err(); err != nil {
		return State{}, err
	}
	rows, err = tx.QueryContext(ctx, `SELECT o.seq,o.item,o.user_id,u.display_name,o.wish,o.days,o.created_ms
 FROM atelier_orders o JOIN users u ON u.id=o.user_id
 WHERE o.recipient=? AND o.recipient<>'' AND o.room='' ORDER BY o.seq DESC LIMIT 100`, uid)
	if err != nil {
		return State{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var g Gift
		if err = rows.Scan(&g.Seq, &g.ID, &g.SenderID, &g.SenderName, &g.Wish, &g.Days, &g.CreatedAt); err != nil {
			return State{}, err
		}
		if visible(products[g.ID]) {
			out.Gifts = append(out.Gifts, g)
		}
	}
	return out, rows.Err()
}

func (s *Store) Equip(ctx context.Context, uid, id string, remove bool, now time.Time) error {
	tx, err := s.begin(ctx, true)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if id == "all" {
		if !remove {
			return ErrInvalid
		}
		if err = s.check(ctx, tx, uid, Wardrobe, ""); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM atelier_equipped WHERE user_id=? AND slot IN ('frame','nick','card','bubble','entry','win')`, uid); err != nil {
			return err
		}
		return tx.Commit()
	}
	ids := []string{id}
	if id == "set" {
		ids = setParts
	}
	p := products[ids[0]]
	if p.usage != personal && p.usage != permanent {
		return ErrInvalid
	}
	if err = s.check(ctx, tx, uid, p.Feature, ""); err != nil {
		return err
	}
	owned, err := owns(ctx, tx, uid, "", now.UnixMilli())
	if err != nil {
		return err
	}

	for _, id := range ids {
		p := products[id]
		if remove {
			_, err = tx.ExecContext(ctx, "DELETE FROM atelier_equipped WHERE user_id=? AND slot=? AND item=?", uid, p.Slot, id)
		} else {
			if !p.available(owned) {
				return ErrForbidden
			}
			if _, ok := owned[id]; !ok {
				if err = s.check(ctx, tx, uid, Extras, ""); err != nil {
					return err
				}
			}
			_, err = tx.ExecContext(ctx, `INSERT INTO atelier_equipped(user_id,slot,item) VALUES(?,?,?)
    ON CONFLICT(user_id,slot) DO UPDATE SET item=excluded.item`, uid, p.Slot, id)
		}
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) Favorite(ctx context.Context, uid, id string, saved bool) error {
	p := products[id]
	if !slices.Contains([]string{personal, set, permanent, pass, invitation, year, poster}, p.usage) {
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
	if saved {
		_, err = tx.ExecContext(ctx, `INSERT INTO atelier_favorites(user_id,item) VALUES(?,?) ON CONFLICT DO NOTHING`, uid, id)
	} else {
		_, err = tx.ExecContext(ctx, "DELETE FROM atelier_favorites WHERE user_id=? AND item=?", uid, id)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}
