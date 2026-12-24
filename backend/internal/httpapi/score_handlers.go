package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
)

type scoreActorContextKey struct{}

type scoreCommandBody struct {
	ClientActionID      string `json:"clientActionId"`
	ExpectedRoomVersion int64  `json:"expectedRoomVersion"`
}

func (body scoreCommandBody) meta() score.CommandMeta {
	return score.CommandMeta{
		ClientActionID:      strings.TrimSpace(body.ClientActionID),
		ExpectedRoomVersion: body.ExpectedRoomVersion,
	}
}

func registerScoreRoutes(mux *http.ServeMux, api *Server) {
	if api.scoreService == nil {
		return
	}
	mux.HandleFunc("POST /api/v1/score-rooms", api.withOptionalAuth(api.withScoreCreateRateLimitedPipeline(api.handleCreateScoreRoom)))
	mux.HandleFunc("POST /api/v1/miniprogram/score-rooms", api.withOptionalAuth(api.withScoreCreateRateLimitedPipeline(api.handleCreateScoreRoom)))
	mux.HandleFunc("POST /api/v1/score-rooms/join", api.withOptionalAuth(api.withRateLimitedAPIPipeline("score-join", api.handleJoinScoreRoom)))
	mux.HandleFunc("POST /api/v1/miniprogram/score-rooms/join", api.withOptionalAuth(api.withRateLimitedAPIPipeline("score-join", api.handleJoinScoreRoom)))
	mux.HandleFunc("POST /api/v1/score-rooms/invite-preview", api.withOptionalAuth(api.withRateLimitedAPIPipeline("score-join", api.handlePreviewScoreInvite)))
	mux.HandleFunc("GET /api/v1/score-rooms/nearby", api.withRateLimitedAPIPipeline("score-nearby", api.handleNearbyScoreRooms))
	mux.HandleFunc("GET /api/v1/score-rooms/history", api.withAuth(api.withAPIPipeline(api.handleScoreRoomHistory)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/bind-account", api.withAuth(api.withAPIPipeline(api.handleBindScoreParticipantAccount)))
	mux.HandleFunc("GET /api/v1/score-rooms/{roomID}", api.withScoreActor(api.withAPIPipeline(api.handleGetScoreRoom)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/start", api.withScoreActor(api.withAPIPipeline(api.handleStartScoreRoom)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/cancel", api.withScoreActor(api.withAPIPipeline(api.handleCancelScoreRoom)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/rounds", api.withScoreActor(api.withAPIPipeline(api.handleStartScoreRound)))
	mux.HandleFunc("PUT /api/v1/score-rooms/{roomID}/rounds/{roundID}/entry", api.withScoreActor(api.withAPIPipeline(api.handleSubmitScoreEntry)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/scoring-options", api.withScoreActor(api.withAPIPipeline(api.handleScoringOptions)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/gifts", api.withScoreActor(api.withAPIPipeline(api.handleSubmitScoreGifts)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/gifts/{batchID}/reverse", api.withScoreActor(api.withAPIPipeline(api.handleReverseScoreGiftBatch)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/rounds/{roundID}/confirm", api.withScoreActor(api.withAPIPipeline(api.handleConfirmScoreRound)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/rounds/{roundID}/cancel", api.withScoreActor(api.withAPIPipeline(api.handleCancelScoreRound)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/zha-jin-hua/hands", api.withScoreActor(api.withAPIPipeline(api.handleStartZhaJinHuaHand)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/zha-jin-hua/hands/{handID}/actions", api.withScoreActor(api.withAPIPipeline(api.handleSubmitZhaJinHuaAction)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/zha-jin-hua/hands/{handID}/cancel", api.withScoreActor(api.withAPIPipeline(api.handleCancelZhaJinHuaHand)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/zha-jin-hua/hands/{handID}/bonus", api.withScoreActor(api.withAPIPipeline(api.handleConfirmZhaJinHuaBonuses)))
	mux.HandleFunc("PATCH /api/v1/score-rooms/{roomID}/zha-jin-hua/settings", api.withScoreActor(api.withAPIPipeline(api.handleUpdateZhaJinHuaSettings)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/participants/{participantID}/seat", api.withScoreActor(api.withAPIPipeline(api.handleManageZhaJinHuaMember)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/participants/{participantID}/remove", api.withScoreActor(api.withAPIPipeline(api.handleRemoveScoreParticipant)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/settle", api.withScoreActor(api.withAPIPipeline(api.handleSettleScoreRoom)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/invite-token", api.withScoreActor(api.withAPIPipeline(api.handleScoreInviteToken)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/invite-code", api.withScoreActor(api.withAPIPipeline(api.handleScoreInviteCode)))
	mux.HandleFunc("POST /api/v1/score-rooms/{roomID}/realtime-ticket", api.withScoreActor(api.withAPIPipeline(api.handleCreateScoreRealtimeTicket)))
	registerMahjongHandoverRoutes(mux, api)
	registerMeetupRoutes(mux, api)
	registerBattleRoutes(mux, api)
}

func (s *Server) withScoreActor(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Fields(strings.TrimSpace(r.Header.Get("Authorization")))
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}

		actor, guestErr := s.scoreService.AuthenticateGuestToken(r.Context(), parts[1])
		if errors.Is(guestErr, score.ErrParticipantRemoved) {
			s.writeScoreError(w, guestErr)
			return
		}
		if guestErr != nil {
			account, authErr := s.authService.AuthenticateToken(r.Context(), parts[1])
			if authErr != nil {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
				return
			}
			actor, authErr = s.scoreService.ActorForUser(r.Context(), r.PathValue("roomID"), account.ID)
			if authErr != nil {
				s.writeScoreError(w, authErr)
				return
			}
		}
		if actor.RoomID != r.PathValue("roomID") {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "score_room_forbidden"})
			return
		}
		ctx := context.WithValue(r.Context(), scoreActorContextKey{}, actor)
		next.ServeHTTP(w, r.WithContext(ctx))
	}
}

func scoreActorFromContext(ctx context.Context) (score.Actor, bool) {
	actor, ok := ctx.Value(scoreActorContextKey{}).(score.Actor)
	return actor, ok
}

func (s *Server) handleCreateScoreRoom(w http.ResponseWriter, r *http.Request) {
	var input score.CreateRoomInput
	if err := decodeJSONBody(r, &input); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if r.URL.Path == "/api/v1/miniprogram/score-rooms" {
		feature := "general"
		switch strings.TrimSpace(string(input.GameType)) {
		case string(score.GameTypeMahjong):
			feature = "mahjong"
		case string(score.GameTypeZhaJinHua):
			feature = "poker"
		case "":
			if strings.TrimSpace(string(input.Scene)) == string(score.SceneZhaJinHua) {
				feature = "poker"
			}
		}
		if !s.allowMiniFeature(w, r, feature) {
			return
		}
	}
	hostUserID := ""
	displayName := strings.TrimSpace(input.DisplayName)
	if account, ok := authenticatedUserFromContext(r.Context()); ok {
		hostUserID = account.ID
		if displayName == "" {
			displayName = account.DisplayName
		}
	}
	result, err := s.scoreService.CreateRoom(r.Context(), hostUserID, displayName, input)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, result)
}

func (s *Server) handleBindScoreParticipantAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ParticipantToken string `json:"participantToken"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	room, err := s.scoreService.BindParticipantAccount(r.Context(), account.ID, r.PathValue("roomID"), body.ParticipantToken)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"room": room})
}

func (s *Server) handleJoinScoreRoom(w http.ResponseWriter, r *http.Request) {
	var input score.JoinRoomInput
	if err := decodeJSONBody(r, &input); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if r.URL.Path == "/api/v1/miniprogram/score-rooms/join" && !s.allowMiniFeature(w, r, "room-join") {
		return
	}
	if account, ok := authenticatedUserFromContext(r.Context()); ok {
		input.UserID = account.ID
	}
	input.PreviousToken = r.Header.Get("X-Score-Previous-Token")
	result, err := s.scoreService.JoinRoom(r.Context(), input)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	s.publishScoreInvalidation(result.Room)
	writeJSON(w, http.StatusCreated, result)
}

func (s *Server) handlePreviewScoreInvite(w http.ResponseWriter, r *http.Request) {
	var input score.InvitePreviewInput
	if err := decodeJSONBody(r, &input); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	userID := ""
	if account, ok := authenticatedUserFromContext(r.Context()); ok {
		userID = account.ID
	}
	result, err := s.scoreService.PreviewInvite(r.Context(), userID, input)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleNearbyScoreRooms(w http.ResponseWriter, r *http.Request) {
	latitude, latitudeErr := strconv.ParseFloat(strings.TrimSpace(r.URL.Query().Get("latitude")), 64)
	longitude, longitudeErr := strconv.ParseFloat(strings.TrimSpace(r.URL.Query().Get("longitude")), 64)
	if latitudeErr != nil || longitudeErr != nil {
		s.writeScoreError(w, score.ErrLocationInvalid)
		return
	}
	radiusMeters := 0
	if raw := strings.TrimSpace(r.URL.Query().Get("radiusMeters")); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil {
			s.writeScoreError(w, score.ErrInvalidInput)
			return
		}
		radiusMeters = value
	}
	result, err := s.scoreService.ListNearbyRooms(r.Context(), score.NearbyRoomsInput{
		Latitude: latitude, Longitude: longitude, RadiusMeters: radiusMeters,
		GameType: score.GameType(strings.TrimSpace(r.URL.Query().Get("gameType"))),
	})
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleScoreRoomHistory(w http.ResponseWriter, r *http.Request) {
	account, _ := authenticatedUserFromContext(r.Context())
	options, err := parseScoreHistoryOptions(r)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	rooms, err := s.scoreService.ListHistory(r.Context(), account.ID, options)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	total, err := s.scoreService.CountHistory(r.Context(), account.ID, options)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rooms":  rooms,
		"total":  total,
		"limit":  options.Limit,
		"offset": options.Offset,
	})
}

func parseHistoryWindow(r *http.Request, maxLimit int) (score.HistoryOptions, error) {
	var options score.HistoryOptions
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit < 1 || limit > maxLimit {
			return score.HistoryOptions{}, fmt.Errorf("history limit: %w", score.ErrInvalidInput)
		}
		options.Limit = limit
	}
	if raw := strings.TrimSpace(r.URL.Query().Get("offset")); raw != "" {
		offset, err := strconv.Atoi(raw)
		if err != nil || offset < 0 {
			return score.HistoryOptions{}, fmt.Errorf("history offset: %w", score.ErrInvalidInput)
		}
		options.Offset = offset
	}
	if raw := strings.TrimSpace(r.URL.Query().Get("from")); raw != "" {
		from, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			return score.HistoryOptions{}, fmt.Errorf("history from: %w", score.ErrInvalidInput)
		}
		options.From = &from
	}
	return options, nil
}

func parseScoreHistoryOptions(r *http.Request) (score.HistoryOptions, error) {
	options, err := parseHistoryWindow(r, 50)
	if err != nil {
		return score.HistoryOptions{}, err
	}
	options.Scope = strings.TrimSpace(r.URL.Query().Get("scope"))
	options.Status = score.RoomStatus(strings.TrimSpace(r.URL.Query().Get("status")))
	if options.Scope != "" && options.Scope != "host" && options.Scope != "participated" {
		return score.HistoryOptions{}, fmt.Errorf("history scope: %w", score.ErrInvalidInput)
	}
	if options.Status != "" {
		switch options.Status {
		case score.RoomWaiting, score.RoomActive, score.RoomSettled, score.RoomCancelled:
		default:
			return score.HistoryOptions{}, fmt.Errorf("history status: %w", score.ErrInvalidInput)
		}
	}
	return options, nil
}

func (s *Server) handleGetScoreRoom(w http.ResponseWriter, r *http.Request) {
	actor, _ := scoreActorFromContext(r.Context())
	giftActionID := strings.TrimSpace(r.URL.Query().Get("giftActionId"))
	room, batchID, err := s.scoreService.GetRoomWithGiftReceipt(r.Context(), actor, giftActionID)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	response := map[string]any{"room": room}
	if giftActionID != "" {
		w.Header().Set("Cache-Control", "no-store")
		response["giftBatchId"] = batchID
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleStartScoreRoom(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusOK, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.StartRoom(r.Context(), actor, body.meta())
	})
}

func (s *Server) handleCancelScoreRoom(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusOK, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.CancelRoom(r.Context(), actor, body.meta())
	})
}

func (s *Server) handleStartScoreRound(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		ReversesRoundID string `json:"reversesRoundId"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.StartRound(r.Context(), actor, body.meta(), score.StartRoundInput{ReversesRoundID: strings.TrimSpace(body.ReversesRoundID)})
	s.writeScoreMutation(w, http.StatusCreated, room, err)
}

func (s *Server) handleSubmitScoreEntry(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		DeltaPoints int64 `json:"deltaPoints"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.SubmitEntry(r.Context(), actor, body.meta(), r.PathValue("roundID"), body.DeltaPoints)
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleStartZhaJinHuaHand(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusCreated, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.StartZhaJinHuaHand(r.Context(), actor, body.meta())
	})
}

func (s *Server) handleSubmitZhaJinHuaAction(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		ActionType          score.ZhaJinHuaActionType `json:"actionType"`
		Points              int64                     `json:"points"`
		TargetParticipantID string                    `json:"targetParticipantId"`
		WinnerParticipantID string                    `json:"winnerParticipantId"`
		Outcome             string                    `json:"outcome"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.SubmitZhaJinHuaAction(r.Context(), actor, body.meta(), r.PathValue("handID"), score.ZhaJinHuaActionInput{
		ActionType: body.ActionType, Points: body.Points,
		TargetParticipantID: body.TargetParticipantID, WinnerParticipantID: body.WinnerParticipantID,
		Outcome: body.Outcome,
	})
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleCancelZhaJinHuaHand(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusOK, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.CancelZhaJinHuaHand(r.Context(), actor, body.meta(), r.PathValue("handID"))
	})
}

func (s *Server) handleUpdateZhaJinHuaSettings(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		ForceOpenThreshold int                      `json:"forceOpenThreshold"`
		Settings           *score.ZhaJinHuaSettings `json:"settings"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.UpdateZhaJinHuaSettings(r.Context(), actor, body.meta(), score.UpdateZhaJinHuaSettingsInput{
		ForceOpenThreshold: body.ForceOpenThreshold,
		Settings:           body.Settings,
	})
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleConfirmZhaJinHuaBonuses(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		Bonuses []score.ZhaJinHuaBonusEntry `json:"bonuses"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	// An explicit [] confirms that the host checked and found no qualifying hand.
	// An omitted or null list must never accidentally finalize the hand.
	if body.Bonuses == nil {
		s.writeScoreError(w, score.ErrInvalidInput)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.ConfirmZhaJinHuaBonuses(r.Context(), actor, body.meta(), r.PathValue("handID"), score.ZhaJinHuaBonusInput{Bonuses: body.Bonuses})
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleManageZhaJinHuaMember(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		Action string `json:"action"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.ManageZhaJinHuaMember(r.Context(), actor, body.meta(), r.PathValue("participantID"), score.ZhaJinHuaMemberInput{Action: body.Action})
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleScoringOptions(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		score.ScoringPatch
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.UpdateScoringOptions(r.Context(), actor, body.meta(), body.ScoringPatch)
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleSubmitScoreGifts(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		score.SubmitGiftsInput
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.SubmitGifts(r.Context(), actor, body.meta(), body.SubmitGiftsInput)
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleReverseScoreGiftBatch(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusOK, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.ReverseGiftBatch(r.Context(), actor, body.meta(), r.PathValue("batchID"))
	})
}

func (s *Server) handleConfirmScoreRound(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusOK, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.ConfirmRound(r.Context(), actor, body.meta(), r.PathValue("roundID"))
	})
}

func (s *Server) handleCancelScoreRound(w http.ResponseWriter, r *http.Request) {
	s.handleScoreCommand(w, r, http.StatusOK, func(actor score.Actor, body scoreCommandBody) (score.RoomSnapshot, error) {
		return s.scoreService.CancelRound(r.Context(), actor, body.meta(), r.PathValue("roundID"))
	})
}

func (s *Server) handleRemoveScoreParticipant(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		Action string `json:"action"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	if body.Action == "" {
		body.Action = "remove"
	}
	room, err := s.scoreService.ManageRemoval(r.Context(), actor, body.meta(), r.PathValue("participantID"), body.Action)
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleSettleScoreRoom(w http.ResponseWriter, r *http.Request) {
	var body struct {
		scoreCommandBody
		CentsPerPoint     int64 `json:"centsPerPoint"`
		UseSettlementRate bool  `json:"useSettlementRate"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := s.scoreService.SettleRoom(r.Context(), actor, body.meta(), score.SettleRoomInput{
		CentsPerPoint: body.CentsPerPoint, UseSettlementRate: body.UseSettlementRate,
	})
	s.writeScoreMutation(w, http.StatusOK, room, err)
}

func (s *Server) handleScoreInviteToken(w http.ResponseWriter, r *http.Request) {
	actor, _ := scoreActorFromContext(r.Context())
	token, err := s.scoreService.IssueInviteToken(r.Context(), actor)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"inviteToken": token})
}

func (s *Server) handleScoreInviteCode(w http.ResponseWriter, r *http.Request) {
	actor, _ := scoreActorFromContext(r.Context())
	result, err := s.scoreService.IssueInviteCode(r.Context(), actor)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleCreateScoreRealtimeTicket(w http.ResponseWriter, r *http.Request) {
	actor, _ := scoreActorFromContext(r.Context())
	ticket, expiresAt, err := s.realtimeHub.IssueTicket(scorePrincipal(actor.ParticipantID))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "create_realtime_ticket_failed"})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"expiresAt": formatSocialTime(expiresAt), "ticket": ticket})
}

func (s *Server) handleScoreCommand(w http.ResponseWriter, r *http.Request, status int, command func(score.Actor, scoreCommandBody) (score.RoomSnapshot, error)) {
	var body scoreCommandBody
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor, _ := scoreActorFromContext(r.Context())
	room, err := command(actor, body)
	s.writeScoreMutation(w, status, room, err)
}

func (s *Server) writeScoreMutation(w http.ResponseWriter, status int, room score.RoomSnapshot, err error) {
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	s.publishScoreInvalidation(room)
	writeJSON(w, status, map[string]any{"room": room})
}

func (s *Server) publishScoreInvalidation(room score.RoomSnapshot) {
	event := realtime.Event{Type: "score.room.updated", Data: map[string]any{
		"roomId": room.ID, "roomVersion": room.Version, "sequence": room.EventSequence,
	}}
	for _, participant := range room.Participants {
		s.realtimeHub.Publish(scorePrincipal(participant.ID), event)
	}
}

func scorePrincipal(participantID string) string { return "score:" + participantID }

func (s *Server) writeScoreError(w http.ResponseWriter, err error) {
	var conflict *score.VersionConflictError
	switch {
	case errors.As(err, &conflict):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_version_conflict", "room": conflict.Latest})
	case errors.Is(err, score.ErrParticipantRemoved):
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "score_member_removed"})
	case errors.Is(err, score.ErrRejoinApproval):
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "score_rejoin_approval"})
	case errors.Is(err, score.ErrUnauthorized):
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
	case errors.Is(err, score.ErrForbidden):
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "score_action_forbidden"})
	case errors.Is(err, score.ErrInviteInvalid):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "score_invite_invalid"})
	case errors.Is(err, score.ErrHandoverScoreChanged):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_handover_score_changed"})
	case errors.Is(err, score.ErrHandoverClaimed):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_handover_claimed"})
	case errors.Is(err, score.ErrInviteCodeUnavailable):
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "score_invite_code_unavailable"})
	case errors.Is(err, score.ErrPasswordRequired):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "score_room_password_required"})
	case errors.Is(err, score.ErrPasswordInvalid):
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "score_room_password_invalid"})
	case errors.Is(err, score.ErrLocationInvalid):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "score_location_invalid"})
	case errors.Is(err, score.ErrRoomNotFound), errors.Is(err, score.ErrRoundNotFound), errors.Is(err, score.ErrGiftBatchNotFound), errors.Is(err, score.ErrParticipantMissing), errors.Is(err, score.ErrInvalidZJHHand):
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "score_not_found"})
	case errors.Is(err, score.ErrMatchLow):
		writeJSON(w, 409, map[string]string{"error": "match_low"})
	case errors.Is(err, score.ErrMatchBusy):
		writeJSON(w, 409, map[string]string{"error": "match_busy"})
	case errors.Is(err, score.ErrMatchStarted):
		writeJSON(w, 409, map[string]string{"error": "match_started"})
	case errors.Is(err, score.ErrRoomFull):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_room_full"})
	case errors.Is(err, score.ErrNicknameConflict):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_nickname_conflict"})
	case errors.Is(err, score.ErrAccountAlreadyBound):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_account_already_bound"})
	case errors.Is(err, score.ErrActionIDReused):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_action_id_reused"})
	case errors.Is(err, score.ErrInvalidState):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_invalid_state"})
	case errors.Is(err, score.ErrInvalidInput):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "score_invalid_input"})
	case errors.Is(err, score.ErrBalancesNotZero):
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": "score_balances_not_zero"})
	case errors.Is(err, score.ErrCapExceeded):
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": "score_cap_exceeded"})
	case errors.Is(err, score.ErrNotYourTurn):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_not_your_turn"})
	case errors.Is(err, score.ErrForceOpenLocked):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "score_force_open_locked"})
	default:
		log.Printf("score request failed: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "score_request_failed"})
	}
}
