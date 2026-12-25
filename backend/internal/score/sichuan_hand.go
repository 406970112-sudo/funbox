package score

import (
	"crypto/rand"
	"math/big"
	"slices"
)

type sichuanSeat struct {
	Hand  []int
	Offer []int
	Lack  int
	River []int
	Melds []sichuanMeld
	Won   *sichuanWin
}

type sichuanWin struct {
	N       int             `json:"n"`
	From    int             `json:"from"`
	Self    bool            `json:"self"`
	Special string          `json:"special"`
	Gain    int             `json:"gain"`
	Order   int             `json:"order"`
	Pat     *sichuanPattern `json:"pat"`
}

type sichuanDiscard struct {
	I int `json:"i"`
	N int `json:"n"`
}

type sichuanEvent struct {
	ID      int    `json:"id"`
	Kind    string `json:"kind"`
	I       int    `json:"i"`
	N       int    `json:"n"`
	From    int    `json:"from"`
	Winners []int  `json:"winners"`
	Gain    int    `json:"gain"`
	Auto    bool   `json:"auto"`
}

// SichuanHand is the private, serializable game state. Only view() may
// produce a network response, including when someone reconnects.
type SichuanHand struct {
	Number   int
	Rules    SichuanRules
	Balances [4]int
	Limited  bool
	Net      [4]int
	Dealer   int
	Players  [4]sichuanSeat
	Wall     []int
	Phase    string
	Turn     int
	ActionID int
	Deadline int64
	Drawn    int
	Special  string
	Last     *sichuanDiscard
	Event    *sichuanEvent
	Claims   [4]string // win/meld pending, yes/pass answered
	Log      []sichuanPayment
	Done     bool
	Reason   string
}

func newSichuanHand(number int, rules SichuanRules, balances [4]int, now int64) (*SichuanHand, error) {
	if number < 1 || !rules.valid() || slices.Min(balances[:]) < 0 {
		return nil, ErrInvalidInput
	}
	deck := make([]int, 0, 108)
	for n := 1; n <= 29; n++ {
		if sichuanTile(n) {
			deck = append(deck, n, n, n, n)
		}
	}
	for i := len(deck) - 1; i > 0; i-- {
		j, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			return nil, err
		}
		deck[i], deck[j.Int64()] = deck[j.Int64()], deck[i]
	}
	h := &SichuanHand{
		Number: number, Rules: rules, Balances: balances, Limited: balances != [4]int{},
		Dealer: (number - 1) % 4, ActionID: number * 1000, Log: []sichuanPayment{},
	}
	for i := range h.Players {
		size := 13
		if i == h.Dealer {
			size++
		}
		h.Players[i] = sichuanSeat{Hand: deck[:size:size], Lack: -1, River: []int{}, Melds: []sichuanMeld{}}
		slices.Sort(h.Players[i].Hand)
		deck = deck[size:]
	}
	h.Wall = deck
	if rules.Exchange {
		h.stage("swap", -1, now)
	} else {
		h.stage("lack", -1, now)
	}
	return h, nil
}

// One ID and deadline per decision, shared by simultaneous participants.
// Joining, reconnecting and an opponent's answer never reset the timer.
func (h *SichuanHand) stage(phase string, turn int, now int64) {
	h.ActionID++
	h.Phase, h.Turn, h.Deadline = phase, turn, now+30_000
	if phase == "done" {
		h.Done, h.Deadline = true, 0
	}
}

func (h *SichuanHand) won(i int) bool {
	return i >= 0 && i < 4 && h.Players[i].Won != nil
}

func (h *SichuanHand) setBalance(seat, balance int) {
	if h.Limited && seat >= 0 && seat < 4 {
		h.Balances[seat] = balance
	}
}

func (p *sichuanSeat) missing() bool {
	return slices.ContainsFunc(p.Hand, func(n int) bool { return n/10 == p.Lack })
}

func (p *sichuanSeat) copies(n int) int {
	total := 0
	for _, card := range p.Hand {
		if card == n {
			total++
		}
	}
	return total
}

func (p *sichuanSeat) remove(n, count int) {
	for ; count > 0; count-- {
		at := slices.Index(p.Hand, n)
		p.Hand = slices.Delete(p.Hand, at, at+1)
	}
}

func (p *sichuanSeat) canOffer(tiles []int) bool {
	if len(tiles) != 3 {
		return false
	}
	var used sichuanCounts
	for _, n := range tiles {
		if !sichuanTile(n) || n/10 != tiles[0]/10 || used[n] >= p.copies(n) {
			return false
		}
		used[n]++
	}
	return true
}

func (h *SichuanHand) exchange(i int, tiles []int, auto bool, now int64) {
	h.Players[i].Offer = slices.Clone(tiles)
	for _, p := range h.Players {
		if len(p.Offer) == 0 {
			return
		}
	}
	for j := range h.Players {
		p := &h.Players[j]
		for _, n := range p.Offer {
			p.remove(n, 1)
		}
		p.Hand = append(p.Hand, h.Players[(j+1)%4].Offer...)
		slices.Sort(p.Hand)
	}
	h.event("exchange", -1, 0, -1, auto)
	h.stage("lack", -1, now)
}

func (h *SichuanHand) chooseLack(i, suit int, auto bool, now int64) {
	h.Players[i].Lack = suit
	for _, p := range h.Players {
		if p.Lack < 0 {
			return
		}
	}
	h.event("lack", -1, 0, -1, auto)
	h.offerDraw(h.Dealer, now)
}

func (h *SichuanHand) event(kind string, i, n, from int, auto bool) {
	h.Event = &sichuanEvent{ID: h.ActionID, Kind: kind, I: i, N: n, From: from, Winners: []int{}, Auto: auto}
}

func (h *SichuanHand) pattern(i, extra int) *sichuanPattern {
	special, opening := "", ""
	if extra == 0 {
		special = h.Special
	}
	if h.Rules.Sky {
		discards, untouched := 0, true
		for _, p := range h.Players {
			discards += len(p.River)
			untouched = untouched && p.Won == nil && len(p.Melds) == 0
		}
		if untouched && extra == 0 && i == h.Dealer && discards == 0 {
			opening = "天胡"
		}
		if untouched && i != h.Dealer && (extra == 0 && len(h.Players[i].River) == 0 ||
			extra != 0 && discards == 1 && h.Last != nil && h.Last.I == h.Dealer) {
			opening = "地胡"
		}
	}
	return h.Rules.pattern(&h.Players[i], extra, special, opening)
}

func (h *SichuanHand) offerDraw(i int, now int64) {
	if h.pattern(i, 0) != nil {
		if h.Drawn == 0 { // Dealer wins directly after choosing a suit.
			h.Drawn = h.Players[i].Hand[len(h.Players[i].Hand)-1]
		}
		h.stage("hu", i, now)
		return
	}
	h.stage("discard", i, now)
}

func (h *SichuanHand) draw(i int, supplement bool, now int64) {
	h.Drawn, h.Wall = h.Wall[0], h.Wall[1:]
	h.Players[i].Hand = append(h.Players[i].Hand, h.Drawn)
	h.Special = ""
	if supplement {
		h.Special = "bloom"
	} else if len(h.Wall) == 0 {
		h.Special = "moon"
	}
	h.offerDraw(i, now)
}

func (h *SichuanHand) next(from int, now int64) {
	h.Special, h.Drawn, h.Claims = "", 0, [4]string{}
	next, active := -1, 0
	for k := 1; k <= 4; k++ {
		i := (from + k) % 4
		if !h.won(i) {
			active++
			if next == -1 {
				next = i
			}
		}
	}
	if active > 1 && len(h.Wall) > 0 {
		h.draw(next, false, now)
		return
	}
	if active == 1 {
		h.Reason = "三家已胡"
	} else {
		h.Reason = "牌墙已空"
		h.checkWaits()
	}
	h.stage("done", -1, now)
}

func (h *SichuanHand) discard(i, n int, auto bool, now int64) {
	p := &h.Players[i]
	p.remove(n, 1)
	slices.Sort(p.Hand)
	p.River = append(p.River, n)
	h.Last = &sichuanDiscard{i, n}
	h.Drawn, h.Special = 0, ""
	h.event("discard", i, n, i, auto)
	for j := range h.Players {
		if j != i && !h.won(j) && h.pattern(j, n) != nil {
			h.Claims[j] = "win"
		}
	}
	if slices.Contains(h.Claims[:], "win") {
		h.stage("claim", i, now)
		return
	}
	h.offerMeld(now)
}

// At most one other player can hold two copies of the discarded tile.
// A meld is offered only once all possible winners have declined.
func (h *SichuanHand) offerMeld(now int64) {
	from, n := h.Last.I, h.Last.N
	h.Claims = [4]string{}
	for i, p := range h.Players {
		if i != from && !h.won(i) && p.Lack != n/10 && !p.missing() && p.copies(n) >= 2 {
			h.Claims[i] = "meld"
			h.stage("claim", from, now)
			return
		}
	}
	h.next(from, now)
}

func (h *SichuanHand) replyWin(i int, yes, auto bool, now int64) {
	h.Claims[i] = "pass"
	if yes {
		h.Claims[i] = "yes"
	}
	if slices.Contains(h.Claims[:], "win") {
		return
	}
	// Settle in seat order, independent of arrival order or reconnects.
	var winners []int
	for k := 1; k <= 3; k++ {
		j := (h.Last.I + k) % 4
		if h.Claims[j] == "yes" {
			winners = append(winners, j)
		}
	}
	if len(winners) == 0 {
		h.offerMeld(now)
		return
	}
	h.win(winners, h.Last.I, h.Last.N, auto, now)
}

func (h *SichuanHand) meld(i int, kind string, n, from int, auto bool, now int64) {
	p := &h.Players[i]
	m := sichuanMeld{kind, n, from}
	count := m.size()
	if from >= 0 {
		source := &h.Players[from]
		source.River = source.River[:len(source.River)-1]
		count--
	} else if kind == "add" {
		count = 1
		at := slices.IndexFunc(p.Melds, func(v sichuanMeld) bool { return v.Kind == "pung" && v.N == n })
		p.Melds = slices.Delete(p.Melds, at, at+1)
	}
	p.remove(n, count)
	slices.Sort(p.Hand)
	p.Melds = append(p.Melds, m)
	h.Last, h.Drawn, h.Special, h.Claims = nil, 0, "", [4]string{}
	h.event(kind, i, n, from, auto)
	if kind == "pung" {
		h.stage("discard", i, now)
		return
	}
	h.Event.Gain = h.kongScore(i, m, true)
	h.draw(i, true, now)
}

func (h *SichuanHand) act(i int, action string, tiles []int, now int64) error {
	if now >= h.Deadline {
		return ErrNotYourTurn
	}
	return h.move(i, action, tiles, false, now)
}

func (h *SichuanHand) move(i int, action string, tiles []int, auto bool, now int64) error {
	if i < 0 || i >= 4 || h.Done || h.won(i) {
		return ErrNotYourTurn
	}
	actions, kongs := h.legal(i)
	if len(actions) == 0 {
		return ErrNotYourTurn
	}
	if !slices.Contains(actions, action) {
		return ErrInvalidInput
	}
	p := &h.Players[i]
	switch action {
	case "exchange":
		if !p.canOffer(tiles) {
			return ErrInvalidInput
		}
		h.exchange(i, tiles, auto, now)
	case "lack":
		if len(tiles) != 1 || tiles[0] < 0 || tiles[0] > 2 {
			return ErrInvalidInput
		}
		h.chooseLack(i, tiles[0], auto, now)
	case "discard":
		if len(tiles) != 1 || !slices.Contains(p.Hand, tiles[0]) || p.missing() && tiles[0]/10 != p.Lack {
			return ErrInvalidInput
		}
		h.discard(i, tiles[0], auto, now)
	case "dark", "add":
		if len(tiles) != 1 || !slices.ContainsFunc(kongs, func(k sichuanKong) bool {
			return k.Kind == action && k.N == tiles[0]
		}) {
			return ErrInvalidInput
		}
		h.meld(i, action, tiles[0], -1, auto, now)
	case "pung", "kong":
		// A tile picker may echo the offered discard. The authoritative
		// tile always comes from the server-side river.
		if len(tiles) > 1 || len(tiles) == 1 && tiles[0] != h.Last.N {
			return ErrInvalidInput
		}
		h.meld(i, action, h.Last.N, h.Last.I, auto, now)
	default:
		if len(tiles) != 0 {
			return ErrInvalidInput
		}
		switch {
		case h.Phase == "hu":
			if action == "win" {
				h.win([]int{i}, i, h.Drawn, auto, now)
			} else {
				h.Special = ""
				h.stage("discard", i, now)
			}
		case h.Claims[i] == "win":
			h.replyWin(i, action == "win", auto, now)
		default:
			h.next(h.Last.I, now)
		}
	}
	return nil
}
