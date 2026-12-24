package score

import (
	"context"
	"database/sql"
	"fmt"

	"my-first-expo-app/backend/internal/pointtasks"
)

func (r *gomokuRoom) recordTask(ctx context.Context, tx *sql.Tx, game string) error {
	// Three moves per side also prevent a draw agreement in an empty room.
	if len(r.Moves) < 6 || r.Reason == "超时" || r.Reason == "认输" || r.Reason == "" {
		return nil
	}
	start := r.finishedAt - r.Elapsed[0] - r.Elapsed[1]
	// Scoped to the account, without retaining any room credentials.
	match := fmt.Sprintf("%d/%d/%d", start, r.Round, r.finishedAt)
	return pointtasks.Record(ctx, tx, game, match, start, r.finishedAt, r.Actors)
}

func (r *holdemRoom) recordTask(ctx context.Context, tx *sql.Tx) error {
	h := r.Last
	if len(h.Events) == 0 || h.Events[0].Kind != "smallBlind" {
		return nil
	}
	active, auto := map[int]bool{}, map[int]bool{}
	var last int64
	for _, e := range h.Events {
		if e.Auto != "" {
			auto[e.MemberID] = true
			last = 0
			continue
		}
		switch e.Kind {
		case "call", "check", "bet", "raise":
			active[e.MemberID] = true
			last = e.At
		case "fold":
			last = e.At
		}
	}
	if last != h.FinishedAt {
		return nil
	}
	var actors []string
	for id := range active {
		if m := r.People[id]; m != nil && !auto[id] && !m.Left && !m.Removed && (r.Match == nil || r.Match.Players[id].Exit != "leave") {
			actors = append(actors, m.Actor)
		}
	}
	return pointtasks.Record(ctx, tx, "holdem", fmt.Sprintf("%s/%d", r.ID, h.Number), h.Events[0].At, last, actors)
}

func (r *battleRoom) recordTask(ctx context.Context, tx *sql.Tx, h BattleHand) error {
	if len(h.Events) == 0 || h.Events[0].Kind != "deal" {
		return nil
	}
	active, auto := map[int]bool{}, map[int]bool{}
	var last int64
	for _, e := range h.Events {
		switch e.Kind {
		case "call", "raise", "startDuel", "challenge", "proposal", "vote":
			active[e.Seat] = true
			last = e.At
		case "fold":
			last = e.At
		case "timeout", "choiceTimeout":
			auto[e.Seat] = true
			last = 0
		}
	}
	if last == 0 || last != h.Events[len(h.Events)-1].At {
		return nil
	}
	var actors []string
	for seat, p := range h.Players {
		if !active[seat] || auto[seat] || r.Match != nil && r.Match.Players[p.ID].Exit == "leave" {
			continue
		}
		// Members may have shifted upon settlement. Use immutable member IDs.
		for i, m := range r.Members {
			if m.ID == p.ID {
				actors = append(actors, r.Actors[i])
				break
			}
		}
	}
	return pointtasks.Record(ctx, tx, "three-card", fmt.Sprintf("%s/%d", r.ChatID, h.Number), h.Events[0].At, last, actors)
}
