package miniadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

type FeatureSwitchTarget struct {
	ID       string `json:"id"`
	Revision *int   `json:"revision"`
}

// SetFeatureSwitches changes only the master switches. A stale row rolls back
// the entire selection, including its per-feature audit records.
func (s *Store) SetFeatureSwitches(ctx context.Context, operatorID string, items []FeatureSwitchTarget, enabled, undo bool) ([]Feature, error) {
	if len(items) == 0 || len(items) > len(featureCatalog) {
		return nil, ErrFeatureInvalid
	}
	seen := make(map[string]bool, len(items))
	for _, item := range items {
		if item.ID == "" || seen[item.ID] || item.Revision == nil || *item.Revision < 0 {
			return nil, ErrFeatureInvalid
		}
		seen[item.ID] = true
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	changed := make([]Feature, 0, len(items))
	for _, item := range items {
		current, err := getFeature(ctx, tx, item.ID)
		if err != nil {
			return nil, err
		}
		if current.Revision != *item.Revision {
			return nil, ErrFeatureChanged
		}
		if current.Enabled == enabled {
			continue
		}
		settings := current.FeatureSettings
		settings.Enabled = enabled
		if undo {
			if err := checkPreviousSwitch(ctx, tx, item.ID, operatorID, settings); err != nil {
				return nil, err
			}
		} else if item.ID == RewardedAdID && enabled {
			// Opening an ad task normally requires the dedicated ad editor.
			return nil, ErrFeatureInvalid
		}
		updated, err := saveFeature(ctx, tx, current, operatorID, settings)
		if err != nil {
			return nil, err
		}
		changed = append(changed, updated)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return changed, nil
}

// Undo may only reverse this operator's latest switch-only edit, including
// when restoring an ad that was enabled immediately before the batch.
func checkPreviousSwitch(ctx context.Context, tx *sql.Tx, id, operatorID string, target FeatureSettings) error {
	var previous, operator string
	err := tx.QueryRowContext(ctx, `SELECT previous_settings, operator_id FROM mini_feature_changes
		WHERE version = ? AND feature_id = ? ORDER BY id DESC LIMIT 1`, FeatureVersion(ctx), id).Scan(&previous, &operator)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrFeatureChanged
	}
	if err != nil {
		return err
	}
	expected, err := json.Marshal(target)
	if err != nil {
		return err
	}
	if operator != operatorID || previous != string(expected) {
		return ErrFeatureChanged
	}
	return nil
}
