package score

import (
	"crypto/rand"
	"errors"
	"math/big"
	"slices"
	"strings"
)

var errHoldemDeal = errors.New("holdem deal invariant failed")

// Only persisted while playing. It must never be served as a network view.
type holdemDeal struct {
	HoldemHand
	Deck      []string
	Pending   []int
	Aggressor int
	// An unposted player can spend their entire stack before their first
	// action. Zero then means empty, even though ordinary games omit stacks.
	StackLimited bool `json:",omitempty"`
}

func holdemDeck() []string {
	deck := make([]string, 0, 52)
	for _, suit := range holdemSuits {
		for _, rank := range holdemRanks {
			deck = append(deck, string([]rune{rank, suit}))
		}
	}
	return deck
}

func shuffleHoldem() ([]string, error) {
	deck := holdemDeck()
	for i := len(deck) - 1; i > 0; i-- {
		j, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			return nil, err
		}
		deck[i], deck[j.Int64()] = deck[j.Int64()], deck[i]
	}
	return deck, nil
}

// Retain the previous order even when players have left or rejoined.
// In heads-up, the last big blind gets the button if still seated.
func holdemButton(last *HoldemHand, ids []int) (int, error) {
	if last == nil {
		v, err := rand.Int(rand.Reader, big.NewInt(int64(len(ids))))
		if err != nil {
			return 0, err
		}
		return int(v.Int64()), nil
	}
	if len(ids) == 2 {
		if i := slices.Index(ids, last.Players[last.BigBlind].ID); i >= 0 {
			return i, nil
		}
	}
	for k := 1; k <= len(last.Players); k++ {
		id := last.Players[(last.Dealer+k)%len(last.Players)].ID
		if i := slices.Index(ids, id); i >= 0 {
			return i, nil
		}
	}
	return 0, nil
}

func newHoldemDeal(number int, rules HoldemRules, players []HoldemPlayer, button int, deck []string, now int64) *holdemDeal {
	n := len(players)
	sb := (button + 1) % n
	if n == 2 {
		sb = button
	}
	bb := (sb + 1) % n
	d := &holdemDeal{HoldemHand: HoldemHand{
		Number: number, Players: players, Dealer: button, SmallBlind: sb, BigBlind: bb,
		Board: []string{}, Street: "preflop", Highest: rules.BigBlind, LastFullRaise: rules.BigBlind,
	}, Deck: deck, Aggressor: -1}
	for k, card := range deck[:2*n] {
		p := &players[(button+1+k)%n]
		p.Hole = append(p.Hole, card)
	}
	small, big := rules.BigBlind/2, rules.BigBlind
	if players[bb].Stack > 0 {
		d.StackLimited = true
		small = min(small, players[sb].Stack)
		big = min(big, players[bb].Stack)
		d.Highest = max(small, big)
	}
	d.post(sb, small, "smallBlind", "", now)
	d.post(bb, big, "bigBlind", "", now)
	d.Pending = d.clockwise(bb+1, false)
	d.nextTurn(rules, now)
	return d
}

func (d *holdemDeal) clockwise(first int, behindOnly bool) []int {
	var seats []int
	for k := range d.Players {
		i := (first + k) % len(d.Players)
		p := d.Players[i]
		if !p.Folded && (!behindOnly || p.StreetPaid < d.Highest) {
			seats = append(seats, i)
		}
	}
	return seats
}

func (d *holdemDeal) nextTurn(rules HoldemRules, now int64) {
	d.Turn = d.Pending[0]
	d.TurnMemberID = d.Players[d.Turn].ID
	d.TurnID++
	if rules.TurnSeconds > 0 {
		d.Deadline = now + int64(rules.TurnSeconds)*1000
	}
}

func (d *holdemDeal) legal(rules HoldemRules) HoldemLegal {
	diff := d.Highest - d.Players[d.Turn].StreetPaid
	l := HoldemLegal{Fold: diff > 0, Check: diff == 0, CallBy: diff}
	if d.Highest < rules.Cap {
		l.MinRaiseTo = min(rules.Cap, d.Highest+d.LastFullRaise)
		l.MaxRaiseTo = rules.Cap
	}
	p := d.Players[d.Turn]
	if d.StackLimited || p.Stack > 0 {
		left := p.Stack - p.Paid
		if left < diff {
			l.CallBy = 0
			l.ShortBy = diff - left
		}
		l.MaxRaiseTo = min(l.MaxRaiseTo, p.StreetPaid+left)
		if l.MaxRaiseTo < l.MinRaiseTo {
			l.MinRaiseTo = 0
			l.MaxRaiseTo = 0
		}
	}
	return l
}

func (d *holdemDeal) post(i, to int, kind, auto string, now int64) {
	p := &d.Players[i]
	delta := to - p.StreetPaid
	p.Last = kind
	p.StreetPaid = to
	p.Paid += delta
	d.Pot += delta
	d.Events = append(d.Events, HoldemEvent{At: now, Street: d.Street, Kind: kind, Seat: i, MemberID: p.ID, To: to, PaidDelta: delta, PotAfter: d.Pot, Auto: auto})
}

func (d *holdemDeal) move(rules HoldemRules, action string, to int, auto string, now int64) error {
	i := d.Turn
	p := &d.Players[i]
	l := d.legal(rules)
	active := action == "bet" || action == "raise"
	if !active && to != 0 {
		return ErrInvalidInput
	}
	switch action {
	case "check":
		if !l.Check {
			return ErrInvalidInput
		}
		to = p.StreetPaid
	case "call":
		if l.CallBy <= 0 {
			return ErrInvalidInput
		}
		to = d.Highest
	case "fold":
		if !l.Fold && auto != "leave" {
			return ErrInvalidInput
		}
		p.Folded, p.FoldStreet = true, d.Street
		to = p.StreetPaid
	case "bet", "raise":
		if (action == "bet") != (d.Highest == 0) || l.MaxRaiseTo == 0 || to < l.MinRaiseTo || to > l.MaxRaiseTo {
			return ErrInvalidInput
		}
		d.LastFullRaise = max(d.LastFullRaise, to-d.Highest)
		d.Highest = to
		d.Aggressor = i
	default:
		return ErrInvalidInput
	}
	d.post(i, to, action, auto, now)
	d.Pending = d.Pending[1:]
	if active {
		d.Pending = d.clockwise(i+1, true)
	}
	stillIn := d.clockwise(d.Dealer+1, false)
	if len(stillIn) == 1 {
		d.finish(stillIn, now)
		return nil
	}
	if len(d.Pending) == 0 {
		for _, j := range stillIn {
			if d.Players[j].StreetPaid != d.Highest {
				return ErrBalancesNotZero
			}
		}
		if d.Street == "river" {
			d.finish(stillIn, now)
			return nil
		}
		// Burn one card before each street.
		offset := 2 * len(d.Players)
		switch d.Street {
		case "preflop":
			d.Board = append(d.Board, d.Deck[offset+1:offset+4]...)
			d.Street = "flop"
		case "flop":
			d.Board = append(d.Board, d.Deck[offset+5])
			d.Street = "turn"
		case "turn":
			d.Board = append(d.Board, d.Deck[offset+7])
			d.Street = "river"
		}
		d.Highest, d.LastFullRaise, d.Aggressor = 0, rules.BigBlind, -1
		for j := range d.Players {
			d.Players[j].StreetPaid = 0
			if !d.Players[j].Folded {
				d.Players[j].Last = ""
			}
		}
		d.Pending = stillIn
	}
	d.nextTurn(rules, now)
	return nil
}

// Include folded contributions when finding the second-highest wager.
func (d *holdemDeal) refund(now int64) {
	leader, first, second := -1, 0, 0
	for i, p := range d.Players {
		if p.StreetPaid > first {
			leader, first, second = i, p.StreetPaid, first
		} else {
			second = max(second, p.StreetPaid)
		}
	}
	if first > second {
		d.Players[leader].Refund = first - second
		d.post(leader, second, "refund", "", now)
		d.Highest = second
	}
}

func (d *holdemDeal) finish(stillIn []int, now int64) {
	d.refund(now)
	d.FinishedAt = now
	d.Pending = nil
	d.Turn, d.TurnMemberID, d.Deadline = -1, 0, 0
	if len(stillIn) == 1 {
		d.Reason = "fold"
		d.Winners = stillIn
	} else {
		d.Reason = "showdown"
		d.ShowOrder = stillIn
		if d.Aggressor >= 0 {
			d.ShowOrder = d.clockwise(d.Aggressor, false)
		}
		var best []int
		// 'stillIn' is button-left first, including when the showing
		// order differs. This also determines who gets an odd point.
		for _, i := range stillIn {
			p := &d.Players[i]
			p.evaluate(d.Board)
			cmp := slices.Compare(p.Rank, best)
			if cmp > 0 {
				best = p.Rank
				d.Winners = nil
			}
			if cmp >= 0 {
				d.Winners = append(d.Winners, i)
			}
		}
	}
	for j, i := range d.Winners {
		p := &d.Players[i]
		p.Award = d.Pot / len(d.Winners)
		if j < d.Pot%len(d.Winners) {
			p.Award++
		}
	}
	for i := range d.Players {
		p := &d.Players[i]
		p.HandNet = p.Award - p.Paid
		p.TotalNet += p.HandNet
	}
}

func (d *holdemDeal) validate(rules HoldemRules) error {
	if len(d.Deck) != 52 || len(d.Players) < 2 || len(d.Players) > 6 || d.Dealer < 0 || d.Dealer >= len(d.Players) {
		return errHoldemDeal
	}
	var seen [52]bool
	for _, card := range d.Deck {
		if len(card) != 2 {
			return errHoldemDeal
		}
		rank, suit := strings.IndexByte(holdemRanks, card[0]), strings.IndexByte(holdemSuits, card[1])
		if rank < 0 || suit < 0 || seen[13*suit+rank] {
			return errHoldemDeal
		}
		seen[13*suit+rank] = true
	}
	count, ok := map[string]int{"preflop": 0, "flop": 3, "turn": 4, "river": 5}[d.Street]
	if !ok || len(d.Board) != count {
		return errHoldemDeal
	}
	n := len(d.Players)
	for k, offset := range []int{1, 2, 3, 5, 7}[:count] {
		if d.Board[k] != d.Deck[2*n+offset] {
			return errHoldemDeal
		}
	}
	if d.Turn >= 0 && (len(d.Pending) == 0 || d.Pending[0] != d.Turn || d.Turn >= n || d.Players[d.Turn].Folded || d.TurnMemberID != d.Players[d.Turn].ID) {
		return errHoldemDeal
	}
	var pending [6]bool
	for _, seat := range d.Pending {
		if seat < 0 || seat >= n || pending[seat] || d.Players[seat].Folded {
			return errHoldemDeal
		}
		pending[seat] = true
	}
	paid, award, net := 0, 0, 0
	for i, p := range d.Players {
		k := (i + n - d.Dealer - 1) % n
		if len(p.Hole) != 2 || p.Hole[0] != d.Deck[k] || p.Hole[1] != d.Deck[k+n] {
			return errHoldemDeal
		}
		if (d.StackLimited || p.Stack > 0) && p.Paid > p.Stack || p.StreetPaid < 0 || p.StreetPaid > d.Highest || d.Highest > rules.Cap || p.StreetPaid > rules.Cap || p.StreetPaid > p.Paid || p.Paid > 4*rules.Cap {
			return ErrBalancesNotZero
		}
		paid += p.Paid
		award += p.Award
		net += p.HandNet
	}
	if paid != d.Pot || (d.Turn < 0 && (award != paid || net != 0)) {
		return ErrBalancesNotZero
	}
	return nil
}
