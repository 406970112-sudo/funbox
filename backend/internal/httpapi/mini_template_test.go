package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestPilotTemplateLifecycle(t *testing.T) {
	f := newAdminUsersTestServer(t)
	root, c := f.Server.URL+"/api/v1", f.Server.Client()
	admin := root + "/mini-admin"
	key := "feedback.history"
	edit, approve := f.MemberToken, f.VIPToken
	history := admin + "/templates/" + key + "/revisions"
	draft := admin + "/templates/" + key + "/draft"
	releases := admin + "/template-releases"
	user := root + "/miniprogram/templates/" + key + "?contract=2&placement=profile"
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	call := func(method, url, body, token string, status int) map[string]any {
		return requestJSON[map[string]any](t, c, method, url, body, token, status)
	}
	call("GET", history, "", edit, 403)
	call("GET", user, "", "", 401)
	call("PUT", admin+"/grants/"+f.MemberID, `{"permissions":["templates.edit"]}`, f.AdminToken, 200)
	call("PUT", admin+"/grants/"+f.VIPID, `{"permissions":["templates.publish"]}`, f.AdminToken, 200)
	h := requestJSON[miniadmin.TemplateHistory](t, c, "GET", history, "", edit, 200)
	if len(h.Releases) != 1 || len(h.Revisions) != 1 || h.Revisions[0].Contract != 1 {
		t.Fatal(h)
	}
	asset := admin + "/template-assets/" + key
	call("POST", asset+"/versions", `{"data":"data:image/jpeg;base64,YWJj"}`, edit, 400)
	data := "data:image/png;base64," + base64.StdEncoding.EncodeToString(feedbackPNGBytes(t))
	id := call("POST", asset+"/versions", `{"data":"`+data+`"}`, edit, 200)["digest"].(string)
	if len(id) != 64 || call("GET", asset+"/"+id, "", approve, 200)["data"] != data {
		t.Fatal("cover did not round trip")
	}
	call("GET", admin+"/template-assets/meetups.list/"+id, "", edit, 404)
	spec := h.Revisions[0].Spec
	spec.Blocks[0]["title"] = "我的反馈记录"
	raw, _ := json.Marshal(miniadmin.TemplateDraft{Base: 1, Spec: spec, Cover: id, Note: "封面"})
	body := string(raw)
	call("PUT", draft, body, approve, 403)
	call("PUT", draft, strings.Replace(body, "feedback.openDetail", "execute.js", 1), edit, 400)
	call("PUT", draft, strings.Replace(body, id, "invalid", 1), edit, 400)
	call("PUT", draft, body, edit, 200)
	call("PUT", draft, body, edit, 409)
	if call("GET", user, "", edit, 200)["revision"] != float64(1) {
		t.Fatal("draft leaked")
	}
	publish := `{"pageKey":"feedback.history","revision":2,"baseReleaseId":1}`
	call("POST", releases, publish, edit, 403)
	call("POST", releases, publish, approve, 200)
	call("POST", releases, publish, approve, 409)
	current := call("GET", user, "", edit, 200)
	if current["revision"] != float64(2) || current["cover"].(map[string]any)["data"] != data {
		t.Fatal(current)
	}
	unchanged := call("GET", user+"&knownRevision=2", "", edit, 200)
	if unchanged["unchanged"] != true || unchanged["spec"] != nil || unchanged["cover"] != nil {
		t.Fatal(unchanged)
	}
	older := call("GET", strings.Replace(user, "contract=2", "contract=1", 1), "", edit, 200)
	if older["revision"] != float64(1) || older["cover"] != nil {
		t.Fatal("incompatible cover returned", older)
	}
	call("POST", admin+"/templates/"+key+"/restore", `{"baseRevision":2,"sourceRevision":1,"reason":"恢复"}`, edit, 200)
	if call("GET", user, "", edit, 200)["revision"] != float64(2) {
		t.Fatal("restore was automatically published")
	}
	call("POST", releases, `{"pageKey":"feedback.history","revision":3,"baseReleaseId":2}`, approve, 200)
	after := call("GET", user, "", edit, 200)
	if after["cover"] != nil || after["revision"] != float64(3) {
		t.Fatal(after)
	}
	entry := strings.Replace(user, "/templates/", "/page-entry/", 1)
	restored := call("GET", entry+"&knownRevision=2", "", edit, 200)
	if restored["access"] != "visible" || restored["revision"] != float64(3) || restored["spec"] == nil || restored["cover"] != nil {
		t.Fatal("restored layout not delivered by page entry", restored)
	}
	h = requestJSON[miniadmin.TemplateHistory](t, c, "GET", history, "", approve, 200)
	if len(h.Releases) != 3 || len(h.Revisions) != 3 || h.Revisions[0].RestoredFrom != 1 || h.Revisions[1].Cover != id || h.Releases[1].By != f.VIPID || h.Revisions[1].By != f.MemberID {
		t.Fatal(h)
	}
	call("PUT", admin+"/grants/"+f.MemberID, `{"permissions":[]}`, f.AdminToken, 200)
	call("GET", history, "", edit, 403)
}

func TestMiniPageEntry(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root := f.Server.URL + "/api/v1"
	get := func(path, token string, status int) map[string]any {
		t.Helper()
		response := requestJSON[map[string]any](t, f.Server.Client(), "GET", root+"/miniprogram/page-entry/"+path, "", token, status)
		if status != 200 && (response["error"] == nil || len(response) != 1) {
			t.Fatal("denial must not include layouts, grants, or features", response)
		}
		return response
	}
	set := func(id string, revision int, enabled, maintenance bool, position, audience string) {
		t.Helper()
		body := fmt.Sprintf(`{"enabled":%t,"visiblePlacements":["%s"],"audience":"%s","maintenance":%t,"revision":%d}`,
			enabled, position, audience, maintenance, revision)
		requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+"/mini-admin/features/"+id, body, f.AdminToken, 200)
	}
	const first = "score.mahjong?contract=3&placement=home"
	const cached = first + "&knownRevision=1"
	initial := get(first, "", 200)
	if initial["access"] != "visible" || initial["viewerRole"] != "" || initial["spec"] == nil || initial["pageKey"] != "score.mahjong" {
		t.Fatal(initial)
	}
	reused := get(cached, f.MemberToken, 200)
	if reused["access"] != "visible" || reused["unchanged"] != true || reused["spec"] != nil || reused["viewerRole"] != "normal" {
		t.Fatal(reused)
	}
	full := requestJSON[map[string]any](t, f.Server.Client(), "GET", root+"/miniprogram/features", "", f.MemberToken, 200)
	gotJSON, _ := json.Marshal(reused["features"])
	wantJSON, _ := json.Marshal(full["features"])
	if string(gotJSON) != string(wantJSON) || strings.Contains(string(gotJSON), "rewardedAd") {
		t.Fatal("expected the public feature set only", string(gotJSON))
	}
	get("unregistered?contract=3&placement=home", "", 404)
	get("score.mahjong?contract=3", "", 403)
	get(first+"&placement=discover", "", 403)
	get("score.mahjong?contract=3&placement=discover", f.MemberToken, 403)
	get("score.mahjong?contract=2&placement=home", "", 426)
	if get(first, "expired", 401)["error"] != "unauthorized" {
		t.Fatal("invalid session was treated as a guest")
	}
	set("mahjong", 0, true, false, "home", "vip")
	get(cached, f.MemberToken, 403)
	get(cached, f.VIPToken, 200)
	set("mahjong", 1, false, false, "home", "all")
	get(cached, f.VIPToken, 403)
	get("score.mahjong?contract=1&placement=home", "", 403)
	game := "game.hotstreet?contract=3&placement="
	get(game+"discover", "", 403)
	set("hotstreet", 0, true, false, "discover", "all")
	get(game+"discover", "", 200)
	get(game+"home", "", 403)
	get(game+"recent", "", 403)
	set("hotstreet", 1, true, false, "home", "vip")
	get(game+"home", f.MemberToken, 403)
	get(game+"home", f.VIPToken, 200)
	set("hotstreet", 2, true, true, "recent", "all")
	get(game+"recent&knownRevision=1", "", 503)
	set("hotstreet", 3, true, false, "recent", "all")
	get(game+"recent", "", 200)
	get(game+"direct", "", 403)
	for _, tool := range []struct{ id, key string }{
		{"fishing", "game.fishing"}, {"paws", "game.paws"}, {"panda", "game.panda"}, {"party", "tools.party"},
	} {
		id, key := tool.id, tool.key
		url := key + "?contract=3&placement="
		for _, position := range []string{"home", "discover", "recent"} {
			entry := get(url+position, "", 200)
			if entry["access"] != "visible" || entry["pageKey"] != key || entry["spec"] == nil {
				t.Fatal(entry)
			}
		}
		get(url+"profile", "", 403)
		get(url+"direct", "", 403)
		set(id, 0, true, false, "recent", "vip")
		get(url+"home", f.VIPToken, 403)
		get(url+"discover", f.VIPToken, 403)
		get(url+"recent", f.MemberToken, 403)
		get(url+"recent", f.VIPToken, 200)
		set(id, 1, true, true, "recent", "all")
		get(url+"recent&knownRevision=1", "", 503)
		set(id, 2, false, false, "recent", "all")
		get(url+"recent&knownRevision=1", "", 403)
	}
	for _, key := range []string{"days.index", "days.calendar", "days.editor", "days.detail"} {
		url := key + "?contract=3&placement="
		get(url+"discover", "", 401)
		get(url+"recent", "", 401)
		get(url+"home", f.MemberToken, 403)
		get(url+"profile", f.MemberToken, 403)
		get(url+"discover", f.MemberToken, 200)
		get(url+"recent", f.MemberToken, 200)
	}
	set("days-left", 0, true, false, "recent", "all")
	for _, key := range []string{"days.index", "days.calendar", "days.editor", "days.detail"} {
		url := key + "?contract=3&knownRevision=1&placement="
		get(url+"discover", f.MemberToken, 403)
		get(url+"recent", f.MemberToken, 200)
	}
	set("days-left", 1, true, false, "recent", "vip")
	get("days.index?contract=3&placement=discover", f.VIPToken, 403)
	get("days.detail?contract=3&placement=recent", f.MemberToken, 403)
	get("days.editor?contract=3&placement=recent", f.VIPToken, 200)
	set("days-left", 2, true, true, "recent", "all")
	get("days.calendar?contract=3&placement=recent&knownRevision=1", f.MemberToken, 503)
	set("days-left", 3, false, false, "recent", "all")
	get("days.detail?contract=3&placement=recent&knownRevision=1", f.MemberToken, 403)

	const private = "ledger.overview?placement=discover&contract=3&knownRevision=1"
	if get(private, "", 401)["error"] != "login_required" {
		t.Fatal("open private entry should allow sign in")
	}
	set("gift-ledger", 0, true, true, "discover", "signed_in")
	if get(private, "", 503)["error"] != "mini_feature_maintenance" {
		t.Fatal("maintenance takes precedence over login")
	}
	set("gift-ledger", 1, true, false, "recent", "all")
	get(private, "", 403)
	set("gift-ledger", 2, false, true, "discover", "all")
	get(private, "", 403)
	get(private, f.VIPToken, 403)
	set("room-join", 0, false, false, "home", "all")
	get("score.room?contract=3&placement=home", "", 403)
	get("score.room?contract=3&placement=room-resume", "", 200)
	get("score.room?contract=3&placement=game-history", "", 401)
	set("game-history", 0, false, false, "profile", "all")
	get("score.room?contract=3&placement=game-history", "", 403)
	const admin = "admin.workbench?contract=3&placement=admin&knownRevision=1"
	get(admin, f.MemberToken, 403)
	owner := get(admin, f.AdminToken, 200)
	if session, ok := owner["session"].(map[string]any); !ok || session["owner"] != true || session["userId"] != f.AdminID || owner["features"] != nil {
		t.Fatal(owner)
	}
	public := get("account.login?contract=3&placement=direct", "", 200)
	if public["access"] != "visible" || public["session"] != nil || public["features"] != nil {
		t.Fatal(public)
	}
}
func TestPilotTemplatePolicyAndItems(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root, c := f.Server.URL+"/api/v1", f.Server.Client()
	for _, p := range []struct{ key, feature, position string }{{"feedback.history", "feedback", "profile"}, {"meetups.list", "meetups", "discover"}} {
		page := root + "/miniprogram/templates/" + p.key
		check := func(placement, token string, status int) {
			for _, path := range []string{"", "/items"} {
				requestJSON[map[string]any](t, c, "GET", page+path+"?placement="+placement+"&contract=2&knownRevision=1", "", token, status)
			}
		}
		check(p.position, f.MemberToken, 200)
		check("score", f.MemberToken, 403)
		policy := func(revision int, enabled, maintenance bool, audience string) {
			body := fmt.Sprintf(`{"enabled":%t,"visiblePlacements":["%s"],"audience":"%s","maintenance":%t,"revision":%d}`, enabled, p.position, audience, maintenance, revision)
			requestJSON[map[string]any](t, c, "PUT", root+"/mini-admin/features/"+p.feature, body, f.AdminToken, 200)
		}
		policy(0, false, false, "all")
		check(p.position, f.MemberToken, 403)
		policy(1, true, true, "all")
		check(p.position, f.MemberToken, 503)
		policy(2, true, false, "vip")
		check(p.position, f.MemberToken, 403)
		check(p.position, f.VIPToken, 200)
		if p.feature == "meetups" {
			check("home", f.VIPToken, 403)
		}
	}
}

func TestTemplateSectionAccess(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root, c := f.Server.URL+"/api/v1", f.Server.Client()
	call := func(method, path, body, token string, status int) map[string]any {
		return requestJSON[map[string]any](t, c, method, root+path, body, token, status)
	}
	get := func(path, token string, status int) map[string]any {
		t.Helper()
		response := call("GET", "/miniprogram/templates/"+path, "", token, status)
		if status != 200 && (response["error"] == nil || len(response) != 1) {
			t.Fatal("denial must not include template content", response)
		}
		return response
	}
	get("account.login?contract=3", "", 200)
	get("account.legal?contract=2", "", 426)
	get("account.profile?contract=3", "", 401)
	get("ledger.entry?contract=3", "", 401)
	get("admin.users?contract=3", f.MemberToken, 403)
	get("admin.templates?contract=3", f.AdminToken, 200)
	call("PUT", "/mini-admin/grants/"+f.MemberID, `{"permissions":["templates.edit","templates.publish"]}`, f.AdminToken, 200)
	get("admin.templates?contract=3", f.MemberToken, 200)
	get("admin.grants?contract=3", f.MemberToken, 403)
	call("GET", "/mini-admin/templates/account.legal/revisions", "", f.MemberToken, 403)
	call("GET", "/mini-admin/templates/admin.templates/revisions", "", f.MemberToken, 403)
	call("PUT", "/mini-admin/templates/account.login/draft", "{}", f.MemberToken, 403)
	call("POST", "/mini-admin/template-releases", `{"pageKey":"admin.workbench","revision":1,"baseReleaseId":1}`, f.MemberToken, 403)
	call("POST", "/mini-admin/template-assets/account.legal/versions", "{}", f.AdminToken, 400)
	call("GET", "/mini-admin/templates/notes.home/revisions", "", f.MemberToken, 200)

	// Older clients requested "direct". Both that and an omitted placement
	// must follow the discover policy even when the revision is cached.
	const party = "tools.party?contract=3&knownRevision=1"
	const legacyParty = party + "&placement=direct"
	get(party, "", 200)
	get(legacyParty, "", 200)
	call("PUT", "/mini-admin/features/party", `{"enabled":true,"visiblePlacements":["home"],"audience":"signed_in","maintenance":false,"revision":0}`, f.AdminToken, 200)
	get(party, f.MemberToken, 403)
	get(legacyParty, f.MemberToken, 403)
	get(party+"&placement=home", "", 403)
	get(party+"&placement=home", f.MemberToken, 200)
	call("PUT", "/mini-admin/features/party", `{"enabled":true,"visiblePlacements":["discover"],"audience":"signed_in","maintenance":false,"revision":1}`, f.AdminToken, 200)
	get(legacyParty, "", 403)
	get(legacyParty, f.MemberToken, 200)
	call("PUT", "/mini-admin/features/party", `{"enabled":true,"visiblePlacements":["discover"],"audience":"all","maintenance":true,"revision":2}`, f.AdminToken, 200)
	get(party, "", 503)
	get(legacyParty, "", 503)
	call("PUT", "/mini-admin/features/party", `{"enabled":false,"visiblePlacements":["discover"],"audience":"all","maintenance":false,"revision":3}`, f.AdminToken, 200)
	get(party, f.MemberToken, 403)
	get(legacyParty, f.MemberToken, 403)

	call("PUT", "/mini-admin/features/room-join", `{"enabled":false,"visiblePlacements":["home","score"],"audience":"all","maintenance":false,"revision":0}`, f.AdminToken, 200)
	get("score.room?contract=3&placement=home&knownRevision=1", f.MemberToken, 403)
	get("score.room?contract=3&placement=general", f.MemberToken, 200)
	get("score.room?contract=3&placement=room-resume", f.MemberToken, 200)
	get("score.room?contract=3&placement=game-history", "", 401)
	get("score.room?contract=3&placement=unknown", f.MemberToken, 403)
	call("PUT", "/mini-admin/features/meetups", `{"enabled":false,"visiblePlacements":["discover"],"audience":"all","maintenance":false,"revision":0}`, f.AdminToken, 200)
	for _, key := range []string{"meetups.create", "meetups.detail", "meetups.list"} {
		get(key+"?contract=3&knownRevision=1", f.MemberToken, 403)
	}
}
