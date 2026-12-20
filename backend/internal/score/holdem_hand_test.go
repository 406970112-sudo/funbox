package score

import (
	"errors"
	"math/rand"
	"slices"
	"strconv"
	"strings"
	"testing"
)

func holdemTestDeal(n, cap int) (*holdemDeal, HoldemRules) {
	players := make([]HoldemPlayer, n)
	for i := range players {
		players[i].ID = i + 1
	}
	rules := HoldemRules{Cap: cap, BigBlind: 2, TurnSeconds: 30}
	return newHoldemDeal(1, rules, players, 0, holdemDeck(), 100), rules
}

func holdemTestMove(t *testing.T, d *holdemDeal, rules HoldemRules, action string, to int) {
	t.Helper()
	if err := d.move(rules, action, to, "", d.Deadline-1); err != nil {
		t.Fatalf("%s %d (%s seat %d): %v", action, to, d.Street, d.Turn, err)
	}
	if err := d.validate(rules); err != nil {
		t.Fatalf("after %s %d: %v", action, to, err)
	}
}

func holdemTestCheckDown(t *testing.T, d *holdemDeal, rules HoldemRules) {
	t.Helper()
	for d.Turn >= 0 {
		action := "check"
		if !d.legal(rules).Check {
			action = "call"
		}
		holdemTestMove(t, d, rules, action, 0)
	}
}

func TestHoldemRanks(t *testing.T) {
	for _, test := range []struct {
		cards string
		want  []int
	}{
		{"As 2c 3s 4d 5h 6d Ks", []int{4, 6}},
		{"As 2c 3s 4d 5h Qd Ks", []int{4, 5}},
		{"As 2s 3s 4s 5s Qd Ks", []int{8, 5}},
		{"As Ks Js 8s 7s 5s 2s", []int{5, 14, 13, 11, 8, 7}},
		{"Jh Jd Js 3c 3h 3s Kd", []int{6, 11, 3}},
		{"9s 9h 9d 9c 8d Qd Kd", []int{7, 9, 13}},
		{"8s 8h 7d 7c 9d 9h Kd", []int{2, 9, 8, 13}},
		{"Js Jc Qs 8d 9h As Kh", []int{1, 11, 14, 13, 12}},
		{"Js Jc Jh 8d 9h As Kh", []int{3, 11, 14, 13}},
		{"Js 2c 7h 8d 9h As Kh", []int{0, 14, 13, 11, 9, 8}},
		{"As Ks Qs Js Ts Ah Kd", []int{8, 14}},
	} {
		cards := strings.Fields(test.cards)
		p := HoldemPlayer{Hole: cards[5:]}
		p.evaluate(cards[:5])
		if len(p.Best) != 5 || !slices.Equal(p.Rank, append(test.want, make([]int, 6-len(test.want))...)) {
			t.Fatalf("%s -> %v %s", test.cards, p.Rank, p.Kind)
		}
		if test.want[0] == 8 && test.want[1] == 14 && (!slices.Equal(p.Best, cards[:5]) || p.Kind != "皇家同花顺") {
			t.Fatal("unstable highlight", p)
		}
	}
}

func TestHoldemDealAndButton(t *testing.T) {
	for n := 2; n <= 6; n++ {
		d, rules := holdemTestDeal(n, 20)
		if n == 2 && (d.Turn != 0 || d.SmallBlind != 0 || d.BigBlind != 1) || n > 2 && (d.Turn != 3%n || d.SmallBlind != 1 || d.BigBlind != 2) {
			t.Fatal(n, d.Turn, d.SmallBlind, d.BigBlind)
		}
		for i, p := range d.Players {
			k := (n + i - 1) % n
			if !slices.Equal(p.Hole, []string{d.Deck[k], d.Deck[n+k]}) {
				t.Fatal("deal", n, p)
			}
		}
		for j := 0; j < n-1; j++ {
			holdemTestMove(t, d, rules, "call", 0)
		}
		if d.Turn != d.BigBlind || d.Street != "preflop" || !d.legal(rules).Check || d.legal(rules).MinRaiseTo != 4 {
			t.Fatal("lost big blind option")
		}
		holdemTestMove(t, d, rules, "check", 0)
		if d.Turn != 1 || d.Street != "flop" || d.Players[1].StreetPaid != 0 || d.legal(rules).MinRaiseTo != 2 {
			t.Fatal("wrong flop")
		}
		holdemTestCheckDown(t, d, rules)
		want := []string{}
		for _, k := range []int{1, 2, 3, 5, 7} {
			want = append(want, d.Deck[2*n+k])
		}
		if !slices.Equal(d.Board, want) || len(d.Events) != 2+4*n || d.ShowOrder[0] != 1 {
			t.Fatal("burn or order", d)
		}
	}
	d, _ := holdemTestDeal(4, 20)
	for _, tc := range []struct {
		ids  []int
		want int
	}{
		{[]int{4, 5, 2, 3}, 2}, {[]int{1, 4, 5}, 1}, {[]int{2, 3}, 1}, {[]int{3, 4}, 0}, {[]int{5, 6}, 0},
	} {
		if i, err := holdemButton(&d.HoldemHand, tc.ids); err != nil || i != tc.want {
			t.Fatal(tc.ids, i, err)
		}
	}
	d.Deck[51] = d.Deck[0]
	if d.validate(HoldemRules{Cap: 20}) == nil {
		t.Fatal("accepted duplicate deck")
	}
}

func TestHoldemBettingExamples(t *testing.T) {
	d, rules := holdemTestDeal(3, 20)
	for _, action := range []string{"check", "bet", "call", "fold", "raise"} {
		for _, to := range []int{-1, 1, 2, 3, 21, 2000} {
			if err := d.move(rules, action, to, "", 1000); !errors.Is(err, ErrInvalidInput) || d.Pot != 3 || d.Turn != 0 || len(d.Events) != 2 {
				t.Fatal(action, to, err, d)
			}
		}
	}
	holdemTestMove(t, d, rules, "raise", 20)
	holdemTestMove(t, d, rules, "fold", 0)
	if l := d.legal(rules); l.CallBy != 18 || l.Check || l.MaxRaiseTo != 0 {
		t.Fatal(l)
	}
	holdemTestMove(t, d, rules, "fold", 0)
	if d.Pot != 5 || d.Players[0].Refund != 18 || d.Events[len(d.Events)-1].PaidDelta != -18 || d.Reason != "fold" || len(d.Board) > 0 {
		t.Fatal(d)
	}
	for i, net := range []int{3, -1, -2} {
		if d.Players[i].HandNet != net {
			t.Fatal(d.Players)
		}
	}
	d, rules = holdemTestDeal(2, 20)
	holdemTestMove(t, d, rules, "raise", 20)
	holdemTestMove(t, d, rules, "call", 0)
	if d.Players[1].Paid != 20 || d.Events[3].PaidDelta != 18 || d.Pot != 40 {
		t.Fatal(d)
	}
	for _, cap := range []int{20, 18} {
		d, rules = holdemTestDeal(3, cap)
		holdemTestMove(t, d, rules, "raise", 8)
		if d.legal(rules).MinRaiseTo != 14 {
			t.Fatal(d)
		}
		holdemTestMove(t, d, rules, "raise", 14)
		if l := d.legal(rules); l.MinRaiseTo != cap || l.MaxRaiseTo != cap {
			t.Fatal(l)
		}
		holdemTestMove(t, d, rules, "raise", cap)
		if d.LastFullRaise != 6 {
			t.Fatal(d.LastFullRaise)
		}
	}
}

func TestHoldemOddPointAndRiverOrder(t *testing.T) {
	for _, n := range []int{3, 4} {
		d, rules := holdemTestDeal(n, 20)
		// Give everyone a royal flush on the board.
		for i, k := range []int{1, 2, 3, 5, 7} {
			j := slices.Index(d.Deck, string("TJQKA"[i])+"h")
			d.Deck[2*n+k], d.Deck[j] = d.Deck[j], d.Deck[2*n+k]
		}
		holdemTestMove(t, d, rules, "raise", 5)
		for i := 1; i < n; i++ {
			holdemTestMove(t, d, rules, "call", 0)
		}
		holdemTestMove(t, d, rules, "bet", 2)
		for i := 2; i < n; i++ {
			holdemTestMove(t, d, rules, "call", 0)
		}
		holdemTestMove(t, d, rules, "fold", 0)
		if n == 4 {
			for d.Street != "river" {
				holdemTestMove(t, d, rules, "check", 0)
			}
			holdemTestMove(t, d, rules, "check", 0)
			holdemTestMove(t, d, rules, "bet", 2)
		}
		holdemTestCheckDown(t, d, rules)
		if len(d.Winners) != n-1 || d.Winners[0] != 1 || d.ShowOrder[0] != n-2 {
			t.Fatal(d)
		}
		if n == 3 && (d.Pot != 19 || d.Players[1].Award != 10 || d.Players[2].Award != 9 || d.Players[1].HandNet != 3 || d.Players[2].HandNet != 2 || d.Players[0].HandNet != -5) {
			t.Fatal(d)
		}
		if n == 4 && (d.Pot != 32 || d.Players[1].Award != 11 || d.Players[2].Award != 11 || d.Players[3].Award != 10) {
			t.Fatal(d)
		}
	}
}

func TestHoldemMaxPot(t *testing.T) {
	d, rules := holdemTestDeal(6, 999)
	for d.Turn >= 0 {
		switch {
		case d.Highest == 0:
			holdemTestMove(t, d, rules, "bet", 999)
		case d.Highest < 999:
			holdemTestMove(t, d, rules, "raise", 999)
		default:
			holdemTestMove(t, d, rules, "call", 0)
		}
	}
	if d.Pot != 23976 {
		t.Fatal(d.Pot)
	}
}

func TestHoldemTenThousandHands(t *testing.T) {
	random := rand.New(rand.NewSource(21))
	for k := 0; k < 10000; k++ {
		n := k%5 + 2
		players := make([]HoldemPlayer, n)
		for i := range players {
			players[i].ID = i + 1
			players[i].Name = strconv.Itoa(i)
		}
		rules := HoldemRules{Cap: []int{2, 20, 999}[k%3], BigBlind: 2}
		deck := holdemDeck()
		random.Shuffle(len(deck), func(i, j int) { deck[i], deck[j] = deck[j], deck[i] })
		d := newHoldemDeal(1, rules, players, random.Intn(n), deck, 1)
		for d.Turn >= 0 {
			l := d.legal(rules)
			action, to := "check", 0
			if l.Fold {
				action = "call"
				if random.Intn(4) == 0 {
					action = "fold"
				}
			}
			if l.MaxRaiseTo > 0 && random.Intn(3) == 0 {
				action = "raise"
				if d.Highest == 0 {
					action = "bet"
				}
				to = l.MinRaiseTo + random.Intn(l.MaxRaiseTo-l.MinRaiseTo+1)
			}
			holdemTestMove(t, d, rules, action, to)
		}
		if d.Pot > n*4*rules.Cap || len(d.Winners) == 0 || len(d.Pending) != 0 {
			t.Fatal(k, d)
		}
	}
}

func TestHoldemTwoHandLedgerExample(t *testing.T) {
	d, rules := holdemTestDeal(3, 20)
	r := holdemRoom{Seats: []int{1, 2, 3}, People: map[int]*holdemMember{}, Deal: d, Rules: rules, Phase: "playing"}
	for _, id := range r.Seats {
		r.People[id] = &holdemMember{HoldemTotal: HoldemTotal{BattleSeat: BattleSeat{ID: id}, FirstSeat: id}}
	}
	holdemTestMove(t, d, rules, "raise", 20)
	holdemTestMove(t, d, rules, "fold", 0)
	holdemTestMove(t, d, rules, "fold", 0)
	r.finishHand(1000)
	r.drop(3, false)
	button, err := holdemButton(r.Last, r.Seats)
	if err != nil || button != 1 {
		t.Fatal(button, err)
	}
	deck := holdemDeck()
	// B is on the button and receives both aces. Neither player can
	// complete a straight or a flush on this board.
	for i, card := range []string{"7c", "As", "7h", "Ah", "2c", "3d", "4s", "6c", "8s", "9d", "Tc", "Qh"} {
		j := slices.Index(deck, card)
		deck[i], deck[j] = deck[j], deck[i]
	}
	players := []HoldemPlayer{{BattleSeat: BattleSeat{ID: 1}, TotalNet: 3}, {BattleSeat: BattleSeat{ID: 2}, TotalNet: -1}}
	r.Deal = newHoldemDeal(2, rules, players, button, deck, 1100)
	holdemTestMove(t, r.Deal, rules, "raise", 4)
	holdemTestMove(t, r.Deal, rules, "call", 0)
	holdemTestCheckDown(t, r.Deal, rules)
	r.finishHand(2000)
	f := r.statement(true)
	if f.Completed != 2 || len(f.Rows) != 3 {
		t.Fatal(f)
	}
	for i, want := range []struct {
		id, count, net int
		left           bool
	}{{2, 2, 3, false}, {1, 2, -1, false}, {3, 1, -2, true}} {
		p := f.Rows[i]
		if p.ID != want.id || p.Count != want.count || p.TotalNet != want.net || p.Left != want.left {
			t.Fatal(p, want)
		}
	}
}
