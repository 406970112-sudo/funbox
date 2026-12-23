package miniadmin

import (
	"context"
	"errors"
	"time"
)

var ErrLedgerQuery = errors.New("invalid points ledger query")

type AdminPointsEntry struct {
	PropID   string `json:"propId,omitempty"`
	PropKind string `json:"propKind,omitempty"`

	TaskLabel    string    `json:"taskLabel,omitempty"`
	ID           int       `json:"id"`
	Source       string    `json:"source"`
	Delta        int       `json:"delta"`
	Balance      int       `json:"balance"`
	Theme        string    `json:"theme,omitempty"`
	OperatorID   string    `json:"operatorId,omitempty"`
	OperatorName string    `json:"operatorName,omitempty"`
	Reason       string    `json:"reason,omitempty"`
	CreatedAt    time.Time `json:"createdAt"`
}

type PointsLedger struct {
	Balance int                `json:"balance"`
	Entries []AdminPointsEntry `json:"entries"`
	HasMore bool               `json:"hasMore"`
}

func (s *Store) AdminPointsLedger(ctx context.Context, operatorID, uid, filter string, before, limit int) (PointsLedger, error) {
	result := PointsLedger{Entries: []AdminPointsEntry{}}
	if before < 0 || limit < 1 || limit > 100 {
		return result, ErrLedgerQuery
	}
	switch filter {
	case "", "income", "expense", "admin":
	default:
		return result, ErrLedgerQuery
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	if err := checkPointsAccess(ctx, tx, operatorID, uid); err != nil {
		return result, err
	}
	wallet, err := summary(ctx, tx, uid, time.Now())
	if err != nil {
		return result, err
	}
	result.Balance = wallet.Balance
	// Compute balances and per-account sequence numbers before filtering. New
	// entries append to the sequence and cannot shift the next page.
	rows, err := tx.QueryContext(ctx, `WITH ledger AS (
		SELECT *, ROW_NUMBER() OVER sequence AS seq, SUM(delta) OVER sequence AS balance
		FROM mini_points_ledger WHERE user_id=?
		WINDOW sequence AS (ORDER BY point_id, topup_id, guide_order, task_id, prop_tx_id, ad_tx_id, share_tx_id)
	)
	SELECT l.seq, l.delta, l.balance, COALESCE(l.theme,''), l.created,
		COALESCE(a.operator_id,''), COALESCE(u.display_name,''), COALESCE(a.reason,''), l.source, l.task,l.prop_id,l.prop_kind
	FROM ledger l
	LEFT JOIN mini_points_topups a ON l.source='admin' AND a.id=l.topup_id AND a.user_id=l.user_id
	LEFT JOIN users u ON u.id=a.operator_id
	WHERE (?=0 OR l.seq<?) AND
		(?='' OR (?='income' AND l.delta>0) OR (?='expense' AND l.delta<0) OR (?='admin' AND a.id IS NOT NULL))
	ORDER BY l.seq DESC LIMIT ?`, uid, before, before, filter, filter, filter, filter, limit+1)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		if len(result.Entries) == limit {
			result.HasMore = true
			break
		}
		var entry AdminPointsEntry
		var created int64
		var task string
		if err := rows.Scan(&entry.ID, &entry.Delta, &entry.Balance, &entry.Theme, &created,
			&entry.OperatorID, &entry.OperatorName, &entry.Reason, &entry.Source, &task, &entry.PropID, &entry.PropKind); err != nil {
			return result, err
		}
		entry.CreatedAt = time.Unix(created, 0).UTC()
		entry.TaskLabel = taskLabel(task)
		if entry.Source == "" {
			entry.Source = "sign"
			if entry.Theme != "" {
				entry.Source = "redeem"
			}
		}
		result.Entries = append(result.Entries, entry)
	}
	return result, rows.Err()
}
