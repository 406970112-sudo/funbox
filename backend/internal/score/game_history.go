package score

import (
	"context"
	"database/sql"
	"encoding/json"
)

// One page can overlap three sets of 100 practice games and 15 local solo runs.
const GameHistoryMaxLimit = 5 + 3*100 + 15

func saveGameResult(ctx context.Context, tx *sql.Tx, userID string, m GameResult) (int64, error) {
	res, err := tx.ExecContext(ctx, `INSERT INTO mini_game_results
		(user_id, game_type, finished_at, outcome, opponent, reason, duration_ms, details)
		VALUES(?,?,?,?,?,?,?,?)`, userID, m.GameType, m.FinishedAt, m.Outcome, m.Opponent, m.Reason, m.DurationMS, []byte(m.Details))
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

type GameResult struct {
	ID         int64           `json:"id"`
	FinishedAt int64           `json:"finishedAt"`
	Outcome    string          `json:"outcome"`
	Opponent   string          `json:"opponent"`
	GameType   string          `json:"gameType"`
	Reason     string          `json:"reason"`
	DurationMS int64           `json:"durationMs"`
	Details    json.RawMessage `json:"details"`
}

type GameHistory struct {
	Matches []GameResult `json:"matches"`
	Total   int          `json:"total"`
	Wins    int          `json:"wins"`
	Losses  int          `json:"losses"`
	Draws   int          `json:"draws"`
}

func (s *Service) ListGameHistory(ctx context.Context, userID string, options HistoryOptions) (GameHistory, error) {
	h := GameHistory{Matches: []GameResult{}}
	if userID == "" {
		return h, ErrUnauthorized
	}
	if options.Limit == 0 {
		options.Limit = 5
	}
	if options.Offset < 0 || options.Limit < 1 || options.Limit > GameHistoryMaxLimit {
		return h, ErrInvalidInput
	}
	var from int64
	if options.From != nil {
		from = options.From.UnixMilli()
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return h, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	if err := expireGomokuRooms(ctx, tx, now); err != nil {
		return h, err
	}
	if err := expireBattleRooms(ctx, tx, now); err != nil {
		return h, err
	}
	const filter = " FROM mini_game_results WHERE user_id=? AND finished_at>=?"
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*), COUNT(*) FILTER (WHERE outcome='win'),
		COUNT(*) FILTER (WHERE outcome='loss')`+filter, userID, from).Scan(&h.Total, &h.Wins, &h.Losses)
	if err != nil {
		return h, err
	}
	h.Draws = h.Total - h.Wins - h.Losses
	rows, err := tx.QueryContext(ctx, `SELECT id, finished_at, outcome, opponent, game_type, reason, duration_ms, details`+
		filter+` ORDER BY finished_at DESC, id DESC LIMIT ? OFFSET ?`, userID, from, options.Limit, options.Offset)
	if err != nil {
		return h, err
	}
	defer rows.Close()
	for rows.Next() {
		var m GameResult
		if err := rows.Scan(&m.ID, &m.FinishedAt, &m.Outcome, &m.Opponent, &m.GameType, &m.Reason, &m.DurationMS, &m.Details); err != nil {
			return h, err
		}
		h.Matches = append(h.Matches, m)
	}
	if err := rows.Err(); err != nil {
		return h, err
	}
	return h, tx.Commit()
}
