package score

import "slices"

// Voluntary exits and rematch timeouts release the seat and nickname. Keep
// the member ID even if they left before playing their first hand.
func (r *battleRoom) leaveSeat(i int) {
	if r.DepartedIDs == nil {
		r.DepartedIDs = make(map[string]int)
	}
	r.DepartedIDs[r.Actors[i]] = r.Members[i].ID
	r.dropSeat(i)
}

func (r *battleRoom) lastHandName(id int) string {
	for n := len(r.Records) - 1; n >= 0; n-- {
		players := r.Records[n].Players
		if j := slices.IndexFunc(players, func(p BattlePlayer) bool { return p.ID == id }); j >= 0 {
			return players[j].Name
		}
	}
	return ""
}

func (r *battleRoom) dropSeat(i int) {
	r.ChatVersion = r.Version + 1
	seat := r.Members[i]
	if name := r.lastHandName(seat.ID); name != "" && name != seat.Name {
		if r.DepartedNames == nil {
			r.DepartedNames = make(map[int]string)
		}
		r.DepartedNames[seat.ID] = seat.Name
	}
	r.Members = slices.Delete(r.Members, i, i+1)
	r.Actors = slices.Delete(r.Actors, i, i+1)
}

func (r *battleRoom) reservedName(actor, name string) bool {
	for _, w := range r.Watchers {
		if w.Actor != actor && w.Name == name {
			return true
		}
	}
	for key, former := range r.Removed {
		if key != actor && former.Name == name {
			return true
		}
	}
	return false
}

func (r *battleRoom) manageMember(i int, c BattleCommand) error {
	if i != 0 || c.MemberID == r.Members[0].ID {
		return ErrForbidden
	}
	if c.Action == "allowRejoin" {
		for key, former := range r.Removed {
			if former.ID == c.MemberID && !former.Allowed {
				former.Allowed = true
				r.Removed[key] = former
				return nil
			}
		}
		return ErrParticipantMissing
	}
	idx := slices.IndexFunc(r.Members, func(m BattleSeat) bool { return m.ID == c.MemberID })
	if idx <= 0 {
		return ErrParticipantMissing
	}
	scheduled := slices.Index(r.Scheduled, c.MemberID)
	if c.Action == "undoRemove" {
		if scheduled < 0 {
			return ErrInvalidState
		}
		r.Scheduled = slices.Delete(r.Scheduled, scheduled, scheduled+1)
		return nil
	}
	if scheduled >= 0 {
		return ErrInvalidState
	}
	r.Scheduled = append(r.Scheduled, c.MemberID)
	if r.Hand == nil || r.Hand.Turn < 0 {
		r.applyRemovals()
	}
	return nil
}

// Votes and cards refer to seat indices. Compact only after the ledger has
// been frozen, and invalidate a pending rematch before another deal.
func (r *battleRoom) applyRemovals() {
	if len(r.Scheduled) == 0 {
		return
	}
	if r.Hand != nil {
		r.returnToLobby()
	}
	if r.Removed == nil {
		r.Removed = make(map[string]BattleRemoval)
	}
	for i := len(r.Members) - 1; i > 0; i-- {
		if !slices.Contains(r.Scheduled, r.Members[i].ID) {
			continue
		}
		r.Removed[r.Actors[i]] = BattleRemoval{BattleSeat: r.Members[i]}
		r.dropSeat(i)
	}
	r.Scheduled = nil
}
