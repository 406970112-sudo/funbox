package miniadmin

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestShareRewardsLimitsAndMidnight(t *testing.T) {
	s, ctx := rewardsStore(t), context.Background()
	at := time.Date(2026, 9, 2, 15, 59, 59, 0, time.UTC)
	code, err := s.ShareCode(ctx, "u")
	if err != nil || len(code) != 24 {
		t.Fatal(code, err)
	}
	if next, err := s.ShareCode(ctx, "u"); err != nil || next != code {
		t.Fatal(next, err)
	}
	credit := func(friend string, newAccount bool, now time.Time) {
		t.Helper()
		if err := s.CreditShare(ctx, code, friend, newAccount, now); err != nil {
			t.Fatal(err)
		}
	}
	credit("u", true, at)
	if err := s.CreditShare(ctx, "nonexistent_invite_code_", "owner", false, at); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 23; i++ {
		credit(fmt.Sprintf("new-%d", i), true, at)
		credit(fmt.Sprintf("old-%d", i), false, at)
	}
	credit("new-0", false, at)
	w, err := s.Wallet(ctx, "u", at)
	if err != nil || w.Balance != 2100 || len(w.History) != 30 || w.Signed || w.Days != 0 {
		t.Fatalf("%+v %v", w, err)
	}
	if _, err := s.Sign(ctx, "u", at); err != nil {
		t.Fatal(err)
	}
	next := at.Add(time.Second)
	credit("new-0", false, next)
	credit("fresh", true, next)
	w, err = s.Wallet(ctx, "u", next)
	if err != nil || w.Balance != 2220 || w.History[0].Source != "share-new" || w.History[1].Source != "share-existing" || w.History[2].Source != "" {
		t.Fatalf("%+v %v", w, err)
	}
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	ledger, err := s.AdminPointsLedger(ctx, "owner", "u", "", 0, 10)
	if err != nil || ledger.Entries[0].Balance != 2220 || ledger.Entries[1].Balance != 2120 || ledger.Entries[2].Balance != 2110 {
		t.Fatalf("%+v %v", ledger, err)
	}
}

func TestConcurrentShareFirstAttribution(t *testing.T) {
	s, ctx := rewardsStore(t), context.Background()
	now := time.Now()
	first, err := s.ShareCode(ctx, "u")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.ShareCode(ctx, "owner")
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 40; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code := []string{first, other}[i%2]
			if err := s.CreditShare(ctx, code, "friend", false, now); err != nil {
				t.Error(err)
			}
		}(i)
	}
	wg.Wait()
	var n, total int
	if err := s.db.QueryRow("SELECT COUNT(*),SUM(amount) FROM mini_share_rewards").Scan(&n, &total); err != nil || n != 1 || total != 10 {
		t.Fatal(err, n, total)
	}
}
