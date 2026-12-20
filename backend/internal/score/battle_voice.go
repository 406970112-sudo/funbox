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
	// Holdem can suspend a single seat while keeping the table epoch.
	MemberID int   `json:",omitempty"`
	Revision int64 `json:",omitempty"`
}

func (s *Service) BattleVoiceSeat(ctx context.Context, actor, code string) (BattleVoiceSeat, error) {
	table, err := activeBattleTable(ctx, s.store.db, actor, code, s.now().UnixMilli())
	return table.BattleVoiceSeat, err
}

// Voice and chat share the same admission boundary. Never send Actors to clients.
type battleTable struct {
	BattleVoiceSeat
	actors []string
}

func activeBattleTable(ctx context.Context, db queryer, actor, code string, now int64) (battleTable, error) {
	var seat battleTable
	if actor == "" || !battleCode.MatchString(code) {
		return seat, ErrInvalidInput
	}
	var raw []byte
	err := db.QueryRowContext(ctx, `SELECT state FROM battle_rooms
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
		Rematch      *BattlePoll
		Closed       bool
	}
	if err = json.Unmarshal(raw, &room); err != nil {
		return seat, err
	}
	i := slices.Index(room.Actors, actor)
	if i < 0 || room.Hand == nil || room.Final != nil || room.Closed || room.Rematch.expired(now) {
		return seat, ErrForbidden
	}
	return battleTable{BattleVoiceSeat{Index: i, Epoch: room.LobbyVersion}, room.Actors}, nil
}
