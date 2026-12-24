package score

import "math"

const (
	betClassic = "classic"
	betTiered  = "tiered"
)

// Level is always the blind price. Every four blind levels add ten seen points.
var seenOffsets = [...]int{0, 2, 5, 8}

// floorTier also handles caps between two legal seen prices.
func floorTier(price int) float64 {
	i := len(seenOffsets) - 1
	for i > 0 && seenOffsets[i] > price%10 {
		i--
	}
	return float64(price/10*4 + i)
}

func (r *battleRoom) maxBlind() float64 {
	if r.BetRule == betTiered {
		return floorTier(r.Cap)
	}
	if r.Match != nil {
		return float64(r.Cap / 2)
	}
	return float64(r.Cap) / 2
}

func (r *battleRoom) betCost(level float64, seen bool) float64 {
	if !seen {
		return level
	}
	if r.BetRule == betTiered {
		n := int(level)
		return float64(n/4*10 + seenOffsets[n%4])
	}
	return level * 2
}

// A raise quotes the actor's total for this turn. Only a cap may be rounded
// down to a tier, never a player's quoted amount.
func (r *battleRoom) raiseLevel(price float64, seen bool) (float64, bool) {
	if !(price > 0 && price <= float64(r.Cap)) {
		return 0, false
	}
	level := price
	if r.BetRule == betTiered {
		if math.Trunc(price) != price {
			return 0, false
		}
		if seen {
			level = floorTier(int(price))
			if r.betCost(level, true) != price {
				return 0, false
			}
		}
	} else {
		if seen {
			level /= 2
		}
		if math.Trunc(level*2) != level*2 {
			return 0, false
		}
	}
	return level, level > r.Hand.Level && level <= r.maxBlind()
}
