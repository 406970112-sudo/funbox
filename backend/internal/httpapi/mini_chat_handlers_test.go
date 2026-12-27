package httpapi

import (
	"context"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

func TestMiniChatHTTP(t *testing.T) {
	path := filepath.Join(t.TempDir(), "chat.db")
	users, err := user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer users.Close()
	store, err := social.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	cfg := config.Config{
		Auth:     config.AuthConfig{TokenTTL: time.Hour},
		Server:   config.ServerConfig{Host: "127.0.0.1", ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second},
		Security: config.SecurityConfig{MaxRequestBodyBytes: 64 << 10, RateLimitMax: 100, RateLimitWindow: time.Minute},
	}
	authService := auth.NewService(users, []byte(strings.Repeat("s", 32)), time.Hour)
	server := NewServer(cfg, nil, nil, authService, store, nil, nil)
	ts := httptest.NewServer(server.Handler)
	defer ts.Close()
	register := func(name, number string) sessionResponse {
		return scoreRequestJSON[sessionResponse](t, ts.Client(), "POST", ts.URL+"/api/v1/auth/register", map[string]any{
			"username": number, "password": "password-123", "displayName": name, "securityQuestion": "Question?", "securityAnswer": "Answer"}, "", 201)
	}
	a, b := register("Alice", "13800138041"), register("Bob", "13800138042")
	ctx := context.Background()
	call := func(token, path string, body any, want int) map[string]any {
		t.Helper()
		method := "GET"
		if body != nil {
			method = "POST"
		}
		return scoreRequestJSON[map[string]any](t, ts.Client(), method, ts.URL+miniChatBase+path, body, token, want)
	}
	call("", "/threads", nil, 401)
	in := map[string]any{"peerId": b.User.ID, "kind": "text", "text": "一起组局", "clientId": "one"}
	call(a.AccessToken, "/messages", in, 403)
	req, err := store.CreateFriendRequest(ctx, a.User.ID, b.User.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = store.RespondToFriendRequest(ctx, req.ID, b.User.ID, true); err != nil {
		t.Fatal(err)
	}
	m := call(a.AccessToken, "/messages", in, 200)
	if m["senderId"] != a.User.ID || m["id"] != call(a.AccessToken, "/messages", in, 200)["id"] {
		t.Fatal(m)
	}
	in["text"] = "变更"
	call(a.AccessToken, "/messages", in, 409)
	in["senderId"] = b.User.ID
	call(a.AccessToken, "/messages", in, 400)
	call(a.AccessToken, "/messages", map[string]string{"kind": "room", "roomId": "fake", "invite": "bogus", "peerId": b.User.ID, "clientId": "room"}, 403)
	if call(b.AccessToken, "/threads", nil, 200)["unread"] != float64(1) {
		t.Fatal("missing unread")
	}
	search := call(b.AccessToken, "/search?q=一起", nil, 200)
	if len(search["threads"].([]any)) != 1 {
		t.Fatal(search)
	}
	call(b.AccessToken, "/messages/action", map[string]any{"action": "read", "peerId": a.User.ID, "messageId": m["id"]}, 200)
	h := call(a.AccessToken, "/messages?peerId="+b.User.ID, nil, 200)
	if h["messages"].([]any)[0].(map[string]any)["read"] != true {
		t.Fatal(h)
	}
	g := call(a.AccessToken, "/groups", map[string]any{"action": "create", "memberIds": []string{b.User.ID}, "name": "周末", "clientId": "new"}, 200)
	gid := g["id"].(string)
	call(b.AccessToken, "/messages?groupId="+gid, nil, 403)
	call(b.AccessToken, "/groups", map[string]string{"action": "join", "groupId": gid}, 200)
	call(b.AccessToken, "/groups", nil, 200)
	call(b.AccessToken, "/messages/forward", map[string]any{"peerId": a.User.ID, "toGroupId": gid, "messageIds": []any{m["id"]}, "clientId": "forward"}, 200)
	call(a.AccessToken, "/messages?groupId="+gid, nil, 200)
	admin := authService.MiniAdmin()
	f, err := admin.GetFeature(ctx, "friends")
	if err != nil {
		t.Fatal(err)
	}
	f.Maintenance = true
	f, err = admin.UpdateFeature(ctx, f.ID, a.User.ID, f.Revision, f.FeatureSettings)
	if err != nil {
		t.Fatal(err)
	}
	call(b.AccessToken, "/groups", nil, 503)
	f.Enabled = false
	f.Maintenance = false
	if _, err = admin.UpdateFeature(ctx, f.ID, a.User.ID, f.Revision, f.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	call(a.AccessToken, "/messages?groupId="+gid, nil, 403)
	call(b.AccessToken, "/groups", map[string]string{"action": "leave", "groupId": gid}, 403)
}
