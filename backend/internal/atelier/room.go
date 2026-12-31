package atelier

import (
	"context"
	"database/sql"
	"strings"
	"time"
)

// Table is an authenticated projection of a three-card table. Neither the room
// key nor the association between account IDs and seat IDs is ever serialized.
type Table struct {
	Key, Self                            string
	Users                                map[string]string
	Started, Final, Locked, Participated bool
}
type Lookup func(context.Context, *sql.Tx, string, string, int64) (Table, error)

func (r Table) posterScope() string { return "poster:" + r.Key }

type Event struct {
	Seq         int64  `json:"seq"`
	ID          string `json:"id"`
	SenderID    string `json:"senderId"`
	RecipientID string `json:"recipientId"`
	Wish        string `json:"wish,omitempty"`
	CreatedAt   int64  `json:"createdAt"`
}
type Looks map[string]map[string]string
type RoomState struct {
	ThemeID int     `json:"themeId"`
	Poster  bool    `json:"poster"`
	Looks   Looks   `json:"looks"`
	Balance int     `json:"balance"`
	Events  []Event `json:"events"`
	Now     int64   `json:"now"`
}

func (s *Store) Room(ctx context.Context, uid, code string, after int64, lookup Lookup, now time.Time) (RoomState, error) {
	out := RoomState{Now: now.UnixMilli(), Events: []Event{}, Looks: Looks{}}
	if code == "" || after < 0 {
		return out, ErrInvalid
	}
	tx, err := s.begin(ctx, false)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if err = s.check(ctx, tx, uid, Rooms, "three-card"); err != nil {
		return out, err
	}
	if err = s.check(ctx, tx, uid, "three-card", ""); err != nil {
		return out, err
	}
	table, err := lookup(ctx, tx, uid, code, out.Now)
	if err != nil {
		return out, err
	}
	out.Balance, err = balance(ctx, tx, uid)
	if err != nil {
		return out, err
	}
	err = tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT theme FROM atelier_orders WHERE room=? AND theme>0),0),
 EXISTS(SELECT 1 FROM atelier_ownership WHERE user_id=? AND item='tool-poster' AND scope=?)`, table.Key, uid, table.posterScope()).Scan(&out.ThemeID, &out.Poster)
	if err != nil {
		return out, err
	}
	if s.check(ctx, tx, uid, Extras, "") != nil {
		out.Poster = false
	}
	show := s.check(ctx, tx, uid, Wardrobe, "three-card") == nil
	for seat, user := range table.Users {
		out.Looks[seat] = map[string]string{}
		if show {
			out.Looks[seat], err = s.publicLook(ctx, tx, user, "three-card", out.Now)
			if err != nil {
				return out, err
			}
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT seq,item,sender_seat,target_seat,wish,created_ms
 FROM atelier_orders WHERE room=? AND event=1 AND seq>? ORDER BY seq LIMIT 50`, table.Key, after)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var e Event
		if err = rows.Scan(&e.Seq, &e.ID, &e.SenderID, &e.RecipientID, &e.Wish, &e.CreatedAt); err != nil {
			return out, err
		}
		out.Events = append(out.Events, e)
	}
	return out, rows.Err()
}

func (s *Store) Looks(ctx context.Context, uid string, ids []string, now time.Time) (Looks, error) {
	if len(ids) == 0 || len(ids) > 32 {
		return nil, ErrInvalid
	}
	tx, err := s.begin(ctx, false)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if err = s.check(ctx, tx, uid, Wardrobe, ""); err != nil {
		return nil, err
	}
	out := Looks{}
	for _, id := range ids {
		if strings.TrimSpace(id) == "" || len(id) > 100 {
			return nil, ErrInvalid
		}
		if _, ok := out[id]; ok {
			continue
		}
		out[id], err = s.publicLook(ctx, tx, id, "", now.UnixMilli())
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (s *Store) publicLook(ctx context.Context, tx *sql.Tx, uid, placement string, now int64) (map[string]string, error) {
	if err := s.check(ctx, tx, uid, Wardrobe, placement); err != nil {
		if err == ErrRestricted || err == ErrMaintenance {
			return map[string]string{}, nil
		}
		return nil, err
	}
	owned, err := owns(ctx, tx, uid, "", now)
	if err != nil {
		return nil, err
	}
	if s.check(ctx, tx, uid, Extras, "") != nil {
		delete(owned, "pass-month")
		delete(owned, "pass-week")
	}
	return wearing(ctx, tx, uid, owned, true)
}
