package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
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
