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
	Sichuan bool `json:",omitempty"`
	Sangong bool `json:",omitempty"`
	Joker   bool `json:",omitempty"`
	Index   int
	Epoch   int64
	// Holdem can suspend a single seat while keeping the table epoch.
	MemberID int   `json:",omitempty"`
	Revision int64 `json:",omitempty"`
}

func (s *Service) BattleVoiceSeat(ctx context.Context, actor, code string) (BattleVoiceSeat, error) {
	table, err := activeBattleTable(ctx, s.store.db, actor, code, s.now().UnixMilli(), false)
	return table.BattleVoiceSeat, err
}

// ClaimVoiceGuide shares one lifetime claim across both games. Validate the
// current seat first so previews and spectators cannot consume the guide.
func (s *Service) ClaimVoiceGuide(ctx context.Context, actor, game, room string, epoch int64) (bool, error) {
	var seat BattleVoiceSeat
	var err error
	switch game {
	case "three-card", "sichuan", "sangong", "joker":
		seat, err = s.BattleVoiceSeat(ctx, actor, room)
		if err == nil && (seat.Sichuan != (game == "sichuan") || seat.Sangong != (game == "sangong") || seat.Joker != (game == "joker")) {
			return false, ErrForbidden
		}
	case "holdem":
		seat, err = s.HoldemVoiceSeat(ctx, actor, room)
	default:
		return false, ErrInvalidInput
	}
	if err != nil {
		return false, err
	}
	if seat.Epoch != epoch {
		return false, ErrForbidden
	}
	result, err := s.store.db.ExecContext(ctx, `INSERT INTO battle_voice_guide(actor) VALUES(?) ON CONFLICT(actor) DO NOTHING`, actor)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n == 1, err
}

// Voice requires a dealt hand. Chat also accepts seated lobby members. Never send Actors to clients.
type battleTable struct {
	BattleVoiceSeat
	actors []string
}

func activeBattleTable(ctx context.Context, db queryer, actor, code string, now int64, allowLobby bool) (battleTable, error) {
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
		Rules        *SichuanRules
		Sangong      *SangongRules
		Joker        *struct{ Players []JokerPlayer }
		Match        *PointsMatch
		Members      []BattleSeat
		Actors       []string
		LobbyVersion int64
		ChatVersion  int64
		Hand, Final  *struct{}
		Rematch      *BattlePoll
		Closed       bool
	}
	if err = json.Unmarshal(raw, &room); err != nil {
		return seat, err
	}
	i := slices.Index(room.Actors, actor)
	if i < 0 || room.Match != nil && (i >= len(room.Members) || room.Match.exited(room.Members[i].ID)) || (!allowLobby && room.Hand == nil) || room.Final != nil || room.Closed || room.Rematch.expired(now) {
		return seat, ErrForbidden
	}
	if room.Joker != nil && room.Hand != nil && (i >= len(room.Joker.Players) || room.Joker.Players[i].Phase == "left") {
		return seat, ErrForbidden
	}
	return battleTable{BattleVoiceSeat{Index: i, Joker: room.Joker != nil, Sichuan: room.Rules != nil, Sangong: room.Sangong != nil, Epoch: max(room.LobbyVersion, room.ChatVersion)}, room.Actors}, nil
}
