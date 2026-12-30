package score

import (
	"fmt"
	"math/bits"
	"slices"
)

// The mini program and this service use the same ordered
// deck, shuffle and integer scoring. The server accepts decisions, never scores.
// Each jokerMove includes seed and a per-seat seq starting at 1. play/swap
// take ids, move takes zero-based from/to, buy takes id (V1 may also replace).
// V2 adds sell (from), openPack and pickPack (id). refresh/next take no payload.
type JokerMove struct {
	Seed    int64    `json:"seed"`
	Seq     int      `json:"seq"`
	Kind    string   `json:"kind"`
	IDs     []string `json:"ids,omitempty"`
	ID      string   `json:"id,omitempty"`
	Replace *int     `json:"replace,omitempty"`
	From    *int     `json:"from,omitempty"`
	To      *int     `json:"to,omitempty"`
}

type JokerPlayer struct {
	ID    int    `json:"id"`
	Total int    `json:"total"`
	Best  int    `json:"best"`
	Act   int    `json:"act"`
	Round int    `json:"round,omitempty"`
	Phase string `json:"phase"`
	Delta int    `json:"delta"`
}

type jokerRun struct {
	JokerPlayer
	seed                                       int64
	hand, deck                                 []int
	partners, offers                           []string
	score, plays, swaps, coins, lit, refreshes int
	rules                                      int
	used                                       []tourHand
	pack                                       []string
	packOpen                                   bool
}

func newJokerRun(seed int64, rules, playerID int) jokerRun {
	s := jokerRun{seed: seed, rules: rules, partners: []string{"drum", "echo"}, JokerPlayer: JokerPlayer{ID: playerID}}
	if rules == jokerTourRules {
		s.coins = 4
		s.dealTour()
	} else {
		s.deal()
	}
	return s
}

var jokerPartners = []string{"drum", "echo", "lantern", "magpie", "rocket", "flower", "moon", "crown"}
var jokerCosts = []int{3, 4, 3, 3, 3, 4, 4, 4}
var jokerRanks = []string{"2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"}
var jokerTargets = []int{300, 420, 510}

func jokerShuffle[T any](cards []T, key string) {
	const modulus int64 = 2147483647
	seed := int64(1)
	for _, c := range key {
		seed = (seed*131 + int64(c)) % modulus
	}
	for i := len(cards) - 1; i > 0; i-- {
		seed = max(seed, 1) * 48271 % modulus
		j := int(seed * int64(i+1) / modulus)
		cards[i], cards[j] = cards[j], cards[i]
	}
}

func (s *jokerRun) deal() {
	s.Act++
	deck := make([]int, 52)
	for attempt := 0; attempt < 100; attempt++ {
		for i := range deck {
			deck[i] = i
		}
		jokerShuffle(deck, fmt.Sprintf("%d/deck/%d/%d", s.seed, s.Act, attempt))
		seen, pairs, suits := 0, 0, 0
		for _, c := range deck[:7] {
			rank := 1 << (c % 13)
			pairs |= seen & rank
			seen |= rank
			suits |= 1 << (c / 13)
		}
		if (s.Act == 1 && bits.OnesCount(uint(pairs)) >= 2 && suits == 15) || (s.Act > 1 && pairs != 0) {
			break
		}
	}
	s.hand, s.deck = deck[:7:7], deck[7:]
	s.Phase, s.plays, s.swaps = "play", 4, 2
	s.score, s.lit, s.refreshes, s.offers = 0, 0, 0, nil
}

func (s *jokerRun) stock() {
	var pool []string
	for _, id := range jokerPartners {
		if !slices.Contains(s.partners, id) {
			pool = append(pool, id)
		}
	}
	jokerShuffle(pool, fmt.Sprintf("%d/shop/%d/%d", s.seed, s.Act, s.refreshes))
	var choices []string
	for _, repeat := range []bool{false, true} {
		for _, id := range pool {
			if slices.Contains(s.offers, id) == repeat {
				choices = append(choices, id)
			}
		}
	}
	s.offers = choices[:3]
}

func jokerValue(cards []int) (base, suits int, repeated, face bool) {
	var counts [15]int
	lo, hi := 15, 0
	for _, c := range cards {
		r := c%13 + 2
		counts[r]++
		lo, hi = min(lo, r), max(hi, r)
		suits |= 1 << (c / 13)
	}
	all, grouped, pairs, triple, quad := 0, 0, 0, false, false
	for r, n := range counts {
		val := min(10, r)
		if r == 14 {
			val = 11
		}
		all += n * val
		if n > 1 {
			grouped += n * val
		}
		switch n {
		case 2:
			pairs++
		case 3:
			triple = true
		case 4:
			quad = true
		}
	}
	flush := len(cards) == 5 && suits&(suits-1) == 0
	straight := len(cards) == 5 && grouped == 0 && (hi-lo == 4 || hi == 14 && counts[2]+counts[3]+counts[4]+counts[5] == 4)
	switch {
	case flush && straight:
		base = 220 + all
	case quad:
		base = 152 + grouped
	case triple && pairs == 1:
		base = 124 + all
	case flush:
		base = 96 + all
	case straight:
		base = 85 + all
	case triple:
		base = 58 + grouped
	case pairs > 0:
		base = 22*pairs + grouped
	case hi == 14:
		base = 17
	default:
		base = 6 + min(10, hi)
	}
	return base, suits, grouped > 0, hi >= 11
}

func (s *jokerRun) play(cards []int) {
	gain, suits, duplicate, face := jokerValue(cards)
	fresh := bits.OnesCount(uint(suits &^ s.lit))
	s.lit |= suits
	for _, id := range s.partners {
		switch id {
		case "drum":
			gain += 18
		case "echo":
			if duplicate {
				gain = gain * 3 / 2
			}
		case "lantern":
			gain += fresh * 15
		case "magpie":
			if len(cards) <= 2 {
				gain += 30
			}
		case "rocket":
			if s.plays == 1 {
				gain *= 2
			}
		case "flower":
			if s.lit == 15 {
				gain += 28
			}
		case "moon":
			if suits&10 == 0 {
				gain *= 2
			}
		case "crown":
			if face {
				gain += 25
			}
		}
	}
	if s.lit == 15 && fresh > 0 {
		gain += 80
	}
	s.plays--
	s.Total += gain
	s.score += gain
	s.Best = max(s.Best, gain)
	if s.score >= jokerTargets[s.Act-1] {
		if s.Act == 3 {
			s.Phase = "won"
			return
		}
		s.Phase = "shop"
		s.coins += 4 + s.plays
		s.stock()
	} else if s.plays == 0 {
		s.Phase = "lost"
	}
}

func (s *jokerRun) apply(m JokerMove) error {
	index := func(i *int) bool { return i != nil && *i >= 0 && *i < len(s.partners) }
	if s.Phase != "shop" && s.Phase != "play" {
		return ErrInvalidState
	}
	tour := s.rules == jokerTourRules
	if (len(m.IDs) > 0 && m.Kind != "play" && m.Kind != "swap") ||
		(m.ID != "" && m.Kind != "buy" && m.Kind != "pickPack") ||
		(m.Replace != nil && (tour || m.Kind != "buy")) ||
		(m.From != nil && m.Kind != "move" && m.Kind != "sell") ||
		(m.To != nil && m.Kind != "move") {
		return ErrInvalidInput
	}
	if tour && m.Kind != "play" && m.Kind != "swap" && m.Kind != "move" {
		return s.tourShop(m)
	}
	switch m.Kind {
	case "play", "swap":
		if s.Phase != "play" || len(m.IDs) == 0 || len(m.IDs) > 5 || m.Kind == "swap" && s.swaps == 0 {
			return ErrInvalidState
		}
		var chosen, remain []int
		for _, c := range s.hand {
			id := "SHCD"[c/13:c/13+1] + jokerRanks[c%13]
			if slices.Contains(m.IDs, id) {
				chosen = append(chosen, c)
			} else {
				remain = append(remain, c)
			}
		}
		n := len(chosen)
		if n != len(m.IDs) || n > len(s.deck) {
			return ErrInvalidInput
		}
		if m.Kind == "swap" {
			s.swaps--
		} else if tour {
			// 下潜 counts the deck before replacement cards are drawn.
			s.playTour(chosen)
		} else {
			s.play(chosen)
		}
		s.hand, s.deck = append(remain, s.deck[:n]...), s.deck[n:]
	case "move":
		if !index(m.From) || !index(m.To) || *m.From == *m.To {
			return ErrInvalidInput
		}
		id := s.partners[*m.From]
		s.partners = slices.Delete(s.partners, *m.From, *m.From+1)
		s.partners = slices.Insert(s.partners, *m.To, id)
	case "buy":
		i := slices.Index(s.offers, m.ID)
		if s.Phase != "shop" || i < 0 {
			return ErrInvalidState
		}
		cost := jokerCosts[slices.Index(jokerPartners, m.ID)]
		if cost > s.coins {
			return ErrInvalidState
		}
		if len(s.partners) < 3 {
			s.partners = append(s.partners, m.ID)
		} else if index(m.Replace) {
			s.partners[*m.Replace] = m.ID
		} else {
			return ErrInvalidInput
		}
		s.coins -= cost
		s.offers = slices.Delete(s.offers, i, i+1)
	case "refresh":
		if s.Phase != "shop" || s.coins < 1 {
			return ErrInvalidState
		}
		s.coins--
		s.refreshes++
		s.stock()
	case "next":
		if s.Phase != "shop" {
			return ErrInvalidState
		}
		s.deal()
	default:
		return ErrInvalidInput
	}
	return nil
}
