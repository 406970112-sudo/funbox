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
	if _, err = db.Exec("CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT, role TEXT DEFAULT 'normal');INSERT INTO users(id) VALUES('u'),('owner')"); err != nil {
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
	check(now, 180, 7, true)
	if err := s.Redeem(ctx, "u", "role-unknown", now); !errors.Is(err, ErrThemeInvalid) {
		t.Fatal(err)
	}
	if err := s.Redeem(ctx, "u", "role-tanjiro", now); err != nil {
		t.Fatal(err)
	}
	for _, theme := range []string{"role-zenitsu", "role-inosuke"} {
		if err := s.Redeem(ctx, "u", theme, now); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Redeem(ctx, "u", "role-giyu", now); !errors.Is(err, ErrInsufficient) {
		t.Fatal(err)
	}
	now = now.Add(24 * time.Hour)
	check(now, 30, 0, false)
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
	if err != nil || w.Balance != 170 || w.Days != 6 || w.Reward != 60 || w.Signed ||
		len(w.History) != 8 || w.History[0].Source != "admin" || w.History[1].Source != "admin" {
		t.Fatal(w, err)
	}
	if gain, err := s.Sign(ctx, "u", now); err != nil || gain != 60 {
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

func TestAddGuideOnceAcrossSessionsAndPlacements(t *testing.T) {
	s := rewardsStore(t)
	ctx, now := context.Background(), time.Now()
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	guide, err := s.GetFeature(ctx, "add-guide")
	if err != nil || guide.Enabled || guide.Revision != 0 {
		t.Fatal(guide, err)
	}
	guide.Enabled = true
	if _, err = s.UpdateFeature(ctx, guide.ID, "owner", guide.Revision, guide.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	// Reopening the store must preserve the operator's choice and both placements.
	s, err = Open(s.db)
	if err != nil {
		t.Fatal(err)
	}
	observe := func(placement string, login byte, added bool) AddGuideResult {
		t.Helper()
		r, err := s.ObserveAddGuide(ctx, "u", "normal", placement, [32]byte{login}, added, now)
		if err != nil {
			t.Error(err)
		}
		return r
	}
	// A pre-existing addition or another session's observation never qualifies.
	for _, result := range []AddGuideResult{
		observe("home", 1, true), observe("home", 1, false), observe("points", 2, true), observe("points", 2, false),
	} {
		if result != (AddGuideResult{}) {
			t.Fatal(result)
		}
	}
	if w, err := s.Wallet(ctx, "u", now); err != nil || w.Balance != 0 || len(w.History) != 0 {
		t.Fatal(w, err)
	}
	topUp := func(id string) {
		if _, err := s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{RequestID: id, Amount: 25, Reason: "充值"}); err != nil {
			t.Fatal(err)
		}
	}
	topUp("before")
	if _, err := s.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	const n = 16
	results := make(chan AddGuideResult, n)
	for i := 0; i < n; i++ {
		go func() {
			results <- observe([]string{"points", "home"}[i%2], byte(1+i%2), true)
		}()
	}
	total := 0
	for i := 0; i < n; i++ {
		r := <-results
		if !r.Claimed || (r.Gain != 0 && (r.Gain != 500 || r.Balance != 545)) {
			t.Error(r)
		}
		total += r.Gain
	}
	if total != 500 {
		t.Fatal(total)
	}
	for _, added := range []bool{false, true} {
		if r := observe("home", 3, added); !r.Claimed || r.Gain != 0 {
			t.Fatal(r)
		}
	}
	topUp("after")
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 570 || len(w.History) != 4 || w.History[1].Source != "add-guide" ||
		w.History[1].Delta != 500 || w.Days != 1 || !w.Signed || w.Reward != 20 {
		t.Fatal(w, err)
	}
	l, err := s.AdminPointsLedger(ctx, "owner", "u", "", 0, 100)
	if err != nil || len(l.Entries) != 4 || l.Entries[1].Source != "add-guide" || l.Entries[1].Balance != 545 ||
		l.Entries[1].OperatorID != "" || l.Entries[1].Reason != "" || l.Entries[2].Balance != 45 {
		t.Fatal(l, err)
	}
	l, err = s.AdminPointsLedger(ctx, "owner", "u", "admin", 0, 100)
	if err != nil || len(l.Entries) != 2 || l.Entries[0].Balance != 570 {
		t.Fatal(l, err)
	}
	if err := s.Redeem(ctx, "u", "role-giyu", now); err != nil {
		t.Fatal(err)
	}
}

func TestLegacyPointAmountsAndClaimSlots(t *testing.T) {
	s := rewardsStore(t)
	// Emulate the old checks before reopening the same database twice.
	_, err := s.db.Exec(`DROP VIEW mini_points_ledger; DROP TABLE mini_points; DROP TABLE mini_task_claims;
 CREATE TABLE mini_points(id INTEGER PRIMARY KEY,user_id TEXT,day TEXT,theme TEXT,delta INTEGER CHECK(delta IN (10,30,-10,-50)),created INTEGER);
 INSERT INTO mini_points VALUES(91,'u','2026-02-15',NULL,10,123);
 CREATE TABLE mini_task_claims(id INTEGER PRIMARY KEY,user_id TEXT,period TEXT,task TEXT,slot INTEGER,amount INTEGER CHECK(amount IN(10,20)),created INTEGER,after_point_id INTEGER,after_topup_id INTEGER,after_guide INTEGER);
 INSERT INTO mini_task_claims VALUES(12,'u','2026-02-16','first',1,10,124,91,0,0);`)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if s, err = Open(s.db); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Date(2026, 2, 16, 10, 0, 0, 0, beijing)
	ctx := context.Background()
	taskGames(t, s, now, "gomoku", "xiangqi", "three-card")
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 20 || w.Tasks.DailySlots != 1 || w.Tasks.Pending != 20 || w.Tasks.DailyClaimed != 10 || w.Tasks.WeekLimit != 360 {
		t.Fatal(w, err)
	}
	if n, err := s.ClaimTasks(ctx, "u", w.Tasks.Day, []string{"three"}, now); err != nil || n != 20 {
		t.Fatal(n, err)
	}
	if _, err := s.ClaimTasks(ctx, "u", w.Tasks.Day, []string{"variety"}, now); !errors.Is(err, ErrTaskLocked) {
		t.Fatal(err)
	}
	if n, err := s.Sign(ctx, "u", now); err != nil || n != 20 {
		t.Fatal(n, err)
	}
	w, err = s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 60 || w.Tasks.DailySlots != 2 || w.Tasks.Pending != 0 || w.Tasks.DailyClaimed != 30 || w.Days != 2 {
		t.Fatal(w, err)
	}
}
