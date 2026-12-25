package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

type battleTestCodeGenerator struct{ handlerInviteCodeGenerator }

func (battleTestCodeGenerator) GenerateBattle(_ context.Context, scene, env string) ([]byte, string, int, error) {
	return []byte(env + "/" + scene), "image/jpeg", 430, nil
}

func battleTestServer(t *testing.T) (*httptest.Server, *auth.Service) {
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
	scoreService := score.NewServiceWithOptions(scoreStore, signingKey, 7*24*time.Hour, score.ServiceOptions{
		MiniProgramCodeGenerator: battleTestCodeGenerator{},
	})
	httpServer := NewServer(cfg, nil, nil, authService, socialStore, nil, scoreService)
	testServer := httptest.NewServer(httpServer.Handler)
	t.Cleanup(func() { _ = httpServer.Shutdown(context.Background()) })
	t.Cleanup(testServer.Close)

	return testServer, authService
}

func TestBattleHTTP(t *testing.T) {
	s, authService := battleTestServer(t)
	endpoint := s.URL + "/api/v1/miniprogram/three-card?placement="
	post := func(placement, key string, c score.BattleCommand, status int) []byte {
		t.Helper()
		payload, _ := json.Marshal(c)
		req, err := http.NewRequest("POST", endpoint+placement, bytes.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", key)
		res, err := s.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var raw json.RawMessage
		if err = json.NewDecoder(res.Body).Decode(&raw); err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != status {
			t.Fatalf("%s: %d want %d: %s", c.Action, res.StatusCode, status, raw)
		}
		return raw
	}
	guest := func() string {
		var body struct{ Key string }
		if err := json.Unmarshal(post("home", "", score.BattleCommand{Action: "guest"}, 200), &body); err != nil || body.Key == "" {
			t.Fatal("missing guest key")
		}
		return body.Key
	}
	play := func(key string, c score.BattleCommand) score.BattleView {
		t.Helper()
		var v score.BattleView
		if err := json.Unmarshal(post("home", key, c, 200), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	host, b, c := guest(), guest(), guest()
	room := play(host, score.BattleCommand{Action: "create", Password: "4321", Limit: 3, Cap: 10, Name: "甲", Title: "联机", RequestID: "create1"})
	qr := score.BattleCommand{Action: "qr", Code: room.Code}
	var image score.InviteCodeResult
	if err := json.Unmarshal(post("home&envVersion=trial", host, qr, 200), &image); err != nil {
		t.Fatal(err)
	}
	scene := "h_" + room.Invite
	if len(scene) != 24 || image.InviteScene != scene || image.MediaType != "image/jpeg" ||
		image.ImageBase64 != base64.StdEncoding.EncodeToString([]byte("trial/"+scene)) {
		t.Fatalf("wrong battle code: %+v", image)
	}
	var ticket struct{ Ticket string }
	if err := json.Unmarshal(post("home", host, score.BattleCommand{Action: "ticket", Code: room.Code}, 200), &ticket); err != nil {
		t.Fatal(err)
	}
	socket := dialScoreSocket(t, s.URL, ticket.Ticket)
	post("home", b, score.BattleCommand{Action: "sync", Invite: room.Invite}, 403)
	post("home", b, score.BattleCommand{Action: "join", Invite: room.Invite, Name: "  ", RequestID: "empty"}, 400)
	post("home", b, score.BattleCommand{Action: "join", Invite: room.Invite, Name: "甲", RequestID: "taken"}, 409)
	joined := play(b, score.BattleCommand{Action: "join", Invite: room.Invite, Name: "乙", RequestID: "invite"})
	post("home", b, qr, 403)
	if joined.Version != room.Version+1 || joined.Members[1].Name != "乙" {
		t.Fatal("invalid name took a seat")
	}
	if v := play(b, score.BattleCommand{Action: "sync", Invite: room.Invite}); v.Me != 1 || v.Version != joined.Version {
		t.Fatal("guest re-entry failed")
	}
	if joined.Invite != "" || joined.Me != 1 {
		t.Fatal("guest view leaked host invitation or did not bind a seat")
	}
	_ = socket.SetReadDeadline(time.Now().Add(2 * time.Second))
	var event struct {
		Type string
		Data map[string]any
	}
	if err := socket.ReadJSON(&event); err != nil {
		t.Fatal(err)
	}
	if event.Type != "battle.updated" || len(event.Data) != 2 || event.Data["roomId"] != joined.Code || event.Data["roomVersion"] != float64(joined.Version) {
		t.Fatalf("invalid notification: %+v", event)
	}
	play(c, score.BattleCommand{Action: "join", Code: room.Code, Name: "丙", Password: "4321", RequestID: "manual"})
	post("home", host, qr, 403)
	var ready score.BattleView
	for _, key := range []string{b, c} {
		ready = play(key, score.BattleCommand{Action: "ready", Code: room.Code, Version: joined.Version, Yes: true, RequestID: "ready"})
	}
	start := play(host, score.BattleCommand{Action: "start", Code: room.Code, Version: ready.Version, RequestID: "start"})
	seen := play(host, score.BattleCommand{Action: "look", Code: room.Code, Version: start.Version, RequestID: "peek"})
	sync := score.BattleCommand{Action: "sync", Code: room.Code}
	other := play(b, sync)
	if len(start.Hand.Events) != 1 || len(seen.Hand.Events) != 2 || len(other.Hand.Events) != 2 ||
		start.Hand.Events[0].At != start.Now || seen.Hand.Events[1].At != seen.Now ||
		!reflect.DeepEqual(other.Hand.Events[0], start.Hand.Events[0]) || !reflect.DeepEqual(other.Hand.Events[1], seen.Hand.Events[1]) {
		t.Fatal("actor and subscriber must receive the same timestamped deal and look events")
	}
	if len(seen.Hand.Players[0].Cards) != 3 || !other.Hand.Players[0].Seen || len(other.Hand.Players[0].Cards) > 0 || other.Hand.Deadline != seen.Hand.Deadline {
		t.Fatal("private cards or shared clock incorrect")
	}
	post("home", "", sync, 401)
	outsider := guest()
	post("home", outsider, sync, 403)
	post("profile", host, sync, 403)
	post("home", host, score.BattleCommand{Action: "call", Code: room.Code, Version: start.Version, RequestID: "late"}, 409)
	peek := play(b, score.BattleCommand{Action: "look", Code: room.Code, Version: seen.Version, HandNo: 1, RequestID: "off-turn"})
	called := play(host, score.BattleCommand{Action: "call", Code: room.Code, Version: seen.Version, RequestID: "in-flight"})
	if len(peek.Hand.Players[1].Cards) != 3 || peek.Hand.Deadline != seen.Hand.Deadline || peek.Hand.Turn != 0 ||
		called.Hand.Events[2].Seat != 1 || !called.Hand.Players[1].Seen || called.Hand.Players[1].Cards != nil ||
		called.Hand.Players[1].Kind != "" || called.Hand.Pot != 5 {
		t.Fatal("off-turn look must keep cards private and preserve an in-flight call")
	}
	f, err := authService.MiniAdmin().UpdateFeature(context.Background(), "three-card", "operator", 0, miniadmin.FeatureSettings{Enabled: true, Maintenance: true, Audience: "all", VisiblePlacements: []string{"home"}})
	if err != nil {
		t.Fatal(err)
	}
	post("home", host, sync, 200)
	post("discover", host, sync, 200)
	post("home", host, score.BattleCommand{Action: "start", Code: room.Code}, 503)
	post("discover", outsider, score.BattleCommand{Action: "join", Invite: room.Invite}, 403)
	f, err = authService.MiniAdmin().UpdateFeature(context.Background(), "three-card", "operator", f.Revision, miniadmin.FeatureSettings{Enabled: false, Audience: "all", VisiblePlacements: []string{"home"}})
	if err != nil {
		t.Fatal(err)
	}
	post("home", outsider, sync, 403)
	post("profile", host, sync, 403)
	post("home", "", sync, 401)
	post("home", host, score.BattleCommand{Action: "create"}, 403)
	if got := play(host, sync); got.Hand == nil || got.Version != called.Version {
		t.Fatal("closing the entry changed a live hand")
	}
	fold := score.BattleCommand{Action: "fold", Code: room.Code, RequestID: "fold", Version: called.Version}
	fold.Version = play(c, fold).Version
	done := play(b, fold)
	if len(done.Records) != 1 {
		t.Fatal("players could not finish the current hand")
	}
	post("home", host, score.BattleCommand{Action: "rematch", Code: room.Code, RequestID: "again", Version: done.Version}, 403)
	// A request sent before the switch may already be awaiting votes. The
	// host must still be able to settle without anyone losing their seat.
	f.Enabled = true
	f, err = authService.MiniAdmin().UpdateFeature(context.Background(), "three-card", "operator", f.Revision, f.FeatureSettings)
	if err != nil {
		t.Fatal(err)
	}
	play(host, score.BattleCommand{Action: "rematch", Code: room.Code, RequestID: "vote", Version: done.Version})
	f.VisiblePlacements = []string{"discover"}
	if _, err = authService.MiniAdmin().UpdateFeature(context.Background(), "three-card", "operator", f.Revision, f.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	done = play(host, sync)
	if done.Continue != nil || done.Hand == nil || done.Hand.Number != 1 || len(done.Members) != 3 {
		t.Fatal("pending rematch did not return to the completed hand")
	}
	play(host, score.BattleCommand{Action: "settle", Code: room.Code, RequestID: "end", Cents: 100, Version: done.Version})
	if got := play(b, sync); got.Final == nil || len(got.Final.Rows) != 3 {
		t.Fatal("closing the entry hid the final statement")
	}
}

func TestBattleSignedInRoom(t *testing.T) {
	server, authService := battleTestServer(t)
	_, err := authService.MiniAdmin().UpdateFeature(context.Background(), "three-card", "operator", 0, miniadmin.FeatureSettings{
		Enabled: true, Audience: "signed_in", VisiblePlacements: []string{"recent"},
	})
	if err != nil {
		t.Fatal(err)
	}
	registered := scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
		"username": "13800138001", "password": "password-123", "displayName": "Host", "securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
	if _, _, err := authService.UpdateAvatar(context.Background(), registered.User.ID, "host.jpg"); err != nil {
		t.Fatal(err)
	}
	endpoint := server.URL + "/api/v1/miniprogram/three-card?placement=recent"
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", endpoint, score.BattleCommand{Action: "guest"}, "", 403)
	cmd := score.BattleCommand{Action: "create", Title: "好友房", Name: "房主", Password: "3256", Cap: 10, Limit: 6, RequestID: "create"}
	host := scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, cmd, registered.AccessToken, 200)
	sync := score.BattleCommand{Action: "sync", Code: host.Code, Version: host.Version}
	pulse := scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, sync, registered.AccessToken, 200)
	if pulse.Members != nil || pulse.Code != host.Code || pulse.Now < host.Now || pulse.Version != host.Version {
		t.Fatalf("unchanged snapshot: %+v", pulse)
	}
	sync.Version = 0
	restored := scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, sync, registered.AccessToken, 200)
	if len(restored.Members) != 1 || restored.Invite != host.Invite || restored.Invite == "" {
		t.Fatal("host identity lost")
	}
	const nickname = "我的账号名称超过六个字"
	user := scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
		"username": "13800138002", "password": "password-123", "displayName": nickname, "securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
	if _, _, err := authService.UpdateAvatar(context.Background(), user.User.ID, "guest.png"); err != nil {
		t.Fatal(err)
	}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", endpoint, map[string]string{
		"action": "join", "invite": host.Invite, "requestId": "spoof", "avatarUrl": "https://example.com/other.png",
	}, user.AccessToken, 400)
	joined := scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, score.BattleCommand{Action: "join", Invite: host.Invite, RequestID: "join"}, user.AccessToken, 200)
	if joined.Me != 1 || joined.Members[1].Name != nickname {
		t.Fatal("account display name not used in full")
	}
	if joined.Members[0].AvatarURL != "/avatars/host.jpg" || joined.Members[1].AvatarURL != "/avatars/guest.png" {
		t.Fatalf("missing account avatars: %+v", joined.Members)
	}
	restored = scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, sync, registered.AccessToken, 200)
	if restored.Members[0] != joined.Members[0] || restored.Members[1] != joined.Members[1] {
		t.Fatal("host and guest disagree on seat profiles")
	}
	noPhoto := scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
		"username": "13800138003", "password": "password-123", "displayName": "新人", "securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
	join := score.BattleCommand{Action: "join", Invite: host.Invite, RequestID: "first"}
	first := scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, join, noPhoto.AccessToken, 200)
	join.RequestID = "rejoin"
	again := scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, join, noPhoto.AccessToken, 200)
	seat := first.Members[first.Me]
	if seat.AvatarURL != "" || seat.AvatarPreset == "" || again.Members[again.Me] != seat {
		t.Fatalf("missing or unstable random avatar: %+v", seat)
	}
}

func TestSichuanEntryClosureKeepsActiveSeats(t *testing.T) {
	server, users := battleTestServer(t)
	ctx := context.Background()
	admin := users.MiniAdmin()
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}}
	f, err := admin.UpdateFeature(ctx, "sichuan", "operator", 0, settings)
	if err != nil {
		t.Fatal(err)
	}
	endpoint := server.URL + "/api/v1/miniprogram/sichuan?placement=home"
	play := func(token string, cmd score.BattleCommand) score.BattleView {
		t.Helper()
		return scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, cmd, token, 200)
	}
	var room score.BattleView
	var host, invite string
	for i, phone := range []string{"13800138001", "13800138002", "13800138003", "13800138004"} {
		user, err := users.Register(ctx, phone, "1", phone[len(phone)-2:], "问题", "答案")
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			host = user.AccessToken
			room = play(host, score.BattleCommand{Action: "create", Password: "1234", Title: "茶馆", Rules: &score.SichuanRules{Base: 1, Cap: 1}, RequestID: "create"})
			invite = room.Invite
			continue
		}
		room = play(user.AccessToken, score.BattleCommand{Action: "join", Invite: invite, RequestID: "join"})
		room = play(user.AccessToken, score.BattleCommand{Action: "ready", Code: room.Code, Version: room.Version, RequestID: "ready", Yes: true})
	}
	room = play(host, score.BattleCommand{Action: "start", Code: room.Code, Version: room.Version, RequestID: "deal"})
	settings.Enabled = false
	if _, err := admin.UpdateFeature(ctx, "sichuan", "operator", f.Revision, settings); err != nil {
		t.Fatal(err)
	}
	auto := play(host, score.BattleCommand{Action: "auto", Code: room.Code, Version: room.Version, RequestID: "auto", Yes: true, HandNo: 1})
	if got := play(host, score.BattleCommand{Action: "sync", Code: room.Code}); got.Version != auto.Version || got.Table == nil {
		t.Fatal("cannot continue the Mahjong hand")
	}
}

func TestBattleHostSeesAccountAvatars(t *testing.T) {
	server, _ := battleTestServer(t)
	register := func(phone, name string) string {
		t.Helper()
		return scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
			"username": phone, "password": "password-123", "displayName": name, "securityQuestion": "Question?", "securityAnswer": "Answer",
		}, "", 201).AccessToken
	}
	host, b, c := register("13800138001", "甲"), register("13800138002", "乙"), register("13800138003", "丙")
	post := func(token string, cmd score.BattleCommand) score.BattleView {
		t.Helper()
		return scoreRequestJSON[score.BattleView](t, server.Client(), "POST", server.URL+"/api/v1/miniprogram/three-card?placement=home", cmd, token, 200)
	}
	preset := func(token, id string) string {
		t.Helper()
		jpeg, err := os.ReadFile(filepath.Join("..", "..", "..", "frontend", "assets", "avatars", id+".jpg"))
		if err != nil {
			t.Fatal(err)
		}
		return uploadAvatarBytes(t, server, token, jpeg)
	}

	selected := preset(b, "girl-beret")
	room := post(host, score.BattleCommand{Action: "create", Title: "好友房", Password: "3256", Cap: 10, Limit: 3, RequestID: "create"})
	post(b, score.BattleCommand{Action: "join", Invite: room.Invite, RequestID: "join"})
	post(c, score.BattleCommand{Action: "join", Code: room.Code, Password: "3256", RequestID: "join"})
	sync := func() score.BattleView {
		return post(host, score.BattleCommand{Action: "sync", Code: room.Code, Version: room.Version})
	}
	room = sync()
	if len(room.Members) != 3 || room.Members[1].AvatarURL != selected || room.Members[1].AvatarPreset != "girl-beret" {
		t.Errorf("host missing player's selected preset: %+v", room.Members)
	}
	// The player can save an avatar while the host stays in the lobby.
	url := preset(c, "boy-cap")
	updated := sync()
	if len(updated.Members) != 3 || updated.Members[2].AvatarURL != url || updated.Members[2].AvatarPreset != "boy-cap" ||
		updated.Version != room.Version+1 || updated.IdleUntil != room.IdleUntil {
		t.Fatalf("host did not get the new avatar on sync: %+v", updated)
	}
	room = updated
	if pulse := sync(); pulse.Members != nil || pulse.Version != room.Version {
		t.Fatal("unchanged avatar invalidated the room")
	}
	for _, token := range []string{b, c} {
		room = post(token, score.BattleCommand{Action: "ready", Code: room.Code, Version: room.Version, Yes: true, RequestID: "ready"})
	}
	room = post(host, score.BattleCommand{Action: "start", Code: room.Code, Version: room.Version, RequestID: "start"})
	photo := uploadTestAvatar(t, server, b)
	rejoined := post(b, score.BattleCommand{Action: "join", Invite: room.Invite, RequestID: "return"})
	view := sync()
	if rejoined.Me != 1 || view.Hand == nil || view.Hand.Players[1].AvatarURL != photo || view.Hand.Players[1].AvatarPreset != "" ||
		view.Hand.Players[1].BattleSeat != view.Members[1] || view.Members[1] != rejoined.Members[1] || view.Hand.Deadline != room.Hand.Deadline {
		t.Fatalf("replaced photo not reflected on host's table: %+v", view)
	}
}
