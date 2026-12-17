package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestDailyRewards(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('u')"); err != nil {
		t.Fatal(err)
	}
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	now := time.Date(2026, 2, 20, 15, 59, 0, 0, time.UTC)
	var wg sync.WaitGroup
	for i := 0; i < 15; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.Sign(ctx, "u", now); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	for i := 0; i < 6; i++ {
		if err = s.Sign(ctx, "u", now.Add(time.Minute+time.Duration(i)*48*time.Hour)); err != nil {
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
	if err = s.Redeem(ctx, "u", "role-unknown", now); !errors.Is(err, ErrThemeInvalid) {
		t.Fatal(err)
	}
	if err = s.Redeem(ctx, "u", "role-tanjiro", now); err != nil {
		t.Fatal(err)
	}
	if err = s.Redeem(ctx, "u", "role-giyu", now); !errors.Is(err, ErrInsufficient) {
		t.Fatal(err)
	}
	now = now.Add(24 * time.Hour)
	check(now, 40, 0, false)
	if err = s.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	check(now, 50, 1, true)
}
