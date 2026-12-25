package score

import (
	"slices"
	"strings"
)

// Watchers are authenticated room visitors, never entries in Actors. Only
// Actors may play, join voice or read chat. The queued subset is in FIFO order.
type battleWatcher struct {
	BattleSeat
	Actor  string
	Queued bool
	// This player has a seat for the next deal, never in the current hand.
	NextSeat bool `json:",omitempty"`
}

func (r *battleRoom) watcher(actor string) int {
	return slices.IndexFunc(r.Watchers, func(w battleWatcher) bool { return w.Actor == actor })
}

func (r *battleRoom) openSeats() int {
	open := r.Limit - len(r.Members)
	for _, w := range r.Watchers {
		if w.NextSeat {
			open--
		}
	}
	return open
}

// Only an authenticated visitor opening the table can take a seat. A home
// screen lookup must not seat someone who is no longer viewing the room.
func (r *battleRoom) autoSeat(idx int) bool {
	if idx < 0 || r.Closed || r.Final != nil || r.Watchers[idx].NextSeat {
		return false
	}
	open := r.openSeats()
	if open <= 0 {
		return false
	}
	if r.Hand == nil {
		r.seatWatcher(idx)
		return true
	}
	// New spectators keep the usual invitation flow. A returning player
	// must not take a seat already promised in an outstanding invitation.
	w := &r.Watchers[idx]
	if r.DepartedIDs[w.Actor] == 0 && !r.Removed[w.Actor].Allowed {
		return false
	}
	if v := r.Continue; v != nil && (slices.Contains(v.Invited, w.ID) || len(v.Invited) >= open) {
		return false
	}
	w.Queued = false
	w.NextSeat = true
	r.clearFullQueue()
	return true
}

func (r *battleRoom) seatWatcher(idx int) {
	w := r.Watchers[idx]
	r.Watchers = slices.Delete(r.Watchers, idx, idx+1)
	r.seat(w.Actor, w.BattleSeat)
}

func (r *battleRoom) watch(actor string, c BattleCommand) error {
	if !c.Waitlist { // Earlier clients cannot render a table without a seat.
		return ErrInvalidState
	}
	seat, err := r.newSeat(actor, c.Name, c.AvatarURL)
	if err != nil {
		return err
	}
	if seat.AvatarURL != "" && c.LookupAvatarPreset != nil {
		seat.AvatarPreset = c.LookupAvatarPreset(strings.TrimPrefix(seat.AvatarURL, "/avatars/"))
	}
	r.Watchers = append(r.Watchers, battleWatcher{BattleSeat: seat, Actor: actor})
	return nil
}

func (r *battleRoom) watchCommand(idx int, c BattleCommand, now int64) error {
	w := r.Watchers[idx]
	v := r.Continue
	switch c.Action {
	case "readyNext":
		if !w.NextSeat {
			return ErrForbidden
		}
		if r.Hand == nil || r.Hand.Number != c.HandNo {
			return ErrVersionConflict
		}
		r.Watchers[idx].Ready = c.Yes
	case "queue":
		if r.openSeats() <= 0 {
			return ErrRoomFull
		}
		if r.Hand == nil || w.NextSeat || w.Queued || (v != nil && v.No < 0) {
			return ErrInvalidState
		}
		w.Queued = true
		r.Watchers = append(slices.Delete(r.Watchers, idx, idx+1), w)
	case "unqueue":
		if !w.Queued || (v != nil && slices.Contains(v.Invited, w.ID)) {
			return ErrInvalidState
		}
		r.Watchers[idx].Queued = false
	case "waitReply":
		if v == nil || v.No >= 0 || v.ID != c.Poll || slices.Contains(v.Accepted, w.ID) {
			return ErrVersionConflict
		}
		i := slices.Index(v.Invited, w.ID)
		if i < 0 || !w.Queued {
			return ErrForbidden
		}
		if c.Yes {
			v.Accepted = append(v.Accepted, w.ID)
		} else {
			// Declining only skips this deal. It is not a vote against the rematch.
			v.Invited = slices.Delete(v.Invited, i, i+1)
		}
		return r.tryRematch(now)
	default:
		return ErrForbidden
	}
	return nil
}

func (r *battleRoom) inviteWaiting(ids []int, now int64) error {
	if len(ids) > r.openSeats() {
		return ErrInvalidInput
	}
	// Resolve against the live queue under the room lock. A duplicate, a stale
	// selection or a seat number must not silently change the host's selection.
	var invited []int
	for _, w := range r.Watchers {
		if w.Queued && slices.Contains(ids, w.ID) {
			invited = append(invited, w.ID)
		}
	}
	if len(invited) != len(ids) {
		return ErrInvalidInput
	}
	r.Continue = &BattlePoll{ID: r.Version + 1, Yes: []int{0}, No: -1, Deadline: now + turnMS, Invited: invited}
	return nil
}

func (r *battleRoom) tryRematch(now int64) error {
	v := r.Continue
	if len(v.Yes) != len(r.Members) || (len(v.Accepted) != len(v.Invited) && !v.expired(now)) {
		return nil
	}
	if r.Rules != nil {
		return r.dealSichuan(now)
	}
	if r.Sangong != nil {
		return r.deal(now)
	}
	// Read readiness at deal time, including changes during the vote.
	admit := slices.Clone(v.Accepted)
	for _, w := range r.Watchers {
		if w.NextSeat && w.Ready {
			admit = append(admit, w.ID)
		}
	}
	// Prepare the new deck before changing membership. If the shuffle fails
	// on expiry, the existing lobby fallback must retain the complete queue.
	cards, err := shuffleBattle(len(r.Members) + len(admit))
	if err != nil {
		return err
	}
	// A reservation lasts one deal. Release absent players before deciding
	// whether the actual new table is full and the queue should be cleared.
	for i := range r.Watchers {
		if !r.Watchers[i].Ready {
			r.Watchers[i].NextSeat = false
		}
	}
	// No seat indices change during the vote. Append confirmed guests in
	// queue order only when we can deal, leaving the previous ledger intact.
	for i := 0; i < len(r.Watchers); {
		if !slices.Contains(admit, r.Watchers[i].ID) {
			i++
			continue
		}
		r.Watchers[i].Ready = true
		r.seatWatcher(i)
	}
	r.beginHand(now, cards)
	return nil
}

func (r *battleRoom) seat(actor string, seat BattleSeat) {
	// A viewer's avatar slot was provisional and may now be occupied.
	slot := 0
	for slices.ContainsFunc(r.Members, func(m BattleSeat) bool { return m.Avatar == slot }) {
		slot++
	}
	seat.Avatar = slot
	delete(r.DepartedIDs, actor)
	delete(r.DepartedNames, seat.ID)
	delete(r.Removed, actor)
	r.Members = append(r.Members, seat)
	r.Actors = append(r.Actors, actor)
	r.clearFullQueue()
}

func (r *battleRoom) clearFullQueue() {
	if r.openSeats() == 0 {
		for i := range r.Watchers {
			r.Watchers[i].Queued = false
		}
	}
}
