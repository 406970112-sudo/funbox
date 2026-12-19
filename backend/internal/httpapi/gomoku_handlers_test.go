package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestGomokuHTTPFeatureAndInvites(t *testing.T) {
	server, auth := battleTestServer(t)
	post := func(placement, key string, c score.GomokuCommand, status int) map[string]any {
		t.Helper()
		data, _ := json.Marshal(c)
		req, _ := http.NewRequest("POST", server.URL+"/api/v1/miniprogram/gomoku?placement="+placement, bytes.NewReader(data))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", key)
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var v map[string]any
		if err = json.NewDecoder(res.Body).Decode(&v); err != nil || res.StatusCode != status {
			t.Fatalf("%s %d want %d: %v", c.Action, res.StatusCode, status, v)
		}
		for k := range v {
			if strings.EqualFold(k, "actors") || strings.EqualFold(k, "password") || strings.EqualFold(k, "hash") {
				t.Fatal(k)
			}
		}
		return v
	}
	guest := score.GomokuCommand{Action: "guest"}
	post("profile", "", guest, 403)
	a := post("home", "", guest, 200)["key"].(string)
	b := post("recent", "", guest, 200)["key"].(string)
	create := score.GomokuCommand{Action: "create", Title: "对弈", Password: "1234", Name: "棋手", RequestID: "create", First: "guest"}
	post("home", "", create, 401)
	host := post("home", a, create, 200)
	code := host["code"].(string)
	invite := host["invite"].(string)
	qr := score.GomokuCommand{Action: "qr", Code: code}
	if post("home", a, qr, 200)["inviteScene"] != "gmh_"+invite {
		t.Fatal("qr scene")
	}
	join := score.GomokuCommand{Action: "join", Invite: invite, Name: "好友"}
	if post("discover", b, join, 200)["me"] != float64(1) {
		t.Fatal("join")
	}
	post("home", b, qr, 403)
	ticket := score.GomokuCommand{Action: "ticket", Code: code}
	if post("recent", b, ticket, 200)["ticket"] == nil {
		t.Fatal("missing ticket")
	}
	start := score.GomokuCommand{Action: "start", Code: code, Version: 2}
	if post("home", a, start, 200)["black"] != float64(1) {
		t.Fatal("wrong first move")
	}
	post("home", a, start, 409)
	sync := score.GomokuCommand{Action: "sync", Code: code, Version: 3}
	if len(post("home", a, sync, 200)) != 3 {
		t.Fatal("heartbeat")
	}
	admin := auth.MiniAdmin()
	f, err := admin.GetFeature(context.Background(), "gomoku")
	if err != nil {
		t.Fatal(err)
	}
	set := func(patch miniadmin.FeatureSettings) {
		t.Helper()
		f, err = admin.UpdateFeature(context.Background(), "gomoku", "owner", f.Revision, patch)
		if err != nil {
			t.Fatal(err)
		}
	}
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"discover"}}
	set(settings)
	post("home", a, sync, 403)
	post("recent", b, join, 403)
	settings.Maintenance = true
	set(settings)
	post("discover", b, ticket, 503)
	settings.Maintenance = false
	settings.Audience = "vip"
	set(settings)
	post("discover", a, sync, 403)
	settings.Enabled = false
	settings.Audience = "all"
	set(settings)
	post("discover", b, join, 403)
}

func TestGomokuAdminPublicationAndAccess(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root, client := f.Server.URL+"/api/v1", f.Server.Client()
	call := func(method, url, body, token string, status int) map[string]any {
		t.Helper()
		return requestJSON[map[string]any](t, client, method, root+url, body, token, status)
	}
	const feature = "/mini-admin/features/gomoku"
	const page = "/miniprogram/templates/game.gomoku?contract=3&placement="
	features := requestJSON[struct{ Features []miniadmin.Feature }](t, client, "GET", root+"/mini-admin/features", "", f.AdminToken, 200)
	found := false
	for _, item := range features.Features {
		if item.ID == "gomoku" {
			found = item.Name == "五子棋对战" && strings.Join(item.Placements, ",") == "home,discover,recent"
		}
	}
	if !found {
		t.Fatal("missing managed gomoku entry")
	}
	h := requestJSON[miniadmin.TemplateHistory](t, client, "GET", root+"/mini-admin/templates/game.gomoku/revisions", "", f.AdminToken, 200)
	spec := h.Revisions[0].Spec
	spec.Blocks[0]["title"] = "周末棋局"
	draft, _ := json.Marshal(miniadmin.TemplateDraft{Base: 1, Spec: spec, Note: "更新大厅文案"})
	call("PUT", "/mini-admin/templates/game.gomoku/draft", string(draft), f.AdminToken, 200)
	if call("GET", page+"home", "", "", 200)["revision"] != float64(1) {
		t.Fatal("draft is public")
	}
	call("POST", "/mini-admin/template-releases", `{"pageKey":"game.gomoku","revision":2,"baseReleaseId":1}`, f.AdminToken, 200)
	updated := requestJSON[miniadmin.TemplateRevision](t, client, "GET", root+page+"home", "", "", 200)
	if updated.Revision != 2 || updated.Spec.Blocks[0]["title"] != "周末棋局" {
		t.Fatal("published text not returned")
	}
	limit := `{"enabled":true,"maintenance":false,"audience":"vip","visiblePlacements":["recent"],"revision":0}`
	call("PUT", feature, limit, f.MemberToken, 403)
	call("PUT", feature, limit, f.AdminToken, 200)
	call("GET", page+"recent", "", "", 403)
	call("GET", page+"discover", "", f.VIPToken, 403)
	call("GET", page+"recent", "", f.VIPToken, 200)
	call("PUT", feature, `{"enabled":true,"maintenance":true,"audience":"all","visiblePlacements":["home"],"revision":1}`, f.AdminToken, 200)
	call("GET", page+"home", "", "", 503)
	call("PUT", feature, `{"enabled":false,"maintenance":false,"audience":"all","visiblePlacements":["home"],"revision":2}`, f.AdminToken, 200)
	call("GET", page+"home", "", f.VIPToken, 403)
}
