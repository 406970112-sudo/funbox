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
	chatStickerCount = 9
)

var ErrChatTooFast = errors.New("battle chat rate limited")

type BattleMessage struct {
	ID      int64  `json:"id"`
	Seat    int    `json:"seat"`
	At      int64  `json:"at"`
	Text    string `json:"text,omitempty"`
	Sticker int    `json:"sticker,omitempty"`
}

func battleMessages(ctx context.Context, tx *sql.Tx, code string, epoch, after int64) ([]BattleMessage, error) {
	rows, err := tx.QueryContext(ctx, `SELECT seq,seat,sent_at,body,sticker FROM battle_chat
		WHERE code=? AND epoch=? AND seq>? ORDER BY seq`, code, epoch, after)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var messages []BattleMessage
	for rows.Next() {
		var m BattleMessage
		if err = rows.Scan(&m.ID, &m.Seat, &m.At, &m.Text, &m.Sticker); err != nil {
			return nil, err
		}
		messages = append(messages, m)
	}
	return messages, rows.Err()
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

// Seat check, deduplication and catch-up share a transaction. Chat never writes
// the game snapshot or its version, receipts, idle timer or turn deadline.
func (s *Service) SendBattleChat(ctx context.Context, actor string, c BattleCommand) ([]BattleMessage, []string, error) {
	c.Text = strings.TrimSpace(c.Text)
	if c.RequestID == "" || len(c.RequestID) > 96 || c.ChatAfter == nil || *c.ChatAfter < 0 ||
		(c.Sticker == 0 && !validChatText(c.Text)) ||
		(c.Sticker != 0 && (c.Text != "" || c.Sticker < 1 || c.Sticker > chatStickerCount)) {
		return nil, nil, ErrInvalidInput
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	table, err := activeBattleTable(ctx, tx, actor, c.Code, now)
	if err != nil {
		return nil, nil, err
	}
	if table.Epoch != c.VoiceEpoch {
		return nil, nil, ErrForbidden
	}
	var last, sent int64
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(seq),0), COALESCE(MAX(CASE WHEN seat=? THEN sent_at END),0)
		FROM battle_chat WHERE code=? AND epoch=?`, table.Index, c.Code, table.Epoch).Scan(&last, &sent); err != nil {
		return nil, nil, err
	}
	if *c.ChatAfter > last {
		return nil, nil, ErrInvalidInput
	}
	var body string
	var sticker int
	err = tx.QueryRowContext(ctx, `SELECT body,sticker FROM battle_chat WHERE code=? AND epoch=? AND seat=? AND request_id=?`,
		c.Code, table.Epoch, table.Index, c.RequestID).Scan(&body, &sticker)
	var targets []string
	switch {
	case err == nil:
		if body != c.Text || sticker != c.Sticker {
			return nil, nil, ErrActionIDReused
		}
	case errors.Is(err, sql.ErrNoRows):
		if sent != 0 && now-sent < 700 {
			return nil, nil, ErrChatTooFast
		}
		last++
		if _, err = tx.ExecContext(ctx, `INSERT INTO battle_chat(code,epoch,seq,seat,request_id,body,sticker,sent_at)
			VALUES(?,?,?,?,?,?,?,?)`, c.Code, table.Epoch, last, table.Index, c.RequestID, c.Text, c.Sticker, now); err != nil {
			return nil, nil, err
		}
		if last > battleChatLimit {
			if _, err = tx.ExecContext(ctx, "DELETE FROM battle_chat WHERE code=? AND epoch=? AND seq<=?",
				c.Code, table.Epoch, last-battleChatLimit); err != nil {
				return nil, nil, err
			}
		}
		targets = table.actors
	default:
		return nil, nil, err
	}
	messages, err := battleMessages(ctx, tx, c.Code, table.Epoch, *c.ChatAfter)
	if err != nil {
		return nil, nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, nil, err
	}
	return messages, targets, nil
}
