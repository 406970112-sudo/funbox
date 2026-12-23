package httpapi

import (
	"errors"
	"log"
	"net/http"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/miniadmin"
)

// An invitation is optional. Failures must never turn a valid login into a failed one.
func (s *Server) creditLoginShare(r *http.Request, session auth.Session) {
	code := r.Header.Get("X-Funbox-Share")
	if code == "" {
		return
	}
	if db := s.authService.MiniAdmin(); db != nil {
		if err := db.CreditShare(r.Context(), code, session.User.ID, session.Registered, time.Now()); err != nil {
			log.Printf("credit login invitation: %v", err)
		}
	}
}

func (s *Server) shareRewards(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	db := s.authService.MiniAdmin()
	if db == nil {
		rewardError(w, nil)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	if r.URL.Path == rewardsPath+"/share/code" {
		code, err := db.ShareCode(r.Context(), account.ID)
		if errors.Is(err, miniadmin.ErrShareClosed) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "mini_feature_restricted"})
			return
		}
		if errors.Is(err, miniadmin.ErrShareMaintenance) {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "mini_feature_maintenance"})
			return
		}
		if err != nil {
			rewardError(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"code": code})
		return
	}
	var in struct {
		Code string `json:"code"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if err := decodeJSONBody(r, &in); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if err := db.CreditShare(r.Context(), in.Code, account.ID, false, time.Now()); err != nil {
		rewardError(w, err)
		return
	}
	// Do not disclose whether a card is valid, who sent it or their balance.
	writeJSON(w, 200, map[string]bool{"ok": true})
}
