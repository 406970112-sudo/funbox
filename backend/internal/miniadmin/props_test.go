package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPropPricingLedger(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	now := time.Now()
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{RequestID: "seed", Amount: 10}); err != nil {
		t.Fatal(err)
	}
	cfg, err := s.PropConfig(ctx)
	if err != nil || len(cfg.Items) != 49 || cfg.Settings.Cooldown != 800 {
		t.Fatal(cfg, err)
	}
	zero, one, two, ten := 0, 1, 2, 10
	o := PropOrder{"cappuccino", "order", "", &two}
	if _, err := s.UseProp(ctx, "", o); !errors.Is(err, ErrPropLogin) {
		t.Fatal(err)
	}
	if _, err := s.UseProp(ctx, "u", o); !errors.Is(err, ErrPropLocked) {
		t.Fatal(err)
	}
	if err = s.UnlockProp(ctx, "u", o); !errors.Is(err, ErrPropPrice) {
		t.Fatal(err)
	}
	o.Expected = &ten
	for i := 0; i < 2; i++ {
		if err = s.UnlockProp(ctx, "u", o); err != nil {
			t.Fatal(err)
		}
	}
	o.Request = "another"
	if err = s.UnlockProp(ctx, "u", o); !errors.Is(err, ErrPropOwned) {
		t.Fatal(err)
	}
	o.Expected = &two
	if _, err = s.UseProp(ctx, "u", o); !errors.Is(err, ErrInsufficient) {
		t.Fatal(err)
	}
	if _, err = s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{RequestID: "top", Amount: 9}); err != nil {
		t.Fatal(err)
	}
	o.Expected = &one
	if _, err = s.UseProp(ctx, "u", o); !errors.Is(err, ErrPropPrice) {
		t.Fatal(err)
	}
	o.Expected = &two
	if n, err := s.UseProp(ctx, "u", o); n != 2 || err != nil {
		t.Fatal(n, err)
	}
	if _, err = s.UseProp(ctx, "u", o); !errors.Is(err, ErrPropReused) {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err = s.RefundPropUse(ctx, "u", o.Request); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = Open(s.db); err != nil {
		t.Fatal(err)
	}
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 9 || len(w.OwnedProps) != 1 || w.OwnedProps[0] != o.ID || len(w.History) != 5 || w.History[0].PropKind != "refund" {
		t.Fatal(w, err)
	}
	l, err := s.AdminPointsLedger(ctx, "owner", "u", "expense", 0, 10)
	if err != nil || len(l.Entries) != 2 || l.Entries[0].Balance != 7 || l.Entries[0].Source != "prop_use" || l.Entries[1].Balance != 0 || l.Entries[1].Source != "prop_unlock" {
		t.Fatal(l, err)
	}
	cfg.Items[0].Use = 0
	cfg.Items[1].Use = 0
	cfg.Items[2].Enabled = false
	if err = s.UpdateProps(ctx, "owner", cfg); err != nil {
		t.Fatal(err)
	}
	if err = s.UpdateProps(ctx, "owner", cfg); !errors.Is(err, ErrPropConflict) {
		t.Fatal(err)
	}
	current, err := s.PropConfig(ctx)
	if err != nil || current.Revision != 2 || len(current.Changes) != 1 {
		t.Fatal(current, err)
	}
	cat, err := s.PropCatalog(ctx, "u")
	if err != nil || len(cat.Props) != 48 || cat.Balance != 9 {
		t.Fatal(cat, err)
	}
	o.Expected = &zero
	o.Request = "free"
	if _, err = s.UseProp(ctx, "u", o); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UseProp(ctx, "", o); !errors.Is(err, ErrPropLogin) {
		t.Fatal(err)
	}
	o.ID = "tomato"
	if n, err := s.UseProp(ctx, "", o); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	o.ID = "rose"
	if _, err = s.UseProp(ctx, "u", o); !errors.Is(err, ErrPropDisabled) {
		t.Fatal(err)
	}
	current.Items[1] = current.Items[0]
	if err = s.UpdateProps(ctx, "owner", current); !errors.Is(err, ErrPropConfig) {
		t.Fatal(err)
	}
}

func TestPropDeliveryFailureRestoresPoints(t *testing.T) {
	for _, shared := range []bool{true, false} {
		name := "independent"
		if shared {
			name = "shared"
		}
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			root := t.TempDir()
			file := filepath.Join(root, "wallet.db")
			open := func(file string) *sql.DB {
				db, err := sql.Open("sqlite", file)
				if err != nil {
					t.Fatal(err)
				}
				db.SetMaxOpenConns(1)
				t.Cleanup(func() { db.Close() })
				return db
			}
			db := open(file)
			if _, err := db.Exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT); INSERT INTO users(id) VALUES('u')"); err != nil {
				t.Fatal(err)
			}
			store, err := Open(db)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = store.Sign(ctx, "u", time.Now()); err != nil {
				t.Fatal(err)
			}
			if !shared {
				file = filepath.Join(root, "game.db")
			}
			game := open(file)
			if _, err = game.Exec("CREATE TABLE deliveries(id INTEGER CHECK(id>0))"); err != nil {
				t.Fatal(err)
			}
			tx, err := game.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			one := 1
			order := PropOrder{ID: "tomato", Request: "mid-flight", Room: "battle:123456", Expected: &one}
			cost, refund, err := store.ChargeForEvent(ctx, tx, "u", order)
			if err != nil || cost != 1 || refund == shared {
				t.Fatal(cost, refund, err)
			}
			if _, err = tx.Exec("INSERT INTO deliveries VALUES(-1)"); err == nil {
				t.Fatal("expected delivery failure")
			}
			if err = tx.Rollback(); err != nil {
				t.Fatal(err)
			}
			if refund {
				if err = store.RefundPropUse(ctx, "u", order.Request); err != nil {
					t.Fatal(err)
				}
			}
			w, err := store.Wallet(ctx, "u", time.Now())
			expected := 1
			if !shared {
				expected = 3
			}
			if err != nil || w.Balance != 20 || len(w.History) != expected {
				t.Fatal(w, err)
			}
		})
	}
}

func TestPropAdminGrouping(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	cfg, err := s.PropConfig(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Items[0].Group != "经典互动" || cfg.Items[0].Number != 1 {
		t.Fatal(cfg.Items[0])
	}
	numbers := make(map[int]bool)
	for _, item := range cfg.Items {
		if item.Number <= 0 || numbers[item.Number] {
			t.Fatalf("invalid or duplicate search number %d for %s", item.Number, item.ID)
		}
		numbers[item.Number] = true
	}
	cfg.Items[0].Group = "趣味互怼"
	cfg.Items[0].Sort = 99
	cfg.Items[1].Group = "好友礼物"
	if err := s.UpdateProps(ctx, "owner", cfg); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(s.db); err != nil {
		t.Fatal(err)
	}
	next, err := s.PropConfig(ctx)
	if err != nil {
		t.Fatal(err)
	}
	last := next.Items[len(next.Items)-1]
	if last.ID != "tomato" || last.Group != "趣味互怼" || last.Number != 1 || next.Items[0].Group != "好友礼物" {
		t.Fatal(next.Items)
	}
	if len(next.Changes) != 1 || !strings.Contains(string(next.Changes[0].After), "趣味互怼") {
		t.Fatal("missing group history")
	}
	// An older client does not send group names.
	for i := range next.Items {
		next.Items[i].Group = ""
	}
	next.Items[0].Use = 7
	if err := s.UpdateProps(ctx, "owner", next); err != nil {
		t.Fatal(err)
	}
	current, err := s.PropConfig(ctx)
	if err != nil || current.Items[0].Group != "好友礼物" || current.Items[0].Use != 7 {
		t.Fatal(current.Items, err)
	}
	for _, name := range []string{"全部分组", "不修改", "  ", "七个字的长组名", "坏\n名字"} {
		current.Items[1].Group = name
		current.Items[0].Use = 9
		if err := s.UpdateProps(ctx, "owner", current); !errors.Is(err, ErrPropConfig) {
			t.Fatal(name, err)
		}
	}
	check, err := s.PropConfig(ctx)
	if err != nil || check.Revision != current.Revision || check.Items[0].Use != 7 {
		t.Fatal(check.Items, err)
	}
	catalog, err := s.PropCatalog(ctx, "")
	if err != nil || catalog.Props[0].Group != "" || catalog.Props[0].Number != 0 {
		t.Fatal(catalog, err)
	}
}
