package score

import (
	"strconv"
	"strings"
)

type SichuanRules struct {
	Base        int  `json:"base"`
	Cap         int  `json:"cap"`
	Exchange    bool `json:"exchange"`
	DrawFan     bool `json:"drawFan"`
	PointFlower bool `json:"pointFlower"`
	Terminals   bool `json:"terminals"`
	ClosedMid   bool `json:"closedMid"`
	Hook        bool `json:"hook"`
	Sky         bool `json:"sky"`
}

func (r SichuanRules) valid() bool {
	return r.Base >= 1 && r.Base <= 9999 && r.Cap >= 1 && r.Cap <= 20
}

type sichuanMeld struct {
	Kind string `json:"kind"`
	N    int    `json:"n"`
	From int    `json:"from"`
}

func (m sichuanMeld) size() int {
	if m.Kind == "pung" {
		return 3
	}
	return 4
}

type sichuanPart struct {
	Name string `json:"name"`
	Fan  int    `json:"fan"`
}

type sichuanPattern struct {
	Parts  []sichuanPart `json:"parts"`
	Text   string        `json:"text"`
	RawFan int           `json:"rawFan"`
	Fan    int           `json:"fan"`
	Cost   int           `json:"cost"` // Capped score before the optional self-draw base.
	Unit   int           `json:"unit"`
	Gain   int           `json:"gain"`
	Self   bool          `json:"self"`
	Direct bool          `json:"direct"`
	Point  bool          `json:"point"`
	Payer  int           `json:"payer"`
}

// Suits are 0, 1, 2 (万、筒、条). The unused multiples of ten separate
// sequences, so 8, 9, 11 can never form a group.
type sichuanCounts [30]int

func sichuanTile(n int) bool { return n > 0 && n < 30 && n%10 != 0 }
func sichuanEnd(n int) bool  { return n%10 == 1 || n%10 == 9 }

func (c sichuanCounts) groups(start int, terminals bool) bool {
	for n := start; n < len(c); n++ {
		if c[n] == 0 {
			continue
		}
		if c[n] >= 3 && (!terminals || sichuanEnd(n)) {
			c[n] -= 3
			if c.groups(n, terminals) {
				return true
			}
			c[n] += 3
		}
		if n%10 <= 7 && (!terminals || n%10 == 1 || n%10 == 7) && c[n+1] > 0 && c[n+2] > 0 {
			c[n]--
			c[n+1]--
			c[n+2]--
			return c.groups(n, terminals)
		}
		return false
	}
	return true
}

// Check every possible pair. A hand can have a terminal decomposition
// even when the first valid decomposition contains an ordinary sequence.
func (c sichuanCounts) shapes(trySeven, tryEnds bool) (ok, seven, triples, ends bool) {
	seven, triples = trySeven, true
	pairs := 0
	for _, count := range c {
		seven = seven && count%2 == 0
		if count == 2 {
			pairs++
		} else if count != 0 && count != 3 {
			triples = false
		}
	}
	triples = triples && pairs == 1
	ok = seven || triples
	for n, count := range c {
		if count < 2 {
			continue
		}
		c[n] -= 2
		if !ok && c.groups(1, false) {
			ok = true
		}
		if tryEnds && sichuanEnd(n) && c.groups(1, true) {
			ends = true
		}
		c[n] += 2
	}
	return
}

// extra is the candidate discarded tile, or zero if it is already in hand.
// A hypothetical wait has no opening, draw or kong bonus.
func (r SichuanRules) pattern(p *sichuanSeat, extra int, special, opening string) *sichuanPattern {
	length := len(p.Hand)
	if extra != 0 {
		if !sichuanTile(extra) {
			return nil
		}
		length++
	}
	if length != 14-3*len(p.Melds) {
		return nil
	}
	var concealed sichuanCounts
	for _, n := range p.Hand {
		if !sichuanTile(n) {
			return nil
		}
		concealed[n]++
	}
	if extra != 0 {
		concealed[extra]++
	}
	all := concealed
	closed, tryEnds := true, r.Terminals
	for _, m := range p.Melds {
		all[m.N] += m.size()
		closed = closed && m.Kind == "dark"
		tryEnds = tryEnds && sichuanEnd(m.N)
	}
	var suits [3]bool
	roots, suitCount := 0, 0
	middle, jiang := true, r.Terminals
	for n, count := range all {
		if count == 0 {
			continue
		}
		if count > 4 || n/10 == p.Lack {
			return nil
		}
		if !suits[n/10] {
			suits[n/10] = true
			suitCount++
		}
		if count == 4 {
			roots++
		}
		middle = middle && !sichuanEnd(n)
		jiang = jiang && (n%10 == 2 || n%10 == 5 || n%10 == 8)
	}
	if suitCount > 2 {
		return nil
	}
	ok, seven, triples, ends := concealed.shapes(length == 14, tryEnds)
	if !ok {
		return nil
	}
	win := &sichuanPattern{Payer: -1}
	var labels []string
	add := func(name string, fan int) {
		win.Parts = append(win.Parts, sichuanPart{name, fan})
		labels = append(labels, name)
		win.RawFan += fan
	}
	switch special {
	case "bloom":
		last := p.Melds[len(p.Melds)-1]
		if last.Kind == "kong" {
			win.Direct, win.Point = true, r.PointFlower
			if win.Point {
				win.Payer = last.From
			}
			add("点杠花", 1)
		} else {
			add("杠上开花", 1)
		}
	case "moon":
		add("海底捞月", 1)
	}
	switch {
	case triples && jiang:
		add("将对", 3)
	case seven:
		add("七对", 2)
	default:
		if ends {
			add("带幺九", 2)
		}
		if triples {
			add("对对胡", 1)
		}
	}
	if suitCount == 1 {
		add("清一色", 2)
	}
	if roots == 1 {
		add("带根", 1)
	} else if roots > 1 {
		add(strconv.Itoa(roots)+" 根", roots)
	}
	if r.ClosedMid && closed {
		add("门清", 1)
	}
	if r.ClosedMid && middle {
		add("中张", 1)
	}
	if r.Hook && len(p.Melds) == 4 {
		add("金钩钓", 1)
	}
	if r.Sky && opening == "天胡" {
		add(opening, 3)
	} else if r.Sky && opening == "地胡" {
		add(opening, 2)
	}
	if len(labels) == 0 {
		add("平胡", 0)
	}
	win.Self = extra == 0 && !win.Point
	if win.Self && r.DrawFan {
		add("自摸加番", 1)
	}
	win.Text = strings.Join(labels, " · ")
	win.Fan = min(r.Cap, win.RawFan)
	win.Cost = r.Base << win.Fan
	win.Unit = win.Cost
	if win.Self && !r.DrawFan {
		win.Unit += r.Base
	}
	return win
}

// The largest non-self-draw score of a legal wait determines 查大叫.
func (r SichuanRules) waits(p *sichuanSeat) (count, highest int) {
	for n := 1; n <= 29; n++ {
		if !sichuanTile(n) || n/10 == p.Lack {
			continue
		}
		if pat := r.pattern(p, n, "", ""); pat != nil {
			count++
			highest = max(highest, pat.Cost)
		}
	}
	return
}
