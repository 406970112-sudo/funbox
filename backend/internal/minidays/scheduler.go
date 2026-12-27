package minidays

import (
	"context"
	"encoding/json"
	"log"
	"time"

	"github.com/google/uuid"
)

// Recheck the current account and feature switches at dispatch, not just on save.
type Allow func(ctx context.Context, owner string) (bool, error)
type Send func(ctx context.Context, owner string, n Notice) error

const grace = 1 * time.Hour

type dueRecord struct {
	owner, id, data string
	wakeAt          int64
}

func (s *Store) due(ctx context.Context, now time.Time) ([]dueRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT owner,id,data,next_at FROM mini_day_records
 WHERE next_at>0 AND next_at<=? ORDER BY next_at LIMIT 256`, now.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var due []dueRecord
	for rows.Next() {
		var d dueRecord
		if err := rows.Scan(&d.owner, &d.id, &d.data, &d.wakeAt); err != nil {
			return nil, err
		}
		due = append(due, d)
	}
	return due, rows.Err()
}

// Advance the indexed alarm and create the inbox/outbox row in one transaction.
// A concurrent edit, deletion or another worker invalidates the compare-and-swap.
func (s *Store) advance(ctx context.Context, d dueRecord, now time.Time, allowed bool) error {
	var record Record
	if err := json.Unmarshal([]byte(d.data), &record); err != nil {
		return err
	}
	next := record.nextAlarm(now.Add(time.Minute))
	var fire alarm
	if allowed {
		// Recover short outages; after a longer outage skip stale alarms and
		// recompute just the current window. Don't replay years of reminders.
		start := max(d.wakeAt, now.Add(-grace+time.Minute).Unix())
		fire = record.nextAlarm(time.Unix(start, 0))
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE mini_day_records SET next_at=? WHERE owner=? AND id=? AND next_at=? AND data=?`,
		next.unix(), d.owner, d.id, d.wakeAt, d.data)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil || n == 0 {
		return err
	}
	if !fire.when.IsZero() && !fire.when.After(now) {
		_, err = tx.ExecContext(ctx, `INSERT INTO mini_day_notices
 (id,owner,record_id,title,event_date,lead,fire_at,next_try) VALUES(?,?,?,?,?,?,?,?)
 ON CONFLICT(owner,record_id,event_date,lead) DO NOTHING`, uuid.NewString(), d.owner, d.id, record.Title, fire.date, fire.lead, fire.unix(), fire.unix())
		if err != nil {
			return err
		}
		// Keep the inbox bounded without removing pending sends or losing the
		// deduplication keys for recently delivered events.
		_, err = tx.ExecContext(ctx, `DELETE FROM mini_day_notices WHERE owner=? AND next_try<=0
 AND fire_at<? AND id NOT IN (SELECT id FROM mini_day_notices WHERE owner=? ORDER BY fire_at DESC,id LIMIT 50)`,
			d.owner, now.AddDate(0, 0, -2).Unix(), d.owner)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

type pendingNotice struct {
	Notice
	owner           string
	fireAt, nextTry int64
	attempts        int
}

func (s *Store) pending(ctx context.Context, now time.Time) ([]pendingNotice, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT owner,id,record_id,title,event_date,fire_at,next_try,attempts
 FROM mini_day_notices WHERE next_try>0 AND next_try<=? ORDER BY next_try LIMIT 256`, now.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []pendingNotice
	for rows.Next() {
		var p pendingNotice
		if err := rows.Scan(&p.owner, &p.ID, &p.RecordID, &p.Title, &p.Date, &p.fireAt, &p.nextTry, &p.attempts); err != nil {
			return nil, err
		}
		p.At = stamp(p.fireAt)
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) deliver(ctx context.Context, p pendingNotice, now time.Time, allowed bool, send Send) error {
	// Positive next_try means queued, -1 is claimed, 0 is cancelled by an
	// edit. A rejected attempt may only be retried if still claimed.
	// A crash or ambiguous network result must never cause double delivery.
	res, err := s.db.ExecContext(ctx, `UPDATE mini_day_notices SET next_try=-1,attempts=attempts+1
 WHERE owner=? AND id=? AND next_try=? AND attempts=?`, p.owner, p.ID, p.nextTry, p.attempts)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil || n == 0 || !allowed || send == nil || now.Sub(time.Unix(p.fireAt, 0)) >= grace {
		return err
	}
	if err = send(ctx, p.owner, p.Notice); err != nil && p.attempts < 2 {
		retryAt := now.Add(time.Minute * time.Duration(1<<p.attempts))
		_, err = s.db.ExecContext(ctx, `UPDATE mini_day_notices SET next_try=? WHERE owner=? AND id=? AND attempts=? AND next_try=-1`,
			retryAt.Unix(), p.owner, p.ID, p.attempts+1)
		return err
	}
	return nil
}

// Tick drains indexed due rows. Never hold a database transaction during
// permission checks or WeChat network requests.
func (s *Store) Tick(ctx context.Context, now time.Time, allow Allow, send Send) error {
	now = now.In(beijing).Truncate(time.Minute)
	for {
		records, err := s.due(ctx, now)
		if err != nil {
			return err
		}
		for _, d := range records {
			ok, err := allow(ctx, d.owner)
			if err != nil {
				return err
			}
			if err = s.advance(ctx, d, now, ok); err != nil {
				return err
			}
		}
		if len(records) < 256 {
			break
		}
	}
	for {
		notices, err := s.pending(ctx, now)
		if err != nil {
			return err
		}
		for _, p := range notices {
			ok, err := allow(ctx, p.owner)
			if err != nil {
				return err
			}
			if err = s.deliver(ctx, p, now, ok, send); err != nil {
				return err
			}
		}
		if len(notices) < 256 {
			break
		}
	}
	return nil
}

// Run immediately on startup, on calendar edits, then at civil minute boundaries.
func (s *Store) Run(ctx context.Context, allow Allow, send Send) {
	for ctx.Err() == nil {
		started := time.Now().Truncate(time.Minute)
		if err := s.Tick(ctx, started, allow, send); err != nil && ctx.Err() == nil {
			log.Printf("mini days reminder queue: %v", err)
		}
		timer := time.NewTimer(time.Until(started.Add(time.Minute)))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-s.wake:
			timer.Stop()
		case <-timer.C:
		}
	}
}
