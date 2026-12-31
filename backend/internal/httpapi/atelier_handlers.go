package httpapi

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/atelier"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

const atelierPath = "/api/v1/miniprogram/atelier/"

func registerAtelier(mux *http.ServeMux, s *Server) {
	for _, name := range []string{"state", "looks", "room", "friends", "year"} {
		mux.HandleFunc("GET "+atelierPath+name, s.withAuth(s.withAPIPipeline(s.atelier)))
	}
	for _, name := range []string{"buy", "favorite", "equip"} {
		mux.HandleFunc("POST "+atelierPath+name, s.withAuth(s.withRateLimitedAPIPipeline("mini-points", s.atelier)))
	}
	mux.HandleFunc("GET /api/v1/mini-admin/atelier/stats", s.withAuth(s.withMiniAdmin(miniadmin.UsersPoints, s.withAPIPipeline(s.atelier))))
}

// Shared with the battle command that performs the first deal.
func writeAtelierError(w http.ResponseWriter, err error) bool {
	status := http.StatusConflict
	switch err {
	case atelier.ErrInvalid:
		status = http.StatusBadRequest
	case atelier.ErrForbidden, atelier.ErrRestricted:
		status = http.StatusForbidden
	case atelier.ErrMaintenance:
		status = http.StatusServiceUnavailable
	case atelier.ErrRate:
		status = http.StatusTooManyRequests
	case atelier.ErrOwned, atelier.ErrPrice, atelier.ErrExpired, atelier.ErrInsufficient, atelier.ErrReused:
	default:
		return false
	}
	writeJSON(w, status, map[string]string{"error": err.Error()})
	return true
}

func (s *Server) atelier(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	account, _ := authenticatedUserFromContext(r.Context())
	uid := account.ID
	admin := s.authService.MiniAdmin()
	if admin == nil {
		writeMiniAdminError(w, nil)
		return
	}
	store := admin.Atelier()
	ctx := r.Context()
	q := r.URL.Query()
	now := time.Now()
	var out any
	var err error
	var scope atelier.Scope
	if v := q.Get("year"); v != "" {
		if scope.Year, err = strconv.Atoi(v); err != nil || scope.Year <= 0 {
			writeAtelierError(w, atelier.ErrInvalid)
			return
		}
	}
	switch r.URL.Path {
	case atelierPath + "state":
		scope.RoomID = q.Get("roomId")
		scope.MeetupID = q.Get("meetupId")
	case atelierPath + "buy":
		var order atelier.Order
		if err = decodeJSONBody(r, &order); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		scope = order.Scope
		err = store.Buy(ctx, uid, order, score.AtelierTable, now)
	case atelierPath + "favorite":
		var in struct {
			ID    string `json:"id"`
			Saved *bool  `json:"saved"`
		}
		if err = decodeJSONBody(r, &in); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		if in.Saved == nil {
			writeAtelierError(w, atelier.ErrInvalid)
			return
		}
		err = store.Favorite(ctx, uid, in.ID, *in.Saved)
	case atelierPath + "equip":
		var in struct {
			ID     string `json:"id"`
			Remove bool   `json:"remove"`
		}
		if err = decodeJSONBody(r, &in); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		err = store.Equip(ctx, uid, in.ID, in.Remove, now)
	case atelierPath + "room":
		var after int64
		if v := q.Get("after"); v != "" {
			if after, err = strconv.ParseInt(v, 10, 64); err != nil || after < 0 {
				writeAtelierError(w, atelier.ErrInvalid)
				return
			}
		}
		out, err = store.Room(ctx, uid, q.Get("roomId"), after, score.AtelierTable, now)
	case atelierPath + "looks":
		looks, e := store.Looks(ctx, uid, strings.Split(q.Get("ids"), ","), now)
		err = e
		out = map[string]any{"looks": looks}
	case atelierPath + "friends":
		if !s.allowMiniFeature(w, r, atelier.Wardrobe) {
			return
		}
		if s.socialStore == nil {
			writeMiniAdminError(w, nil)
			return
		}
		friends, e := s.socialStore.ListFriends(ctx, uid)
		err = e
		peers := make([]map[string]string, 0, len(friends))
		for _, f := range friends {
			peers = append(peers, map[string]string{"id": f.User.ID, "displayName": f.User.DisplayName, "avatarUrl": s.avatarURL(f.User.AvatarFile)})
		}
		out = map[string]any{"friends": peers}
	case atelierPath + "year":
		out, err = store.Year(ctx, uid, q.Get("id"), scope.Year, now)
	case "/api/v1/mini-admin/atelier/stats":
		days := 7
		if v := q.Get("days"); v != "" {
			if days, err = strconv.Atoi(v); err != nil {
				writeAtelierError(w, atelier.ErrInvalid)
				return
			}
		}
		out, err = admin.AtelierReport(ctx, uid, days, now)
	default:
		http.NotFound(w, r)
		return
	}
	if out == nil && err == nil {
		out, err = store.State(ctx, uid, scope, score.AtelierTable, now)
	}
	if err != nil {
		if !writeAtelierError(w, err) {
			if errors.Is(err, miniadmin.ErrPermissionInvalid) {
				writeMiniAdminError(w, err)
				return
			}
			log.Printf("atelier %s: %v", r.URL.Path, err)
			writeJSON(w, 500, map[string]string{"error": "atelier_unavailable"})
		}
		return
	}
	writeJSON(w, 200, out)
}
