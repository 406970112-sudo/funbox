package score

import (
	"slices"
	"testing"
)

func TestBattleHandVisibility(t *testing.T) {
	const a, b, c, d = 0, 1, 2, 3
	// In turn order A, D, C, B. C has a bonus so the last action isn't
	// necessarily the last event. The hand strengths are C > A > D > B.
	target := func(seat int) *int { return &seat }
	cards := [][]int{{10, 23, 1}, {0, 16, 32}, {12, 25, 38}, {2, 15, 6}}
	kinds := []string{"对子", "单张", "豹子", "对子"}
	for _, tc := range []struct {
		name string
		play func(*battleRoom, func(int, BattleCommand))
		// Visible seats for A, B, C and D respectively, including their own cards.
		want [][]int
	}{
		{"folds and timeout leave winner private", func(r *battleRoom, move func(int, BattleCommand)) {
			move(a, BattleCommand{Action: "look"})
			move(a, BattleCommand{Action: "fold"})
			r.expire(r.Hand.Deadline)
			move(c, BattleCommand{Action: "fold"})
		}, [][]int{{a}, {b}, {c}, {d}}},
		{"both players see each other when the challenger loses", func(r *battleRoom, move func(int, BattleCommand)) {
			move(a, BattleCommand{Action: "compare", Target: target(c)})
			move(d, BattleCommand{Action: "fold"})
			move(c, BattleCommand{Action: "call"})
			move(b, BattleCommand{Action: "fold"})
		}, [][]int{{a, c}, {b}, {a, c}, {d}}},
		{"duel visibility is mutual and does not extend to indirect opponents", func(r *battleRoom, move func(int, BattleCommand)) {
			move(a, BattleCommand{Action: "compare", Target: target(b)})
			move(d, BattleCommand{Action: "call"})
			move(c, BattleCommand{Action: "compare", Target: target(a)})
			move(d, BattleCommand{Action: "fold"})
		}, [][]int{{a, b, c}, {a, b}, {a, c}, {d}}},
		{"both duels remain mutually visible after the winner folds", func(r *battleRoom, move func(int, BattleCommand)) {
			move(a, BattleCommand{Action: "compare", Target: target(b)})
			move(d, BattleCommand{Action: "compare", Target: target(a)})
			move(c, BattleCommand{Action: "call"})
			move(a, BattleCommand{Action: "fold"})
		}, [][]int{{a, b, d}, {a, b}, {c}, {a, d}}},
		{"only the finishing duel is public", func(r *battleRoom, move func(int, BattleCommand)) {
			move(a, BattleCommand{Action: "compare", Target: target(b)})
			move(d, BattleCommand{Action: "fold"})
			move(c, BattleCommand{Action: "compare", Target: target(a)})
		}, [][]int{{a, b, c}, {a, b, c}, {a, c}, {a, c, d}}},
		{"group showdown includes earlier duel winner", func(r *battleRoom, move func(int, BattleCommand)) {
			move(a, BattleCommand{Action: "compare", Target: target(b)})
			move(d, BattleCommand{Action: "propose"})
			move(c, BattleCommand{Action: "vote", Poll: r.Hand.Vote.ID, Yes: true})
			move(a, BattleCommand{Action: "vote", Poll: r.Hand.Vote.ID, Yes: true})
		}, [][]int{{a, b, c, d}, {a, b, c, d}, {a, c, d}, {a, c, d}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := testBattle(t, 4)
			r.Watchers = []battleWatcher{{Actor: "watcher"}}
			for i := range cards {
				r.Hand.Players[i].Cards = cards[i]
			}
			move := func(seat int, cmd BattleCommand) {
				t.Helper()
				if err := r.move(seat, cmd, 100); err != nil {
					t.Fatalf("seat %d %s: %v", seat, cmd.Action, err)
				}
				if r.Hand.Turn >= 0 {
					for viewer := range cards {
						for j, p := range r.view(viewer, 100).Hand.Players {
							if j != viewer && (p.Cards != nil || p.Kind != "") {
								t.Fatalf("seat %d saw %d before the hand ended", viewer, j)
							}
						}
					}
				}
			}
			move(a, BattleCommand{Action: "raise", Price: 5})
			for _, seat := range []int{d, c, b} {
				move(seat, BattleCommand{Action: "call"})
			}
			tc.play(r, move)
			if r.Hand.Turn != -1 {
				t.Fatal("hand did not finish")
			}
			for viewer, want := range tc.want {
				var got []int
				for j, p := range r.view(viewer, 101).Hand.Players {
					if p.Cards != nil || p.Kind != "" {
						if !slices.Equal(p.Cards, cards[j]) || p.Kind != kinds[j] {
							t.Fatalf("incomplete or incorrect hand for %d: %+v", j, p)
						}
						got = append(got, j)
					}
				}
				if !slices.Equal(got, want) {
					t.Errorf("seat %d sees %v, want %v", viewer, got, want)
				}
			}
			watch := r.roomView(-1, 0, 101)
			for _, h := range []*BattleHand{watch.Hand, &watch.Records[0]} {
				for _, p := range h.Players {
					if p.Cards != nil || p.Kind != "" {
						t.Fatalf("spectator or history received a hand: %+v", p)
					}
				}
			}
		})
	}
}
