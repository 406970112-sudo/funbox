package score

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"
)

func capMove(t *testing.T, r *battleRoom, cmd BattleCommand) {
	t.Helper()
	if err := r.move(r.Hand.Turn, cmd, r.Hand.Deadline-turnMS+1); err != nil {
		t.Fatalf("seat %d %s in capped lap %d: %v", r.Hand.Turn, cmd.Action, r.Hand.CapRound, err)
	}
}

func assertCapShow(t *testing.T, h *BattleHand, pot float64) {
	t.Helper()
	if h.Turn != -1 || h.Deadline != 0 || h.CapRound != 10 || h.CapDue != 0 || h.Reason != "封顶后已满 10 轮，全场开牌" || h.Pot != pot {
		t.Fatalf("unexpected cap result: turn %d, lap %d, reason %q, pot %g (want %g)", h.Turn, h.CapRound, h.Reason, h.Pot, pot)
	}
	var shows, awards int
	for j, e := range h.Events {
		switch e.Kind {
		case "autoShow":
			shows++
			if j+1 == len(h.Events) || h.Events[j+1].Kind != "pot" || e.At != h.Events[j+1].At || e.Pot != pot || e.Amount != 0 {
				t.Fatalf("invalid reveal: %+v", e)
			}
		case "pot":
			awards++
		}
	}
	var sum, shares float64
	for _, p := range h.Players {
		sum += p.Net
		shares += p.Share
	}
	if shows != 1 || awards != 1 || sum != 0 || shares != pot {
		t.Fatalf("reveal %d, payouts %d, net %g, shares %g", shows, awards, sum, shares)
	}
}

func TestBattleCapCountsFullLapsAfterRaise(t *testing.T) {
	for _, tc := range []struct {
		rule            string
		cap, seats      int
		seen, clockwise bool
	}{
		{betClassic, 11, 3, false, false},
		{betTiered, 16, 8, true, false},
		{betClassic, 10, 4, true, true},
	} {
		t.Run(fmt.Sprint(tc.rule, tc.cap), func(t *testing.T) {
			r := testBattle(t, tc.seats)
			r.BetRule, r.Cap, r.Counterclockwise = tc.rule, tc.cap, !tc.clockwise
			h := r.Hand
			h.Starter, h.Turn = 1, 1
			for range 11*tc.seats + 1 {
				capMove(t, r, BattleCommand{Action: "call"})
			}
			if h.CapRound != 0 || h.Round != 12 {
				t.Fatal("uncapped play should not consume the limit")
			}
			if tc.seen {
				capMove(t, r, BattleCommand{Action: "look"})
			}
			price := r.betCost(r.maxBlind(), tc.seen)
			raiser := h.Turn
			capMove(t, r, BattleCommand{Action: "raise", Price: price})
			pot := h.Pot
			for lap := 1; lap <= 10; lap++ {
				for step := 1; step <= tc.seats; step++ {
					seat := (raiser - step + tc.seats) % tc.seats
					if tc.clockwise {
						seat = (raiser + step) % tc.seats
					}
					if h.CapRound != lap || h.Turn != seat {
						t.Fatalf("lap %d seat %d: got lap %d seat %d", lap, seat, h.CapRound, h.Turn)
					}
					if lap < 10 && h.CapDue != 0 || lap == 10 && h.CapDue != tc.seats-step+1 {
						t.Fatalf("lap %d step %d: %d players left to act", lap, step, h.CapDue)
					}
					if lap == 10 && r.move(seat, BattleCommand{Action: "propose"}, 1000) != ErrInvalidState {
						t.Fatal("proposal during the last lap")
					}
					pot += r.betCost(h.Level, h.Players[seat].Seen)
					capMove(t, r, BattleCommand{Action: "call"})
				}
			}
			assertCapShow(t, h, pot)
			if h.Round != 22 || len(r.Records) != 1 || r.Records[0].CapRound != 10 {
				t.Fatal("the closing turn must stay in its original table round")
			}
			if err := r.deal(2000); err != nil || r.Hand.CapRound != 0 {
				t.Fatal("next hand inherited the cap", err)
			}
		})
	}
}

func TestBattleCapSkipsEliminatedPlayersAndPreservesPrivacy(t *testing.T) {
	r := testBattle(t, 5)
	r.beginHand(0, [][]int{{0, 16, 32}, {3, 17, 33}, {27, 40, 38}, {1, 14, 25}, {2, 19, 35}})
	h := r.Hand
	call := BattleCommand{Action: "call"}
	capMove(t, r, BattleCommand{Action: "raise", Price: 5})
	capMove(t, r, BattleCommand{Action: "fold"}) // First player after the raiser.
	for range 4 {
		capMove(t, r, call)
	}
	raiser := 0
	capMove(t, r, BattleCommand{Action: "compare", Target: &raiser}) // Seat 3 wins.
	capMove(t, r, call)
	capMove(t, r, BattleCommand{Action: "startDuel"})
	if h.CapRound != 2 || !r.expire(h.Deadline) || h.CapRound != 3 || h.Turn != 3 || h.Players[1].Out != "" {
		t.Fatal("a paid choice timeout should pass exactly once")
	}
	capMove(t, r, BattleCommand{Action: "look"})
	capMove(t, r, BattleCommand{Action: "propose"})
	if err := r.move(2, BattleCommand{Action: "vote", Poll: h.Vote.ID}, h.Deadline-1); err != nil {
		t.Fatal(err)
	}
	capMove(t, r, call)
	capMove(t, r, BattleCommand{Action: "propose"})
	if !r.expire(h.Deadline) || h.CapRound != 3 || h.Turn != 2 {
		t.Fatal("polls should resume the same turn")
	}
	capMove(t, r, call)
	capMove(t, r, call)
	for lap := 4; lap <= 10; lap++ {
		for step, seat := range []int{3, 2, 1} {
			if lap == 10 && h.CapDue != 3-step {
				t.Fatalf("eliminated players should not count toward pending turns: %d", h.CapDue)
			}
			if h.CapRound != lap || h.Turn != seat {
				t.Fatalf("lap %d seat %d: got lap %d seat %d", lap, seat, h.CapRound, h.Turn)
			}
			if lap != 10 || seat != 1 {
				capMove(t, r, call)
			}
		}
	}
	pot, deadline := h.Pot, h.Deadline
	if !r.expire(deadline+500) || h.Players[1].Out != "超时弃牌" || !slices.Equal(h.Winners, []int{2, 3}) {
		t.Fatal("timeout should close the last lap with two tied hands")
	}
	assertCapShow(t, h, pot)
	if h.Events[len(h.Events)-1].At != deadline || h.Players[2].Share != h.Players[3].Share {
		t.Fatal("wrong award time or split")
	}
	r.Watchers = []battleWatcher{{Actor: "watcher"}}
	folded := r.view(4, deadline).Hand
	watcher := r.roomView(-1, 0, deadline).Hand
	for i, p := range folded.Players {
		if (p.Cards != nil) != (i == 2 || i == 3 || i == 4) || watcher.Players[i].Cards != nil || r.Records[0].Players[i].Cards != nil {
			t.Fatalf("incorrect hand visibility for seat %d", i)
		}
	}
}

func TestBattleCapAtDealAndEarlyFinish(t *testing.T) {
	r := testBattle(t, 3)
	r.Cap = 2
	for _, folds := range []int{0, 2} {
		if err := r.deal(0); err != nil || r.Hand.CapRound != 1 {
			t.Fatal("minimum cap applies from deal", err)
		}
		for range 30 - folds {
			capMove(t, r, BattleCommand{Action: "call"})
		}
		if folds == 0 {
			assertCapShow(t, r.Hand, 33)
			continue
		}
		capMove(t, r, BattleCommand{Action: "fold"})
		capMove(t, r, BattleCommand{Action: "fold"})
		if len(r.Hand.Winners) != 1 || slices.ContainsFunc(r.Hand.Events, func(e BattleEvent) bool { return e.Kind == "autoShow" }) {
			t.Fatal("a single survivor must not trigger a group showdown")
		}
	}
}

func TestBattleCapLegacyRoomAlreadyPastLimit(t *testing.T) {
	r := testBattle(t, 3)
	capMove(t, r, BattleCommand{Action: "raise", Price: 5})
	h := r.Hand
	h.Round, h.CapRound = 11, 0 // The seat after the raiser is starting lap 11.
	if !r.expire(100) || r.expire(101) || len(r.Records) != 1 {
		t.Fatal("an overdue room must settle exactly once on resume")
	}
	assertCapShow(t, h, 8)
}

func TestBattleCapLegacyRecoveryAndRetry(t *testing.T) {
	g := openWaitTable(t, 3)
	g.send("A", BattleCommand{Action: "call"})
	g.send("C", BattleCommand{Action: "raise", Price: 5})
	for range 9 {
		for _, who := range []string{"B", "A", "C"} {
			g.send(who, BattleCommand{Action: "call"})
		}
	}
	// Simulate a pre-upgrade room. B's next action starts capped lap 10.
	if _, err := g.s.store.db.ExecContext(context.Background(), "UPDATE battle_rooms SET state=json_remove(state,'$.hand.capRound') WHERE code=?", g.code); err != nil {
		t.Fatal(err)
	}
	g.s = NewService(g.s.store, []byte("test-score-signing-key-with-enough-bytes"), battleLifetime)
	g.s.now = func() time.Time { return g.now }
	if v := g.send("B", BattleCommand{Action: "sync"}); v.Hand.CapRound != 10 || v.Hand.CapDue != 3 || v.Hand.Turn != 1 {
		t.Fatal("reconnect lost the capped turn")
	}
	g.send("B", BattleCommand{Action: "propose"}, ErrInvalidState)
	g.send("B", BattleCommand{Action: "call"})
	g.send("A", BattleCommand{Action: "call"})
	last := BattleCommand{Action: "call", RequestID: "last-call"}
	result := g.send("C", last)
	assertCapShow(t, result.Hand, 159)
	if v := g.send("C", last); v.Version != result.Version || len(v.Records) != 1 || v.Hand.Pot != 159 {
		t.Fatal("retry changed a settled hand")
	}
}
