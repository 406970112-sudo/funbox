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
	ErrTopUpInvalid   = errors.New("invalid points top-up")
	ErrTopUpSelf      = errors.New("cannot manage own points")
	ErrBalanceChanged = errors.New("points balance changed")
	ErrTopUpConflict  = errors.New("points top-up request already used")
)

type PointsAdjustment struct {
	Operation       string `json:"operation"`
	ExpectedBalance *int   `json:"expectedBalance"`
	RequestID       string `json:"requestId"`
	Amount          int    `json:"amount"`
	Reason          string `json:"reason"`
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

func checkPointsOperator(ctx context.Context, tx *sql.Tx, operatorID string) error {
	grant, err := getGrant(ctx, tx, operatorID)
	if err != nil {
		return err
	}
	if !slices.Contains(grant.Permissions, UsersPoints) {
		return ErrPermissionInvalid
	}
	return nil
}

func checkPointsAccess(ctx context.Context, tx *sql.Tx, operatorID, uid string) error {
	if err := checkPointsOperator(ctx, tx, operatorID); err != nil {
		return err
	}
	if operatorID == uid {
		return ErrTopUpSelf
	}
	return requireUser(ctx, tx, uid)
}

// Latest remains the latest credit for older clients. The ledger shows both directions.
func (s *Store) AdminPoints(ctx context.Context, operatorID, uid string, request *PointsAdjustment) (AdminPoints, error) {
	var result AdminPoints
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	if err := checkPointsAccess(ctx, tx, operatorID, uid); err != nil {
		return result, err
	}
	now := time.Now()
	if request != nil {
		if err := insertAdjustment(ctx, tx, operatorID, uid, *request, now); err != nil {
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
		WHERE user_id=? AND direction=1 ORDER BY id DESC LIMIT 1`, uid).Scan(&latest.Amount, &latest.Reason, &latest.OperatorID, &created)
	if err == nil {
		latest.CreatedAt = time.Unix(created, 0).UTC()
		result.Latest = &latest
	} else if !errors.Is(err, sql.ErrNoRows) {
		return result, err
	}
	return result, tx.Commit()
}

func validCredit(amount int, requestID, reason string) bool {
	return amount >= 1 && amount <= 1000000 && requestID != "" && len(requestID) <= 100 && utf8.RuneCountInString(reason) <= 100
}

func insertAdjustment(ctx context.Context, tx *sql.Tx, operatorID, uid string, in PointsAdjustment, now time.Time) error {
	in.RequestID = strings.TrimSpace(in.RequestID)
	in.Reason = strings.TrimSpace(in.Reason)
	if !validCredit(in.Amount, in.RequestID, in.Reason) || strings.HasPrefix(in.RequestID, batchPrefix) {
		return ErrTopUpInvalid
	}
	direction := 1
	switch in.Operation {
	case "", "credit": // Legacy clients omit operation on top-up.
	case "deduct":
		if in.Reason == "" || in.ExpectedBalance == nil {
			return ErrTopUpInvalid
		}
		direction = -1
	default:
		return ErrTopUpInvalid
	}
	var previousUser, previousReason string
	var previousAmount int
	err := tx.QueryRowContext(ctx, `SELECT user_id, direction*amount, reason FROM mini_points_topups
		WHERE operator_id=? AND request_id=?`, operatorID, in.RequestID).Scan(&previousUser, &previousAmount, &previousReason)
	if err == nil {
		if previousUser != uid || previousAmount != direction*in.Amount || previousReason != in.Reason {
			return ErrTopUpConflict
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	// A retry must succeed even if the original deduction emptied the wallet.
	if direction < 0 {
		wallet, err := summary(ctx, tx, uid, now)
		if err != nil {
			return err
		}
		if wallet.Balance-wallet.Held < in.Amount {
			return ErrInsufficient
		}
		if wallet.Balance != *in.ExpectedBalance {
			return ErrBalanceChanged
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_points_topups
		(user_id,operator_id,request_id,amount,direction,reason,created,after_point_id)
		VALUES(?,?,?,?,?,?,?,(SELECT COALESCE(MAX(id),0) FROM mini_points WHERE user_id=?))`,
		uid, operatorID, in.RequestID, in.Amount, direction, in.Reason, now.Unix(), uid)
	return err
}
