package minidays

import (
	"strings"
	"testing"
	"time"
)

func TestMiniDaysAnnualCalendar(t *testing.T) {
	for _, tc := range []struct {
		lunar            bool
		base, from, want string
	}{
		// 三月初六
		{true, "1970-04-11", "2027-01-01", "2027-04-12"},
		{true, "1970-04-11", "2027-04-12", "2027-04-12"},
		{true, "1970-04-11", "2027-04-13", "2028-03-31"},
		{true, "1970-04-11", "2028-04-01", "2029-04-19"},
		// 腊月初一 may occur twice in the same Gregorian year.
		{true, "2027-01-08", "2027-01-09", "2027-12-28"},
		{true, "2027-01-08", "2027-12-29", "2029-01-15"},
		// 闰六月初一 falls back to regular June.
		{true, "2025-07-25", "2026-01-01", "2026-07-14"},
		{true, "2025-07-25", "2025-01-01", "2025-07-25"},
		// 正月三十 clamps in a short month and is restored later.
		{true, "2027-03-07", "2030-01-01", "2030-03-03"},
		{true, "2027-03-07", "2032-01-01", "2032-03-11"},
		{false, "2000-02-29", "2027-01-01", "2027-02-28"},
		{false, "2000-02-29", "2027-03-01", "2028-02-29"},
		{false, "1970-04-11", "2027-01-01", "2027-04-11"},
	} {
		r := Record{Base: tc.base, Lunar: tc.lunar}
		if got := r.nextAnnual(tc.from); got != tc.want {
			t.Errorf("base %s lunar=%t on %s: got %s, want %s", tc.base, tc.lunar, tc.from, got, tc.want)
		}
	}
}

func TestMiniDaysLunarTable(t *testing.T) {
	rows := LunarTable()
	if len(rows) != 217 {
		t.Fatal(len(rows))
	}
	var previousEnd time.Time
	for i, row := range rows {
		fields := strings.Split(row, "|")
		year := 1900 + i
		if len(fields) != 3 || day(fields[0]).Year() != year || len(fields[2]) < 12 || len(fields[2]) > 13 {
			t.Fatalf("bad row for %d: %q", year, row)
		}
		for _, m := range months(year) {
			if !previousEnd.IsZero() && !previousEnd.Equal(m.start) {
				t.Fatalf("lunar month gap at %v", m)
			}
			previousEnd = m.start.AddDate(0, 0, m.days)
			if got := lunarAnniversary(year, m.number, m.days); got != previousEnd.AddDate(0, 0, -1).Format(time.DateOnly) {
				t.Fatalf("lunar month end at %v: %s", m, got)
			}
		}
	}
}

func TestMiniDaysReminderSchedule(t *testing.T) {
	r := Record{ID: "abc", Type: "birthday", Title: "生日", Base: "1992-01-01", Repeat: "year", Time: "08:30", Offsets: []int{0, 7}}
	if err := r.normalize("2026-01-02"); err != nil {
		t.Fatal(err)
	}
	if r.Date != "2027-01-01" || r.Offsets[0] != 7 {
		t.Fatal(r)
	}
	first := r.nextAlarm(day("2026-01-02"))
	if first.when.UTC().Format(dateTime) != "2026-12-25 00:30" || first.date != "2027-01-01" || first.lead != 7 {
		t.Fatal(first)
	}
	onDay := r.nextAlarm(first.when.Add(time.Minute))
	if stamp(onDay.unix()) != "2027-01-01 08:30" {
		t.Fatal(onDay)
	}
	// Explicit completion in the app can advance a year in advance.
	r.Date = "2028-01-01"
	if a := r.nextAlarm(day("2026-06-01")); stamp(a.unix()) != "2027-12-25 08:30" {
		t.Fatal(a)
	}
	r.Done = true
	if a := r.nextAlarm(day("2026-06-01")); a.unix() != 0 {
		t.Fatal(a)
	}

	r = Record{ID: "life", Type: "life", Title: "眼药水", Base: "2027-01-31", Period: 1, Unit: "month", Offsets: []int{1}}
	if err := r.normalize("2027-01-31"); err != nil || r.Date != "2027-02-28" {
		t.Fatal(r, err)
	}
	r = Record{ID: "up", Type: "up", Title: "坚持", Base: "2027-01-31", Milestones: []int{100, 1}}
	if err := r.normalize("2027-01-31"); err != nil {
		t.Fatal(err)
	}
	if a := r.nextAlarm(day("2027-02-02")); stamp(a.unix()) != "2027-05-11 09:00" {
		t.Fatal(a)
	}
}

func TestMiniDaysRejectInvalidRecord(t *testing.T) {
	for _, invalid := range []func(*Record){
		func(r *Record) { r.ID = "user/1" },
		func(r *Record) { r.Title = " " },
		func(r *Record) { r.Title = strings.Repeat("爱", 49) },
		func(r *Record) { r.Base = "2026-02-29" },
		func(r *Record) { r.Known = true; r.Base = "2099-01-01" },
		func(r *Record) { r.SolarBase = "invalid" },
		func(r *Record) { r.Repeat = "quarter" },
		func(r *Record) { r.Type = "invalid" },
		func(r *Record) { r.History = []Event{{From: "bad"}} },
		func(r *Record) { r.Offsets = []int{7, 7} },
		func(r *Record) { r.Offsets = []int{-1} },
		func(r *Record) { r.Time = "24:00" },
		func(r *Record) { r.Type = "life"; r.Period = 121; r.Unit = "month" },
		func(r *Record) { r.Type = "up"; r.Milestones = []int{0} },
	} {
		r := Record{ID: "a", Title: "test", Type: "birthday", Base: "2000-01-01"}
		invalid(&r)
		if err := r.normalize("2026-01-01"); err != ErrInvalid {
			t.Errorf("accepted invalid record: %+v", r)
		}
	}
}
