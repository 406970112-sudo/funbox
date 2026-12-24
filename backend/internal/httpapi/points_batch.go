package httpapi

import (
	"net/http"
	"strconv"

	"my-first-expo-app/backend/internal/miniadmin"
)

func (s *Server) previewPointsBatch(w http.ResponseWriter, r *http.Request) {
	operator, _ := authenticatedUserFromContext(r.Context())
	query := r.URL.Query()
	amount, err := parseNonNegativeInt(query.Get("amount"), 0)
	if err != nil {
		writePointsResult(w, nil, miniadmin.ErrTopUpInvalid)
		return
	}
	preview, err := s.authService.MiniAdmin().PreviewPointsBatch(r.Context(), operator.ID, amount, query.Get("requestId"))
	writePointsResult(w, preview, err)
}

func (s *Server) creditPointsBatch(w http.ResponseWriter, r *http.Request) {
	operator, _ := authenticatedUserFromContext(r.Context())
	var body miniadmin.PointsBatchRequest
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	result, err := s.authService.MiniAdmin().CreditPointsBatch(r.Context(), operator.ID, body)
	writePointsResult(w, result, err)
}

func (s *Server) listPointsBatches(w http.ResponseWriter, r *http.Request) {
	operator, _ := authenticatedUserFromContext(r.Context())
	limit, offset, ok := adminPagination(w, r, 20)
	if !ok {
		return
	}
	batches, total, err := s.authService.MiniAdmin().ListPointsBatches(r.Context(), operator.ID, limit, offset)
	writePointsResult(w, map[string]any{"batches": batches, "total": total, "limit": limit, "offset": offset}, err)
}

func (s *Server) readPointsBatch(w http.ResponseWriter, r *http.Request) (miniadmin.PointsBatch, bool) {
	operator, _ := authenticatedUserFromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("batchID"), 10, 64)
	if err != nil || id < 1 {
		writePointsResult(w, nil, miniadmin.ErrBatchMissing)
		return miniadmin.PointsBatch{}, false
	}
	batch, err := s.authService.MiniAdmin().PointsBatch(r.Context(), operator.ID, id)
	if err != nil {
		writePointsResult(w, nil, err)
		return miniadmin.PointsBatch{}, false
	}
	return batch, true
}

func (s *Server) getPointsBatch(w http.ResponseWriter, r *http.Request) {
	if batch, ok := s.readPointsBatch(w, r); ok {
		writeJSON(w, http.StatusOK, batch)
	}
}
