package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"my-first-expo-app/backend/internal/feedback"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/user"
)

const miniAdminPrefix = "/api/v1/mini-admin/"

func registerMiniAdminRoutes(mux *http.ServeMux, api *Server) {
	register := func(pattern, permission string, handler http.HandlerFunc) {
		mux.HandleFunc(pattern, api.withAuth(api.withMiniAdmin(permission, api.withAPIPipeline(handler))))
	}
	registerTemplateRoutes(mux, api, register)
	registerRewards(mux, api)
	register("GET /api/v1/mini-admin/props", miniadmin.PropsManage, api.adminProps)
	register("PUT /api/v1/mini-admin/props", miniadmin.PropsManage, api.adminProps)
	register("GET /api/v1/mini-admin/themes", miniadmin.ThemesManage, api.adminThemes)
	register("PUT /api/v1/mini-admin/themes", miniadmin.ThemesManage, api.adminThemes)
	mux.HandleFunc("GET /api/v1/miniprogram/props/catalog", api.withOptionalAuth(api.withAPIPipeline(api.propCatalog)))
	mux.HandleFunc("POST /api/v1/miniprogram/props/unlock", api.withAuth(api.withRateLimitedAPIPipeline("mini-points", api.unlockProp)))
	register("POST /api/v1/mini-admin/xpay/generate", miniadmin.PaymentsManage, api.generatePushSettings)
	register("GET /api/v1/mini-admin/xpay", miniadmin.PaymentsManage, api.handleMiniPayment)
	register("PUT /api/v1/mini-admin/xpay", miniadmin.PaymentsManage, api.handleMiniPayment)
	register("GET /api/v1/mini-admin/session", "", api.handleMiniAdminSession)
	register("GET /api/v1/mini-admin/summary", "", withFeatureTarget(api.handleMiniAdminSummary))
	register("GET /api/v1/mini-admin/users", miniadmin.UsersRead, api.handleAdminUsers)
	register("GET /api/v1/mini-admin/points-batches/preview", miniadmin.UsersPoints, api.previewPointsBatch)
	register("POST /api/v1/mini-admin/points-batches", miniadmin.UsersPoints, api.creditPointsBatch)
	register("GET /api/v1/mini-admin/points-batches", miniadmin.UsersPoints, api.listPointsBatches)
	register("GET /api/v1/mini-admin/points-batches/{batchID}", miniadmin.UsersPoints, api.getPointsBatch)
	register("GET /api/v1/mini-admin/points-batches/{batchID}/users", miniadmin.UsersPoints, api.handleAdminUsers)
	register("GET /api/v1/mini-admin/users/{userID}", miniadmin.UsersRead, api.handleAdminUser)
	register("GET /api/v1/mini-admin/users/{userID}/points", miniadmin.UsersPoints, api.handleMiniAdminPoints)
	register("GET /api/v1/mini-admin/users/{userID}/points/ledger", miniadmin.UsersPoints, api.handleMiniAdminPointsLedger)
	register("POST /api/v1/mini-admin/users/{userID}/points", miniadmin.UsersPoints, api.handleMiniAdminPoints)
	register("PUT /api/v1/mini-admin/users/{userID}/role", miniadmin.UsersRole, api.handleUpdateAdminUserRole)
	register("GET /api/v1/mini-admin/users/{userID}/role-changes", miniadmin.UsersRead, api.handleAdminUserRoleChanges)
	register("GET /api/v1/mini-admin/feedback", miniadmin.FeedbackManage, api.handleListFeedback)
	register("GET /api/v1/mini-admin/feedback/{feedbackID}", miniadmin.FeedbackManage, api.handleMiniAdminFeedback)
	register("POST /api/v1/mini-admin/feedback/{feedbackID}/resolve", miniadmin.FeedbackManage, api.handleResolveFeedback)
	register("GET /api/v1/mini-admin/feedback/{feedbackID}/images/{imageID}", miniadmin.FeedbackManage, api.handleFeedbackImage)
	register("PUT /api/v1/mini-admin/home-layout", miniadmin.FeaturesManage, withFeatureTarget(api.handleUpdateHomeLayout))
	register("GET /api/v1/mini-admin/features", miniadmin.FeaturesManage, withFeatureTarget(api.handleMiniFeatures))
	register("PUT /api/v1/mini-admin/features/batch", miniadmin.FeaturesManage, withFeatureTarget(api.handleBatchFeatureSwitches))
	register("PUT /api/v1/mini-admin/features/{featureID}", miniadmin.FeaturesManage, withFeatureTarget(api.handleUpdateMiniFeature))
	register("GET /api/v1/mini-admin/theme", miniadmin.FeaturesManage, api.handleMiniAdminTheme)
	register("PUT /api/v1/mini-admin/theme", miniadmin.FeaturesManage, api.handleUpdateMiniTheme)
	register("GET /api/v1/mini-admin/grants", "owner", api.handleListMiniAdminGrants)
	register("GET /api/v1/mini-admin/grants/{userID}", "owner", api.handleMiniAdminGrant)
	register("PUT /api/v1/mini-admin/grants/{userID}", "owner", api.handleUpdateMiniAdminGrant)
	register("GET /api/v1/mini-admin/grant-changes", "owner", api.handleMiniAdminGrantChanges)
	mux.HandleFunc("GET /api/v1/miniprogram/features", api.withOptionalAuth(api.withAPIPipeline(api.handleMiniFeatures)))
	mux.HandleFunc("GET /api/v1/miniprogram/feature-events", api.withRateLimitedAPIPipeline("feature-events", api.handleFeatureEvents))
	mux.HandleFunc("GET /api/v1/miniprogram/theme", api.withOptionalAuth(api.withAPIPipeline(api.handleMiniPublicTheme)))
}

// Management targets are explicit. The client running the workbench can
// manage either version regardless of the environment it was opened in.
func withFeatureTarget(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query, err := url.ParseQuery(r.URL.RawQuery)
		values, supplied := query["configVersion"]
		if err != nil || supplied && (len(values) != 1 || !slices.Contains(miniadmin.FeatureVersions(), values[0])) {
			writeMiniAdminError(w, miniadmin.ErrFeatureInvalid)
			return
		}
		ctx := miniadmin.WithFeatureVersion(r.Context(), query.Get("configVersion"))
		next(w, r.WithContext(ctx))
	}
}

// Non-release writes repeat the target in the JSON body. Losing the URL query
// must not redirect it to release. Old editors omit both and edit release.
func validFeatureTarget(r *http.Request, bodyVersion string) bool {
	target := miniadmin.FeatureVersion(r.Context())
	return bodyVersion == target || (bodyVersion == "" && target == "release")
}

func isMiniAdminRequest(r *http.Request) bool {
	return strings.HasPrefix(r.URL.Path, miniAdminPrefix)
}

func (s *Server) withMiniAdmin(permission string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if s.authService.MiniAdmin() == nil {
			writeMiniAdminError(w, nil)
			return
		}
		if permission != "" {
			account, _ := authenticatedUserFromContext(r.Context())
			grant, err := s.authService.MiniAdmin().GetGrant(r.Context(), account.ID)
			if err != nil {
				writeMiniAdminError(w, err)
				return
			}
			canReadTemplate := permission == "templates.read" && (slices.Contains(grant.Permissions, miniadmin.TemplatesEdit) || slices.Contains(grant.Permissions, miniadmin.TemplatesPublish))
			if !grant.Owner && !canReadTemplate && !slices.Contains(grant.Permissions, permission) {
				writeJSON(w, http.StatusForbidden, map[string]any{"error": "mini_admin_forbidden"})
				return
			}
		}
		next(w, r)
	}
}

func (s *Server) handleMiniAdminPoints(w http.ResponseWriter, r *http.Request) {
	operator, _ := authenticatedUserFromContext(r.Context())
	var request *miniadmin.PointsAdjustment
	if r.Method == http.MethodPost {
		request = &miniadmin.PointsAdjustment{}
		if err := decodeJSONBody(r, request); err != nil {
			writeRequestBodyError(w, err)
			return
		}
	}
	result, err := s.authService.MiniAdmin().AdminPoints(r.Context(), operator.ID, r.PathValue("userID"), request)
	writePointsResult(w, result, err)
}

func (s *Server) handleMiniAdminPointsLedger(w http.ResponseWriter, r *http.Request) {
	operator, _ := authenticatedUserFromContext(r.Context())
	query := r.URL.Query()
	limit, err := parseNonNegativeInt(query.Get("limit"), 20)
	before, beforeErr := parseNonNegativeInt(query.Get("before"), 0)
	if err != nil || beforeErr != nil {
		writePointsResult(w, nil, miniadmin.ErrLedgerQuery)
		return
	}
	result, err := s.authService.MiniAdmin().AdminPointsLedger(r.Context(), operator.ID, r.PathValue("userID"), query.Get("filter"), before, limit)
	writePointsResult(w, result, err)
}

func writePointsResult(w http.ResponseWriter, result any, err error) {
	switch {
	case errors.Is(err, miniadmin.ErrBatchChanged):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "points_batch_changed"})
	case errors.Is(err, miniadmin.ErrBatchRepeated):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "points_batch_repeated"})
	case errors.Is(err, miniadmin.ErrBatchMissing):
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "points_batch_missing"})
	case errors.Is(err, miniadmin.ErrLedgerQuery):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "points_ledger_invalid"})
	case errors.Is(err, miniadmin.ErrInsufficient):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "points_insufficient"})
	case errors.Is(err, miniadmin.ErrBalanceChanged):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "points_balance_changed"})
	case errors.Is(err, miniadmin.ErrPermissionInvalid):
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "mini_admin_forbidden"})
	case errors.Is(err, miniadmin.ErrTopUpInvalid):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "points_topup_invalid"})
	case errors.Is(err, miniadmin.ErrTopUpSelf):
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "points_topup_self"})
	case errors.Is(err, miniadmin.ErrTopUpConflict):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "points_topup_conflict"})
	case err != nil:
		writeMiniAdminError(w, err)
	default:
		writeJSON(w, http.StatusOK, result)
	}
}

func (s *Server) handleMiniAdminSession(w http.ResponseWriter, r *http.Request) {
	account, _ := authenticatedUserFromContext(r.Context())
	grant, err := s.authService.MiniAdmin().GetGrant(r.Context(), account.ID)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, miniAdminSession(account, grant))
}

func miniAdminSession(account user.User, grant miniadmin.Grant) map[string]any {
	return map[string]any{
		"owner":       grant.Owner,
		"permissions": grant.Permissions,
		"userId":      account.ID,
		"displayName": account.DisplayName,
	}
}

func (s *Server) handleMiniAdminSummary(w http.ResponseWriter, r *http.Request) {
	account, _ := authenticatedUserFromContext(r.Context())
	grant, err := s.authService.MiniAdmin().GetGrant(r.Context(), account.ID)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	if !grant.Owner && len(grant.Permissions) == 0 {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "mini_admin_forbidden"})
		return
	}
	has := func(permission string) bool {
		return grant.Owner || slices.Contains(grant.Permissions, permission)
	}
	intPtr := func(value int) *int { return &value }

	type summaryPayload struct {
		PropsEnabledCount   *int   `json:"propsEnabledCount,omitempty"`
		PropsTotalCount     *int   `json:"propsTotalCount,omitempty"`
		ThemesEnabledCount  *int   `json:"themesEnabledCount,omitempty"`
		ThemesTotalCount    *int   `json:"themesTotalCount,omitempty"`
		PaymentState        string `json:"paymentState,omitempty"`
		ActiveProducts      *int   `json:"activeProducts,omitempty"`
		PendingFeedback     *int   `json:"pendingFeedback,omitempty"`
		ProcessingFeedback  *int   `json:"processingFeedback,omitempty"`
		FeaturesTotal       *int   `json:"featuresTotal,omitempty"`
		FeaturesDisabled    *int   `json:"featuresDisabled,omitempty"`
		FeaturesMaintenance *int   `json:"featuresMaintenance,omitempty"`
		DefaultTheme        string `json:"defaultTheme,omitempty"`
		UsersTotal          *int   `json:"usersTotal,omitempty"`
		GrantsTotal         *int   `json:"grantsTotal,omitempty"`
	}
	var summary summaryPayload
	if has(miniadmin.ThemesManage) {
		if cfg, err := s.authService.MiniAdmin().ThemeCatalog(r.Context()); err == nil {
			count := 0
			for _, item := range cfg.Items {
				if item.Enabled {
					count++
				}
			}
			summary.ThemesEnabledCount = intPtr(count)
			summary.ThemesTotalCount = intPtr(len(cfg.Items))
		}
	}
	if has(miniadmin.PropsManage) {
		if cfg, e := s.authService.MiniAdmin().PropConfig(r.Context()); e == nil {
			count := 0
			for _, p := range cfg.Items {
				if p.Enabled {
					count++
				}
			}
			summary.PropsEnabledCount = intPtr(count)
			summary.PropsTotalCount = intPtr(len(cfg.Items))
		}
	}

	if has(miniadmin.FeedbackManage) && s.feedbackService != nil {
		if page, err := s.feedbackService.List(r.Context(), feedback.ListOptions{Status: "pending", Limit: 1}); err == nil {
			summary.PendingFeedback = intPtr(page.Total)
		}
		if page, err := s.feedbackService.List(r.Context(), feedback.ListOptions{Status: "processing", Limit: 1}); err == nil {
			summary.ProcessingFeedback = intPtr(page.Total)
		}
	}
	if has(miniadmin.FeaturesManage) {
		if features, err := s.authService.MiniAdmin().ListFeatures(r.Context()); err == nil {
			disabled, maintenance := 0, 0
			for _, feature := range features {
				if !feature.Enabled {
					disabled++
				} else if feature.Maintenance {
					maintenance++
				}
			}
			summary.FeaturesTotal = intPtr(len(features))
			summary.FeaturesDisabled = intPtr(disabled)
			summary.FeaturesMaintenance = intPtr(maintenance)
		}
		if theme, err := s.authService.MiniAdmin().GetTheme(r.Context()); err == nil {
			summary.DefaultTheme = theme.DefaultTheme
		}
	}
	if has(miniadmin.PaymentsManage) {
		status, err := s.authService.WeChatPayments().PaymentStatus(r.Context(), s.authService.MiniAdmin())
		summary.PaymentState = "unavailable"
		if err == nil {
			count := 0
			for _, product := range status.Products {
				if product.Active && product.Listed && product.Price > 0 {
					count++
				}
			}
			summary.ActiveProducts = &count
			switch {
			case count > 0:
				summary.PaymentState = "active"
			case !status.Configured:
				summary.PaymentState = "setup"
			case status.VerifiedAt == 0:
				summary.PaymentState = "verify"
			default:
				summary.PaymentState = "paused"
			}
		}
	}
	if has(miniadmin.UsersRead) {
		if result, err := s.authService.ListUsers(r.Context(), user.ListOptions{Limit: 1}); err == nil {
			summary.UsersTotal = intPtr(result.Total)
		}
	}
	if grant.Owner {
		if _, total, err := s.authService.MiniAdmin().ListGrants(r.Context(), 1, 0); err == nil {
			summary.GrantsTotal = intPtr(total)
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{"summary": summary, "configVersion": miniadmin.FeatureVersion(r.Context())})
}

func (s *Server) handleListMiniAdminGrants(w http.ResponseWriter, r *http.Request) {
	limit, offset, ok := adminPagination(w, r, 50)
	if !ok {
		return
	}
	grants, total, err := s.authService.MiniAdmin().ListGrants(r.Context(), limit, offset)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	type grantSummary struct {
		miniadmin.Grant
		User adminUserSummaryResponse `json:"user"`
	}
	summaries := make([]grantSummary, 0, len(grants))
	for _, grant := range grants {
		account, err := s.authService.GetUserByID(r.Context(), grant.UserID)
		if err != nil {
			writeMiniAdminError(w, err)
			return
		}
		summaries = append(summaries, grantSummary{Grant: grant, User: s.adminUserSummary(account)})
	}
	writeJSON(w, http.StatusOK, map[string]any{"grants": summaries, "total": total, "limit": limit, "offset": offset})
}

func (s *Server) handleUpdateMiniAdminGrant(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Permissions []string `json:"permissions"`
	}
	if err := decodeJSONBody(r, &request); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if request.Permissions == nil {
		writeMiniAdminError(w, miniadmin.ErrPermissionInvalid)
		return
	}
	operator, _ := authenticatedUserFromContext(r.Context())
	grant, err := s.authService.MiniAdmin().UpdateGrant(r.Context(), operator.ID, strings.TrimSpace(r.PathValue("userID")), request.Permissions)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"grant": grant})
}

func (s *Server) handleMiniAdminGrant(w http.ResponseWriter, r *http.Request) {
	grant, err := s.authService.MiniAdmin().GetGrant(r.Context(), r.PathValue("userID"))
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"grant": grant})
}

func (s *Server) handleMiniAdminGrantChanges(w http.ResponseWriter, r *http.Request) {
	limit, offset, ok := adminPagination(w, r, 20)
	if !ok {
		return
	}
	changes, total, err := s.authService.MiniAdmin().ListGrantChanges(r.Context(), limit, offset)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	type grantChangeResponse struct {
		miniadmin.GrantChange
		UserDisplayName     string `json:"userDisplayName,omitempty"`
		OperatorDisplayName string `json:"operatorDisplayName,omitempty"`
	}
	nameCache := make(map[string]string)
	lookupName := func(id string) string {
		id = strings.TrimSpace(id)
		if id == "" {
			return ""
		}
		if cached, exists := nameCache[id]; exists {
			return cached
		}
		account, err := s.authService.GetUserByID(r.Context(), id)
		if err != nil {
			nameCache[id] = ""
			return ""
		}
		nameCache[id] = account.DisplayName
		return account.DisplayName
	}
	enriched := make([]grantChangeResponse, 0, len(changes))
	for _, change := range changes {
		enriched = append(enriched, grantChangeResponse{
			GrantChange:         change,
			UserDisplayName:     lookupName(change.UserID),
			OperatorDisplayName: lookupName(change.OperatorID),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"changes": enriched, "total": total, "limit": limit, "offset": offset})
}

type featureSnapshot struct {
	ConfigVersion string               `json:"configVersion"`
	Features      []miniadmin.Feature  `json:"features"`
	HomeLayout    miniadmin.HomeLayout `json:"homeLayout"`
}

func loadFeatureSnapshot(ctx context.Context, store *miniadmin.Store, admin bool) (featureSnapshot, error) {
	var features []miniadmin.Feature
	var err error
	if admin {
		features, err = store.ListAdminFeatures(ctx)
	} else {
		features, err = publicFeatures(ctx, store)
	}
	if err != nil {
		return featureSnapshot{}, err
	}
	layout, err := store.HomeLayout(ctx)
	return featureSnapshot{ConfigVersion: miniadmin.FeatureVersion(ctx), Features: features, HomeLayout: layout}, err
}

func (s *Server) handleMiniFeatures(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	store := s.authService.MiniAdmin()
	if store == nil {
		writeMiniAdminError(w, nil)
		return
	}
	admin := isMiniAdminRequest(r)
	current, err := loadFeatureSnapshot(r.Context(), store, admin)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	result := map[string]any{"features": current.Features, "viewerRole": account.Role, "homeLayout": current.HomeLayout, "configVersion": current.ConfigVersion}
	if admin {
		versions := miniadmin.FeatureVersions()
		others := make([]featureSnapshot, 0, len(versions)-1)
		for _, version := range versions {
			if version == current.ConfigVersion {
				continue
			}
			comparison, err := loadFeatureSnapshot(miniadmin.WithFeatureVersion(r.Context(), version), store, true)
			if err != nil {
				writeMiniAdminError(w, err)
				return
			}
			others = append(others, comparison)
			// Older workbenches compare release and trial using one sibling snapshot.
			if current.ConfigVersion != "develop" && version != "develop" {
				result["otherConfig"] = comparison
			}
		}
		result["otherConfigs"] = others
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleUpdateHomeLayout(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ConfigVersion string   `json:"configVersion"`
		IDs           []string `json:"ids"`
		Revision      *int     `json:"revision"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if !validFeatureTarget(r, body.ConfigVersion) || body.Revision == nil {
		writeMiniAdminError(w, miniadmin.ErrFeatureInvalid)
		return
	}
	operator, _ := authenticatedUserFromContext(r.Context())
	layout, err := s.authService.MiniAdmin().UpdateHomeLayout(r.Context(), operator.ID, miniadmin.HomeLayout{
		IDs: body.IDs, Revision: *body.Revision,
	})
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	if layout.Revision != *body.Revision {
		s.featureEvents.notify(miniadmin.FeatureVersion(r.Context()), "home-layout")
	}
	writeJSON(w, http.StatusOK, map[string]any{"configVersion": miniadmin.FeatureVersion(r.Context()), "homeLayout": layout})
}

func publicFeatures(ctx context.Context, store *miniadmin.Store) ([]miniadmin.Feature, error) {
	features, err := store.ListFeatures(ctx)
	// Only the authenticated points wallet supplies ad configuration to eligible users.
	for i := range features {
		features[i].RewardedAd = nil
	}
	return features, err
}

func (s *Server) handleBatchFeatureSwitches(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ConfigVersion string                          `json:"configVersion"`
		Enabled       *bool                           `json:"enabled"`
		Items         []miniadmin.FeatureSwitchTarget `json:"items"`
		Undo          bool                            `json:"undo"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if !validFeatureTarget(r, body.ConfigVersion) || body.Enabled == nil {
		writeMiniAdminError(w, miniadmin.ErrFeatureInvalid)
		return
	}
	operator, _ := authenticatedUserFromContext(r.Context())
	changed, err := s.authService.MiniAdmin().SetFeatureSwitches(r.Context(), operator.ID, body.Items, *body.Enabled, body.Undo)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	if len(changed) > 0 {
		ids := make([]string, len(changed))
		for i, feature := range changed {
			ids[i] = feature.ID
		}
		s.featureEvents.notify(miniadmin.FeatureVersion(r.Context()), ids...)
	}
	writeJSON(w, http.StatusOK, map[string]any{"configVersion": miniadmin.FeatureVersion(r.Context()), "features": changed})
}

func (s *Server) handleUpdateMiniFeature(w http.ResponseWriter, r *http.Request) {
	var request struct {
		ConfigVersion     string                        `json:"configVersion"`
		RewardedAd        *miniadmin.RewardedAdSettings `json:"rewardedAd"`
		Enabled           *bool                         `json:"enabled"`
		VisiblePlacements []string                      `json:"visiblePlacements"`
		Audience          string                        `json:"audience"`
		Maintenance       *bool                         `json:"maintenance"`
		Revision          *int                          `json:"revision"`
	}
	if err := decodeJSONBody(r, &request); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if !validFeatureTarget(r, request.ConfigVersion) || request.Enabled == nil || request.Maintenance == nil || request.Revision == nil || *request.Revision < 0 {
		writeMiniAdminError(w, miniadmin.ErrFeatureInvalid)
		return
	}
	operator, _ := authenticatedUserFromContext(r.Context())
	feature, err := s.authService.MiniAdmin().UpdateFeature(r.Context(), r.PathValue("featureID"), operator.ID, *request.Revision, miniadmin.FeatureSettings{
		RewardedAd: request.RewardedAd,
		Enabled:    *request.Enabled, VisiblePlacements: request.VisiblePlacements, Audience: request.Audience, Maintenance: *request.Maintenance,
	})
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	s.featureEvents.notify(miniadmin.FeatureVersion(r.Context()), feature.ID)
	writeJSON(w, http.StatusOK, map[string]any{"configVersion": miniadmin.FeatureVersion(r.Context()), "feature": feature})
}

func (s *Server) handleMiniPublicTheme(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if s.authService.MiniAdmin() == nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"theme": miniadmin.ThemeSettings{DefaultTheme: miniadmin.ThemeDefault, Revision: 0},
		})
		return
	}
	theme, err := s.authService.MiniAdmin().GetTheme(r.Context())
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	catalog, err := s.authService.MiniAdmin().ThemeCatalog(r.Context())
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	payload := map[string]any{
		"theme":        map[string]any{"defaultTheme": theme.DefaultTheme, "revision": theme.Revision},
		"themeCatalog": catalog,
	}
	// Any member of the mini-program workbench can try themes locally.
	// Publishing still requires features.manage. Never expose the publisher here.
	if account, ok := authenticatedUserFromContext(r.Context()); ok {
		if ids, err := s.authService.MiniAdmin().Owned(r.Context(), account.ID); err == nil && len(ids) > 0 {
			payload["ownedThemeIds"] = ids
			payload["themeUserId"] = account.ID
		}
		grant, err := s.authService.MiniAdmin().GetGrant(r.Context(), account.ID)
		if err == nil && (grant.Owner || len(grant.Permissions) > 0) {
			payload["festivalAdminId"] = account.ID
		}
	}
	writeJSON(w, http.StatusOK, payload)
}

func (s *Server) handleMiniAdminTheme(w http.ResponseWriter, r *http.Request) {
	theme, err := s.authService.MiniAdmin().GetTheme(r.Context())
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"theme": theme})
}

func (s *Server) handleUpdateMiniTheme(w http.ResponseWriter, r *http.Request) {
	var request struct {
		DefaultTheme string `json:"defaultTheme"`
		Revision     *int   `json:"revision"`
	}
	if err := decodeJSONBody(r, &request); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if request.Revision == nil || *request.Revision < 0 {
		writeMiniAdminError(w, miniadmin.ErrThemeInvalid)
		return
	}
	operator, _ := authenticatedUserFromContext(r.Context())
	theme, err := s.authService.MiniAdmin().UpdateTheme(r.Context(), operator.ID, *request.Revision, request.DefaultTheme)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"theme": theme})
}

func (s *Server) handleMiniAdminFeedback(w http.ResponseWriter, r *http.Request) {
	if s.feedbackService == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "feedback_unavailable"})
		return
	}
	item, err := s.feedbackService.Get(r.Context(), r.PathValue("feedbackID"))
	if err != nil {
		s.writeFeedbackError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": s.feedbackItemResponse(item, miniAdminPrefix+"feedback")})
}

func (s *Server) allowMiniFeature(w http.ResponseWriter, r *http.Request, id string) bool {
	return s.allowMiniFeatureAt(w, r, id, "")
}

func (s *Server) allowMiniFeatureAt(w http.ResponseWriter, r *http.Request, id, placement string) bool {
	if s.authService.MiniAdmin() == nil {
		writeMiniAdminError(w, nil)
		return false
	}
	feature, err := s.authService.MiniAdmin().GetFeature(r.Context(), id)
	if err != nil {
		writeMiniAdminError(w, err)
		return false
	}
	account, _ := authenticatedUserFromContext(r.Context())
	if feature.Maintenance {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "mini_feature_maintenance"})
		return false
	}
	if !feature.Enabled || !feature.Allows(account.Role) || (placement != "" && !slices.Contains(feature.VisiblePlacements, placement)) {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "mini_feature_restricted"})
		return false
	}
	return true
}

func writeMiniAdminError(w http.ResponseWriter, err error) {
	status, code := http.StatusInternalServerError, "mini_admin_request_failed"
	switch {
	case err == nil:
		status, code = http.StatusServiceUnavailable, "mini_admin_unavailable"
	case errors.Is(err, miniadmin.ErrNotOwner), errors.Is(err, miniadmin.ErrOwnerProtected):
		status, code = http.StatusForbidden, "mini_admin_forbidden"
	case errors.Is(err, miniadmin.ErrFeatureInvalid), errors.Is(err, miniadmin.ErrPermissionInvalid), errors.Is(err, miniadmin.ErrThemeInvalid):
		status, code = http.StatusBadRequest, "invalid_mini_admin_settings"
	case errors.Is(err, miniadmin.ErrFeatureNotFound):
		status, code = http.StatusNotFound, "feature_not_found"
	case errors.Is(err, miniadmin.ErrUserNotFound), errors.Is(err, user.ErrNotFound):
		status, code = http.StatusNotFound, "user_not_found"
	case errors.Is(err, miniadmin.ErrFeatureChanged):
		status, code = http.StatusConflict, "feature_changed"
	case errors.Is(err, miniadmin.ErrThemeChanged):
		status, code = http.StatusConflict, "theme_changed"
	case errors.Is(err, miniadmin.ErrThemeConfig):
		status, code = http.StatusBadRequest, "theme_config_invalid"
	case errors.Is(err, miniadmin.ErrThemeConflict):
		status, code = http.StatusConflict, "theme_config_changed"
	}
	writeJSON(w, status, map[string]any{"error": code})
}
