package score

import (
	"context"
	"testing"
	"time"
)

func TestBattleOffTurnLook(t *testing.T) {
	g := openWaitTable(t, 4)
	before := g.send("A", BattleCommand{Action: "sync"})
	g.now = g.now.Add(2 * time.Second)
	look := BattleCommand{Action: "look", Version: before.Version, HandNo: 1, RequestID: "peek"}
	v := g.send("B", look)
	h, p := v.Hand, v.Hand.Players[1]
	if !p.Seen || p.Eligible || len(p.Cards) != 3 || p.Kind == "" || p.Paid != 1 || p.Net != -1 ||
		h.Turn != 0 || h.Deadline != before.Hand.Deadline || h.Round != 1 || h.Pot != 3 || h.Level != 1 {
		t.Fatal("look changed the turn, score or visibility", h)
	}
	if e := h.Events[1]; e.Kind != "look" || e.Seat != 1 || e.Text != "B 已看牌" || e.Pot != 3 || e.Amount != 0 || e.At != v.Now {
		t.Fatal("wrong seat or payment in look event", e)
	}
	if replay := g.send("B", look); replay.Version != v.Version || len(replay.Hand.Events) != 2 {
		t.Fatal("lost receipt caused duplicate look")
	}
	g.send("B", BattleCommand{Action: "look", HandNo: 1}, ErrInvalidState)
	for _, action := range []string{"call", "raise", "fold", "compare", "propose"} {
		g.send("B", BattleCommand{Action: action}, ErrNotYourTurn)
	}
	g.queue("D")
	for _, actor := range []string{"A", "D"} {
		peer := g.send(actor, BattleCommand{Action: "sync"}).Hand.Players[1]
		if !peer.Seen || peer.Cards != nil || peer.Kind != "" {
			t.Fatal("unexpected peer visibility", peer)
		}
	}
	g.send("D", BattleCommand{Action: "look", HandNo: 1}, ErrForbidden)
	// Two independent looks and a queue change may race the same blind bet.
	g.send("C", look)
	bet := g.send("A", BattleCommand{Action: "raise", Price: 2, Version: before.Version})
	if bet.Hand.Pot != 5 || bet.Hand.Turn != 2 || bet.WaitBase != 0 {
		t.Fatal("off-turn looks interfered with the acting player", bet.Hand)
	}
	g.send("C", BattleCommand{Action: "call", Version: before.Version}, ErrVersionConflict)
}

func TestBattleSimultaneousLooksAndCall(t *testing.T) {
	g := openWaitTable(t, 3)
	start, results := make(chan struct{}), make(chan error, 4)
	// B's second copy simulates a retry with the same receipt.
	for _, actor := range []string{"A", "B", "C", "B"} {
		cmd := BattleCommand{Action: "look", Code: g.code, HandNo: 1, Version: g.version, RequestID: "read"}
		if actor == "A" {
			cmd.Action, cmd.RequestID = "call", "pay"
		}
		go func() {
			<-start
			_, _, err := g.s.Battle(context.Background(), actor, cmd)
			results <- err
		}()
	}
	close(start)
	for range 4 {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	h := g.send("A", BattleCommand{Action: "sync"}).Hand
	if h.Pot != 4 || h.Turn != 2 || len(h.Events) != 4 ||
		!h.Players[1].Seen || !h.Players[2].Seen || h.Players[1].Cards != nil || h.Players[2].Cards != nil {
		t.Fatal("racing views must commit two looks and exactly one blind call", h)
	}
}

func TestBattleLookAcrossTurnAndPriceChanges(t *testing.T) {
	g := openWaitTable(t, 3)
	old := g.version
	after := g.send("A", BattleCommand{Action: "call"})
	g.send("B", BattleCommand{Action: "look", Version: old}, ErrVersionConflict)
	g.send("B", BattleCommand{Action: "look", HandNo: 2}, ErrVersionConflict)
	g.send("B", BattleCommand{Action: "look", HandNo: 1, Version: g.version + 1}, ErrVersionConflict)
	// The look was sent before the call. It now belongs to the acting seat.
	v := g.send("C", BattleCommand{Action: "look", HandNo: 1, Version: old})
	if v.WaitBase != 0 || v.Hand.Deadline != after.Hand.Deadline {
		t.Fatal("acting look must invalidate the old price and keep the deadline")
	}
	g.send("C", BattleCommand{Action: "call", Version: after.Version}, ErrVersionConflict)
	paid := g.send("C", BattleCommand{Action: "call"})
	if paid.Hand.Pot != 6 || paid.Hand.Players[2].Eligible {
		t.Fatal("expected seen price and no bonus eligibility", paid.Hand)
	}
	g.send("B", BattleCommand{Action: "fold"})
	g.send("B", BattleCommand{Action: "look", HandNo: 1}, ErrInvalidState)
	g.send("A", BattleCommand{Action: "fold"})
	g.send("A", BattleCommand{Action: "look", HandNo: 1}, ErrInvalidState)
}

func TestBattleLookAfterBlindRaise(t *testing.T) {
	for rule, price := range map[string]float64{"tiered": 5, "classic": 4} {
		t.Run(rule, func(t *testing.T) {
			r := testBattle(t, 3)
			r.BetRule, r.Cap = rule, 10
			h := r.Hand
			move := func(i int, action string, at int64) {
				t.Helper()
				if err := r.move(i, BattleCommand{Action: action, Price: 2}, at); err != nil {
					t.Fatal(err)
				}
			}
			move(0, "raise", 1)
			move(0, "look", 2)
			if p := h.Players[0]; !p.Eligible || p.Last != "加注 2" || h.Pot != 5 || h.Round != 1 {
				t.Fatal("blind raise must survive looking", p)
			}
			move(2, "call", 3)
			move(2, "look", 4)
			if !h.Players[2].Eligible || h.Players[2].Last != "跟注 2" {
				t.Fatal("blind call must survive looking")
			}
			move(1, "call", 5)
			move(0, "call", 6)
			if h.Pot != 9+price || h.Players[0].Paid != 3+price || h.Round != 2 {
				t.Fatal("wrong seen price or round", h)
			}
		})
	}
}

func TestBattleLookDuringVoteAndLegacyChoice(t *testing.T) {
	r := testBattle(t, 3)
	h := r.Hand
	h.Round, h.Level = 2, r.maxBlind()
	if err := r.move(0, BattleCommand{Action: "propose"}, 1); err != nil {
		t.Fatal(err)
	}
	if err := r.move(1, BattleCommand{Action: "look"}, 2); err != ErrVersionConflict || h.Players[1].Seen {
		t.Fatal("vote allowed a look", err)
	}
	if err := r.move(1, BattleCommand{Action: "vote", Poll: h.Vote.ID}, 3); err != nil {
		t.Fatal(err)
	}
	if err := r.move(0, BattleCommand{Action: "startDuel"}, 4); err != nil {
		t.Fatal(err)
	}
	if err := r.move(0, BattleCommand{Action: "look"}, 5); err != ErrInvalidState {
		t.Fatal("paid chooser looked", err)
	}
	if err := r.move(1, BattleCommand{Action: "look"}, 6); err != nil || !h.Choosing {
		t.Fatal("another seat cannot interrupt the chooser", err)
	}
}
