package httpapi

import (
	"errors"
	"net/http"

	"my-first-expo-app/backend/internal/miniadmin"
)

func (s *Server) adminThemes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	ctx := r.Context()
	db := s.authService.MiniAdmin()
	if r.Method == http.MethodPut {
		var input struct {
			Revision int `json:"revision"`
			Items    []struct {
				ID      string `json:"id"`
				Enabled *bool  `json:"enabled"`
				Price   *int   `json:"price"`
			} `json:"items"`
		}
		if err := decodeJSONBody(r, &input); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		if input.Revision < 1 {
			writeMiniAdminError(w, miniadmin.ErrThemeConfig)
			return
		}
		cfg := miniadmin.ThemeConfig{Revision: input.Revision}
		for _, item := range input.Items {
			// Omitted values must never silently delist a theme or make it free.
			if item.Enabled == nil || item.Price == nil {
				writeMiniAdminError(w, miniadmin.ErrThemeConfig)
				return
			}
			cfg.Items = append(cfg.Items, miniadmin.ThemeItem{ID: item.ID, Enabled: *item.Enabled, Price: *item.Price})
		}
		account, _ := authenticatedUserFromContext(ctx)
		if err := db.UpdateThemes(ctx, account.ID, cfg); err != nil {
			if errors.Is(err, miniadmin.ErrPermissionInvalid) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "mini_admin_forbidden"})
				return
			}
			writeMiniAdminError(w, err)
			return
		}
	}
	cfg, err := db.ThemeConfig(ctx)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, cfg)
}
