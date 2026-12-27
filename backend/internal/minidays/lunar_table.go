package minidays

import (
	"strconv"
	"sync"
	"time"

	"github.com/6tail/lunar-go/calendar"
)

type lunarMonth struct {
	number int // negative for leap months
	days   int
	start  time.Time
}

func monthsInYear(y int) []lunarMonth {
	list := calendar.NewLunarYear(y).GetMonthsInYear()
	months := make([]lunarMonth, 0, list.Len())
	for cur := list.Front(); cur != nil; cur = cur.Next() {
		m := cur.Value.(*calendar.LunarMonth)
		start := calendar.NewSolarFromJulianDay(m.GetFirstJulianDay())
		months = append(months, lunarMonth{m.GetMonth(), m.GetDayCount(), day(start.ToYmd())})
	}
	return months
}

// lunar-go caches a single year. Reusing the same month boundaries as the
// picker avoids recalculating the birth year for every delivery and offset.
const firstYear, lastYear = 1900, 2116

var lunarYears = sync.OnceValue(func() map[int][]lunarMonth {
	years := make(map[int][]lunarMonth, lastYear-firstYear+1)
	for y := firstYear; y <= lastYear; y++ {
		years[y] = monthsInYear(y)
	}
	return years
})

func months(y int) []lunarMonth {
	if list := lunarYears()[y]; list != nil {
		return list
	}
	return monthsInYear(y)
}

// LunarTable supplies the picker and previews with the same calendar as the
// scheduler. Each row is New Year's Day, the month repeated (0 if none),
// then a flag per month in chronological order (0 = 29 days, 1 = 30).
// The extra years cover early January, a manually advanced occurrence, and
// the three-year previews on the last selectable year.
var LunarTable = sync.OnceValue(func() []string {
	rows := make([]string, 0, lastYear-firstYear+1)
	for y := firstYear; y <= lastYear; y++ {
		list := months(y)
		lengths := make([]byte, 0, len(list))
		leap := 0
		for _, m := range list {
			if m.number < 0 {
				leap = -m.number
			}
			lengths = append(lengths, byte('0'+m.days-29))
		}
		start := list[0].start.Format(time.DateOnly)
		rows = append(rows, start+"|"+strconv.Itoa(leap)+"|"+string(lengths))
	}
	return rows
})

func lunarDate(date time.Time) (year, month, d int) {
	year = date.Year()
	list := months(year)
	if date.Before(list[0].start) {
		year--
		list = months(year)
	}
	i := len(list) - 1
	for i > 0 && date.Before(list[i].start) {
		i--
	}
	return year, list[i].number, 1 + int(date.Sub(list[i].start)/(24*time.Hour))
}

func lunarAnniversary(year, month, d int) string {
	var matching lunarMonth
	for _, m := range months(year) {
		if m.number == month {
			matching = m
			break
		}
		// If this year lacks the requested leap month, use its ordinary
		// counterpart. A matching leap month, if present, comes later.
		if month < 0 && m.number == -month {
			matching = m
		}
	}
	return matching.start.AddDate(0, 0, min(d, matching.days)-1).Format(time.DateOnly)
}
