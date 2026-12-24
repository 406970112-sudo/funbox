package score

import "testing"

func pointsBonusTable(t *testing.T, balances ...int) *battleRoom {
	t.Helper()
	r := testBattle(t, len(balances))
	r.Match = newPointsMatch()
	for i, b := range balances {
		m := r.Members[i]
		r.Match.Players[m.ID] = &MatchPlayer{BattleSeat: m, Initial: b, Balance: b}
		r.Hand.Players[i].Cards = [][]int{{1, 2, 3}, {12, 25, 38}, {0, 13, 26}, {7, 9, 28}}[i]
	}
	return r
}

func TestPointsBattleFirstRoundBonusEligibility(t *testing.T) {
	r := pointsBonusTable(t, 100, 100, 100, 100)
	for _, step := range []struct {
		seat   int
		action string
	}{{0, "look"}, {0, "call"}, {3, "call"}, {2, "raise"}, {1, "call"}, {1, "look"}} {
		if err := r.move(step.seat, BattleCommand{Action: step.action, Price: 2}, 1); err != nil {
			t.Fatal(step, err)
		}
	}
	h := r.Hand
	if h.Players[0].Eligible || !h.Players[1].Eligible || !h.Players[2].Eligible {
		t.Fatal(h.Players)
	}
	h.Players[1].Out = "弃牌"
	r.finish(2, "比牌结束")
	for i, want := range []float64{-30, 50, 10, -30} {
		p := h.Players[i]
		m := r.Match.Players[p.ID]
		if p.Bonus != want || p.Net != p.Share-p.Paid+want || m.Balance != 100+int(p.Net) || r.Records[0].Players[i].Bonus != want {
			t.Fatalf("seat %d: %+v %+v", i, p, m)
		}
	}
}

func TestPointsBattleStraightFlushCappedAfterPot(t *testing.T) {
	r := pointsBonusTable(t, 40, 3, 12)
	r.Cap = 15
	h := r.Hand
	h.Players[0].Eligible = true
	h.Players[1].Out = "弃牌"
	h.Players[2].Out = "弃牌"
	r.finish(1, "弃牌")
	// 顺金每人 7 分。座位 1 交完底注只剩 2 分。
	for i, want := range []int{51, 0, 4} {
		p := h.Players[i]
		if r.Match.stack(p.ID) != want {
			t.Fatalf("%d: %+v %+v", i, p, r.Match)
		}
	}
	if !r.Match.exited(h.Players[1].ID) || h.Pot != 3 || h.Players[0].Bonus != 9 {
		t.Fatal(h.Players)
	}
}
