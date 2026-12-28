package score

import (
	"context"
	"database/sql"
	"slices"

	"my-first-expo-app/backend/internal/miniadmin"
)

// Persist the host's entry with the invitation. A deadline worker has no
// client version and a later response may come from a different version.
type rematchOrigin struct {
	RematchFrom    string `json:",omitempty"`
	RematchVersion string `json:",omitempty"`
}

func (o *rematchOrigin) recordRematchOrigin(ctx context.Context, placement string) {
	o.RematchFrom = placement
	o.RematchVersion = miniadmin.FeatureVersion(ctx)
}

func (o rematchOrigin) rematchAllowed(ctx context.Context, tx *sql.Tx, game string) (bool, error) {
	// Invitations persisted before versioning use release.
	ctx = miniadmin.WithFeatureVersion(ctx, o.RematchVersion)
	return miniadmin.RematchAllowed(ctx, tx, game, o.RematchFrom)
}

// Keep the exit standings outside the public Match. A departed player can
// recover their own statement without seeing later hands or anyone's charges.
type matchExits map[int]*PointsMatch

func (e *matchExits) freeze(m *PointsMatch) {
	if m.Done {
		return
	}
	for id, p := range m.Players {
		if p.Exit == "" || (*e)[id] != nil {
			continue
		}
		if *e == nil {
			*e = make(matchExits)
		}
		v := m.visible(id)
		// On a late wake-up the next hand might finish before persistence.
		// These snapshots become visible only after the wallet commit.
		for _, player := range v.Players {
			if player.Exit != "" {
				player.Settled = true
			}
		}
		(*e)[id] = v
	}
}

func (e matchExits) view(m *PointsMatch, id int) *PointsMatch {
	if v := e[id]; v != nil {
		return v
	}
	return m.visible(id)
}

// Preserve the existing wire conventions. Three-card votes use indices in
// the finished hand, Hold'em votes use immutable member IDs. No seats are
// compacted until all remaining players have explicitly accepted.
type matchPoll struct {
	id       int64
	deadline int64
	yes      []int
}

func (m *PointsMatch) betweenHands(c BattleCommand, id, voter int, host bool, version, now int64, poll matchPoll) (matchPoll, error) {
	if c.Action == "respond" || c.Action == "cancelRematch" || c.Action == "leave" && (poll.id != 0 || c.Poll != 0) {
		// Other responses advance the room version but leave the invite valid.
		if poll.id == 0 || c.Poll != poll.id || c.HandNo != m.Completed || now >= poll.deadline || c.Version < poll.id || c.Version > version {
			return poll, ErrVersionConflict
		}
		if c.Action == "cancelRematch" {
			if !host {
				return poll, ErrForbidden
			}
			return matchPoll{}, nil
		}
		if index := slices.Index(poll.yes, voter); index >= 0 {
			if c.Action != "leave" {
				return poll, ErrVersionConflict
			}
			m.exit(id, "leave")
			if host {
				return matchPoll{}, nil
			}
			poll.yes = slices.Delete(poll.yes, index, index+1)
			return poll, nil
		}
		if c.Action == "respond" && c.Yes {
			poll.yes = append(poll.yes, voter)
		} else {
			m.exit(id, "leave")
		}
		return poll, nil
	}
	if c.Version != version {
		return poll, ErrVersionConflict
	}
	if c.Action == "leave" {
		if c.HandNo != 0 && c.HandNo != m.Completed {
			return poll, ErrVersionConflict
		}
		m.exit(id, "leave")
		return poll, nil
	}
	if !host {
		return poll, ErrForbidden
	}
	if poll.id != 0 || m.over() {
		return poll, ErrInvalidState
	}
	if c.HandNo != m.Completed || c.Poll != 0 {
		return poll, ErrVersionConflict
	}
	if c.Action == "rematch" {
		if len(c.IDs) != 0 {
			return poll, ErrInvalidInput
		}
		poll = matchPoll{version + 1, now + matchInviteMS, []int{voter}}
	}
	return poll, nil
}

func (r *battleRoom) matchCommand(i int, c BattleCommand, now int64) error {
	m, h := r.Match, r.Hand
	id := r.Members[i].ID
	if p := m.Players[id]; p.Exit != "" || p.Leaving {
		return ErrInvalidState
	}
	if h.Turn >= 0 {
		if c.Poll != 0 || c.Action == "respond" || c.Action == "cancelRematch" {
			return ErrVersionConflict
		}
		if c.Action != "leave" {
			return ErrInvalidState
		}
		if c.Version != r.Version || c.HandNo != 0 && c.HandNo != h.Number {
			return ErrVersionConflict
		}
		return r.leaveMatchHand(i, now)
	}
	host := slices.IndexFunc(r.Members, func(p BattleSeat) bool { return !m.exited(p.ID) })
	var poll matchPoll
	if v := r.Continue; v != nil {
		poll = matchPoll{v.ID, v.Deadline, v.Yes}
	}
	poll, err := m.betweenHands(c, id, i, i == host, r.Version, now, poll)
	if err != nil {
		return err
	}
	if c.Action == "settle" {
		return r.settle(1, now, "host")
	}
	if poll.id == 0 {
		r.Continue = nil
		return nil
	}
	r.Continue = &BattlePoll{ID: poll.id, Deadline: poll.deadline, Yes: poll.yes, No: -1}
	return r.tryMatchHand(now)
}

func (r *battleRoom) tryMatchHand(at int64) error {
	m, v := r.Match, r.Continue
	if v.expired(at) {
		for i, seat := range r.Members {
			if !m.exited(seat.ID) && !slices.Contains(v.Yes, i) {
				m.exit(seat.ID, "timeout")
			}
		}
	}
	if r.matchComplete() {
		r.IdleUntil = 0
		return r.settle(1, at, "points")
	}
	if len(v.Yes) != m.active() {
		return nil
	}
	if r.Rules != nil {
		return r.dealSichuan(at)
	}
	cards, err := shuffleBattle(len(v.Yes))
	if err != nil {
		return err
	}
	r.Exits.freeze(m)
	for k := len(r.Members) - 1; k >= 0; k-- {
		if m.exited(r.Members[k].ID) {
			r.leaveSeat(k)
		}
	}
	if r.Sangong != nil {
		return r.beginSangong(at, cards)
	}
	r.beginHand(at, cards)
	return nil
}

// Consume a missed invitation at its exact deadline, then advance any turns
// that also elapsed while the table was offline.
func (r *battleRoom) advanceDeadlines(ctx context.Context, tx *sql.Tx, now int64) (bool, error) {
	if r.Continue != nil {
		allowed, err := r.rematchAllowed(ctx, tx, r.gameKey())
		if err != nil {
			return false, err
		}
		if !allowed {
			r.Continue = nil
			return true, nil
		}
	}
	changed := r.Match != nil && r.Continue.expired(now)
	if changed {
		if err := r.tryMatchHand(r.Continue.Deadline); err != nil {
			return false, err
		}
	}
	return r.expire(now) || changed, nil
}

func (r *holdemRoom) matchCommand(id, seat int, c HoldemCommand, now int64) error {
	m := r.Match
	if m.Players[id].Leaving {
		return ErrInvalidState
	}
	if r.Deal != nil {
		if c.PollID != 0 || c.Action == "respond" || c.Action == "cancelRematch" {
			return ErrVersionConflict
		}
		if c.Action != "leave" {
			return ErrInvalidState
		}
		if c.Version != r.Version || c.HandNo != 0 && c.HandNo != r.Deal.Number {
			return ErrVersionConflict
		}
		return r.leaveMatchHand(id, seat, now)
	}
	host := slices.IndexFunc(r.Seats, func(member int) bool { return !m.exited(member) })
	var poll matchPoll
	if v := r.Poll; v != nil {
		poll = matchPoll{v.ID, v.Deadline, v.Yes}
	}
	cmd := c.BattleCommand
	cmd.Poll, cmd.HandNo = c.PollID, c.HandNo
	poll, err := m.betweenHands(cmd, id, id, seat == host, r.Version, now, poll)
	if err != nil {
		return err
	}
	r.touch(now)
	if c.Action == "settle" {
		r.end("host", now)
		return nil
	}
	if poll.id == 0 {
		r.Poll, r.Phase = nil, "handEnd"
		if m.over() {
			r.end("points", now)
		}
		return nil
	}
	r.Poll = &HoldemPoll{ID: poll.id, Deadline: poll.deadline, Yes: poll.yes}
	r.Phase = "rematch"
	return r.tryMatchHand(now)
}

func (r *holdemRoom) tryMatchHand(at int64) error {
	m, v := r.Match, r.Poll
	if at >= v.Deadline {
		for _, id := range r.Seats {
			if !m.exited(id) && !slices.Contains(v.Yes, id) {
				m.exit(id, "timeout")
			}
		}
	}
	if m.over() {
		r.end("points", at)
		return nil
	}
	if len(v.Yes) != m.active() {
		return nil
	}
	r.Exits.freeze(m)
	before := len(r.Seats)
	r.Seats = slices.DeleteFunc(r.Seats, m.exited)
	if before != len(r.Seats) {
		r.Epoch++
	}
	return r.deal(at)
}
