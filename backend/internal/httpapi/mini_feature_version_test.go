package httpapi

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
)

type miniVersionTransport struct {
	http.RoundTripper
	version string
}

func (v miniVersionTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	r := request.Clone(request.Context())
	r.Header.Set("X-Mini-Env-Version", v.version)
	return v.RoundTripper.RoundTrip(r)
}

type featureVersionResponse struct {
	ConfigVersion string
	Features      []miniadmin.Feature
	HomeLayout    miniadmin.HomeLayout
	OtherConfig   *featureVersionResponse
}

func (r featureVersionResponse) get(t *testing.T, id string) miniadmin.Feature {
	t.Helper()
	for _, f := range r.Features {
		if f.ID == id {
			return f
		}
	}
	t.Fatalf("missing feature %s", id)
	return miniadmin.Feature{}
}

func TestMiniFeatureVersions(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root := f.Server.URL + "/api/v1"
	client := func(version string) *http.Client {
		return &http.Client{Transport: miniVersionTransport{f.Server.Client().Transport, version}}
	}
	admin := root + "/mini-admin/features"
	trial := client("trial")
	// A trial runtime can manage the release configuration, and vice versa.
	getAdmin := func(suffix string) featureVersionResponse {
		t.Helper()
		return requestJSON[featureVersionResponse](t, trial, "GET", admin+suffix, "", f.AdminToken, 200)
	}
	initial := getAdmin("")
	if initial.ConfigVersion != "release" || initial.OtherConfig == nil || initial.OtherConfig.ConfigVersion != "trial" || len(initial.Features) != len(initial.OtherConfig.Features) {
		t.Fatal("missing independent admin snapshots")
	}
	const selector = "?configVersion=trial"
	const off = `{"configVersion":"trial","enabled":false,"visiblePlacements":["home"],"audience":"all","maintenance":false,"revision":0}`
	put := func(url, body, token string, status int) {
		t.Helper()
		requestJSON[map[string]any](t, client("develop"), "PUT", url, body, token, status)
	}
	put(admin+"/general"+selector, off, f.MemberToken, 403)
	for _, query := range []string{"", "?configVersion=release", "?configVersion=develop", "?configVersion=trial&configVersion=release", "?configVersion=", "?configVersion=trila"} {
		put(admin+"/general"+query, off, f.AdminToken, 400)
	}
	requestJSON[map[string]any](t, trial, "GET", admin+"?configVersion=develop", "", f.AdminToken, 400)
	put(admin+"/general"+selector, strings.Replace(off, `"configVersion":"trial",`, "", 1), f.AdminToken, 400)
	put(admin+"/general"+selector, off, f.AdminToken, 200)
	put(admin+"/general"+selector, off, f.AdminToken, 409)
	put(root+"/mini-admin/home-layout"+selector, `{"configVersion":"trial","ids":["notebook"],"revision":0}`, f.AdminToken, 200)
	snapshot := getAdmin(selector)
	if snapshot.ConfigVersion != "trial" || snapshot.get(t, "general").Enabled || snapshot.OtherConfig.ConfigVersion != "release" || !snapshot.OtherConfig.get(t, "general").Enabled || snapshot.OtherConfig.HomeLayout.Revision != 0 {
		t.Fatal("admin version mismatch")
	}
	for _, env := range []string{"trial", "release", "develop", "", "unknown"} {
		expect := "release"
		status := http.StatusCreated
		if env == "trial" {
			expect = "trial"
			status = 403
		}
		c := client(env)
		// Public entry policies, composed templates and direct business requests must agree.
		for _, url := range []string{"/miniprogram/features?configVersion=trial", "/miniprogram/page-entry/score.mahjong?contract=3&placement=home"} {
			p := requestJSON[featureVersionResponse](t, c, "GET", root+url, "", "", 200)
			if p.ConfigVersion != expect || p.OtherConfig != nil || p.get(t, "general").Enabled != (env != "trial") || p.get(t, "rewarded-ad").RewardedAd != nil || p.get(t, "general").LastChangeID != 0 {
				t.Fatalf("%q public version or redaction failed: %s", env, url)
			}
			if (p.HomeLayout.Revision == 1) != (env == "trial") {
				t.Fatalf("%q layout mismatch", env)
			}
		}
		if env == "trial" || env == "develop" {
			entryStatus := http.StatusOK
			if env == "trial" {
				entryStatus = http.StatusForbidden
			}
			for _, path := range []string{"/miniprogram/page-entry/", "/miniprogram/templates/"} {
				requestJSON[map[string]any](t, c, "GET", root+path+"score.general?contract=3&placement=home", "", "", entryStatus)
			}
			requestJSON[map[string]any](t, c, "POST", root+"/miniprogram/score-rooms", `{"name":"测试牌局","displayName":"测试用户","gameType":"generic","password":"666666"}`, "", status)
		}
	}
	summary := func(suffix string) int {
		t.Helper()
		r := requestJSON[struct {
			Summary       struct{ FeaturesDisabled int }
			ConfigVersion string
		}](t, trial, "GET", root+"/mini-admin/summary"+suffix, "", f.AdminToken, 200)
		if (r.ConfigVersion == "trial") != (suffix == selector) {
			t.Fatal("summary version")
		}
		return r.Summary.FeaturesDisabled
	}
	if summary(selector) != summary("")+1 {
		t.Fatal("incorrect disabled count")
	}
	requestJSON[map[string]any](t, trial, "PUT", admin+"/general", strings.Replace(off, `"configVersion":"trial",`, "", 1), f.AdminToken, 200)
	if getAdmin("").get(t, "general").Revision != 1 || getAdmin(selector).get(t, "general").Revision != 1 {
		t.Fatal("coupled revision counters")
	}
}

func TestMiniFeatureVersionEvents(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	connect := func(env string) *websocket.Conn {
		t.Helper()
		c, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(f.Server.URL, "http")+"/api/v1/miniprogram/feature-events", http.Header{"X-Mini-Env-Version": []string{env}})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		c.SetReadDeadline(time.Now().Add(4 * time.Second))
		var msg featureChange
		if err := c.ReadJSON(&msg); err != nil || msg.Type != "ready" {
			t.Fatalf("ready: %v %+v", err, msg)
		}
		return c
	}
	trial, dev := connect("trial"), connect("develop")
	root := f.Server.URL + "/api/v1/mini-admin/"
	put := func(url, body string) {
		t.Helper()
		requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+url, body, f.AdminToken, 200)
	}
	read := func(c *websocket.Conn, id string) {
		t.Helper()
		var msg featureChange
		if err := c.ReadJSON(&msg); err != nil || msg.FeatureID != id {
			t.Fatalf("want %s: %v %+v", id, err, msg)
		}
	}
	put("features/batch?configVersion=trial", `{"configVersion":"trial","enabled":false,"items":[{"id":"mahjong","revision":0}]}`)
	put("home-layout", `{"revision":0,"ids":["memes"]}`)
	put("features/batch?configVersion=trial", `{"configVersion":"trial","undo":true,"enabled":true,"items":[{"id":"mahjong","revision":1}]}`)
	read(trial, "mahjong")
	read(dev, "home-layout")
	read(trial, "mahjong")
}
