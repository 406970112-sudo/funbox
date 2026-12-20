package score

import (
	"slices"
	"strings"
)

const (
	holdemRanks = "23456789TJQKA"
	holdemSuits = "shdc"
)

var holdemKinds = [...]string{"高牌", "一对", "两对", "三条", "顺子", "同花", "葫芦", "四条", "同花顺"}

// The first value is the category. Remaining values in descending
// significance include every kicker, never suit or presentation order.
func holdemFive(cards [5]string) [6]int {
	var counts [15]int
	flush := true
	for _, card := range cards {
		counts[2+strings.IndexByte(holdemRanks, card[0])]++
		flush = flush && card[1] == cards[0][1]
	}
	var ranks [6]int
	pos := 1
	for count := 4; count >= 1; count-- {
		for rank := 14; rank >= 2; rank-- {
			if counts[rank] == count {
				ranks[pos] = rank
				pos++
			}
		}
	}
	switch counts[ranks[1]] {
	case 4:
		ranks[0] = 7
	case 3:
		ranks[0] = 3
		if counts[ranks[2]] == 2 {
			ranks[0] = 6
		}
	case 2:
		ranks[0] = 1
		if counts[ranks[2]] == 2 {
			ranks[0] = 2
		}
	default:
		high := ranks[1]
		if ranks == [6]int{0, 14, 5, 4, 3, 2} {
			high = 5
		}
		if high-ranks[5] == 4 || high == 5 {
			if flush {
				return [6]int{8, high}
			}
			return [6]int{4, high}
		}
		if flush {
			ranks[0] = 5
		}
	}
	return ranks
}

// Enumerating in board-first order also picks a stable highlight when
// multiple combinations tie (e.g. both players play the board).
func (p *HoldemPlayer) evaluate(board []string) {
	cards := append(slices.Clone(board), p.Hole...)
	n := len(cards)
	for a := 0; a < n-4; a++ {
		for b := a + 1; b < n-3; b++ {
			for c := b + 1; c < n-2; c++ {
				for d := c + 1; d < n-1; d++ {
					for e := d + 1; e < n; e++ {
						five := [5]string{cards[a], cards[b], cards[c], cards[d], cards[e]}
						rank := holdemFive(five)
						if slices.Compare(rank[:], p.Rank) > 0 {
							p.Rank = rank[:]
							p.Best = five[:]
							p.Kind = holdemKinds[rank[0]]
							if rank[0] == 8 && rank[1] == 14 {
								p.Kind = "皇家同花顺"
							}
						}
					}
				}
			}
		}
	}
}
