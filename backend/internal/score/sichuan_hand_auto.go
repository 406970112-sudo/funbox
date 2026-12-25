package score

import "slices"

// Suggestions use only the player's own tiles, never the wall or other
// concealed hands. Reconnecting gives the same choices for the same hand.
func (h *SichuanHand) suggest(i int) []int {
	p := &h.Players[i]
	switch h.Phase {
	case "swap", "lack":
		var counts [3]int
		for _, n := range p.Hand {
			counts[n/10]++
		}
		suit := -1
		for j, count := range counts {
			if h.Phase == "swap" && count < 3 {
				continue
			}
			if suit < 0 || count < counts[suit] {
				suit = j
			}
		}
		if h.Phase == "lack" {
			return []int{suit}
		}
		tiles := make([]int, 0, 3)
		for _, n := range p.Hand {
			if n/10 == suit && len(tiles) < 3 {
				tiles = append(tiles, n)
			}
		}
		return tiles
	case "discard":
		for _, n := range p.Hand {
			if n/10 == p.Lack {
				return []int{n}
			}
		}
		return []int{h.bestDiscard(i)}
	}
	return []int{}
}

// Prefer the widest wait, then preserve pairs and nearby suited tiles.
func (h *SichuanHand) bestDiscard(i int) int {
	p := h.Players[i]
	best, bestWait, bestShape := 0, -1, -1
	var tried [30]bool
	for _, n := range h.Players[i].Hand {
		if tried[n] {
			continue
		}
		tried[n] = true
		p.Hand = slices.Clone(h.Players[i].Hand)
		p.remove(n, 1)
		wait, _ := h.Rules.waits(&p)
		shape := 0
		for _, m := range p.Hand {
			shape += 8 * (p.copies(m) - 1)
			if m%10 <= 8 && slices.Contains(p.Hand, m+1) {
				shape += 5
			}
			if m%10 <= 7 && slices.Contains(p.Hand, m+2) {
				shape += 2
			}
		}
		if wait > bestWait || wait == bestWait && (shape > bestShape || shape == bestShape && n == h.Drawn) {
			best, bestWait, bestShape = n, wait, shape
		}
	}
	return best
}

func (h *SichuanHand) auto(i int, now int64) bool {
	return h.automatic(i, false, now)
}

func (h *SichuanHand) automatic(i int, expired bool, now int64) bool {
	actions, kongs := h.legal(i)
	if len(actions) == 0 {
		return false
	}
	action := actions[0]
	var tiles []int
	switch action {
	case "pung":
		if expired {
			action = "pass"
		} else if len(kongs) > 0 {
			action = "kong"
		}
	case "discard", "exchange", "lack":
		if !expired && len(kongs) != 0 {
			action, tiles = kongs[0].Kind, []int{kongs[0].N}
		} else {
			tiles = h.suggest(i)
		}
	}
	return h.move(i, action, tiles, true, now) == nil
}

func (h *SichuanHand) timeout(now int64) {
	if h.Done || now < h.Deadline {
		return
	}
	id := h.ActionID
	for i := range h.Players {
		h.automatic(i, true, now)
		if h.ActionID != id {
			break
		}
	}
}
