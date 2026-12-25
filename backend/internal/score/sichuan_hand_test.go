package score

import (
	"encoding/json"
	"slices"
	"testing"
)

func sichuanFixture() *SichuanHand {
	h := &SichuanHand{Number: 1, Rules: SichuanRules{Base: 1, Cap: 3}, Wall: []int{19, 9}}
	for i := range h.Players {
		h.Players[i].Lack = 2
	}
	h.stage("discard", 0, 0)
	return h
}

func sichuanWaiting() []int { return []int{1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 8} }

func playSichuanTile(t *testing.T, h *SichuanHand, i int, action string, tiles ...int) {
	t.Helper()
	if err := h.act(i, action, tiles, h.Deadline-1); err != nil {
		t.Fatalf("seat %d %s %v in %s: %v", i, action, tiles, h.Phase, err)
	}
}

func reloadSichuan(t *testing.T, h *SichuanHand) *SichuanHand {
	t.Helper()
	raw, err := json.Marshal(h)
	if err != nil {
		t.Fatal(err)
	}
	var next SichuanHand
	if err = json.Unmarshal(raw, &next); err != nil {
		t.Fatal(err)
	}
	return &next
}

func TestSichuanExchangeAndLack(t *testing.T) {
	h, err := newSichuanHand(2, SichuanRules{Exchange: true, Base: 1, Cap: 3}, [4]int{}, 1234)
	if err != nil {
		t.Fatal(err)
	}
	h.Players[0].Hand = []int{1, 1, 2, 3, 4, 11, 12, 13, 14, 22, 23, 24, 25}
	v := h.view(0).(SichuanHandView)
	if v.ActionID != 2001 || v.Dealer != 1 || v.Phase != "swap" || len(v.Hand) != 13 ||
		v.Players[1].Count != 14 || v.Remaining != 55 || v.Deadline != 31234 {
		t.Fatalf("initial view: %+v", v)
	}
	for _, invalid := range [][]int{{1}, {1, 1, 11}, {1, 1, 1}, {31, 31, 31}, {0, 0, 0}, {-1, -1, -1}} {
		if h.act(0, "exchange", invalid, 3000) == nil || len(h.Players[0].Offer) != 0 {
			t.Fatalf("accepted invalid exchange: %v", invalid)
		}
	}
	playSichuanTile(t, h, 0, "exchange", 1, 1, 2)
	h = reloadSichuan(t, h)
	other := h.view(3).(SichuanHandView)
	if len(other.Gained) != 0 || !other.Players[0].Ready || len(other.Players[0].Hand) != 0 ||
		h.act(0, "exchange", []int{1, 1, 2}, 4000) == nil {
		t.Fatal("an offer was exposed or accepted twice")
	}
	h.timeout(31233)
	if h.Phase != "swap" {
		t.Fatal("early timeout")
	}
	h.timeout(31234)
	v = h.view(3).(SichuanHandView)
	if v.Phase != "lack" || !slices.Equal(v.Gained, []int{1, 1, 2}) || v.ActionID != 2002 || v.Deadline != 61234 {
		t.Fatalf("after exchange: %+v", v)
	}
	if h.act(0, "lack", []int{3}, 40000) == nil {
		t.Fatal("accepted invalid suit")
	}
	playSichuanTile(t, h, 0, "lack", 1)
	if h.view(1).(SichuanHandView).Players[0].Lack != -1 || h.view(0).(SichuanHandView).Players[0].Lack != 1 {
		t.Fatal("lack selection leaked before everyone chose")
	}
	h.timeout(h.Deadline)
	if h.Turn != 1 || h.view(2).(SichuanHandView).Players[0].Lack != 1 {
		t.Fatal("failed to reveal choices to the table")
	}
}

func TestSichuanInvalidActionsAndDeadlines(t *testing.T) {
	h := sichuanFixture()
	h.Players[0].Hand = []int{1, 1, 1, 1, 4, 5, 6, 8, 9, 11, 12, 13, 15, 21}
	if v := h.view(0).(SichuanHandView); !slices.Equal(v.Suggest, []int{21}) || len(v.Kongs) != 0 {
		t.Fatalf("missing suit: %+v", v)
	}
	before, _ := json.Marshal(h)
	for _, bad := range []struct {
		i int
		a string
		n []int
	}{
		{0, "discard", []int{4}}, {0, "discard", []int{29}}, {1, "discard", []int{21}},
		{0, "dark", []int{1}}, {0, "win", nil}, {0, "add", []int{4}}, {0, "discard", nil},
		{-1, "pass", nil}, {4, "win", nil}, {0, "chow", []int{1, 2}}, {0, "discard", []int{21, 1}},
	} {
		if h.act(bad.i, bad.a, bad.n, 1) == nil {
			t.Fatalf("accepted %+v", bad)
		}
	}
	after, _ := json.Marshal(h)
	if !slices.Equal(before, after) || h.act(0, "discard", []int{21}, h.Deadline) == nil {
		t.Fatal("invalid action mutated state or accepted late action")
	}
	h.timeout(33333)
	if h.Turn != 1 || h.Drawn != 19 || h.Deadline != 63333 || !h.Event.Auto || h.Last.N != 21 {
		t.Fatalf("wrong timeout transition: %+v", h)
	}
}

func TestSichuanSimultaneousWins(t *testing.T) {
	h := sichuanFixture()
	h.Rules.Sky = true
	h.Limited, h.Balances = true, [4]int{10, 10, 10, 10}
	h.setBalance(0, 6)
	h.Players[0].Hand = []int{8}
	for i := 1; i < 4; i++ {
		h.Players[i].Hand = sichuanWaiting()
	}
	playSichuanTile(t, h, 0, "discard", 8)
	id, deadline := h.ActionID, h.Deadline
	playSichuanTile(t, h, 3, "win")
	h = reloadSichuan(t, h)
	if h.ActionID != id || h.Deadline != deadline || h.won(3) || h.act(3, "win", nil, deadline-1) == nil {
		t.Fatal("lost a pending decision")
	}
	playSichuanTile(t, h, 1, "win")
	h.timeout(h.Deadline)
	if !h.Done || h.Reason != "三家已胡" || h.Event.Kind != "two" ||
		!slices.Equal(h.Event.Winners, []int{1, 2, 3}) || h.Net != [4]int{-6, 4, 2, 0} || h.Event.Gain != 6 {
		t.Fatalf("wrong multi-win: %+v, event %+v", h, h.Event)
	}
	for i := 1; i < 4; i++ {
		w := h.Players[i].Won
		if w.Order != i || w.Pat.Text != "地胡" || w.Pat.Unit != 4 || w.N != 8 || w.From != 0 {
			t.Fatalf("seat %d: %+v", i, w)
		}
	}
}

func TestSichuanWinPriorityAndMeldPass(t *testing.T) {
	h := sichuanFixture()
	h.Players[0].Hand = []int{8}
	h.Players[1].Hand = []int{1, 2, 3, 6, 7, 11, 12, 13, 14, 15, 16, 19, 19}
	h.Players[2].Hand = []int{8, 8, 8, 5, 6, 7, 9, 12, 13, 14, 15, 17, 18}
	playSichuanTile(t, h, 0, "discard", 8)
	if h.act(2, "kong", nil, 32000) == nil || h.act(2, "pung", nil, 32000) == nil {
		t.Fatal("meld took priority over a win")
	}
	accepted := reloadSichuan(t, h)
	playSichuanTile(t, accepted, 1, "win")
	if !accepted.won(1) || accepted.Turn != 2 || accepted.Net != [4]int{-1, 1} || accepted.Event.Kind != "hu" {
		t.Fatal("play did not continue past the winner")
	}
	playSichuanTile(t, h, 1, "pass")
	if v := h.view(2).(SichuanHandView); len(v.Kongs) != 1 || v.Kongs[0].Kind != "kong" {
		t.Fatalf("meld not offered after passing: %+v", v)
	}
	expired := reloadSichuan(t, h)
	expired.timeout(expired.Deadline)
	if expired.Turn != 1 || len(expired.Players[2].Melds) != 0 {
		t.Fatal("timeout should pass a meld")
	}
	playSichuanTile(t, h, 2, "pung")
	if h.Turn != 2 || h.Drawn != 0 || h.Last != nil || len(h.Players[0].River) != 0 || h.Event.Kind != "pung" {
		t.Fatal("claimed discard was not moved into meld")
	}
	playSichuanTile(t, h, 2, "add", 8)
	if len(h.Players[2].Melds) != 1 || h.Players[2].Melds[0].Kind != "add" ||
		h.Net != [4]int{-1, -1, 3, -1} || h.Drawn != 19 || h.Special != "bloom" {
		t.Fatalf("bad added kong: %+v", h)
	}
}

func TestSichuanDirectKongFlower(t *testing.T) {
	for _, point := range []bool{true, false} {
		h := sichuanFixture()
		h.Rules.PointFlower, h.Rules.DrawFan = point, true
		h.Players[0].Hand = []int{5}
		h.Players[1] = sichuanSeat{Lack: 1, Hand: []int{2, 3, 4, 5, 5, 5, 23, 24, 25, 26, 27, 28, 28}}
		h.Wall = []int{28, 13, 16}
		playSichuanTile(t, h, 0, "discard", 5)
		if h.act(1, "kong", []int{4}, h.Deadline-1) == nil {
			t.Fatal("accepted a tile other than the discard")
		}
		if point {
			playSichuanTile(t, h, 1, "kong", 5)
		} else {
			playSichuanTile(t, h, 1, "kong")
		}
		if h.Net != [4]int{-2, 2} || h.Event.Gain != 2 || h.Phase != "hu" || h.Special != "bloom" {
			t.Fatalf("bad direct kong: %+v", h)
		}
		v := h.view(1).(SichuanHandView)
		if v.Win == nil || v.Win.Point != point || !v.Win.Direct || v.Win.Self == point {
			t.Fatalf("wrong pending win: %+v", v)
		}
		playSichuanTile(t, h, 1, "win")
		expected := [4]int{-10, 26, -8, -8}
		if point {
			expected = [4]int{-6, 6}
		}
		if h.Net != expected || h.Event.Gain != v.Win.Gain || h.Event.Kind != "bloom" {
			t.Fatalf("point=%v: %+v", point, h)
		}
	}
}

func TestSichuanHiddenKongAndDraw(t *testing.T) {
	h := sichuanFixture()
	h.Players[0] = sichuanSeat{Lack: 1, Hand: []int{2, 3, 4, 5, 5, 5, 5, 23, 24, 25, 26, 27, 28, 28}}
	h.Players[3].Won = &sichuanWin{Order: 1}
	h.Wall = []int{28, 13, 16}
	playSichuanTile(t, h, 0, "dark", 5)
	for _, me := range []int{-1, 1, 2, 3, 4} {
		v := h.view(me).(SichuanHandView)
		if len(v.Players[0].Hand) != 0 || v.Phase == "hu" || v.Drawn != 0 || v.Win != nil ||
			v.Event.N != 0 || v.Players[0].Melds[0].N != 0 || v.Log[0].N != 0 || len(v.Actions) != 0 {
			t.Fatalf("concealed information leaked: %+v", v)
		}
	}
	v := h.view(0).(SichuanHandView)
	if v.Phase != "hu" || v.Drawn != 28 || v.Win.Gain != 10 || v.Event.N != 5 || h.Net != [4]int{4, -2, -2} {
		t.Fatalf("winner preview: %+v", v)
	}
	playSichuanTile(t, h, 0, "win")
	if h.Net != [4]int{14, -7, -7} || h.Turn != 1 || h.won(1) || h.auto(0, 0) {
		t.Fatal("a prior winner was charged or allowed to play")
	}
}

func TestSichuanOpeningAndLastDraw(t *testing.T) {
	h := sichuanFixture()
	h.Rules.Sky = true
	h.Players[0].Hand = append(sichuanWaiting(), 8)
	h.Players[0].Lack = -1
	h.stage("lack", -1, 0)
	playSichuanTile(t, h, 0, "lack", 2)
	if w := h.view(0).(SichuanHandView).Win; w == nil || w.Text != "天胡" || w.Unit != 9 {
		t.Fatalf("dealer opening: %+v", w)
	}
	playSichuanTile(t, h, 0, "pass")
	h.Players[1].Hand = sichuanWaiting()
	h.Wall = []int{8}
	playSichuanTile(t, h, 0, "discard", 11)
	if w := h.view(1).(SichuanHandView).Win; w == nil || w.Text != "海底捞月 · 地胡" || w.Unit != 9 {
		t.Fatalf("first draw: %+v", w)
	}
	playSichuanTile(t, h, 1, "win")
	if !h.Done || h.Reason != "牌墙已空" || h.Event.Kind != "moon" || h.Players[1].Won.Gain != 27 {
		t.Fatalf("last draw: %+v", h)
	}
}

func TestSichuanExhaustionPayments(t *testing.T) {
	h := sichuanFixture()
	h.Wall = nil
	h.Players[0].Hand = []int{21}
	h.Players[1].Hand = []int{1, 3, 5, 7, 9, 11, 13, 15, 17, 19}
	h.Players[1].Melds = []sichuanMeld{{"kong", 4, 3}}
	h.Players[2].Hand = sichuanWaiting()
	h.Players[3].Won = &sichuanWin{Order: 1}
	h.Limited, h.Balances = true, [4]int{10, 10, 10, 1}
	h.pay("kong", 3, 1, 4, 2)
	h.next(0, 1)
	if h.Net != [4]int{-10, 7, 3, 0} {
		t.Fatalf("wrong exhaustion amounts: %v, %+v", h.Net, h.Log)
	}
	for j, kind := range []string{"kong", "pig", "pig", "ready", "refund"} {
		if h.Log[j].Kind != kind {
			t.Fatalf("wrong order: %+v", h.Log)
		}
	}
	if h.Log[4].Expected != 1 || h.Log[4].Amount != 1 {
		t.Fatal("refund exceeded actual charge")
	}
}

// Exercise both trustees and missed deadlines. Restore the persisted state
// at every step and account for every physical tile, including claimed
// discards (which must move, not be copied) and supplements.
func TestSichuanCompleteDeals(t *testing.T) {
	for number := 1; number <= 12; number++ {
		rules := SichuanRules{
			Base: 5, Cap: 6, Exchange: number%3 != 0, DrawFan: number%3 == 2,
			PointFlower: number%2 == 1, Terminals: true, ClosedMid: true, Hook: true, Sky: true,
		}
		var stacks [4]int
		if number%4 < 2 {
			stacks = [4]int{10, 11, 50, 90}
		}
		h, err := newSichuanHand(number, rules, stacks, 100)
		if err != nil {
			t.Fatal(err)
		}
		for step := 0; ; step++ {
			h = reloadSichuan(t, h)
			if step > 300 {
				t.Fatalf("hand %d stuck in %s", number, h.Phase)
			}
			checkSichuanDeal(t, h)
			if h.Done {
				break
			}
			if number%2 == 0 {
				id := h.ActionID
				h.timeout(h.Deadline)
				if h.ActionID <= id {
					t.Fatalf("expired hand stuck in %s", h.Phase)
				}
				continue
			}
			moved := false
			for i := range h.Players {
				if h.auto(i, h.Deadline-1) {
					moved = true
					break
				}
			}
			if !moved {
				t.Fatalf("trustees stuck in %s", h.Phase)
			}
		}
	}
}

func checkSichuanDeal(t *testing.T, h *SichuanHand) {
	t.Helper()
	var tiles sichuanCounts
	var net [4]int
	for _, n := range h.Wall {
		tiles[n]++
	}
	for _, entry := range h.Log {
		if entry.From == entry.To || entry.Amount < 0 || entry.Amount > entry.Expected {
			t.Fatalf("invalid payment: %+v", entry)
		}
		net[entry.From] -= entry.Amount
		net[entry.To] += entry.Amount
	}
	if net != h.Net || h.Done != (h.Deadline == 0) || h.ActionID/1000 != h.Number {
		t.Fatalf("inconsistent hand: %+v", h)
	}
	for i, p := range h.Players {
		if h.Limited && h.Balances[i]+h.Net[i] < 0 {
			t.Fatalf("negative balance for seat %d: %+v", i, h)
		}
		expected := 13 - 3*len(p.Melds)
		if (h.Phase == "swap" || h.Phase == "lack") && i == h.Dealer ||
			(h.Phase == "discard" || h.Phase == "hu") && i == h.Turn ||
			p.Won != nil && p.Won.Self {
			expected++
		}
		if len(p.Hand) != expected {
			t.Fatalf("seat %d has %d tiles, expected %d; %+v", i, len(p.Hand), expected, h)
		}
		for _, n := range p.Hand {
			tiles[n]++
		}
		for _, n := range p.River {
			tiles[n]++
		}
		for _, m := range p.Melds {
			tiles[m.N] += m.size()
		}
		v := h.view(i).(SichuanHandView)
		if !slices.Equal(v.Hand, p.Hand) || v.Remaining != len(h.Wall) || v.ActionID != h.ActionID {
			t.Fatal("incorrect private view")
		}
		for j, q := range v.Players {
			if !h.Done && len(q.Hand) > 0 || h.Done && !slices.Equal(q.Hand, h.Players[j].Hand) {
				t.Fatal("incorrect hand reveal")
			}
		}
	}
	for n, count := range tiles {
		if sichuanTile(n) && count != 4 || !sichuanTile(n) && count != 0 {
			t.Fatalf("tile %d count %d: %+v", n, count, h)
		}
	}
}
