package miniadmin

import (
	"context"
	"database/sql"
	"slices"
	"strings"
	"testing"
)

func TestJokerEntryTemplateAndRematch(t *testing.T) {
	ctx, s := context.Background(), rewardsStore(t)
	const key = "game.joker"
	page, ok := TemplateEntry(key)
	if !ok || page.Feature != "joker" || !page.NoCover || page.Route != "packages/three-card/joker/index" {
		t.Fatal(page)
	}
	layout, err := s.HomeLayout(ctx)
	if err != nil || slices.Contains(layout.IDs, page.Feature) {
		t.Fatal(layout, err)
	}
	layout.IDs = []string{"sangong", page.Feature}
	if _, err = s.UpdateHomeLayout(ctx, "owner", layout); err != nil {
		t.Fatal(err)
	}
	template, _, err := s.PublishedTemplate(ctx, key, 3)
	if err != nil || template.Contract != 3 || template.Spec.Blocks[5]["onTap"] != "nextAct" {
		t.Fatal(template, err)
	}
	template.Spec.Blocks[5]["next"] = "进入下一幕"
	if _, err = s.SaveTemplate(ctx, key, "owner", TemplateDraft{Base: 1, Spec: template.Spec}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err = s.PublishTemplate(ctx, key, "owner", 2, 1); err != nil {
		t.Fatal(err)
	}
	// Layout and template publication must not enable any game.
	game, err := s.GetFeature(ctx, page.Feature)
	if err != nil || game.Enabled || game.Revision != 0 || game.Audience != "all" ||
		!slices.Equal(game.Placements, []string{"home", "discover", "recent"}) {
		t.Fatal(game, err)
	}
	game.Enabled = true
	game.Audience = "signed_in"
	game.VisiblePlacements = []string{"recent"}
	for _, maintenance := range []bool{false, true} {
		game.Maintenance = maintenance
		game, err = s.UpdateFeature(ctx, game.ID, "owner", game.Revision, game.FeatureSettings)
		if err != nil || game.Allows("") || !game.Allows("normal") {
			t.Fatal(game, err)
		}
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		for _, placement := range game.Placements {
			allowed, err := RematchAllowed(ctx, tx, game.ID, placement)
			if err != nil || allowed != (!maintenance && placement == "recent") {
				tx.Rollback()
				t.Fatal(placement, allowed, err)
			}
		}
		if err = tx.Rollback(); err != nil {
			t.Fatal(err)
		}
	}
	other, err := s.GetFeature(ctx, "sangong")
	if err != nil || other.Enabled || other.Revision != 0 {
		t.Fatal(other, err)
	}
}

func TestJokerLedgerMigration(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	prior := strings.Replace(pointsSchema, ",'joker'", "", 1)
	_, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT, role TEXT DEFAULT 'normal');
		INSERT INTO users(id) VALUES ('u');` + prior + `
		INSERT INTO mini_points(id,user_id,delta,created,match_id,game,day,theme) VALUES
		(2,'u',10,1000,NULL,NULL,'2026-12-10',NULL),
		(4,'u',-6,1001,NULL,NULL,NULL,'winter'),
		(7,'u',-2,1002,'old','sangong',NULL,NULL);`)
	if err != nil {
		t.Fatal(err)
	}
	const insert = "INSERT INTO mini_points(user_id,delta,created,match_id,game) VALUES ('u',8,1003,'new','joker')"
	if _, err = db.Exec(insert); err == nil {
		t.Fatal("old schema should reject the new game")
	}
	for pass := 0; pass < 2; pass++ {
		if _, err = Open(db); err != nil {
			t.Fatal(err)
		}
		_, err = db.Exec(insert)
		if (err == nil) != (pass == 0) {
			t.Fatalf("pass %d, expected one settlement per match and user: %v", pass, err)
		}
		var count int
		err = db.QueryRow(`SELECT COUNT(*) FROM mini_points_ledger WHERE user_id='u' AND (
			(point_id=2 AND day='2026-12-10' AND delta=10 AND created=1000) OR
			(point_id=4 AND theme='winter' AND delta=-6 AND created=1001) OR
			(point_id=7 AND source='match-sangong' AND delta=-2 AND created=1002) OR
			(point_id=8 AND source='match-joker' AND delta=8 AND created=1003))`).Scan(&count)
		if err != nil || count != 4 {
			t.Fatal("unexpected ledger after migration", count, err)
		}
	}
}
