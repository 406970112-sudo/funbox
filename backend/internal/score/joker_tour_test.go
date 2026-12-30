package score

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
)

// Reproduce with packages/three-card/joker/tour.js, create(seed, "practice"),
// swap C9, then play hint() each turn and make the shop decisions below.
func TestJokerTourClientReplay(t *testing.T) {
	s := newJokerRun(1234567890123401, jokerTourRules, 4)
	zero, one := 0, 1
	play := func(cards string) JokerMove { return JokerMove{Kind: "play", IDs: strings.Fields(cards)} }
	for i, step := range []struct {
		move                JokerMove
		total, coins, round int
		phase               string
	}{
		{JokerMove{Kind: "swap", IDs: []string{"C9"}}, 0, 4, 1, "play"},
		{play("H6 D6"), 88, 4, 1, "play"},
		{play("H4 D4"), 160, 4, 1, "play"},
		{play("H2 C2"), 216, 4, 1, "play"},
		{play("D5 HA S5 CA"), 684, 7, 1, "shop"},
		{JokerMove{Kind: "openPack"}, 684, 3, 1, "shop"},
		{JokerMove{Kind: "pickPack", ID: "coral"}, 684, 3, 1, "shop"},
		{JokerMove{Kind: "refresh"}, 684, 1, 1, "shop"},
		{JokerMove{Kind: "sell", From: &one}, 684, 2, 1, "shop"},
		{JokerMove{Kind: "move", From: &one, To: &zero}, 684, 2, 1, "shop"},
		{JokerMove{Kind: "next"}, 684, 2, 2, "play"},
		{play("HQ DQ CJ DJ"), 1044, 2, 2, "play"},
		{play("H4 S7 D7 D4"), 1296, 8, 2, "shop"},
		{JokerMove{Kind: "buy", ID: "rocket"}, 1296, 3, 2, "shop"},
		{JokerMove{Kind: "next"}, 1296, 3, 3, "play"},
		{play("H4 C4"), 1404, 3, 3, "play"},
		{play("S2 S3 SQ S10 S5"), 1794, 3, 3, "play"},
		{play("H9 C9"), 1962, 3, 3, "play"},
		{play("D9 S9"), 2466, 8, 3, "won"},
	} {
		if err := s.apply(step.move); err != nil || s.Total != step.total || s.coins != step.coins || s.Round != step.round || s.Phase != step.phase || s.Act != 1 || len(s.hand) != 8 {
			t.Fatalf("step %d: %+v %v", i, s, err)
		}
		switch i {
		case 4:
			if !slices.Equal(s.offers, []string{"crown", "lantern"}) || !slices.Equal(s.pack, []string{"coral", "anchor"}) {
				t.Fatal(s.offers, s.pack)
			}
			for _, bad := range []JokerMove{{Kind: "pickPack", ID: "coral"}, {Kind: "buy", ID: "crown", Replace: &zero}, {Kind: "sell"}, {Kind: "sell", From: &zero, To: &one}} {
				if s.apply(bad) == nil {
					t.Fatal("accepted", bad)
				}
			}
		case 5:
			for _, bad := range []JokerMove{{Kind: "openPack"}, {Kind: "next"}, {Kind: "pickPack", ID: "crown"}} {
				if s.apply(bad) == nil {
					t.Fatal("accepted", bad)
				}
			}
		case 7:
			if !slices.Equal(s.offers, []string{"magpie", "dive"}) || s.apply(JokerMove{Kind: "refresh"}) == nil || s.apply(JokerMove{Kind: "pickPack", ID: "anchor"}) == nil {
				t.Fatal("invalid restock or double pick", s)
			}
		case 12:
			if !slices.Equal(s.offers, []string{"rocket", "sail"}) || !slices.Equal(s.pack, []string{"whale", "dive", "surf"}) {
				t.Fatal(s.offers, s.pack)
			}
		case 14:
			if s.swaps != 2 || len(s.used) != 0 || s.score != 0 {
				t.Fatal(s)
			}
		}
	}
	if s.Best != 504 || s.apply(JokerMove{Kind: "next"}) == nil {
		t.Fatal(s)
	}
}

func TestJokerTourScore(t *testing.T) {
	for _, tc := range []struct {
		cards, team string
		kind        tourHand
		gain        int
	}{
		{"SA H3", "drum moon", tourHigh, 16 * 6},
		{"SA H3", "moon drum", tourHigh, 16 * 4},
		{"SA", "whale drum moon", tourHigh, 16 * 10},
		{"SA", "drum whale", tourHigh, 16 * 3},
		{"SA S2 H4", "surf crown shell coral", tourHigh, 32 * 7 * 2},
		{"HK CK", "lantern tide ray rocket magpie", tourPair, 30 * (2 + 8 + 4 + 10) * 3 * 2},
		{"H3 S3 S5 D5 HA", "echo", tourTwoPair, 36 * 7},
		{"S3 C3 D3 D4 HA", "anchor", tourThree, 39 * 3},
		{"DA S2 C3 H4 S5", "reef", tourStraight, 55 * 4 * 3},
		{"DK D2 D3 D4 D5", "boat", tourFlush, 59 * 4 * 3},
		{"D3 S3 C3 H4 D4", "", tourFullHouse, 57 * 4},
		{"S3 D3 C3 H3 HA", "crown", tourFour, 92 * 7},
		{"S2 S3 S4 S5 S6", "reef boat star", tourStraightFlush, 120 * 8 * 3 * 3 * 2},
		{"DA D2 D3 D4 C7", "sail", tourStraightFlush, 120 * 8},
		{"S4 D5 C6 H7 D3", "sail", tourStraight, 55 * 4},
		{"HA", "flower dive anchor", tourHigh, (16 + 60 + 44) * 13},
	} {
		s := newJokerRun(1, jokerTourRules, 1)
		s.partners, s.plays, s.used = strings.Fields(tc.team), 1, []tourHand{tourPair}
		var cards []int
		for _, id := range strings.Fields(tc.cards) {
			cards = append(cards, strings.IndexByte("SHCD", id[0])*13+slices.Index(jokerRanks, id[1:]))
		}
		kind, gain := s.tourGain(cards)
		if kind != tc.kind || gain != tc.gain {
			t.Errorf("%s / %s: got (%d, %d), want (%d, %d)", tc.cards, tc.team, kind, gain, tc.kind, tc.gain)
		}
	}
}

func TestJokerTourRoomRulesAndSettlement(t *testing.T) {
	h, a := matchFixture(t)
	var v BattleView
	n := 0
	run := func(actor, action string, rules int, move *JokerMove, want error) {
		t.Helper()
		n++
		c := BattleCommand{JokerGame: true, JokerRules: rules, JokerMove: move, Action: action, Code: v.Code, Version: v.Version, Name: actor, RequestID: fmt.Sprintf("tour-%d", n), Title: "深海巡演", Limit: 2, PointsMatch: true, Yes: true, Password: "1234"}
		next, _, err := h.s.Battle(h.ctx, "u:"+actor, c)
		if !errors.Is(err, want) {
			t.Fatalf("%s %s: %v, want %v", actor, action, err, want)
		}
		if err == nil {
			v = next
		}
	}
	run("A", "create", 3, nil, ErrInvalidInput)
	run("A", "create", 2, nil, nil)
	if v.Joker.Rules != 2 || v.Joker.Phase != "waiting" {
		t.Fatal(v.Joker)
	}
	run("B", "join", 0, nil, ErrInvalidState)
	matchWallet(t, h, a, "B", 20, 0)
	run("B", "join", 2, nil, nil)
	run("B", "join", 0, nil, nil) // already seated
	run("B", "ready", 0, nil, nil)
	run("A", "start", 0, nil, nil)
	if v.Joker.Rules != 2 || v.Joker.Players[0].Round != 1 || v.Joker.Players[1].Round != 1 {
		t.Fatal(v.Joker)
	}
	seed := v.Joker.Seed
	s := newJokerRun(seed, 2, v.Members[0].ID)
	run("A", "move", 2, &JokerMove{Kind: "openPack", Seed: seed, Seq: 1}, ErrInvalidInput)
	run("A", "move", 0, &JokerMove{Kind: "openPack", Seed: seed, Seq: 1}, ErrInvalidState)
	// Four single cards cannot reach 300. Use the eighth card to make
	// accidental fallback to the seven-card V1 deck observable.
	for i := 0; i < 4; i++ {
		c := s.hand[7]
		move := JokerMove{Kind: "play", Seed: seed, Seq: i + 1, IDs: []string{"SHCD"[c/13:c/13+1] + jokerRanks[c%13]}}
		if err := s.apply(move); err != nil {
			t.Fatal(err)
		}
		run("A", "move", 0, &move, nil)
		if len(v.Joker.Moves) != i+1 || v.Joker.Players[0] != s.JokerPlayer {
			t.Fatal(v.Joker)
		}
	}
	run("B", "sync", 0, nil, nil)
	if v.Joker.Rules != 2 || len(v.Joker.Moves) != 0 || v.Joker.Players[0].Phase != "lost" {
		t.Fatal(v.Joker)
	}
	run("B", "leave", 0, nil, nil)
	if v.Final == nil || v.Joker.Players[0].Delta != 10 || v.Joker.Players[1].Delta != -10 {
		t.Fatal(v.Joker)
	}
	matchWallet(t, h, a, "A", 30, 0)
	matchWallet(t, h, a, "B", 10, 0)
	// A new client can join a pre-upgrade room without changing its rules.
	v = BattleView{}
	run("A", "create", 0, nil, nil)
	run("C", "join", 2, nil, nil)
	if v.Joker.Rules != 0 {
		t.Fatal(v.Joker)
	}
	run("A", "close", 0, nil, nil)
}
