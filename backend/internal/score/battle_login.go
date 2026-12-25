package score

import (
	"slices"
	"strings"
)

func canClaimGuest(action, actor, guest string) bool {
	return (action == "join" || action == "sync") &&
		strings.HasPrefix(actor, "u:") && len(actor) > 2 && strings.HasPrefix(guest, "g:") && len(guest) > 2
}

func (c BattleCommand) canClaimGuest(actor string) bool {
	return !c.PointsMatch && canClaimGuest(c.Action, actor, c.GuestActor)
}

func (r *battleRoom) hasActor(actor string) bool {
	return slices.Contains(r.Actors, actor) || r.watcher(actor) >= 0 ||
		r.DepartedIDs[actor] != 0 || r.Removed[actor].ID != 0
}

// Change only the private owner. Seats, queue positions, polls and past hands
// all refer to the same member ID. Never merge two distinct room identities.
func (r *battleRoom) claimGuest(actor, guest string) bool {
	if r.Match != nil || r.Closed || r.Final != nil || r.hasActor(actor) {
		return false
	}
	claimed := false
	if i := slices.Index(r.Actors, guest); i >= 0 {
		r.Actors[i] = actor
		claimed = true
	}
	// A watcher may also hold a reservation from an earlier departure.
	if i := r.watcher(guest); i >= 0 {
		r.Watchers[i].Actor = actor
		claimed = true
	}
	if id, ok := r.DepartedIDs[guest]; ok {
		r.DepartedIDs[actor] = id
		delete(r.DepartedIDs, guest)
		claimed = true
	}
	if former, ok := r.Removed[guest]; ok {
		r.Removed[actor] = former
		delete(r.Removed, guest)
		claimed = true
	}
	return claimed
}

// A real timeout releases the name. Restore it when still available, even
// if the login supplied the account's default display name for the new join.
func (r *battleRoom) guestName(actor, fallback string) string {
	id := r.DepartedIDs[actor]
	name := r.DepartedNames[id]
	if name == "" {
		name = r.lastHandName(id)
	}
	if name == "" || r.reservedName(actor, name) || slices.ContainsFunc(r.Members, func(m BattleSeat) bool { return m.Name == name }) {
		return fallback
	}
	return name
}
