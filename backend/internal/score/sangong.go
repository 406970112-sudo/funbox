package score

import (
	"fmt"
	"slices"
)

type SangongRules struct {
	Bank  string `json:"bank"`
	Timed bool   `json:"timed"` // Only the betting window is optional.
	XMode string `json:"xMode,omitempty"`
	Xs    []int  `json:"xs,omitempty"`
}

// 8, 9, mixed court cards, small triple, big triple, 333.
// Equal multipliers do not imply a tie in the comparison.
var sangongEight = []int{2, 3, 4, 5, 5, 6}

// Upgrade old clients and rooms at creation/configuration or a new deal.
// Never apply defaults to an already dealt hand or a history entry.
func (s SangongRules) snapshot() SangongRules {
	if s.XMode == "" {
		s.XMode = "eight"
	}
	if s.XMode == "eight" && s.Xs == nil {
		s.Xs = sangongEight
	}
	s.Xs = slices.Clone(s.Xs)
	return s
}

func (s SangongRules) valid() bool {
	if s.Bank != "nine" && s.Bank != "rotate" {
		return false
	}
	switch s.XMode {
	case "eight":
		return slices.Equal(s.Xs, sangongEight)
	case "custom":
		return len(s.Xs) == len(sangongEight) && !slices.ContainsFunc(s.Xs, func(n int) bool { return n < 2 || n > 99 })
	}
	return false
}

func (s SangongRules) equal(other SangongRules) bool {
	return s.Bank == other.Bank && s.Timed == other.Timed && s.XMode == other.XMode && slices.Equal(s.Xs, other.Xs)
}

func (s SangongRules) maxFactor() int {
	if len(s.Xs) == 0 {
		return 1 // Pre-upgrade hands reserved only the original wager.
	}
	return slices.Max(s.Xs)
}

func (s SangongRules) factor(v sangongRank) int {
	if len(s.Xs) == 0 {
		return 1
	}
	if tier := v.key[0]; tier > 0 {
		return s.Xs[1+tier]
	}
	if points := v.key[1]; points >= 8 {
		return s.Xs[points-8]
	}
	return 1
}

// Keep rules with the ledger even if the host later reconfigures the room.
type SangongHand struct {
	SangongRules
	Cap          int    `json:"cap"`
	Phase        string `json:"phase"`
	DealAt       int64  `json:"dealAt"`
	RevealAt     int64  `json:"revealAt"`
	NextDealer   int    `json:"nextDealer"`
	StartVersion int64  `json:"startVersion"`
}

const sangongRevealMS int64 = 5000

// Private viewing and public reveal share the same server-side deal barrier.
func (s *SangongHand) canReveal(now int64) bool {
	return s.Phase == "reveal" && now >= s.RevealAt
}

type sangongRank struct {
	key      [5]int
	kind, fx string
}

// Cards retain Battle's 2..A within ♠♥♣♦ encoding. Here A is low, and
// matching points are broken by court count, highest rank, then suit.
func sangongValue(cards []int) sangongRank {
	var ranks [3]int
	points, courts, high := 0, 0, 0
	for j, card := range cards {
		rank := (card%13+1)%13 + 1
		ranks[j] = rank
		if rank > 10 {
			courts++
		} else {
			points = (points + rank) % 10
		}
		high = max(high, rank*4+3-card/13)
	}
	tier := 0
	if ranks[0] == ranks[1] && ranks[1] == ranks[2] {
		switch {
		case ranks[0] == 3:
			tier = 4
		case courts == 3:
			tier = 3
		default:
			tier = 2
		}
	} else if courts == 3 {
		tier = 1
	}
	v := sangongRank{kind: [...]string{"", "混三公", "小三公", "大三公", "333"}[tier],
		fx: [...]string{"", "mixed", "small", "big", "boom"}[tier]}
	if tier != 0 {
		points = 0
	} else {
		if points == 9 {
			v.fx = "nine"
		}
		if courts == 0 {
			v.kind = fmt.Sprintf("%d点", points)
		} else {
			v.kind = []string{"", "单公", "双公"}[courts] + string([]rune("零一二三四五六七八九")[points])
		}
	}
	v.key = [5]int{tier, points, courts, high / 4, high % 4}
	return v
}

func (v sangongRank) beats(other sangongRank) bool {
	return slices.Compare(v.key[:], other.key[:]) > 0
}

func (v sangongRank) reason(bank sangongRank) string {
	won := v.beats(bank)
	if v.key[0] != bank.key[0] || v.key[1] != bank.key[1] {
		if won {
			return v.kind + "胜" + bank.kind
		}
		return bank.kind + "胜" + v.kind
	}
	prefix := ""
	if !won {
		prefix = "庄家"
	}
	if v.key[2] != bank.key[2] {
		return "同点，" + prefix + "公牌更多"
	}
	if v.key[3] != bank.key[3] {
		return prefix + "最大牌更大"
	}
	return prefix + "最大牌花色更大"
}

// Use immutable member IDs: a decline, kick, or points elimination can
// change seat indices between hands. Only players still seated can inherit.
func sangongDealer(last *BattleHand, seats []BattleSeat, bank string) int {
	if last == nil || len(seats) == 0 {
		return 0
	}
	find := func(id int) int {
		return slices.IndexFunc(seats, func(s BattleSeat) bool { return s.ID == id })
	}
	dealer := find(last.Players[last.Starter].ID)
	if bank == "nine" {
		var top sangongRank
		winner := -1
		for _, p := range last.Players {
			if p.FX != "nine" {
				continue
			}
			seat := find(p.ID)
			if seat < 0 {
				continue
			}
			rank := sangongValue(p.Cards)
			if winner < 0 || rank.beats(top) {
				winner, top = seat, rank
			}
		}
		if winner >= 0 {
			return winner
		}
		if dealer >= 0 {
			return dealer
		}
	} else if dealer >= 0 {
		return (dealer + 1) % len(seats)
	}
	for step := 1; step < len(last.Players); step++ {
		p := last.Players[(last.Starter+step)%len(last.Players)]
		if seat := find(p.ID); seat >= 0 {
			return seat
		}
	}
	return 0
}

func (r *battleRoom) sangongStarter(seats []BattleSeat) int {
	if len(r.Records) == 0 {
		return 0
	}
	return sangongDealer(&r.Records[len(r.Records)-1], seats, r.Sangong.Bank)
}

func (r *battleRoom) sangongSeats() []BattleSeat {
	if r.Match == nil {
		return r.Members
	}
	seats := make([]BattleSeat, 0, len(r.Members))
	for _, s := range r.Members {
		if !r.Match.exited(s.ID) {
			seats = append(seats, s)
		}
	}
	return seats
}

func (r *battleRoom) sangongCanContinue() bool {
	seats := r.sangongSeats()
	if len(seats) < 3 {
		return false
	}
	if r.Hand != nil && r.Hand.Turn >= 0 {
		return true
	}
	// Each seat must cover a minimum wager at the highest factor. Stop
	// rather than change dealer, force a player out or settle partially.
	highest := r.Sangong.snapshot().maxFactor()
	dealer := r.sangongStarter(seats)
	for i, seat := range seats {
		need := highest
		if i == dealer {
			need *= len(seats) - 1
		}
		if r.Match.stack(seat.ID) < need {
			return false
		}
	}
	return true
}

func (r *battleRoom) beginSangong(now int64, hands [][]int) error {
	n := len(r.Members)
	if n < 3 || n > 8 || n != len(hands) {
		return ErrInvalidState
	}
	rules := r.Sangong.snapshot()
	if !rules.valid() {
		return ErrInvalidInput
	}
	dealer := r.sangongStarter(r.Members)
	h := &BattleHand{Number: len(r.Records) + 1, Starter: dealer, Turn: dealer, Round: 1, Players: make([]BattlePlayer, n),
		Sangong: &SangongHand{SangongRules: rules, Cap: r.Cap, Phase: "bet", NextDealer: -1, StartVersion: r.Version + 1}}
	if r.Sangong.Timed {
		h.Deadline = now + turnMS
	}
	limit := r.Cap
	highest := rules.maxFactor()
	if r.Match != nil {
		// Compute limits without looking at any cards, even after shuffling.
		limit = min(limit, r.Match.stack(r.Members[dealer].ID)/(n-1)/highest)
	}
	// Keep the shuffle private until the deal finishes. Mirror the animation's
	// three passes from the dealer, one card per seat counterclockwise.
	seat := dealer
	for j := 0; j < n*3; j++ {
		h.Players[seat].Cards = append(h.Players[seat].Cards, hands[j/3][j%3])
		seat = nextBattleSeat(seat, n)
	}
	for i, m := range r.Members {
		p := &h.Players[i]
		p.BattleSeat = m
		if i == dealer {
			continue
		}
		p.MaxBet = limit
		if r.Match != nil {
			p.MaxBet = min(limit, r.Match.stack(m.ID)/highest)
			p.Reserved = p.MaxBet * highest
			h.Players[dealer].Reserved += p.Reserved
		}
		if p.MaxBet < 1 {
			return ErrMatchLow
		}
	}
	h.log(now, "sangong", r.Members[dealer].Name+"坐庄")
	r.Hand, r.Continue = h, nil
	return nil
}

// Keep in sync with packages/three-card/table/effects.js dealDuration.
func sangongDealDuration(n int) int64 {
	step := 97
	if n < 5 {
		step = 145
	} else if n <= 6 {
		step = 118
	}
	return int64(940 + (3*n-1)*step)
}

func (h *BattleHand) sangongBet(seat, amount int, now int64) error {
	p := &h.Players[seat]
	if h.Sangong.Phase != "bet" || seat == h.Starter || p.Paid != 0 {
		return ErrInvalidState
	}
	if amount < 1 || amount > p.MaxBet {
		return ErrInvalidInput
	}
	p.Paid = float64(amount)
	if p.Reserved > 0 {
		needed := amount * h.Sangong.maxFactor()
		h.Players[h.Starter].Reserved -= p.Reserved - needed
		p.Reserved = needed
	}
	h.Pot += p.Paid
	e := h.log(now, "bet", fmt.Sprintf("%s押%d分", p.Name, amount))
	e.Seat, e.Amount = seat, p.Paid
	for i, q := range h.Players {
		if i != h.Starter && q.Paid == 0 {
			return nil
		}
	}
	h.Sangong.Phase = "reveal"
	h.Sangong.DealAt = now
	h.Sangong.RevealAt = now + sangongDealDuration(len(h.Players))
	h.Deadline = h.Sangong.RevealAt + sangongRevealMS
	h.log(now, "deal", "从庄家开始逆时针发牌")
	return nil
}

func (r *battleRoom) revealSangong(seat int, now int64) error {
	h := r.Hand
	p := &h.Players[seat]
	if !h.Sangong.canReveal(now) || p.Seen {
		return ErrInvalidState
	}
	v := sangongValue(p.Cards)
	p.Seen, p.Kind, p.FX = true, v.kind, v.fx
	h.log(now, "reveal", p.Name+"亮牌 · "+p.Kind).Seat = seat
	if !slices.ContainsFunc(h.Players, func(q BattlePlayer) bool { return !q.Seen }) {
		r.finishSangong(now)
	}
	return nil
}

func (r *battleRoom) finishSangong(now int64) {
	h := r.Hand
	banker := &h.Players[h.Starter]
	bank := sangongValue(banker.Cards)
	wins := 0
	for i := range h.Players {
		if i == h.Starter {
			continue
		}
		p := &h.Players[i]
		v := sangongValue(p.Cards)
		p.Last = v.reason(bank)
		if v.beats(bank) {
			p.Net = p.Paid * float64(h.Sangong.factor(v))
		} else {
			p.Net = -p.Paid * float64(h.Sangong.factor(bank))
			wins++
		}
		banker.Net -= p.Net
	}
	banker.Last = fmt.Sprintf("赢 %d 家 · 输 %d 家", wins, len(h.Players)-1-wins)
	for i := range h.Players {
		p := &h.Players[i]
		p.Won = p.Net > 0
		if p.Won {
			h.Winners = append(h.Winners, i)
		}
		if r.Match != nil {
			r.Match.Players[p.ID].record(p.Reserved, p.Reserved+int(p.Net))
		}
		p.Reserved = 0
	}
	h.Sangong.Phase = "done"
	h.Turn, h.Deadline, h.Reason = -1, 0, "全桌亮牌"
	if r.Match != nil {
		r.Match.finish()
	}
	// Present the next active dealer at their position on the current
	// table, before points exits compact the seating for the rematch.
	if seats := r.sangongSeats(); len(seats) >= 3 {
		id := seats[sangongDealer(h, seats, h.Sangong.Bank)].ID
		h.Sangong.NextDealer = slices.IndexFunc(h.Players, func(p BattlePlayer) bool { return p.ID == id })
	}
	h.log(now, "end", h.Reason)
	r.Records = append(r.Records, *h)
	r.applyRemovals()
}

func (r *battleRoom) advanceSangong(now int64) bool {
	h := r.Hand
	if h == nil || h.Turn < 0 {
		return false
	}
	changed := false
	if h.Sangong.Phase == "bet" && h.Deadline > 0 && h.Deadline <= now {
		at := h.Deadline
		for i, p := range h.Players {
			if i != h.Starter && p.Paid == 0 && h.sangongBet(i, 1, at) == nil {
				changed = true
			}
		}
	}
	if h.Sangong.Phase != "reveal" {
		return changed
	}
	// An in-flight room from an older server can have a 30 s or no deadline.
	// Derive it from the original deal, never from the reconnect time.
	if deadline := h.Sangong.RevealAt + sangongRevealMS; h.Deadline != deadline {
		h.Deadline, changed = deadline, true
	}
	if !h.Sangong.canReveal(now) {
		return changed
	}
	for i, p := range h.Players {
		if p.Seen {
			continue
		}
		at := h.Deadline
		if r.Match != nil && r.Match.Players[p.ID].Leaving && now < at {
			at = h.Sangong.RevealAt
		}
		if at > 0 && at <= now && r.revealSangong(i, at) == nil {
			changed = true
		}
	}
	return changed
}

func (r *battleRoom) applySangong(i int, c BattleCommand, now int64) error {
	if i < 0 || r.Closed || r.Final != nil {
		return ErrInvalidState
	}
	h := r.Hand
	if h != nil && h.Turn >= 0 {
		if r.Match == nil {
			// A host who can see their own hand must no longer be able to
			// discard this deal. Finishing it takes at most five seconds.
			if h.Sangong.canReveal(now) && (c.Action == "return" || c.Action == "close" || c.Action == "settle") {
				return ErrInvalidState
			}
			switch c.Action {
			case "close", "settle", "remove", "undoRemove", "allowRejoin":
				return r.apply(i, c, now)
			}
		}
		// A cancelled, unscored hand can reuse the same number. Bind all
		// parallel bets and reveals to the current start, not just handNo.
		if c.HandNo != h.Number || c.Version < h.Sangong.StartVersion || c.Version > r.Version {
			return ErrVersionConflict
		}
		if r.Match == nil && c.Action == "return" {
			if i != 0 {
				return ErrForbidden
			}
			if c.Version != r.Version {
				return ErrVersionConflict
			}
			r.applyRemovals()
			r.returnToLobby()
			return nil
		}
		if r.Match != nil {
			account := r.Match.Players[r.Members[i].ID]
			if account.Leaving || account.Exit != "" {
				return ErrForbidden
			}
			if c.Action == "leave" {
				if c.Poll != 0 || c.Version != r.Version {
					return ErrVersionConflict
				}
				account.Leaving = true
				if h.Sangong.Phase == "bet" && i != h.Starter && h.Players[i].Paid == 0 {
					return h.sangongBet(i, 1, now)
				}
				if h.Sangong.canReveal(now) && !h.Players[i].Seen {
					return r.revealSangong(i, now)
				}
				return nil
			}
		}
		switch c.Action {
		case "bet":
			return h.sangongBet(i, c.Wager, now)
		case "reveal":
			return r.revealSangong(i, now)
		}
		return ErrInvalidState
	}
	if c.Action == "reveal" && h != nil && c.HandNo == h.Number {
		// A tap may cross the automatic reveal in transit. Let the caller
		// refresh the finished hand without scoring or announcing it again.
		return ErrVersionConflict
	}
	if c.Action == "configure" && r.Match != nil && c.Sangong != nil {
		c.Sangong.Timed = true
	}
	if c.Action == "respond" && !c.Yes {
		if c.Poll == 0 {
			return ErrInvalidState
		}
		c.Action = "leave"
	}
	if c.Action == "leave" && r.Match == nil && i != 0 && h != nil && r.Continue != nil && slices.Contains(r.Continue.Yes, i) {
		if c.Poll != r.Continue.ID || c.HandNo != h.Number || c.Version < c.Poll || c.Version > r.Version {
			return ErrVersionConflict
		}
		r.returnToLobby()
		r.leaveSeat(i)
		return nil
	}
	if c.Action == "cancelRematch" && r.Match == nil {
		return ErrInvalidState
	}
	if !slices.Contains([]string{"configure", "start", "ready", "rename", "leave", "close", "return", "rematch", "respond", "settle", "cancelRematch", "remove", "undoRemove", "allowRejoin"}, c.Action) {
		return ErrInvalidInput
	}
	return r.apply(i, c, now)
}
