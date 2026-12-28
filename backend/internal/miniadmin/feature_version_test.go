package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/roles"
)

func TestFeatureVersionMigration(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`
		PRAGMA foreign_keys=ON;
		CREATE TABLE users(id TEXT PRIMARY KEY, role TEXT DEFAULT 'normal');
		INSERT INTO users(id) VALUES ('u'),('owner');
		CREATE TABLE mini_feature_settings(feature_id TEXT PRIMARY KEY,settings TEXT,revision INTEGER);
		CREATE TABLE mini_feature_changes(id INTEGER PRIMARY KEY,feature_id TEXT,operator_id TEXT,previous_settings TEXT,settings TEXT,created_at INTEGER);
		CREATE INDEX mini_feature_changes_by_feature ON mini_feature_changes(feature_id,id);
		CREATE TABLE mini_home_layout_changes(revision INTEGER PRIMARY KEY,cards TEXT,operator_id TEXT,created_at INTEGER);
		CREATE TABLE mini_share_codes(user_id TEXT PRIMARY KEY REFERENCES users(id),code TEXT NOT NULL UNIQUE);
		CREATE TABLE mini_add_guide_pending(user_id TEXT REFERENCES users(id),session_key BLOB,PRIMARY KEY(user_id,session_key));
		CREATE TABLE mini_ad_tickets(user_id TEXT REFERENCES users(id),session_key BLOB,ticket TEXT UNIQUE,revision INTEGER,started_ms INTEGER,PRIMARY KEY(user_id,session_key));
		CREATE INDEX mini_ad_expiry ON mini_ad_tickets(started_ms);
		INSERT INTO mini_add_guide_pending VALUES('u',zeroblob(32));
		INSERT INTO mini_ad_tickets VALUES('u',zeroblob(32),'ticket',3,1234);
		INSERT INTO mini_share_codes VALUES('u','old-share-code-123456789');
		INSERT INTO mini_feature_settings VALUES('notebook','{"enabled":true,"visiblePlacements":["discover"],"maintenance":true,"audience":"vip"}',7);
		INSERT INTO mini_feature_changes VALUES(8,'notebook','owner','{}','{}',1234);
		INSERT INTO mini_home_layout_changes VALUES(1,'["gomoku"]','owner',100),(2,'["party","notebook"]','owner',200);`)
	if err != nil {
		t.Fatal(err)
	}
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	release := context.Background()
	trial := WithFeatureVersion(release, "trial")
	dev := WithFeatureVersion(trial, "develop")
	if FeatureVersion(dev) != "release" || FeatureVersion(WithFeatureVersion(trial, "release")) != "release" || FeatureVersion(WithFeatureVersion(trial, "Trial")) != "release" {
		t.Fatal("only trial has a separate configuration")
	}
	for _, ctx := range []context.Context{release, trial, dev} {
		f, err := s.GetFeature(ctx, "notebook")
		if err != nil || f.Revision != 7 || !f.Enabled || f.Audience != "vip" || !f.Maintenance || !slices.Equal(f.VisiblePlacements, []string{"discover"}) {
			t.Fatal(f, err)
		}
		layout, err := s.HomeLayout(ctx)
		if err != nil || layout.Revision != 2 || !slices.Equal(layout.IDs, []string{"party", "notebook"}) {
			t.Fatal(layout, err)
		}
	}
	if code, err := s.ShareCode(release, "u"); err != nil || code != "old-share-code-123456789" {
		t.Fatal(code, err)
	}
	for _, table := range []string{"mini_ad_tickets", "mini_add_guide_pending", "mini_share_codes"} {
		var count int
		if err := db.QueryRow("SELECT COUNT(*) FROM " + table + " WHERE user_id='u' AND version='release'").Scan(&count); err != nil || count != 1 {
			t.Fatal(table, count, err)
		}
	}
	f, err := s.GetFeature(trial, "notebook")
	if err != nil {
		t.Fatal(err)
	}
	f.Enabled = false
	first, err := s.UpdateFeature(trial, f.ID, "owner", 7, f.FeatureSettings)
	if err != nil || first.Revision != 8 || first.LastChangeID <= 8 {
		t.Fatal(first, err)
	}
	if _, err = s.UpdateFeature(trial, f.ID, "owner", 7, f.FeatureSettings); !errors.Is(err, ErrFeatureChanged) {
		t.Fatal(err)
	}
	if _, err = s.UpdateHomeLayout(trial, "owner", HomeLayout{IDs: []string{"party"}, Revision: 2}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateHomeLayout(dev, "owner", HomeLayout{IDs: []string{"fishing"}, Revision: 2}); err != nil {
		t.Fatal(err)
	}
	s, err = Open(db)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		ctx     context.Context
		enabled bool
		rev     int
		last    int64
		card    string
	}{
		{release, true, 7, 8, "fishing"}, {dev, true, 7, 8, "fishing"}, {trial, false, 8, first.LastChangeID, "party"},
	} {
		all, err := s.ListAdminFeatures(tc.ctx)
		if err != nil {
			t.Fatal(err)
		}
		i := slices.IndexFunc(all, func(item Feature) bool { return item.ID == "notebook" })
		if i < 0 || all[i].Enabled != tc.enabled || all[i].Revision != tc.rev || all[i].LastChangeID != tc.last {
			t.Fatalf("%s admin: %+v", FeatureVersion(tc.ctx), all)
		}
		public, err := s.ListFeatures(tc.ctx)
		if err != nil || public[i].Enabled != tc.enabled || public[i].Revision != tc.rev || public[i].LastChangeID != 0 {
			t.Fatal(public, err)
		}
		layout, err := s.HomeLayout(tc.ctx)
		if err != nil || layout.Revision != 3 || !slices.Equal(layout.IDs, []string{tc.card}) {
			t.Fatal(layout, err)
		}
	}
}

func TestHomeLayoutOmitsRetiredCards(t *testing.T) {
	s, ctx := rewardsStore(t), context.Background()
	defaults, err := s.HomeLayout(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`INSERT INTO mini_home_layout_changes(version,revision,cards,operator_id,created_at)
		VALUES ('release',4,'["party","retired","listening"]','owner',100), ('trial',2,'["retired"]','owner',200)`); err != nil {
		t.Fatal(err)
	}
	layout, err := s.HomeLayout(ctx)
	if err != nil || layout.Revision != 4 || !slices.Equal(layout.IDs, []string{"party", "listening"}) {
		t.Fatal(layout, err)
	}
	trial, err := s.HomeLayout(WithFeatureVersion(ctx, "trial"))
	if err != nil || trial.Revision != 2 || !slices.Equal(trial.IDs, defaults.IDs) {
		t.Fatal(trial, err)
	}
}

func TestFeatureVersionMigrationRollsBack(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	// Simulate a failed DDL step after the settings copy.
	if _, err := db.Exec(`
		CREATE TABLE mini_feature_settings(feature_id TEXT PRIMARY KEY,settings TEXT,revision INTEGER);
		INSERT INTO mini_feature_settings VALUES('notebook','{}',7);
		CREATE TABLE mini_home_layout_changes(revision INTEGER PRIMARY KEY,cards TEXT,operator_id TEXT,created_at INTEGER);
		CREATE TABLE mini_home_layout_changes_old(dummy TEXT);`); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(db); err == nil {
		t.Fatal("expected migration failure")
	}
	var columns, rev int
	if err := db.QueryRow(`SELECT (SELECT COUNT(*) FROM pragma_table_info('mini_feature_settings')),revision
		FROM mini_feature_settings WHERE feature_id='notebook'`).Scan(&columns, &rev); err != nil || columns != 3 || rev != 7 {
		t.Fatal(columns, rev, err)
	}
}

func TestFeatureVersionBatchAuditAndUndo(t *testing.T) {
	s, ctx := rewardsStore(t), context.Background()
	trial := WithFeatureVersion(ctx, "trial")
	zero, one := 0, 1
	for _, tc := range []struct {
		ctx      context.Context
		operator string
	}{{trial, "owner"}, {ctx, "u"}} {
		changed, err := s.SetFeatureSwitches(tc.ctx, tc.operator, []FeatureSwitchTarget{{ID: "notebook", Revision: &zero}}, false, false)
		if err != nil || len(changed) != 1 || changed[0].Revision != 1 {
			t.Fatal(changed, err)
		}
	}
	target := []FeatureSwitchTarget{{ID: "notebook", Revision: &one}}
	if _, err := s.SetFeatureSwitches(trial, "u", target, true, true); !errors.Is(err, ErrFeatureChanged) {
		t.Fatal(err)
	}
	if _, err := s.SetFeatureSwitches(trial, "owner", target, true, true); err != nil {
		t.Fatal(err)
	}
	f, err := s.GetFeature(ctx, "notebook")
	if err != nil || f.Enabled || f.Revision != 1 {
		t.Fatal(f, err)
	}
	if _, err = s.SetFeatureSwitches(ctx, "u", target, true, true); err != nil {
		t.Fatal(err)
	}
}

func TestFeatureVersionRewardCredentials(t *testing.T) {
	s, ctx := rewardsStore(t), context.Background()
	trial := WithFeatureVersion(ctx, "trial")
	now, session := time.Now(), [32]byte{1}
	for _, variant := range []context.Context{ctx, trial} {
		ad := FeatureSettings{Enabled: true, VisiblePlacements: []string{"points"}, Audience: "signed_in", RewardedAd: &RewardedAdSettings{"adunit-test", 50, 1, 0}}
		if _, err := s.UpdateFeature(variant, RewardedAdID, "owner", 0, ad); err != nil {
			t.Fatal(err)
		}
		if _, err := s.UpdateFeature(variant, "add-guide", "owner", 0, FeatureSettings{Enabled: true, VisiblePlacements: []string{"home"}, Audience: "all"}); err != nil {
			t.Fatal(err)
		}
	}
	ticket, err := s.StartAd(trial, "u", roles.Normal, session, 1, now)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(3 * time.Second)
	if gain, err := s.ClaimAd(ctx, "u", roles.Normal, session, ticket, now); !errors.Is(err, ErrAdTicket) || gain != 0 {
		t.Fatal(gain, err)
	}
	if gain, err := s.ClaimAd(trial, "u", roles.Normal, session, ticket, now); err != nil || gain != 50 {
		t.Fatal(gain, err)
	}
	if _, err := s.StartAd(ctx, "u", roles.Normal, session, 1, now); !errors.Is(err, ErrAdLimit) {
		t.Fatal(err)
	}
	if _, err := s.ObserveAddGuide(trial, "u", roles.Normal, "home", session, false, now); err != nil {
		t.Fatal(err)
	}
	if got, err := s.ObserveAddGuide(ctx, "u", roles.Normal, "home", session, true, now); err != nil || got.Gain != 0 {
		t.Fatal(got, err)
	}
	if got, err := s.ObserveAddGuide(trial, "u", roles.Normal, "home", session, true, now); err != nil || got.Gain != 500 {
		t.Fatal(got, err)
	}
	code, err := s.ShareCode(trial, "u")
	if err != nil {
		t.Fatal(err)
	}
	releaseCode, err := s.ShareCode(ctx, "u")
	if err != nil || code == releaseCode {
		t.Fatal(code, releaseCode, err)
	}
	if err = s.CreditShare(ctx, code, "other", false, now); err != nil {
		t.Fatal(err)
	}
	if w, err := s.Wallet(ctx, "u", now); err != nil || w.Balance != 550 {
		t.Fatal(w, err)
	}
	if err = s.CreditShare(trial, code, "other", false, now); err != nil {
		t.Fatal(err)
	}
	if err = s.CreditShare(ctx, releaseCode, "other", false, now); err != nil {
		t.Fatal(err)
	}
	if w, err := s.Wallet(ctx, "u", now); err != nil || w.Balance != 560 {
		t.Fatal(w, err)
	}
}

func TestFeatureVersionAdClaimsPreserveOtherTickets(t *testing.T) {
	s, release := rewardsStore(t), context.Background()
	trial := WithFeatureVersion(release, "trial")
	now, session := time.Now(), [32]byte{2}
	start := func(ctx context.Context, reward int) string {
		t.Helper()
		settings := FeatureSettings{Enabled: true, VisiblePlacements: []string{"points"}, Audience: "signed_in",
			RewardedAd: &RewardedAdSettings{"adunit-test", reward, 2, 0}}
		f, err := s.UpdateFeature(ctx, RewardedAdID, "owner", 0, settings)
		if err != nil {
			t.Fatal(err)
		}
		ticket, err := s.StartAd(ctx, "u", roles.Normal, session, f.Revision, now)
		if err != nil {
			t.Fatal(err)
		}
		return ticket
	}
	first, second := start(release, 20), start(trial, 40)
	now = now.Add(3 * time.Second)
	if gain, err := s.ClaimAd(release, "u", roles.Normal, session, first, now); err != nil || gain != 20 {
		t.Fatal(gain, err)
	}
	if gain, err := s.ClaimAd(trial, "u", roles.Normal, session, second, now); err != nil || gain != 40 {
		t.Fatal("release settlement invalidated a trial ticket", gain, err)
	}
	if _, err := s.StartAd(release, "u", roles.Normal, session, 1, now); !errors.Is(err, ErrAdLimit) {
		t.Fatalf("account-wide daily limit should still apply: %v", err)
	}
}
