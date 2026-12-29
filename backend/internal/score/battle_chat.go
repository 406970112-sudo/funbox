package score

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	battleChatLimit  = 60
	chatStickerCount = 29
)

// IDs are shared by both tables. Keep the first seven for earlier clients.
var chatPhrases = [...]struct {
	text    string
	sticker int
}{
	{"这也能赢！", 9},
	{"快点吧，我等到花儿都谢了！", 7},
	{"你的牌打得也太好了吧！", 6},
	{"别催，让我掐指一算！", 3},
	{"你是不是在吓唬我？", 8},
	{"这你也敢跟？", 5},
	{"别走，决战到天亮！", 1},
	{"好牌！", 3},
	{"你在演我？", 8},
	{"稳住啊", 4},
	{"让我想想", 12},
	{"别催嘛", 22},
	{"我跟了", 15},
	{"有点心虚", 10},
	{"我认输", 13},
	{"太会了！", 6},
	{"手气不错", 16},
	{"再来一局", 1},
	{"又想偷鸡", 25},
	{"偷鸡成功", 26},
	{"抓鸡", 28},
	{"快点呀", 19},
	// 23–25 金花专属，26–31 德州专属。旧消息编号不变。
	{"比一把！", 15},
	{"闷到底", 11},
	{"看牌别吓我", 3},
	{"过牌", 22},
	{"推了", 5},
	{"All-in", 5},
	{"河杀", 9},
	{"平分底池", 2},
	{"慢打演我", 8},
	{"等我一下", 22},
	{"再喊一位", 21},
	{"可以开啦", 6},
}

var ErrChatTooFast = errors.New("battle chat rate limited")

type BattleMessage struct {
	ReplyTo      int64  `json:"propReplyTo,omitempty"`
	ReplyFrom    string `json:"propReplyFrom,omitempty"`
	PropID       string `json:"propId,omitempty"`
	ID           int64  `json:"id"`
	Seat         int    `json:"seat"`
	At           int64  `json:"at"`
	Text         string `json:"text,omitempty"`
	Sticker      int    `json:"sticker,omitempty"`
	QuickSticker int    `json:"quickSticker,omitempty"`
	ChatTarget   *int   `json:"chatTarget,omitempty"`
}

func battleMessages(ctx context.Context, tx *sql.Tx, code string, epoch, after int64) ([]BattleMessage, error) {
	return roomMessages(ctx, tx, "battle_chat", code, epoch, after)
}

// The table is selected by the server, never by the request.
func roomMessages(ctx context.Context, tx *sql.Tx, name, code string, epoch, after int64) ([]BattleMessage, error) {
	source := "''" // Board and squad chats do not carry prop events.
	if name == "battle_chat" {
		source = "prop_reply_from"
	}
	rows, err := tx.QueryContext(ctx, `SELECT seq,seat,sent_at,body,sticker,target_seat,prop_id,prop_reply_to,`+source+` FROM `+name+`
		WHERE code=? AND epoch=? AND seq>? ORDER BY seq`, code, epoch, after)
	if err != nil {
		return nil, err
	}
	return readChatMessages(rows)
}

func readChatMessages(rows *sql.Rows) ([]BattleMessage, error) {
	defer rows.Close()
	var messages []BattleMessage
	for rows.Next() {
		var m BattleMessage
		if err := rows.Scan(&m.ID, &m.Seat, &m.At, &m.Text, &m.Sticker, &m.ChatTarget, &m.PropID, &m.ReplyTo, &m.ReplyFrom); err != nil {
			return nil, err
		}
		// Older clients render sticker instead of text. Keep their text visible.
		if m.Text != "" {
			m.QuickSticker, m.Sticker = m.Sticker, 0
		}
		messages = append(messages, m)
	}
	return messages, rows.Err()
}

// Only an approved phrase can store both fields. Typed text stays plain even
// when it exactly matches a shortcut.
func chatContent(id int, text string, sticker int, quickOnly, holdem bool) (string, int, error) {
	switch {
	case id != 0:
		if id < 1 || id > len(chatPhrases) || text != "" || sticker != 0 {
			return "", 0, ErrInvalidInput
		}
		if (id >= 23 && id <= 25 && holdem) || (id >= 26 && id <= 31 && !holdem) {
			return "", 0, ErrInvalidInput
		}
		p := chatPhrases[id-1]
		return p.text, p.sticker, nil
	case sticker != 0:
		if sticker < 1 || sticker > chatStickerCount || text != "" {
			return "", 0, ErrInvalidInput
		}
	case quickOnly || !validChatText(text):
		return "", 0, ErrInvalidInput
	}
	return strings.TrimSpace(text), sticker, nil
}

// A directed reaction is a normal table message, never a game action.
func validChatTarget(target *int, sender, seats, sticker int, text string) bool {
	if target == nil {
		return true
	}
	return *target >= 0 && *target < seats && *target != sender && text == "" &&
		(sticker == 2 || sticker == 7 || sticker == 19 || sticker == 28)
}

func validChatText(body string) bool {
	if body == "" || utf8.RuneCountInString(body) > 80 {
		return false
	}
	visible := false
	for _, r := range body {
		if unicode.IsControl(r) || unicode.In(r, unicode.Bidi_Control, unicode.Zl, unicode.Zp) {
			return false
		}
		if unicode.IsGraphic(r) && !unicode.IsSpace(r) && !unicode.IsMark(r) {
			visible = true
		}
	}
	return visible
}

var sichuanPhrases = [...]struct {
	text    string
	sticker int
}{
	{"巴适得板！", 6},
	{"莫慌，慢慢打", 7},
	{"换三张咯", 3},
	{"定缺了哟", 4},
	{"想摸个杠", 18},
	{"自摸安逸", 16},
	{"再来一盘", 1},
	{"大胡一把", 9},
	{"人齐了，开整！", 2},
}

func battleChatContent(c BattleCommand) (string, int, error) {
	text := strings.TrimSpace(c.Text)
	if c.Sichuan && c.PhraseID != 0 {
		switch c.PhraseID {
		case 1, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 22, 32, 33, 34:
		default:
			index := c.PhraseID - 201
			if index < 0 || index >= len(sichuanPhrases) || text != "" || c.Sticker != 0 {
				return "", 0, ErrInvalidInput
			}
			line := sichuanPhrases[index]
			return line.text, line.sticker, nil
		}
	}
	return chatContent(c.PhraseID, text, c.Sticker, false, false)
}

// Seat check, deduplication and catch-up share a transaction. Chat never writes
// the game snapshot or its version, receipts, idle timer or turn deadline.
func (s *Service) SendBattleChat(ctx context.Context, actor string, c BattleCommand) ([]BattleMessage, []string, error) {
	if c.RequestID == "" || len(c.RequestID) > 96 || c.ChatAfter == nil || *c.ChatAfter < 0 {
		return nil, nil, ErrInvalidInput
	}
	var err error
	c.Text, c.Sticker, err = battleChatContent(c)
	if err != nil {
		return nil, nil, err
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	table, err := activeBattleTable(ctx, tx, actor, c.Code, now, !c.FinishOnly)
	if err != nil {
		return nil, nil, err
	}
	if table.Sichuan != c.Sichuan || table.Sangong != c.SangongGame || table.Joker != c.JokerGame {
		return nil, nil, ErrForbidden
	}
	rows, changed, err := writeRoomChat(ctx, tx, "battle_chat", now, table.BattleVoiceSeat, len(table.actors), c)
	if changed {
		return rows, table.actors, err
	}
	return rows, nil, err
}

func writeRoomChat(ctx context.Context, tx *sql.Tx, name string, now int64, seat BattleVoiceSeat, seats int, c BattleCommand) ([]BattleMessage, bool, error) {
	var err error
	if seat.Epoch != c.VoiceEpoch {
		return nil, false, ErrForbidden
	}
	if !validChatTarget(c.ChatTarget, seat.Index, seats, c.Sticker, c.Text) {
		return nil, false, ErrInvalidInput
	}
	var last, sent int64
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(seq),0), COALESCE(MAX(CASE WHEN seat=? THEN sent_at END),0)
		FROM `+name+` WHERE code=? AND epoch=?`, seat.Index, c.Code, seat.Epoch).Scan(&last, &sent); err != nil {
		return nil, false, err
	}
	if *c.ChatAfter > last {
		return nil, false, ErrInvalidInput
	}
	var body string
	var sticker int
	var priorTarget *int
	err = tx.QueryRowContext(ctx, `SELECT body,sticker,target_seat FROM `+name+` WHERE code=? AND epoch=? AND seat=? AND request_id=?`,
		c.Code, seat.Epoch, seat.Index, c.RequestID).Scan(&body, &sticker, &priorTarget)
	var changed bool
	switch {
	case err == nil:
		if body != c.Text || sticker != c.Sticker || (priorTarget == nil) != (c.ChatTarget == nil) ||
			priorTarget != nil && *priorTarget != *c.ChatTarget {
			return nil, false, ErrActionIDReused
		}
	case errors.Is(err, sql.ErrNoRows):
		if sent != 0 && now-sent < 700 {
			return nil, false, ErrChatTooFast
		}
		last++
		if _, err = tx.ExecContext(ctx, `INSERT INTO `+name+`(code,epoch,seq,seat,request_id,body,sticker,sent_at,target_seat)
			VALUES(?,?,?,?,?,?,?,?,?)`, c.Code, seat.Epoch, last, seat.Index, c.RequestID, c.Text, c.Sticker, now, c.ChatTarget); err != nil {
			return nil, false, err
		}
		if last > battleChatLimit {
			if _, err = tx.ExecContext(ctx, "DELETE FROM "+name+" WHERE code=? AND epoch=? AND seq<=?",
				c.Code, seat.Epoch, last-battleChatLimit); err != nil {
				return nil, false, err
			}
		}
		changed = true
	default:
		return nil, false, err
	}
	messages, err := roomMessages(ctx, tx, name, c.Code, seat.Epoch, *c.ChatAfter)
	if err != nil {
		return nil, false, err
	}
	if err = tx.Commit(); err != nil {
		return nil, false, err
	}
	return messages, changed, nil
}
