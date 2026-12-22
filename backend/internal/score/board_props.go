package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

type BoardPropEvent struct {
	ID     int64  `json:"id"`
	Seat   int    `json:"seat"`
	Target int    `json:"target"`
	PropID string `json:"propId"`
	At     int64  `json:"at"`
}
type PropRequest struct {
	Game, Room, Actor, ID, Request string
	Epoch                          int64
	Target                         *int
	Price                          *int
	After                          *int64
	Cooldown, Burst, Window        int
}
type PropResult struct {
	Messages []BattleMessage  `json:"messages,omitempty"`
	Props    []BoardPropEvent `json:"props,omitempty"`
	Sequence int64            `json:"propSeq"`
	Now      int64            `json:"now"`
	Balance  int              `json:"balance"`
	Charged  int              `json:"charged"`
	Version  int64            `json:"-"`
	Notify   []string         `json:"-"`
	Replay   bool             `json:"-"`
}
type propSeat struct {
	seat, target, member int
	actors               []string
	version              int64
	holdem               *holdemRoom
}

func (c PropRequest) check(ctx context.Context, tx *sql.Tx, now int64, read bool) (p propSeat, err error) {
	if c.Actor == "" || c.Room == "" || c.After == nil || *c.After < 0 {
		return p, ErrInvalidInput
	}
	if !read && (strings.TrimSpace(c.Request) == "" || len(c.Request) > 96 || c.ID == "" || len(c.ID) > 40 || c.Price == nil || *c.Price < 0) {
		return p, ErrInvalidInput
	}
	switch c.Game {
	case "battle", "holdem":
		if read || c.Target == nil || *c.Target < 0 {
			return p, ErrInvalidInput
		}
		p.target = *c.Target
		if c.Game == "battle" {
			t, e := activeBattleTable(ctx, tx, c.Actor, c.Room, now, true)
			if e != nil {
				return p, e
			}
			if t.Epoch != c.Epoch {
				return p, ErrForbidden
			}
			p.actors = t.actors
			p.seat = t.Index
			if p.target >= len(p.actors) || p.target == p.seat {
				return p, ErrInvalidInput
			}
			var raw []byte
			if err = tx.QueryRowContext(ctx, "SELECT state FROM battle_rooms WHERE code=?", c.Room).Scan(&raw); err != nil {
				return
			}
			var r battleRoom
			if err = json.Unmarshal(raw, &r); err != nil {
				return
			}
			for _, i := range []int{p.seat, p.target} {
				if i >= len(r.Members) || slices.Contains(r.Scheduled, r.Members[i].ID) {
					return p, ErrForbidden
				}
			}
			p.version = r.Version
		} else {
			r, e := loadHoldem(ctx, tx, HoldemCommand{RoomID: c.Room}, now)
			if e != nil {
				return p, e
			}
			seat, e := r.chatSeat(c.Actor)
			if e != nil || seat.Epoch != c.Epoch || r.IdleUntil <= now {
				return p, ErrForbidden
			}
			if p.target >= len(r.Seats) || p.target == seat.Index {
				return p, ErrInvalidInput
			}
			if slices.Contains(r.Leaving, r.Seats[p.target]) || slices.Contains(r.Scheduled, r.Seats[p.target]) || slices.Contains(r.Scheduled, seat.MemberID) {
				return p, ErrForbidden
			}
			p = propSeat{seat.Index, p.target, seat.MemberID, r.targets(true), r.Version, r}
		}
	case "gomoku", "xiangqi":
		var raw []byte
		err = tx.QueryRowContext(ctx, "SELECT state FROM gomoku_rooms WHERE code=? AND expires_at>?", c.Room, now).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			return p, ErrRoomNotFound
		}
		if err != nil {
			return
		}
		var r gomokuRoom
		if err = json.Unmarshal(raw, &r); err != nil {
			return
		}
		if r.GameType == "" {
			r.GameType = "gomoku"
		}
		p.seat = slices.Index(r.Actors, c.Actor)
		if r.GameType != c.Game || p.seat < 0 || len(r.Actors) != 2 || r.Phase == "closed" || r.IdleUntil <= now {
			return p, ErrForbidden
		}
		if !read && (r.Phase != "playing" || r.Seconds > 0 && now >= r.StartedAt+int64(r.Seconds)*1000) {
			return p, ErrInvalidState
		}
		p.actors = r.Actors
		p.target = 1 - p.seat
		p.version = r.Version
	default:
		return p, ErrInvalidInput
	}
	return p, nil
}

// A nil commit performs a read-only preflight. Both passes check the current
// roster, epoch, cursor and rate limits. No game state or timers are written.
func (s *Service) PropEvents(ctx context.Context, c PropRequest, read bool, commit func(*sql.Tx) error) (out PropResult, err error) {
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	out.Now = now
	p, err := c.check(ctx, tx, now, read)
	if err != nil {
		return
	}
	out.Version = p.version
	table, key := "board_props", "code"
	where := "code=?"
	args := []any{c.Room}
	if c.Game == "holdem" || c.Game == "battle" {
		table = c.Game + "_chat"
		if c.Game == "holdem" {
			key = "room_id"
		}
		where = key + "=? AND epoch=?"
		args = append(args, c.Epoch)
	}
	err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(seq),0) FROM "+table+" WHERE "+where, args...).Scan(&out.Sequence)
	if err != nil {
		return
	}
	if *c.After > out.Sequence {
		return out, ErrInvalidInput
	}
	if !read {
		room := c.Game + ":" + c.Room
		fp := fmt.Sprintf("%d/%d/%d/%s/%d", c.Epoch, p.seat, p.target, c.ID, *c.Price)
		var prior, ref string
		err = tx.QueryRowContext(ctx, "SELECT fingerprint,room FROM prop_receipts WHERE actor=? AND request_id=?", c.Actor, c.Request).Scan(&prior, &ref)
		switch {
		case err == nil:
			if prior != fp || room != ref {
				return out, ErrActionIDReused
			}
			out.Replay = true
		case errors.Is(err, sql.ErrNoRows):
			var last int64
			var count int
			err = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(sent_at),0),COUNT(CASE WHEN sent_at>? THEN 1 END)
 FROM prop_receipts WHERE actor=? AND room=? AND sent_at>?`, now-int64(c.Window)*1000, c.Actor, room, now-60000).Scan(&last, &count)
			if err != nil {
				return
			}
			if last > 0 && now-last < int64(c.Cooldown) || count >= c.Burst {
				return out, ErrChatTooFast
			}
			if commit == nil {
				return out, nil
			}
			if err = commit(tx); err != nil {
				return
			}
			if _, err = tx.ExecContext(ctx, "DELETE FROM prop_receipts WHERE sent_at<?", now-(24*time.Hour).Milliseconds()); err != nil {
				return
			}
			if _, err = tx.ExecContext(ctx, "INSERT INTO prop_receipts VALUES(?,?,?,?,?)", c.Actor, c.Request, room, fp, now); err != nil {
				return
			}
			out.Sequence++
			switch c.Game {
			case "battle":
				_, err = tx.ExecContext(ctx, `INSERT INTO battle_chat(code,epoch,seq,seat,request_id,body,sticker,sent_at,target_seat,prop_id) VALUES(?,?,?,?,?,'',0,?,?,?)`, c.Room, c.Epoch, out.Sequence, p.seat, c.Request, now, p.target, c.ID)
			case "holdem":
				_, err = tx.ExecContext(ctx, `INSERT INTO holdem_chat(room_id,epoch,seq,member_id,seat,request_id,body,sticker,sent_at,target_seat,prop_id) VALUES(?,?,?,?,?,?,'',0,?,?,?)`, c.Room, c.Epoch, out.Sequence, p.member, p.seat, c.Request, now, p.target, c.ID)
			default:
				_, err = tx.ExecContext(ctx, `INSERT INTO board_props VALUES(?,?,?,?,?,?,?)`, c.Room, out.Sequence, p.seat, p.target, c.ID, c.Request, now)
			}
			if err != nil {
				return
			}
			if out.Sequence > battleChatLimit {
				if _, err = tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE "+where+" AND seq<=?", append(args, out.Sequence-battleChatLimit)...); err != nil {
					return
				}
			}
			out.Notify = p.actors
		default:
			return
		}
	}
	switch c.Game {
	case "battle":
		out.Messages, err = battleMessages(ctx, tx, c.Room, c.Epoch, *c.After)
	case "holdem":
		out.Messages, err = p.holdem.messages(ctx, tx, HoldemCommand{BattleCommand: BattleCommand{VoiceEpoch: c.Epoch, ChatAfter: c.After}})
	default:
		var rows *sql.Rows
		rows, err = tx.QueryContext(ctx, "SELECT seq,seat,target_seat,prop_id,sent_at FROM board_props WHERE code=? AND seq>? ORDER BY seq", c.Room, *c.After)
		if err != nil {
			return
		}
		defer rows.Close()
		for rows.Next() {
			var e BoardPropEvent
			if err = rows.Scan(&e.ID, &e.Seat, &e.Target, &e.PropID, &e.At); err != nil {
				return
			}
			out.Props = append(out.Props, e)
		}
		err = rows.Err()
	}
	if err == nil {
		err = tx.Commit()
	}
	return
}
