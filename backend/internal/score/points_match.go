package score

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"my-first-expo-app/backend/internal/miniadmin"
)

const (
	matchMinimum  = 10
	matchHands    = 10
	matchInviteMS = 30000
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
	LastPaid  int           `json:"lastPaid"`
	LastAward int           `json:"lastAward"`
	LastBonus int           `json:"lastBonus,omitempty"`
	Bonus     int           `json:"bonus,omitempty"`
	Initial   int           `json:"initial"`
	Balance   int           `json:"balance"`
	Reward    int           `json:"reward"`
	Spent     int           `json:"spent"`
	Charges   []MatchCharge `json:"charges,omitempty"`
	Leaving   bool          `json:"leaving,omitempty"`
	Exit      string        `json:"exit,omitempty"`
	ExitHand  int           `json:"exitHand,omitempty"`
	ExitRank  int           `json:"exitRank,omitempty"`
	Settled   bool          `json:"settled,omitempty"`
}

type PointsMatch struct {
	Players   map[int]*MatchPlayer `json:"players"`
	Completed int                  `json:"completed"`
	Done      bool                 `json:"done,omitempty"`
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
func (m *PointsMatch) exit(id int, reason string) {
	p := m.Players[id]
	p.Leaving = false
	p.Exit = reason
	if p.Balance == 0 {
		p.Exit = "out"
	}
	p.ExitHand = m.Completed
	p.ExitRank = m.rank(id)
}
func (m *PointsMatch) rank(id int) int {
	rank := 1
	for _, other := range m.Players {
		if other.Balance > m.Players[id].Balance {
			rank++
		}
	}
	return rank
}
func (m *PointsMatch) finish() {
	m.Completed++
	for id, p := range m.Players {
		if p.Exit == "" && (p.Balance == 0 || p.Leaving) {
			m.exit(id, "leave")
		}
	}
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
// the caller in one SQLite transaction. Only a new in-room add-guide reward
// extends the original hold. The game delta excludes both that credit and props.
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
	net := 0
	for id, p := range m.Players {
		held := p.Initial + p.Reward
		delta := p.Balance - held + p.Spent
		if p.Balance < 0 || p.Initial < matchMinimum || p.Reward < 0 || p.Spent < 0 || p.ID != id {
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
		err := tx.QueryRowContext(ctx, `DELETE FROM mini_match_holds WHERE match_id=? AND member_id=? AND amount=? RETURNING user_id`, key, id, held).Scan(&uid)
		if err != nil {
			return err
		}
		if present && "u:"+uid != seats[id].actor {
			return ErrBalancesNotZero
		}
		if m.Completed == 0 && delta != 0 {
			return ErrBalancesNotZero
		}
		if delta != 0 {
			if _, err = tx.ExecContext(ctx, `INSERT INTO mini_points(user_id,match_id,game,delta,created) VALUES(?,?,?,?,?)`, uid, key, game, delta, now/1000); err != nil {
				return err
			}
		}
		spent, err := miniadmin.SettleMatchProps(ctx, tx, uid, key)
		if err != nil {
			return err
		}
		if spent != p.Spent {
			return ErrBalancesNotZero
		}
		if m.Completed == 0 {
			delete(m.Players, id)
			continue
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
	if r.Final == nil && r.Match.Completed > 0 && r.matchComplete() {
		if err := r.settle(1, now, "points"); err != nil {
			return err
		}
		r.IdleUntil = 0
	}
	seats := map[int]matchSeat{}
	for i, p := range r.Members {
		seats[p.ID] = matchSeat{r.Actors[i], p}
	}
	// A decline or deadline can release a seat and start the next hand
	// within this same transaction. Keep its actor for the wallet check.
	for actor, id := range r.DepartedIDs {
		if p := r.Match.Players[id]; p != nil && p.Exit != "" && !p.Settled {
			seats[id] = matchSeat{actor, p.BattleSeat}
		}
	}
	if err := r.Match.persist(ctx, tx, r.ChatID, r.gameKey(), seats, r.Closed || r.Final != nil, now); err != nil {
		return err
	}
	r.Exits.freeze(r.Match)
	return nil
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
	for id, p := range r.Match.Players {
		if p.Exit != "" && !p.Settled {
			seats[id] = matchSeat{r.People[id].Actor, p.BattleSeat}
		}
	}
	if err := r.Match.persist(ctx, tx, r.ID, "holdem", seats, r.terminal(), now); err != nil {
		return err
	}
	r.Exits.freeze(r.Match)
	return nil
}

func (r *battleRoom) leaveMatchHand(i int, now int64) error {
	h := r.Hand
	p := r.Match.Players[r.Members[i].ID]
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
