package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestBatchCreditsOnceAcrossRetriesAndOperators(t *testing.T) {
	// Exercise SQLite writer contention, not just the single-connection pool.
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "batches.db")+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(4)
	if _, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT, role TEXT DEFAULT 'normal');
		INSERT INTO users(id) VALUES('u'),('owner')`); err != nil {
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
	if _, err := s.db.Exec(`INSERT INTO users(id,role) VALUES('other','vip'),('v','svip')`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.UpdateGrant(ctx, "owner", "other", []string{UsersPoints}); err != nil {
		t.Fatal(err)
	}
	p, err := s.PreviewPointsBatch(ctx, "owner", 88, "")
	if err != nil || p.Total != 3 || p.ByRole["vip"] != 1 || p.Previous != nil {
		t.Fatal(p, err)
	}
	req := PointsBatchRequest{RequestID: "retry", Amount: 88, Reason: "  春节福利 ", ExpectedTotal: p.Total, ExpectedDay: p.Day}
	if _, err := s.CreditPointsBatch(ctx, "u", req); !errors.Is(err, ErrPermissionInvalid) {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			got, err := s.CreditPointsBatch(ctx, "owner", req)
			if err != nil || got.ID != 1 || got.Total != 3 || got.Reason != "春节福利" {
				t.Errorf("%+v %v", got, err)
			}
		}()
	}
	wg.Wait()
	changed := req
	changed.Amount++
	if _, err = s.CreditPointsBatch(ctx, "owner", changed); !errors.Is(err, ErrTopUpConflict) {
		t.Fatal(err)
	}
	if _, err = s.CreditPointsBatch(ctx, "other", req); !errors.Is(err, ErrTopUpConflict) {
		t.Fatal(err)
	}
	prev, err := s.PreviewPointsBatch(ctx, "other", 88, req.RequestID)
	if err != nil || prev.Previous == nil || prev.Previous.ID != 1 || prev.Receipt != nil {
		t.Fatal(prev, err)
	}
	repeat := req
	repeat.RequestID = "different"
	if _, err = s.CreditPointsBatch(ctx, "other", repeat); !errors.Is(err, ErrBatchRepeated) {
		t.Fatal(err)
	}
	// Two operators independently confirmed the same warning. Only one may extend it.
	repeat.PreviousID = prev.Previous.ID
	for i, actor := range []string{"owner", "other"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			in := repeat
			in.RequestID = fmt.Sprint("confirm-", i)
			_, err := s.CreditPointsBatch(ctx, actor, in)
			if err != nil && !errors.Is(err, ErrBatchRepeated) {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if _, err = s.db.Exec("INSERT INTO users(id) VALUES('new')"); err != nil {
		t.Fatal(err)
	}
	original, err := s.CreditPointsBatch(ctx, "owner", req)
	if err != nil || original.ID != 1 || original.Total != 3 {
		t.Fatal(original, err)
	}
	lookup, err := s.PreviewPointsBatch(ctx, "owner", 88, req.RequestID)
	if err != nil || lookup.Total != 4 || lookup.Receipt == nil || lookup.Receipt.ID != 1 || lookup.Previous.ID != 2 {
		t.Fatal(lookup, err)
	}
	for id, want := range map[string]int{"new": 0, "u": 176, "v": 176} {
		wallet, err := s.Wallet(ctx, id, time.Now())
		if err != nil || wallet.Balance != want || wallet.Days != 0 {
			t.Fatal(id, wallet, err)
		}
	}
	var self int
	if err = s.db.QueryRow(`SELECT count(*) FROM mini_points_topups WHERE user_id=operator_id`).Scan(&self); err != nil || self != 0 {
		t.Fatal(self, err)
	}
	if _, err = s.UpdateGrant(ctx, "owner", "other", nil); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreditPointsBatch(ctx, "other", repeat); !errors.Is(err, ErrPermissionInvalid) {
		t.Fatal(err)
	}
}

func TestBatchRejectsInvalidOrStaleAndRollsBack(t *testing.T) {
	s, ctx := rewardsStore(t), context.Background()
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	p, err := s.PreviewPointsBatch(ctx, "owner", 0, "")
	if err != nil {
		t.Fatal(err)
	}
	req := PointsBatchRequest{RequestID: "new", Amount: 100, ExpectedTotal: p.Total, ExpectedDay: p.Day}
	for _, edit := range []func(*PointsBatchRequest){
		func(i *PointsBatchRequest) { i.RequestID = " " },
		func(i *PointsBatchRequest) { i.Amount = 0 },
		func(i *PointsBatchRequest) { i.Amount = 1000001 },
		func(i *PointsBatchRequest) { i.ExpectedDay = "2001-01-01" },
		func(i *PointsBatchRequest) { i.PreviousID = 8 },
		func(i *PointsBatchRequest) { i.Reason = strings.Repeat("字", 101) },
	} {
		in := req
		edit(&in)
		if _, err = s.CreditPointsBatch(ctx, "owner", in); err == nil {
			t.Fatalf("accepted %+v", in)
		}
	}
	if _, err = s.db.Exec(`INSERT INTO users(id) VALUES('v');
		CREATE TRIGGER fail_second BEFORE INSERT ON mini_points_topups
		WHEN (SELECT count(*) FROM mini_points_topups)=1 BEGIN SELECT RAISE(ABORT,'stop'); END;`); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreditPointsBatch(ctx, "owner", req); !errors.Is(err, ErrBatchChanged) {
		t.Fatal(err)
	}
	req.ExpectedTotal++
	if _, err = s.CreditPointsBatch(ctx, "owner", req); err == nil {
		t.Fatal("expected transaction failure")
	}
	var count int
	if err = s.db.QueryRow("SELECT (SELECT count(*) FROM mini_points_batches)+(SELECT count(*) FROM mini_points_topups)").Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
	if _, err = s.db.Exec("DROP TRIGGER fail_second"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreditPointsBatch(ctx, "owner", req); err != nil {
		t.Fatal(err)
	}
	// The original receipt must survive re-running the ledger migration.
	if _, err = Open(s.db); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreditPointsBatch(ctx, "owner", req); err != nil {
		t.Fatal(err)
	}
	ledger, err := s.AdminPointsLedger(ctx, "owner", "v", "admin", 0, 5)
	if err != nil || ledger.Balance != 100 || len(ledger.Entries) != 1 {
		t.Fatal(ledger, err)
	}
}
