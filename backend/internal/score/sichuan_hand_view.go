package score

import "slices"

type sichuanKong struct {
	Kind string `json:"kind"`
	N    int    `json:"n"`
	Gain int    `json:"gain"`
}

type sichuanPlayerView struct {
	Count int           `json:"count"`
	Lack  int           `json:"lack"`
	Ready bool          `json:"ready"`
	River []int         `json:"river"`
	Melds []sichuanMeld `json:"melds"`
	Won   *sichuanWin   `json:"won"`
	Hand  []int         `json:"hand,omitempty"`
}

type SichuanHandView struct {
	Number    int                  `json:"number"`
	ActionID  int                  `json:"actionId"`
	Phase     string               `json:"phase"`
	Turn      int                  `json:"turn"`
	Dealer    int                  `json:"dealer"`
	Deadline  int64                `json:"deadline"`
	Remaining int                  `json:"remaining"`
	Done      bool                 `json:"done"`
	Reason    string               `json:"reason"`
	Net       [4]int               `json:"net"`
	Hand      []int                `json:"hand"`
	Drawn     int                  `json:"drawn"`
	Gained    []int                `json:"gained"`
	Special   string               `json:"special"`
	Actions   []string             `json:"actions"`
	Kongs     []sichuanKong        `json:"kongs"`
	Suggest   []int                `json:"suggest"`
	Win       *sichuanPattern      `json:"win"`
	Last      *sichuanDiscard      `json:"last"`
	Event     *sichuanEvent        `json:"event"`
	Players   [4]sichuanPlayerView `json:"players"`
	Log       []sichuanPayment     `json:"log"`
}

// One source of legal actions for the client, manual play and trustees.
func (h *SichuanHand) legal(i int) ([]string, []sichuanKong) {
	actions, kongs := []string{}, []sichuanKong{}
	if i < 0 || i >= 4 || h.Done || h.won(i) {
		return actions, kongs
	}
	p := &h.Players[i]
	kong := func(kind string, n, from int) {
		if !slices.Contains(actions, kind) {
			actions = append(actions, kind)
		}
		gain := h.kongScore(i, sichuanMeld{kind, n, from}, false)
		kongs = append(kongs, sichuanKong{kind, n, gain})
	}
	switch h.Phase {
	case "swap":
		if len(p.Offer) == 0 {
			actions = append(actions, "exchange")
		}
	case "lack":
		if p.Lack < 0 {
			actions = append(actions, "lack")
		}
	case "claim":
		switch h.Claims[i] {
		case "win":
			actions = append(actions, "win", "pass")
		case "meld":
			actions = append(actions, "pung", "pass")
			if len(h.Wall) > 0 && p.copies(h.Last.N) == 3 {
				kong("kong", h.Last.N, h.Last.I)
			}
		}
	case "hu":
		if h.Turn == i {
			actions = append(actions, "win", "pass")
		}
	case "discard":
		if h.Turn != i {
			break
		}
		actions = append(actions, "discard")
		if len(h.Wall) == 0 || p.missing() {
			break
		}
		var seen [30]bool
		for _, n := range p.Hand {
			if seen[n] {
				continue
			}
			seen[n] = true
			if p.copies(n) == 4 {
				kong("dark", n, -1)
			}
			if slices.ContainsFunc(p.Melds, func(m sichuanMeld) bool { return m.Kind == "pung" && m.N == n }) {
				kong("add", n, -1)
			}
		}
	}
	return actions, kongs
}

func (h *SichuanHand) view(me int) any {
	v := SichuanHandView{
		Number: h.Number, ActionID: h.ActionID, Phase: h.Phase, Turn: h.Turn, Dealer: h.Dealer,
		Deadline: h.Deadline, Remaining: len(h.Wall), Done: h.Done, Reason: h.Reason, Net: h.Net,
		Hand: []int{}, Gained: []int{}, Suggest: []int{}, Last: h.Last, Log: slices.Clone(h.Log),
	}
	if h.Phase == "hu" && me != h.Turn {
		v.Phase = "discard"
	}
	for i, p := range h.Players {
		player := sichuanPlayerView{
			Count: len(p.Hand), Lack: p.Lack, River: slices.Clone(p.River),
			Melds: slices.Clone(p.Melds), Won: p.Won,
		}
		switch h.Phase {
		case "swap":
			player.Ready = len(p.Offer) != 0
		case "lack":
			player.Ready = p.Lack >= 0
			if i != me {
				player.Lack = -1
			}
		}
		if h.Done {
			player.Hand = slices.Clone(p.Hand)
		} else if i != me {
			for j, m := range player.Melds {
				if m.Kind == "dark" {
					player.Melds[j].N = 0
				}
			}
		}
		v.Players[i] = player
	}
	if h.Event != nil {
		event := *h.Event
		if event.Kind == "dark" && event.I != me && !h.Done {
			event.N = 0
		}
		v.Event = &event
	}
	for j, entry := range v.Log {
		if entry.Kind == "dark" && entry.To != me && !h.Done {
			v.Log[j].N = 0
		}
	}
	v.Actions, v.Kongs = h.legal(me)
	if me < 0 || me >= 4 {
		return v
	}
	v.Hand = slices.Clone(h.Players[me].Hand)
	if h.Phase != "swap" && h.Rules.Exchange {
		v.Gained = slices.Clone(h.Players[(me+1)%4].Offer)
	}
	if h.Turn == me {
		v.Drawn, v.Special = h.Drawn, h.Special
	}
	if slices.Contains(v.Actions, "win") {
		if h.Phase == "hu" {
			v.Win = h.winScore(me, me, h.Drawn, false).Pat
		} else {
			v.Win = h.winScore(me, h.Last.I, h.Last.N, false).Pat
		}
	}
	if len(v.Actions) > 0 {
		v.Suggest = h.suggest(me)
	}
	return v
}
