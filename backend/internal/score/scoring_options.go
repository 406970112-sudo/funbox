package score

import (
	"context"
	"database/sql"
	"encoding/json"
)

// Mode is fixed at room creation. A recorder is an additional participant,
// never a replacement for the host's settlement or reversal privileges.
type ScoringOptions struct {
	ScoringMode string   `json:"scoringMode,omitempty"`
	RecorderID  string   `json:"recorderId,omitempty"`
	QuickSteps  []int    `json:"quickSteps,omitempty"`
	SeatOrder   []string `json:"seatOrder,omitempty"`
}

type ScoringPatch struct {
	RecorderID *string  `json:"recorderId,omitempty"`
	QuickSteps []int    `json:"quickSteps,omitempty"`
	SeatOrder  []string `json:"seatOrder,omitempty"`
}

func saveScoringOptions(ctx context.Context, tx *sql.Tx, id string, options ScoringOptions) error {
	data, err := json.Marshal(options)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "UPDATE score_rooms SET scoring_options = ? WHERE id = ?", string(data), id)
	return err
}

func (s *Service) UpdateScoringOptions(ctx context.Context, actor Actor, meta CommandMeta, patch ScoringPatch) (RoomSnapshot, error) {
	if meta.ExpectedRoomVersion <= 0 || (patch.RecorderID == nil && patch.QuickSteps == nil && patch.SeatOrder == nil) {
		return RoomSnapshot{}, ErrInvalidInput
	}
	return s.mutate(ctx, actor, meta, "room.scoring", patch, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.GameType != GameTypeGeneric && room.GameType != GameTypeMahjong {
			return ErrInvalidState
		}
		options := room.ScoringOptions
		active := activeParticipants(room.Participants)
		ids := participantIDs(active)
		if patch.RecorderID != nil {
			if options.ScoringMode != "managed" || (*patch.RecorderID != "" && !containsString(ids, *patch.RecorderID)) {
				return ErrInvalidInput
			}
			options.RecorderID = *patch.RecorderID
		}
		if patch.QuickSteps != nil {
			if len(patch.QuickSteps) != 4 {
				return ErrInvalidInput
			}
			seen := map[int]bool{}
			for _, n := range patch.QuickSteps {
				if n < 1 || n > 9999 || seen[n] {
					return ErrInvalidInput
				}
				seen[n] = true
			}
			options.QuickSteps = patch.QuickSteps
		}
		if patch.SeatOrder != nil {
			if room.GameType != GameTypeMahjong || room.Status != RoomWaiting {
				return ErrInvalidState
			}
			if len(ids) < 2 || len(ids) > 4 || len(ids) != len(patch.SeatOrder) {
				return ErrInvalidInput
			}
			seen := map[string]bool{}
			for _, id := range patch.SeatOrder {
				if !containsString(ids, id) || seen[id] {
					return ErrInvalidInput
				}
				seen[id] = true
			}
			options.SeatOrder = patch.SeatOrder
		}
		return saveScoringOptions(ctx, tx, room.ID, options)
	})
}

// Keep confirmed positions while people join/leave the waiting room. At
// start these IDs become permanent seat numbers shared by all viewers.
func prepareScoringOptions(room *RoomSnapshot) {
	if len(room.SeatOrder) == 0 {
		return
	}
	if room.Status != RoomWaiting {
		room.SeatOrder = nil
		return
	}
	ids := participantIDs(activeParticipants(room.Participants))
	order := []string{}
	for _, id := range room.SeatOrder {
		if containsString(ids, id) {
			order = append(order, id)
		}
	}
	for _, id := range ids {
		if !containsString(order, id) {
			order = append(order, id)
		}
	}
	room.SeatOrder = order
	for i, p := range room.Participants {
		for pos, id := range order {
			if p.ID == id {
				room.Participants[i].MahjongSeat = pos + 1
			}
		}
	}
}
