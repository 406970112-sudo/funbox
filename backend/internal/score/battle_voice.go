package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
)

// Seats are stable until a return to the lobby. A direct rematch deliberately
// keeps the same epoch. Voice checks never advance a turn or extend idle time.
type BattleVoiceSeat struct {
	Index int
	Epoch int64
}

func (s *Service) BattleVoiceSeat(ctx context.Context, actor, code string) (BattleVoiceSeat, error) {
	var seat BattleVoiceSeat
	if actor == "" || !battleCode.MatchString(code) {
		return seat, ErrInvalidInput
	}
	var raw []byte
	now := s.now().UnixMilli()
	err := s.store.db.QueryRowContext(ctx, `SELECT state FROM battle_rooms
		WHERE code=? AND expires_at>? AND (idle_until_ms IS NULL OR idle_until_ms>?)`, code, now, now).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return seat, ErrRoomNotFound
	}
	if err != nil {
		return seat, err
	}
	var room struct {
		Actors       []string
		LobbyVersion int64
		Hand, Final  *struct{}
		Closed       bool
	}
	if err = json.Unmarshal(raw, &room); err != nil {
		return seat, err
	}
	i := slices.Index(room.Actors, actor)
	if i < 0 || room.Hand == nil || room.Final != nil || room.Closed {
		return seat, ErrForbidden
	}
	return BattleVoiceSeat{Index: i, Epoch: room.LobbyVersion}, nil
}
