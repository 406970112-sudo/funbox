package score

// Both the requested score and the amount paid are retained. In a points
// match the loser can have less than the requested amount, including zero.
type sichuanPayment struct {
	Kind     string `json:"kind"`
	From     int    `json:"from"`
	To       int    `json:"to"`
	Amount   int    `json:"amount"`
	Expected int    `json:"expected"`
	N        int    `json:"n"`
}

func (h *SichuanHand) amount(from, requested int) int {
	if h.Limited {
		return min(requested, max(0, h.Balances[from]+h.Net[from]))
	}
	return requested
}

func (h *SichuanHand) pay(kind string, from, to, n, expected int) int {
	amount := h.amount(from, expected)
	h.Net[from] -= amount
	h.Net[to] += amount
	h.Log = append(h.Log, sichuanPayment{kind, from, to, amount, expected, n})
	return amount
}

// A single liable seat pays for a direct kong or a discard win. Otherwise
// all other players still in the hand pay the unit score.
func (h *SichuanHand) collect(kind string, i, n, unit, liable int, commit bool) int {
	gain := 0
	for j := range h.Players {
		if j == i || h.won(j) || liable >= 0 && j != liable {
			continue
		}
		if commit {
			gain += h.pay(kind, j, i, n, unit)
		} else {
			gain += h.amount(j, unit)
		}
	}
	return gain
}

func (h *SichuanHand) kongScore(i int, m sichuanMeld, commit bool) int {
	unit := 2 * h.Rules.Base
	if m.Kind == "add" {
		unit = h.Rules.Base
	}
	return h.collect(m.Kind, i, m.N, unit, m.From, commit)
}

func (h *SichuanHand) winScore(i, from, n int, commit bool) *sichuanWin {
	kind, extra, liable, special := "hu", n, from, ""
	if i == from {
		kind, extra, liable, special = "self", 0, -1, h.Special
		if special != "" {
			kind = special
		}
	}
	pat := h.pattern(i, extra)
	if pat.Point {
		liable = pat.Payer
	}
	pat.Gain = h.collect(kind, i, n, pat.Unit, liable, commit)
	return &sichuanWin{N: n, From: from, Self: i == from, Special: special, Gain: pat.Gain, Pat: pat}
}

func (h *SichuanHand) win(winners []int, from, n int, auto bool, now int64) {
	first := winners[0]
	kind := "hu"
	switch {
	case len(winners) > 1:
		kind = "two"
	case first == from && h.Special != "":
		kind = h.Special
	case first == from:
		kind = "self"
	}
	h.event(kind, first, n, from, auto)
	h.Event.Winners = winners
	order := 1
	for i := range h.Players {
		if h.won(i) {
			order++
		}
	}
	// All simultaneous winners share the same opening status. Delay marking
	// any of them won until all patterns have been evaluated.
	var results [4]*sichuanWin
	for pos, i := range winners {
		w := h.winScore(i, from, n, true)
		w.Order = order + pos
		results[i] = w
		h.Event.Gain += w.Gain
	}
	for _, i := range winners {
		h.Players[i].Won = results[i]
	}
	h.next(from, now)
}

func (h *SichuanHand) checkWaits() {
	var pigs, clean []int
	var waits [4]int
	for i := range h.Players {
		if h.won(i) {
			continue
		}
		if h.Players[i].missing() {
			pigs = append(pigs, i)
		} else {
			clean = append(clean, i)
			_, waits[i] = h.Rules.waits(&h.Players[i])
		}
	}
	for _, i := range pigs {
		for _, j := range clean {
			h.pay("pig", i, j, 0, h.Rules.Base<<h.Rules.Cap)
		}
	}
	for _, i := range clean {
		if waits[i] == 0 {
			for _, j := range clean {
				if waits[j] != 0 {
					h.pay("ready", i, j, 0, waits[j])
				}
			}
		}
	}
	// Refund the amount actually collected on each kong in the original
	// order. Players who won earlier keep their receipts.
	for _, entry := range h.Log {
		switch entry.Kind {
		case "kong", "add", "dark":
			if !h.won(entry.To) && waits[entry.To] == 0 {
				h.pay("refund", entry.To, entry.From, entry.N, entry.Amount)
			}
		}
	}
}
