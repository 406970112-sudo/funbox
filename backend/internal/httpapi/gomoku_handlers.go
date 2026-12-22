package httpapi

import (
	"context"
	"errors"
	"net/http"

	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
)

func (s *Server) handleGomoku(w http.ResponseWriter, r *http.Request) {
	s.handleBoardGame(w, r, "gomoku", "gm", s.scoreService.Gomoku)
}
func (s *Server) handleXiangqi(w http.ResponseWriter, r *http.Request) {
	s.handleBoardGame(w, r, "xiangqi", "xq", s.scoreService.Xiangqi)
}

type boardCommand func(context.Context, string, score.GomokuCommand) (score.GomokuView, []string, error)

func (s *Server) handleBoardGame(w http.ResponseWriter, r *http.Request, game, prefix string, run boardCommand) {
	if !s.allowBattleFeature(w, r, game) {
		return
	}
	var c score.GomokuCommand
	if err := decodeJSONBody(r, &c); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	actor := s.battleActor(w, r, c.Action, &c.Name, &c.AvatarURL)
	if actor == "" {
		return
	}
	action := c.Action
	if action == "prop" || action == "props" {
		s.propEvents(w, r, score.PropRequest{Game: game, Room: c.Code, Actor: actor, ID: c.PropID, ReplyTo: c.PropReplyTo, Request: c.RequestID, Price: c.ExpectedUsePrice, After: c.PropAfter}, action == "props")
		return
	}
	if action == "qr" || action == "ticket" {
		c.Action = "sync"
	}
	v, targets, err := run(r.Context(), actor, c)
	for _, target := range targets {
		s.realtimeHub.Publish(game+":"+target, realtime.Event{Type: game + ".updated", Data: map[string]any{"roomId": v.Code, "roomVersion": v.Version}})
	}
	if errors.Is(err, score.ErrVersionConflict) {
		writeJSON(w, 409, map[string]string{"error": "score_version_conflict"})
		return
	}
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	switch action {
	case "sync":
		if !v.Left && c.Version == v.Version {
			writeJSON(w, 200, map[string]any{"code": v.Code, "version": v.Version, "now": v.Now})
			return
		}
	case "ticket":
		if v.Left {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		if !s.allowRateLimitedRequest(w, r, game+"-ticket:"+actor) {
			return
		}
		ticket, _, err := s.realtimeHub.IssueTicket(game + ":" + actor)
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"ticket": ticket})
		return
	case "qr":
		if v.Invite == "" {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		q := r.URL.Query()
		image, err := s.scoreService.BattleCode(r.Context(), prefix+q.Get("placement")[:1]+"_"+v.Invite, q.Get("envVersion"))
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		writeJSON(w, 200, image)
		return
	}
	writeJSON(w, 200, v)
}
