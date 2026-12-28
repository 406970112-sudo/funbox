package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"

	"my-first-expo-app/backend/internal/roles"
)

var ErrGuideClosed = errors.New("add guide unavailable")

type AddGuideResult struct {
	Claimed bool `json:"claimed"`
	Gain    int  `json:"gain"`
	Balance int  `json:"balance"`
}

// ObserveAddGuide accepts a client observation, not a WeChat attestation.
// Only a false -> true transition during the same login can earn points.
// Once settled the account's primary key permanently prevents a second award.
func (s *Store) ObserveAddGuide(ctx context.Context, uid string, role roles.Role, placement string, session [32]byte, added bool, now time.Time) (AddGuideResult, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return AddGuideResult{}, err
	}
	defer tx.Rollback()
	result, err := ObserveAddGuideTx(ctx, tx, uid, role, placement, session, added, now)
	if err != nil {
		return AddGuideResult{}, err
	}
	return result, tx.Commit()
}

// ObserveAddGuideTx lets an active points match extend its hold and update the
// room in the same transaction as the normal account-wide claim.
func ObserveAddGuideTx(ctx context.Context, tx *sql.Tx, uid string, role roles.Role, placement string, session [32]byte, added bool, now time.Time) (AddGuideResult, error) {
	var result AddGuideResult
	feature, err := getFeature(ctx, tx, "add-guide")
	if err != nil {
		return result, err
	}
	if !feature.Enabled || feature.Maintenance || !feature.Allows(role) || !slices.Contains(feature.VisiblePlacements, placement) {
		return result, ErrGuideClosed
	}
	// Concurrent logins may each observe the unadded state. Only a committed
	// award enters the ledger, and it supersedes all pending observations.
	var prepared bool
	err = tx.QueryRowContext(ctx, `SELECT
		EXISTS(SELECT 1 FROM mini_add_guide WHERE user_id=?),
		EXISTS(SELECT 1 FROM mini_add_guide_pending WHERE user_id=? AND session_key=? AND version=?)`,
		uid, uid, session[:], FeatureVersion(ctx)).Scan(&result.Claimed, &prepared)
	if err != nil || result.Claimed {
		return result, err
	}
	if !added {
		if prepared {
			return result, nil
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO mini_add_guide_pending(user_id,session_key,version) VALUES(?,?,?)`, uid, session[:], FeatureVersion(ctx))
		if err != nil {
			return result, err
		}
		return result, nil
	}
	if !prepared {
		return result, nil
	}
	err = tx.QueryRowContext(ctx, `INSERT INTO mini_add_guide(user_id,created,after_point_id,after_topup_id)
		SELECT ?, ?, COALESCE((SELECT MAX(id) FROM mini_points WHERE user_id=?),0),
			COALESCE((SELECT MAX(id) FROM mini_points_topups WHERE user_id=?),0)
		RETURNING amount`, uid, now.Unix(), uid, uid).Scan(&result.Gain)
	if err != nil {
		return AddGuideResult{}, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM mini_add_guide_pending WHERE user_id=?", uid); err != nil {
		return AddGuideResult{}, err
	}
	wallet, err := summary(ctx, tx, uid, now)
	if err != nil {
		return AddGuideResult{}, err
	}
	result.Balance, result.Claimed = wallet.Balance-wallet.Held, true
	return result, nil
}
