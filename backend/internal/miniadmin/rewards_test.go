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
	if _, err = db.Exec("CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT);INSERT INTO users(id) VALUES('u'),('owner')"); err != nil {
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
			if _, err := s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{RequestID: id, Amount: 25}); err != nil {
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

func TestMigratePointsLedgerAndConcurrentDeductions(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT);
		INSERT INTO users VALUES('u','用户'),('owner','管理员');` + rewardSchema + `
		INSERT INTO mini_points_topups(user_id,operator_id,request_id,amount,reason,created,after_point_id)
		VALUES('u','owner','original',25,'',1,0);
		CREATE VIEW mini_points_ledger AS SELECT user_id,NULL AS day,NULL AS theme,amount AS delta,
			created,after_point_id AS point_id,id AS topup_id FROM mini_points_topups;`)
	if err != nil {
		t.Fatal(err)
	}
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	original := PointsAdjustment{RequestID: "original", Amount: 25}
	if result, err := s.AdminPoints(ctx, "owner", "u", &original); err != nil || result.Balance != 25 {
		t.Fatal(result, err)
	}
	results := make(chan error, 2)
	for _, id := range []string{"first", "second"} {
		go func() {
			expected := 25
			_, err := s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{
				RequestID: id, Amount: 20, Operation: "deduct", ExpectedBalance: &expected, Reason: "纠错",
			})
			results <- err
		}()
	}
	first, second := <-results, <-results
	if first != nil {
		first, second = second, first
	}
	if first != nil || !errors.Is(second, ErrInsufficient) {
		t.Fatal(first, second)
	}
	reopened, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	l, err := reopened.AdminPointsLedger(ctx, "owner", "u", "", 0, 20)
	if err != nil || l.Balance != 5 || len(l.Entries) != 2 || l.Entries[0].Delta != -20 ||
		l.Entries[0].OperatorName != "管理员" || l.Entries[1].Balance != 25 {
		t.Fatal(l, err)
	}
}
