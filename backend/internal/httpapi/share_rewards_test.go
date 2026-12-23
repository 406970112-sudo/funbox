package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"my-first-expo-app/backend/internal/miniadmin"
)

func shareAuthRequest(t *testing.T, c *http.Client, url, code, body string, status int) {
	t.Helper()
	req, err := http.NewRequest("POST", url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Funbox-Share", code)
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != status {
		t.Fatalf("%s: %d", url, resp.StatusCode)
	}
}

func TestShareHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+rewardsPath
	post := func(path, token, body string, status int) map[string]any {
		return requestJSON[map[string]any](t, c, "POST", root+"/share/"+path, body, token, status)
	}
	post("code", "", "{}", 401)
	code := post("code", f.MemberToken, "{}", 200)["code"].(string)
	body := `{"code":"` + code + `"}`
	post("accept", "", body, 401)
	post("accept", f.MemberToken, body, 200)
	post("accept", f.AdminToken, body, 200)
	post("accept", f.AdminToken, body, 200)
	url := f.Server.URL + "/api/v1/auth/"
	shareAuthRequest(t, c, url+"login", code, `{"username":"13800000003","password":"wrong"}`, 401)
	shareAuthRequest(t, c, url+"login", code, `{"username":"13800000003","password":"password-123"}`, 200)
	shareAuthRequest(t, c, url+"register", code, `{"username":"13800000943","password":"password-123","displayName":"新好友","securityQuestion":"问题","securityAnswer":"答案"}`, 201)
	w := requestJSON[struct{ Wallet miniadmin.Wallet }](t, c, "GET", root, "", f.MemberToken, 200).Wallet
	if w.Balance != 120 || len(w.History) != 3 || w.History[0].Source != "share-new" || w.History[1].Source != "share-existing" {
		t.Fatalf("%+v", w)
	}
}

func TestShareTemplateAndFeaturePolicy(t *testing.T) {
	f := newAdminUsersTestServer(t)
	ctx, db := context.Background(), f.Store.MiniAdmin()
	if err := db.BootstrapOwner(ctx, f.AdminID); err != nil {
		t.Fatal(err)
	}
	api := f.Server.URL + "/api/v1"
	call := func(method, path, body, token string, status int) map[string]any {
		t.Helper()
		return requestJSON[map[string]any](t, f.Server.Client(), method, api+path, body, token, status)
	}
	const key = "account.shareRewards"
	const home = "/miniprogram/templates/" + key + "?contract=3&placement=home"
	const admin = "/mini-admin/templates/" + key
	const share = "/miniprogram/points/share/"
	call("GET", home, "", "", 200)
	call("GET", strings.Replace(home, "home", "points", 1), "", f.MemberToken, 403)
	call("PUT", "/mini-admin/grants/"+f.MemberID, `{"permissions":["templates.edit","templates.publish"]}`, f.AdminToken, 200)
	call("GET", admin+"/revisions", "", f.MemberToken, 403)
	h := requestJSON[miniadmin.TemplateHistory](t, f.Server.Client(), "GET", api+admin+"/revisions", "", f.AdminToken, 200)
	spec := h.Revisions[0].Spec
	spec.Blocks[0]["title"] = "每日可得"
	spec.Blocks[1]["title"] = "邀请好友规则"
	raw, err := json.Marshal(miniadmin.TemplateDraft{Base: 1, Spec: spec, Note: "更新邀请说明"})
	if err != nil {
		t.Fatal(err)
	}
	call("PUT", admin+"/draft", strings.Replace(string(raw), "每日可得", "超出卡片容量的标题文字", 1), f.AdminToken, 400)
	call("PUT", admin+"/draft", strings.Replace(string(raw), "openRules", "otherAction", 1), f.AdminToken, 400)
	call("PUT", admin+"/draft", string(raw), f.AdminToken, 200)
	if call("GET", home, "", "", 200)["revision"] != float64(1) {
		t.Fatal("draft visible")
	}
	ws, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(api, "http")+"/miniprogram/feature-events", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	ws.SetReadDeadline(time.Now().Add(3 * time.Second))
	var event map[string]string
	if err = ws.ReadJSON(&event); err != nil || event["type"] != "ready" {
		t.Fatal(event, err)
	}
	call("POST", "/mini-admin/template-releases", `{"pageKey":"account.shareRewards","revision":2,"baseReleaseId":1}`, f.AdminToken, 200)
	if err = ws.ReadJSON(&event); err != nil || event["type"] != "features-changed" || event["featureId"] != miniadmin.ShareRewardsID {
		t.Fatal(event, err)
	}
	live := call("GET", home, "", "", 200)
	if live["revision"] != float64(2) || !strings.Contains(fmt.Sprint(live["spec"]), "邀请好友规则") || !strings.Contains(fmt.Sprint(live["spec"]), "每日可得") {
		t.Fatal(live)
	}

	code := call("POST", share+"code", "{}", f.MemberToken, 200)["code"].(string)
	accept := func() { call("POST", share+"accept", `{"code":"`+code+`"}`, f.VIPToken, 200) }
	revision := 0
	change := func(enabled, maintenance bool, audience, positions string) {
		t.Helper()
		body := fmt.Sprintf(`{"enabled":%t,"maintenance":%t,"audience":%q,"visiblePlacements":%s,"revision":%d}`, enabled, maintenance, audience, positions, revision)
		call("PUT", "/mini-admin/features/share-rewards", body, f.AdminToken, 200)
		revision++
	}
	denied := func(status int) {
		t.Helper()
		call("GET", home, "", f.MemberToken, status)
		call("POST", share+"code", "{}", f.MemberToken, status)
		accept()
	}
	const position = `["home"]`
	change(false, false, "all", position)
	denied(403)
	shareAuthRequest(t, f.Server.Client(), api+"/auth/register", code, `{"username":"13800000944","password":"password-123","displayName":"访客","securityQuestion":"问题","securityAnswer":"答案"}`, 201)
	change(true, true, "all", position)
	denied(503)
	change(true, false, "all", "[]")
	denied(403)
	change(true, false, "vip", position)
	denied(403)
	call("GET", home, "", f.VIPToken, 200)
	vipCode := call("POST", share+"code", "{}", f.VIPToken, 200)["code"].(string)
	call("POST", share+"accept", `{"code":"`+vipCode+`"}`, f.MemberToken, 200)
	balance := func(token string) int {
		return requestJSON[struct{ Wallet miniadmin.Wallet }](t, f.Server.Client(), "GET", f.Server.URL+rewardsPath, "", token, 200).Wallet.Balance
	}
	if balance(f.MemberToken) != 0 || balance(f.VIPToken) != 10 {
		t.Fatal("eligibility must follow the inviter")
	}
	change(true, false, "signed_in", position)
	call("GET", home, "", "", 403)
	call("GET", home, "", f.MemberToken, 200)
	accept()
	change(false, false, "all", position)
	if balance(f.MemberToken) != 10 {
		t.Fatal("blocked visits consumed attribution or prior reward was removed")
	}
}
