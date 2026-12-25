package score

import "testing"

func TestSichuanRuleLimits(t *testing.T) {
	for _, tt := range []struct {
		base, cap int
		valid     bool
	}{
		{1, 1, true}, {9999, 20, true}, {0, 3, false},
		{1, 0, false}, {10000, 5, false}, {1, 21, false},
	} {
		r := SichuanRules{Base: tt.base, Cap: tt.cap}
		if r.valid() != tt.valid {
			t.Fatalf("rule limits: %+v", tt)
		}
	}
}

func TestSichuanPatterns(t *testing.T) {
	r := SichuanRules{Base: 2, Cap: 20, Terminals: true, Hook: true}
	for _, tt := range []struct {
		label string
		fan   int
		tiles []int
		sets  []sichuanMeld
	}{
		{"平胡", 0, []int{1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 8, 8}, nil},
		{"对对胡", 1, []int{1, 1, 1, 2, 2, 2, 3, 3, 3, 11, 11, 11, 15, 15}, nil},
		{"七对 · 清一色 · 带根", 5, []int{1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 6, 6, 9, 9}, nil},
		{"带幺九", 2, []int{1, 2, 3, 7, 8, 9, 11, 12, 13, 19, 19, 19, 11, 11}, nil},
		{"将对", 3, []int{2, 2, 2, 5, 5, 5, 8, 8, 8, 12, 12, 12, 15, 15}, nil},
		{"清一色", 2, []int{1, 1, 1, 2, 3, 4, 5, 5, 6, 6, 7, 7, 8, 8}, nil},
		{"对对胡 · 2 根 · 金钩钓", 4, []int{9, 9}, []sichuanMeld{
			{"pung", 3, 2}, {"kong", 5, 1}, {"dark", 8, -1}, {"pung", 12, 3},
		}},
	} {
		p := sichuanSeat{Lack: 2, Hand: tt.tiles, Melds: tt.sets}
		w := r.pattern(&p, 0, "", "")
		if w == nil || w.Text != tt.label || w.RawFan != tt.fan || w.Unit != 2+(2<<tt.fan) {
			t.Errorf("%s: %+v", tt.label, w)
		}
	}
}

func TestSichuanOptionalBonusesAndCap(t *testing.T) {
	r := SichuanRules{Base: 5, Cap: 3, ClosedMid: true, Sky: true}
	p := sichuanSeat{Lack: 2, Hand: []int{2, 3, 4, 5, 6, 7, 12, 13, 14, 8, 8}, Melds: []sichuanMeld{{"dark", 15, -1}}}
	w := r.pattern(&p, 0, "bloom", "")
	if w.Text != "杠上开花 · 带根 · 门清 · 中张" || w.RawFan != 4 || w.Fan != 3 || w.Cost != 40 || w.Unit != 45 {
		t.Fatalf("dark kong closed hand: %+v", w)
	}
	r.DrawFan = true
	p.Melds[0].Kind = "add"
	w = r.pattern(&p, 0, "bloom", "")
	if w.Text != "杠上开花 · 带根 · 中张 · 自摸加番" || w.RawFan != 4 || w.Fan != 3 || w.Unit != 40 {
		t.Fatalf("added kong open hand: %+v", w)
	}
	r = SichuanRules{Base: 1, Cap: 6}
	p = sichuanSeat{Lack: 2, Hand: []int{2, 2, 2, 5, 5, 5, 8, 8, 8, 12, 12, 12, 15, 15}}
	if w = r.pattern(&p, 0, "", "天胡"); w.Text != "对对胡" || w.Unit != 3 {
		t.Fatalf("optional bonuses disabled: %+v", w)
	}
}

func TestSichuanRejectsInvalidHands(t *testing.T) {
	r := SichuanRules{Base: 1, Cap: 5}
	for _, p := range []sichuanSeat{
		{Lack: 2, Hand: []int{1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 21, 21}},
		{Lack: -1, Hand: []int{1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 21, 21}},
		{Lack: 2, Hand: []int{1, 2, 3, 4, 5, 6, 8, 9, 11, 14, 15, 16, 17, 17}},
		{Lack: 2, Hand: []int{1, 2, 3, 4, 5, 6, 8, 9, 10, 14, 15, 16, 17, 17}},
		{Lack: 2, Hand: []int{1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 14}, Melds: []sichuanMeld{{"pung", 14, 0}}},
		{Lack: 2, Hand: []int{1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 14}, Melds: []sichuanMeld{{"pung", 21, 0}}},
	} {
		if w := r.pattern(&p, 0, "", ""); w != nil {
			t.Fatalf("unexpected win for %+v: %+v", p, w)
		}
	}
}
