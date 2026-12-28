package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestMiniFriendRoutesRemoved(t *testing.T) {
	f := newAdminUsersTestServer(t)
	check := func(method, path string) {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/miniprogram/"+path, nil)
		req.Header.Set("Authorization", "Bearer "+f.MemberToken)
		w := httptest.NewRecorder()
		f.Server.Config.Handler.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Errorf("%s %s returned %d, want 404", method, path, w.Code)
		}
	}
	for _, path := range []string{
		"contacts", "invitations", "coplayer", "shared", "summary", "media/old-id",
		"person", "threads", "groups", "messages", "search",
	} {
		check("GET", "friends/"+path)
	}
	for _, path := range []string{
		"contacts", "invitations", "media", "groups", "messages", "messages/action", "messages/forward",
	} {
		check("POST", "friends/"+path)
	}
	for _, page := range []string{"index", "person", "chat", "group", "share"} {
		for _, prefix := range []string{"page-entry/", "templates/"} {
			check("GET", prefix+"friends."+page+"?placement=profile&contract=3&knownRevision=1")
		}
	}
}
