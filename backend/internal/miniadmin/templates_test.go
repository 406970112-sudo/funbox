package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"slices"
	"testing"

	_ "modernc.org/sqlite"
)

func TestTemplatePersistenceAndConcurrentEdit(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "pilot.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	const page = "meetups.list"
	initial, _, err := s.PublishedTemplate(ctx, page, 1)
	if err != nil {
		t.Fatal(err)
	}
	initial.Spec.Blocks[0]["title"] = "另约时间"
	draft := TemplateDraft{Base: 1, Spec: initial.Spec}
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() { _, err := s.SaveTemplate(ctx, page, "editor", draft, 0); results <- err }()
	}
	a, b := <-results, <-results
	if !(a == nil && errors.Is(b, ErrTemplateConflict) || b == nil && errors.Is(a, ErrTemplateConflict)) {
		t.Fatalf("concurrent edits: %v, %v", a, b)
	}
	draft.Base = 2
	duplicate, err := s.SaveTemplate(ctx, page, "other", draft, 0)
	if err != nil || duplicate.Revision != 2 || duplicate.By != "editor" {
		t.Fatal(duplicate, err)
	}
	if _, err = s.PublishTemplate(ctx, page, "approver", 2, 1); err != nil {
		t.Fatal(err)
	}
	if _, err = s.PublishTemplate(ctx, page, "approver", 2, 2); !errors.Is(err, ErrTemplateConflict) {
		t.Fatal("duplicate release", err)
	}
	reopened, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	rev, release, err := reopened.PublishedTemplate(ctx, page, 2)
	if err != nil || rev.Spec.Blocks[0]["title"] != "另约时间" || release != 2 {
		t.Fatal(rev, release, err)
	}
	cached, current, err := reopened.PublishedTemplateSince(ctx, page, 2, rev.Revision)
	if err != nil || current != release || cached.Revision != rev.Revision || cached.Contract != rev.Contract || cached.Page != page || cached.Spec.Blocks != nil {
		t.Fatal("cache hit should return only the published metadata", cached, current, err)
	}
	updated, current, err := reopened.PublishedTemplateSince(ctx, page, 2, initial.Revision)
	if err != nil || current != release || updated.Revision != rev.Revision || updated.Spec.Blocks[0]["title"] != "另约时间" {
		t.Fatal("old revision should get the full publication", updated, current, err)
	}
	h, err := reopened.TemplateHistory(ctx, page)
	if err != nil || len(h.Revisions) != 2 || len(h.Releases) != 2 || h.Revisions[1].Spec.Blocks[0]["title"] == rev.Spec.Blocks[0]["title"] {
		t.Fatal(h, err)
	}
}
func TestPilotValidation(t *testing.T) {
	const key = "meetups.list"
	for _, bad := range []func(*TemplateSpec){
		func(s *TemplateSpec) { s.Page = "feedback.history" },
		func(s *TemplateSpec) { s.Blocks[0]["title"] = " " },
		func(s *TemplateSpec) { s.Blocks[1]["onChange"] = "js" },
		func(s *TemplateSpec) { s.Blocks[2]["showMembers"] = "true" },
		func(s *TemplateSpec) { s.Blocks[2]["source"] = "account" },
		func(s *TemplateSpec) { s.Blocks[3]["url"] = "remote" },
		func(s *TemplateSpec) { s.Blocks = s.Blocks[:3] },
		func(s *TemplateSpec) { s.Blocks = append(s.Blocks, map[string]any{"type": "notice", "text": "tail"}) },
	} {
		spec, err := defaultTemplate(key)
		if err != nil {
			t.Fatal(err)
		}
		bad(&spec)
		if _, _, err = validateTemplate(key, spec, ""); !errors.Is(err, ErrTemplateInvalid) {
			t.Fatal(spec, err)
		}
	}
}

func TestLedgerReadsOlderControls(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	const key = "ledger.overview"
	if _, err := db.Exec(`UPDATE mini_template_revisions
		SET spec=json_set(spec,'$.blocks[3].banquet','old','$.blocks[0].net','自定义差额')
		WHERE page=? AND revision=1`, key); err != nil {
		t.Fatal(err)
	}
	r, _, err := s.PublishedTemplate(context.Background(), key, 3)
	if err != nil || r.Spec.Blocks[0]["net"] != "自定义差额" || r.Spec.Blocks[3]["banquet"] != nil {
		t.Fatal(r, err)
	}
	r.Spec.Blocks[3]["banquet"] = "old"
	if _, _, err := validateTemplate(key, r.Spec, ""); !errors.Is(err, ErrTemplateInvalid) {
		t.Fatal("unexpected legacy control in new draft", err)
	}
}

func TestGomokuReadsOlderModes(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	const key = "game.gomoku"
	if _, err := db.Exec(`UPDATE mini_template_revisions
		SET spec=json_set(json_remove(spec,'$.blocks[2].history'),'$.blocks[1].local','old','$.blocks[1].friend','邀请棋友')
		WHERE page=? AND revision=1`, key); err != nil {
		t.Fatal(err)
	}
	r, _, err := s.PublishedTemplate(context.Background(), key, 3)
	if err != nil {
		t.Fatal(err)
	}
	if r.Spec.Blocks[2]["history"] != "历史棋局" {
		t.Fatal(r.Spec.Blocks[2])
	}
	modes := r.Spec.Blocks[1]
	if modes["local"] != nil || modes["friend"] != "邀请棋友" || modes["ai"] != "人机练习" {
		t.Fatal(modes)
	}
	modes["local"] = "old"
	if _, _, err := validateTemplate(key, r.Spec, ""); !errors.Is(err, ErrTemplateInvalid) {
		t.Fatal("unexpected retired mode in new draft", err)
	}
}

func TestXiangqiReadsOlderSeats(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	const key = "game.xiangqi"
	if _, err := db.Exec(`UPDATE mini_template_revisions
		SET spec=json_set(spec,'$.blocks[2].history','最近牌局','$.blocks[3].sameScreen','old','$.blocks[3].invite','邀请棋友')
		WHERE page=? AND revision=1`, key); err != nil {
		t.Fatal(err)
	}
	r, _, err := s.PublishedTemplate(context.Background(), key, 3)
	if err != nil {
		t.Fatal(err)
	}
	if r.Spec.Blocks[2]["history"] != "历史棋局" {
		t.Fatal(r.Spec.Blocks[2])
	}
	seats := r.Spec.Blocks[3]
	if seats["sameScreen"] != nil || seats["invite"] != "邀请棋友" || seats["start"] != "开始对战" {
		t.Fatal(seats)
	}
	seats["sameScreen"] = "old"
	if _, _, err := validateTemplate(key, r.Spec, ""); !errors.Is(err, ErrTemplateInvalid) {
		t.Fatal("unexpected retired mode in new draft", err)
	}
}

func TestHistoryUpdatesLegacyCopyAndKeepsCustomText(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	s, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}
	const key = "score.history"
	if _, err := db.Exec(`UPDATE mini_template_revisions SET spec=json_set(spec,
		'$.blocks[0].kicker','自定义栏目','$.blocks[0].title','最近牌局',
		'$.blocks[0].subtitle','查看本人参与的已结算牌局，每页展示 5 场。')
		WHERE page=? AND revision=1`, key); err != nil {
		t.Fatal(err)
	}
	r, _, err := s.PublishedTemplate(context.Background(), key, 3)
	if err != nil {
		t.Fatal(err)
	}
	summary := r.Spec.Blocks[0]
	if summary["kicker"] != "自定义栏目" || summary["title"] != "最近战绩" || summary["subtitle"] != "回看牌局盈亏和游戏胜负。" {
		t.Fatal(summary)
	}
}

func TestSichuanEntryAndTemplateIndependentOfMahjongScore(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	const key = "game.sichuan"
	entry, ok := TemplateEntry(key)
	if !ok || entry.Feature != "sichuan" || !entry.NoCover || entry.Route != "packages/three-card/sichuan/index" {
		t.Fatal(entry)
	}
	game, err := s.GetFeature(ctx, entry.Feature)
	if err != nil || game.Enabled || game.Audience != "all" || !slices.Equal(game.Placements, []string{"home", "discover", "recent"}) {
		t.Fatal(game, err)
	}
	layout, err := s.HomeLayout(ctx)
	if err != nil || slices.Contains(layout.IDs, game.ID) {
		t.Fatal(layout, err)
	}
	layout.IDs = []string{game.ID}
	if _, err = s.UpdateHomeLayout(ctx, "owner", layout); err != nil {
		t.Fatal(err)
	}
	published, _, err := s.PublishedTemplate(ctx, key, 3)
	if err != nil || published.Contract != 3 || published.Spec.Blocks[4]["exchange"] != "换三张" {
		t.Fatal(published, err)
	}
	published.Spec.Blocks[4]["hu"] = "胡牌"
	if _, err = s.SaveTemplate(ctx, key, "owner", TemplateDraft{Base: 1, Spec: published.Spec}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err = s.PublishTemplate(ctx, key, "owner", 2, 1); err != nil {
		t.Fatal(err)
	}
	game, err = s.GetFeature(ctx, game.ID)
	if err != nil || game.Enabled || game.Revision != 0 {
		t.Fatal("layout or template publication opened game", game, err)
	}
	game.Enabled = true
	game.VisiblePlacements = []string{"recent"}
	game.Audience = "signed_in"
	if _, err = s.UpdateFeature(ctx, game.ID, "owner", 0, game.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	score, err := s.GetFeature(ctx, "mahjong")
	if err != nil || !score.Enabled || score.Revision != 0 || !slices.Equal(score.VisiblePlacements, []string{"home"}) {
		t.Fatal(score, err)
	}
}

func TestSangongFeatureAndTemplateIndependentOfThreeCard(t *testing.T) {
	s := rewardsStore(t)
	ctx := context.Background()
	const key = "game.sangong"
	entry, ok := TemplateEntry(key)
	if !ok || entry.Feature != "sangong" || !entry.NoCover || entry.Route != "packages/three-card/sangong/index" {
		t.Fatal(entry)
	}
	game, err := s.GetFeature(ctx, entry.Feature)
	if err != nil || game.Enabled || game.Audience != "all" || !slices.Equal(game.Placements, []string{"home", "discover", "recent"}) {
		t.Fatal(game, err)
	}
	layout, err := s.HomeLayout(ctx)
	if err != nil || slices.Contains(layout.IDs, game.ID) {
		t.Fatal(layout, err)
	}
	layout.IDs = []string{"three-card", game.ID}
	if _, err = s.UpdateHomeLayout(ctx, "owner", layout); err != nil {
		t.Fatal(err)
	}
	published, _, err := s.PublishedTemplate(ctx, key, 3)
	if err != nil || published.Contract != 3 || published.Spec.Blocks[4]["bet"] != "选择押注" {
		t.Fatal(published, err)
	}
	published.Spec.Blocks[4]["reveal"] = "亮出手牌"
	if _, err = s.SaveTemplate(ctx, key, "owner", TemplateDraft{Base: 1, Spec: published.Spec}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err = s.PublishTemplate(ctx, key, "owner", 2, 1); err != nil {
		t.Fatal(err)
	}
	game, err = s.GetFeature(ctx, game.ID)
	if err != nil || game.Enabled || game.Revision != 0 {
		t.Fatal("layout or template publication opened game", game, err)
	}
	game.Enabled = true
	game.VisiblePlacements = []string{"discover"}
	game.Audience = "signed_in"
	if _, err = s.UpdateFeature(ctx, game.ID, "owner", 0, game.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	three, err := s.GetFeature(ctx, "three-card")
	if err != nil || !three.Enabled || three.Revision != 0 || !slices.Equal(three.VisiblePlacements, three.Placements) {
		t.Fatal(three, err)
	}
	original, _, err := s.PublishedTemplate(ctx, "game.threeCard", 3)
	if err != nil || original.Spec.Blocks[4]["call"] != "跟注" || original.Spec.Blocks[4]["reveal"] != nil {
		t.Fatal(original, err)
	}
}

func TestTemplateCatalog(t *testing.T) {
	pilots, err := baseline.ReadDir("pilots")
	if err != nil {
		t.Fatal(err)
	}
	if len(templatePages) != len(pilots) {
		t.Fatalf("%d templates registered for %d embedded defaults", len(templatePages), len(pilots))
	}
	if !templatePages["account.addGuide"].Embedded || !templatePages["account.shareRewards"].Embedded {
		t.Fatal("add guide and share rewards must remain embedded components")
	}
	for key, entry := range templatePages {
		t.Run(key, func(t *testing.T) {
			spec, err := defaultTemplate(key)
			if err != nil {
				t.Fatal(err)
			}
			contract, actions, err := validateTemplate(key, spec, "")
			if err != nil || actions == nil || (entry.Sections() && contract != 3) {
				t.Fatalf("invalid baseline %d %v %v", contract, actions, err)
			}
			if entry.NoCover {
				if _, _, err := validateTemplate(key, spec, "digest"); err == nil {
					t.Fatal("unexpected cover")
				}
			}
			if len(entry.Movable) >= 2 {
				positions := map[string]int{}
				for i, b := range spec.Blocks {
					positions[b["type"].(string)] = i
				}
				i, j := positions[entry.Movable[0]], positions[entry.Movable[1]]
				spec.Blocks[i], spec.Blocks[j] = spec.Blocks[j], spec.Blocks[i]
				if _, _, err = validateTemplate(key, spec, ""); err != nil {
					t.Fatal("cannot move named sections", err)
				}
			}
			for _, b := range spec.Blocks {
				if action, ok := b["onTap"]; ok {
					b["onTap"] = "wx.request"
					if _, _, err := validateTemplate(key, spec, ""); err == nil {
						t.Fatal("unregistered action")
					}
					b["onTap"] = action
				}
			}
			spec.Blocks[1] = spec.Blocks[0]
			if _, _, err = validateTemplate(key, spec, ""); err == nil {
				t.Fatal("duplicate block accepted")
			}
		})
	}
}
