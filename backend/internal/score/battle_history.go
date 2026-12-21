package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
)

const battleIdleCentsPerPoint = 100

func expireBattleRooms(ctx context.Context, tx *sql.Tx, now int64) error {
	// Collect only keys before writing. Room snapshots can contain many hands.
	rows, err := tx.QueryContext(ctx, `SELECT code FROM battle_rooms
		WHERE invitation IS NOT NULL AND idle_until_ms <= ?`, now)
	if err != nil {
		return err
	}
	defer rows.Close()
	var codes []string
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err != nil {
			return err
		}
		codes = append(codes, code)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, code := range codes {
		var raw []byte
		var deadline int64
		if err := tx.QueryRowContext(ctx, "SELECT state,idle_until_ms FROM battle_rooms WHERE code=?", code).Scan(&raw, &deadline); err != nil {
			return err
		}
		var r battleRoom
		if err := json.Unmarshal(raw, &r); err != nil {
			return err
		}
		r.IdleUntil = deadline
		if err := r.closeIdle(ctx, tx); err != nil {
			return err
		}
	}
	return nil
}

func (r *battleRoom) closeIdle(ctx context.Context, tx *sql.Tx) error {
	at := r.IdleUntil
	// Catch up the current hand just as a heartbeat would, without dealing
	// a new hand from a pending rematch after everyone has gone offline.
	if r.Hand != nil && r.Hand.Turn >= 0 {
		r.expire(at)
	}
	if len(r.Records) == 0 {
		// Keep the expired deadline so code lookups still return not found.
		r.Closed, r.Secret, r.Hand = true, "", nil
	} else {
		if err := r.settle(battleIdleCentsPerPoint, at, "idle"); err != nil {
			return err
		}
		r.IdleUntil = 0
	}
	r.Version++
	r.WaitBase = 0
	return r.persist(ctx, tx, at)
}

// Keep only the public statement in long-lived history. The room code can
// be reused, and the room snapshot also contains private cards and identities.
type battleHistoryRow struct {
	ID     int     `json:"id"`
	Name   string  `json:"name"`
	Count  int     `json:"count"`
	Wins   int     `json:"wins"`
	Net    float64 `json:"net"`
	Bonus  float64 `json:"bonus"`
	Amount int64   `json:"amount"`
}

type battleHistoryDetails struct {
	MemberID  int                `json:"memberId"`
	Completed int                `json:"completed"`
	Excluded  int                `json:"excluded,omitempty"`
	Cents     int64              `json:"cents"`
	Rows      []battleHistoryRow `json:"rows"`
	Transfers []Transfer         `json:"transfers"`
}

func (r *battleRoom) saveHistory(ctx context.Context, tx *sql.Tx) error {
	actors := make(map[int]string)
	for i, seat := range r.Members {
		actors[seat.ID] = r.Actors[i]
	}
	for actor, id := range r.DepartedIDs {
		actors[id] = actor
	}
	for actor, removed := range r.Removed {
		actors[removed.ID] = actor
	}
	f := r.Final
	details := battleHistoryDetails{Completed: len(r.Records), Excluded: f.Excluded, Cents: f.Cents, Transfers: f.Transfers}
	for _, p := range f.Rows {
		details.Rows = append(details.Rows, battleHistoryRow{ID: p.ID, Name: p.Name, Count: p.Count, Wins: p.Wins, Net: p.Net, Bonus: p.Bonus, Amount: p.Amount})
	}
	var duration int64
	if events := r.Records[0].Events; len(events) != 0 && events[0].At > 0 {
		duration = max(0, f.SettledAt-events[0].At)
	}
	for _, p := range f.Rows {
		user, signed := strings.CutPrefix(actors[p.ID], "u:")
		if !signed || user == "" {
			continue
		}
		outcome := "draw"
		if p.Net > 0 {
			outcome = "win"
		} else if p.Net < 0 {
			outcome = "loss"
		}
		details.MemberID = p.ID
		raw, err := json.Marshal(details)
		if err != nil {
			return err
		}
		if err := saveGameResult(ctx, tx, user, GameResult{GameType: "three-card", Opponent: r.Title, Outcome: outcome,
			Reason: f.Reason, FinishedAt: f.SettledAt, DurationMS: duration, Details: raw}); err != nil {
			return err
		}
	}
	return nil
}
