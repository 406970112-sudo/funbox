package score

import (
	"context"
	"crypto/hmac"
	"database/sql"
	"errors"
	"slices"
)

func (r *holdemRoom) messages(ctx context.Context, tx *sql.Tx, c HoldemCommand) ([]BattleMessage, error) {
	var after int64
	if c.ChatAfter != nil && c.VoiceEpoch == r.Epoch {
		after = *c.ChatAfter
	}
	rows, err := tx.QueryContext(ctx, `SELECT seq,seat,sent_at,body,sticker,target_seat,prop_id,prop_reply_to,prop_reply_from FROM holdem_chat WHERE room_id=? AND epoch=? AND seq>? ORDER BY seq`, r.ID, r.Epoch, after)
	if err != nil {
		return nil, err
	}
	return readChatMessages(rows)
}

// Retain a keyed digest beyond the last 60 message bodies. The read cursor is
// independent of the message ID, so retries can also fetch later messages.
func (s *Service) sendHoldemChat(ctx context.Context, tx *sql.Tx, r *holdemRoom, actor string, c HoldemCommand, now int64) (bool, error) {
	seat, err := r.chatSeat(actor)
	if err != nil || seat.Epoch != c.VoiceEpoch {
		return false, ErrForbidden
	}
	if c.ChatAfter == nil || *c.ChatAfter < 0 {
		return false, ErrInvalidInput
	}
	text, sticker, err := chatContent(c.PhraseID, c.Text, c.Sticker, c.QuickOnly, true)
	if err != nil {
		return false, err
	}
	id := r.Seats[seat.Index]
	if !validChatTarget(c.ChatTarget, seat.Index, len(r.Seats), sticker, text) {
		return false, ErrInvalidInput
	}
	fields := []any{c.PhraseID, text, c.Sticker}
	if c.ChatTarget != nil {
		fields = append(fields, *c.ChatTarget)
	}
	fp := s.holdemDigest(fields)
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
	if c.ChatTarget != nil && slices.Contains(r.Leaving, r.Seats[*c.ChatTarget]) {
		return false, ErrInvalidInput
	}
	if sent.Valid && now-sent.Int64 < 700 {
		return false, ErrChatTooFast
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO holdem_chat_receipts(room_id,epoch,member_id,request_id,fingerprint,sent_at) VALUES(?,?,?,?,?,?)`,
		r.ID, r.Epoch, id, c.RequestID, fp, now); err != nil {
		return false, err
	}
	last++
	if _, err = tx.ExecContext(ctx, `INSERT INTO holdem_chat(room_id,epoch,seq,member_id,seat,request_id,body,sticker,sent_at,target_seat)
		VALUES(?,?,?,?,?,?,?,?,?,?)`, r.ID, r.Epoch, last, id, seat.Index, c.RequestID, text, sticker, now, c.ChatTarget); err != nil {
		return false, err
	}
	if last > battleChatLimit {
		_, err = tx.ExecContext(ctx, `DELETE FROM holdem_chat WHERE room_id=? AND epoch=? AND seq<=?`, r.ID, r.Epoch, last-battleChatLimit)
	}
	return true, err
}
