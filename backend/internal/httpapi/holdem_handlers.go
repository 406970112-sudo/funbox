package httpapi

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"slices"
	"strconv"
	"time"

	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
)

// Operational switches supplement the mini-admin feature gate. Draining
// tables must not prevent existing players from settling or reading scores.
func holdemDisabled(part string) bool { return os.Getenv("HOLDEM_DISABLE_"+part) == "1" }

func holdemVoiceKey(id string, epoch int64) string {
	return "holdem:" + id + ":" + strconv.FormatInt(epoch, 10)
}

// Invalidate the old roster immediately on a seat change. The relay rechecks
// the same epoch on admission and periodically for long-lived connections.
func (h *battleVoiceHub) revokeHoldem(roomID string, reset bool, removed []string) {
	if roomID == "" || (!reset && len(removed) == 0) {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for key, room := range h.rooms {
		changed := false
		for seat, p := range room {
			if p.grant.HoldemID == roomID && (reset || slices.Contains(removed, p.grant.Actor)) {
				delete(room, seat)
				h.detach(p, 4002)
				changed = true
			}
		}
		if changed {
			if len(room) == 0 {
				delete(h.rooms, key)
			} else {
				voiceRoster(room)
			}
		}
	}
}

func (s *Server) publishHoldem(id string, version int64, targets []string, seq int64) {
	for _, target := range targets {
		payload := map[string]any{"roomId": id, "roomVersion": version}
		if seq > 0 {
			payload["sequence"] = seq
		}
		s.realtimeHub.Publish("battle:holdem:"+target, realtime.Event{Type: "holdem.updated", Data: payload})
	}
}

func (s *Server) monitorHoldem(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		changes, err := s.scoreService.SweepHoldem(ctx)
		if err != nil && ctx.Err() == nil {
			log.Printf("holdem deadlines: %v", err)
		}
		for _, c := range changes {
			s.battleVoice.revokeHoldem(c.RoomID, c.MediaReset, c.MediaRemoved)
			s.publishHoldem(c.RoomID, c.Version, c.Targets, 0)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Server) handleHoldem(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	var c score.HoldemCommand
	if err := decodeJSONBody(r, &c); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if !s.allowBattleCommand(w, r, "holdem", c.Action, &c.FinishOnly) {
		return
	}
	c.Placement = r.URL.Query().Get("placement")
	actor := s.battleActor(w, r, c.Action, &c.Name, &c.AvatarURL, &c.GuestActor)
	if actor == "" {
		return
	}
	if (c.Action == "create" && holdemDisabled("CREATE")) || ((c.Action == "voice" || c.Action == "voiceGuide") && holdemDisabled("VOICE")) {
		writeJSON(w, 503, map[string]string{"error": "holdem_" + c.Action + "_disabled"})
		return
	}
	if c.Action == "prop" {
		s.tableProp(w, r, "holdem", c.RoomID, actor, c.BattleCommand, c.PhraseID)
		return
	}
	if c.Action == "voiceGuide" {
		s.claimVoiceGuide(w, r, actor, "holdem", c.RoomID, c.VoiceEpoch)
		return
	}
	c.LookupAvatarPreset = s.lookupAvatarPreset
	c.QuickOnly = holdemDisabled("TEXT")
	action := c.Action
	view, targets, err := s.scoreService.Holdem(r.Context(), actor, c)
	s.battleVoice.revokeHoldem(view.RoomID, view.MediaReset, view.MediaRemoved)
	// An incoming message can also advance an expired turn. Spectators
	// receive the state change but never the private chat cursor.
	s.publishHoldem(view.RoomID, view.Version, targets, 0)
	if len(view.ChatTargets) != 0 && len(view.Messages) != 0 {
		s.publishHoldem(view.RoomID, view.Version, view.ChatTargets, view.Messages[len(view.Messages)-1].ID)
	}
	if err != nil {
		switch {
		case errors.Is(err, score.ErrVersionConflict):
			writeJSON(w, 409, map[string]string{"error": "score_version_conflict"})
		case errors.Is(err, score.ErrChatTooFast):
			writeJSON(w, 429, map[string]string{"error": "rate_limited"})
		default:
			s.writeScoreError(w, err)
		}
		return
	}
	if view.MatchPreview {
		writeJSON(w, 200, map[string]any{"matchPreview": true, "preview": view.Preview, "title": view.Title, "limit": view.Limit, "hostName": view.HostName, "roomId": view.RoomID})
		return
	}
	if view.Preview {
		writeJSON(w, 200, map[string]any{"preview": true, "roomId": view.RoomID, "title": view.Title})
		return
	}
	switch action {
	case "ticket":
		if view.Left || view.RoomID == "" || view.Final != nil {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		if !s.allowRateLimitedRequest(w, r, "battle-ticket:"+actor) {
			return
		}
		ticket, _, err := s.realtimeHub.IssueTicket("battle:holdem:" + actor)
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"ticket": ticket})
		return
	case "qr":
		if view.Invite == "" || view.Phase != "waiting" || len(view.Members) >= view.Limit {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		q := r.URL.Query()
		image, err := s.scoreService.BattleCode(r.Context(), "th_"+q.Get("placement")[:1]+"_"+view.Invite, q.Get("envVersion"))
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, image)
		return
	case "voice":
		seat, err := s.scoreService.HoldemVoiceSeat(r.Context(), actor, c.RoomID)
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		if seat.Epoch != c.VoiceEpoch {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		account, _ := authenticatedUserFromContext(r.Context())
		s.issueVoiceTicket(w, r, voiceGrant{Code: holdemVoiceKey(c.RoomID, seat.Epoch), HoldemID: c.RoomID, Actor: actor, Placement: r.URL.Query().Get("placement"), Role: account.Role, Seat: seat})
		return
	}
	count := 0
	if view.Hand != nil && view.ChatEnabled {
		count = s.battleVoice.count(holdemVoiceKey(view.RoomID, view.VoiceEpoch))
	}
	if action == "sync" && !view.Left && view.Version == c.Version && c.Version > 0 && view.VoiceEpoch == c.VoiceEpoch {
		writeJSON(w, 200, map[string]any{"code": view.Code, "roomId": view.RoomID, "version": view.Version, "now": view.Now, "voiceCount": count, "messages": view.Messages})
		return
	}
	view.QuickOnly = c.QuickOnly
	writeJSON(w, 200, struct {
		score.HoldemView
		VoiceCount    int  `json:"voiceCount"`
		VoiceDisabled bool `json:"voiceDisabled,omitempty"`
		AudioDisabled bool `json:"audioDisabled,omitempty"`
	}{view, count, holdemDisabled("VOICE"), holdemDisabled("AUDIO")})
}
