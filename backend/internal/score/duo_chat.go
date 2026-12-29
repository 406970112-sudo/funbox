package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

func duoChatSchema(name, ref string) string {
	return "CREATE TABLE IF NOT EXISTS " + name + "(code TEXT NOT NULL" + ref + ", epoch INTEGER NOT NULL," +
		"seq INTEGER NOT NULL,seat INTEGER NOT NULL,request_id TEXT NOT NULL,body TEXT NOT NULL," +
		"sticker INTEGER NOT NULL,sent_at INTEGER NOT NULL,target_seat INTEGER,prop_id TEXT NOT NULL DEFAULT ''," +
		"prop_reply_to INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code,epoch,seq),UNIQUE(code,epoch,seat,request_id))"
}

// Append-only IDs, shared with table/chat-choices.js. A quick phrase is
// resolved by the server, so a typed string can never impersonate a shortcut.
var duoPhrases = map[int]struct {
	games, text string
	sticker     int
}{
	101: {"board", "好棋！", 6}, 102: {"board", "让我想想", 12}, 103: {"gomoku", "小心双三", 9},
	104: {"gomoku", "差点就赢了", 17}, 105: {"gomoku", "这手够狠", 8}, 106: {"board", "再来一局", 1},
	107: {"board", "别急，慢慢下", 7}, 108: {"board", "守得漂亮", 2}, 109: {"gomoku", "要连五啦", 4},
	110: {"board", "能悔一步吗", 22}, 111: {"all", "等我一下", 24}, 112: {"gomoku", "你先下吧", 6},
	113: {"xiangqi", "将军！", 9}, 114: {"xiangqi", "小心我的炮", 17}, 115: {"xiangqi", "这马厉害", 8},
	116: {"xiangqi", "飞象护将", 4}, 117: {"xiangqi", "你先走吧", 6},
	121: {"zombie", "跟紧我", 22}, 122: {"zombie", "我来掩护", 4}, 123: {"zombie", "先去电台", 12},
	124: {"zombie", "救我一下", 17}, 125: {"zombie", "集合！", 19}, 126: {"zombie", "小心身后", 9},
	127: {"zombie", "技能好了", 16}, 128: {"zombie", "一起撤离", 2}, 129: {"zombie", "快来补给", 6},
	130: {"zombie", "换我带路", 1}, 131: {"zombie", "出发！", 4},
	141: {"all", "可以开啦", 6}, 142: {"all", "开局后开麦", 9}, 143: {"all", "我准备好了", 4},
	144: {"all", "收到", 6}, 145: {"all", "马上回来", 22}, 146: {"all", "来啦", 1},
	147: {"all", "欢迎加入", 7}, 148: {"all", "都到齐了", 2}, 149: {"all", "等你开局", 24}, 150: {"all", "没问题", 4},
	151: {"junqi", "小心地雷", 9}, 152: {"junqi", "军旗在哪？", 8}, 153: {"junqi", "工兵立功了", 16},
	154: {"junqi", "大胆进攻！", 4}, 155: {"junqi", "护好司令", 22},
}

func duoChat(ctx context.Context, tx *sql.Tx, name, game string, now int64, seat BattleVoiceSeat, seats int, c BattleCommand) ([]BattleMessage, bool, error) {
	if c.ChatAfter == nil || *c.ChatAfter < 0 {
		return nil, false, ErrInvalidInput
	}
	if c.VoiceEpoch != seat.Epoch {
		return nil, false, ErrForbidden
	}
	if c.Action == "chatSync" {
		rows, err := roomMessages(ctx, tx, name, c.Code, seat.Epoch, *c.ChatAfter)
		return rows, false, err
	}
	if c.Action != "chat" || c.RequestID == "" || len(c.RequestID) > 96 {
		return nil, false, ErrInvalidInput
	}
	if c.Sticker >= 25 || slices.Contains([]int{3, 5, 15, 18}, c.Sticker) {
		return nil, false, ErrInvalidInput // Poker-specific faces are not in the two-player picker.
	}
	if c.PhraseID != 0 {
		p, ok := duoPhrases[c.PhraseID]
		if !ok || c.Text != "" || c.Sticker != 0 || !(p.games == "all" || p.games == game || p.games == "board" && game != "zombie") {
			return nil, false, ErrInvalidInput
		}
		c.Text, c.Sticker = p.text, p.sticker
	} else {
		var err error
		c.Text, c.Sticker, err = chatContent(0, strings.TrimSpace(c.Text), c.Sticker, false, false)
		if err != nil {
			return nil, false, err
		}
	}
	return writeRoomChat(ctx, tx, name, now, seat, seats, c)
}

// Seat membership and the turn clock are read without advancing the game.
func boardMedia(ctx context.Context, db queryer, game, actor, code string, now int64, requirePlaying bool) (battleTable, error) {
	var raw []byte
	var r gomokuRoom
	if actor == "" || !battleCode.MatchString(code) || (game != "gomoku" && game != "xiangqi" && game != "junqi") {
		return battleTable{}, ErrInvalidInput
	}
	err := db.QueryRowContext(ctx, "SELECT state FROM gomoku_rooms WHERE code=? AND expires_at>?", code, now).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return battleTable{}, ErrRoomNotFound
	}
	if err != nil {
		return battleTable{}, err
	}
	if err = json.Unmarshal(raw, &r); err != nil {
		return battleTable{}, err
	}
	if r.GameType == "" {
		r.GameType = "gomoku"
	}
	i := slices.Index(r.Actors, actor)
	if game != r.GameType || i < 0 || r.IdleUntil <= now || (r.Phase != "waiting" && r.Phase != "playing") ||
		requirePlaying && (r.Phase != "playing" || len(r.Actors) != 2) ||
		r.Phase == "playing" && r.Seconds > 0 && now >= r.StartedAt+int64(r.Seconds)*1000 {
		return battleTable{}, ErrForbidden
	}
	return battleTable{BattleVoiceSeat{Index: i, Epoch: r.VoiceEpoch, Revision: int64(r.Round)}, r.Actors}, nil
}

func (s *Service) BoardVoiceSeat(ctx context.Context, game, actor, code string) (BattleVoiceSeat, error) {
	t, e := boardMedia(ctx, s.store.db, game, actor, code, s.now().UnixMilli(), true)
	return t.BattleVoiceSeat, e
}

func (s *Service) BoardChat(ctx context.Context, game, actor string, c BattleCommand) ([]BattleMessage, []string, error) {
	tx, e := s.store.db.BeginTx(ctx, nil)
	if e != nil {
		return nil, nil, e
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	t, e := boardMedia(ctx, tx, game, actor, c.Code, now, c.FinishOnly)
	if e != nil {
		return nil, nil, e
	}
	rows, changed, err := duoChat(ctx, tx, "board_chat", game, now, t.BattleVoiceSeat, len(t.actors), c)
	if changed {
		return rows, t.actors, err
	}
	return rows, nil, err
}

// Only the live socket supplies the room and seat. No client-provided
// identifier can select another squad's history.
func (s *Service) SquadChat(ctx context.Context, room string, seat int, c BattleCommand) ([]BattleMessage, bool, error) {
	if room == "" || seat < 0 || seat > 1 {
		return nil, false, ErrForbidden
	}
	tx, e := s.store.db.BeginTx(ctx, nil)
	if e != nil {
		return nil, false, e
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	if c.Action == "chat" {
		if _, e = tx.ExecContext(ctx, "DELETE FROM squad_chat WHERE sent_at<?", now-(24*time.Hour).Milliseconds()); e != nil {
			return nil, false, e
		}
	}
	c.Code = room
	return duoChat(ctx, tx, "squad_chat", "zombie", now, BattleVoiceSeat{Index: seat}, 2, c)
}
