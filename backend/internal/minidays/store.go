package minidays

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

type Snapshot struct {
	Revision int64    `json:"revision"`
	Records  []Record `json:"records"`
	Notices  []Notice `json:"notices"`
}

type recordUpdate struct {
	id, body string
	next     int64
}

type Change struct {
	Revision *int64   `json:"revision"`
	Records  []Record `json:"records"`
	Record   *Record  `json:"record"`
	DeleteID string   `json:"deleteId"`
}

type Notice struct {
	ID       string `json:"id"`
	RecordID string `json:"recordId"`
	Title    string `json:"title"`
	Date     string `json:"date"`
	At       string `json:"at"`
	Read     bool   `json:"read"`
}

type Store struct {
	db   *sql.DB
	wake chan struct{}
}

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
 CREATE TABLE IF NOT EXISTS mini_day_versions(owner TEXT PRIMARY KEY,revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mini_day_records(
 owner TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL,
 next_at INTEGER NOT NULL, PRIMARY KEY(owner,id));
 CREATE INDEX IF NOT EXISTS mini_day_schedule ON mini_day_records(next_at) WHERE next_at>0;
 CREATE TABLE IF NOT EXISTS mini_day_notices(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, record_id TEXT NOT NULL, title TEXT NOT NULL,
 event_date TEXT NOT NULL, lead INTEGER NOT NULL, fire_at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
 next_try INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
 UNIQUE(owner,record_id,event_date,lead));
 CREATE INDEX IF NOT EXISTS mini_day_inbox ON mini_day_notices(owner,fire_at DESC);
 CREATE INDEX IF NOT EXISTS mini_day_send ON mini_day_notices(next_try) WHERE next_try>0;
 ` + subscriptionSchema)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db, wake: make(chan struct{}, 1)}, nil
}
func (s *Store) Close() error { return s.db.Close() }

func readRecords(ctx context.Context, tx *sql.Tx, owner string) ([]Record, error) {
	rows, err := tx.QueryContext(ctx, `SELECT data FROM mini_day_records WHERE owner=? ORDER BY position,id`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	records := []Record{}
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var r Record
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			return nil, err
		}
		records = append(records, r)
	}
	return records, rows.Err()
}

func readNotices(ctx context.Context, tx *sql.Tx, owner string) ([]Notice, error) {
	rows, err := tx.QueryContext(ctx, `SELECT id,record_id,title,event_date,fire_at,seen FROM mini_day_notices
 WHERE owner=? ORDER BY fire_at DESC,id LIMIT 50`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	notices := []Notice{}
	for rows.Next() {
		var n Notice
		var at int64
		if err := rows.Scan(&n.ID, &n.RecordID, &n.Title, &n.Date, &at, &n.Read); err != nil {
			return nil, err
		}
		n.At = stamp(at)
		notices = append(notices, n)
	}
	return notices, rows.Err()
}

func stamp(seconds int64) string { return time.Unix(seconds, 0).In(beijing).Format(dateTime) }

func (s *Store) Read(ctx context.Context, owner string, now time.Time) (Snapshot, error) {
	var snap Snapshot
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return snap, err
	}
	defer tx.Rollback()
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(revision),0) FROM mini_day_versions WHERE owner=?`, owner).Scan(&snap.Revision); err != nil {
		return snap, err
	}
	if snap.Records, err = readRecords(ctx, tx, owner); err != nil {
		return snap, err
	}
	if snap.Notices, err = readNotices(ctx, tx, owner); err != nil {
		return snap, err
	}
	if err := tx.Commit(); err != nil {
		return snap, err
	}
	today := now.In(beijing).Format(time.DateOnly)
	for i := range snap.Records {
		if snap.Records[i].Date < today {
			snap.Records[i].rollForward(today)
		}
	}
	return snap, nil
}

func deleteRecord(ctx context.Context, tx *sql.Tx, owner, id string) error {
	res, err := tx.ExecContext(ctx, `DELETE FROM mini_day_records WHERE owner=? AND id=?`, owner, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrInvalid
	}
	_, err = tx.ExecContext(ctx, `DELETE FROM mini_day_notices WHERE owner=? AND record_id=?`, owner, id)
	return err
}

func (s *Store) Apply(ctx context.Context, owner string, c Change, now time.Time) (Snapshot, error) {
	// A single-record update keeps even large calendars below the API body limit.
	// Reject empty/mixed changes instead of interpreting them as a deletion.
	count := 0
	if c.Records != nil {
		count++
	}
	if c.Record != nil {
		count++
	}
	if c.DeleteID != "" {
		count++
	}
	if owner == "" || c.Revision == nil || *c.Revision < 0 || count != 1 || len(c.Records) > maxRecords {
		return Snapshot{}, ErrInvalid
	}
	incoming := c.Records
	if c.Record != nil {
		incoming = []Record{*c.Record}
	}
	updates := make([]recordUpdate, len(incoming))
	seen := make(map[string]bool)
	now = now.In(beijing).Truncate(time.Minute)
	for i, r := range incoming {
		if seen[r.ID] || r.normalize(now.Format(time.DateOnly)) != nil {
			return Snapshot{}, ErrInvalid
		}
		seen[r.ID] = true
		data, err := json.Marshal(r)
		if err != nil {
			return Snapshot{}, err
		}
		updates[i] = recordUpdate{r.ID, string(data), r.nextAlarm(now).unix()}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Snapshot{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO mini_day_versions(owner,revision) VALUES(?,0)`, owner); err != nil {
		return Snapshot{}, err
	}
	res, err := tx.ExecContext(ctx, `UPDATE mini_day_versions SET revision=revision+1 WHERE owner=? AND revision=?`, owner, *c.Revision)
	if err != nil {
		return Snapshot{}, err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return Snapshot{}, ErrConflict
	}
	if c.DeleteID != "" {
		if err = deleteRecord(ctx, tx, owner, c.DeleteID); err != nil {
			return Snapshot{}, err
		}
	} else if err = replaceRecords(ctx, tx, owner, updates, c.Records != nil); err != nil {
		return Snapshot{}, err
	}
	if err = tx.Commit(); err != nil {
		return Snapshot{}, err
	}
	select {
	case s.wake <- struct{}{}:
	default:
	}
	return s.Read(ctx, owner, now)
}

func replaceRecords(ctx context.Context, tx *sql.Tx, owner string, updates []recordUpdate, replace bool) error {
	rows, err := tx.QueryContext(ctx, `SELECT id,position FROM mini_day_records WHERE owner=?`, owner)
	if err != nil {
		return err
	}
	defer rows.Close()
	positions := make(map[string]int)
	nextPos := 0
	for rows.Next() {
		var id string
		var pos int
		if err := rows.Scan(&id, &pos); err != nil {
			return err
		}
		positions[id] = pos
		nextPos = max(nextPos, pos+1)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i, u := range updates {
		pos, exists := positions[u.id]
		if replace {
			pos = i
		} else if !exists {
			if len(positions) >= maxRecords {
				return ErrInvalid
			}
			pos = nextPos
		}
		delete(positions, u.id)
		// Don't reset an already queued alarm just because another item changed.
		if exists {
			_, err = tx.ExecContext(ctx, `UPDATE mini_day_notices SET next_try=0 WHERE owner=? AND record_id=? AND next_try<>0
 AND EXISTS(SELECT 1 FROM mini_day_records WHERE owner=? AND id=? AND data<>?)`, owner, u.id, owner, u.id, u.body)
			if err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO mini_day_records (owner,id,position,data,next_at) VALUES(?,?,?,?,?)
 ON CONFLICT(owner,id) DO UPDATE SET position=excluded.position,
 next_at=CASE WHEN data=excluded.data THEN next_at ELSE excluded.next_at END,data=excluded.data`, owner, u.id, pos, u.body, u.next)
		if err != nil {
			return err
		}
	}
	if replace {
		for id := range positions {
			if err := deleteRecord(ctx, tx, owner, id); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Store) MarkRead(ctx context.Context, owner string, ids []string) error {
	if len(ids) == 0 || len(ids) > 50 {
		return ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, id := range ids {
		if !idPattern.MatchString(id) {
			return ErrInvalid
		}
		if _, err := tx.ExecContext(ctx, `UPDATE mini_day_notices SET seen=1 WHERE owner=? AND id=?`, owner, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// PreviewRecord intentionally excludes private notes, dates of birth,
// relationships, and reminder history from the discovery card.
type PreviewRecord struct {
	Title  string `json:"title"`
	Type   string `json:"type"`
	Date   string `json:"date"`
	Done   bool   `json:"done"`
	Pinned bool   `json:"pinned"`
}

func (s *Store) Preview(ctx context.Context, owner string, now time.Time) ([]PreviewRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT data FROM mini_day_records WHERE owner=? ORDER BY position,id`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	today := now.In(beijing).Format(time.DateOnly)
	var first, soonest *Record
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var r Record
		if err := json.Unmarshal(raw, &r); err != nil {
			return nil, err
		}
		if r.Done {
			continue
		}
		if r.Date < today {
			r.rollForward(today)
		}
		if r.Pinned {
			soonest = &r
			break
		}
		if first == nil {
			first = &r
		}
		if r.Type != "up" && r.Date >= today && (soonest == nil || r.Date < soonest.Date) {
			soonest = &r
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if soonest == nil {
		soonest = first
	}
	if soonest == nil {
		return []PreviewRecord{}, nil
	}
	return []PreviewRecord{{Title: soonest.Title, Type: soonest.Type, Date: soonest.Date, Pinned: soonest.Pinned}}, nil
}
