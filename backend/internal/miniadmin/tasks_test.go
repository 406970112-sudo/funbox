package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/pointtasks"
)

func taskGames(t *testing.T, s *Store, now time.Time, games ...string) {
	t.Helper()
	tx, err := s.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for i, game := range games {
		at := now.Add(time.Duration(i+1-len(games)) * time.Minute)
		if err = pointtasks.Record(context.Background(), tx, game, at.String(), at.Add(-time.Minute).UnixMilli(), at.UnixMilli(), []string{"u:u", "u:other"}); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func TestTaskWeekAndSigning(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	now := time.Date(2026, 2, 16, 15, 59, 59, 0, time.UTC) // Monday, 23:59:59 Beijing
	for i := 1; i <= 7; i++ {
		taskGames(t, s, now, "gomoku", "xiangqi", "gomoku")
		w, err := s.Wallet(ctx, "u", now)
		if err != nil {
			t.Fatal(err)
		}
		p := w.Tasks
		want := 20
		if i == 3 || i == 5 {
			want += 20
		}
		if p.Week != "2026-02-16" || p.ResetIn != 1 || p.Days != i || p.Pending != want || p.DailyClaimed != 0 || !p.Items[2].Claimable || len(p.Batch) < 2 || !slices.Equal(p.Batch[:2], []string{"first", "three"}) {
			t.Fatal(p)
		}
		gain, err := s.ClaimTasks(ctx, "u", p.Day, p.Batch, now)
		if err != nil || gain != want {
			t.Fatal(gain, err)
		}
		if gain, err = s.ClaimTasks(ctx, "u", p.Day, p.Batch, now); err != nil || gain != 0 {
			t.Fatal(gain, err)
		}
		if _, err = s.ClaimTasks(ctx, "u", p.Day, []string{"variety"}, now); !errors.Is(err, ErrTaskLocked) {
			t.Fatal(err)
		}
		if _, err = s.ClaimTasks(ctx, "u", p.Day, []string{"first"}, now.Add(time.Second)); !errors.Is(err, ErrStaleTask) {
			t.Fatal(err)
		}
		sign, err := s.Sign(ctx, "u", now)
		wantSign := 10
		if i == 7 {
			wantSign = 30
		}
		if err != nil || sign != wantSign {
			t.Fatal(sign, err)
		}
		now = now.Add(24 * time.Hour)
	}
	end := now.Add(-24 * time.Hour)
	w, err := s.Wallet(ctx, "u", end)
	if err != nil || w.Tasks.WeekClaimed != 180 || w.Tasks.DailyClaimed != 20 || w.Balance != 270 || w.Days != 7 || !w.Signed || len(w.History) != 23 {
		t.Fatal(w, err)
	}
	w, err = s.Wallet(ctx, "u", end.Add(time.Second))
	if err != nil || w.Tasks.Days != 0 || w.Tasks.Pending != 0 || w.Tasks.WeekClaimed != 0 || w.Tasks.Week != "2026-02-23" || w.Balance != 270 || w.Days != 0 {
		t.Fatal(w, err)
	}
}

func TestTaskBatchRejectAndRace(t *testing.T) {
	// Use independent connections to the same file. A single :memory:
	// connection would serialize all calls before SQLite sees the race.
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "claims.db")+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(8)
	if _, err = db.Exec(`PRAGMA journal_mode=WAL; CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT);
		INSERT INTO users(id) VALUES('u'),('owner')`); err != nil {
		t.Fatal(err)
	}
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	now := time.Date(2026, 2, 19, 10, 0, 0, 0, beijing)
	day := now.Format(time.DateOnly)
	taskGames(t, s, now, "gomoku", "xiangqi", "holdem")
	for _, ids := range [][]string{nil, {"first", "invalid"}, {"first", "first"}, {"first", "week3"}, {"first", "three", "variety"}} {
		if n, err := s.ClaimTasks(ctx, "u", day, ids, now); err == nil || n != 0 {
			t.Fatal(ids, n, err)
		}
	}
	if n, err := s.ClaimTasks(ctx, "owner", day, []string{"first"}, now); !errors.Is(err, ErrTaskLocked) || n != 0 {
		t.Fatal(n, err)
	}
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 0 || w.Tasks.Pending != 20 {
		t.Fatal(w, err)
	}
	var credited atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 60; i++ {
		wg.Add(1)
		go func(ids []string) {
			defer wg.Done()
			n, err := s.ClaimTasks(ctx, "u", day, ids, now)
			if err != nil && !errors.Is(err, ErrTaskLocked) {
				t.Error(err)
			}
			credited.Add(int32(n))
		}([][]string{{"variety"}, {"three"}, {"first"}, {"first", "three"}}[i%4])
	}
	wg.Wait()
	if db.Stats().OpenConnections < 2 {
		t.Fatal("expected concurrent SQLite connections")
	}
	w, err = s.Wallet(ctx, "u", now)
	if err != nil || credited.Load() != 20 || w.Tasks.Pending != 0 || len(w.History) != 2 || w.Balance != 20 || w.Days != 0 || w.Signed || w.Reward != 10 {
		t.Fatal(w, credited.Load(), err)
	}
}

func TestTaskLedgerOrderingAndRedemption(t *testing.T) {
	s := rewardsStore(t)
	ctx, now := context.Background(), time.Date(2026, 2, 18, 12, 0, 0, 0, beijing)
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	taskGames(t, s, now, "gomoku", "xiangqi", "holdem")
	if _, err := s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{Amount: 5, RequestID: "top"}); err != nil {
		t.Fatal(err)
	}
	claim := func(id string) {
		t.Helper()
		if n, err := s.ClaimTasks(ctx, "u", now.In(beijing).Format(time.DateOnly), []string{id}, now); err != nil || n != 10 {
			t.Fatal(n, err)
		}
	}
	claim("variety")
	if _, err := s.db.Exec("INSERT INTO mini_add_guide(user_id,created,after_point_id,after_topup_id) VALUES('u',?,0,1)", now.Unix()); err != nil {
		t.Fatal(err)
	}
	claim("first")
	if err := s.Redeem(ctx, "u", "role-giyu", now); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 485 || len(w.Owned) != 1 || w.History[2].TaskLabel != "每日任务 · 首局热身" || w.History[4].TaskLabel != "每日任务 · 换个玩法" {
		t.Fatal(w, err)
	}
	l, err := s.AdminPointsLedger(ctx, "owner", "u", "", 0, 10)
	if err != nil || len(l.Entries) != 6 {
		t.Fatal(l, err)
	}
	for i, source := range []string{"sign", "redeem", "task", "add-guide", "task", "admin"} {
		e := l.Entries[i]
		if e.Source != source || e.Balance != []int{485, 475, 525, 515, 15, 5}[i] || e.TaskLabel != w.History[i].TaskLabel {
			t.Fatal(e)
		}
	}
	l, err = s.AdminPointsLedger(ctx, "owner", "u", "admin", 0, 10)
	if err != nil || len(l.Entries) != 1 || l.Entries[0].Delta != 5 {
		t.Fatal(l, err)
	}
}
