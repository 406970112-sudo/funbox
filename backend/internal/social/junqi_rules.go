package social

import (
	"crypto/rand"
	"errors"
	mathrand "math/rand/v2"
)

// JunqiGame is the private starting position stored with a room. Never embed
// it in a client response. Index 0 is the upper left, red (side 0) starts at
// the bottom and goes first. The room owns the move list and undo offers.
type JunqiGame struct {
	Variant string     `json:"variant"`
	Ready   [2]bool    `json:"ready"`
	Start   [60]string `json:"start"`
}

// JunqiView reveals a piece only on the ply on which it became public. A
// takeback just truncates the move list, including any flag disclosures.
type JunqiView struct {
	Ready   [2]bool       `json:"ready"`
	Start   [60]string    `json:"start"`
	Reveals []JunqiReveal `json:"reveals"`
}

type JunqiReveal struct {
	Attacker string         `json:"attacker,omitempty"`
	Defender string         `json:"defender,omitempty"`
	Flags    map[int]string `json:"flags,omitempty"`
}

var junqiColors = [2]string{"r", "b"}
var junqiArmy = [...]string{
	"军旗", "地雷", "地雷", "地雷", "炸弹", "炸弹",
	"司令", "军长", "师长", "师长", "旅长", "旅长", "团长", "团长", "营长", "营长",
	"连长", "连长", "连长", "排长", "排长", "排长", "工兵", "工兵", "工兵",
}
var junqiRank = map[string]int{
	"工兵": 1, "排长": 2, "连长": 3, "营长": 4, "团长": 5, "旅长": 6, "师长": 7, "军长": 8, "司令": 9,
}

func junqiCamp(i int) bool {
	switch i {
	case 11, 13, 17, 21, 23, 36, 38, 42, 46, 48:
		return true
	}
	return false
}

func junqiHQ(i int) bool { return i == 1 || i == 3 || i == 56 || i == 58 }

func junqiIndex(side, local int) int {
	if side == 1 {
		return 59 - local
	}
	return local
}

func junqiCanPlace(name string, local int) bool {
	if junqiCamp(local) {
		return name == ""
	}
	switch name {
	case "军旗":
		return junqiHQ(local)
	case "地雷":
		return local >= 50
	case "炸弹":
		return local >= 35
	}
	return name != ""
}

// NewJunqiGame makes a fresh private deal for each round. For dark/open
// matches each player can replace their own half of the board once.
func NewJunqiGame(variant string) (*JunqiGame, error) {
	if variant != "dark" && variant != "open" && variant != "flip" {
		return nil, errors.New("unknown junqi variant")
	}
	var seed [32]byte
	if _, err := rand.Read(seed[:]); err != nil {
		return nil, err
	}
	rng := mathrand.New(mathrand.NewChaCha8(seed))
	g := &JunqiGame{Variant: variant}
	for side, color := range junqiColors {
		var free []int
		for pos := 30; pos < 60; pos++ {
			if !junqiCamp(pos) {
				free = append(free, pos)
			}
		}
		rng.Shuffle(len(free), func(i, j int) { free[i], free[j] = free[j], free[i] })
		// The army lists constrained pieces first: HQ, last two rows,
		// then bombs. Every subsequent piece has an available station.
		for _, name := range junqiArmy {
			for j, pos := range free {
				if junqiCanPlace(name, pos) {
					g.Start[junqiIndex(side, pos)] = color + name
					free = append(free[:j], free[j+1:]...)
					break
				}
			}
		}
	}
	if variant == "flip" {
		var stations []int
		for pos, piece := range g.Start {
			if piece != "" {
				stations = append(stations, pos)
			}
		}
		rng.Shuffle(len(stations), func(i, j int) {
			a, b := stations[i], stations[j]
			g.Start[a], g.Start[b] = g.Start[b], g.Start[a]
		})
		g.Ready = [2]bool{true, true}
	}
	return g, nil
}

// Deploy takes 30 unprefixed names in the player's own bottom-half order,
// with empty strings at camps. A bad submission cannot partially change play.
func (g *JunqiGame) Deploy(side int, formation []string) bool {
	if g == nil || side < 0 || side > 1 || g.Ready[side] || g.Variant == "flip" || len(formation) != 30 {
		return false
	}
	count := make(map[string]int)
	for _, name := range junqiArmy {
		count[name]++
	}
	next := g.Start
	for j, name := range formation {
		pos := j + 30
		if !junqiCanPlace(name, pos) {
			return false
		}
		if name != "" {
			if count[name] == 0 {
				return false
			}
			count[name]--
			next[junqiIndex(side, pos)] = junqiColors[side] + name
		}
	}
	g.Start = next
	g.Ready[side] = true
	return true
}

var junqiRoads, junqiRails = junqiNetwork()

func junqiNetwork() (roads, rails [60][]int) {
	link := func(a, b int, rail bool) {
		roads[a] = append(roads[a], b)
		roads[b] = append(roads[b], a)
		if rail {
			rails[a] = append(rails[a], b)
			rails[b] = append(rails[b], a)
		}
	}
	for i := range roads {
		x, y := i%5, i/5
		if x < 4 {
			link(i, i+1, y == 1 || y == 5 || y == 6 || y == 10)
		}
		if y == 11 || (y == 5 && x%2 == 1) {
			continue // Only three rail bridges cross the mountains.
		}
		link(i, i+5, y == 5 || (y >= 1 && y <= 9 && (x == 0 || x == 4)))
		if x > 0 && (junqiCamp(i) || junqiCamp(i+4)) {
			link(i, i+4, false)
		}
		if x < 4 && (junqiCamp(i) || junqiCamp(i+6)) {
			link(i, i+6, false)
		}
	}
	return
}

type junqiPosition struct {
	board   [60]string
	exposed [60]bool
	flip    bool
	quiet   int
}

func (g *JunqiGame) initial() junqiPosition {
	p := junqiPosition{board: g.Start, flip: g.Variant == "flip"}
	if g.Variant == "open" && g.Ready[0] && g.Ready[1] {
		for i := range p.exposed {
			p.exposed[i] = true
		}
	}
	return p
}

func (p *junqiPosition) movable(i, side int) bool {
	man := p.board[i]
	if man == "" || man[:1] != junqiColors[side] || man[1:] == "军旗" || man[1:] == "地雷" {
		return false
	}
	if p.flip {
		return p.exposed[i]
	}
	return !junqiHQ(i)
}

func (p *junqiPosition) enter(i, side int) bool {
	man := p.board[i]
	return man == "" || (!junqiCamp(i) && man[:1] != junqiColors[side] && (!p.flip || p.exposed[i]))
}

func (p *junqiPosition) canAct(side int) bool {
	for i, man := range p.board {
		if p.flip && man != "" && !p.exposed[i] {
			return true
		}
		if p.movable(i, side) {
			// Every long train route begins with a legal single step.
			for _, j := range junqiRoads[i] {
				if p.enter(j, side) {
					return true
				}
			}
		}
	}
	return false
}

func (p *junqiPosition) path(from, to int) bool {
	for _, j := range junqiRoads[from] {
		if j == to {
			return true
		}
	}
	// Empty rail stations can be crossed, but only engineers may turn.
	canTurn := p.board[from][1:] == "工兵"
	var seen [60]bool
	seen[from] = true
	var queue [60]int
	queue[0] = from
	for head, size := 0, 1; head < size; head++ {
		for _, j := range junqiRails[queue[head]] {
			if seen[j] || (!canTurn && j%5 != from%5 && j/5 != from/5) {
				continue
			}
			if j == to {
				return true
			}
			seen[j] = true
			if p.board[j] == "" {
				queue[size] = j
				size++
			}
		}
	}
	return false
}

func junqiSurvivor(a, b string) string {
	switch {
	case b[1:] == "军旗":
		return a
	case a[1:] == "炸弹" || b[1:] == "炸弹" || a[1:] == b[1:]:
		return ""
	case b[1:] == "地雷":
		if a[1:] == "工兵" {
			return a
		}
	case junqiRank[a[1:]] > junqiRank[b[1:]]:
		return a
	}
	return b
}

const junqiLimit = "连续 60 手未交战"

func JunqiDraw(reason string) bool { return reason == junqiLimit }

func (p *junqiPosition) clash(to int, attacker string) JunqiReveal {
	defender := p.board[to]
	event := JunqiReveal{Attacker: attacker, Defender: defender}
	p.board[to] = junqiSurvivor(attacker, defender)
	p.exposed[to] = p.board[to] != ""
	for _, man := range [...]string{attacker, defender} {
		if man[1:] != "司令" || man == p.board[to] {
			continue
		}
		for i, flag := range p.board {
			if flag == man[:1]+"军旗" && !p.exposed[i] {
				if event.Flags == nil {
					event.Flags = make(map[int]string)
				}
				event.Flags[i] = flag
				p.exposed[i] = true
				break
			}
		}
	}
	return event
}

// A normal move uses 100*from+to. Row 60 is a sentinel for flipping a
// face-down piece. The side comes from the server move count, not the caller.
func (p *junqiPosition) step(side, point int) (event JunqiReveal, reason string, ok bool) {
	from, to := point/100, point%100
	if point < 0 || from > 60 || to >= 60 {
		return event, "", false
	}
	b := p.board[to]
	if from == 60 {
		if !p.flip || b == "" || p.exposed[to] {
			return event, "", false
		}
		p.exposed[to] = true
		event.Defender = b
		p.quiet = 0
	} else {
		if !p.movable(from, side) || !p.enter(to, side) || !p.path(from, to) {
			return event, "", false
		}
		a := p.board[from]
		p.board[from] = ""
		if b == "" {
			p.board[to], p.exposed[to] = a, p.exposed[from]
			p.quiet++
		} else {
			p.quiet = 0
			event = p.clash(to, a)
		}
		p.exposed[from] = false
		if b != "" && b[1:] == "军旗" {
			return event, "夺取军旗", true
		}
	}
	if !p.canAct(1 - side) {
		return event, "无棋可走", true
	}
	if p.quiet >= 60 {
		return event, junqiLimit, true
	}
	return event, "", true
}

// Turn validates a new point against the server-owned initial board and log.
// A non-empty reason ends the game, with the mover winning unless it is a draw.
func (g *JunqiGame) Turn(moves []int, point int) (string, bool) {
	if g == nil || !g.Ready[0] || !g.Ready[1] {
		return "", false
	}
	p := g.initial()
	for i, move := range moves {
		if _, reason, ok := p.step(i%2, move); !ok || reason != "" {
			return "", false
		}
	}
	_, reason, ok := p.step(len(moves)%2, point)
	return reason, ok
}

// View keeps unrevealed names private even after the game. A dark back carries
// only its color, a flip back never carries a color or a piece identifier.
func (g *JunqiGame) View(side int, moves []int) *JunqiView {
	if g == nil || side < 0 || side > 1 || (len(moves) > 0 && (!g.Ready[0] || !g.Ready[1])) {
		return nil
	}
	p := g.initial()
	v := &JunqiView{Ready: g.Ready, Reveals: make([]JunqiReveal, len(moves))}
	for i, man := range p.board {
		switch {
		case man == "":
		case p.flip:
			v.Start[i] = "?"
		case p.exposed[i] || man[:1] == junqiColors[side]:
			v.Start[i] = man
		default:
			v.Start[i] = man[:1]
		}
	}
	for i, point := range moves {
		event, reason, ok := p.step(i%2, point)
		if !ok || (reason != "" && i+1 != len(moves)) {
			return nil
		}
		v.Reveals[i] = event
	}
	return v
}
