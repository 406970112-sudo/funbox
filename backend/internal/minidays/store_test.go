package minidays

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func openCalendar(t *testing.T, path string) *Store {
	t.Helper()
	s, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func permitCalendar(context.Context, string) (bool, error) { return true, nil }

func TestMiniDaysCalendarChangesAndPreview(t *testing.T) {
	ctx := context.Background()
	s := openCalendar(t, filepath.Join(t.TempDir(), "days.db"))
	now := day("2027-01-01")
	current, err := s.Read(ctx, "alice", now)
	if err != nil || current.Revision != 0 || current.Records == nil || current.Notices == nil {
		t.Fatal(current, err)
	}
	records := []Record{
		{ID: "elapsed", Type: "up", Title: "已过天数", Base: "2026-01-01"},
		{ID: "old", Type: "trip", Title: "已逾期", Base: "2026-12-31"},
		{ID: "birthday", Type: "birthday", Title: "家人生日", Base: "1970-04-11", Lunar: true, Known: true, Repeat: "year"},
		{ID: "trip", Type: "trip", Title: " 旅程 ", Base: "2027-02-01"},
	}
	for _, c := range []Change{
		{Records: records},
		{Revision: &current.Revision},
		{Revision: &current.Revision, Records: records, DeleteID: "old"},
		{Revision: &current.Revision, Records: []Record{records[0], records[0]}},
		{Revision: &current.Revision, DeleteID: "missing"},
	} {
		if _, err = s.Apply(ctx, "alice", c, now); !errors.Is(err, ErrInvalid) {
			t.Fatal(c, err)
		}
	}
	rep, err := s.Apply(ctx, "alice", Change{Revision: &current.Revision, Records: records}, now)
	if err != nil || rep.Revision != 1 || len(rep.Records) != 4 || rep.Records[2].Date != "2027-04-12" {
		t.Fatal(rep, err)
	}
	if _, err = s.Apply(ctx, "alice", Change{Revision: &current.Revision, Records: []Record{}}, now); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	preview, err := s.Preview(ctx, "alice", now)
	if err != nil || len(preview) != 1 || preview[0].Title != "旅程" {
		t.Fatal(preview, err)
	}
	birthday := rep.Records[2]
	birthday.Pinned = true
	rep, err = s.Apply(ctx, "alice", Change{Revision: &rep.Revision, Record: &birthday}, now)
	if err != nil || rep.Revision != 2 || len(rep.Records) != 4 {
		t.Fatal(rep, err)
	}
	preview, err = s.Preview(ctx, "alice", day("2028-01-01"))
	if err != nil || len(preview) != 1 || preview[0].Date != "2028-03-31" || !preview[0].Pinned {
		t.Fatal(preview, err)
	}
	other, err := s.Read(ctx, "bob", now)
	if err != nil || other.Revision != 0 || len(other.Records) != 0 {
		t.Fatal(other, err)
	}
	if _, err = s.Apply(ctx, "bob", Change{Revision: &other.Revision, DeleteID: birthday.ID}, now); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	rep, err = s.Apply(ctx, "alice", Change{Revision: &rep.Revision, DeleteID: birthday.ID}, now)
	if err != nil || rep.Revision != 3 || len(rep.Records) != 3 {
		t.Fatal(rep, err)
	}
}

func TestMiniDaysLunarRemindersWithoutOpeningApp(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "days.db")
	creator := openCalendar(t, path)
	r := Record{ID: "a", Type: "birthday", Title: "妈妈生日", Base: "1970-04-11", Lunar: true, LunarBase: "1970-04-11", SolarBase: "1970-01-01", Known: true, Repeat: "year", Offsets: []int{7, 0}, Time: "08:35"}
	revision := int64(0)
	now := day("2026-12-01")
	snapshot, err := creator.Apply(ctx, "alice", Change{Revision: &revision, Record: &r}, now)
	if err != nil || snapshot.Records[0].Date != "2027-04-12" {
		t.Fatal(snapshot, err)
	}
	if err := creator.Close(); err != nil {
		t.Fatal(err)
	}
	s := openCalendar(t, path)
	other := openCalendar(t, path)
	var delivered atomic.Int32
	send := func(_ context.Context, owner string, n Notice) error {
		if n.ID == "" || n.RecordID != "a" || n.Title != r.Title || owner != "alice" {
			t.Error(owner, n)
		}
		delivered.Add(1)
		return nil
	}
	for i, target := range []struct{ alarm, event string }{
		{"2027-04-05", "2027-04-12"}, {"2027-04-12", "2027-04-12"},
		{"2028-03-24", "2028-03-31"}, {"2028-03-31", "2028-03-31"},
		{"2029-04-12", "2029-04-19"}, {"2029-04-19", "2029-04-19"},
	} {
		now = day(target.alarm).Add(8*time.Hour + 35*time.Minute).UTC()
		if err := s.Tick(ctx, now.Add(-time.Second), permitCalendar, send); err != nil || delivered.Load() != int32(i) {
			t.Fatal(err, delivered.Load())
		}
		var group sync.WaitGroup
		for _, server := range []*Store{s, other} {
			group.Add(1)
			go func() {
				defer group.Done()
				if err := server.Tick(ctx, now, permitCalendar, send); err != nil {
					t.Error(err)
				}
			}()
		}
		group.Wait()
		if err := s.Tick(ctx, now, permitCalendar, send); err != nil || delivered.Load() != int32(i+1) {
			t.Fatal(err, delivered.Load())
		}
		snap, err := s.Read(ctx, "alice", now)
		if err != nil || len(snap.Notices) != i+1 || snap.Records[0].Date != target.event || snap.Records[0].Base != r.Base {
			t.Fatal(snap, err)
		}
		n := snap.Notices[0]
		if n.At != target.alarm+" 08:35" || n.Date != target.event || n.Read {
			t.Fatal(n)
		}
	}
	snap, _ := s.Read(ctx, "alice", now)
	ids := []string{snap.Notices[0].ID}
	if err = s.MarkRead(ctx, "bob", ids); err != nil {
		t.Fatal(err)
	}
	if snap, err = s.Read(ctx, "alice", now); err != nil || snap.Notices[0].Read {
		t.Fatal(snap, err)
	}
	if err = s.MarkRead(ctx, "alice", ids); err != nil {
		t.Fatal(err)
	}
	if snap, err = s.Read(ctx, "alice", now); err != nil || !snap.Notices[0].Read || snap.Revision != 1 {
		t.Fatal(snap, err)
	}
	if snap, err = s.Apply(ctx, "alice", Change{Revision: &snap.Revision, DeleteID: "a"}, now); err != nil || len(snap.Notices) != 0 {
		t.Fatal(snap, err)
	}
}

func TestMiniDaysReminderRetriesAndStaleAlarms(t *testing.T) {
	ctx := context.Background()
	s := openCalendar(t, filepath.Join(t.TempDir(), "days.db"))
	r := Record{ID: "a", Type: "birthday", Title: "新年", Base: "2000-01-01", Repeat: "year", Time: "00:01", Offsets: []int{1, 0}}
	revision := int64(0)
	now := day("2026-01-01")
	if _, err := s.Apply(ctx, "alice", Change{Revision: &revision, Record: &r}, now); err != nil {
		t.Fatal(err)
	}
	delivered := 0
	send := func(context.Context, string, Notice) error { delivered++; return errors.New("retryable rejection") }
	check := func(at time.Time, active bool, calls, count int) {
		t.Helper()
		allow := func(context.Context, string) (bool, error) { return active, nil }
		if err := s.Tick(ctx, at, allow, send); err != nil {
			t.Fatal(err)
		}
		snap, err := s.Read(ctx, "alice", at)
		if err != nil || len(snap.Notices) != count || delivered != calls {
			t.Fatal(snap, err, delivered)
		}
	}
	check(now.Add(2*time.Hour), true, 0, 0)                // stale
	check(day("2026-12-31").Add(time.Minute), false, 0, 0) // feature off
	now = day("2027-01-01").Add(time.Minute)
	check(now, true, 1, 1)
	check(now, true, 1, 1)
	check(now.Add(time.Minute), true, 2, 1)
	check(now.Add(2*time.Minute), true, 2, 1)
	check(now.Add(3*time.Minute), true, 3, 1)
	check(now.Add(4*time.Minute), true, 3, 1)
	now = day("2028-01-01").Add(15 * time.Minute)
	check(now, true, 4, 2) // short outage, no replay of the December alarm
	r.Offsets = nil
	revision = 1
	if _, err := s.Apply(ctx, "alice", Change{Revision: &revision, Record: &r}, now); err != nil {
		t.Fatal(err)
	}
	check(now.Add(time.Minute), true, 4, 2)
	check(day("2029-01-01").Add(time.Minute), true, 4, 2)
}

func TestMiniDaysEditingDuringDeliveryCancelsRetry(t *testing.T) {
	ctx := context.Background()
	s := openCalendar(t, filepath.Join(t.TempDir(), "days.db"))
	revision := int64(0)
	r := Record{ID: "a", Type: "birthday", Title: "新年", Base: "2000-01-01", Repeat: "year", Time: "00:01", Offsets: []int{365, 0}}
	now := day("2026-01-01").Add(time.Minute)
	snap, err := s.Apply(ctx, "alice", Change{Revision: &revision, Record: &r}, now)
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	send := func(ctx context.Context, owner string, n Notice) error {
		calls++
		if n.Date != "2026-01-01" {
			t.Fatal(n)
		}
		r.Offsets = []int{}
		if _, err := s.Apply(ctx, owner, Change{Revision: &snap.Revision, Record: &r}, now); err != nil {
			t.Fatal(err)
		}
		return errors.New("rejected")
	}
	for _, at := range []time.Time{now, now.Add(time.Minute)} {
		if err := s.Tick(ctx, at, permitCalendar, send); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 1 {
		t.Fatalf("got %d deliveries, expected 1", calls)
	}
}

func TestMiniDaysRunDeliversCurrentMinuteAndStops(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s := openCalendar(t, filepath.Join(t.TempDir(), "days.db"))
	received := make(chan Notice, 1)
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.Run(ctx, permitCalendar, func(ctx context.Context, _ string, n Notice) error {
			select {
			case received <- n:
			case <-ctx.Done():
			}
			return nil
		})
	}()
	now := time.Now().In(beijing)
	revision := int64(0)
	r := Record{ID: "a", Type: "trip", Title: "出发", Base: now.Format(time.DateOnly), Time: now.Format("15:04"), Offsets: []int{0}}
	if _, err := s.Apply(ctx, "alice", Change{Revision: &revision, Record: &r}, now); err != nil {
		t.Fatal(err)
	}
	select {
	case n := <-received:
		if n.At != now.Format(dateTime) {
			t.Fatal(n)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("scheduler did not deliver after edit")
	}
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("scheduler did not shut down")
	}
}
