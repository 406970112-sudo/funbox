package miniadmin

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

var (
	ErrBatchChanged  = errors.New("points batch date or recipient count changed")
	ErrBatchRepeated = errors.New("review latest points batch before repeating")
	ErrBatchMissing  = errors.New("points batch not found")
)

const batchPrefix = "points-batch:"

// A second credit of the same amount on the same Beijing date must name
// the exact batch seen in the warning. Only one successor can reference it,
// even if multiple operators confirm at once using different request IDs.
const pointsBatchSchema = `
CREATE TABLE IF NOT EXISTS mini_points_batches (
 id INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, operator_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 1000000), reason TEXT NOT NULL,
 total INTEGER NOT NULL CHECK(total>0), created INTEGER NOT NULL,
 day TEXT NOT NULL, previous_id INTEGER NOT NULL, UNIQUE(day, amount, previous_id)
);
CREATE INDEX IF NOT EXISTS mini_batches_latest ON mini_points_batches(day,amount,id);
`

func migratePointsBatches(tx *sql.Tx) error {
	var linked bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_table_info('mini_points_topups') WHERE name='batch_id')`).Scan(&linked); err != nil {
		return err
	}
	if !linked {
		if _, err := tx.Exec(`ALTER TABLE mini_points_topups ADD COLUMN batch_id INTEGER REFERENCES mini_points_batches(id)`); err != nil {
			return err
		}
	}
	_, err := tx.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS mini_batch_recipients ON mini_points_topups(batch_id,user_id) WHERE batch_id IS NOT NULL`)
	return err
}

type PointsBatchRequest struct {
	RequestID     string `json:"requestId"`
	Amount        int    `json:"amount"`
	Reason        string `json:"reason"`
	ExpectedTotal int    `json:"expectedTotal"`
	ExpectedDay   string `json:"expectedDay"`
	PreviousID    int64  `json:"previousId"`
}

type PointsBatch struct {
	ID           int64     `json:"id"`
	Amount       int       `json:"amount"`
	Total        int       `json:"total"`
	Reason       string    `json:"reason"`
	OperatorID   string    `json:"operatorId"`
	OperatorName string    `json:"operatorName"`
	CreatedAt    time.Time `json:"createdAt"`
	Day          string    `json:"day"`
	PreviousID   int64     `json:"previousId"`
}

type BatchPreview struct {
	Day      string         `json:"day"`
	Total    int            `json:"total"`
	ByRole   map[string]int `json:"byRole"`
	Previous *PointsBatch   `json:"previous,omitempty"`
	Receipt  *PointsBatch   `json:"receipt,omitempty"`
}

const batchSelect = `SELECT b.id,b.amount,b.total,b.reason,b.operator_id,COALESCE(u.display_name,''),b.created,b.day,b.previous_id
	FROM mini_points_batches b LEFT JOIN users u ON u.id=b.operator_id `

func scanBatch(row rowScanner) (PointsBatch, error) {
	var b PointsBatch
	var created int64
	err := row.Scan(&b.ID, &b.Amount, &b.Total, &b.Reason, &b.OperatorID, &b.OperatorName, &created, &b.Day, &b.PreviousID)
	b.CreatedAt = time.Unix(created, 0).UTC()
	return b, err
}

func findBatch(ctx context.Context, q rowQueryer, condition string, args ...any) (*PointsBatch, error) {
	b, err := scanBatch(q.QueryRowContext(ctx, batchSelect+condition, args...))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &b, nil
}

func (s *Store) PreviewPointsBatch(ctx context.Context, operator string, amount int, requestID string) (BatchPreview, error) {
	var p BatchPreview
	if amount < 0 || amount > 1000000 || len(requestID) > 100 {
		return p, ErrTopUpInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return p, err
	}
	defer tx.Rollback()
	if err = checkPointsOperator(ctx, tx, operator); err != nil {
		return p, err
	}
	p.Day = time.Now().In(beijing).Format(time.DateOnly)
	p.ByRole = make(map[string]int)
	rows, err := tx.QueryContext(ctx, `SELECT role,COUNT(*) FROM users WHERE id<>? GROUP BY role`, operator)
	if err != nil {
		return p, err
	}
	defer rows.Close()
	for rows.Next() {
		var role string
		var n int
		if err = rows.Scan(&role, &n); err != nil {
			return p, err
		}
		p.ByRole[role] = n
		p.Total += n
	}
	if err = rows.Err(); err != nil {
		return p, err
	}
	if amount > 0 {
		p.Previous, err = findBatch(ctx, tx, `WHERE b.day=? AND b.amount=? ORDER BY b.id DESC LIMIT 1`, p.Day, amount)
		if err != nil {
			return p, err
		}
	}
	if requestID != "" {
		p.Receipt, err = findBatch(ctx, tx, `WHERE b.request_id=? AND b.operator_id=?`, requestID, operator)
	}
	return p, err
}

func (s *Store) CreditPointsBatch(ctx context.Context, operator string, in PointsBatchRequest) (PointsBatch, error) {
	var empty PointsBatch
	in.RequestID = strings.TrimSpace(in.RequestID)
	in.Reason = strings.TrimSpace(in.Reason)
	if !validCredit(in.Amount, in.RequestID, in.Reason) || in.ExpectedTotal <= 0 || in.ExpectedDay == "" || in.PreviousID < 0 {
		return empty, ErrTopUpInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback()
	// Take SQLite's writer lock before reading the grant, retry receipt and
	// latest batch. A second process waits rather than upgrading a stale snapshot.
	if _, err = tx.ExecContext(ctx, `UPDATE mini_points_batches SET id=id WHERE 0`); err != nil {
		return empty, err
	}
	if err = checkPointsOperator(ctx, tx, operator); err != nil {
		return empty, err
	}
	prior, err := findBatch(ctx, tx, `WHERE b.request_id=?`, in.RequestID)
	if err != nil {
		return empty, err
	}
	if prior != nil {
		if prior.OperatorID != operator || prior.Amount != in.Amount || prior.Reason != in.Reason ||
			prior.Total != in.ExpectedTotal || prior.Day != in.ExpectedDay || prior.PreviousID != in.PreviousID {
			return empty, ErrTopUpConflict
		}
		return *prior, nil
	}
	now := time.Now().In(beijing)
	if now.Format(time.DateOnly) != in.ExpectedDay {
		return empty, ErrBatchChanged
	}
	var lastID int64
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(id),0) FROM mini_points_batches WHERE day=? AND amount=?`, in.ExpectedDay, in.Amount).Scan(&lastID); err != nil {
		return empty, err
	}
	if lastID != in.PreviousID {
		return empty, ErrBatchRepeated
	}
	var total int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE id<>?`, operator).Scan(&total); err != nil {
		return empty, err
	}
	if total != in.ExpectedTotal {
		return empty, ErrBatchChanged
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO mini_points_batches(request_id,operator_id,amount,reason,total,created,day,previous_id)
		VALUES(?,?,?,?,?,?,?,?)`, in.RequestID, operator, in.Amount, in.Reason, in.ExpectedTotal, now.Unix(), in.ExpectedDay, in.PreviousID)
	if err != nil {
		return empty, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return empty, err
	}
	// The actual credited rows are the batch membership, not the current
	// user list. Preserve the ledger's ordering relative to signs and redemptions.
	res, err = tx.ExecContext(ctx, `INSERT INTO mini_points_topups
		(batch_id,user_id,operator_id,request_id,amount,direction,reason,created,after_point_id)
		SELECT ?1,u.id,?2,?3||?1||':'||u.id,?4,1,?5,?6,
		       (SELECT COALESCE(MAX(id),0) FROM mini_points WHERE user_id=u.id)
		FROM users u WHERE u.id<>?2`, id, operator, batchPrefix, in.Amount, in.Reason, now.Unix())
	if err != nil {
		return empty, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return empty, err
	}
	if n != int64(in.ExpectedTotal) {
		return empty, ErrBatchChanged
	}
	b, err := scanBatch(tx.QueryRowContext(ctx, batchSelect+`WHERE b.id=?`, id))
	if err != nil {
		return empty, err
	}
	return b, tx.Commit()
}

func (s *Store) PointsBatch(ctx context.Context, operator string, id int64) (PointsBatch, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return PointsBatch{}, err
	}
	defer tx.Rollback()
	if err = checkPointsOperator(ctx, tx, operator); err != nil {
		return PointsBatch{}, err
	}
	b, err := scanBatch(tx.QueryRowContext(ctx, batchSelect+`WHERE b.id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return PointsBatch{}, ErrBatchMissing
	}
	return b, err
}

func (s *Store) ListPointsBatches(ctx context.Context, operator string, limit, offset int) ([]PointsBatch, int, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback()
	if err = checkPointsOperator(ctx, tx, operator); err != nil {
		return nil, 0, err
	}
	var total int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM mini_points_batches`).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := tx.QueryContext(ctx, batchSelect+`ORDER BY b.id DESC LIMIT ? OFFSET ?`, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []PointsBatch{}
	for rows.Next() {
		b, err := scanBatch(rows)
		if err != nil {
			return nil, 0, err
		}
		items = append(items, b)
	}
	return items, total, rows.Err()
}
