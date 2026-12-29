package social

import (
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"testing"
)

func junqiGameForTest(t *testing.T, mode string) *JunqiGame {
	t.Helper()
	g, err := NewJunqiGame(mode)
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func junqiFormation(g *JunqiGame, side int) []string {
	half := make([]string, 30)
	for i := range half {
		if name := g.Start[junqiIndex(side, 30+i)]; name != "" {
			half[i] = name[1:]
		}
	}
	return half
}

func TestJunqiDealAndDeployment(t *testing.T) {
	if _, err := NewJunqiGame("unknown"); err == nil {
		t.Fatal("unsupported variant")
	}
	want := map[string]int{"军旗": 1, "地雷": 3, "炸弹": 2, "司令": 1, "军长": 1, "师长": 2, "旅长": 2, "团长": 2, "营长": 2, "连长": 3, "排长": 3, "工兵": 3}
	for _, mode := range []string{"dark", "open", "flip"} {
		for trial := 0; trial < 10; trial++ {
			g := junqiGameForTest(t, mode)
			counts := map[byte]map[string]int{'r': {}, 'b': {}}
			for i, piece := range g.Start {
				if junqiCamp(i) != (piece == "") {
					t.Fatalf("wrong camp at %d", i)
				}
				if piece != "" {
					counts[piece[0]][piece[1:]]++
				}
			}
			if !maps.Equal(counts['r'], want) || !maps.Equal(counts['b'], want) {
				t.Fatalf("%s: piece counts %v", mode, counts)
			}
			if mode == "flip" {
				if !g.Ready[0] || !g.Ready[1] || g.Deploy(0, junqiFormation(g, 0)) {
					t.Fatal("flip must not allow deployment")
				}
				continue
			}
			for _, side := range []int{1, 0} {
				view := g.View(side, nil)
				for pos := 0; pos < 30; pos++ {
					i := junqiIndex(side, pos)
					if g.Start[i] != "" && view.Start[i] != junqiColors[1-side] {
						t.Fatalf("enemy disclosed before both submitted: %v", view)
					}
				}
				if _, ok := g.Turn(nil, 3025); ok || g.View(side, []int{3025}) != nil {
					t.Fatal("played before two confirmations")
				}
				half := junqiFormation(g, side)
				half[0], half[3] = half[3], half[0]
				if !g.Deploy(side, half) || !slices.Equal(junqiFormation(g, side), half) || g.Deploy(side, half) {
					t.Fatalf("bad deployment %d, %v", side, half)
				}
			}
			for side := 0; side < 2; side++ {
				start := g.View(side, nil).Start
				for i, man := range g.Start {
					expected := man
					if mode == "dark" && man != "" && man[:1] != junqiColors[side] {
						expected = man[:1]
					}
					if start[i] != expected {
						t.Fatalf("%s: at %d got %s want %s", mode, i, start[i], expected)
					}
				}
			}
			if _, ok := g.Turn(nil, 3025); !ok {
				t.Fatal("expected valid frontline attack")
			}
		}
	}
}

func TestJunqiRejectBadFormationWithoutChangingRoom(t *testing.T) {
	g := junqiGameForTest(t, "dark")
	before := *g
	half := junqiFormation(g, 0)
	if g.Deploy(0, half[:29]) || g.Deploy(-1, half) || g.Deploy(2, half) || g.View(-1, nil) != nil {
		t.Fatal("bad side or size")
	}
	for _, special := range []string{"军旗", "地雷", "炸弹", ""} {
		bad := slices.Clone(half)
		i := slices.Index(half, special)
		bad[0], bad[i] = bad[i], bad[0]
		if g.Deploy(0, bad) || *g != before {
			t.Fatalf("moved %q to front", special)
		}
	}
	for _, name := range []string{"司令", "r排长", "未知", ""} {
		bad := slices.Clone(half)
		bad[slices.Index(half, "工兵")] = name
		if g.Deploy(0, bad) || *g != before {
			t.Fatalf("allowed %q", name)
		}
	}
}

func TestJunqiMovement(t *testing.T) {
	edges := 0
	for _, neighbors := range junqiRoads {
		edges += len(neighbors)
	}
	if edges != 266 {
		t.Fatalf("%d directed edges", edges)
	}
	tests := []struct {
		board [60]string
		point int
		ok    bool
	}{
		{[60]string{5: "r工兵"}, 554, true},
		{[60]string{5: "r旅长"}, 554, false},
		{[60]string{5: "r军长"}, 550, true},
		{[60]string{5: "r军长"}, 555, false},
		{[60]string{5: "r军长", 7: "b军长"}, 508, false},
		{[60]string{5: "r工兵", 6: "r工兵", 10: "b司令"}, 554, false},
		{[60]string{5: "r军长", 6: "r工兵"}, 506, false},
		{[60]string{5: "r军长"}, 511, true},
		{[60]string{5: "r军长", 11: "b工兵"}, 511, false},
		{[60]string{56: "r军长"}, 5651, false},
		{[60]string{30: "r地雷"}, 3025, false},
		{[60]string{30: "r军旗"}, 3025, false},
		{[60]string{30: "b军长"}, 3025, false},
		{[60]string{31: "r军长"}, 3126, false},
		{[60]string{33: "r军长"}, 3328, false},
		{[60]string{32: "r军长"}, 3227, true},
		{[60]string{30: "r军长"}, 6030, false},
		{[60]string{30: "r军长"}, 3060, false},
		{[60]string{30: "r军长"}, 6100, false},
		{[60]string{30: "r军长"}, -1, false},
	}
	for _, tc := range tests {
		p := junqiPosition{board: tc.board}
		if _, _, ok := p.step(0, tc.point); ok != tc.ok {
			t.Errorf("move %d on %v: got %t", tc.point, tc.board, ok)
		}
	}
}

func TestJunqiBattles(t *testing.T) {
	for _, tc := range []struct{ a, b, survivor string }{
		{"r司令", "b军长", "r司令"}, {"r团长", "b旅长", "b旅长"}, {"r排长", "b排长", ""},
		{"r炸弹", "b地雷", ""}, {"r师长", "b炸弹", ""}, {"r工兵", "b地雷", "r工兵"},
		{"r军长", "b地雷", "b地雷"}, {"r炸弹", "b军旗", "r炸弹"},
	} {
		p := junqiPosition{board: [60]string{30: tc.a, 25: tc.b, 7: "b军长"}, quiet: 59}
		event, reason, ok := p.step(0, 3025)
		if !ok || p.board[25] != tc.survivor || p.exposed[25] != (tc.survivor != "") || p.board[30] != "" || p.quiet != 0 ||
			event.Attacker != tc.a || event.Defender != tc.b || (reason == "夺取军旗") != (tc.b == "b军旗") {
			t.Errorf("%+v: %v board %v reason %s", tc, event, p.board, reason)
		}
	}
}

func TestJunqiPrivateReplayAndUndo(t *testing.T) {
	g := JunqiGame{Variant: "dark", Ready: [2]bool{true, true}, Start: [60]string{56: "r军旗", 30: "r司令", 1: "b军旗", 25: "b司令", 5: "b工兵", 55: "r师长"}}
	before := g
	if _, ok := g.Turn(nil, 3025); !ok {
		t.Fatal("rejected attack")
	}
	for side := 0; side < 2; side++ {
		view := g.View(side, []int{3025})
		reveal := view.Reveals[0]
		if !maps.Equal(reveal.Flags, map[int]string{1: "b军旗", 56: "r军旗"}) || reveal.Attacker != "r司令" || reveal.Defender != "b司令" {
			t.Fatalf("reveal %+v", reveal)
		}
		masked := g.View(side, nil)
		if len(masked.Reveals) != 0 || view.Start != masked.Start {
			t.Fatal("initial position changed on reveal")
		}
		if side == 0 && (view.Start[5] != "b" || view.Start[1] != "b") || side == 1 && (view.Start[55] != "r" || view.Start[56] != "r") {
			t.Fatal("initial position disclosed")
		}
	}
	move := g.View(0, []int{3031, 2530})
	if move.Start[25] != "b" || move.Reveals[1].Attacker != "" || move.Reveals[1].Defender != "" || move.Reveals[1].Flags != nil || before != g {
		t.Fatal("private move revealed or mutated")
	}
}

func TestJunqiFlipAndTerminalPositions(t *testing.T) {
	g := JunqiGame{Variant: "flip", Ready: [2]bool{true, true}, Start: [60]string{56: "r军长", 51: "b军旗", 49: "b地雷"}}
	if _, ok := g.Turn(nil, 5651); ok {
		t.Fatal("moved face-down piece")
	}
	if _, ok := g.Turn([]int{6056}, 6056); ok {
		t.Fatal("flipped twice")
	}
	if _, ok := g.Turn([]int{6049, 6056}, 5651); ok {
		t.Fatal("attacked face-down piece")
	}
	moves := []int{6056, 6051}
	reason, ok := g.Turn(moves, 5651)
	if !ok || reason != "夺取军旗" {
		t.Fatalf("flip win: %t %q", ok, reason)
	}
	finished := append(moves, 5651)
	if _, ok := g.Turn(finished, 6049); ok || g.View(1, append(finished, 6049)) != nil {
		t.Fatal("move after victory")
	}
	for side := 0; side < 2; side++ {
		view := g.View(side, finished)
		buf, _ := json.Marshal(view)
		if view.Start[49] != "?" || view.Start[56] != "?" || view.Reveals[0].Defender != "r军长" || view.Reveals[1].Defender != "b军旗" || strings.Contains(string(buf), "地雷") {
			t.Fatalf("flip disclosure %s", buf)
		}
	}
	g = JunqiGame{Variant: "open", Ready: [2]bool{true, true}, Start: [60]string{30: "r团长", 1: "b军旗", 25: "b地雷"}}
	if reason, ok := g.Turn(nil, 3031); !ok || reason != "无棋可走" {
		t.Fatalf("expected immobility, got %s", reason)
	}
	g.Start[5] = "b军长"
	var log []int
	for i := 0; i < 60; i++ {
		point := []int{3031, 506, 3130, 605}[i%4]
		reason, ok := g.Turn(log, point)
		if !ok || JunqiDraw(reason) != (i == 59) {
			t.Fatalf("draw on ply %d: %q", i+1, reason)
		}
		log = append(log, point)
	}
}
