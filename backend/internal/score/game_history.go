package score

import (
	"context"
	"database/sql"
	"encoding/json"
)

// Allow a five-result page to overlap up to 100 local games of each board type.
const GameHistoryMaxLimit = 205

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

// Never infer an opponent from a room code, display name or timestamp. A
// missing result denotes a guest; no identifying information is retained.
func linkGameResults(ctx context.Context, tx *sql.Tx, a, b int64) error {
	if a == 0 || b == 0 {
		return nil
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO mini_game_peers(result_id,peer_result_id) VALUES (?1,?2),(?2,?1)`, a, b)
	return err
}

// SharedGames returns the actor's own snapshots only. The caller verifies the
// current friendship and feature access before asking for a pair's history.
func (s *Service) SharedGames(ctx context.Context, actor, peer string) ([]GameResult, error) {
	if actor == "" || peer == "" || actor == peer {
		return nil, ErrInvalidInput
	}
	rows, err := s.store.db.QueryContext(ctx, `SELECT g.id,g.finished_at,g.outcome,g.opponent,g.game_type,g.reason,g.duration_ms,g.details
 FROM mini_game_results g WHERE g.user_id=? AND EXISTS (
  SELECT 1 FROM mini_game_peers m JOIN mini_game_results p ON p.id=m.peer_result_id
  WHERE m.result_id=g.id AND p.user_id=?
 ) ORDER BY g.finished_at DESC,g.id DESC LIMIT 20`, actor, peer)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GameResult{}
	for rows.Next() {
		var m GameResult
		if err = rows.Scan(&m.ID, &m.FinishedAt, &m.Outcome, &m.Opponent, &m.GameType, &m.Reason, &m.DurationMS, &m.Details); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}
