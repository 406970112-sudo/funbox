package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"my-first-expo-app/backend/internal/score"
)

func (r *zombieRoom) voiceKey() string {
	return "zombie:" + r.talkID + ":" + strconv.FormatInt(r.revision, 10)
}

// All room changes below are serialized by the squad hub. The existing
// host's start/end frames delimit a run; loadout messages never enable voice.
func (h *zombieHub) revokeVoice(r *zombieRoom) {
	if h.voices != nil && r.playing {
		h.voices.closeRoom(r.voiceKey())
	}
	r.revision++
}

type zombieVoiceFrame struct {
	ID     *uint32
	Config *struct{}
	End    bool
}

func (h *zombieHub) observeFrame(r *zombieRoom, f zombieVoiceFrame) {
	if f.End && r.playing && *f.ID == r.runID {
		h.revokeVoice(r)
		r.playing = false
		// The final frame or its acknowledgement may need retransmission
		// after reconnecting, even though voice is already closed.
		r.settled = true
	} else if !f.End && f.Config != nil && (!r.playing || r.runID != *f.ID) {
		h.revokeVoice(r)
		r.playing = true
		r.settled = false
		r.runID = *f.ID
	}
}

func (h *zombieHub) authorizeVoice(g voiceGrant) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	seat := h.tokens[g.Actor]
	if seat == nil || seat.peer == nil || seat.partner() == nil {
		return false
	}
	r := seat.room
	return r.playing && !r.expired(time.Now()) && seat.role == g.Seat.Index && g.Code == r.voiceKey() && r.from == g.Placement
}

// The private reconnect token stays inside the hub. Recipients only see
// a cursor, then fetch text through their own authenticated game connection.
func (s *Server) squadMedia(ctx context.Context, h *zombieHub, seat *zombieSeat, p *zombiePeer, data []byte) {
	var req struct {
		ID      int
		Command score.BattleCommand
	}
	if json.Unmarshal(data, &req) != nil || req.ID <= 0 {
		return
	}
	c := req.Command
	out := map[string]any{"type": "media", "id": req.ID}
	h.mu.Lock()
	room := seat.room
	if seat.peer != p || room.expired(time.Now()) {
		h.mu.Unlock()
		return
	}
	if seat.partner() == nil || c.Action == "voice" && !room.playing {
		h.mu.Unlock()
		out["error"] = "score_invalid_state"
		p.send(out)
		return
	}
	if c.Action == "voice" {
		if _, limited := s.rateLimiter.Allow("battle-voice:zombie:" + seat.token); limited {
			h.mu.Unlock()
			out["error"] = "rate_limited"
			p.send(out)
			return
		}
		grant := voiceGrant{
			Game: "zombie", Code: room.voiceKey(), Actor: seat.token, Role: seat.audience,
			Placement: room.from, Seat: score.BattleVoiceSeat{Index: seat.role, Revision: room.revision},
		}
		h.mu.Unlock()
		ticket, err := s.voiceTicket(ctx, grant)
		if err != nil {
			out["error"] = "media_failed"
		} else {
			out["ticket"] = ticket
		}
		p.send(out)
		return
	}
	key := room.voiceKey()
	h.mu.Unlock()
	if s.scoreService == nil {
		out["error"] = "media_failed"
		p.send(out)
		return
	}
	rows, changed, err := s.scoreService.SquadChat(ctx, room.talkID, seat.role, c)
	switch {
	case errors.Is(err, score.ErrChatTooFast):
		out["error"] = "rate_limited"
	case errors.Is(err, score.ErrInvalidInput):
		out["error"] = "score_invalid_input"
	case err != nil:
		out["error"] = "media_failed"
	default:
		out["messages"] = rows
		out["voiceCount"] = s.battleVoice.count(key)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if seat.peer == p {
		p.send(out)
	}
	if other := seat.partner(); other != nil && changed {
		other.send(map[string]any{"type": "chatChanged", "sequence": rows[len(rows)-1].ID})
	}
}
