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
	h = requestJSON[miniadmin.TemplateHistory](t, c, "GET", history, "", approve, 200)
	if len(h.Releases) != 3 || len(h.Revisions) != 3 || h.Revisions[0].RestoredFrom != 1 || h.Revisions[1].Cover != id || h.Releases[1].By != f.VIPID || h.Revisions[1].By != f.MemberID {
		t.Fatal(h)
	}
	call("PUT", admin+"/grants/"+f.MemberID, `{"permissions":[]}`, f.AdminToken, 200)
	call("GET", history, "", edit, 403)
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
		return call("GET", "/miniprogram/templates/"+path, "", token, status)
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
