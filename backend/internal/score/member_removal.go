package score

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

var (
	ErrParticipantRemoved = fmt.Errorf("removed by room host: %w", ErrUnauthorized)
	ErrRejoinApproval     = errors.New("host approval required to rejoin")
)

func (s *Service) ManageRemoval(ctx context.Context, actor Actor, meta CommandMeta, id, action string) (RoomSnapshot, error) {
	payload := map[string]string{"participantId": id}
	if action != "remove" {
		payload["action"] = action
	}
	return s.mutate(ctx, actor, meta, "participant.remove", payload, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost || actor.ParticipantID == id {
			return ErrForbidden
		}
		var target *Participant
		for i := range room.Participants {
			if room.Participants[i].ID == id {
				target = &room.Participants[i]
				break
			}
		}
		if target == nil || target.Role != ParticipantGuest {
			return ErrParticipantMissing
		}
		if room.CurrentRound != nil || (room.Status != RoomWaiting && room.Status != RoomActive) {
			return ErrInvalidState
		}
		var next string
		switch action {
		case "allowRejoin":
			if target.Status != ParticipantRemoved || target.Removal == "allowed" {
				return ErrInvalidState
			}
			next = "allowed"
		case "undoRemove":
			if target.Removal != "scheduled" || room.CurrentZhaJinHuaHand == nil {
				return ErrInvalidState
			}
		case "remove":
			if target.Status != ParticipantActive || target.Removal != "" {
				return ErrInvalidState
			}
			if room.CurrentZhaJinHuaHand == nil || target.SeatStatus == "pending" || target.SeatStatus == "left" {
				return s.removeSeat(ctx, tx, room, id)
			}
			if room.ZhaJinHuaSettings.RulesVersion != 2 || findZhaJinHuaPlayer(room.CurrentZhaJinHuaHand.Players, id) == nil {
				return ErrInvalidState
			}
			next = "scheduled"
		default:
			return ErrInvalidInput
		}
		_, err := tx.ExecContext(ctx, "UPDATE score_participants SET removal=? WHERE room_id=? AND id=?", next, room.ID, id)
		return err
	})
}

func (s *Service) removeSeat(ctx context.Context, tx *sql.Tx, room RoomSnapshot, id string) error {
	result, err := tx.ExecContext(ctx, `UPDATE score_participants
		SET status='removed', removal='', token_version=token_version+1, last_seen_at=?
		WHERE id=? AND room_id=? AND status='active' AND role='guest'`, s.now().Unix(), id, room.ID)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		return ErrParticipantMissing
	}
	if room.GameType == GameTypeMahjong {
		return s.clearMahjongRoomInvitations(ctx, tx, room.ID)
	}
	if room.ZhaJinHuaSettings.RulesVersion == 2 && room.PendingHostParticipantID == id {
		_, err = tx.ExecContext(ctx, "UPDATE score_zjh_v2_settings SET pending_host_id='' WHERE room_id=?", room.ID)
	}
	return err
}

func (s *Service) finishManagedHand(ctx context.Context, tx *sql.Tx, room RoomSnapshot, hand *ZhaJinHuaHand) error {
	if err := saveV2Hand(ctx, tx, hand); err != nil {
		return err
	}
	for _, p := range room.Participants {
		if p.Removal == "scheduled" {
			if err := s.removeSeat(ctx, tx, room, p.ID); err != nil {
				return err
			}
		}
	}
	return nil
}

// A revoked token is never a room credential. It can only identify the
// previous anonymous seat, after the ordinary invite/password check.
func (s *Service) rejoinRemoved(ctx context.Context, tx *sql.Tx, room RoomSnapshot, userID, previousToken string, active int) (JoinRoomResult, bool, error) {
	var empty JoinRoomResult
	if userID == "" && previousToken == "" {
		return empty, false, nil
	}
	proof, proofErr := s.parseToken(previousToken, "score_guest")
	for _, p := range room.Participants {
		if p.Status != ParticipantRemoved {
			continue
		}
		account := p.UserID != "" && p.UserID == userID
		guest := proofErr == nil && p.UserID == "" && proof.RoomID == room.ID && proof.ParticipantID == p.ID
		if !account && !guest {
			continue
		}
		if p.Removal != "allowed" {
			return empty, true, ErrRejoinApproval
		}
		if room.MaxPlayers > 0 && active >= room.MaxPlayers {
			return empty, true, ErrRoomFull
		}
		if room.CurrentZhaJinHuaHand != nil || room.CurrentRound != nil {
			return empty, true, ErrInvalidState
		}
		var version int
		err := tx.QueryRowContext(ctx, `UPDATE score_participants SET status='active', removal='', last_seen_at=?
			WHERE room_id=? AND id=? AND status='removed' AND removal='allowed' AND (token_version=? OR ?)
			RETURNING token_version`, s.now().Unix(), room.ID, p.ID, proof.TokenVersion+1, account).Scan(&version)
		if errors.Is(err, sql.ErrNoRows) {
			return empty, true, ErrUnauthorized
		}
		if err != nil {
			return empty, true, err
		}
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			// The host has already approved this seat between hands.
			if _, err := tx.ExecContext(ctx, "UPDATE score_zjh_seats SET seat_status='seated' WHERE participant_id=?", p.ID); err != nil {
				return empty, true, err
			}
		}
		if room.GameType == GameTypeMahjong && room.Status == RoomActive && p.MahjongSeat == 0 {
			if err := seatReturningPlayer(ctx, tx, room, p.ID); err != nil {
				return empty, true, err
			}
		}
		if _, err := bumpRoomAndAppendEvent(ctx, tx, room.ID, p.ID, "participant.rejoined", map[string]string{"participantId": p.ID}, s.now().UTC()); err != nil {
			return empty, true, err
		}
		snapshot, err := s.loadRoomSnapshot(ctx, tx, room.ID)
		if err != nil {
			return empty, true, err
		}
		token, err := s.signToken(tokenClaims{Type: "score_guest", RoomID: room.ID, ParticipantID: p.ID, TokenVersion: version}, s.guestTTL)
		if err != nil {
			return empty, true, err
		}
		snapshot.SelfParticipantID = p.ID
		return JoinRoomResult{Room: snapshot, Actor: Actor{ParticipantID: p.ID, UserID: p.UserID, RoomID: room.ID, Role: ParticipantGuest, tokenVersion: version}, GuestToken: token}, true, nil
	}
	return empty, false, nil
}

func seatReturningPlayer(ctx context.Context, tx *sql.Tx, room RoomSnapshot, id string) error {
	// A player removed before the first deal has no permanent wind yet.
	var taken [5]bool
	for _, p := range room.Participants {
		if p.Status == ParticipantActive && p.MahjongSeat == 0 {
			return seedMahjongSeats(ctx, tx, room.ID)
		}
		if p.MahjongSeat > 0 {
			taken[p.MahjongSeat] = true
		}
	}
	for i := 1; i <= 4; i++ {
		if !taken[i] {
			_, err := tx.ExecContext(ctx, "INSERT INTO score_mahjong_seats(participant_id,seat) VALUES (?,?)", id, i)
			return err
		}
	}
	return ErrRoomFull
}
