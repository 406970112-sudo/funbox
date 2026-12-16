package httpapi

import (
	"errors"
	"net/http"

	"my-first-expo-app/backend/internal/giftledger"
)

func registerGiftLedgerRoutes(mux *http.ServeMux, s *Server) {
	for _, method := range []string{"GET", "POST"} {
		mux.HandleFunc(method+" /api/v1/miniprogram/gift-ledger", s.withAuth(s.withAPIPipeline(s.handleGiftLedger)))
	}
}
func (s *Server) handleGiftLedger(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.allowMiniFeature(w, r, "gift-ledger") {
		return
	}
	if s.giftLedger == nil {
		writeJSON(w, 503, map[string]string{"error": "ledger_unavailable"})
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	var response any
	var err error
	if r.Method == http.MethodGet {
		response, err = s.giftLedger.Read(r.Context(), account.ID)
	} else {
		var input giftledger.Change
		if err := decodeJSONBody(r, &input); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		response, err = s.giftLedger.Apply(r.Context(), account.ID, input)
	}
	if err == nil {
		writeJSON(w, http.StatusOK, response)
		return
	}
	status, code := 500, "ledger_failed"
	switch {
	case errors.Is(err, giftledger.ErrInvalid):
		status, code = 400, "ledger_invalid"
	case errors.Is(err, giftledger.ErrNotFound):
		status, code = 404, "ledger_not_found"
	case errors.Is(err, giftledger.ErrConflict):
		status, code = 409, "ledger_changed"
	case errors.Is(err, giftledger.ErrDuplicateContact):
		status, code = 409, "duplicate_contact"
	case errors.Is(err, giftledger.ErrDuplicateRecord):
		status, code = 409, "duplicate_record"
	}
	writeJSON(w, status, map[string]string{"error": code})
}
