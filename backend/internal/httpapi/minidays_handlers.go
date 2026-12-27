package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"my-first-expo-app/backend/internal/minidays"
	"my-first-expo-app/backend/internal/user"
)

func registerMiniDaysRoutes(mux *http.ServeMux, s *Server) {
	for _, method := range []string{"GET", "PUT"} {
		mux.HandleFunc(method+" /api/v1/miniprogram/days-left", s.withAuth(s.withAPIPipeline(s.handleMiniDays)))
	}
	mux.HandleFunc("POST /api/v1/miniprogram/days-left/read", s.withAuth(s.withAPIPipeline(s.handleMiniDays)))
	registerDaysLeftWechat(mux, s)
}

func (s *Server) allowDaysLeftReminder(ctx context.Context, owner string) (bool, error) {
	admin := s.authService.MiniAdmin()
	if admin == nil {
		return false, nil
	}
	f, err := admin.GetFeature(ctx, "days-left")
	if err != nil || !f.Enabled || f.Maintenance || len(f.VisiblePlacements) == 0 {
		return false, err
	}
	account, err := s.authService.GetUserByID(ctx, owner)
	if errors.Is(err, user.ErrNotFound) {
		return false, nil
	}
	return err == nil && f.Allows(account.Role), err
}

func (s *Server) allowMiniDays(w http.ResponseWriter, r *http.Request) bool {
	query := r.URL.Query()
	placement := query.Get("placement")
	if placement == "" || query.Get("preview") == "1" {
		placement = "discover"
	}
	return s.allowMiniFeatureAt(w, r, "days-left", placement)
}

func (s *Server) handleMiniDays(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.allowMiniDays(w, r) {
		return
	}
	if s.miniDays == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "days_left_unavailable"})
		return
	}
	ctx := r.Context()
	account, _ := authenticatedUserFromContext(ctx)
	if r.Method == http.MethodPost {
		var input struct {
			IDs []string `json:"ids"`
		}
		if err := decodeJSONBody(r, &input); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		if err := s.miniDays.MarkRead(ctx, account.ID, input.IDs); err != nil {
			writeMiniDaysError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}

	now := time.Now()
	if r.Method == http.MethodGet && r.URL.Query().Get("preview") == "1" {
		records, err := s.miniDays.Preview(ctx, account.ID, now)
		if err != nil {
			writeMiniDaysError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"records": records})
		return
	}
	sub, err := s.daysLeftSubscription(ctx, account.ID)
	if err != nil {
		writeMiniDaysError(w, err)
		return
	}
	var out minidays.Snapshot
	if r.Method == http.MethodPut {
		var input minidays.Change
		if err := decodeJSONBody(r, &input); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		out, err = s.miniDays.Apply(ctx, account.ID, input, now)
	} else {
		out, err = s.miniDays.Read(ctx, account.ID, now)
	}
	if err != nil {
		writeMiniDaysError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		minidays.Snapshot
		LunarYears   []string `json:"lunarYears"`
		Subscription any      `json:"subscription"`
	}{out, minidays.LunarTable(), sub})
}

func writeMiniDaysError(w http.ResponseWriter, err error) {
	status, code := http.StatusInternalServerError, "days_left_failed"
	switch {
	case errors.Is(err, minidays.ErrInvalid):
		status, code = http.StatusBadRequest, "days_left_invalid"
	case errors.Is(err, minidays.ErrConflict):
		status, code = http.StatusConflict, "days_left_changed"
	}
	writeJSON(w, status, map[string]string{"error": code})
}
