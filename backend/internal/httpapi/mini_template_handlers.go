package httpapi

import (
	"errors"
	"net/http"
	"slices"
	"strconv"

	"my-first-expo-app/backend/internal/miniadmin"
)

func registerTemplateRoutes(mux *http.ServeMux, s *Server, register func(string, string, http.HandlerFunc)) {
	const admin = "/api/v1/mini-admin/templates/{key}"
	const assets = "/api/v1/mini-admin/template-assets/{key}"
	register("GET "+admin+"/revisions", "templates.read", s.templateHistory)
	register("PUT "+admin+"/draft", miniadmin.TemplatesEdit, s.templateDraft)
	register("POST "+admin+"/restore", miniadmin.TemplatesEdit, s.templateRestore)
	register("POST /api/v1/mini-admin/template-releases", miniadmin.TemplatesPublish, s.templatePublish)
	register("GET "+assets+"/{digest}", "templates.read", s.templateAsset)
	// Only this authenticated image endpoint needs more than the regular 64 KiB body limit.
	mux.HandleFunc("POST "+assets+"/versions", s.withAuth(s.withMiniAdmin(miniadmin.TemplatesEdit, s.templateUpload)))
	const page = "/api/v1/miniprogram/templates/{key}"
	mux.HandleFunc("GET "+page, s.withOptionalAuth(s.withAPIPipeline(s.publicTemplate)))
	mux.HandleFunc("GET "+page+"/items", s.withAuth(s.withAPIPipeline(s.templateItems)))
}

func templateResult(w http.ResponseWriter, value any, err error) {
	if err == nil {
		writeJSON(w, http.StatusOK, value)
		return
	}
	code, status := "template_unavailable", http.StatusInternalServerError
	switch {
	case errors.Is(err, miniadmin.ErrTemplateMissing):
		code, status = "template_not_found", 404
	case errors.Is(err, miniadmin.ErrTemplateConflict):
		code, status = "template_conflict", 409
	case errors.Is(err, miniadmin.ErrTemplateInvalid):
		code, status = "template_invalid", 400
	case errors.Is(err, miniadmin.ErrTemplateIncompatible):
		code, status = "template_upgrade_required", 426
	}
	writeJSON(w, status, map[string]string{"error": code})
}

// Account, legal and operator screens have a separate publishing boundary.
func (s *Server) templateOperator(w http.ResponseWriter, r *http.Request, key string) bool {
	entry, ok := miniadmin.TemplateEntry(key)
	if !ok {
		templateResult(w, nil, miniadmin.ErrTemplateMissing)
		return false
	}
	if !entry.OwnerOnly {
		return true
	}
	user, _ := authenticatedUserFromContext(r.Context())
	grant, err := s.authService.MiniAdmin().GetGrant(r.Context(), user.ID)
	if err != nil {
		writeMiniAdminError(w, err)
		return false
	}
	if !grant.Owner {
		writeJSON(w, 403, map[string]string{"error": "mini_admin_forbidden"})
		return false
	}
	return true
}

func (s *Server) templateHistory(w http.ResponseWriter, r *http.Request) {
	if !s.templateOperator(w, r, r.PathValue("key")) {
		return
	}
	h, err := s.authService.MiniAdmin().TemplateHistory(r.Context(), r.PathValue("key"))
	templateResult(w, h, err)
}

func (s *Server) templateDraft(w http.ResponseWriter, r *http.Request) {
	if !s.templateOperator(w, r, r.PathValue("key")) {
		return
	}
	var body miniadmin.TemplateDraft
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	rev, err := s.authService.MiniAdmin().SaveTemplate(r.Context(), r.PathValue("key"), account.ID, body, 0)
	templateResult(w, rev, err)
}

func (s *Server) templateRestore(w http.ResponseWriter, r *http.Request) {
	if !s.templateOperator(w, r, r.PathValue("key")) {
		return
	}
	var body struct {
		Base   int    `json:"baseRevision"`
		Source int    `json:"sourceRevision"`
		Reason string `json:"reason"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if body.Source < 1 {
		templateResult(w, nil, miniadmin.ErrTemplateInvalid)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	rev, err := s.authService.MiniAdmin().SaveTemplate(r.Context(), r.PathValue("key"), account.ID, miniadmin.TemplateDraft{Base: body.Base, Note: body.Reason}, body.Source)
	templateResult(w, rev, err)
}

func (s *Server) templatePublish(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Page     string `json:"pageKey"`
		Revision int    `json:"revision"`
		Base     int    `json:"baseReleaseId"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	if !s.templateOperator(w, r, body.Page) {
		return
	}
	release, err := s.authService.MiniAdmin().PublishTemplate(r.Context(), body.Page, account.ID, body.Revision, body.Base)
	templateResult(w, release, err)
}

func (s *Server) templateUpload(w http.ResponseWriter, r *http.Request) {
	if !s.templateOperator(w, r, r.PathValue("key")) {
		return
	}
	entry, _ := miniadmin.TemplateEntry(r.PathValue("key"))
	if entry.NoCover {
		templateResult(w, nil, miniadmin.ErrTemplateInvalid)
		return
	}
	if !s.allowOrigin(r) {
		writeJSON(w, 403, map[string]string{"error": "origin_not_allowed"})
		return
	}
	if !s.allowRateLimitedRequest(w, r, "template-upload") {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 360<<10)
	var body struct {
		Data string `json:"data"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	digest, err := s.authService.MiniAdmin().SaveTemplateAsset(r.Context(), r.PathValue("key"), account.ID, body.Data)
	templateResult(w, map[string]string{"digest": digest}, err)
}

func (s *Server) templateAsset(w http.ResponseWriter, r *http.Request) {
	if !s.templateOperator(w, r, r.PathValue("key")) {
		return
	}
	asset, err := s.authService.MiniAdmin().TemplateAsset(r.Context(), r.PathValue("key"), r.PathValue("digest"))
	templateResult(w, asset, err)
}

func (s *Server) allowTemplate(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("Cache-Control", "private, no-store")
	entry, known := miniadmin.TemplateEntry(r.PathValue("key"))
	if !known {
		templateResult(w, nil, miniadmin.ErrTemplateMissing)
		return false
	}
	account, logged := authenticatedUserFromContext(r.Context())
	if entry.Login && !logged {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return false
	}
	store := s.authService.MiniAdmin()
	if store == nil {
		writeMiniAdminError(w, nil)
		return false
	}
	placement := r.URL.Query().Get("placement")
	if placement == "" {
		placement = entry.Positions[0]
	}
	// The same score room can be created, joined, resumed, or opened from
	// history. Only the compiled catalog can supply feature and role gates.
	if origin, ok := entry.Origins[placement]; ok {
		if origin.Login && !logged {
			writeJSON(w, 401, map[string]string{"error": "unauthorized"})
			return false
		}
		entry.Feature, placement = origin.Feature, origin.Position
	} else if !slices.Contains(entry.Positions, placement) {
		writeJSON(w, 403, map[string]string{"error": "mini_feature_restricted"})
		return false
	}
	if entry.Permission != "" {
		grant, err := store.GetGrant(r.Context(), account.ID)
		if err != nil {
			writeMiniAdminError(w, err)
			return false
		}
		if !entry.AllowsViewer(grant) {
			writeJSON(w, 403, map[string]string{"error": "mini_admin_forbidden"})
			return false
		}
	}
	if entry.Feature == "" {
		return true
	}
	f, err := store.GetFeature(r.Context(), entry.Feature)
	if err != nil {
		writeMiniAdminError(w, err)
		return false
	}
	if !f.Enabled || !slices.Contains(f.VisiblePlacements, placement) || !f.Allows(account.Role) {
		writeJSON(w, 403, map[string]string{"error": "mini_feature_restricted"})
		return false
	}
	if f.Maintenance {
		writeJSON(w, 503, map[string]string{"error": "mini_feature_maintenance"})
		return false
	}
	return true
}

func (s *Server) publicTemplate(w http.ResponseWriter, r *http.Request) {
	if !s.allowTemplate(w, r) {
		return
	}
	key := r.PathValue("key")
	contract, _ := strconv.Atoi(r.URL.Query().Get("contract"))
	if contract < 1 {
		templateResult(w, nil, miniadmin.ErrTemplateInvalid)
		return
	}
	store := s.authService.MiniAdmin()
	rev, release, err := store.PublishedTemplate(r.Context(), key, contract)
	if err != nil {
		templateResult(w, nil, err)
		return
	}
	result := map[string]any{"releaseId": release, "revision": rev.Revision, "contract": rev.Contract, "pageKey": key}
	if r.URL.Query().Get("knownRevision") == strconv.Itoa(rev.Revision) {
		result["unchanged"] = true
	} else {
		result["spec"], result["actions"] = rev.Spec, rev.Actions
		if rev.Cover != "" {
			asset, err := store.TemplateAsset(r.Context(), key, rev.Cover)
			if err != nil {
				templateResult(w, nil, err)
				return
			}
			result["cover"] = asset
		}
	}
	writeJSON(w, 200, result)
}

// Use the existing owner-scoped queries, without changing the shared Expo API.
func (s *Server) templateItems(w http.ResponseWriter, r *http.Request) {
	if !s.allowTemplate(w, r) {
		return
	}
	switch r.PathValue("key") {
	case "feedback.history":
		s.handleListMyFeedback(w, r)
	case "meetups.list":
		s.handleMeetups(w, r)
	default:
		templateResult(w, nil, miniadmin.ErrTemplateMissing)
	}
}
