package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/roles"
)

type MatchCharge struct {
	Number int    `json:"number"`
	Name   string `json:"name"`
	Cost   int    `json:"cost"`
	Target string `json:"target"`
}

// A bounded receipt list survives reconnects, but only the sender sees it.
// The pending wallet rows, not this display history, fund settlement.
func (m *PointsMatch) visible(id int) *PointsMatch {
	if m == nil {
		return nil
	}
	view := *m
	view.Players = make(map[int]*MatchPlayer, len(m.Players))
	for member, player := range m.Players {
		p := *player
		if member != id {
			p.Charges = nil
		}
		view.Players[member] = &p
	}
	return &view
}

// matchFunds is derived from the persisted seat and live hand inside the
// event transaction. A completed hand's contributions are already in Balance.
type matchFunds struct {
	player       *MatchPlayer
	key          string
	number, paid int
	playing      bool
	battle       *battleRoom
	holdem       *holdemRoom
	seat         int
}

func battleFunds(r *battleRoom, seat int) (*matchFunds, error) {
	if r.Match == nil {
		return nil, nil
	}
	if r.Match.Done || seat < 0 || seat >= len(r.Members) {
		return nil, ErrForbidden
	}
	p := r.Match.Players[r.Members[seat].ID]
	if p == nil || p.Settled || p.Leaving || p.Exit != "" {
		return nil, ErrForbidden
	}
	f := &matchFunds{player: p, key: r.ChatID, battle: r, seat: seat}
	if r.Joker != nil {
		// One fixed entry per seat, reserved from admission through settlement.
		f.playing, f.paid, f.number = true, matchMinimum, 1
		if p.Balance < matchMinimum {
			return nil, ErrBalancesNotZero
		}
		return f, nil
	}
	if h := r.Hand; h != nil {
		f.number = h.Number
		if h.Turn >= 0 {
			if seat >= len(h.Players) || h.Players[seat].ID != p.ID {
				return nil, ErrBalancesNotZero
			}
			paid := h.Players[seat].Paid
			if h.Sangong != nil {
				paid = float64(h.Players[seat].Reserved)
			}
			if r.Mahjong != nil {
				paid = max(0, -h.Players[seat].Net)
			}
			if paid != float64(int(paid)) || paid < 0 || paid > float64(p.Balance) {
				return nil, ErrBalancesNotZero
			}
			f.playing, f.paid = true, int(paid)
		}
	}
	return f, nil
}

func holdemFunds(r *holdemRoom, seat int) (*matchFunds, error) {
	if r.Match == nil {
		return nil, nil
	}
	if r.Match.Done || seat < 0 || seat >= len(r.Seats) {
		return nil, ErrForbidden
	}
	p := r.Match.Players[r.Seats[seat]]
	if p == nil || p.Settled || p.Leaving || p.Exit != "" {
		return nil, ErrForbidden
	}
	f := &matchFunds{player: p, key: r.ID, number: r.Completed, holdem: r, seat: seat}
	if d := r.Deal; d != nil {
		if seat >= len(d.Players) || d.Players[seat].ID != p.ID || d.Players[seat].Stack != p.Balance || d.Players[seat].Paid > p.Balance {
			return nil, ErrBalancesNotZero
		}
		f.playing, f.number, f.paid = true, d.Number, d.Players[seat].Paid
	}
	return f, nil
}

func (f *matchFunds) available() int {
	return f.player.Balance - f.paid
}

func (f *matchFunds) save(ctx context.Context, tx *sql.Tx, now int64) (int64, error) {
	if r := f.battle; r != nil {
		if r.Mahjong != nil && !r.Mahjong.Hand.Done {
			r.Mahjong.Hand.setBalance(f.seat, f.player.Balance)
		}
		r.Version++
		return r.Version, r.persist(ctx, tx, now)
	}
	r := f.holdem
	before := r.checkpoint()
	if r.Deal != nil {
		r.Deal.StackLimited = true
		r.Deal.Players[f.seat].Stack = f.player.Balance
	}
	r.Version++
	return r.Version, r.persist(ctx, tx, before, now)
}

func (f *matchFunds) useProp(ctx context.Context, tx *sql.Tx, c PropRequest, out *PropResult, now int64) error {
	if c.ID == "heart" && c.ReplyTo > 0 {
		return nil
	}
	uid, ok := strings.CutPrefix(c.Actor, "u:")
	if !ok || uid == "" {
		return ErrUnauthorized
	}
	available := f.available()
	if !f.playing {
		// Reserve a point for the next ante or blind. Zero-stack players
		// are eliminated at the end of a hand, never mid-invitation.
		available--
		if r := f.battle; r != nil && r.Sangong != nil {
			// Keep a minimum wager at the highest multiplier for each
			// active seat, including the dealer's share for open seats.
			highest := r.Sangong.snapshot().maxFactor()
			available = f.available() - highest
			seats := r.sangongSeats()
			if len(seats) != 0 && seats[r.sangongStarter(seats)].ID == f.player.ID {
				n := len(seats)
				if r.Hand == nil {
					n = r.Limit
				}
				available = f.available() - (n-1)*highest
			}
		}
	}
	order := miniadmin.PropOrder{ID: c.ID, Request: c.Request, Room: c.Game + ":" + c.Room, Expected: c.Price}
	name, err := miniadmin.ReserveMatchProp(ctx, tx, uid, f.key, order, available, now/1000)
	if err != nil || *c.Price == 0 {
		return err
	}
	var target string
	if f.battle != nil {
		target = f.battle.Members[*c.Target].Name
	} else {
		target = f.holdem.People[f.holdem.Seats[*c.Target]].Name
	}
	p := f.player
	p.Balance -= *c.Price
	p.Spent += *c.Price
	p.Charges = append(p.Charges, MatchCharge{Number: f.number, Name: name, Cost: *c.Price, Target: target})
	if len(p.Charges) > 20 {
		p.Charges = p.Charges[len(p.Charges)-20:]
	}
	out.Version, err = f.save(ctx, tx, now)
	if err != nil {
		return err
	}
	out.RoomVersion, out.Charged, out.Balance = out.Version, *c.Price, f.available()
	return nil
}

type MatchGuideResult struct {
	miniadmin.AddGuideResult
	RoomVersion   int64    `json:"roomVersion,omitempty"`
	TableBalance  int      `json:"tableBalance,omitempty"`
	Notify        []string `json:"-"`
	NotifyVersion int64    `json:"-"`
	MediaReset    bool     `json:"-"`
}

// ObserveMatchAddGuide runs on the room connection so a move, prop, exit or
// another device's claim cannot race the balance and hold update. The room ID
// is immutable across reuse of the six-digit code. Late awards stay in wallet.
func (s *Service) ObserveMatchAddGuide(ctx context.Context, uid string, role roles.Role, session [32]byte, added bool, game, roomID, code string) (MatchGuideResult, error) {
	var out MatchGuideResult
	if (game != "battle" && game != "holdem") || roomID == "" || !battleCode.MatchString(code) {
		return out, ErrInvalidInput
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	now := s.now()
	var funds *matchFunds
	if added {
		funds, err = out.prepareGuide(ctx, tx, uid, game, roomID, code, now.UnixMilli())
		if err != nil {
			return MatchGuideResult{}, err
		}
	}
	out.AddGuideResult, err = miniadmin.ObserveAddGuideTx(ctx, tx, uid, role, "points", session, added, now)
	if err != nil {
		return MatchGuideResult{}, err
	}
	if out.Gain > 0 && funds != nil {
		p := funds.player
		if p.Reward != 0 {
			return MatchGuideResult{}, ErrBalancesNotZero
		}
		var held int
		err = tx.QueryRowContext(ctx, `UPDATE mini_match_holds SET amount=amount+?
			WHERE user_id=? AND match_id=? AND member_id=? AND amount=? RETURNING amount`, out.Gain, uid, roomID, p.ID, p.Initial).Scan(&held)
		if errors.Is(err, sql.ErrNoRows) || err == nil && held != p.Initial+out.Gain {
			return MatchGuideResult{}, ErrBalancesNotZero
		}
		if err != nil {
			return MatchGuideResult{}, err
		}
		// ObserveAddGuideTx returned spendable points before extending the
		// hold. The newly seated credit is available only on this table.
		out.Balance -= out.Gain
		p.Reward = out.Gain
		p.Balance += out.Gain
		out.RoomVersion, err = funds.save(ctx, tx, now.UnixMilli())
		if err != nil {
			return MatchGuideResult{}, err
		}
		out.TableBalance, out.NotifyVersion = funds.available(), out.RoomVersion
	}
	if err = tx.Commit(); err != nil {
		return MatchGuideResult{}, err
	}
	if out.NotifyVersion == 0 {
		out.Notify = nil
	}
	return out, nil
}

// Resolve past deadlines before posting the credit. Otherwise a delayed claim
// could rescue a player who had already lost their last ante. The HTTP layer
// also publishes those transitions when only the account receives the award.
func (out *MatchGuideResult) prepareGuide(ctx context.Context, tx *sql.Tx, uid, game, roomID, code string, now int64) (*matchFunds, error) {
	var member int
	err := tx.QueryRowContext(ctx, "SELECT member_id FROM mini_match_holds WHERE user_id=? AND match_id=?", uid, roomID).Scan(&member)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	actor := "u:" + uid
	var f *matchFunds
	if game == "battle" {
		var raw []byte
		err = tx.QueryRowContext(ctx, "SELECT state FROM battle_rooms WHERE code=? AND expires_at>? AND idle_until_ms>?", code, now, now).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		var r battleRoom
		if err = json.Unmarshal(raw, &r); err != nil {
			return nil, err
		}
		if r.ChatID != roomID || r.Hand == nil || r.Final != nil || r.Closed || r.Match == nil || !slices.Contains(r.Actors, actor) {
			return nil, nil
		}
		out.Notify = slices.Clone(r.Actors)
		before := len(r.Records)
		changed, e := r.advanceDeadlines(ctx, tx, now)
		if e != nil {
			return nil, e
		}
		if changed {
			r.WaitBase = 0
			r.Version++
			if err = r.persist(ctx, tx, now); err != nil {
				return nil, err
			}
			for _, h := range r.Records[before:] {
				if err = r.recordTask(ctx, tx, h); err != nil {
					return nil, err
				}
			}
			out.NotifyVersion = r.Version
		}
		f, err = battleFunds(&r, slices.Index(r.Actors, actor))
	} else {
		r, e := loadHoldem(ctx, tx, HoldemCommand{RoomID: roomID, BattleCommand: BattleCommand{Code: code}}, now)
		if errors.Is(e, ErrRoomNotFound) {
			return nil, nil
		}
		if e != nil {
			return nil, e
		}
		if r.terminal() || r.Match == nil || r.IdleUntil <= now || r.Phase == "waiting" || r.id(actor) != member {
			return nil, nil
		}
		before := r.checkpoint()
		out.Notify = before.targets
		if r.nextDue() <= now {
			if err = r.advance(ctx, tx, now); err != nil {
				return nil, err
			}
			// Keep this transaction under the caller's control, including
			// rollback if the subsequent claim or reservation fails.
			if err = r.persist(ctx, tx, before, now); err != nil {
				return nil, err
			}
			out.NotifyVersion, out.MediaReset = r.Version, r.Epoch != before.epoch
		}
		f, err = holdemFunds(r, slices.Index(r.Seats, member))
	}
	if errors.Is(err, ErrForbidden) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if f.player.ID != member {
		return nil, ErrBalancesNotZero
	}
	return f, nil
}
