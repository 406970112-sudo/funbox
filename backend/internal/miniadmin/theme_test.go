package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"testing"

	_ "modernc.org/sqlite"
)

func TestThemeStoreDefaultsUpdatesAndConflicts(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	store, err := Open(db)
	if err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()
	initial, err := store.GetTheme(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if initial.DefaultTheme != ThemeDefault || initial.Revision != 0 {
		t.Fatalf("unexpected initial theme: %+v", initial)
	}

	if _, err := store.UpdateTheme(ctx, "admin-1", 0, "invalid"); !errors.Is(err, ErrThemeInvalid) {
		t.Fatalf("expected ErrThemeInvalid, got %v", err)
	}

	// No-op update to the same theme keeps revision unchanged.
	noop, err := store.UpdateTheme(ctx, "admin-1", 0, ThemeDefault)
	if err != nil {
		t.Fatal(err)
	}
	if noop.Revision != 0 {
		t.Fatalf("expected revision 0 on no-op, got %+v", noop)
	}

	updated, err := store.UpdateTheme(ctx, "admin-1", 0, ThemeWinter)
	if err != nil {
		t.Fatal(err)
	}
	if updated.DefaultTheme != ThemeWinter || updated.Revision != 1 || updated.UpdatedBy != "admin-1" || updated.UpdatedAt == nil {
		t.Fatalf("unexpected updated theme: %+v", updated)
	}

	// Stale revision fails with ErrThemeChanged.
	if _, err := store.UpdateTheme(ctx, "admin-2", 0, ThemeDefault); !errors.Is(err, ErrThemeChanged) {
		t.Fatalf("expected ErrThemeChanged, got %v", err)
	}

	persisted, err := store.GetTheme(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if persisted.DefaultTheme != ThemeWinter || persisted.Revision != 1 {
		t.Fatalf("unexpected persisted theme: %+v", persisted)
	}

	reverted, err := store.UpdateTheme(ctx, "admin-2", 1, ThemeDefault)
	if err != nil {
		t.Fatal(err)
	}
	if reverted.DefaultTheme != ThemeDefault || reverted.Revision != 2 || reverted.UpdatedBy != "admin-2" {
		t.Fatalf("unexpected reverted theme: %+v", reverted)
	}
}
