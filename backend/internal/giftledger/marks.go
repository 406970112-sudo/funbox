package giftledger

import (
	"context"
	"database/sql"
	"errors"
	"regexp"
)

// MarkSource is zero for a manual mark or an unmarked contact. A single
// transaction can change two contacts when an entry moves between them.
type MarkUpdate struct {
	ContactID  int64  `json:"contactId"`
	Mark       string `json:"mark"`
	MarkSource int64  `json:"markSource"`
}

// Only explicit choices create marks. The latest surviving choice wins,
// independently of the amounts or chronological order of the gifts.
func currentMark(ctx context.Context, tx *sql.Tx, owner string, contactID int64) (MarkUpdate, error) {
	m := MarkUpdate{ContactID: contactID, Mark: "none"}
	err := tx.QueryRowContext(ctx, `SELECT mark,COALESCE(record_id,0) FROM gift_marks
 WHERE owner=? AND contact_id=? ORDER BY revision DESC LIMIT 1`, owner, contactID).Scan(&m.Mark, &m.MarkSource)
	if errors.Is(err, sql.ErrNoRows) {
		return m, nil
	}
	return m, err
}

func setContactMark(ctx context.Context, tx *sql.Tx, owner string, contactID int64, mark string, revision int64) ([]MarkUpdate, error) {
	if mark != "none" && mark != "pending" && mark != "done" {
		return nil, ErrInvalid
	}
	if err := checkContact(ctx, tx, owner, contactID); err != nil {
		return nil, err
	}
	// A manual choice supersedes all earlier record links, even if the
	// user chose to clear the mark. Deleting old gifts must not revive it.
	if _, err := tx.ExecContext(ctx, "DELETE FROM gift_marks WHERE owner=? AND contact_id=?", owner, contactID); err != nil {
		return nil, err
	}
	if mark != "none" {
		if _, err := tx.ExecContext(ctx, "INSERT INTO gift_marks(owner,revision,contact_id,mark) VALUES(?,?,?,?)", owner, revision, contactID, mark); err != nil {
			return nil, err
		}
	}
	return []MarkUpdate{{ContactID: contactID, Mark: mark}}, nil
}

func unlinkRecordMark(ctx context.Context, tx *sql.Tx, owner string, recordID int64) ([]MarkUpdate, error) {
	var id int64
	err := tx.QueryRowContext(ctx, "DELETE FROM gift_marks WHERE owner=? AND record_id=? RETURNING contact_id", owner, recordID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	m, err := currentMark(ctx, tx, owner, id)
	return []MarkUpdate{m}, err
}

var restrainedReason = regexp.MustCompile("白事|丧事|奠仪|吊唁|吊孝|安葬|悼唁|丧仪|奠金|吊丧|追思|治丧|丧葬|葬礼|悼念|追悼|慰问|探望|探视|看望|看病|住院|探病|帛金|随奠|丧礼|出殡|丧宴")

func updateRecordMark(ctx context.Context, tx *sql.Tx, owner string, r Record, mark string, revision int64) ([]MarkUpdate, error) {
	eligible := "pending"
	if r.Direction == "out" {
		eligible = "done"
	}
	if restrainedReason.MatchString(r.Reason) {
		eligible = ""
	}
	if mark == "" {
		// Older clients omit mark. Keep a link through a note/amount edit,
		// but never transfer it to a different person, direction or a visit.
		var contactID int64
		var previous string
		err := tx.QueryRowContext(ctx, "SELECT contact_id,mark FROM gift_marks WHERE owner=? AND record_id=?", owner, r.ID).Scan(&contactID, &previous)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && contactID == r.ContactID && previous == eligible) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		return unlinkRecordMark(ctx, tx, owner, r.ID)
	}
	if mark != "none" && mark != eligible {
		return nil, ErrInvalid
	}
	updates, err := unlinkRecordMark(ctx, tx, owner, r.ID)
	if err != nil || mark == "none" {
		return updates, err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO gift_marks(owner,revision,contact_id,record_id,mark) VALUES(?,?,?,?,?)", owner, revision, r.ContactID, r.ID, mark); err != nil {
		return nil, err
	}
	if len(updates) != 0 && updates[0].ContactID == r.ContactID {
		updates = nil
	}
	return append(updates, MarkUpdate{ContactID: r.ContactID, Mark: mark, MarkSource: r.ID}), nil
}
