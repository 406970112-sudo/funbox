package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"
)

const (
	ThemeDefault = "default"
	ThemeWinter  = "winter"
	ThemeNewYear = "new-year"
)

var (
	ErrThemeInvalid = errors.New("invalid mini-program theme")
	ErrThemeChanged = errors.New("mini-program theme settings changed")
)

type ThemeSettings struct {
	DefaultTheme string     `json:"defaultTheme"`
	Revision     int        `json:"revision"`
	UpdatedBy    string     `json:"updatedBy,omitempty"`
	UpdatedAt    *time.Time `json:"updatedAt,omitempty"`
}

var festivalThemeIDs = []string{
	ThemeNewYear, "new-years-day", "valentine", "lantern", "womens-day", "arbor", "qingming",
	"labour", "mothers-day", "children", "dragon-boat", "qixi", "teachers-day",
	"mid-autumn", "national-day", "double-ninth", "halloween", "christmas",
}

func IsValidTheme(id string) bool {
	return id == ThemeDefault || id == ThemeWinter || slices.Contains(festivalThemeIDs, id)
}

func (s *Store) GetTheme(ctx context.Context) (ThemeSettings, error) {
	return getTheme(ctx, s.db)
}

func (s *Store) UpdateTheme(ctx context.Context, operatorID string, revision int, defaultTheme string) (ThemeSettings, error) {
	if !IsValidTheme(defaultTheme) {
		return ThemeSettings{}, ErrThemeInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return ThemeSettings{}, err
	}
	defer tx.Rollback()

	current, err := getTheme(ctx, tx)
	if err != nil {
		return ThemeSettings{}, err
	}
	if revision != current.Revision {
		return ThemeSettings{}, ErrThemeChanged
	}
	if current.DefaultTheme == defaultTheme {
		return current, nil
	}

	now := time.Now().UnixMilli()
	nextRevision := current.Revision + 1
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_theme_settings (singleton, default_theme, revision, updated_by, updated_at)
		VALUES (1, ?, ?, ?, ?)
		ON CONFLICT(singleton) DO UPDATE SET default_theme = excluded.default_theme, revision = excluded.revision,
			updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
		defaultTheme, nextRevision, operatorID, now)
	if err != nil {
		return ThemeSettings{}, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_theme_changes (operator_id, previous_theme, default_theme, created_at)
		VALUES (?, ?, ?, ?)`, operatorID, current.DefaultTheme, defaultTheme, now)
	if err != nil {
		return ThemeSettings{}, err
	}
	if err := tx.Commit(); err != nil {
		return ThemeSettings{}, err
	}
	updatedAt := time.UnixMilli(now).UTC()
	return ThemeSettings{
		DefaultTheme: defaultTheme,
		Revision:     nextRevision,
		UpdatedBy:    operatorID,
		UpdatedAt:    &updatedAt,
	}, nil
}

func getTheme(ctx context.Context, db rowQueryer) (ThemeSettings, error) {
	var settings ThemeSettings
	var updatedAt int64
	err := db.QueryRowContext(ctx, `SELECT default_theme, revision, updated_by, updated_at FROM mini_theme_settings WHERE singleton = 1`).
		Scan(&settings.DefaultTheme, &settings.Revision, &settings.UpdatedBy, &updatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ThemeSettings{DefaultTheme: ThemeDefault, Revision: 0}, nil
	}
	if err != nil {
		return ThemeSettings{}, err
	}
	if !IsValidTheme(settings.DefaultTheme) {
		settings.DefaultTheme = ThemeDefault
	}
	if updatedAt > 0 {
		ts := time.UnixMilli(updatedAt).UTC()
		settings.UpdatedAt = &ts
	}
	return settings, nil
}
