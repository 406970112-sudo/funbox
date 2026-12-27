package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/social"
)

const miniChatBase = "/api/v1/miniprogram/friends"

func registerMiniChatRoutes(mux *http.ServeMux, s *Server) {
	for _, path := range []string{"/threads", "/groups", "/messages", "/search"} {
		mux.HandleFunc("GET "+miniChatBase+path, s.withAuth(s.withAPIPipeline(s.handleMiniChat)))
	}
	for _, path := range []string{"/groups", "/messages", "/messages/action", "/messages/forward"} {
		mux.HandleFunc("POST "+miniChatBase+path, s.withAuth(s.withRateLimitedAPIPipeline("mini-chat"+path, s.handleMiniChat)))
	}
}

func (s *Server) handleMiniChat(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.allowMiniFeatureAt(w, r, "friends", "profile") {
		return
	}
	if s.socialStore == nil {
		writeJSON(w, 503, map[string]string{"error": "social_unavailable"})
		return
	}
	user, _ := authenticatedUserFromContext(r.Context())
	actor, ctx, store := user.ID, r.Context(), s.socialStore
	q := r.URL.Query()
	var result any
	var err error
	ok := map[string]bool{"ok": true}
	switch r.Method + " " + strings.TrimPrefix(r.URL.Path, miniChatBase) {
	case "GET /threads":
		result, err = store.MiniChatThreads(ctx, actor)
	case "GET /search":
		var threads []social.MiniThread
		threads, err = store.SearchMiniChat(ctx, actor, q.Get("q"))
		result = map[string]any{"threads": threads}
	case "GET /messages":
		before, limit := int64(0), 0
		if q.Get("before") != "" {
			before, err = strconv.ParseInt(q.Get("before"), 10, 64)
		}
		if err == nil && q.Get("limit") != "" {
			limit, err = strconv.Atoi(q.Get("limit"))
		}
		if err != nil || limit < 0 {
			err = social.ErrMessageInvalid
			break
		}
		result, err = store.MiniChatHistory(ctx, actor, social.MiniChatTarget{PeerID: q.Get("peerId"), GroupID: q.Get("groupId")}, before, limit, q.Get("q"), q.Get("kind"))
	case "GET /groups", "POST /groups":
		in := social.MiniGroupCommand{GroupID: q.Get("groupId"), MeetupID: q.Get("meetupId"), Token: q.Get("token")}
		if r.Method == "POST" {
			if err = decodeJSONBody(r, &in); err != nil {
				writeRequestBodyError(w, err)
				return
			}
			if in.Action == "" {
				err = social.ErrMessageInvalid
				break
			}
		} else if in.GroupID == "" && in.MeetupID == "" && in.Token == "" {
			var groups []social.MiniChatGroup
			groups, err = store.MiniChatGroups(ctx, actor)
			result = map[string]any{"groups": groups}
			break
		}
		if in.MeetupID != "" && !s.allowMiniFeature(w, r, "meetups") {
			return
		}
		var group social.MiniChatGroup
		group, err = store.MiniGroup(ctx, actor, in)
		if group.ID == "" {
			result = ok
		} else {
			result = group
		}
	case "POST /messages":
		var in social.MiniChatInput
		if err = decodeJSONBody(r, &in); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		if !s.authorizeMiniChatCard(w, r, actor, in, false) {
			return
		}
		result, err = store.SendMiniChat(ctx, actor, in)
	case "POST /messages/action", "POST /messages/forward":
		var in social.MiniChatAction
		if err = decodeJSONBody(r, &in); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		if strings.HasSuffix(r.URL.Path, "/forward") {
			var cards []social.MiniChatInput
			cards, err = store.MiniForwardCards(ctx, actor, in)
			if err != nil {
				break
			}
			for _, card := range cards {
				if !s.authorizeMiniChatCard(w, r, actor, card, true) {
					return
				}
			}
			err = store.ForwardMiniChat(ctx, actor, in)
		} else {
			err = store.ChangeMiniChat(ctx, actor, in)
		}
		result = ok
	default:
		err = social.ErrNotFound
	}
	if errors.Is(err, social.ErrMiniChatConflict) {
		writeJSON(w, 409, map[string]string{"error": "chat_state_changed"})
		return
	}
	if err != nil {
		writeSocialError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) authorizeMiniChatCard(w http.ResponseWriter, r *http.Request, actor string, in social.MiniChatInput, forward bool) bool {
	reject := func() bool { writeJSON(w, 403, map[string]string{"error": "invalid_chat_card"}); return false }
	switch in.Kind {
	case "room":
		if s.scoreService == nil || in.Invite == "" || len(in.Invite) > 4096 {
			return reject()
		}
		p, e := s.scoreService.PreviewInvite(r.Context(), actor, score.InvitePreviewInput{InviteToken: in.Invite})
		if e != nil || p.Room.ID != in.RoomID || !forward && (p.Room.HostUserID != actor || p.SelfParticipantID == "") {
			return reject()
		}
		feature := "general"
		if p.Room.GameType == score.GameTypeMahjong {
			feature = "mahjong"
		} else if p.Room.GameType == score.GameTypeZhaJinHua {
			feature = "poker"
		}
		return s.allowMiniFeature(w, r, feature)
	case "meetup", "recap":
		return s.allowMiniFeature(w, r, "meetups")
	case "meme":
		if !s.allowMiniFeature(w, r, "memes") {
			return false
		}
		if s.memeService == nil || len(in.MemeID) > 80 {
			return reject()
		}
		if _, _, err := s.memeService.Store.Get(r.Context(), in.MemeID, actor); err != nil {
			return reject()
		}
	case "game":
		feature := in.Game
		switch in.Game {
		case "threeCard":
			feature = "three-card"
		case "gomoku", "xiangqi", "sichuan", "sangong", "holdem", "zombie":
		default:
			return reject()
		}
		if !s.allowMiniFeatureAt(w, r, feature, in.From) {
			return false
		}
		if in.Game == "zombie" {
			h := s.zombieRooms
			if h == nil {
				return reject()
			}
			h.mu.Lock()
			room := h.rooms[in.Invite]
			valid := room != nil && room.from == in.From && !room.expired(time.Now()) && !room.settled && room.seats[0] != nil && (forward || room.seats[0].userID == actor)
			h.mu.Unlock()
			if !valid {
				return reject()
			}
		}
	}
	return true
}
