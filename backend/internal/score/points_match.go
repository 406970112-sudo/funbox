package score

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

const (
	matchMinimum = 10
	matchHands   = 10
	matchPauseMS = 4200
)

var (
	ErrMatchLow     = errors.New("insufficient points for match")
	ErrMatchBusy    = errors.New("points already reserved")
	ErrMatchStarted = errors.New("points match in progress")
)

// Scores are keyed by immutable member IDs, never by the current seat index.
// User IDs and the room's wallet reservations stay server-side.
type MatchPlayer struct {
	BattleSeat
	LastPaid  int    `json:"lastPaid"`
	LastAward int    `json:"lastAward"`
	Initial   int    `json:"initial"`
	Balance   int    `json:"balance"`
	Leaving   bool   `json:"leaving,omitempty"`
	Exit      string `json:"exit,omitempty"`
	ExitHand  int    `json:"exitHand,omitempty"`
	Settled   bool   `json:"settled,omitempty"`
}

type PointsMatch struct {
	Players   map[int]*MatchPlayer `json:"players"`
	Completed int                  `json:"completed"`
	Done      bool                 `json:"done,omitempty"`
	NextAt    int64                `json:"nextAt,omitempty"`
}

func newPointsMatch() *PointsMatch { return &PointsMatch{Players: map[int]*MatchPlayer{}} }
func (m *PointsMatch) stack(id int) int {
	if m == nil || m.Players[id] == nil {
		return 0
	}
	return m.Players[id].Balance
}
func (m *PointsMatch) exited(id int) bool {
	return m != nil && m.Players[id] != nil && m.Players[id].Exit != ""
}
func (m *PointsMatch) active() int {
	n := 0
	for _, p := range m.Players {
		if p.Exit == "" {
			n++
		}
	}
	return n
}
func (m *PointsMatch) exit(id int) {
	p := m.Players[id]
	p.Leaving = false
	p.Exit = "leave"
	if p.Balance == 0 {
		p.Exit = "out"
	}
	p.ExitHand = m.Completed
}
func (m *PointsMatch) finish(now int64) {
	m.Completed++
	for id, p := range m.Players {
		if p.Exit == "" && (p.Balance == 0 || p.Leaving) {
			m.exit(id)
		}
	}
	m.NextAt = now + matchPauseMS
}
func (m *PointsMatch) over() bool { return m.Completed >= matchHands || m.active() < 2 }

type matchSeat struct {
	actor  string
	member BattleSeat
}

func (p *MatchPlayer) record(paid, award int) {
	p.LastPaid, p.LastAward = paid, award
	p.Balance += award - paid
}

// The hold, room snapshot, receipt and any net ledger entries are committed by
// the caller in one SQLite transaction. Rewards earned meanwhile stay separate.
func (m *PointsMatch) persist(ctx context.Context, tx *sql.Tx, key, game string, seats map[int]matchSeat, terminal bool, now int64) error {
	if m == nil {
		return nil
	}
	for id, seat := range seats {
		uid, ok := strings.CutPrefix(seat.actor, "u:")
		if !ok || uid == "" {
			return ErrUnauthorized
		}
		if p := m.Players[id]; p != nil {
			p.BattleSeat = seat.member
			continue
		}
		if m.Completed != 0 || terminal {
			return ErrInvalidState
		}
		var balance int
		var busy bool
		err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(delta),0),EXISTS(SELECT 1 FROM mini_match_holds WHERE user_id=?1) FROM mini_points_ledger WHERE user_id=?1`, uid).Scan(&balance, &busy)
		if err != nil {
			return err
		}
		if busy {
			return ErrMatchBusy
		}
		if balance < matchMinimum {
			return ErrMatchLow
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO mini_match_holds(user_id,match_id,member_id,amount) VALUES(?,?,?,?)`, uid, key, id, balance); err != nil {
			return err
		}
		m.Players[id] = &MatchPlayer{BattleSeat: seat.member, Initial: balance, Balance: balance}
	}
	m.Done = terminal
	if terminal {
		m.NextAt = 0
	}
	net := 0
	for id, p := range m.Players {
		delta := p.Balance - p.Initial
		if p.Balance < 0 || p.Initial < matchMinimum || p.ID != id {
			return ErrBalancesNotZero
		}
		net += delta
		_, present := seats[id]
		if p.Settled {
			if p.Exit == "" && !terminal {
				return ErrBalancesNotZero
			}
			continue
		}
		if !present && m.Completed != 0 {
			return ErrBalancesNotZero
		}
		if present && !terminal && p.Exit == "" {
			continue
		}
		var uid string
		err := tx.QueryRowContext(ctx, `DELETE FROM mini_match_holds WHERE match_id=? AND member_id=? AND amount=? RETURNING user_id`, key, id, p.Initial).Scan(&uid)
		if err != nil {
			return err
		}
		if present && "u:"+uid != seats[id].actor {
			return ErrBalancesNotZero
		}
		if m.Completed == 0 {
			if delta != 0 {
				return ErrBalancesNotZero
			}
			delete(m.Players, id)
			continue
		}
		if delta != 0 {
			if _, err = tx.ExecContext(ctx, `INSERT INTO mini_points(user_id,match_id,game,delta,created) VALUES(?,?,?,?,?)`, uid, key, game, delta, now/1000); err != nil {
				return err
			}
		}
		p.Settled = true
	}
	if net != 0 {
		return ErrBalancesNotZero
	}
	return nil
}

func (r *battleRoom) saveMatch(ctx context.Context, tx *sql.Tx, now int64) error {
	if r.Match == nil {
		return nil
	}
	if r.Final == nil && r.Match.Completed > 0 && r.Match.over() {
		if err := r.settle(1, now, "points"); err != nil {
			return err
		}
		r.IdleUntil = 0
	}
	seats := map[int]matchSeat{}
	for i, p := range r.Members {
		seats[p.ID] = matchSeat{r.Actors[i], p}
	}
	return r.Match.persist(ctx, tx, r.ChatID, "three-card", seats, r.Closed || r.Final != nil, now)
}
func (r *holdemRoom) saveMatch(ctx context.Context, tx *sql.Tx, now int64) error {
	if r.Match == nil {
		return nil
	}
	seats := map[int]matchSeat{}
	for _, id := range r.Seats {
		p := r.People[id]
		seats[id] = matchSeat{p.Actor, p.BattleSeat}
	}
	return r.Match.persist(ctx, tx, r.ID, "holdem", seats, r.terminal(), now)
}

func (r *battleRoom) matchCommand(i int, action string, now int64) error {
	m, h := r.Match, r.Hand
	id := r.Members[i].ID
	p := m.Players[id]
	if p.Exit != "" || p.Leaving {
		return ErrInvalidState
	}
	if action == "next" {
		if h.Turn >= 0 || m.over() || now < m.NextAt {
			return ErrInvalidState
		}
		for k := len(r.Members) - 1; k >= 0; k-- {
			if m.exited(r.Members[k].ID) {
				r.leaveSeat(k)
			}
		}
		m.NextAt = 0
		return r.deal(now)
	}
	if h.Turn < 0 {
		m.exit(id)
		return nil
	}
	p.Leaving = true
	if h.Players[i].Out == "" {
		if h.Vote != nil {
			h.resume(now, i, p.Name+" 退赛")
		}
		h.Players[i].Out = "退赛弃牌"
		h.log(now, "fold", p.Name+" 退赛弃牌").Seat = i
		if i == h.Turn || len(h.active()) == 1 {
			r.advance(now)
		}
	}
	return nil
}
