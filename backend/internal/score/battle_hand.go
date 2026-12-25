package score

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"slices"
	"strings"
)

// Battle is separate from the offline scorekeeper. All points are integral
// multiples of 0.5 (exact in binary); money only exists on the final statement.
const (
	turnMS       int64 = 30000
	maxCapRounds       = 10
)

type BattleSeat struct {
	ID           int    `json:"id"`
	Name         string `json:"name"`
	Avatar       int    `json:"avatar"`
	AvatarPreset string `json:"avatarPreset,omitempty"`
	AvatarURL    string `json:"avatarUrl,omitempty"`
	Ready        bool   `json:"ready"`
}
type BattlePlayer struct {
	BattleSeat
	MaxBet   int     `json:"maxBet,omitempty"`
	Reserved int     `json:"reserved,omitempty"`
	FX       string  `json:"fx,omitempty"`
	Cards    []int   `json:"cards,omitempty"`
	Kind     string  `json:"kind,omitempty"`
	Seen     bool    `json:"seen"`
	Eligible bool    `json:"eligible"`
	Out      string  `json:"out"`
	Last     string  `json:"last"`
	Paid     float64 `json:"paid"`
	Share    float64 `json:"share"`
	Bonus    float64 `json:"bonus"`
	Net      float64 `json:"net"`
	Won      bool    `json:"won"`
}
type BattleEvent struct {
	At       int64   `json:"at,omitempty"` // Server milliseconds shared by all viewers.
	Round    int     `json:"round"`
	Text     string  `json:"text"`
	Kind     string  `json:"kind"`
	Pot      float64 `json:"pot"`
	Target   int     `json:"target"`
	Seat     int     `json:"seat"`
	Amount   float64 `json:"amount,omitempty"`
	Bonus    string  `json:"bonus,omitempty"`
	Payments []int   `json:"payments,omitempty"` // Per-seat contributions when a points bonus is not evenly paid.
}
type BattlePoll struct {
	// Rematch guests have member IDs, not indices in the finished hand.
	Invited   []int `json:"invited,omitempty"`
	Accepted  []int `json:"accepted,omitempty"`
	ID        int64 `json:"id"`
	Yes       []int `json:"yes"`
	No        int   `json:"no"`
	Remaining int64 `json:"remaining"`
	Deadline  int64 `json:"deadline,omitempty"` // Rematch only. In-hand votes use the hand clock.
}

func (v *BattlePoll) expired(now int64) bool {
	// Pre-upgrade invitations have no deadline. Never evict those players retroactively.
	return v != nil && v.No < 0 && v.Deadline > 0 && now >= v.Deadline
}

type BattleHand struct {
	Number   int            `json:"number"`
	Players  []BattlePlayer `json:"players"`
	Starter  int            `json:"starter"`
	Turn     int            `json:"turn"`
	Round    int            `json:"round"`
	CapRound int            `json:"capRound,omitempty"`
	CapDue   int            `json:"capDue,omitempty"` // Seats still to act in the final capped lap.
	Deadline int64          `json:"deadline"`
	Level    float64        `json:"level"`
	Pot      float64        `json:"pot"`
	Choosing bool           `json:"choosing"`
	Proposed bool           `json:"proposed"`
	Vote     *BattlePoll    `json:"vote,omitempty"`
	Reason   string         `json:"reason"`
	Winners  []int          `json:"winners,omitempty"`
	Events   []BattleEvent  `json:"events"`

	Result  *SichuanHandView `json:"result,omitempty"`
	Sangong *SangongHand     `json:"sangong,omitempty"`
}

func shuffleBattle(n int) ([][]int, error) {
	deck := [52]int{}
	for i := range deck {
		deck[i] = i
	}
	for i := 0; i < 3*n; i++ {
		v, err := rand.Int(rand.Reader, big.NewInt(int64(52-i)))
		if err != nil {
			return nil, err
		}
		j := i + int(v.Int64())
		deck[i], deck[j] = deck[j], deck[i]
	}
	hands := make([][]int, n)
	for i := range hands {
		hands[i] = deck[3*i : 3*i+3 : 3*i+3]
	}
	return hands, nil
}

var battleKinds = []string{"单张", "对子", "顺子", "金花", "顺金", "豹子"}

func battleRank(cards []int) []int {
	a, b, c := cards[0]%13+2, cards[1]%13+2, cards[2]%13+2
	if a < b {
		a, b = b, a
	}
	if b < c {
		b, c = c, b
	}
	if a < b {
		a, b = b, a
	}
	flush := cards[0]/13 == cards[1]/13 && cards[1]/13 == cards[2]/13
	high := 0
	if a == 14 && b == 3 && c == 2 {
		high = 3
	} else if a == b+1 && b == c+1 {
		high = a
	}
	switch {
	case a == c:
		return []int{5, a}
	case flush && high > 0:
		return []int{4, high}
	case flush:
		return []int{3, a, b, c}
	case high > 0:
		return []int{2, high}
	case a == b:
		return []int{1, a, c}
	case b == c:
		return []int{1, b, a}
	default:
		return []int{0, a, b, c}
	}
}

// Seats are numbered clockwise from the host. Play proceeds to the right.
func nextBattleSeat(seat, count int) int {
	return (seat + count - 1) % count
}

func (r *battleRoom) deal(now int64) error {
	if r.Rules != nil {
		return r.dealSichuan(now)
	}
	cards, err := shuffleBattle(len(r.Members))
	if err != nil {
		return err
	}
	if r.Sangong != nil {
		return r.beginSangong(now, cards)
	}
	r.beginHand(now, cards)
	return nil
}

func (r *battleRoom) beginHand(now int64, cards [][]int) {
	first := 0
	if n := len(r.Records); n > 0 {
		last := r.Records[n-1]
		// Start after the last winner, walking the previous seating order if someone left.
		seat := last.Winners[0]
		for range last.Players {
			seat = nextBattleSeat(seat, len(last.Players))
			first = slices.IndexFunc(r.Members, func(m BattleSeat) bool { return m.ID == last.Players[seat].ID })
			if first >= 0 {
				break
			}
		}
		if first < 0 {
			first = 0
		}
	}
	h := &BattleHand{Number: len(r.Records) + 1, Starter: first, Turn: first, Round: 1, Level: 1, Deadline: now + turnMS, Pot: float64(len(cards))}
	if h.Level == r.maxBlind() {
		h.CapRound = 1
	}
	for i, m := range r.Members {
		h.Players = append(h.Players, BattlePlayer{BattleSeat: m, Cards: cards[i], Paid: 1, Net: -1})
	}
	h.log(now, "deal", "每人投入 1 分，"+h.Players[first].Name+" 先行动")
	r.Hand = h
	r.Counterclockwise = true
	r.Continue = nil
}

// Use seat indices and exact paid amounts for broadcasts. Text is only for the ledger.
func (h *BattleHand) log(now int64, kind, text string) *BattleEvent {
	h.Events = append(h.Events, BattleEvent{At: now, Round: h.Round, Kind: kind, Text: text, Pot: h.Pot, Seat: h.Turn, Target: -1})
	return &h.Events[len(h.Events)-1]
}
func (h *BattleHand) active() []int {
	var ids []int
	for i, p := range h.Players {
		if p.Out == "" {
			ids = append(ids, i)
		}
	}
	return ids
}

func (r *battleRoom) finish(now int64, reason string) {
	h := r.Hand
	var best []int
	var names []string
	for _, i := range h.active() {
		diff := 1
		if len(best) > 0 {
			diff = slices.Compare(battleRank(h.Players[i].Cards), battleRank(h.Players[best[0]].Cards))
		}
		if diff > 0 {
			best = nil
		}
		if diff >= 0 {
			best = append(best, i)
		}
	}
	for i, id := range best {
		scale := 2
		if r.Match != nil {
			scale = 1
		}
		units := int(h.Pot * float64(scale))
		share := units / len(best)
		if i < units%len(best) {
			share++
		}
		p := &h.Players[id]
		p.Share = float64(share) / float64(scale)
		p.Net += p.Share
		p.Won = true
		names = append(names, p.Name)
	}
	h.Winners = best
	h.Reason = reason
	h.log(now, "pot", fmt.Sprintf("%s，%s赢得底池 %g 分", reason, strings.Join(names, "、"), h.Pot))
	// Eligibility is fixed in round one. Even folded players can receive and owe bonuses.
	// Only the stack left after splitting the pot can fund this hand's bonuses.
	// Do not spend a collection twice or let earlier receipts increase the cap.
	var budgets []int
	if r.Match != nil {
		for _, p := range h.Players {
			budgets = append(budgets, r.Match.stack(p.ID)+int(p.Net))
		}
	}
	for i, p := range h.Players {
		if !p.Eligible {
			continue
		}
		rank := battleRank(p.Cards)
		amount := float64(r.Cap)
		kind := "豹子"
		switch {
		case rank[0] == 5 && rank[1] == 14:
			kind = "AAA"
			amount *= 2
		case rank[0] == 5:
		case rank[0] == 4:
			kind = "顺金"
			amount /= 2
		default:
			continue
		}
		total := amount * float64(len(h.Players)-1)
		var payments []int
		if r.Match != nil {
			amount = float64(int(amount))
			total = 0
			payments = make([]int, len(h.Players))
			for j := range h.Players {
				if j == i {
					continue
				}
				payments[j] = min(int(amount), max(budgets[j], 0))
				budgets[j] -= payments[j]
				total += float64(payments[j])
			}
			if total == 0 {
				continue
			}
		}
		event := h.log(now, "bonus", fmt.Sprintf("%s 获得%s喜钱，其他每人给 %g 分，共 +%g", p.Name, kind, amount, total))
		event.Seat, event.Bonus, event.Amount = i, kind, total
		if payments != nil && total != amount*float64(len(h.Players)-1) {
			event.Payments = payments
			event.Text = fmt.Sprintf("%s 获得%s喜钱，按剩余积分支付，共 +%g", p.Name, kind, total)
		}
		for j := range h.Players {
			if i == j {
				continue
			}
			paid := amount
			if payments != nil {
				paid = float64(payments[j])
			}
			if paid == 0 {
				continue
			}
			h.Players[j].Bonus -= paid
			h.Players[j].Net -= paid
			h.Players[i].Bonus += paid
			h.Players[i].Net += paid
			h.log(now, "transfer", fmt.Sprintf("%s → %s · %s喜钱 %g 分", h.Players[j].Name, p.Name, kind, paid))
		}
	}
	h.Turn = -1
	h.CapDue = 0
	h.Deadline = 0
	h.Vote = nil
	h.Choosing = false
	record := *h
	record.Players = slices.Clone(h.Players)
	for i := range record.Players {
		record.Players[i].Cards = nil
	}
	r.Records = append(r.Records, record)
	if r.Match != nil {
		for _, p := range h.Players {
			account := r.Match.Players[p.ID]
			account.record(int(p.Paid), int(p.Share))
			account.LastBonus = int(p.Bonus)
			account.Bonus += account.LastBonus
			account.Balance += account.LastBonus
		}
		r.Match.finish()
	}
	r.applyRemovals()
}

// A capped lap starts immediately after the last raise, even if the raiser
// subsequently drops out. Compute the lap from the prospective seat and
// table round so the last action remains the closing turn in the ledger.
func (r *battleRoom) checkCap(now int64, turn, round int) bool {
	h := r.Hand
	if h.Level != r.maxBlind() {
		return false
	}
	n := len(h.Players)
	position := func(seat int) int {
		if r.Counterclockwise {
			return (h.Starter - seat + n) % n
		}
		return (seat - h.Starter + n) % n
	}
	lap, last := round, n-1 // When capped at deal, the lap ends just before the starter.
	for k := len(h.Events) - 1; k >= 0; k-- {
		if e := h.Events[k]; e.Kind == "raise" {
			lap, last = round-e.Round, position(e.Seat)
			if position(turn) > last {
				lap++
			}
			break
		}
	}
	h.CapRound = min(lap, maxCapRounds)
	if lap == maxCapRounds {
		// Count active seats from the current turn through the lap boundary,
		// including the current player but skipping anyone just eliminated.
		distance := func(seat int) int { return (position(seat) - position(turn) + n) % n }
		through := (last - position(turn) + n) % n
		h.CapDue = 0
		for i, p := range h.Players {
			if p.Out == "" && distance(i) <= through {
				h.CapDue++
			}
		}
	}
	if lap <= maxCapRounds {
		return false
	}
	h.log(now, "autoShow", fmt.Sprintf("封顶后已满 %d 轮，%d 人同时亮牌，不再扣分", maxCapRounds, len(h.active())))
	r.finish(now, fmt.Sprintf("封顶后已满 %d 轮，全场开牌", maxCapRounds))
	return true
}

func (r *battleRoom) advance(now int64) {
	h := r.Hand
	if len(h.active()) == 1 {
		r.finish(now, "其余玩家已出局")
		return
	}
	turn, round := h.Turn, h.Round
	for {
		if r.Counterclockwise {
			turn = nextBattleSeat(turn, len(h.Players))
		} else {
			turn = (turn + 1) % len(h.Players)
		}
		if turn == h.Starter {
			round++
		}
		if h.Players[turn].Out == "" {
			break
		}
	}
	if r.checkCap(now, turn, round) {
		return
	}
	h.Turn, h.Round = turn, round
	h.Choosing = false
	h.Proposed = false
	h.Deadline = now + turnMS
}

func (h *BattleHand) resume(now int64, seat int, reason string) {
	h.Deadline = now + h.Vote.Remaining
	h.Vote = nil
	if seat < 0 {
		h.log(now, "pollTimeout", reason+"，继续原回合")
	} else {
		h.log(now, "resume", reason+"，继续原回合").Seat = seat
	}
}
func (r *battleRoom) expire(now int64) bool {
	if v := r.Continue; v.expired(now) {
		if len(v.Yes) == len(r.Members) {
			// Only guests are outstanding. Skip them and deal to confirmed players.
			if err := r.tryRematch(now); err == nil {
				return true
			}
		}
		// Vote indices belong to the finished hand. Keep its records intact and
		// compact the lobby seats in their original order, not response order.
		for i := len(r.Members) - 1; i > 0; i-- {
			if !slices.Contains(v.Yes, i) {
				r.leaveSeat(i)
			}
		}
		r.returnToLobby()
		return true
	}
	if r.Rules != nil {
		return r.advanceSichuan(now)
	}
	if r.Sangong != nil {
		return r.advanceSangong(now)
	}
	h := r.Hand
	// A live room persisted before the limit may already be past ten laps.
	if h != nil && h.Turn >= 0 && h.CapRound == 0 && r.checkCap(now, h.Turn, h.Round) {
		return true
	}
	changed := false
	for h != nil && h.Turn >= 0 && h.Deadline <= now {
		changed = true
		at := h.Deadline
		if h.Vote != nil {
			h.resume(at, -1, "表决超时")
			continue
		}
		p := &h.Players[h.Turn]
		if h.Choosing {
			h.log(at, "choiceTimeout", p.Name+" 选择对手超时，已扣分数留在底池")
		} else {
			p.Out = "超时弃牌"
			h.log(at, "timeout", p.Name+" 超时弃牌")
		}
		r.advance(at)
	}
	return changed
}

func (r *battleRoom) move(i int, c BattleCommand, now int64) error {
	h := r.Hand
	if h == nil || h.Turn < 0 || i < 0 || i >= len(h.Players) || h.Players[i].Out != "" {
		return ErrInvalidState
	}
	p := &h.Players[i]
	if r.Match != nil && h.Vote == nil && c.Action != "fold" {
		left := float64(r.Match.stack(p.ID)) - p.Paid
		cost := r.betCost(h.Level, p.Seen)
		if left < cost || left == cost && c.Action != "call" {
			return ErrInvalidState
		}
	}
	if v := h.Vote; v != nil {
		if c.Action != "vote" || c.Poll != v.ID || slices.Contains(v.Yes, i) {
			return ErrVersionConflict
		}
		if !c.Yes {
			h.resume(now, i, p.Name+" 不同意全场比牌")
			return nil
		}
		v.Yes = append(v.Yes, i)
		h.log(now, "vote", p.Name+" 同意全场比牌").Seat = i
		if len(v.Yes) == len(h.active()) {
			r.finish(now, "全员同意，全场比牌")
		}
		return nil
	}
	// Looking belongs to the requesting seat, independently of the betting turn.
	// Keep the last bet, eligibility and clock intact, including during a peer's duel.
	if c.Action == "look" {
		if c.HandNo != 0 && c.HandNo != h.Number {
			return ErrVersionConflict
		}
		if p.Seen || (h.Choosing && h.Turn == i) {
			return ErrInvalidState
		}
		p.Seen = true
		h.log(now, "look", p.Name+" 已看牌").Seat = i
		return nil
	}
	if h.Turn != i {
		return ErrNotYourTurn
	}
	if h.Choosing || c.Action == "compare" {
		switch c.Action {
		case "cancelDuel":
			h.log(now, "cancel", p.Name+" 取消比牌，已扣分数留在底池")
		case "compare":
			if c.Target == nil || *c.Target < 0 || *c.Target >= len(h.Players) || *c.Target == i {
				return ErrInvalidInput
			}
			other := &h.Players[*c.Target]
			if other.Out != "" {
				return ErrInvalidState
			}
			// New clients select locally. A legacy startDuel already paid for this turn.
			if !h.Choosing {
				if err := r.placeBet(i, BattleCommand{Action: "startDuel"}, now); err != nil {
					return err
				}
			}
			h.log(now, "challenge", p.Name+" 向 "+other.Name+" 发起比牌").Target = *c.Target
			winner, loser := p, other
			cmp := slices.Compare(battleRank(p.Cards), battleRank(other.Cards))
			if cmp <= 0 {
				winner, loser = other, p
			}
			loser.Out = "比牌出局"
			winner.Last = "比牌胜"
			prefix := ""
			if cmp == 0 {
				prefix = "同牌，发起人负。"
			}
			event := h.log(now, "duel", prefix+winner.Name+" 胜，"+loser.Name+" 出局")
			event.Target = *c.Target
			if cmp <= 0 {
				event.Seat, event.Target = *c.Target, i
			}
		default:
			return ErrInvalidState
		}
		r.advance(now)
		return nil
	}
	switch c.Action {
	case "propose":
		if h.Round < 2 || h.Level != r.maxBlind() || h.CapRound >= maxCapRounds || h.Proposed {
			return ErrInvalidState
		}
		h.Proposed = true
		h.Vote = &BattlePoll{ID: r.Version + 1, Yes: []int{i}, No: -1, Remaining: h.Deadline - now}
		h.Deadline = now + turnMS
		h.log(now, "proposal", p.Name+" 申请全场比牌")
		return nil
	case "fold":
		p.Out = "弃牌"
		h.log(now, "fold", p.Name+" 弃牌")
	case "call", "raise", "startDuel":
		if err := r.placeBet(i, c, now); err != nil {
			return err
		}
		if h.Choosing {
			return nil
		}
	default:
		return ErrInvalidState
	}
	r.advance(now)
	return nil
}

func (r *battleRoom) placeBet(i int, c BattleCommand, now int64) error {
	h := r.Hand
	p := &h.Players[i]
	mode := "闷牌"
	if p.Seen {
		mode = "看牌"
	}
	label := "跟注"
	if c.Action == "raise" {
		level, ok := r.raiseLevel(c.Price, p.Seen)
		if !ok {
			return ErrInvalidInput
		}
		if r.Match != nil && (level != float64(int(level)) || p.Paid+c.Price > float64(r.Match.stack(p.ID))) {
			return ErrInvalidInput
		}
		label = "加注"
		h.Level = level
	} else if c.Action == "startDuel" {
		if h.Round < 2 {
			return ErrInvalidState
		}
		label = "比牌扣分"
		h.Choosing = true
	}
	if h.Round == 1 && !p.Seen {
		p.Eligible = true
	}
	price := r.betCost(h.Level, p.Seen)
	p.Paid += price
	p.Net -= price
	h.Pot += price
	p.Last = fmt.Sprintf("%s %g", label, price)
	h.log(now, c.Action, p.Name+" "+mode+p.Last+" 分").Amount = price
	return nil
}
