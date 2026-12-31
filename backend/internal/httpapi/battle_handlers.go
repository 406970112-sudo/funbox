package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"slices"

	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
)

func registerBattleRoutes(mux *http.ServeMux, s *Server) {
	mux.HandleFunc("POST /api/v1/miniprogram/joker", s.withOptionalAuth(s.withAPIPipeline(s.handleBattle)))
	mux.HandleFunc("POST /api/v1/miniprogram/joker/voice", s.withAPIPipeline(s.handleBattleVoiceHTTP))
	mux.HandleFunc("POST /api/v1/miniprogram/gomoku", s.withOptionalAuth(s.withAPIPipeline(s.handleGomoku)))
	mux.HandleFunc("POST /api/v1/miniprogram/xiangqi", s.withOptionalAuth(s.withAPIPipeline(s.handleXiangqi)))
	mux.HandleFunc("POST /api/v1/miniprogram/junqi", s.withOptionalAuth(s.withAPIPipeline(s.handleJunqi)))
	mux.HandleFunc("GET /api/v1/miniprogram/game-history", s.withAuth(s.withAPIPipeline(s.handleGameHistory)))
	mux.HandleFunc("POST /api/v1/miniprogram/holdem", s.withOptionalAuth(s.withAPIPipeline(s.handleHoldem)))
	mux.HandleFunc("POST /api/v1/miniprogram/holdem/voice", s.withAPIPipeline(s.handleBattleVoiceHTTP))
	mux.HandleFunc("POST /api/v1/miniprogram/sichuan", s.withOptionalAuth(s.withAPIPipeline(s.handleBattle)))
	mux.HandleFunc("POST /api/v1/miniprogram/sichuan/voice", s.withAPIPipeline(s.handleBattleVoiceHTTP))
	mux.HandleFunc("POST /api/v1/miniprogram/sangong", s.withOptionalAuth(s.withAPIPipeline(s.handleBattle)))
	mux.HandleFunc("POST /api/v1/miniprogram/sangong/voice", s.withAPIPipeline(s.handleBattleVoiceHTTP))
	mux.HandleFunc("POST /api/v1/miniprogram/three-card", s.withOptionalAuth(s.withAPIPipeline(s.handleBattle)))
	mux.HandleFunc("POST /api/v1/miniprogram/three-card/voice", s.withAPIPipeline(s.handleBattleVoiceHTTP))
}

func (s *Server) handleGameHistory(w http.ResponseWriter, r *http.Request) {
	if !s.allowBattleFeature(w, r, "game-history") {
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	options, err := parseHistoryWindow(r, score.GameHistoryMaxLimit)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	history, err := s.scoreService.ListGameHistory(r.Context(), account.ID, options)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, history)
}

func (s *Server) allowBattleFeature(w http.ResponseWriter, r *http.Request, feature string) bool {
	return s.allowBattleCommand(w, r, feature, "", nil)
}

// Closing an entry blocks admission and new deals. Only the room transaction
// can prove that a caller already occupies a seat in an existing game.
func (s *Server) allowBattleCommand(w http.ResponseWriter, r *http.Request, feature, action string, finishOnly *bool) bool {
	w.Header().Set("Cache-Control", "private, no-store")
	admin := s.authService.MiniAdmin()
	if admin == nil {
		writeMiniAdminError(w, nil)
		return false
	}
	f, err := admin.GetFeature(r.Context(), feature)
	if err != nil {
		writeMiniAdminError(w, err)
		return false
	}
	account, _ := authenticatedUserFromContext(r.Context())
	placement := r.URL.Query().Get("placement")
	eligible := f.Allows(account.Role) && slices.Contains(f.Placements, placement)
	visible := eligible && f.Enabled && slices.Contains(f.VisiblePlacements, placement)
	if visible && !f.Maintenance {
		return true
	}
	if eligible && finishOnly != nil && canFinishBattle(feature, action) {
		*finishOnly = true
		return true
	}
	if !visible {
		writeJSON(w, 403, map[string]string{"error": "mini_feature_restricted"})
	} else {
		writeJSON(w, 503, map[string]string{"error": "mini_feature_maintenance"})
	}
	return false
}

func canFinishBattle(feature, action string) bool {
	if feature == "sangong" && action == "reveal" {
		return true
	}
	switch action {
	case "sync", "ticket", "chat", "chatSync", "prop", "props", "voice", "voiceGuide",
		"leave", "close", "settle", "settleAfterHand", "cancelSettle", "leaveAfterHand", "undoLeave",
		"records", "detail", "statement", "cancelRematch",
		"look", "fold", "call", "compare", "raise", "propose", "vote", "startDuel", "cancelDuel", "check", "bet",
		"auto", "exchange", "lack", "discard", "pass", "win", "pung", "kong", "dark", "add",
		"move", "resign", "undo", "draw":
		return true
	case "respond": // Board games also use this for draws and undo requests.
		return feature == "gomoku" || feature == "xiangqi" || feature == "junqi"
	case "deploy":
		return feature == "junqi"
	case "resume":
		return feature == "zombie" || feature == "hotstreet"
	}
	return false
}

func (s *Server) battleActor(w http.ResponseWriter, r *http.Request, action string, name, avatar, guest *string) string {
	switch action {
	case "guest", "create", "join", "qr":
		if !s.allowRateLimitedRequest(w, r, "battle-"+action) {
			return ""
		}
	}
	if action == "guest" {
		var b [32]byte
		if _, err := rand.Read(b[:]); err != nil {
			s.writeScoreError(w, err)
			return ""
		}
		writeJSON(w, 200, map[string]string{"key": base64.RawURLEncoding.EncodeToString(b[:])})
		return ""
	}
	account, signed := authenticatedUserFromContext(r.Context())
	actor := "u:" + account.ID
	if signed && (action == "create" || action == "join") {
		if *name == "" {
			*name = account.DisplayName
		}
		if account.AvatarFile != "" {
			*avatar = "/avatars/" + account.AvatarFile
		}
	}
	// Only a signed restore can replace a guest identity in the target room.
	// Legacy prop requests use the account for payment and the key for the seat.
	restore := signed && (action == "join" || action == "sync") && r.Header.Get("X-Battle-Key") != ""
	if restore || !signed || action == "prop" && r.Header.Get("X-Battle-Seat") == "guest" {
		key, err := base64.RawURLEncoding.DecodeString(r.Header.Get("X-Battle-Key"))
		if err != nil || len(key) != 32 {
			s.writeScoreError(w, score.ErrUnauthorized)
			return ""
		}
		hash := sha256.Sum256(key)
		proof := "g:" + base64.RawURLEncoding.EncodeToString(hash[:])
		if !restore {
			return proof
		}
		*guest = proof
	}
	return actor
}

func (s *Server) handleBattle(w http.ResponseWriter, r *http.Request) {
	game := "three-card"
	if r.URL.Path == "/api/v1/miniprogram/sichuan" {
		game = "sichuan"
	} else if r.URL.Path == "/api/v1/miniprogram/sangong" {
		game = "sangong"
	} else if r.URL.Path == "/api/v1/miniprogram/joker" {
		game = "joker"
	}
	w.Header().Set("Cache-Control", "private, no-store")
	var c score.BattleCommand
	if err := decodeJSONBody(r, &c); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if !s.allowBattleCommand(w, r, game, c.Action, &c.FinishOnly) {
		return
	}
	c.Placement = r.URL.Query().Get("placement")
	c.Sichuan = game == "sichuan"
	c.SangongGame = game == "sangong"
	c.JokerGame = game == "joker"
	actor := s.battleActor(w, r, c.Action, &c.Name, &c.AvatarURL, &c.GuestActor)
	if actor == "" {
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	action := c.Action
	if c.AtelierTheme != nil {
		if game != "three-card" || action != "start" || account.ID == "" {
			writeJSON(w, 403, map[string]string{"error": "atelier_forbidden"})
			return
		}
		c.Atelier = s.authService.MiniAdmin().Atelier()
	}
	if action == "configure" && !s.allowRateLimitedRequest(w, r, "battle-configure:"+actor) {
		return
	}
	if action == "prop" {
		s.tableProp(w, r, "battle", c.Code, actor, c, c.PhraseID)
		return
	}
	if action == "chat" {
		messages, targets, err := s.scoreService.SendBattleChat(r.Context(), actor, c)
		if errors.Is(err, score.ErrChatTooFast) {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "rate_limited"})
			return
		}
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		// The existing socket only carries a cursor. Retrieve text after a fresh seat check.
		for _, target := range targets {
			if target != actor {
				s.realtimeHub.Publish("battle:"+target, realtime.Event{Type: "battle.updated",
					Data: map[string]any{"roomId": c.Code, "sequence": messages[len(messages)-1].ID}})
			}
		}
		writeJSON(w, 200, map[string]any{"messages": messages})
		return
	}
	if action == "voiceGuide" {
		s.claimVoiceGuide(w, r, actor, game, c.Code, c.VoiceEpoch)
		return
	}
	if action == "voice" {
		s.issueBattleVoice(w, r, actor, c.Code, c.VoiceEpoch, account.Role)
		return
	}
	if action == "ticket" || action == "qr" {
		c.Action = "sync"
	}
	c.LookupAvatarPreset = s.lookupAvatarPreset
	view, targets, err := s.scoreService.Battle(r.Context(), actor, c)
	// A heartbeat may also end the table when a rematch deadline passes.
	if len(targets) > 0 && view.Hand == nil {
		s.battleVoice.closeRoom(view.Code)
	} else if err == nil && c.JokerGame && action == "leave" && view.Hand != nil {
		s.battleVoice.revokeJokerSeat(view.Code, view.Me)
	}
	for _, target := range targets {
		s.realtimeHub.Publish("battle:"+target, realtime.Event{Type: "battle.updated", Data: map[string]any{"roomId": view.Code, "roomVersion": view.Version}})
	}
	if err != nil && c.AtelierTheme != nil && writeAtelierError(w, err) {
		return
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
	if view.Hand != nil && view.Viewer == nil {
		voices = s.battleVoice.count(view.Code)
	}
	if action == "sync" && !view.MatchPreview && !view.Left && c.Version == view.Version {
		pulse := map[string]any{"code": view.Code, "version": view.Version, "now": view.Now, "voiceCount": voices}
		if len(view.Messages) > 0 {
			pulse["messages"] = view.Messages
		}
		writeJSON(w, 200, pulse)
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
		scene := query.Get("placement")[:1] + "_" + view.Invite
		if c.Sichuan {
			scene = "sc_" + scene
		} else if c.SangongGame {
			scene = "sg_" + scene
		} else if c.JokerGame {
			scene = "jk_" + scene
		}
		image, err := s.scoreService.BattleCode(r.Context(), scene, query.Get("envVersion"))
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
