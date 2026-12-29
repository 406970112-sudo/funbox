package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"

	"my-first-expo-app/backend/internal/social"
)

// The expression index also covers timed games already in progress on upgrade.
// A room can time out with both players offline, before its 24h cleanup.
const gomokuDeadlineSQL = `CASE WHEN json_extract(CAST(state AS TEXT),'$.phase')='playing'
	AND json_extract(CAST(state AS TEXT),'$.seconds')>0
	THEN json_extract(CAST(state AS TEXT),'$.startedAt')+1000*json_extract(CAST(state AS TEXT),'$.seconds') END`

func expireGomokuRooms(ctx context.Context, tx *sql.Tx, now int64) error {
	rows, err := tx.QueryContext(ctx, "SELECT state FROM gomoku_rooms WHERE "+gomokuDeadlineSQL+"<=?", now)
	if err != nil {
		return err
	}
	defer rows.Close()
	var due []gomokuRoom
	for rows.Next() {
		var raw []byte
		var r gomokuRoom
		if err := rows.Scan(&raw); err != nil {
			return err
		}
		if err := json.Unmarshal(raw, &r); err != nil {
			return err
		}
		if r.expire(now) {
			r.bump(r.finishedAt)
			due = append(due, r)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, r := range due {
		if err := r.persist(ctx, tx); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM gomoku_rooms WHERE expires_at<=?", now)
	return err
}

// Commit the terminal position and both account perspectives together. Never
// retain room credentials, guest identifiers or avatar URLs in match history.
func (r *gomokuRoom) persist(ctx context.Context, tx *sql.Tx) error {
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "UPDATE gomoku_rooms SET state=?,expires_at=? WHERE code=?", raw, r.IdleUntil, r.Code)
	if err != nil || r.finishedAt == 0 {
		return err
	}
	game := r.GameType
	if game == "" {
		game = "gomoku"
	}
	for i, actor := range r.Actors {
		id, account := strings.CutPrefix(actor, "u:")
		if !account || id == "" {
			continue
		}
		outcome := "loss"
		if r.Winner == -1 {
			outcome = "draw"
		} else if r.Winner == i {
			outcome = "win"
		}
		details, err := json.Marshal(gomokuDetails{
			Black: r.Black == i, Moves: r.Moves, Variant: r.Variant, Junqi: r.junqiView(i),
		})
		if err != nil {
			return err
		}
		if _, err := saveGameResult(ctx, tx, id, GameResult{
			GameType: game, FinishedAt: r.finishedAt, Outcome: outcome, Opponent: r.Members[1-i].Name,
			Reason: r.Reason, DurationMS: r.Elapsed[0] + r.Elapsed[1], Details: details,
		}); err != nil {
			return err
		}
	}
	return r.recordTask(ctx, tx, game)
}

type gomokuDetails struct {
	Black   bool              `json:"black"`
	Moves   []int             `json:"moves"`
	Variant string            `json:"variant,omitempty"`
	Junqi   *social.JunqiView `json:"junqi,omitempty"`
}
