// Package pointtasks bridges server settlements and the points wallet in the shared SQLite database.
package pointtasks

import (
	"context"
	"database/sql"
	"strings"
	"time"
)

const Schema = `
CREATE TABLE IF NOT EXISTS mini_task_matches (
 user_id TEXT NOT NULL, game TEXT NOT NULL, match_id TEXT NOT NULL, finished_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,game,match_id)
);
CREATE INDEX IF NOT EXISTS mini_task_date ON mini_task_matches(user_id,finished_at);`

var Beijing = time.FixedZone("UTC+8", 8*3600)

func Midnight(t time.Time) time.Time {
	y, m, d := t.In(Beijing).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, Beijing)
}

// Record is called only from the transaction that finishes a game. Actors
// have already been filtered for manual play. Never persist guest identities.
func Record(ctx context.Context, tx *sql.Tx, game, match string, start, end int64, actors []string) error {
	if start <= 0 || end-start < time.Minute.Milliseconds() || match == "" {
		return nil
	}
	users := make(map[string]bool)
	for _, actor := range actors {
		if id, ok := strings.CutPrefix(actor, "u:"); ok && id != "" {
			users[id] = true
		}
	}
	if len(users) < 2 {
		return nil
	}
	day := Midnight(time.UnixMilli(end))
	for id := range users {
		// Concurrent rooms cannot accrue overlapping play time. At most three
		// receipts per game per day suffice for all progress and game suggestions.
		_, err := tx.ExecContext(ctx, `INSERT INTO mini_task_matches(user_id,game,match_id,finished_at)
			SELECT ?,?,?,? WHERE NOT EXISTS (
				SELECT 1 FROM mini_task_matches WHERE user_id=? AND finished_at>?
			) AND (SELECT COUNT(*) FROM mini_task_matches WHERE user_id=? AND finished_at>=? AND game=?)<3
			ON CONFLICT DO NOTHING`, id, game, match, end, id, start, id, day.UnixMilli(), game)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM mini_task_matches WHERE user_id=? AND finished_at<?`, id, day.AddDate(0, 0, -6).UnixMilli()); err != nil {
			return err
		}
	}
	return nil
}
