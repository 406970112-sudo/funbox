package httpapi

import (
	"errors"
	"net/http"

	"my-first-expo-app/backend/internal/score"
)

func registerMeetupRoutes(mux *http.ServeMux, s *Server) {
	const base = "/api/v1/miniprogram/meetups"
	mux.HandleFunc("GET "+base, s.withAuth(s.withAPIPipeline(s.handleMeetups)))
	mux.HandleFunc("POST "+base, s.withAuth(s.withRateLimitedAPIPipeline("meetup-create", s.handleMeetups)))
	mux.HandleFunc("GET "+base+"/{id}", s.withOptionalAuth(s.withAPIPipeline(s.handleMeetups)))
	mux.HandleFunc("POST "+base+"/{id}", s.withAuth(s.withRateLimitedAPIPipeline("meetup-change", s.handleMeetups)))
}

func (s *Server) handleMeetups(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.allowMiniFeature(w, r, "meetups") {
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	actor := score.MeetupMember{UserID: account.ID, Name: account.DisplayName}
	if account.AvatarFile != "" {
		actor.Avatar = "/avatars/" + account.AvatarFile
	}
	ctx := r.Context()
	id := r.PathValue("id")
	status := http.StatusOK
	var m score.Meetup
	var err error
	switch {
	case r.Method == http.MethodGet && id == "":
		items, listErr := s.scoreService.ListMeetups(ctx, actor.UserID, r.URL.Query().Get("next") == "1")
		if listErr != nil {
			s.writeScoreError(w, listErr)
			return
		}
		writeJSON(w, status, map[string]any{"meetups": items})
		return
	case r.Method == http.MethodGet:
		m, err = s.scoreService.GetMeetup(ctx, id, actor.UserID)
	case id == "":
		var body struct {
			score.MeetupInput
			RequestID string `json:"requestId"`
		}
		if err = decodeJSONBody(r, &body); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		status = http.StatusCreated
		m, err = s.scoreService.CreateMeetup(ctx, actor, body.RequestID, body.MeetupInput)
	default:
		var command score.MeetupCommand
		if err = decodeJSONBody(r, &command); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		if command.Action == "start" {
			current, readErr := s.scoreService.GetMeetup(ctx, id, actor.UserID)
			if readErr != nil {
				s.writeMeetupError(w, readErr)
				return
			}
			if feature := current.ScoreFeature(); feature != "" && !s.allowMiniFeature(w, r, feature) {
				return
			}
		}
		m, err = s.scoreService.ChangeMeetup(ctx, id, actor, command)
	}
	if err != nil {
		s.writeMeetupError(w, err)
		return
	}
	writeJSON(w, status, m)
}

func (s *Server) writeMeetupError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, score.ErrMeetupNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "meetup_not_found"})
	case errors.Is(err, score.ErrVersionConflict):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "meetup_roster_changed"})
	default:
		s.writeScoreError(w, err)
	}
}
