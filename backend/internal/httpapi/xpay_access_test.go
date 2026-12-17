package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/roles"
	"my-first-expo-app/backend/internal/user"
)

func TestXPayRequiresLoginBeforePermissionCheck(t *testing.T) {
	mux := http.NewServeMux()
	registerMiniAdminRoutes(mux, &Server{})
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, "session"},
		{http.MethodGet, "xpay"},
		{http.MethodPut, "xpay"},
		{http.MethodPost, "xpay/generate"},
	} {
		t.Run(route.method+" "+route.path, func(t *testing.T) {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(route.method, miniAdminPrefix+route.path, nil))
			var body struct{ Error string }
			if rec.Code != http.StatusUnauthorized || json.Unmarshal(rec.Body.Bytes(), &body) != nil || body.Error != "unauthorized" {
				t.Errorf("expected 401 unauthorized, got %d %q", rec.Code, body.Error)
			}
		})
	}
}

func TestXPayWebAdminWithoutMiniGrantIsForbidden(t *testing.T) {
	store, err := user.OpenStore(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	// Exercise only the authorization middleware, using a synthetic identity
	// and an empty grant table. No login or payment client is needed.
	api := &Server{authService: auth.NewService(store, nil, 0)}
	req := httptest.NewRequest(http.MethodGet, miniAdminPrefix+"xpay", nil)
	req = req.WithContext(contextWithAuthenticatedUser(req.Context(), user.User{ID: "web-admin", Role: roles.Admin}))
	rec := httptest.NewRecorder()
	api.withMiniAdmin(miniadmin.PaymentsManage, func(http.ResponseWriter, *http.Request) {
		t.Fatal("web role alone must not allow payment access")
	})(rec, req)
	var body struct{ Error string }
	if rec.Code != http.StatusForbidden || json.Unmarshal(rec.Body.Bytes(), &body) != nil || body.Error != "mini_admin_forbidden" {
		t.Errorf("expected 403 mini_admin_forbidden, got %d %q", rec.Code, body.Error)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Error("payment authorization failures must not be cached")
	}
}
