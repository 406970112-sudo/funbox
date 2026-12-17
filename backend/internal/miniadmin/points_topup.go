package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	ErrTopUpInvalid  = errors.New("invalid points top-up")
	ErrTopUpSelf     = errors.New("cannot top up own account")
	ErrTopUpConflict = errors.New("points top-up request already used")
)

type TopUpRequest struct {
	RequestID string `json:"requestId"`
	Amount    int    `json:"amount"`
	Reason    string `json:"reason"`
}

type TopUpRecord struct {
	Amount     int       `json:"amount"`
	Reason     string    `json:"reason"`
	OperatorID string    `json:"operatorId"`
	CreatedAt  time.Time `json:"createdAt"`
}

type AdminPoints struct {
	Balance int          `json:"balance"`
	Latest  *TopUpRecord `json:"latest,omitempty"`
}

// AdminPoints returns the current balance and latest credit without exposing
// the user's redemption history. A nil request only reads the account.
func (s *Store) AdminPoints(ctx context.Context, operatorID, uid string, request *TopUpRequest) (AdminPoints, error) {
	var result AdminPoints
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	grant, err := getGrant(ctx, tx, operatorID)
	if err != nil {
		return result, err
	}
	if !slices.Contains(grant.Permissions, UsersPoints) {
		return result, ErrPermissionInvalid
	}
	if operatorID == uid {
		return result, ErrTopUpSelf
	}
	if err := requireUser(ctx, tx, uid); err != nil {
		return result, err
	}
	now := time.Now()
	if request != nil {
		if err := insertTopUp(ctx, tx, operatorID, uid, *request, now); err != nil {
			return result, err
		}
	}
	wallet, err := summary(ctx, tx, uid, now)
	if err != nil {
		return result, err
	}
	result.Balance = wallet.Balance
	var latest TopUpRecord
	var created int64
	err = tx.QueryRowContext(ctx, `SELECT amount, reason, operator_id, created FROM mini_points_topups
		WHERE user_id=? ORDER BY id DESC LIMIT 1`, uid).Scan(&latest.Amount, &latest.Reason, &latest.OperatorID, &created)
	if err == nil {
		latest.CreatedAt = time.Unix(created, 0).UTC()
		result.Latest = &latest
	} else if !errors.Is(err, sql.ErrNoRows) {
		return result, err
	}
	return result, tx.Commit()
}

func insertTopUp(ctx context.Context, tx *sql.Tx, operatorID, uid string, in TopUpRequest, now time.Time) error {
	in.RequestID = strings.TrimSpace(in.RequestID)
	in.Reason = strings.TrimSpace(in.Reason)
	if in.Amount < 1 || in.Amount > 1000000 || in.RequestID == "" || len(in.RequestID) > 100 || utf8.RuneCountInString(in.Reason) > 100 {
		return ErrTopUpInvalid
	}
	var previousUser, previousReason string
	var previousAmount int
	err := tx.QueryRowContext(ctx, `SELECT user_id, amount, reason FROM mini_points_topups
		WHERE operator_id=? AND request_id=?`, operatorID, in.RequestID).Scan(&previousUser, &previousAmount, &previousReason)
	if err == nil {
		if previousUser != uid || previousAmount != in.Amount || previousReason != in.Reason {
			return ErrTopUpConflict
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_points_topups
		(user_id,operator_id,request_id,amount,reason,created,after_point_id)
		VALUES(?,?,?,?,?,?,(SELECT COALESCE(MAX(id),0) FROM mini_points WHERE user_id=?))`,
		uid, operatorID, in.RequestID, in.Amount, in.Reason, now.Unix(), uid)
	return err
}
