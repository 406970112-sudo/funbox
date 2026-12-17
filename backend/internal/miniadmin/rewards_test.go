package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"sync"
	"testing"
	"time"
)

func rewardsStore(t *testing.T) *Store {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('u'),('owner')"); err != nil {
		t.Fatal(err)
	}
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestDailyRewards(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	now := time.Date(2026, 2, 20, 15, 59, 0, 0, time.UTC)
	var wg sync.WaitGroup
	for i := 0; i < 15; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.Sign(ctx, "u", now); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	for i := 0; i < 6; i++ {
		if _, err := s.Sign(ctx, "u", now.Add(time.Minute+time.Duration(i)*48*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	check := func(at time.Time, balance, days int, signed bool) {
		w, err := s.Wallet(ctx, "u", at)
		if err != nil || w.Balance != balance || w.Days != days || w.Signed != signed {
			t.Fatal(w, err)
		}
	}
	now = now.Add(10*24*time.Hour + time.Minute)
	check(now, 90, 7, true)
	if err := s.Redeem(ctx, "u", "role-unknown", now); !errors.Is(err, ErrThemeInvalid) {
		t.Fatal(err)
	}
	if err := s.Redeem(ctx, "u", "role-tanjiro", now); err != nil {
		t.Fatal(err)
	}
	if err := s.Redeem(ctx, "u", "role-giyu", now); !errors.Is(err, ErrInsufficient) {
		t.Fatal(err)
	}
	now = now.Add(24 * time.Hour)
	check(now, 40, 0, false)
	if _, err := s.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	check(now, 50, 1, true)
}

func TestConcurrentTopUpsPreserveSignProgress(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	for day := 6; day > 0; day-- {
		if _, err := s.Sign(ctx, "u", now.AddDate(0, 0, -day)); err != nil {
			t.Fatal(err)
		}
	}
	var wg sync.WaitGroup
	for _, id := range []string{"a", "b", "a", "b"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.AdminPoints(ctx, "owner", "u", &TopUpRequest{RequestID: id, Amount: 25}); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 110 || w.Days != 6 || w.Reward != 30 || w.Signed ||
		len(w.History) != 8 || w.History[0].Source != "admin" || w.History[1].Source != "admin" {
		t.Fatal(w, err)
	}
	if gain, err := s.Sign(ctx, "u", now); err != nil || gain != 30 {
		t.Fatal(gain, err)
	}
}
