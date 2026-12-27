// Package minidays maintains the private mini-program calendar and its reminder
// queue. Dates are civil days, and all wake-ups use China Standard Time.
package minidays

import (
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	ErrInvalid  = errors.New("invalid mini-program calendar input")
	ErrConflict = errors.New("mini-program calendar changed")
	beijing     = time.FixedZone("CST", 8*60*60)
	idPattern   = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
)

const (
	dateTime   = "2006-01-02 15:04"
	maxRecords = 500
)

type Event struct {
	From  string `json:"from"`
	To    string `json:"to"`
	At    string `json:"at"`
	Pin   bool   `json:"pin"`
	Label string `json:"label"`
}

type Record struct {
	ID         string  `json:"id"`
	Type       string  `json:"type"`
	Title      string  `json:"title"`
	Base       string  `json:"base"` // original Gregorian anchor, even for lunar birthdays
	Date       string  `json:"date"` // lower bound for the next occurrence after manual completion
	Lunar      bool    `json:"lunar"`
	Known      bool    `json:"known"`
	LunarBase  string  `json:"lunarBase"`
	SolarBase  string  `json:"solarBase"`
	LunarKnown bool    `json:"lunarKnown"`
	SolarKnown bool    `json:"solarKnown"`
	Repeat     string  `json:"repeat"`
	Time       string  `json:"time"`
	Offsets    []int   `json:"offsets"`
	Milestones []int   `json:"milestones"`
	Relation   string  `json:"relation"`
	Note       string  `json:"note"`
	Period     int     `json:"period"`
	Unit       string  `json:"unit"`
	Done       bool    `json:"done"`
	Pinned     bool    `json:"pinned"`
	History    []Event `json:"history"`
}

func day(value string) time.Time {
	t, _ := time.ParseInLocation(time.DateOnly, value, beijing)
	return t
}

func validDate(s string) bool {
	return s >= "1901-01-01" && s <= "2112-12-31" && !day(s).IsZero()
}

func validList(items []int, smallest, largest, limit int) bool {
	if len(items) > limit {
		return false
	}
	for i, n := range items {
		if n < smallest || n > largest || slices.Contains(items[:i], n) {
			return false
		}
	}
	return true
}

func (r *Record) normalize(today string) error {
	r.Title, r.Note = strings.TrimSpace(r.Title), strings.TrimSpace(r.Note)
	if !idPattern.MatchString(r.ID) || r.Title == "" || utf8.RuneCountInString(r.Title) > 48 ||
		utf8.RuneCountInString(r.Note) > 300 || utf8.RuneCountInString(r.Relation) > 32 ||
		!validDate(r.Base) || r.Base > "2101-02-28" ||
		!validList(r.Offsets, 0, 365, 10) || !validList(r.Milestones, 1, 99999, 32) || len(r.History) > 50 {
		return ErrInvalid
	}
	for _, v := range []string{r.LunarBase, r.SolarBase} {
		if v != "" && (!validDate(v) || v > "2101-02-28") {
			return ErrInvalid
		}
	}
	for _, ev := range r.History {
		if !validDate(ev.At) || !validDate(ev.From) || (ev.To != "" && !validDate(ev.To)) || utf8.RuneCountInString(ev.Label) > 16 {
			return ErrInvalid
		}
	}
	if r.Date == "" {
		r.Date = r.Base
	}
	if !validDate(r.Date) {
		return ErrInvalid
	}
	if r.Unit == "" {
		r.Unit = "day"
	}
	if r.Unit != "day" && r.Unit != "month" {
		return ErrInvalid
	}
	if r.Time == "" {
		r.Time = "09:00"
	}
	if _, err := time.Parse("15:04", r.Time); err != nil || len(r.Time) != 5 {
		return ErrInvalid
	}
	if r.Repeat == "" {
		r.Repeat = "once"
	}
	switch r.Repeat {
	case "once", "year", "month", "quarter", "half":
	default:
		return ErrInvalid
	}
	if r.Lunar && r.Type != "birthday" && r.Type != "love" {
		return ErrInvalid
	}
	switch r.Type {
	case "birthday", "love":
		if r.Repeat != "once" && r.Repeat != "year" {
			return ErrInvalid
		}
		if r.Type == "birthday" && r.Known && r.Base > today {
			return ErrInvalid
		}
	case "up":
		if r.Base > today || r.Repeat != "once" {
			return ErrInvalid
		}
		r.Date = r.Base
	case "life":
		if r.Repeat != "once" || r.Period < 1 || r.Period > 3650 || r.Unit == "month" && r.Period > 120 {
			return ErrInvalid
		}
		base := day(r.Base)
		if r.Unit == "month" {
			next := base.AddDate(0, r.Period, 1-base.Day())
			r.Date = clampDate(next.Year(), next.Month(), base.Day()).Format(time.DateOnly)
		} else {
			r.Date = base.AddDate(0, 0, r.Period).Format(time.DateOnly)
		}
	case "trip", "bill", "id":
	default:
		return ErrInvalid
	}
	if r.Done {
		r.Pinned = false
	}
	if r.Offsets == nil {
		r.Offsets = []int{}
	}
	if r.Milestones == nil {
		r.Milestones = []int{}
	}
	if r.History == nil {
		r.History = []Event{}
	}
	slices.Sort(r.Offsets)
	slices.Reverse(r.Offsets)
	slices.Sort(r.Milestones)
	r.rollForward(today)
	if !validDate(r.Date) {
		return ErrInvalid
	}
	return nil
}

func clampDate(y int, m time.Month, d int) time.Time {
	last := time.Date(y, m+1, 0, 0, 0, 0, 0, beijing)
	return last.AddDate(0, 0, min(last.Day(), d)-last.Day())
}

// Recompute from Base every time. The previous year's fallback for a missing
// leap month, a 29-day month or Feb 29 must never replace the original anchor.
func (r Record) nextAnnual(from string) string {
	from = max(from, r.Base, r.Date)
	base, ref := day(r.Base), day(from)
	year := ref.Year()
	anniversary := func(y int) string { return clampDate(y, base.Month(), base.Day()).Format(time.DateOnly) }
	if r.Lunar {
		_, month, d := lunarDate(base)
		year, _, _ = lunarDate(ref)
		anniversary = func(y int) string { return lunarAnniversary(y, month, d) }
	}
	date := anniversary(year)
	if date < from {
		return anniversary(year + 1)
	}
	return date
}

func (r *Record) rollForward(today string) {
	if !r.Done && r.Repeat == "year" {
		r.Date = r.nextAnnual(today)
	}
}

type alarm struct {
	when time.Time
	date string
	lead int
}

// Only the next wake-up is indexed in SQLite. Each offset is evaluated
// independently so a December reminder for a January event still fires.
func (r Record) nextAlarm(from time.Time) alarm {
	var first alarm
	if r.Done {
		return first
	}
	start := from.In(beijing)
	date := start.Format(time.DateOnly)
	if r.Time < start.Format("15:04") {
		date = start.AddDate(0, 0, 1).Format(time.DateOnly)
	}
	add := func(target string, lead int) {
		at, _ := time.ParseInLocation(dateTime, target+" "+r.Time, beijing)
		at = at.AddDate(0, 0, -lead)
		// Long lead times can coincide with another year's same-day
		// alarm. In that case prefer the closer birthday.
		if at.Before(start) || !first.when.IsZero() && (at.After(first.when) || at.Equal(first.when) && lead >= first.lead) {
			return
		}
		first = alarm{when: at, date: target, lead: lead}
	}
	if r.Type == "up" {
		for _, n := range r.Milestones {
			add(day(r.Base).AddDate(0, 0, n).Format(time.DateOnly), 0)
		}
	} else {
		for _, n := range r.Offsets {
			target := r.Date
			if r.Repeat == "year" {
				target = r.nextAnnual(day(date).AddDate(0, 0, n).Format(time.DateOnly))
			}
			add(target, n)
		}
	}
	return first
}

func (a alarm) unix() int64 {
	if a.when.IsZero() {
		return 0
	}
	return a.when.Unix()
}
