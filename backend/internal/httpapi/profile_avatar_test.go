package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/user"
)

func TestProfileAvatarURLNeverUsesLegacyHTTPOrigin(t *testing.T) {
	for _, tc := range []struct{ base, want string }{
		{"http://39.107.136.182", "/avatars/old.jpg"},
		{"https://www.xwhub.cn/", "https://www.xwhub.cn/avatars/old.jpg"},
		{"", "/avatars/old.jpg"},
	} {
		s := &Server{cfg: config.Config{Server: config.ServerConfig{PublicBaseURL: tc.base}}}
		rec := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
		s.handleMe(rec, r.WithContext(contextWithAuthenticatedUser(r.Context(), user.User{AvatarFile: "old.jpg"})))
		var data map[string]authUserResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &data); err != nil || data["user"].AvatarURL != tc.want {
			t.Fatalf("base %q: got %s, want %s", tc.base, rec.Body, tc.want)
		}
	}
}

func TestProfileRecoversExistingPresetAndForgetsItOnReplacement(t *testing.T) {
	server, service := battleTestServer(t)
	client := server.Client()
	session := requestJSON[sessionResponse](t, client, "POST", server.URL+"/api/v1/auth/register",
		`{"username":"13800138001","password":"password-123","displayName":"旧用户","securityQuestion":"Question?","securityAnswer":"Answer"}`, "", 201)
	jpeg, err := os.ReadFile(filepath.Join("..", "..", "..", "frontend", "assets", "avatars", "girl-beret.jpg"))
	if err != nil {
		t.Fatal(err)
	}
	url := uploadAvatarBytes(t, server, session.AccessToken, jpeg)
	ctx := context.Background()
	assertStored := func(wantURL, wantPreset string) {
		t.Helper()
		got, err := service.GetUserByID(ctx, session.User.ID)
		if err != nil || got.AvatarPreset != wantPreset || got.AvatarFile != filepath.Base(wantURL) {
			t.Fatalf("stored file %q, preset %q, err %v", got.AvatarFile, got.AvatarPreset, err)
		}
	}
	me := func() authUserResponse {
		t.Helper()
		return requestJSON[map[string]authUserResponse](t, client, "GET", server.URL+"/api/v1/auth/me", "", session.AccessToken, 200)["user"]
	}
	assertStored(url, "girl-beret")
	// A legacy account only has an opaque filename. Clear any new metadata.
	if _, _, err := service.UpdateAvatar(ctx, session.User.ID, filepath.Base(url)); err != nil {
		t.Fatal(err)
	}
	assertStored(url, "")
	if got := me(); got.AvatarPreset != "girl-beret" || got.AvatarURL != url {
		t.Fatalf("old upload did not recover its preset: %v", got)
	}
	assertStored(url, "girl-beret")
	response, err := client.Get(server.URL + url)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil || response.StatusCode != 200 || !bytes.Equal(data, jpeg) {
		t.Fatal("the original avatar must still be available without re-upload")
	}
	login := requestJSON[sessionResponse](t, client, "POST", server.URL+"/api/v1/auth/login",
		`{"username":"13800138001","password":"password-123"}`, "", 200)
	if login.User.AvatarPreset != "girl-beret" || login.User.AvatarURL != url {
		t.Fatal("login lost preset")
	}
	photo := uploadTestAvatar(t, server, session.AccessToken)
	if err := service.RememberAvatarPreset(ctx, session.User.ID, filepath.Base(url), "girl-beret"); err != nil {
		t.Fatal(err)
	}
	assertStored(photo, "")
	if got := me(); got.AvatarPreset != "" || got.AvatarURL != photo {
		t.Fatalf("new photo retained old preset: %v", got)
	}
}
