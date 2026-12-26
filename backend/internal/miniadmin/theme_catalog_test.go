package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func catalogStore(t *testing.T) (*Store, ThemeConfig) {
	t.Helper()
	s := rewardsStore(t)
	ctx := context.Background()
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	cfg, err := s.ThemeCatalog(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return s, cfg
}

func TestThemeCatalogValidationAndHistory(t *testing.T) {
	ctx := context.Background()
	s, cfg := catalogStore(t)
	ids := strings.Fields(`new-year new-years-day valentine lantern womens-day arbor qingming labour mothers-day
		children dragon-boat qixi teachers-day mid-autumn national-day double-ninth halloween christmas
		role-tanjiro role-zenitsu role-inosuke role-giyu role-rengoku role-shinobu role-uzui role-mitsuri
		role-muichiro role-himejima role-sanemi role-iguro role-kokushibo role-doma role-akaza role-nakime role-kaigaku`)
	if cfg.Revision != 1 || len(cfg.Items) != len(ids) || len(cfg.Changes) != 0 {
		t.Fatal(cfg)
	}
	for i, id := range ids {
		price := 10
		if i >= 18 {
			price = 50
		}
		if cfg.Items[i] != (ThemeItem{ID: id, Enabled: true, Price: price}) {
			t.Fatalf("unexpected item %d: %+v", i, cfg.Items[i])
		}
	}
	for _, invalid := range []func(*ThemeConfig){
		func(c *ThemeConfig) { c.Items = c.Items[1:] },
		func(c *ThemeConfig) { c.Items[0].ID = c.Items[1].ID },
		func(c *ThemeConfig) { c.Items[0].ID = ThemeWinter },
		func(c *ThemeConfig) { c.Items[0], c.Items[18] = c.Items[18], c.Items[0] },
		func(c *ThemeConfig) { c.Items[0].Price = -1 },
		func(c *ThemeConfig) { c.Items[18].Price = 100001 },
	} {
		bad := ThemeConfig{Revision: cfg.Revision, Items: slices.Clone(cfg.Items)}
		invalid(&bad)
		if err := s.UpdateThemes(ctx, "owner", bad); !errors.Is(err, ErrThemeConfig) {
			t.Fatal(bad, err)
		}
	}
	before := slices.Clone(cfg.Items)
	cfg.Items[0].Enabled = false
	cfg.Items[1].Price = 0
	cfg.Items[0], cfg.Items[1] = cfg.Items[1], cfg.Items[0]
	cfg.Items[18].Price = 100000
	if err := s.UpdateThemes(ctx, "u", cfg); !errors.Is(err, ErrPermissionInvalid) {
		t.Fatal(err)
	}
	if _, err := s.UpdateGrant(ctx, "owner", "u", []string{ThemesManage}); err != nil {
		t.Fatal(err)
	}
	if err := s.UpdateThemes(ctx, "u", cfg); err != nil {
		t.Fatal(err)
	}
	if err := s.UpdateThemes(ctx, "u", cfg); !errors.Is(err, ErrThemeConflict) {
		t.Fatal(err)
	}
	cfg.Revision++
	if err := s.UpdateThemes(ctx, "u", cfg); err != nil { // no-op
		t.Fatal(err)
	}
	if _, err := s.UpdateGrant(ctx, "owner", "u", nil); err != nil {
		t.Fatal(err)
	}
	if err := s.UpdateThemes(ctx, "u", cfg); !errors.Is(err, ErrPermissionInvalid) {
		t.Fatal(err)
	}
	s, err := Open(s.db)
	if err != nil {
		t.Fatal(err)
	}
	current, err := s.ThemeCatalog(ctx)
	if err != nil || current.Revision != 2 || !slices.Equal(current.Items, cfg.Items) || len(current.Changes) != 0 {
		t.Fatal(current, err)
	}
	full, err := s.ThemeConfig(ctx)
	if err != nil || len(full.Changes) != 1 {
		t.Fatal(full, err)
	}
	change := full.Changes[0]
	if change.Operator != "u" || change.At < 1e12 || change.Before.Revision != 1 || change.After.Revision != 2 ||
		!slices.Equal(change.Before.Items, before) || !slices.Equal(change.After.Items, cfg.Items) {
		t.Fatal(change)
	}
	for range 10 {
		cfg.Items[0].Price++
		if err := s.UpdateThemes(ctx, "owner", cfg); err != nil {
			t.Fatal(err)
		}
		cfg.Revision++
	}
	full, err = s.ThemeConfig(ctx)
	if err != nil || len(full.Changes) != 10 || full.Changes[0].After.Revision != 12 || full.Changes[9].Before.Revision != 2 {
		t.Fatal(full, err)
	}
}

func TestThemeCatalogRedemptionAndMigration(t *testing.T) {
	ctx := context.Background()
	s, cfg := catalogStore(t)
	prior := strings.Replace(pointsSchema, "typeof(delta)='integer' AND delta BETWEEN -100000 AND -1", "delta IN (-10,-50)", 1)
	_, err := s.db.Exec(`DROP VIEW mini_points_ledger; DROP TABLE mini_points; DROP TABLE mini_theme_catalog;` + prior + `
		INSERT INTO mini_points(id,user_id,day,theme,delta,created,match_id,game) VALUES
			(1,'u','2026-01-01',NULL,20,1,NULL,NULL),
			(3,'u',NULL,'christmas',-10,2,NULL,NULL),
			(5,'u',NULL,NULL,10,3,'match','sangong');
		INSERT INTO mini_theme_ownership(user_id,theme,created) VALUES('u','christmas',2);`)
	if err != nil {
		t.Fatal(err)
	}
	s, err = Open(s.db)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	cfg.Items[0].Price = 13
	cfg.Items[1].Enabled = false
	cfg.Items[18].Price = 0
	cfg.Items[19].Price = 100000
	if err = s.UpdateThemes(ctx, "owner", cfg); err != nil {
		t.Fatal(err)
	}
	if err = s.Redeem(ctx, "u", "new-year", now); !errors.Is(err, ErrThemePrice) {
		t.Fatal(err)
	}
	free, price := 0, 13
	if err = s.RedeemTheme(ctx, "u", "new-year", &free, now); !errors.Is(err, ErrThemePrice) {
		t.Fatal(err)
	}
	if err = s.Redeem(ctx, "u", "new-years-day", now); !errors.Is(err, ErrThemeDisabled) {
		t.Fatal(err)
	}
	if err = s.RedeemTheme(ctx, "u", "role-tanjiro", &free, now); err != nil {
		t.Fatal(err)
	}
	if err = s.RedeemTheme(ctx, "u", "role-tanjiro", &free, now); !errors.Is(err, ErrOwned) {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("INSERT INTO mini_match_holds VALUES('u','lock',1,10)"); err != nil {
		t.Fatal(err)
	}
	if err = s.RedeemTheme(ctx, "u", "new-year", &price, now); !errors.Is(err, ErrInsufficient) {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("DELETE FROM mini_match_holds"); err != nil {
		t.Fatal(err)
	}
	if err = s.RedeemTheme(ctx, "u", "new-year", &price, now); err != nil {
		t.Fatal(err)
	}
	cfg.Revision++
	cfg.Items[0].Price = 17
	cfg.Items[0].Enabled, cfg.Items[18].Enabled = false, false
	if err = s.UpdateThemes(ctx, "owner", cfg); err != nil {
		t.Fatal(err)
	}
	s, err = Open(s.db)
	if err != nil {
		t.Fatal(err)
	}
	w, err := s.Wallet(ctx, "u", now)
	if err != nil || w.Balance != 7 || len(w.History) != 4 || w.History[0].Delta != -13 ||
		w.History[1].Source != "match-sangong" || w.History[2].Delta != -10 ||
		len(w.Owned) != 3 || !slices.Contains(w.Owned, "new-year") || !slices.Contains(w.Owned, "role-tanjiro") {
		t.Fatal(w, err)
	}
	var ids string
	if err = s.db.QueryRow("SELECT group_concat(id) FROM (SELECT id FROM mini_points ORDER BY id)").Scan(&ids); err != nil || ids != "1,3,5,6" {
		t.Fatal(ids, err)
	}
	if _, err = s.AdminPoints(ctx, "owner", "u", &PointsAdjustment{RequestID: "credit", Amount: 100000}); err != nil {
		t.Fatal(err)
	}
	if err = s.RedeemTheme(ctx, "u", "role-zenitsu", &cfg.Items[19].Price, now); err != nil {
		t.Fatal(err)
	}
	ledger, err := s.AdminPointsLedger(ctx, "owner", "u", "expense", 0, 10)
	if err != nil || ledger.Balance != 7 || len(ledger.Entries) != 3 || ledger.Entries[0].Delta != -100000 ||
		ledger.Entries[1].Delta != -13 || ledger.Entries[1].Source != "redeem" || ledger.Entries[2].Delta != -10 {
		t.Fatal(ledger, err)
	}
	for _, delta := range []float64{0, 1, -100001, -1.5} {
		if _, err = s.db.Exec("INSERT INTO mini_points(user_id,theme,delta,created) VALUES('u','qixi',?,9)", delta); err == nil {
			t.Fatal("accepted invalid debit", delta)
		}
	}
}

func TestThemeCatalogConcurrentWriters(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "catalog.db")+"?_pragma=busy_timeout(5000)")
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
	ctx, now := context.Background(), time.Now()
	if err = s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	cfg, err := s.ThemeCatalog(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cfg.Items[0].Price = 12
	checkOnce := func(op func() error, duplicate error) {
		t.Helper()
		results := make(chan error, 8)
		for range cap(results) {
			go func() { results <- op() }()
		}
		success := 0
		for range cap(results) {
			if got := <-results; got == nil {
				success++
			} else if !errors.Is(got, duplicate) {
				t.Error(got)
			}
		}
		if success != 1 {
			t.Fatal("commits", success)
		}
	}
	checkOnce(func() error { return s.UpdateThemes(ctx, "owner", cfg) }, ErrThemeConflict)
	checkOnce(func() error { return s.RedeemTheme(ctx, "u", "new-year", &cfg.Items[0].Price, now) }, ErrOwned)
	if w, err := s.Wallet(ctx, "u", now); err != nil || w.Balance != 8 || len(w.Owned) != 1 {
		t.Fatal(w, err)
	}
}

func TestThemeCatalogExistingPaymentsSurviveChanges(t *testing.T) {
	ctx, now := context.Background(), time.Now()
	s, cfg := catalogStore(t)
	if _, err := s.db.Exec(`CREATE TABLE wechat_identities (user_id TEXT, appid TEXT, openid TEXT);
		INSERT INTO wechat_identities VALUES ('u','app','open')`); err != nil {
		t.Fatal(err)
	}
	create := func(id, theme string) error {
		return s.CreateThemeOrder(ctx, "app", ThemeOrder{
			ID: id, User: "u", Theme: theme, OpenID: "open", Product: "p-" + theme, Fen: 10,
		}, now)
	}
	for _, id := range []string{"new-year", "new-years-day"} {
		if err := create(id, id); err != nil {
			t.Fatal(err)
		}
	}
	cfg.Items[0].Enabled = false
	cfg.Items[1].Price = 0
	if err := s.UpdateThemes(ctx, "owner", cfg); err != nil {
		t.Fatal(err)
	}
	if err := create("disabled", "new-year"); !errors.Is(err, ErrThemeDisabled) {
		t.Fatal(err)
	}
	if err := create("free", "new-years-day"); !errors.Is(err, ErrThemePrice) {
		t.Fatal(err)
	}
	free := 0
	if err := s.RedeemTheme(ctx, "u", "new-years-day", &free, now); !errors.Is(err, ErrPending) {
		t.Fatal(err)
	}
	if err := s.RedeemTheme(ctx, "u", "new-years-day", &free, now.Add(3*time.Minute)); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"new-year", "new-years-day"} {
		for range 2 {
			if err := s.Deliver(ctx, id, "wx-"+id, "open", "p-"+id, 10, false); err != nil {
				t.Fatal(err)
			}
		}
		if order, err := s.ThemeOrder(ctx, "u", id); err != nil || order.State != "delivered" {
			t.Fatal(order, err)
		}
	}
	if owned, err := s.Owned(ctx, "u"); err != nil || len(owned) != 2 {
		t.Fatal(owned, err)
	}
	for _, id := range []string{"new-year", "new-years-day"} {
		if err := s.Refund(ctx, id, "wx-"+id, "open", "refund-"+id, 10); err != nil {
			t.Fatal(err)
		}
	}
	if owned, err := s.Owned(ctx, "u"); err != nil || !slices.Equal(owned, []string{"new-years-day"}) {
		t.Fatal(owned, err)
	}
}
