// Package giftledger stores private, account-scoped gift records. Monetary
// amounts are integer fen. No payment or score-room data is involved.
package giftledger

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	_ "modernc.org/sqlite"
)

var (
	ErrInvalid          = errors.New("invalid ledger input")
	ErrConflict         = errors.New("ledger changed")
	ErrDuplicateContact = errors.New("duplicate contact")
	ErrDuplicateRecord  = errors.New("possible duplicate record")
	ErrNotFound         = errors.New("not found")
)

type Contact struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	Relation   string `json:"relation"`
	Memo       string `json:"memo"`
	Mark       string `json:"mark"`
	MarkSource int64  `json:"markSource"`
}

type Record struct {
	ID        int64  `json:"id"`
	ContactID int64  `json:"contactId"`
	Direction string `json:"direction"`
	Fen       int64  `json:"fen"`
	Date      string `json:"date"`
	Reason    string `json:"reason"`
	Note      string `json:"note"`
}

type Snapshot struct {
	Revision int64     `json:"revision"`
	Contacts []Contact `json:"contacts"`
	Records  []Record  `json:"records"`
	Reasons  []string  `json:"reasons"`
}

type Change struct {
	Revision         int64        `json:"revision"`
	Action           string       `json:"action"`
	Contact          *Contact     `json:"contact,omitempty"`
	ContactID        int64        `json:"contactId,omitempty"`
	Mark             string       `json:"mark,omitempty"`
	Marks            []MarkUpdate `json:"marks,omitempty"`
	Record           *Record      `json:"record,omitempty"`
	DeleteID         int64        `json:"deleteId,omitempty"`
	Reason           string       `json:"reason,omitempty"`
	ConfirmDuplicate bool         `json:"confirmDuplicate,omitempty"`
}

type Store struct{ db *sql.DB }

func OpenStore(path string) (*Store, error) {
	if strings.TrimSpace(path) == "" {
		return nil, ErrInvalid
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS gift_versions(
 owner TEXT PRIMARY KEY, revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS gift_contacts(
 id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL,
 name TEXT NOT NULL, relation TEXT NOT NULL, memo TEXT NOT NULL,
 UNIQUE(owner,name,relation,memo));
 CREATE TABLE IF NOT EXISTS gift_reasons(
 owner TEXT NOT NULL, reason TEXT NOT NULL, UNIQUE(owner,reason));
 CREATE TABLE IF NOT EXISTS gift_records(
 id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL,
 contact_id INTEGER NOT NULL, direction TEXT NOT NULL, fen INTEGER NOT NULL,
 date TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS gift_by_date ON gift_records(owner,date DESC,id DESC);
 CREATE TABLE IF NOT EXISTS gift_marks(
 owner TEXT NOT NULL, revision INTEGER NOT NULL, contact_id INTEGER NOT NULL,
 record_id INTEGER, mark TEXT NOT NULL CHECK(mark IN ('pending','done')),
 PRIMARY KEY(owner,revision), UNIQUE(owner,record_id));
 CREATE INDEX IF NOT EXISTS gift_marks_by_contact ON gift_marks(owner,contact_id,revision DESC);
 `)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func collect[T any](ctx context.Context, tx *sql.Tx, owner, query string, scan func(*sql.Rows, *T) error) ([]T, error) {
	rows, err := tx.QueryContext(ctx, query, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []T{}
	for rows.Next() {
		var item T
		if err := scan(rows, &item); err != nil {
			return nil, err
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

func (s *Store) Read(ctx context.Context, owner string) (Snapshot, error) {
	var state Snapshot
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return state, err
	}
	defer tx.Rollback()
	err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(revision),0) FROM gift_versions WHERE owner=?", owner).Scan(&state.Revision)
	if err != nil {
		return state, err
	}
	state.Contacts, err = collect(ctx, tx, owner, `SELECT c.id,c.name,c.relation,c.memo,COALESCE(m.mark,'none'),COALESCE(m.record_id,0)
 FROM gift_contacts c LEFT JOIN gift_marks m ON m.owner=c.owner AND m.revision=(
   SELECT MAX(revision) FROM gift_marks WHERE owner=c.owner AND contact_id=c.id)
 WHERE c.owner=? ORDER BY c.id DESC`, func(rows *sql.Rows, c *Contact) error {
		return rows.Scan(&c.ID, &c.Name, &c.Relation, &c.Memo, &c.Mark, &c.MarkSource)
	})
	if err != nil {
		return state, err
	}
	state.Records, err = collect(ctx, tx, owner, "SELECT id,contact_id,direction,fen,date,reason,note FROM gift_records WHERE owner=? ORDER BY date DESC,id DESC", func(rows *sql.Rows, r *Record) error {
		return rows.Scan(&r.ID, &r.ContactID, &r.Direction, &r.Fen, &r.Date, &r.Reason, &r.Note)
	})
	if err != nil {
		return state, err
	}
	state.Reasons, err = collect(ctx, tx, owner, "SELECT reason FROM gift_reasons WHERE owner=? ORDER BY rowid DESC", func(rows *sql.Rows, r *string) error { return rows.Scan(r) })
	if err != nil {
		return state, err
	}
	return state, tx.Commit()
}

func clean(v *string, limit int, required bool) bool {
	*v = strings.TrimSpace(*v)
	return (!required || *v != "") && utf8.RuneCountInString(*v) <= limit && !strings.ContainsRune(*v, 0)
}

func affected(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return ErrNotFound
	}
	return err
}

// Apply commits one change against the exact snapshot the client reviewed.
// A retry after an ambiguous timeout cannot create a second gift.
func (s *Store) Apply(ctx context.Context, owner string, change Change) (Change, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Change{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO gift_versions(owner,revision) VALUES(?,0)", owner); err != nil {
		return Change{}, err
	}
	err = affected(tx.ExecContext(ctx, "UPDATE gift_versions SET revision=revision+1 WHERE owner=? AND revision=?", owner, change.Revision))
	if errors.Is(err, ErrNotFound) {
		return Change{}, ErrConflict
	}
	if err != nil {
		return Change{}, err
	}
	out := Change{Action: change.Action, Revision: change.Revision + 1}
	switch change.Action {
	case "contact":
		if change.Contact == nil {
			return out, ErrInvalid
		}
		c := *change.Contact
		if !clean(&c.Name, 20, true) || !clean(&c.Relation, 16, true) || !clean(&c.Memo, 35, false) {
			return out, ErrInvalid
		}
		var duplicate bool
		err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM gift_contacts WHERE owner=? AND name=? AND relation=? AND memo=? AND id<>?)", owner, c.Name, c.Relation, c.Memo, c.ID).Scan(&duplicate)
		if err != nil {
			return out, err
		}
		if duplicate {
			return out, ErrDuplicateContact
		}
		if c.ID == 0 {
			res, e := tx.ExecContext(ctx, "INSERT INTO gift_contacts(owner,name,relation,memo) VALUES(?,?,?,?)", owner, c.Name, c.Relation, c.Memo)
			if e != nil {
				return out, e
			}
			c.ID, err = res.LastInsertId()
		} else {
			err = affected(tx.ExecContext(ctx, "UPDATE gift_contacts SET name=?,relation=?,memo=? WHERE owner=? AND id=?", c.Name, c.Relation, c.Memo, owner, c.ID))
		}
		if err == nil {
			var current MarkUpdate
			current, err = currentMark(ctx, tx, owner, c.ID)
			c.Mark, c.MarkSource = current.Mark, current.MarkSource
		}
		out.Contact = &c
	case "mark":
		out.Marks, err = setContactMark(ctx, tx, owner, change.ContactID, change.Mark, out.Revision)
	case "reason":
		if !clean(&change.Reason, 20, true) {
			return out, ErrInvalid
		}
		_, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO gift_reasons(owner,reason) VALUES(?,?)", owner, change.Reason)
		out.Reason = change.Reason
	case "record":
		if change.Record == nil {
			return out, ErrInvalid
		}
		r := *change.Record
		err = saveRecord(ctx, tx, owner, &r, change.ConfirmDuplicate)
		if err == nil {
			out.Marks, err = updateRecordMark(ctx, tx, owner, r, change.Mark, out.Revision)
		}
		out.Record = &r
	case "delete":
		err = affected(tx.ExecContext(ctx, "DELETE FROM gift_records WHERE owner=? AND id=?", owner, change.DeleteID))
		if err == nil {
			out.Marks, err = unlinkRecordMark(ctx, tx, owner, change.DeleteID)
		}
		out.DeleteID = change.DeleteID
	default:
		return out, ErrInvalid
	}
	if err != nil {
		return out, err
	}
	return out, tx.Commit()
}

func checkContact(ctx context.Context, tx *sql.Tx, owner string, id int64) error {
	var exists bool
	err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM gift_contacts WHERE owner=? AND id=?)", owner, id).Scan(&exists)
	if err == nil && !exists {
		return ErrNotFound
	}
	return err
}

func saveRecord(ctx context.Context, tx *sql.Tx, owner string, r *Record, confirmed bool) error {
	date, err := time.Parse("2006-01-02", r.Date)
	if err != nil || date.Year() < 1900 || date.Year() > 2199 || r.Fen <= 0 || r.Fen > 999999999 ||
		(r.Direction != "in" && r.Direction != "out") || !clean(&r.Reason, 20, true) || !clean(&r.Note, 100, false) {
		return ErrInvalid
	}
	if err = checkContact(ctx, tx, owner, r.ContactID); err != nil {
		return err
	}
	if !confirmed {
		var exists bool
		err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM gift_records WHERE owner=? AND date=? AND contact_id=? AND direction=? AND reason=? AND fen=? AND id<>?)`, owner, r.Date, r.ContactID, r.Direction, r.Reason, r.Fen, r.ID).Scan(&exists)
		if err != nil {
			return err
		}
		if exists {
			return ErrDuplicateRecord
		}
	}
	if r.ID == 0 {
		res, err := tx.ExecContext(ctx, "INSERT INTO gift_records(owner,contact_id,direction,fen,date,reason,note) VALUES(?,?,?,?,?,?,?)", owner, r.ContactID, r.Direction, r.Fen, r.Date, r.Reason, r.Note)
		if err != nil {
			return err
		}
		r.ID, err = res.LastInsertId()
		return err
	}
	return affected(tx.ExecContext(ctx, "UPDATE gift_records SET contact_id=?,direction=?,fen=?,date=?,reason=?,note=? WHERE owner=? AND id=?", r.ContactID, r.Direction, r.Fen, r.Date, r.Reason, r.Note, owner, r.ID))
}
