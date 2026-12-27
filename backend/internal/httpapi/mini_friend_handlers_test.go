package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"my-first-expo-app/backend/internal/social"
	"net/http"
	"strings"
	"testing"
)

func TestMiniFriendsEntryAndContacts(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+"/api/v1"
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	type obj = map[string]any
	call := func(token, path string, body obj, want int) obj {
		t.Helper()
		method := "GET"
		if body != nil {
			method = "POST"
		}
		return scoreRequestJSON[obj](t, c, method, root+"/miniprogram/friends"+path, body, token, want)
	}
	book := func(token string) social.MiniContacts {
		t.Helper()
		return requestJSON[social.MiniContacts](t, c, "GET", root+"/miniprogram/friends/contacts", "", token, 200)
	}
	page := func(key, pos, token string, want int) {
		t.Helper()
		data := requestJSON[obj](t, c, "GET", root+"/miniprogram/page-entry/friends."+key+"?placement="+pos+"&contract=3", "", token, want)
		if (data["spec"] != nil) != (want == 200) {
			t.Fatalf("template permission %s %d: %v", key, want, data["access"])
		}
	}
	for _, key := range []string{"index", "chat", "person", "group", "share"} {
		page(key, "profile", "", 401)
		page(key, "profile", f.MemberToken, 200)
		page(key, "home", f.MemberToken, 403)
	}
	a, b, x := f.MemberToken, f.VIPToken, f.AdminToken
	call("", "/contacts", nil, 401)
	peer := book(b).Me
	if len(peer.Code) != 6 || peer.Code != book(b).Me.Code {
		t.Fatal("unstable public code")
	}
	p := call(a, "/person?code="+peer.Code, nil, 200)
	if p["id"] != f.VIPID || p["role"] != nil || p["username"] != nil || p["code"] != nil || p["relation"] != "stranger" {
		t.Fatal(p)
	}
	action := obj{"action": "request", "peerId": f.VIPID, "greeting": "周五的球友"}
	call(a, "/contacts", action, 200)
	call(a, "/contacts", action, 409)
	pending := book(b)
	if len(pending.Incoming) != 1 || pending.Incoming[0].Greeting != "周五的球友" {
		t.Fatal(pending)
	}
	if call(b, "/summary", nil, 200)["pending"] != float64(1) {
		t.Fatal("missing pending request badge")
	}
	pending.Settings.Muted = true
	call(b, "/contacts", obj{"action": "settings", "settings": pending.Settings}, 200)
	if call(b, "/summary", nil, 200)["pending"] != float64(0) || len(book(b).Incoming) != 1 {
		t.Fatal("mute must hide the badge but retain requests")
	}
	pending.Settings.Muted = false
	call(b, "/contacts", obj{"action": "settings", "settings": pending.Settings}, 200)
	respond := obj{"action": "accept", "requestId": pending.Incoming[0].RequestID}
	call(x, "/contacts", respond, 403)
	call(a, "/contacts", respond, 403)
	call(b, "/contacts", respond, 200)
	call(a, "/contacts", obj{"action": "edit", "peerId": peer.ID, "favorite": true, "alias": "周五球友", "category": "羽毛球"}, 200)
	if v := book(a).Friends; len(v) != 1 || !v[0].Favorite || v[0].Alias != "周五球友" {
		t.Fatal(v)
	}
	if v := book(b).Friends; len(v) != 1 || v[0].Alias != "" || v[0].Category != "" || v[0].Favorite {
		t.Fatal(v)
	}
	call(a, "/contacts", obj{"action": "category", "category": "羽毛球", "newCategory": "球友"}, 200)
	call(b, "/contacts", obj{"action": "category", "category": "球友", "newCategory": ""}, 404)
	if v := book(a).Friends[0]; v.Category != "球友" || v.Alias != "周五球友" || !v.Favorite {
		t.Fatal("renaming should keep private contact details", v)
	}
	call(a, "/contacts", obj{"action": "category", "category": "球友", "newCategory": ""}, 200)
	if v := book(a).Friends[0]; v.Category != "" {
		t.Fatal(v)
	}
	call(a, "/shared?id="+peer.ID, nil, 200)
	call(x, "/shared?id="+peer.ID, nil, 403)
	pref := obj{"action": "settings", "settings": obj{"searchable": false, "requests": false, "showStatus": false, "showMutual": false, "status": "暂时不约"}}
	call(b, "/contacts", pref, 200)
	call(x, "/person?code="+peer.Code, nil, 404)
	call(x, "/contacts", action, 403)
	if p = call(a, "/person?id="+peer.ID, nil, 200); p["status"] != nil || p["alias"] != "周五球友" {
		t.Fatal(p)
	}
	call(a, "/contacts", obj{"action": "block", "peerId": peer.ID}, 200)
	call(b, "/contacts", obj{"action": "request", "peerId": f.MemberID}, 403)
	if len(book(a).Blocked) != 1 || len(book(b).Friends) != 0 {
		t.Fatal("blocked friend still visible")
	}
	call(a, "/contacts", obj{"action": "unblock", "peerId": peer.ID}, 200)
	call(b, "/contacts", obj{"action": "request", "peerId": f.MemberID}, 200)
	req := book(a).Incoming[0]
	call(b, "/contacts", obj{"action": "cancel", "requestId": req.RequestID}, 200)
	call(a, "/contacts", obj{"action": "accept", "requestId": req.RequestID}, 404)
	// Auto acceptance is opted into by the recipient. Turning off requests
	// also resets the preference instead of automatically enabling it later.
	settings := book(b).Settings
	settings.AutoAccept = true
	call(b, "/contacts", obj{"action": "settings", "settings": settings}, 200)
	if book(b).Settings.AutoAccept {
		t.Fatal("auto acceptance enabled while requests are disabled")
	}
	settings.Requests = true
	call(b, "/contacts", obj{"action": "settings", "settings": settings}, 200)
	call(a, "/contacts", action, 200)
	if v := book(b); len(v.Incoming) != 0 || len(v.Friends) != 1 || v.Friends[0].ID != f.MemberID {
		t.Fatal("new request was not auto accepted", v)
	}
	call(b, "/contacts", obj{"action": "block", "peerId": f.MemberID}, 200)
	call(a, "/contacts", action, 403)
	for i, custom := range []struct {
		settings string
		want     int
	}{
		{`"enabled":true,"audience":"vip","maintenance":false,"visiblePlacements":["profile"]`, 403},
		{`"enabled":true,"audience":"all","maintenance":false,"visiblePlacements":[]`, 403},
		{`"enabled":true,"audience":"all","maintenance":true,"visiblePlacements":["profile"]`, 503},
		{`"enabled":false,"audience":"all","maintenance":false,"visiblePlacements":["profile"]`, 403},
		{`"enabled":true,"audience":"signed_in","maintenance":false,"visiblePlacements":["profile"]`, 200},
	} {
		body := fmt.Sprintf(`{"revision":%d,%s}`, i, custom.settings)
		requestJSON[obj](t, c, "PUT", root+"/mini-admin/features/friends", body, x, 200)
		for _, path := range []string{"/contacts", "/threads", "/groups", "/summary"} {
			call(a, path, nil, custom.want)
		}
		for _, key := range []string{"index", "chat", "person", "group", "share"} {
			page(key, "profile", a, custom.want)
		}
		if i == 0 {
			call(b, "/summary", nil, 200)
		}
	}
}

func TestMiniFriendsMediaIsolation(t *testing.T) {
	f := newAdminUsersTestServer(t)
	root := f.Server.URL + "/api/v1/miniprogram/friends/media"
	data := feedbackPNGBytes(t)
	upload := func(file []byte, status int) string {
		t.Helper()
		var b bytes.Buffer
		w := multipart.NewWriter(&b)
		_ = w.WriteField("kind", "photo")
		part, err := w.CreateFormFile("file", "photo.png")
		if err != nil {
			t.Fatal(err)
		}
		_, _ = part.Write(file)
		_ = w.Close()
		req, _ := http.NewRequest("POST", root, &b)
		req.Header.Set("Authorization", "Bearer "+f.MemberToken)
		req.Header.Set("Content-Type", w.FormDataContentType())
		res, err := f.Server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var result map[string]string
		if err = json.NewDecoder(res.Body).Decode(&result); err != nil || res.StatusCode != status {
			t.Fatal(err, res.StatusCode, result)
		}
		return result["mediaId"]
	}
	upload([]byte("<html>not a photo</html>"), 400)
	id := upload(data, 200)
	if id == "" {
		t.Fatal("missing media id")
	}
	for _, tc := range []struct {
		token  string
		status int
	}{{f.MemberToken, 200}, {f.VIPToken, 403}, {"", 401}} {
		req, _ := http.NewRequest("GET", root+"/"+id, nil)
		if tc.token != "" {
			req.Header.Set("Authorization", "Bearer "+tc.token)
		}
		res, err := f.Server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != tc.status || tc.status == 200 && (!bytes.Equal(raw, data) || !strings.Contains(res.Header.Get("Cache-Control"), "no-store")) {
			t.Fatal(res.StatusCode, tc.status)
		}
	}
}
