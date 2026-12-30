package score

import (
	"fmt"
	"slices"
)

// V2 friend rooms use the single-act tour. Private state is reconstructed
// from the seed and decisions, so the deck and catalog order must stay stable.
const jokerTourRules = 2

var tourTargets = [...]int{300, 600, 1000}

var tourPartners = [...]struct {
	id    string
	price int
}{
	{"drum", 2}, {"echo", 3}, {"crown", 4}, {"lantern", 5}, {"flower", 4},
	{"magpie", 6}, {"rocket", 5}, {"moon", 5}, {"surf", 3}, {"reef", 5},
	{"dive", 4}, {"anchor", 5}, {"tide", 6}, {"boat", 5}, {"star", 7},
	{"ray", 6}, {"shell", 5}, {"coral", 6}, {"sail", 5}, {"whale", 8},
}

func tourPrice(id string) int {
	for _, p := range tourPartners {
		if p.id == id {
			return p.price
		}
	}
	return 0
}

func (s *jokerRun) dealTour() {
	deck := make([]int, 52)
	for i := range deck {
		deck[i] = i
	}
	// The client uses a zero-based round for both shuffle keys.
	jokerShuffle(deck, fmt.Sprintf("%d/table/%d", s.seed, s.Round))
	s.Act, s.Round = 1, s.Round+1
	s.hand, s.deck = deck[:8:8], deck[8:]
	s.Phase, s.plays, s.swaps = "play", 4, 4
	if s.Round == 3 {
		s.swaps = 2
	}
	s.score, s.refreshes = 0, 0
	s.used, s.offers, s.pack, s.packOpen = nil, nil, nil, false
}

type tourHand int

const (
	tourHigh tourHand = iota
	tourPair
	tourTwoPair
	tourThree
	tourStraight
	tourFlush
	tourFullHouse
	tourFour
	tourStraightFlush
)

var tourPayout = [...]struct{ chips, mult int }{
	tourHigh: {5, 1}, tourPair: {10, 2}, tourTwoPair: {20, 2},
	tourThree: {30, 3}, tourStraight: {30, 4}, tourFlush: {35, 4},
	tourFullHouse: {40, 4}, tourFour: {60, 7}, tourStraightFlush: {100, 8},
}

// Cards are sorted high to low. An ace may also precede a low 2–5 or 2–4.
func tourSequence(cards []int) tourHand {
	flush, straight := true, true
	for i := 1; i < len(cards); i++ {
		flush = flush && cards[i]/13 == cards[0]/13
		prev, rank := cards[i-1]%13+2, cards[i]%13+2
		if prev != rank+1 && !(i == 1 && prev == 14 && rank == len(cards)) {
			straight = false
		}
	}
	switch {
	case flush && straight:
		return tourStraightFlush
	case flush:
		return tourFlush
	case straight:
		return tourStraight
	default:
		return tourHigh
	}
}

func tourClassify(cards []int, sail bool) (tourHand, []int) {
	sorted := slices.Clone(cards)
	slices.SortStableFunc(sorted, func(a, b int) int { return b%13 - a%13 })
	var counts [13]int
	for _, c := range sorted {
		counts[c%13]++
	}
	var grouped []int
	for _, c := range sorted {
		if counts[c%13] > 1 {
			grouped = append(grouped, c)
		}
	}
	kind, counted := tourHigh, sorted[:1]
	switch len(grouped) {
	case 2:
		kind, counted = tourPair, grouped
	case 3:
		kind, counted = tourThree, grouped
	case 4:
		kind, counted = tourTwoPair, grouped
		if grouped[0]%13 == grouped[3]%13 {
			kind = tourFour
		}
	case 5:
		kind, counted = tourFullHouse, grouped
	}
	consider := func(cs []int) {
		if v := tourSequence(cs); v > kind {
			kind, counted = v, cs
		}
	}
	if len(sorted) == 5 || sail && len(sorted) == 4 {
		consider(sorted)
	}
	if sail && len(sorted) == 5 {
		// On ties the first candidate wins, starting with all five, then
		// dropping the lowest card. Card colours affect subsequent bonuses.
		for i := 4; i >= 0; i-- {
			consider(slices.Concat(sorted[:i], sorted[i+1:]))
		}
	}
	return kind, counted
}

func (s *jokerRun) tourGain(cards []int) (tourHand, int) {
	kind, counted := tourClassify(cards, slices.Contains(s.partners, "sail"))
	if slices.Contains(s.partners, "surf") {
		counted = cards
	}
	payout := tourPayout[kind]
	chips, mult := payout.chips, payout.mult
	red, faces, even := 0, 0, 0
	for _, c := range counted {
		rank := c%13 + 2
		if c/13%2 == 1 {
			red++
		}
		if rank == 14 {
			chips += 11
		} else if rank > 10 {
			chips += 10
			faces++
		} else {
			chips += rank
			if rank%2 == 0 {
				even++
			}
		}
	}
	for i, id := range s.partners {
		if id == "whale" && i+1 < len(s.partners) {
			id = s.partners[i+1]
		}
		switch id {
		case "drum":
			mult += 2
		case "echo":
			if kind == tourTwoPair {
				mult += 5
			}
		case "crown":
			chips += 10 * red
		case "lantern":
			mult += 4 * faces
		case "flower":
			chips += 15 * s.swaps
		case "magpie":
			if slices.Contains(s.used, kind) {
				mult *= 2
			}
		case "rocket":
			if s.plays == 1 {
				mult *= 3
			}
		case "moon":
			if red == 0 {
				mult *= 2
			}
		case "reef":
			if kind == tourStraight || kind == tourStraightFlush {
				mult *= 3
			}
		case "dive":
			chips += len(s.deck)
		case "anchor":
			if len(cards) <= 2 {
				mult += 12
			}
		case "tide":
			mult += 2 * (len(s.used) + 1)
		case "boat":
			if kind == tourFlush || kind == tourStraightFlush {
				mult *= 3
			}
		case "star":
			if len(cards) == 5 {
				mult *= 2
			}
		case "ray":
			mult += len(s.partners) * 2
		case "shell":
			mult += even * 3
		case "coral":
			if red > 0 && red < len(counted) {
				mult *= 2
			}
		}
	}
	return kind, chips * mult
}

func (s *jokerRun) playTour(cards []int) {
	kind, gain := s.tourGain(cards)
	s.used = append(s.used, kind)
	s.plays--
	s.score += gain
	s.Total += gain
	s.Best = max(s.Best, gain)
	if s.score >= tourTargets[s.Round-1] {
		s.coins += s.Round + 2 + s.plays + min(5, s.coins/5)
		if s.Round == len(tourTargets) {
			s.Phase = "won"
		} else {
			s.Phase = "shop"
			s.stockTour()
		}
	} else if s.plays == 0 {
		s.Phase = "lost"
	}
}

func (s *jokerRun) stockTour() {
	var pool []string
	for _, p := range tourPartners {
		if !slices.Contains(s.partners, p.id) && !slices.Contains(s.offers, p.id) && !slices.Contains(s.pack, p.id) {
			pool = append(pool, p.id)
		}
	}
	jokerShuffle(pool, fmt.Sprintf("%d/store/%d/%d", s.seed, s.Round-1, s.refreshes))
	if s.refreshes == 0 {
		if s.Round == 1 {
			priority := func(id string) int {
				if id == "crown" || id == "lantern" {
					return 0
				}
				return 1
			}
			slices.SortStableFunc(pool, func(a, b string) int { return priority(a) - priority(b) })
		}
		// The two shops in a single act offer 2- and 3-card packs. Both
		// allow one pick. A refresh changes only the individual offers.
		size := s.Round + 1
		s.pack = pool[2 : 2+size]
	}
	s.offers = pool[:2:2]
}

func (s *jokerRun) tourShop(m JokerMove) error {
	if s.Phase != "shop" {
		return ErrInvalidState
	}
	switch m.Kind {
	case "buy":
		i, price := slices.Index(s.offers, m.ID), tourPrice(m.ID)
		if i < 0 || s.coins < price || len(s.partners) >= 6 {
			return ErrInvalidState
		}
		s.coins -= price
		s.partners = append(s.partners, m.ID)
		s.offers = slices.Delete(s.offers, i, i+1)
	case "sell":
		if m.From == nil || *m.From < 0 || *m.From >= len(s.partners) {
			return ErrInvalidInput
		}
		i := *m.From
		s.coins += max(1, tourPrice(s.partners[i])/2)
		s.partners = slices.Delete(s.partners, i, i+1)
	case "refresh":
		fee := 2 + s.refreshes
		if s.coins < fee {
			return ErrInvalidState
		}
		s.coins -= fee
		s.refreshes++
		s.stockTour()
	case "openPack":
		price := 2 * len(s.pack)
		if len(s.pack) == 0 || s.packOpen || s.coins < price || len(s.partners) >= 6 {
			return ErrInvalidState
		}
		s.coins -= price
		s.packOpen = true
	case "pickPack":
		if !s.packOpen || !slices.Contains(s.pack, m.ID) || len(s.partners) >= 6 {
			return ErrInvalidState
		}
		s.partners = append(s.partners, m.ID)
		s.pack, s.packOpen = nil, false
	case "next":
		if s.packOpen || s.Round >= len(tourTargets) {
			return ErrInvalidState
		}
		s.dealTour()
	default:
		return ErrInvalidInput
	}
	return nil
}
