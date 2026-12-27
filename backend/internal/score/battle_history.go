package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"strings"
)

const battleIdleCentsPerPoint = 100

func expireBattleRooms(ctx context.Context, tx *sql.Tx, now int64) error {
	// Collect only keys before writing. Room snapshots can contain many hands.
	rows, err := tx.QueryContext(ctx, `SELECT code FROM battle_rooms
		WHERE invitation IS NOT NULL AND idle_until_ms <= ?1
		UNION SELECT code FROM battle_rooms WHERE match_poll_ms <= ?1`, now)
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
		if deadline > now {
			changed, err := r.advanceDeadlines(ctx, tx, now)
			if err != nil {
				return err
			}
			if changed {
				r.Version++
				r.WaitBase = 0
				if err := r.persist(ctx, tx, now); err != nil {
					return err
				}
			}
			continue
		}
		if err := r.closeIdle(ctx, tx); err != nil {
			return err
		}
	}
	return nil
}

func (r *battleRoom) closeIdle(ctx context.Context, tx *sql.Tx) error {
	at := r.IdleUntil
	// Points invitations bind the confirmed players even across downtime.
	// Ordinary rematches still stop at the last completed hand.
	if r.Hand != nil && (r.Hand.Turn >= 0 || r.Match != nil && r.Continue.expired(at)) {
		if _, err := r.advanceDeadlines(ctx, tx, at); err != nil {
			return err
		}
	}
	// After the room expires nobody can respond. Finish the committed deal
	// with the same timeout choices as normal trustee play before settlement.
	if d := r.Mahjong; d != nil && !d.Hand.Done {
		for steps := 0; !d.Hand.Done && steps < 512; steps++ {
			d.Hand.timeout(d.Hand.Deadline)
		}
		if !d.Hand.Done {
			return ErrInvalidState
		}
		r.syncSichuan(at)
	}
	if len(r.Records) == 0 {
		// Keep the expired deadline so code lookups still return not found.
		r.Closed, r.Secret, r.Hand = true, "", nil
	} else if r.Final == nil {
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
	Rank   int     `json:"rank,omitempty"`
	Name   string  `json:"name"`
	Count  int     `json:"count"`
	Wins   int     `json:"wins"`
	Net    float64 `json:"net"`
	Bonus  float64 `json:"bonus"`
	Amount int64   `json:"amount"`
}

type battleHistoryDetails struct {
	PointsMatch bool               `json:"pointsMatch,omitempty"`
	Exit        string             `json:"exit,omitempty"`
	MemberID    int                `json:"memberId"`
	Completed   int                `json:"completed"`
	Excluded    int                `json:"excluded,omitempty"`
	Cents       int64              `json:"cents"`
	Rows        []battleHistoryRow `json:"rows"`
	Transfers   []Transfer         `json:"transfers"`
}

// Store only the rank, never the balance. Rebuild public scores up to the
// participant's departure so later hands cannot change their statement.
func (r *battleRoom) pointsHistory(id int) (battleHistoryDetails, error) {
	m := r.Exits.view(r.Match, id)
	if m.Players[id] == nil || m.Completed < 1 || m.Completed > len(r.Records) {
		return battleHistoryDetails{}, ErrBalancesNotZero
	}
	d := battleHistoryDetails{MemberID: id, PointsMatch: true, Completed: m.Completed, Exit: m.Players[id].Exit}
	board := r.Final
	if m.Completed < len(r.Records) {
		var err error
		board, err = BattleSummary(r.Records[:m.Completed], 1, r.Final.SettledAt)
		if err != nil {
			return d, err
		}
	}
	if m.Done {
		d.Excluded = board.Excluded
	}
	for _, p := range board.Rows {
		if m.Players[p.ID] == nil {
			return d, ErrBalancesNotZero
		}
		d.Rows = append(d.Rows, battleHistoryRow{
			ID: p.ID, Name: m.Players[p.ID].Name, Rank: m.rank(p.ID),
			Count: p.Count, Wins: p.Wins, Net: p.Net, Bonus: p.Bonus,
		})
	}
	slices.SortFunc(d.Rows, func(a, b battleHistoryRow) int {
		if a.Rank == b.Rank {
			return a.ID - b.ID
		}
		return a.Rank - b.Rank
	})
	return d, nil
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
	if r.Match == nil {
		for _, p := range f.Rows {
			details.Rows = append(details.Rows, battleHistoryRow{ID: p.ID, Name: p.Name, Count: p.Count, Wins: p.Wins, Net: p.Net, Bonus: p.Bonus, Amount: p.Amount})
		}
	}
	var duration int64
	if events := r.Records[0].Events; len(events) != 0 && events[0].At > 0 {
		duration = max(0, f.SettledAt-events[0].At)
	}
	results := make(map[int]int64)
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
		if r.Match != nil {
			var err error
			details, err = r.pointsHistory(p.ID)
			if err != nil {
				return err
			}
		}
		raw, err := json.Marshal(details)
		if err != nil {
			return err
		}
		if results[p.ID], err = saveGameResult(ctx, tx, user, GameResult{GameType: r.gameKey(), Opponent: r.Title, Outcome: outcome,
			Reason: f.Reason, FinishedAt: f.SettledAt, DurationMS: duration, Details: raw}); err != nil {
			return err
		}
	}
	// Seats can change between hands. The final standings alone do not
	// establish which two accounts actually played together.
	paired := map[[2]int64]bool{}
	for _, hand := range r.Records {
		for i, player := range hand.Players {
			for _, other := range hand.Players[:i] {
				a, b := results[player.ID], results[other.ID]
				key := [2]int64{min(a, b), max(a, b)}
				if paired[key] {
					continue
				}
				if err := linkGameResults(ctx, tx, a, b); err != nil {
					return err
				}
				paired[key] = true
			}
		}
	}
	return nil
}
