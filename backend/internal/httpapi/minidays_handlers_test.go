package httpapi

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/minidays"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

func TestMiniDaysHTTP(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "calendar.db")
	users, err := user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer users.Close()
	socialStore, err := social.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer socialStore.Close()
	cfg := config.Config{
		Database: config.DatabaseConfig{Path: path},
		Auth:     config.AuthConfig{TokenTTL: time.Hour},
		Security: config.SecurityConfig{MaxRequestBodyBytes: 64 << 10, RateLimitMax: 100, RateLimitWindow: time.Minute},
	}
	service := auth.NewService(users, []byte(strings.Repeat("k", 32)), time.Hour)
	server := NewServer(cfg, nil, nil, service, socialStore, nil)
	defer server.Shutdown(ctx)
	ts := httptest.NewServer(server.Handler)
	defer ts.Close()
	client := ts.Client()
	url := ts.URL + "/api/v1/miniprogram/days-left"
	login := func(name string) sessionResponse {
		return requestJSON[sessionResponse](t, client, "POST", ts.URL+"/api/v1/auth/register", `{"username":"`+name+`","password":"password-123","displayName":"User","securityQuestion":"Question?","securityAnswer":"Answer"}`, "", 201)
	}
	owner, other := login("13800138001"), login("13800138002")
	type response struct {
		minidays.Snapshot
		LunarYears   []string               `json:"lunarYears"`
		Subscription daysSubscriptionStatus `json:"subscription"`
	}
	req := func(method, body string, status int) response {
		t.Helper()
		return requestJSON[response](t, client, method, url, body, owner.AccessToken, status)
	}
	requestJSON[map[string]string](t, client, "GET", url, "", "", 401)
	requestJSON[map[string]string](t, client, "GET", url+"?preview=1", "", "", 401)
	if out := req("GET", "", 200); out.Revision != 0 || out.Records == nil || out.Notices == nil || len(out.LunarYears) != 217 || out.Subscription.Mode != "once" || out.Subscription.Available {
		t.Fatal(out)
	}
	req("PUT", `{"revision":0,"owner":"mallory","records":[]}`, 400)
	req("PUT", `{"revision":0,"records":null}`, 400)
	req("PUT", `{"revision":0,"record":{"id":"r","type":"birthday","base":"1999-02-29","title":"生日"}}`, 400)
	input := `{"revision":0,"record":{"id":"r","type":"birthday","title":"妈妈生日","base":"1970-04-11","lunar":true,"known":true,"lunarKnown":true,"lunarBase":"1970-04-11","solarBase":"1970-05-11","repeat":"year","offsets":[7,0],"time":"09:15","relation":"家人","note":"保密","pinned":true}}`
	saved := req("PUT", input, 200)
	if saved.Revision != 1 || len(saved.LunarYears) != 217 || len(saved.Records) != 1 || saved.Records[0].Date == "1970-04-11" || saved.Records[0].SolarBase != "1970-05-11" {
		t.Fatal(saved)
	}
	req("PUT", input, 409)
	if out := requestJSON[response](t, client, "GET", url, "", other.AccessToken, 200); out.Revision != 0 || len(out.Records) != 0 || len(out.Notices) != 0 {
		t.Fatal(out)
	}
	card := requestJSON[map[string][]map[string]any](t, client, "GET", url+"?preview=1", "", owner.AccessToken, 200)
	if len(card) != 1 || len(card["records"]) != 1 || len(card["records"][0]) != 5 || card["records"][0]["title"] != "妈妈生日" || card["records"][0]["date"] != saved.Records[0].Date {
		t.Fatal(card)
	}
	requestJSON[json.RawMessage](t, client, "POST", url+"/read", `{"ids":[]}`, owner.AccessToken, 400)
	requestJSON[json.RawMessage](t, client, "POST", url+"/read", `{"ids":["missing"]}`, owner.AccessToken, 200)
	worker := &Server{authService: service}
	allowed := func(id string, want bool) {
		t.Helper()
		if ok, err := worker.allowDaysLeftReminder(ctx, id); err != nil || ok != want {
			t.Fatal(ok, err)
		}
	}
	allowed(owner.User.ID, true)
	allowed("missing", false)
	f := miniadmin.FeatureSettings{Enabled: true, Audience: "vip", VisiblePlacements: []string{"discover"}}
	if _, err = users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 0, f); err != nil {
		t.Fatal(err)
	}
	allowed(owner.User.ID, false)
	req("GET", "", 403)
	requestJSON[json.RawMessage](t, client, "GET", url+"?preview=1", "", owner.AccessToken, 403)
	f.Audience = "all"
	f.Maintenance = true
	if _, err = users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 1, f); err != nil {
		t.Fatal(err)
	}
	allowed(owner.User.ID, false)
	req("GET", "", 503)
	req("PUT", input, 503)
	requestJSON[json.RawMessage](t, client, "POST", url+"/read", `{"ids":["missing"]}`, owner.AccessToken, 503)
	f.Maintenance = false
	f.VisiblePlacements = []string{"recent"}
	if _, err = users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 2, f); err != nil {
		t.Fatal(err)
	}
	allowed(owner.User.ID, true)
	for _, query := range []string{"", "?placement=discover", "?placement=profile", "?preview=1&placement=recent"} {
		requestJSON[json.RawMessage](t, client, "GET", url+query, "", owner.AccessToken, 403)
	}
	requestJSON[json.RawMessage](t, client, "GET", url+"?placement=recent", "", owner.AccessToken, 200)
	requestJSON[json.RawMessage](t, client, "POST", url+"/read?placement=recent", `{"ids":["missing"]}`, owner.AccessToken, 200)
	req("PUT", input, 403)
	f.VisiblePlacements = []string{}
	if _, err = users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 3, f); err != nil {
		t.Fatal(err)
	}
	allowed(owner.User.ID, false)
	requestJSON[json.RawMessage](t, client, "GET", url+"?placement=recent", "", owner.AccessToken, 403)
}
