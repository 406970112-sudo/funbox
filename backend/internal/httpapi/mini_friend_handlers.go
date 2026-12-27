package httpapi

import (
	"archive/zip"
	"bytes"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"my-first-expo-app/backend/internal/social"
)

func registerMiniFriendRoutes(mux *http.ServeMux, s *Server) {
	const base = "/api/v1/miniprogram/friends"
	for _, route := range []string{"GET " + base + "/contacts", "GET " + base + "/invitations", "POST " + base + "/invitations", "GET " + base + "/coplayer", "GET " + base + "/shared", "GET " + base + "/summary", "GET " + base + "/media/{mediaID}"} {
		mux.HandleFunc(route, s.withAuth(s.withAPIPipeline(s.handleMiniContacts)))
	}
	mux.HandleFunc("GET "+base+"/person", s.withAuth(s.withRateLimitedAPIPipeline("friend-lookup", s.handleMiniContacts)))
	mux.HandleFunc("POST "+base+"/contacts", s.withAuth(s.withRateLimitedAPIPipeline("friend-contacts", s.handleMiniContacts)))
	mux.HandleFunc("POST "+base+"/media", s.withAuth(s.withAvatarPipeline(s.handleMiniContacts)))
}

func (s *Server) handleMiniContacts(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.allowMiniFeatureAt(w, r, "friends", "profile") {
		return
	}
	if s.socialStore == nil {
		writeJSON(w, 503, map[string]string{"error": "social_unavailable"})
		return
	}
	actor, _ := authenticatedUserFromContext(r.Context())
	id, ctx, store := actor.ID, r.Context(), s.socialStore
	var result any
	var err error
	switch {
	case r.PathValue("mediaID") != "":
		var mime string
		var data []byte
		mime, data, err = store.ReadMiniMedia(ctx, r.PathValue("mediaID"), id)
		if err == nil {
			w.Header().Set("Content-Type", mime)
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Content-Disposition", "attachment")
			w.Write(data)
			return
		}
	case strings.HasSuffix(r.URL.Path, "/media"):
		var data []byte
		var kind, mime string
		kind, mime, data, err = readFriendUpload(w, r)
		if err == nil {
			mediaID := uuid.NewString()
			err = store.SaveMiniMedia(ctx, mediaID, id, kind, mime, data)
			result = map[string]string{"mediaId": mediaID}
		}
	case strings.HasSuffix(r.URL.Path, "/invitations"):
		if !s.allowMiniFeatureAt(w, r, "meetups", "discover") {
			return
		}
		if r.Method == "POST" {
			var body struct {
				ID string `json:"id"`
			}
			if err = decodeJSONBody(r, &body); err != nil {
				writeRequestBodyError(w, err)
				return
			}
			err = store.DismissMiniInvitation(ctx, id, body.ID)
			result = map[string]bool{"ok": err == nil}
		} else {
			var invites []social.MiniInvitation
			invites, err = store.MiniInvitations(ctx, id)
			result = map[string]any{"invitations": invites}
		}
	case strings.HasSuffix(r.URL.Path, "/coplayer"):
		q := r.URL.Query()
		if q.Get("meetupId") != "" && !s.allowMiniFeature(w, r, "meetups") {
			return
		}
		var peer string
		peer, err = store.MiniCoplayer(ctx, id, q.Get("meetupId"), q.Get("roomId"), q.Get("memberId"))
		result = map[string]string{"id": peer}
	case strings.HasSuffix(r.URL.Path, "/shared"):
		if !s.allowMiniFeatureAt(w, r, "game-history", "profile") {
			return
		}
		peer := r.URL.Query().Get("id")
		var rooms []social.SharedRoom
		rooms, err = store.MiniSharedRooms(ctx, id, peer)
		games := []map[string]any{}
		if err == nil && s.scoreService != nil {
			matches, readErr := s.scoreService.SharedGames(ctx, id, peer)
			err = readErr
			for _, m := range matches {
				games = append(games, map[string]any{"id": m.ID, "gameType": m.GameType, "finishedAt": m.FinishedAt, "outcome": m.Outcome, "reason": m.Reason})
			}
		}
		result = map[string]any{"rooms": rooms, "games": games}
	case strings.HasSuffix(r.URL.Path, "/person"):
		query := r.URL.Query()
		result, err = store.MiniLookup(ctx, id, query.Get("id"), query.Get("code"))
	case strings.HasSuffix(r.URL.Path, "/summary"):
		var count, pending, unread int
		count, pending, err = store.MiniContactCounts(ctx, id)
		if err == nil {
			var muted bool
			muted, err = store.MiniMuted(ctx, id)
			if muted {
				pending = 0
			} else if err == nil {
				unread, err = store.MiniUnread(ctx, id)
			}
		}
		result = map[string]int{"count": count, "pending": pending, "unread": unread}
	case r.Method == "POST":
		var body social.MiniContactAction
		if err = decodeJSONBody(r, &body); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		err = store.ChangeMiniContact(ctx, id, body)
		result = map[string]bool{"ok": err == nil}
	default:
		result, err = store.MiniContactList(ctx, id)
	}
	if err != nil {
		writeSocialError(w, err)
		return
	}
	writeJSON(w, 200, result)
}

func readFriendUpload(w http.ResponseWriter, r *http.Request) (string, string, []byte, error) {
	const maxSize = 5 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxSize+(64<<10))
	if err := r.ParseMultipartForm(maxSize); err != nil {
		return "", "", nil, social.ErrMessageInvalid
	}
	defer r.MultipartForm.RemoveAll()
	f, _, err := r.FormFile("file")
	if err != nil {
		return "", "", nil, social.ErrMessageInvalid
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxSize+1))
	if err != nil || len(data) == 0 || len(data) > maxSize {
		return "", "", nil, social.ErrMessageInvalid
	}
	kind := r.PostFormValue("kind")
	mime := http.DetectContentType(data)
	switch kind {
	case "photo":
		if mime == "image/jpeg" || mime == "image/png" {
			cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
			if err == nil && cfg.Width > 0 && cfg.Height > 0 && int64(cfg.Width)*int64(cfg.Height) <= 32_000_000 {
				return kind, mime, data, nil
			}
		}
	case "voice":
		if len(data) <= 1<<20 && (mime == "audio/mpeg" || len(data) > 3 && data[0] == 0xff && data[1]&0xe0 == 0xe0) {
			return kind, "audio/mpeg", data, nil
		}
	case "file":
		if mime == "application/pdf" || bytes.HasPrefix(data, []byte{0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1}) {
			return kind, "application/octet-stream", data, nil
		}
		if mime == "application/zip" {
			z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
			if err == nil {
				for _, f := range z.File {
					switch f.Name {
					case "word/document.xml", "xl/workbook.xml", "ppt/presentation.xml":
						return kind, "application/octet-stream", data, nil
					}
				}
			}
		}
	}
	return "", "", nil, social.ErrMessageInvalid
}
