package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"

	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
)

func registerBattleRoutes(mux *http.ServeMux, s *Server) {
	mux.HandleFunc("POST /api/v1/miniprogram/three-card", s.withOptionalAuth(s.withAPIPipeline(s.handleBattle)))
	mux.HandleFunc("POST /api/v1/miniprogram/three-card/voice", s.withAPIPipeline(s.handleBattleVoiceHTTP))
}

// Uploads use opaque filenames, including presets saved before this release.
// Only an exact match can substitute a bundled image for the account photo.
func (s *Server) battleAvatarPreset(name string) string {
	if filepath.Ext(name) != ".jpg" {
		return ""
	}
	f, err := os.Open(filepath.Join(s.cfg.Storage.AvatarDir, filepath.Base(name)))
	if err != nil {
		return ""
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxPresetBytes+1))
	if err != nil || len(data) > maxPresetBytes {
		return ""
	}
	sum := sha256.Sum256(data)
	return avatarPresetBySHA256[hex.EncodeToString(sum[:])]
}

func (s *Server) handleBattle(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	admin := s.authService.MiniAdmin()
	if admin == nil {
		writeMiniAdminError(w, nil)
		return
	}
	f, err := admin.GetFeature(r.Context(), "three-card")
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	account, signed := authenticatedUserFromContext(r.Context())
	if !f.Enabled || !slices.Contains(f.VisiblePlacements, r.URL.Query().Get("placement")) || !f.Allows(account.Role) {
		writeJSON(w, 403, map[string]string{"error": "mini_feature_restricted"})
		return
	}
	if f.Maintenance {
		writeJSON(w, 503, map[string]string{"error": "mini_feature_maintenance"})
		return
	}
	var c score.BattleCommand
	if err = decodeJSONBody(r, &c); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	switch c.Action {
	case "guest", "create", "join", "qr":
		if !s.allowRateLimitedRequest(w, r, "battle-"+c.Action) {
			return
		}
	}
	if c.Action == "guest" {
		var b [32]byte
		if _, err = rand.Read(b[:]); err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"key": base64.RawURLEncoding.EncodeToString(b[:])})
		return
	}
	actor := "u:" + account.ID
	if signed && (c.Action == "create" || c.Action == "join") {
		if c.Name == "" {
			c.Name = account.DisplayName
		}
		if account.AvatarFile != "" {
			c.AvatarURL = "/avatars/" + account.AvatarFile
		}
	}
	if !signed {
		key, err := base64.RawURLEncoding.DecodeString(r.Header.Get("X-Battle-Key"))
		if err != nil || len(key) != 32 {
			s.writeScoreError(w, score.ErrUnauthorized)
			return
		}
		hash := sha256.Sum256(key)
		actor = "g:" + base64.RawURLEncoding.EncodeToString(hash[:])
	}
	action := c.Action
	if action == "voice" {
		s.issueBattleVoice(w, r, actor, c.Code, c.VoiceEpoch, account.Role)
		return
	}
	if action == "ticket" || action == "qr" {
		c.Action = "sync"
	}
	c.LookupAvatarPreset = s.battleAvatarPreset
	view, targets, err := s.scoreService.Battle(r.Context(), actor, c)
	if len(targets) > 0 && view.Hand == nil && (action == "return" || action == "settle" || action == "close") {
		s.battleVoice.closeRoom(view.Code)
	}
	for _, target := range targets {
		s.realtimeHub.Publish("battle:"+target, realtime.Event{Type: "battle.updated", Data: map[string]any{"roomId": view.Code, "roomVersion": view.Version}})
	}
	if errors.Is(err, score.ErrVersionConflict) {
		writeJSON(w, 409, map[string]string{"error": "score_version_conflict"})
		return
	}
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	// Heartbeats still enforce access and advance timeouts. Avoid sending the
	// full room ledger to eight devices when only the clock is ticking.
	var voices int
	if view.Hand != nil {
		voices = s.battleVoice.count(view.Code)
	}
	if action == "sync" && !view.Left && c.Version == view.Version {
		writeJSON(w, 200, map[string]any{"code": view.Code, "version": view.Version, "now": view.Now, "voiceCount": voices})
		return
	}
	if action == "ticket" && !view.Left {
		// Only allocate a per-player bucket after verifying the seat. Players
		// on one network must not exhaust one another's reconnect attempts.
		if !s.allowRateLimitedRequest(w, r, "battle-ticket:"+actor) {
			return
		}
		ticket, _, err := s.realtimeHub.IssueTicket("battle:" + actor)
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"ticket": ticket})
		return
	}
	if action == "qr" {
		if view.Invite == "" || view.Hand != nil || len(view.Members) >= view.Limit {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		query := r.URL.Query()
		image, err := s.scoreService.BattleCode(r.Context(), query.Get("placement")[:1]+"_"+view.Invite, query.Get("envVersion"))
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, image)
		return
	}
	writeJSON(w, 200, struct {
		score.BattleView
		VoiceCount int `json:"voiceCount,omitempty"`
	}{view, voices})
}
