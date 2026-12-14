package httpapi

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

func TestMeetupHTTP(t *testing.T) {
	tempDir := t.TempDir()
	databasePath := filepath.Join(tempDir, "funbox.db")
	userStore, err := user.OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = userStore.Close() })
	socialStore, err := social.OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = socialStore.Close() })
	scoreStore, err := score.OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = scoreStore.Close() })

	cfg := config.Config{
		Auth:     config.AuthConfig{TokenTTL: time.Hour},
		Server:   config.ServerConfig{Host: "127.0.0.1", ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second},
		Security: config.SecurityConfig{MaxRequestBodyBytes: 64 << 10, RateLimitMax: 100, RateLimitWindow: time.Minute},
		Storage:  config.StorageConfig{AvatarDir: filepath.Join(tempDir, "avatars"), MaxAvatarBytes: 1 << 20},
	}
	signingKey := []byte(strings.Repeat("s", 32))
	authService := auth.NewService(userStore, signingKey, time.Hour)
	scoreService := score.NewService(scoreStore, signingKey, 7*24*time.Hour)
	httpServer := NewServer(cfg, nil, nil, authService, socialStore, nil, scoreService)
	testServer := httptest.NewServer(httpServer.Handler)
	t.Cleanup(testServer.Close)

	registered := scoreRequestJSON[sessionResponse](t, testServer.Client(), http.MethodPost, testServer.URL+"/api/v1/auth/register", map[string]any{
		"username": "13800138001", "password": "password-123", "displayName": "Host",
		"securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", http.StatusCreated)
	guest := scoreRequestJSON[sessionResponse](t, testServer.Client(), "POST", testServer.URL+"/api/v1/auth/register", map[string]any{
		"username": "13800138002", "password": "password-123", "displayName": "Guest", "securityQuestion": "Question?", "securityAnswer": "Answer"}, "", 201)
	endpoint := testServer.URL + "/api/v1/miniprogram/meetups"
	call := func(action, token string, status int) score.Meetup {
		var body any
		method := "GET"
		if action != "" {
			method = "POST"
			body = map[string]any{"action": action}
		}
		return scoreRequestJSON[score.Meetup](t, testServer.Client(), method, endpoint, body, token, status)
	}
	call("", "", 401)
	created := scoreRequestJSON[score.Meetup](t, testServer.Client(), "POST", endpoint, map[string]any{
		"title": "周末打球", "kind": "sport", "place": "体育馆", "startsAt": time.Now().Add(time.Hour), "capacity": 2, "requestId": "event1", "waitlist": true}, registered.AccessToken, 201)
	if created.ID == "" || created.Members[0].Name != "Host" {
		t.Fatal(created)
	}
	endpoint += "/" + created.ID
	if m := call("", "", 200); m.SelfID != "" || m.RoomID != "" {
		t.Fatal(m)
	}
	call("join", "", 401)
	joined := call("join", guest.AccessToken, 200)
	call("start", guest.AccessToken, 403)
	start := scoreRequestJSON[score.Meetup](t, testServer.Client(), "POST", endpoint, map[string]any{
		"action": "start", "present": []string{created.SelfID, joined.SelfID}}, registered.AccessToken, 200)
	if start.RoomID == "" || call("", guest.AccessToken, 200).RoomID != start.RoomID || call("", "", 200).RoomID != "" {
		t.Fatal(start)
	}
	room := scoreRequestJSON[scoreRoomResponse](t, testServer.Client(), "GET", testServer.URL+"/api/v1/score-rooms/"+start.RoomID, nil, guest.AccessToken, 200).Room
	if room.GameType != score.GameTypeGeneric || room.Status != score.RoomActive || len(room.Participants) != 2 || room.SelfParticipantID == "" {
		t.Fatal(room)
	}
}
