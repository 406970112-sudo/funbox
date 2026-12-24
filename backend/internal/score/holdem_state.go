package score

import (
	"slices"

	"github.com/google/uuid"
)

func (r *holdemRoom) terminal() bool { return r.Phase == "closed" || r.Phase == "settled" }
func (r *holdemRoom) touch(at int64) { r.IdleUntil = at + roomIdleTimeout.Milliseconds() }

func (r *holdemRoom) deal(now int64) error {
	button, err := holdemButton(r.Last, r.Seats)
	if err != nil {
		return err
	}
	deck, err := shuffleHoldem()
	if err != nil {
		return err
	}
	players := make([]HoldemPlayer, len(r.Seats))
	for i, id := range r.Seats {
		m := r.People[id]
		players[i] = HoldemPlayer{BattleSeat: m.BattleSeat, TotalNet: m.TotalNet, Stack: r.Match.stack(id)}
	}
	r.Deal = newHoldemDeal(r.Completed+1, r.Rules, players, button, deck, now)
	r.Last, r.Poll = nil, nil
	r.PlayVersion++
	r.Deal.TurnID = r.PlayVersion
	r.Phase = "playing"
	return r.Deal.validate(r.Rules)
}

func (r *holdemRoom) play(action string, to int, auto string, at int64) error {
	d := r.Deal
	for {
		if err := d.move(r.Rules, action, to, auto, at); err != nil {
			return err
		}
		if err := d.validate(r.Rules); err != nil {
			return err
		}
		r.PlayVersion++
		if d.Turn < 0 {
			r.finishHand(at)
			return nil
		}
		if !slices.Contains(r.Leaving, d.TurnMemberID) {
			return nil
		}
		action, to, auto = d.automatic(r.Rules), 0, "leave"
	}
}

func (d *holdemDeal) automatic(rules HoldemRules) string {
	if d.legal(rules).Check {
		return "check"
	}
	return "fold"
}

func (r *holdemRoom) finishHand(at int64) {
	h := r.Deal.HoldemHand
	for i := range h.Players {
		p := &h.Players[i]
		if p.Folded || h.Reason != "showdown" {
			p.Hole = nil
		}
		m := r.People[p.ID]
		m.addResult(*p, len(h.Winners))
	}
	r.Completed++
	r.Last, r.Deal = &h, nil
	r.Phase = "handEnd"
	if r.Match != nil {
		for _, p := range h.Players {
			r.Match.Players[p.ID].record(p.Paid, p.Award)
		}
		r.Match.finish(at)
		if r.Match.over() {
			r.end("points", at)
		}
		return
	}
	for _, id := range r.Leaving {
		r.drop(id, false)
	}
	for _, id := range r.Scheduled {
		r.drop(id, true)
	}
	if len(r.Leaving)+len(r.Scheduled) > 0 {
		r.lobby()
	}
	r.Scheduled, r.Leaving = nil, nil
	if r.SettleAfterHand {
		r.end("host", at)
	}
}

func (t *HoldemTotal) addResult(p HoldemPlayer, winners int) {
	t.TotalNet += p.HandNet
	if t.Count == 0 || p.HandNet > t.BestNet {
		t.BestNet = p.HandNet
	}
	t.Count++
	if p.Award > 0 {
		if winners == 1 {
			t.Wins++
		} else {
			t.Splits++
		}
	}
}

func (r *holdemRoom) end(reason string, at int64) {
	if r.Completed > 0 {
		f := r.statement(true)
		f.Reason, f.SettledAt, f.SettlementID = reason, at, uuid.NewString()
		if r.Deal != nil {
			f.Excluded = r.Deal.Number
		}
		r.Final = f
		r.Phase = "settled"
	} else {
		r.Phase = "closed"
	}
	r.Epoch++
	r.SettleAfterHand = false
	r.Scheduled, r.Leaving, r.Poll, r.Deal = nil, nil, nil, nil
	r.IdleUntil, r.Invite, r.Hash = 0, "", nil
}

func (r *holdemRoom) nextDue() int64 {
	at := r.IdleUntil
	if r.Poll != nil {
		at = min(at, r.Poll.Deadline)
	}
	if r.Deal != nil && r.Deal.Deadline > 0 {
		at = min(at, r.Deal.Deadline)
	}
	return at
}

// Reconstruct overdue actions from their original deadlines. A late wakeup
// never grants a new clock. At an exact tie the idle limit wins.
func (r *holdemRoom) advance(now int64) error {
	for !r.terminal() && r.nextDue() <= now {
		at := r.nextDue()
		switch {
		case at == r.IdleUntil:
			r.end("idle", at)
		case r.Poll != nil:
			if err := r.tryNextHand(at); err != nil {
				return err
			}
		default:
			if err := r.play(r.Deal.automatic(r.Rules), 0, "timeout", at); err != nil {
				return err
			}
		}
		r.Version++
	}
	return nil
}

func (r *holdemRoom) apply(actor string, c HoldemCommand, now int64) error {
	id := r.id(actor)
	seat := slices.Index(r.Seats, id)
	if r.terminal() {
		return ErrVersionConflict
	}
	if seat < 0 {
		if !slices.Contains(r.Watchers, id) {
			return ErrForbidden
		}
		return r.watch(id, c, now)
	}
	host := seat == 0
	if r.Match != nil && r.Phase != "waiting" {
		if r.Match.exited(id) {
			return ErrForbidden
		}
		switch c.Action {
		case "next", "leave":
			if c.Version != r.Version {
				return ErrVersionConflict
			}
			return r.matchCommand(id, seat, c.Action, now)
		case "check", "call", "fold", "bet", "raise":
		default:
			return ErrInvalidState
		}
	}
	switch c.Action {
	case "check", "call", "fold", "bet", "raise":
		d := r.Deal
		if d == nil || d.Number != c.HandNo || d.TurnID != c.TurnID || r.PlayVersion != c.PlayVersion {
			return ErrVersionConflict
		}
		if seat != d.Turn {
			return ErrNotYourTurn
		}
		if err := r.play(c.Action, c.To, "", now); err != nil {
			return err
		}
		if !r.terminal() {
			r.touch(now)
		}
		return nil
	case "ready":
		m := r.People[id]
		if r.Phase != "waiting" || c.LobbyID != r.LobbyID || c.Version < max(m.JoinedAtVersion, m.ReadyVersion, r.LobbyID) || c.Version > r.Version {
			return ErrVersionConflict
		}
		if host || m.Ready == c.Yes {
			return ErrInvalidState
		}
		m.Ready = c.Yes
		m.ReadyVersion = r.Version + 1
		r.touch(now)
		return nil
	case "respond":
		if host {
			return ErrForbidden
		}
		if err := r.respond(id, c, now); err != nil {
			return err
		}
		r.touch(now)
		return nil
	case "leave":
		if host {
			return ErrForbidden
		}
		if c.PollID != 0 {
			return r.respond(id, c, now)
		}
	}
	if c.Version != r.Version {
		return ErrVersionConflict
	}
	switch c.Action {
	case "leave":
		if r.Phase != "waiting" && r.Phase != "handEnd" {
			return ErrInvalidState
		}
		r.drop(id, false)
		r.lobby()
		return nil
	case "leaveAfterHand", "undoLeave":
		if host {
			return ErrForbidden
		}
		if r.Deal == nil || c.HandNo != r.Deal.Number {
			return ErrVersionConflict
		}
		leaving := slices.Contains(r.Leaving, id)
		if (c.Action == "leaveAfterHand") == leaving {
			return ErrInvalidState
		}
		if leaving {
			r.Leaving = removeHoldemID(r.Leaving, id)
		} else {
			r.Leaving = append(r.Leaving, id)
			r.People[id].MediaRevision = r.Version + 1
			if r.Deal.Turn == seat {
				return r.play(r.Deal.automatic(r.Rules), 0, "leave", now)
			}
		}
		return nil
	case "rename":
		if r.Phase != "waiting" || c.LobbyID != r.LobbyID {
			return ErrVersionConflict
		}
		if err := r.checkName(id, c.Name); err != nil {
			return err
		}
		r.People[id].Name = c.Name
		return nil
	}
	if !host {
		return ErrForbidden
	}
	switch c.Action {
	case "start":
		if c.LobbyID != r.LobbyID {
			return ErrVersionConflict
		}
		if r.Phase != "waiting" || len(r.Seats) < 2 || slices.ContainsFunc(r.Seats, func(id int) bool { return !r.People[id].Ready }) {
			return ErrInvalidState
		}
		if err := r.deal(now); err != nil {
			return err
		}
		r.touch(now)
	case "remove", "undoRemove", "allowRejoin":
		return r.manage(c)
	case "return":
		if r.Phase != "handEnd" {
			return ErrInvalidState
		}
		r.lobby()
	case "rematch":
		return r.invite(c.IDs, now)
	case "cancelRematch":
		if r.Poll == nil || c.PollID != r.Poll.ID {
			return ErrVersionConflict
		}
		r.lobby()
	case "settleAfterHand", "cancelSettle":
		if r.Deal == nil || c.HandNo != r.Deal.Number {
			return ErrVersionConflict
		}
		if r.SettleAfterHand == (c.Action == "settleAfterHand") {
			return ErrInvalidState
		}
		r.SettleAfterHand = c.Action == "settleAfterHand"
	case "settle":
		if r.Completed == 0 || (r.Phase != "waiting" && r.Phase != "handEnd") {
			return ErrInvalidState
		}
		r.end("host", now)
	case "close":
		if r.Phase != "waiting" || r.Completed != 0 {
			return ErrInvalidState
		}
		r.end("host", now)
	default:
		return ErrInvalidInput
	}
	return nil
}

func (r *holdemRoom) matchCommand(id, seat int, action string, now int64) error {
	m := r.Match
	p := m.Players[id]
	if p.Leaving {
		return ErrInvalidState
	}
	if action == "next" {
		if r.Phase != "handEnd" || m.over() || now < m.NextAt {
			return ErrInvalidState
		}
		before := len(r.Seats)
		r.Seats = slices.DeleteFunc(r.Seats, m.exited)
		if before != len(r.Seats) {
			r.Epoch++
		}
		r.touch(now)
		m.NextAt = 0
		return r.deal(now)
	}
	if r.Deal == nil {
		m.exit(id)
		if m.over() {
			r.end("points", now)
		}
		return nil
	}
	p.Leaving = true
	d := r.Deal
	if d.Players[seat].Folded {
		return nil
	}
	if d.Turn == seat {
		return r.play("fold", 0, "leave", now)
	}
	// Fold without charging an off-turn player or restarting the current clock.
	d.Players[seat].Folded = true
	d.Players[seat].FoldStreet = d.Street
	d.post(seat, d.Players[seat].StreetPaid, "fold", "leave", now)
	d.Pending = removeHoldemID(d.Pending, seat)
	if active := d.clockwise(d.Dealer+1, false); len(active) == 1 {
		d.finish(active, now)
		if err := d.validate(r.Rules); err != nil {
			return err
		}
		r.finishHand(now)
	}
	return nil
}
