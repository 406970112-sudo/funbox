package atelier_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"testing"
	"time"

	_ "modernc.org/sqlite"
	"my-first-expo-app/backend/internal/atelier"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/pointtasks"
)

func open(t *testing.T, path string) (*sql.DB, *miniadmin.Store) {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	if _, err = db.Exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,role TEXT DEFAULT 'normal',display_name TEXT DEFAULT 'user');
 INSERT OR IGNORE INTO users(id) VALUES('admin'),('u'),('v');`); err != nil {
		t.Fatal(err)
	}
	admin, err := miniadmin.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	if err = admin.BootstrapOwner(context.Background(), "admin"); err != nil {
		t.Fatal(err)
	}
	return db, admin
}

func funding(t *testing.T, admin *miniadmin.Store, n int) {
	t.Helper()
	if _, err := admin.AdminPoints(context.Background(), "admin", "u", &miniadmin.PointsAdjustment{Amount: n, RequestID: "fund"}); err != nil {
		t.Fatal(err)
	}
}
func order(id string, price, days int, req string) atelier.Order {
	return atelier.Order{ID: id, Expected: &price, Days: days, Request: req}
}
func state(t *testing.T, store *atelier.Store, at time.Time) atelier.State {
	t.Helper()
	out, err := store.State(context.Background(), "u", atelier.Scope{}, nil, at)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestEditionBundleAndExpiry(t *testing.T) {
	_, admin := open(t, ":memory:")
	funding(t, admin, 5000)
	store := admin.Atelier()
	ctx := context.Background()
	at := time.Date(2027, 1, 15, 11, 30, 0, 0, pointtasks.Beijing)
	buy := func(o atelier.Order, want error) {
		t.Helper()
		if err := store.Buy(ctx, "u", o, nil, at); !errors.Is(err, want) {
			t.Fatalf("%s expected %v, got %v", o.ID, want, err)
		}
	}
	buy(order("spring", 188, 0, "a"), nil)
	s := state(t, store, at)
	i := slices.IndexFunc(s.Catalog, func(p atelier.Product) bool { return p.ID == "set" })
	if i < 0 || s.Catalog[i].OriginalPrice != 1688 || s.Catalog[i].Prices[0] != 1500 {
		t.Fatal("bundle credit")
	}
	buy(order("set", 1688, 0, "b"), atelier.ErrPrice)
	buy(order("set", 1500, 0, "b"), nil)
	buy(order("set", 0, 0, "dup"), atelier.ErrOwned)
	if err := store.Equip(ctx, "u", "set", false, at); err != nil {
		t.Fatal(err)
	}
	s = state(t, store, at)
	if s.Balance != 3312 || len(s.Equipped) != 4 || s.Equipped["entry"] != "fortune" || s.Equipped["frame"] != "spring" {
		t.Fatal(s.Equipped, s.Balance)
	}
	buy(order("cloud", 30, 7, "renew1"), nil)
	at = at.Add(24 * time.Hour)
	buy(order("cloud", 100, 30, "renew2"), nil)
	if state(t, store, at).Owned["cloud"].Until != at.AddDate(0, 0, 36).UnixMilli() {
		t.Fatal("extension lost")
	}
	buy(order("pass-month", 500, 30, "month"), nil)
	if err := store.Equip(ctx, "u", "luna", false, at); err != nil {
		t.Fatal(err)
	}
	at = at.AddDate(0, 0, 30)
	s = state(t, store, at)
	if s.Equipped["entry"] != "" || s.Equipped["frame"] != "spring" {
		t.Fatal("expired pass", s.Equipped)
	}
	if err := store.Equip(ctx, "u", "luna", false, at); err != atelier.ErrForbidden {
		t.Fatal(err)
	}
	buy(order("spring", 188, 0, "expired"), atelier.ErrExpired)
	buy(order("set", 1500, 0, "b"), nil)
	buy(order("cloud", 500, 0, "forever"), nil)
	buy(order("cloud", 30, 7, "after-forever"), atelier.ErrOwned)
	if state(t, store, at).Owned["cloud"].Until != 0 {
		t.Fatal("permanent grant was shortened")
	}
}

func TestAtelierDestinationGatesAndOwnership(t *testing.T) {
	_, admin := open(t, ":memory:")
	funding(t, admin, 1600)
	ctx := context.Background()
	store := admin.Atelier()
	now := time.Now()
	configure := func(id string, placements []string, audience string, maintenance bool) {
		t.Helper()
		f, err := admin.GetFeature(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		f.Enabled, f.Maintenance, f.Audience, f.VisiblePlacements = true, maintenance, audience, placements
		if _, err = admin.UpdateFeature(ctx, id, "admin", f.Revision, f.FeatureSettings); err != nil {
			t.Fatal(err)
		}
	}
	check := func(s atelier.State, id, placement string) {
		t.Helper()
		for _, p := range s.Catalog {
			if p.ID == id {
				if p.TargetPlacement != placement || p.Unavailable != (placement == "") {
					t.Fatalf("unexpected destination for %s: %+v", id, p)
				}
				return
			}
		}
		t.Fatalf("missing %s", id)
	}
	buy := func(id string, amount int, req string, want error) {
		t.Helper()
		if err := store.Buy(ctx, "u", order(id, amount, 0, req), nil, now); !errors.Is(err, want) {
			t.Fatalf("%s expected %v, got %v", id, want, err)
		}
	}
	configure("notebook", []string{"profile"}, "all", false)
	configure("gift-ledger", []string{}, "all", false)
	configure("gomoku", []string{"discover"}, "vip", false)
	configure("points-room", []string{"points"}, "all", false)
	configure("meetups", []string{"home"}, "all", true)
	s := state(t, store, now)
	for _, id := range []string{"skin-junqi", "skin-junqi-scan", "skin-sichuan", "skin-joker", "skin-gomoku", "tool-ledger", "tool-meetup", "tool-poster", "room-1", "gift-cat"} {
		check(s, id, "")
	}
	check(s, "tool-notebook-trip", "profile")
	check(s, "skin-xiangqi", "discover")
	buy("skin-junqi", 300, "a", atelier.ErrRestricted)
	buy("skin-gomoku", 160, "b", atelier.ErrRestricted)
	buy("tool-ledger", 100, "c", atelier.ErrRestricted)
	buy("tool-meetup", 20, "d", atelier.ErrMaintenance)
	buy("gift-cat", 128, "e", atelier.ErrRestricted)
	configure("junqi", []string{"home"}, "all", false)
	check(state(t, store, now), "skin-junqi", "home")
	buy("skin-junqi", 300, "a", nil)
	if err := store.Equip(ctx, "u", "skin-junqi", false, now); err != nil {
		t.Fatal(err)
	}
	configure("junqi", []string{"home"}, "all", true)
	buy("skin-junqi", 300, "a", nil) // Retrying a paid receipt after a closure.
	buy("skin-junqi-scan", 380, "f", atelier.ErrMaintenance)
	s = state(t, store, now)
	check(s, "skin-junqi", "")
	if _, ok := s.Owned["skin-junqi"]; !ok || s.Equipped["skin-junqi"] != "skin-junqi" || s.Balance != 1300 {
		t.Fatal("closure changed ownership, equipment or balance", s.Owned, s.Equipped, s.Balance)
	}
	configure("junqi", []string{"recent", "discover"}, "all", false)
	check(state(t, store, now), "skin-junqi-scan", "discover")
	configure("points-atelier", []string{"profile"}, "all", false)
	check(state(t, store, now), "tool-notebook", "")
	buy("tool-notebook", 50, "profile-only", atelier.ErrRestricted)
}

func TestConcurrentRetriesHoldsAndLedgerUpgrade(t *testing.T) {
	path := filepath.Join(t.TempDir(), "wallet.sqlite")
	db, a := open(t, path)
	_, b := open(t, path)
	funding(t, a, 130)
	ctx := context.Background()
	now := time.Now()
	if _, err := db.Exec("INSERT INTO mini_match_holds VALUES('u','game',1,100)"); err != nil {
		t.Fatal(err)
	}
	parallel := func(same bool) {
		t.Helper()
		const n = 20
		done := make(chan error, n)
		for i := range n {
			store := []*atelier.Store{a.Atelier(), b.Atelier()}[i%2]
			req := "same"
			if !same {
				req = fmt.Sprint(i)
			}
			go func() { done <- store.Buy(ctx, "u", order("aqua", 30, 7, req), nil, now) }()
		}
		applied := 0
		for range n {
			err := <-done
			if err == nil {
				applied++
			} else if !errors.Is(err, atelier.ErrInsufficient) {
				t.Fatal(err)
			}
		}
		if same && applied != n || !same && applied != 3 {
			t.Fatal("unexpected successful count", applied)
		}
	}
	parallel(true)
	if s := state(t, a.Atelier(), now); s.Balance != 0 || s.Owned["aqua"].Until != now.AddDate(0, 0, 7).UnixMilli() {
		t.Fatal("hold or retry invariant", s.Balance, s.Owned)
	}
	if _, err := db.Exec("DELETE FROM mini_match_holds"); err != nil {
		t.Fatal(err)
	}
	parallel(false)
	if _, err := miniadmin.Open(db); err != nil {
		t.Fatal(err)
	}
	s := state(t, a.Atelier(), now)
	if s.Balance != 10 || s.Owned["aqua"].Until != now.Add(28*24*time.Hour).UnixMilli() {
		t.Fatal(s.Balance, s.Owned)
	}
	wallet, err := a.Wallet(ctx, "u", now)
	if err != nil || len(wallet.History) != 5 || wallet.Balance != 10 {
		t.Fatal(wallet, err)
	}
}

func TestStatsExcludeRefundsAndNonOperationalFlows(t *testing.T) {
	db, a := open(t, ":memory:")
	funding(t, a, 1000)
	ctx := context.Background()
	now := time.Now()
	if _, err := a.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO mini_points(user_id,game,match_id,delta,created)
 VALUES ('u','three-card','one',90,?),('v','three-card','two',-90,?)`, now.Unix(), now.Unix()); err != nil {
		t.Fatal(err)
	}
	one := 1
	for _, req := range []string{"ok", "refund"} {
		if _, err := a.UseProp(ctx, "u", miniadmin.PropOrder{ID: "tomato", Expected: &one, Request: req, Room: "battle:1"}); err != nil {
			t.Fatal(err)
		}
	}
	if err := a.RefundPropUse(ctx, "u", "refund"); err != nil {
		t.Fatal(err)
	}
	if err := a.Atelier().Buy(ctx, "u", order("sky", 20, 7, "nick"), nil, now); err != nil {
		t.Fatal(err)
	}
	r, err := a.AtelierReport(ctx, "admin", 7, time.Now())
	if err != nil || r.Issued != 20 || r.Spent != 21 || len(r.Sales) != 2 || r.Sales[1].Count != 1 || r.Sales[1].Name != "砸番茄" {
		t.Fatal(r, err)
	}
	if _, err = a.AtelierReport(ctx, "u", 7, now); !errors.Is(err, miniadmin.ErrPermissionInvalid) {
		t.Fatal(err)
	}
}

func TestAtelierMigrationOfExistingWallet(t *testing.T) {
	path := filepath.Join(t.TempDir(), "wallet.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT DEFAULT 'normal',display_name TEXT DEFAULT 'user');
 INSERT INTO users(id) VALUES('u');
 CREATE TABLE mini_points(id INTEGER PRIMARY KEY,user_id TEXT,day TEXT,theme TEXT,delta INTEGER,created INTEGER,match_id TEXT,game TEXT);
 INSERT INTO mini_points VALUES(17,'u','2025-01-01',NULL,60,100,NULL,NULL),
 (23,'u',NULL,'new-year',-10,101,NULL,NULL),(31,'u',NULL,NULL,-5,102,'match-1','three-card');`)
	if err != nil {
		t.Fatal(err)
	}
	a, err := miniadmin.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	if err = a.Atelier().Buy(context.Background(), "u", order("aqua", 30, 7, "first"), nil, time.Now()); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, err = miniadmin.Open(db); err != nil {
			t.Fatal(err)
		}
		var ids string
		var total int
		if err = db.QueryRow("SELECT GROUP_CONCAT(point_id),SUM(delta) FROM (SELECT point_id,delta FROM mini_points_ledger ORDER BY point_id)").Scan(&ids, &total); err != nil || ids != "17,23,31,32" || total != 15 {
			t.Fatal(ids, total, err)
		}
	}
}
