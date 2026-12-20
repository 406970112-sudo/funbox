package score

import (
	"testing"
	"time"
)

func TestBattleTierLimits(t *testing.T) {
	for _, tc := range []struct{ cap, blind, seen int }{
		{2, 1, 2}, {4, 1, 2}, {5, 2, 5}, {7, 2, 5}, {8, 3, 8}, {9, 3, 8}, {10, 4, 10},
		{11, 4, 10}, {12, 5, 12}, {16, 6, 15}, {17, 6, 15}, {18, 7, 18}, {45, 18, 45}, {999, 399, 998},
	} {
		r := &battleRoom{BattleState: BattleState{Cap: tc.cap, BetRule: "tiered"}}
		if max := r.maxBlind(); max != float64(tc.blind) || r.betCost(max, true) != float64(tc.seen) {
			t.Fatalf("cap %d got %g / %g", tc.cap, max, r.betCost(max, true))
		}
	}
	for cap := 2; cap <= 999; cap++ {
		r := &battleRoom{BattleState: BattleState{Cap: cap, BetRule: "tiered"}}
		max := r.maxBlind()
		if r.betCost(max, true) > float64(cap) || r.betCost(max+1, true) <= float64(cap) {
			t.Fatalf("wrong top tier for %d", cap)
		}
	}
}

func TestBattleTieredBets(t *testing.T) {
	g := &waitTable{t: t, s: newTestService(t), now: time.Now()}
	g.s.now = func() time.Time { return g.now }
	create := BattleCommand{Action: "create", Limit: 6, Cap: 16, Title: "档位", Name: "A", Password: "1234", BetRule: "other"}
	g.send("A", create, ErrInvalidInput)
	create.BetRule = "tiered"
	v := g.send("A", create)
	g.code, g.invite = v.Code, v.Invite
	for _, who := range []string{"B", "C"} {
		v = g.send(who, BattleCommand{Action: "join", Invite: g.invite, Name: who})
		if v.BetRule != "tiered" || v.Cap != 16 {
			t.Fatal(v)
		}
		g.send(who, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	for _, p := range []float64{1, 1.5, 2.5, 7, 8} {
		g.send("A", BattleCommand{Action: "raise", Price: p}, ErrInvalidInput)
	}
	g.send("A", BattleCommand{Action: "raise", Price: 2})
	g.send("C", BattleCommand{Action: "look"})
	v = g.send("C", BattleCommand{Action: "call", Price: 4, BetRule: "classic"})
	if v.Hand.Pot != 10 || v.Hand.Players[2].Paid != 6 {
		t.Fatal("seen call must pay 5", v.Hand)
	}
	g.send("B", BattleCommand{Action: "look"})
	for _, p := range []float64{5, 6, 7, 8.5, 11, 14, 16, 18} {
		g.send("B", BattleCommand{Action: "raise", Price: p}, ErrInvalidInput)
	}
	v = g.send("B", BattleCommand{Action: "raise", Price: 15})
	if v.Hand.Level != 6 || v.Hand.Pot != 25 || v.Hand.Round != 2 {
		t.Fatal(v.Hand)
	}
	g.send("A", BattleCommand{Action: "raise", Price: 7}, ErrInvalidInput)
	v = g.send("A", BattleCommand{Action: "propose"})
	g.send("B", BattleCommand{Action: "vote", Poll: v.Hand.Vote.ID, Yes: false})
	v = g.send("A", BattleCommand{Action: "call"})
	if v.Hand.Pot != 31 || v.Hand.Players[0].Paid != 9 {
		t.Fatal(v.Hand)
	}
	target := 0
	v = g.send("C", BattleCommand{Action: "compare", Target: &target})
	if v.Hand.Pot != 46 || v.Hand.Players[2].Paid != 21 || v.Cap != 16 || v.BetRule != "tiered" {
		t.Fatal("seen duel must pay 15", v)
	}
}

func TestBattleTieredAcrossDecades(t *testing.T) {
	r := testBattle(t, 3)
	r.BetRule, r.Cap = "tiered", 50
	h := r.Hand
	h.Players[0].Seen = true
	if err := r.move(0, BattleCommand{Action: "raise", Price: 45}, 1); err != nil || h.Level != 18 {
		t.Fatal(err, h)
	}
	if err := r.move(2, BattleCommand{Action: "call"}, 2); err != nil || h.Pot != 66 {
		t.Fatal(err, h)
	}
	if err := r.move(1, BattleCommand{Action: "raise", Price: 20}, 3); err != nil {
		t.Fatal(err)
	}
	if err := r.move(0, BattleCommand{Action: "call"}, 4); err != nil || h.Pot != 136 {
		t.Fatal(err, h)
	}
}

func TestBattleTieredBonusUsesConfiguredCap(t *testing.T) {
	r := testBattle(t, 3)
	r.Cap, r.BetRule = 16, "tiered"
	h := r.Hand
	h.Players[0].Cards = []int{0, 13, 26}
	if err := r.move(0, BattleCommand{Action: "raise", Price: 6}, 1); err != nil {
		t.Fatal(err)
	}
	for _, seat := range []int{2, 1} {
		if err := r.move(seat, BattleCommand{Action: "fold"}, 2); err != nil {
			t.Fatal(err)
		}
	}
	if h.Players[0].Bonus != 32 || h.Players[1].Bonus != -16 || h.Players[2].Bonus != -16 {
		t.Fatal("bonus must use the configured 16, not the top seen tier of 15", h.Players)
	}
}

func TestBattleBetRuleChange(t *testing.T) {
	g := openWaitTable(t, 6)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	g.send("B", BattleCommand{Action: "ready", Yes: true})
	old := g.send("C", BattleCommand{Action: "ready", Yes: true})
	if old.BetRule != "classic" {
		t.Fatal("old clients need classic rules")
	}
	cmd := BattleCommand{Action: "configure", Title: old.Title, Limit: 6, Cap: 10, BetRule: "invalid"}
	g.send("A", cmd, ErrInvalidInput)
	cmd.BetRule = "tiered"
	g.send("B", cmd, ErrForbidden)
	v := g.send("A", cmd)
	if v.BetRule != "tiered" || v.Members[1].Ready || v.Members[2].Ready || v.ConfigNotice.Before.BetRule != "classic" || v.ConfigNotice.After.BetRule != "tiered" {
		t.Fatal(v)
	}
	g.send("B", BattleCommand{Action: "ready", Yes: true, Version: old.Version}, ErrVersionConflict)
	cmd.BetRule, cmd.Cap = "", 16
	v = g.send("A", cmd)
	if v.BetRule != "tiered" || v.Cap != 16 || len(v.Records) != 1 {
		t.Fatal(v)
	}
	cmd.BetRule = "classic"
	v = g.send("A", cmd)
	if v.BetRule != "classic" || v.Cap != 16 || len(v.Records) != 1 {
		t.Fatal(v)
	}
}
