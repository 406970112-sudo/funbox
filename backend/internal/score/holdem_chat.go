package score

import (
	"context"
	"crypto/hmac"
	"database/sql"
	"errors"
	"strings"
)

// IDs start at 1 and follow the shared mini-program table/chat.js picker.
var holdemPhrases = [...]string{
	"这也能赢！",
	"快点吧，我等到花儿都谢了！",
	"你的牌打得也太好了吧！",
	"别催，让我掐指一算！",
	"你是不是在吓唬我？",
	"这你也敢跟？",
	"别走，决战到天亮！",
}

func (r *holdemRoom) messages(ctx context.Context, tx *sql.Tx, c HoldemCommand) ([]BattleMessage, error) {
	var after int64
	if c.ChatAfter != nil && c.VoiceEpoch == r.Epoch {
		after = *c.ChatAfter
	}
	rows, err := tx.QueryContext(ctx, `SELECT seq,seat,sent_at,body,sticker FROM holdem_chat WHERE room_id=? AND epoch=? AND seq>? ORDER BY seq`, r.ID, r.Epoch, after)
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

// Retain a keyed digest beyond the last 60 message bodies. The read cursor is
// independent of the message ID, so retries can also fetch later messages.
func (s *Service) sendHoldemChat(ctx context.Context, tx *sql.Tx, r *holdemRoom, actor string, c HoldemCommand, now int64) (bool, error) {
	seat, err := r.mediaSeat(actor)
	if err != nil || seat.Epoch != c.VoiceEpoch {
		return false, ErrForbidden
	}
	if c.ChatAfter == nil || *c.ChatAfter < 0 {
		return false, ErrInvalidInput
	}
	switch {
	case c.PhraseID != 0:
		if c.PhraseID < 1 || c.PhraseID > len(holdemPhrases) || c.Sticker != 0 || c.Text != "" {
			return false, ErrInvalidInput
		}
		c.Text = holdemPhrases[c.PhraseID-1]
	case c.Sticker != 0:
		if c.Sticker < 1 || c.Sticker > chatStickerCount || c.Text != "" {
			return false, ErrInvalidInput
		}
	default:
		if c.QuickOnly || !validChatText(c.Text) {
			return false, ErrInvalidInput
		}
		c.Text = strings.TrimSpace(c.Text)
	}
	id := r.Seats[seat.Index]
	fp := s.holdemDigest([]any{c.PhraseID, c.Text, c.Sticker})
	if _, err = tx.ExecContext(ctx, `DELETE FROM holdem_chat_receipts AS old WHERE room_id=? AND sent_at<?
	AND NOT EXISTS(SELECT 1 FROM holdem_chat m WHERE m.room_id=old.room_id AND m.epoch=old.epoch
	AND m.member_id=old.member_id AND m.request_id=old.request_id)`, r.ID, now-roomIdleTimeout.Milliseconds()); err != nil {
		return false, err
	}
	var last int64
	var sent sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(seq),0),MAX(CASE WHEN member_id=? THEN sent_at END)
		FROM holdem_chat WHERE room_id=? AND epoch=?`, id, r.ID, r.Epoch).Scan(&last, &sent)
	if err != nil {
		return false, err
	}
	if *c.ChatAfter > last {
		return false, ErrInvalidInput
	}
	var previous []byte
	err = tx.QueryRowContext(ctx, `SELECT fingerprint FROM holdem_chat_receipts WHERE room_id=? AND epoch=? AND member_id=? AND request_id=?`,
		r.ID, r.Epoch, id, c.RequestID).Scan(&previous)
	if err == nil {
		if !hmac.Equal(fp, previous) {
			return false, ErrActionIDReused
		}
		return false, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	if sent.Valid && now-sent.Int64 < 700 {
		return false, ErrChatTooFast
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO holdem_chat_receipts(room_id,epoch,member_id,request_id,fingerprint,sent_at) VALUES(?,?,?,?,?,?)`,
		r.ID, r.Epoch, id, c.RequestID, fp, now); err != nil {
		return false, err
	}
	last++
	if _, err = tx.ExecContext(ctx, `INSERT INTO holdem_chat(room_id,epoch,seq,member_id,seat,request_id,body,sticker,sent_at)
		VALUES(?,?,?,?,?,?,?,?,?)`, r.ID, r.Epoch, last, id, seat.Index, c.RequestID, c.Text, c.Sticker, now); err != nil {
		return false, err
	}
	if last > battleChatLimit {
		_, err = tx.ExecContext(ctx, `DELETE FROM holdem_chat WHERE room_id=? AND epoch=? AND seq<=?`, r.ID, r.Epoch, last-battleChatLimit)
	}
	return true, err
}
