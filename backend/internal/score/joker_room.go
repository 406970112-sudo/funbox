package score

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"math/big"
	"slices"
	"strings"
)

// Private per-seat decisions are stored in the same transaction as the room
// receipt and wallet. A sync only exposes the requester's own replay.
type jokerDeal struct {
	Rules     int `json:",omitempty"`
	Seed      int64
	StartedAt int64
	Players   []JokerPlayer
	Moves     [][]JokerMove
}

type JokerView struct {
	Rules   int           `json:"rules,omitempty"`
	Phase   string        `json:"phase"`
	Seed    int64         `json:"seed"`
	Players []JokerPlayer `json:"players"`
	Moves   []JokerMove   `json:"moves"`
}

func (r *battleRoom) jokerView(seat int) *JokerView {
	j := r.Joker
	if j == nil || seat < 0 {
		return nil
	}
	v := &JokerView{Rules: j.Rules, Phase: "waiting", Moves: []JokerMove{}, Players: []JokerPlayer{}}
	if j.Seed == 0 {
		return v
	}
	v.Seed, v.Phase, v.Players = j.Seed, "playing", j.Players
	if j.Moves[seat] != nil {
		v.Moves = j.Moves[seat]
	}
	if r.Final != nil {
		v.Phase = "finished"
	}
	return v
}

func (r *battleRoom) startJoker(now int64) error {
	if len(r.Members) < 2 || len(r.Members) > 4 {
		return ErrInvalidState
	}
	for _, seat := range r.Members {
		if !seat.Ready {
			return ErrInvalidState
		}
		if r.Match != nil && r.Match.stack(seat.ID) < matchMinimum {
			return ErrMatchLow
		}
	}
	seed, err := rand.Int(rand.Reader, big.NewInt(1<<52-1))
	if err != nil {
		return err
	}
	j := r.Joker
	j.Seed, j.StartedAt = seed.Int64()+1, now
	j.Moves = make([][]JokerMove, len(r.Members))
	// This hand is only a roster for the shared voice/chat and wallet code.
	// The players advance independently, so no betting turn is ever scheduled.
	r.Hand = &BattleHand{Number: 1, Turn: -1}
	for _, seat := range r.Members {
		p := JokerPlayer{ID: seat.ID, Act: 1, Phase: "play"}
		if j.Rules == jokerTourRules {
			p.Round = 1
		}
		j.Players = append(j.Players, p)
		r.Hand.Players = append(r.Hand.Players, BattlePlayer{BattleSeat: seat})
	}
	return nil
}

func (p JokerPlayer) active() bool { return p.Phase == "play" || p.Phase == "shop" }

func (r *battleRoom) applyJoker(i int, c BattleCommand, now int64) error {
	if i < 0 {
		return ErrForbidden
	}
	if r.Closed || r.Final != nil {
		return ErrInvalidState
	}
	j := r.Joker
	if j.Seed == 0 {
		switch c.Action {
		case "start":
			if i != 0 {
				return ErrForbidden
			}
			if c.Version != r.Version {
				return ErrVersionConflict
			}
			return r.startJoker(now)
		case "ready", "leave", "close", "remove", "allowRejoin", "rename":
			return r.apply(i, c, now)
		default:
			return ErrInvalidState
		}
	}
	if !j.Players[i].active() {
		return ErrInvalidState
	}
	switch c.Action {
	case "leave":
		// A stale waiting-room leave is not consent to forfeit a live match.
		if c.Version != r.Version {
			return ErrVersionConflict
		}
		j.Players[i].Phase = "left"
		j.Players[i].Total = 0
	case "move":
		m := c.JokerMove
		if m == nil {
			return ErrInvalidInput
		}
		if m.Seed != j.Seed || m.Seq != len(j.Moves[i])+1 {
			return ErrVersionConflict
		}
		// Leave enough room for every remaining play, purchase and refresh.
		if m.Kind == "move" && m.Seq > 96 {
			return ErrInvalidState
		}
		s := newJokerRun(j.Seed, j.Rules, r.Members[i].ID)
		for _, previous := range j.Moves[i] {
			if err := s.apply(previous); err != nil {
				return err
			}
		}
		if err := s.apply(*m); err != nil {
			return err
		}
		j.Moves[i] = append(j.Moves[i], *m)
		j.Players[i] = s.JokerPlayer
	default:
		return ErrInvalidState
	}
	if !slices.ContainsFunc(j.Players, JokerPlayer.active) {
		return r.finishJoker(now, "finished")
	}
	return nil
}

func (r *battleRoom) finishJoker(now int64, reason string) error {
	j := r.Joker
	if r.Final != nil || j.Seed == 0 || len(j.Players) != len(r.Members) {
		return ErrInvalidState
	}
	leader, high := -1, 0
	for i, p := range j.Players {
		if p.active() {
			j.Players[i].Phase, j.Players[i].Total = "left", 0
		} else if p.Total > high {
			leader, high = i, p.Total
		} else if p.Total == high {
			leader = -1
		}
	}
	r.Final = &BattleStatement{Reason: reason, SettledAt: now}
	for i, p := range j.Players {
		if p.ID != r.Members[i].ID {
			return ErrBalancesNotZero
		}
		if r.Match != nil && leader >= 0 {
			wallet := r.Match.Players[p.ID]
			if wallet == nil || wallet.Balance < matchMinimum {
				return ErrBalancesNotZero
			}
			award := 0
			if i == leader {
				award = matchMinimum * len(j.Players)
			}
			wallet.record(matchMinimum, award)
			j.Players[i].Delta = award - matchMinimum
		}
		wins := 0
		if i == leader {
			wins = 1
		}
		r.Final.Rows = append(r.Final.Rows, BattleTotal{BattleSeat: r.Members[i], Count: 1, Wins: wins, Net: float64(j.Players[i].Delta)})
	}
	if r.Match != nil {
		r.Match.Completed = 1
	}
	r.Hand, r.Secret, r.IdleUntil = nil, "", 0
	return nil
}

type jokerHistoryRow struct {
	JokerPlayer
	Rank int    `json:"rank"`
	Name string `json:"name"`
	Net  int    `json:"net"`
}

func (r *battleRoom) saveJokerHistory(ctx context.Context, tx *sql.Tx) error {
	j := r.Joker
	rows := make([]jokerHistoryRow, len(j.Players))
	for i, p := range j.Players {
		rows[i] = jokerHistoryRow{JokerPlayer: p, Name: r.Members[i].Name, Net: p.Delta}
	}
	slices.SortStableFunc(rows, func(a, b jokerHistoryRow) int { return b.Total - a.Total })
	for i := range rows {
		rows[i].Rank = i + 1
		if i > 0 && rows[i].Total == rows[i-1].Total {
			rows[i].Rank = rows[i-1].Rank
		}
	}
	for i, p := range j.Players {
		user, signed := strings.CutPrefix(r.Actors[i], "u:")
		if !signed || user == "" {
			continue
		}
		details, err := json.Marshal(map[string]any{"memberId": p.ID, "completed": 1, "pointsMatch": r.Match != nil, "rows": rows})
		if err != nil {
			return err
		}
		outcome := "draw"
		if p.Total < rows[0].Total {
			outcome = "loss"
		} else if rows[1].Rank > 1 {
			outcome = "win"
		}
		_, err = saveGameResult(ctx, tx, user, GameResult{GameType: "joker", FinishedAt: r.Final.SettledAt, DurationMS: max(0, r.Final.SettledAt-j.StartedAt), Opponent: r.Title, Outcome: outcome, Reason: r.Final.Reason, Details: details})
		if err != nil {
			return err
		}
	}
	return nil
}
