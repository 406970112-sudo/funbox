package score

import "slices"

// The four-seat table shares Battle's transaction, receipts, invitations,
// voice epochs and points holds. The wall and concealed tiles only exist in
// the persisted room, never in the public BattleState or previous-hand ledger.
type sichuanDeal struct {
	Hand     *SichuanHand
	Auto     [4]bool
	NextAuto int64
}

func (r *battleRoom) gameKey() string {
	if r.Joker != nil {
		return "joker"
	}
	if r.Sangong != nil {
		return "sangong"
	}
	if r.Rules != nil {
		return "sichuan"
	}
	return "three-card"
}

func (r *battleRoom) dealSichuan(now int64) error {
	if len(r.Members) != 4 || r.Rules == nil {
		return ErrInvalidState
	}
	var balances [4]int
	players := make([]BattlePlayer, 4)
	for i, m := range r.Members {
		if r.Match != nil {
			balances[i] = r.Match.stack(m.ID)
			if balances[i] <= 0 || r.Match.exited(m.ID) {
				return ErrInvalidState
			}
		}
		players[i].BattleSeat = m
	}
	h, err := newSichuanHand(len(r.Records)+1, *r.Rules, balances, now)
	if err != nil {
		return err
	}
	r.Mahjong = &sichuanDeal{Hand: h}
	r.Hand = &BattleHand{Number: h.Number, Players: players, Events: []BattleEvent{{At: now, Kind: "sichuan"}}}
	r.Continue = nil
	r.syncSichuan(now)
	return nil
}

// Battle's clock and rematch machinery use a negative turn as the end marker.
// During simultaneous exchanges/choices the player-specific view carries the
// actual turn (-1); only the shared lifecycle marker needs a nonnegative value.
func (r *battleRoom) syncSichuan(now int64) {
	d, b := r.Mahjong, r.Hand
	h := d.Hand
	b.Turn = max(0, h.Turn)
	b.Deadline = h.Deadline
	d.NextAuto = now + 1100
	for i, n := range h.Net {
		p := &b.Players[i]
		p.Net, p.Won = float64(n), h.won(i)
		if h.Done && p.Won {
			b.Winners = append(b.Winners, i)
		}
	}
	if !h.Done {
		return
	}
	b.Reason = h.Reason
	b.Turn, b.Deadline = -1, 0
	r.Records = append(r.Records, *b)
	if r.Match != nil {
		for i, p := range b.Players {
			account := r.Match.Players[p.ID]
			net := h.Net[i]
			account.record(max(-net, 0), max(net, 0))
		}
		r.Match.finish()
	}
}

func (r *battleRoom) advanceSichuan(now int64) bool {
	d := r.Mahjong
	if d == nil || d.Hand.Done {
		return false
	}
	h := d.Hand
	changed := false
	// Catch up missed deadlines after a disconnect. Each completed step
	// advances the clock or ends this deal; never run poker timeout logic.
	for !h.Done && h.Deadline > 0 && h.Deadline <= now {
		at := h.Deadline
		h.timeout(at)
		changed = true
		if h.Deadline <= at {
			break
		}
	}
	if !changed && d.NextAuto <= now {
		for i, on := range d.Auto {
			if on && h.auto(i, now) {
				changed = true
				break
			}
		}
	}
	if changed {
		r.syncSichuan(now)
	}
	return changed
}

func (r *battleRoom) playSichuan(i int, c BattleCommand, now int64) error {
	d := r.Mahjong
	if d == nil || d.Hand.Done || i < 0 || i >= 4 || c.HandNo != d.Hand.Number || c.Version <= 0 || c.Version > r.Version {
		return ErrVersionConflict
	}
	if c.Action == "auto" {
		d.Auto[i] = c.Yes
		if c.Yes {
			d.NextAuto = now + 900
		}
		return nil
	}
	// Parallel responses are bound to their decision, not the room version:
	// another player's exchange must not invalidate mine.
	if c.ActionID != d.Hand.ActionID || d.Auto[i] {
		return ErrVersionConflict
	}
	if err := d.Hand.act(i, c.Action, c.Tiles, now); err != nil {
		return err
	}
	r.syncSichuan(now)
	return nil
}

func (r *battleRoom) applySichuan(i int, c BattleCommand, now int64) error {
	if r.Final != nil || r.Closed {
		return ErrInvalidState
	}
	if r.Hand != nil && r.Hand.Turn >= 0 {
		if c.Action == "leave" && r.Match != nil {
			if c.HandNo != r.Hand.Number || c.Version != r.Version || c.Poll != 0 {
				return ErrVersionConflict
			}
			r.Match.Players[r.Members[i].ID].Leaving = true
			r.Mahjong.Auto[i] = true
			return nil
		}
		if r.Match != nil && r.Match.Players[r.Members[i].ID].Leaving {
			return ErrForbidden
		}
		switch c.Action {
		case "auto", "exchange", "lack", "discard", "pass", "win", "pung", "kong", "dark", "add":
			return r.playSichuan(i, c, now)
		}
		return ErrInvalidState
	}
	if c.Action == "settle" {
		c.Cents = 1
	}
	if c.Action == "respond" && !c.Yes {
		c.Action = "leave"
		if c.Poll == 0 {
			return ErrInvalidState
		}
	}
	if c.Action == "start" && len(r.Members) != 4 {
		return ErrInvalidState
	}
	if c.Action == "rematch" && len(c.IDs) > 0 {
		return ErrInvalidInput
	}
	if c.Action == "configure" {
		if i != 0 {
			return ErrForbidden
		}
		if c.Version != r.Version {
			return ErrVersionConflict
		}
		if c.Rules == nil || !c.Rules.valid() {
			return ErrInvalidInput
		}
		if r.Hand != nil || r.Continue != nil {
			return ErrInvalidState
		}
		if c.Title != r.Title || c.passwordHash != nil {
			if err := r.configure(c); err != nil {
				return err
			}
		}
		if *r.Rules != *c.Rules {
			r.Rules = c.Rules
			r.LobbyVersion = r.Version + 1
			for j := range r.Members {
				r.Members[j].Ready = j == 0
			}
		}
		return nil
	}
	if !slices.Contains([]string{"start", "ready", "rename", "leave", "close", "return", "rematch", "respond", "settle", "cancelRematch", "remove", "allowRejoin"}, c.Action) {
		return ErrInvalidInput
	}
	if c.Action == "cancelRematch" && r.Match == nil {
		return ErrInvalidState
	}
	return r.apply(i, c, now)
}

func (r *battleRoom) matchComplete() bool {
	if r.Sangong != nil && !r.sangongCanContinue() {
		return true
	}
	return r.Match.over() || r.Rules != nil && r.Match.active() < 4
}
