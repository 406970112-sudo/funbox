package httpapi

import (
	"context"
	"errors"
	"fmt"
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
func (s *Server) handleJunqi(w http.ResponseWriter, r *http.Request) {
	s.handleBoardGame(w, r, "junqi", "jq", s.scoreService.Junqi)
}

type boardCommand func(context.Context, string, score.GomokuCommand) (score.GomokuView, []string, error)

func (s *Server) handleBoardGame(w http.ResponseWriter, r *http.Request, game, prefix string, run boardCommand) {
	w.Header().Set("Cache-Control", "private, no-store")
	var c score.GomokuCommand
	if err := decodeJSONBody(r, &c); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if !s.allowBattleCommand(w, r, game, c.Action, &c.FinishOnly) {
		return
	}
	c.Placement = r.URL.Query().Get("placement")
	actor := s.battleActor(w, r, c.Action, &c.Name, &c.AvatarURL, &c.GuestActor)
	if actor == "" {
		return
	}
	c.LookupAvatar = s.boardAvatar
	action := c.Action
	if action == "voice" {
		seat, err := s.scoreService.BoardVoiceSeat(r.Context(), game, actor, c.Code)
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		if seat.Epoch != c.VoiceEpoch {
			s.writeScoreError(w, score.ErrForbidden)
			return
		}
		user, _ := authenticatedUserFromContext(r.Context())
		s.issueVoiceTicket(w, r, voiceGrant{
			Game: game, Room: c.Code, Code: boardVoiceKey(game, c.Code, seat.Epoch, seat.Revision),
			Actor: actor, Placement: r.URL.Query().Get("placement"), Role: user.Role, Seat: seat,
		})
		return
	}
	if action == "chat" || action == "chatSync" {
		rows, targets, err := s.scoreService.BoardChat(r.Context(), game, actor, score.BattleCommand{
			Action: action, Code: c.Code, VoiceEpoch: c.VoiceEpoch, ChatAfter: c.ChatAfter, FinishOnly: c.FinishOnly,
			RequestID: c.RequestID, Text: c.Text, PhraseID: c.PhraseID, Sticker: c.Sticker, ChatTarget: c.ChatTarget,
		})
		if errors.Is(err, score.ErrChatTooFast) {
			writeJSON(w, 429, map[string]string{"error": "rate_limited"})
			return
		}
		if err != nil {
			s.writeScoreError(w, err)
			return
		}
		for _, target := range targets {
			if actor != target {
				s.realtimeHub.Publish(game+":"+target, realtime.Event{Type: game + ".updated", Data: map[string]any{"roomId": c.Code, "chatSequence": rows[len(rows)-1].ID}})
			}
		}
		writeJSON(w, 200, map[string]any{"messages": rows})
		return
	}
	if action == "prop" || action == "props" {
		s.propEvents(w, r, score.PropRequest{FinishOnly: c.FinishOnly, Game: game, Room: c.Code, Actor: actor, ID: c.PropID, ReplyTo: c.PropReplyTo, Request: c.RequestID, Price: c.ExpectedUsePrice, After: c.PropAfter}, action == "props")
		return
	}
	if action == "qr" || action == "ticket" {
		c.Action = "sync"
	}
	v, targets, err := run(r.Context(), actor, c)
	if len(targets) > 0 && v.Phase == "result" {
		s.battleVoice.closeRoom(boardVoiceKey(game, v.Code, v.VoiceEpoch, int64(v.Round)))
	}
	for _, target := range targets {
		s.realtimeHub.Publish(game+":"+target, realtime.Event{Type: game + ".updated", Data: map[string]any{"roomId": v.Code, "roomVersion": v.Version}})
	}
	if errors.Is(err, score.ErrVersionConflict) {
		writeJSON(w, 409, map[string]string{"error": "score_version_conflict"})
		return
	}
	if errors.Is(err, score.ErrRematchRestricted) {
		writeJSON(w, 403, map[string]string{"error": "mini_feature_restricted"})
		return
	}
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	if v.Phase == "playing" {
		v.VoiceCount = s.battleVoice.count(boardVoiceKey(game, v.Code, v.VoiceEpoch, int64(v.Round)))
	}
	switch action {
	case "sync":
		if !v.Left && c.Version == v.Version {
			pulse := map[string]any{"code": v.Code, "version": v.Version, "now": v.Now}
			if c.VoiceEpoch != 0 && c.VoiceEpoch == v.VoiceEpoch {
				pulse["voiceCount"] = v.VoiceCount
			}
			writeJSON(w, 200, pulse)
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

func boardVoiceKey(game, code string, epoch, round int64) string {
	return fmt.Sprintf("%s:%s:%d:%d", game, code, epoch, round)
}
