package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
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
	"my-first-expo-app/backend/internal/wechatminiprogram"
)

func TestDaysLeftSubscriptionHTTP(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "api.db")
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
	wx := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("saving an opt-in should never send to wechat")
	}))
	defer wx.Close()
	client, err := wechatminiprogram.NewClient(wechatminiprogram.Config{
		AppID: "app", AppSecret: "unused", BaseURL: wx.URL, Page: "pages/index/index",
	})
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{
		Database: config.DatabaseConfig{Path: path},
		Auth:     config.AuthConfig{TokenTTL: time.Hour},
		Security: config.SecurityConfig{MaxRequestBodyBytes: 64 << 10, RateLimitMax: 200, RateLimitWindow: time.Minute},
		WeChatMiniProgram: config.WeChatMiniProgramConfig{
			AppID:    "app",
			DaysLeft: config.DaysLeftTemplate{ID: "tmpl", Mode: "once", Fields: "thing1=title,date2=date"},
		},
	}
	service := auth.NewService(users, []byte(strings.Repeat("k", 32)), time.Hour, client)
	server := NewServer(cfg, nil, nil, service, socialStore, nil)
	defer server.Shutdown(ctx)
	ts := httptest.NewServer(server.Handler)
	defer ts.Close()
	url := ts.URL + "/api/v1/miniprogram/days-left"
	login := requestJSON[sessionResponse](t, ts.Client(), "POST", ts.URL+"/api/v1/auth/register", `{"username":"13800138001","password":"password-123","displayName":"User","securityQuestion":"Question?","securityAnswer":"Answer"}`, "", 201)
	type snapshot struct {
		Subscription daysSubscriptionStatus `json:"subscription"`
	}
	status := func() daysSubscriptionStatus {
		return requestJSON[snapshot](t, ts.Client(), "GET", url, "", login.AccessToken, 200).Subscription
	}
	post := func(body string, code int) daysSubscriptionStatus {
		return requestJSON[daysSubscriptionStatus](t, ts.Client(), "POST", url+"/subscription", body, login.AccessToken, code)
	}
	body := `{"templateId":"tmpl","accepted":true,"requestId":"request-1"}`
	requestJSON[map[string]string](t, ts.Client(), "POST", url+"/subscription", body, "", 401)
	if s := status(); s.Available || s.TemplateID != "" {
		t.Fatal(s)
	}
	post(body, 400)
	if _, err := users.BindWeChat(ctx, login.User.ID, "app", "recipient", ""); err != nil {
		t.Fatal(err)
	}
	if s := status(); !s.Available || s.TemplateID != "tmpl" || s.Mode != "once" || s.Remaining != 0 {
		t.Fatal(s)
	}
	post(strings.Replace(body, "tmpl", "invalid", 1), 400)
	post(strings.Replace(body, `"accepted":true,`, "", 1), 400)
	post(strings.Replace(body, "{", `{"openid":"different",`, 1), 400)
	post(body, 200)
	if s := post(body, 200); s.Remaining != 1 || s != status() {
		t.Fatal(s)
	}
	if s := post(`{"templateId":"tmpl","accepted":false,"requestId":"request-2"}`, 200); s.Remaining != 0 {
		t.Fatal(s)
	}
	if _, err := users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 0, miniadmin.FeatureSettings{
		Audience: "all", Enabled: true, VisiblePlacements: []string{"recent"},
	}); err != nil {
		t.Fatal(err)
	}
	post(body, 403)
	requestJSON[daysSubscriptionStatus](t, ts.Client(), "POST", url+"/subscription?placement=recent", body, login.AccessToken, 200)
	if _, err := users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 1, miniadmin.FeatureSettings{
		Audience: "all", Enabled: true, Maintenance: true, VisiblePlacements: []string{"discover"},
	}); err != nil {
		t.Fatal(err)
	}
	post(body, 503)
}

func TestDaysLeftSubscriptionLunarDelivery(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "calendar.db")
	users, err := user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer users.Close()
	owner, err := users.FindOrCreateWeChat(ctx, "app", "recipient", "")
	if err != nil {
		t.Fatal(err)
	}
	store, err := minidays.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	type message struct {
		Recipient string `json:"touser"`
		Page      string `json:"page"`
		Template  string `json:"template_id"`
		State     string `json:"miniprogram_state"`
		Data      map[string]struct {
			Value string `json:"value"`
		} `json:"data"`
	}
	messages := make(chan message, 10)
	wx := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/cgi-bin/stable_token" {
			io.WriteString(w, `{"access_token":"token","expires_in":7200}`)
			return
		}
		var m message
		if r.URL.Path != "/cgi-bin/message/subscribe/send" || json.NewDecoder(r.Body).Decode(&m) != nil {
			t.Error("bad request")
		}
		messages <- m
		switch len(messages) {
		case 1:
			io.WriteString(w, `{"errcode":-1}`)
		case 4:
			io.WriteString(w, `{"errcode":43101}`)
		default:
			io.WriteString(w, `{"errcode":0}`)
		}
	}))
	defer wx.Close()
	client, err := wechatminiprogram.NewClient(wechatminiprogram.Config{
		AppID: "app", AppSecret: "unused", BaseURL: wx.URL, Page: "pages/index/index",
	})
	if err != nil {
		t.Fatal(err)
	}
	template := newDaysLeftTemplate("app", config.DaysLeftTemplate{
		ID: "tmpl", Mode: "longterm", Fields: "thing01=title,date2=date,time3=remindAt,thing4=summary,number5=days",
	})
	server := &Server{miniDays: store, daysTemplate: template, authService: auth.NewService(users, []byte(strings.Repeat("k", 32)), time.Hour, client)}
	if err := store.RegisterSubscription(ctx, owner.ID, template.sub, "request-1", true); err != nil {
		t.Fatal(err)
	}
	parse := func(when string) time.Time {
		t.Helper()
		at, err := time.ParseInLocation("2006-01-02 15:04", when, time.FixedZone("UTC+8", 8*60*60))
		if err != nil {
			t.Fatal(err)
		}
		return at
	}
	var rev int64
	_, err = store.Apply(ctx, owner.ID, minidays.Change{Revision: &rev, Record: &minidays.Record{
		ID: "birthday-1", Type: "birthday", Title: "妈妈生日", Note: "不要发送", Base: "2024-02-10",
		Lunar: true, Repeat: "year", Time: "09:15", Offsets: []int{1},
	}}, parse("2025-01-01 09:00"))
	if err != nil {
		t.Fatal(err)
	}
	for _, when := range []string{"2025-01-28 09:14", "2025-01-28 09:15", "2025-01-28 09:16", "2025-01-28 09:16", "2026-02-16 09:15", "2027-02-05 09:15", "2028-01-25 09:15"} {
		if when == "2027-02-05 09:15" {
			if _, err := users.MiniAdmin().UpdateFeature(ctx, "days-left", "operator", 0, miniadmin.FeatureSettings{
				Audience: "all", Enabled: true, VisiblePlacements: []string{"recent"},
			}); err != nil {
				t.Fatal(err)
			}
		}
		if err := store.Tick(ctx, parse(when), server.allowDaysLeftReminder, server.sendDaysLeftNotice); err != nil {
			t.Fatal(err)
		}
	}
	if len(messages) != 4 {
		t.Fatalf("expected 4 attempts, got %d", len(messages))
	}
	for _, date := range []string{"2025-01-29", "2025-01-29", "2026-02-17", "2027-02-06"} {
		m := <-messages
		wantAt := parse(date+" 09:15").AddDate(0, 0, -1).Format("2006-01-02 15:04")
		wantPage := "packages/days-left/index?id=birthday-1"
		if date == "2027-02-06" {
			wantPage += "&from=recent"
		}
		if m.State != "formal" || m.Template != "tmpl" || m.Page != wantPage || m.Recipient != "recipient" ||
			len(m.Data) != 5 || m.Data["date2"].Value != date || m.Data["thing01"].Value != "妈妈生日" ||
			m.Data["time3"].Value != wantAt || m.Data["number5"].Value != "1" || m.Data["thing4"].Value != "还有1天" {
			t.Fatalf("unexpected payload for %s: %+v", date, m)
		}
	}
	if n, _, err := store.SubscriptionStatus(ctx, owner.ID, template.sub); err != nil || n != 0 {
		t.Fatalf("grant not cleared: %d, %v", n, err)
	}
	if snap, err := store.Read(ctx, owner.ID, parse("2028-01-25 09:16")); err != nil || len(snap.Notices) != 4 {
		t.Fatal("inbox missing after revocation", err)
	}
}

func TestDaysLeftSubscriptionTemplate(t *testing.T) {
	for _, fields := range []string{"", "thing1=title", "date2=date", "date2=title,thing1=date", "thing1=title,date2=date,thing1=summary", "thing1=title,date2=date,thing4=note"} {
		if newDaysLeftTemplate("app", config.DaysLeftTemplate{ID: "template", Fields: fields}) != nil {
			t.Fatal(fields)
		}
	}
	cfg := config.DaysLeftTemplate{ID: "template", Fields: "thing1=title,date2=date"}
	data := newDaysLeftTemplate("app", cfg).render(minidays.Notice{Title: "妈妈\n\x01" + strings.Repeat("生日", 12), At: "2026-12-25 09:00", Date: "2026-12-25"})
	if len([]rune(data["thing1"])) != 20 || !strings.HasPrefix(data["thing1"], "妈妈 生日") {
		t.Fatal(data)
	}
	cfg.Fields = "thing1=title,time2=eventAt"
	data = newDaysLeftTemplate("app", cfg).render(minidays.Notice{Title: "生日", At: "2026-12-22 09:00", Date: "2026-12-25"})
	if data["time2"] != "2026-12-25 09:00" {
		t.Fatal(data)
	}
	cfg.Mode = "forever"
	if newDaysLeftTemplate("app", cfg) != nil {
		t.Fatal("invalid mode")
	}
}
