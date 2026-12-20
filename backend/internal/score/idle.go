package score

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

const roomIdleTimeout = 10 * time.Minute

func (s *Store) migrateRoomDeadlines() error {
	for _, table := range []string{"score_rooms", "battle_rooms"} {
		if err := s.ensureRoomColumn(table, "idle_until_ms", "INTEGER"); err != nil {
			return err
		}
	}
	// Older score rooms have an event log. Battle retention used to start at
	// the last persisted change. Never restart the clock at deploy time.
	if _, err := s.db.Exec(`
		UPDATE score_rooms SET idle_until_ms = 1000 * COALESCE(
			(SELECT created_at FROM score_room_events WHERE room_id = score_rooms.id ORDER BY sequence DESC LIMIT 1),
			started_at, created_at) + ?
		WHERE status IN ('waiting','active') AND idle_until_ms IS NULL`, roomIdleTimeout.Milliseconds()); err != nil {
		return err
	}
	if _, err := s.db.Exec(`
		UPDATE battle_rooms SET idle_until_ms = expires_at - ?
		WHERE invitation IS NOT NULL AND idle_until_ms IS NULL`, (battleLifetime - roomIdleTimeout).Milliseconds()); err != nil {
		return err
	}
	_, err := s.db.Exec(`
		CREATE INDEX IF NOT EXISTS score_idle ON score_rooms(idle_until_ms) WHERE status IN ('waiting','active');
		CREATE INDEX IF NOT EXISTS battle_idle ON battle_rooms(idle_until_ms) WHERE invitation IS NOT NULL`)
	return err
}

// CloseIdleRooms also runs when no clients are connected. Keep battle records
// and idempotency receipts until their normal retention deadline.
func (s *Service) CloseIdleRooms(ctx context.Context) error {
	if err := s.closeIdleScoreRooms(ctx); err != nil {
		return err
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := expireGomokuRooms(ctx, tx, s.now().UnixMilli()); err != nil {
		return err
	}
	now := s.now().UnixMilli()
	if _, err := tx.ExecContext(ctx, `DELETE FROM battle_chat WHERE code IN
		(SELECT code FROM battle_rooms WHERE invitation IS NOT NULL AND idle_until_ms <= ?)`, now); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE battle_rooms SET invitation = NULL
		WHERE invitation IS NOT NULL AND idle_until_ms <= ?`, now); err != nil {
		return err
	}
	return tx.Commit()
}

const dueScoreRooms = `status IN ('waiting','active') AND idle_until_ms <= ?`

// Check the deadline after acquiring the database connection. If a room is
// due, commit its closure separately so a rejected command cannot undo it.
func (s *Service) beginRoomTx(ctx context.Context, opts *sql.TxOptions) (*sql.Tx, error) {
	for {
		tx, err := s.store.db.BeginTx(ctx, opts)
		if err != nil {
			return nil, err
		}
		var due bool
		err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM score_rooms WHERE `+dueScoreRooms+`)`, s.now().UnixMilli()).Scan(&due)
		if err == nil && !due {
			return tx, nil
		}
		tx.Rollback()
		if err != nil {
			return nil, err
		}
		if err := s.closeIdleScoreRooms(ctx); err != nil {
			return nil, err
		}
	}
}

func (s *Service) closeIdleScoreRooms(ctx context.Context) error {
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := s.now().UTC()
	rows, err := tx.QueryContext(ctx, `UPDATE score_rooms SET status='cancelled',
		cancelled_at=idle_until_ms/1000, external_invite_code=NULL WHERE `+dueScoreRooms+` RETURNING id`, now.UnixMilli())
	if err != nil {
		return fmt.Errorf("close idle score rooms: %w", err)
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.clearMahjongRoomInvitations(ctx, tx, id); err != nil {
			return err
		}
		if _, err := bumpRoomAndAppendEvent(ctx, tx, id, "", "room.idle", nil, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}
