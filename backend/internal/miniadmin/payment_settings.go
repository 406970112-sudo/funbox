package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"
)

const paymentSchema = `CREATE TABLE IF NOT EXISTS mini_payment_settings (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL,
 sealed BLOB NOT NULL, verified_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mini_payment_changes (
 revision INTEGER PRIMARY KEY, operator_id TEXT NOT NULL, created_at INTEGER NOT NULL,
 credentials_changed INTEGER NOT NULL, products INTEGER NOT NULL
);`

var ErrPaymentConflict = errors.New("payment settings changed")

type PaymentRecord struct {
	Revision              int
	Sealed                []byte
	VerifiedAt, UpdatedAt int64
}

func (s *Store) PaymentRecord(ctx context.Context) (PaymentRecord, error) {
	var r PaymentRecord
	err := s.db.QueryRowContext(ctx, "SELECT revision,sealed,verified_at,updated_at FROM mini_payment_settings WHERE singleton=1").Scan(&r.Revision, &r.Sealed, &r.VerifiedAt, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return PaymentRecord{}, nil
	}
	return r, err
}

func (s *Store) SavePaymentRecord(ctx context.Context, uid string, prev int, sealed []byte, changed, resetVerification bool, count int) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	grant, err := getGrant(ctx, tx, uid)
	if err != nil {
		return err
	}
	if !grant.Owner && !slices.Contains(grant.Permissions, PaymentsManage) {
		return ErrPermissionInvalid
	}
	now := time.Now().Unix()
	var res sql.Result
	if prev == 0 {
		res, err = tx.ExecContext(ctx, `INSERT INTO mini_payment_settings(singleton,revision,sealed,updated_by,updated_at) VALUES(1,1,?,?,?) ON CONFLICT DO NOTHING`, sealed, uid, now)
	} else {
		res, err = tx.ExecContext(ctx, `UPDATE mini_payment_settings SET revision=revision+1,sealed=?,updated_by=?,updated_at=?,verified_at=CASE WHEN ? THEN 0 ELSE verified_at END WHERE singleton=1 AND revision=?`, sealed, uid, now, resetVerification, prev)
	}
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return ErrPaymentConflict
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO mini_payment_changes(revision,operator_id,created_at,credentials_changed,products) VALUES(?,?,?,?,?)", prev+1, uid, now, changed, count)
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) RecordPaymentVerification(ctx context.Context, revision int) error {
	res, err := s.db.ExecContext(ctx, "UPDATE mini_payment_settings SET verified_at=? WHERE singleton=1 AND revision=?", time.Now().Unix(), revision)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrPaymentConflict
	}
	return nil
}
