package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestGomokuHTTPFeatureAndInvites(t *testing.T) {
	for _, tc := range []struct {
		game, scene string
		black       float64
	}{{"gomoku", "gmh_", 1}, {"xiangqi", "xqh_", 0}, {"junqi", "jqh_", 0}} {
		t.Run(tc.game, func(t *testing.T) {
			server, auth := battleTestServer(t)
			post := func(placement, key string, c score.GomokuCommand, status int) map[string]any {
				t.Helper()
				data, _ := json.Marshal(c)
				req, _ := http.NewRequest("POST", server.URL+"/api/v1/miniprogram/"+tc.game+"?placement="+placement, bytes.NewReader(data))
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
					if strings.EqualFold(k, "actors") || strings.EqualFold(k, "password") || strings.EqualFold(k, "hash") || strings.EqualFold(k, "armies") {
						t.Fatal(k)
					}
				}
				return v
			}
			guest := score.GomokuCommand{Action: "guest"}
			if tc.game == "junqi" {
				post("home", "", guest, 403)
				enableTestJunqi(t, auth.MiniAdmin())
			}
			post("profile", "", guest, 403)
			a := post("home", "", guest, 200)["key"].(string)
			b := post("recent", "", guest, 200)["key"].(string)
			create := score.GomokuCommand{Action: "create", Title: "对弈", Password: "1234", Name: "棋手", RequestID: "create", First: "guest"}
			if tc.game == "junqi" {
				create.Variant = "dark"
			}
			post("home", "", create, 401)
			host := post("home", a, create, 200)
			code := host["code"].(string)
			invite := host["invite"].(string)
			qr := score.GomokuCommand{Action: "qr", Code: code}
			if post("home", a, qr, 200)["inviteScene"] != tc.scene+invite {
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
			if post("home", a, start, 200)["black"] != tc.black {
				t.Fatal("wrong first move")
			}
			post("home", a, start, 409)
			sync := score.GomokuCommand{Action: "sync", Code: code, Version: 3}
			if len(post("home", a, sync, 200)) != 3 {
				t.Fatal("heartbeat")
			}
			admin := auth.MiniAdmin()
			f, err := admin.GetFeature(context.Background(), tc.game)
			if err != nil {
				t.Fatal(err)
			}
			set := func(patch miniadmin.FeatureSettings) {
				t.Helper()
				f, err = admin.UpdateFeature(context.Background(), tc.game, "owner", f.Revision, patch)
				if err != nil {
					t.Fatal(err)
				}
			}
			settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"discover"}}
			set(settings)
			post("home", a, sync, 200)
			post("recent", b, join, 403)
			settings.Maintenance = true
			set(settings)
			post("discover", b, ticket, 200)
			post("discover", b, create, 503)
			settings.Maintenance = false
			settings.Audience = "vip"
			set(settings)
			post("discover", a, sync, 403)
			settings.Enabled = false
			settings.Audience = "all"
			set(settings)
			post("discover", b, join, 403)
			version := sync.Version
			if tc.game == "junqi" {
				// Both seats can finish an existing deployment after entry closes.
				// Guest plays red. Blue's 30 cells arrive rotated by 180 degrees.
				for side, key := range []string{b, a} {
					v := post("home", key, score.GomokuCommand{Action: "sync", Code: code}, 200)
					start := v["junqi"].(map[string]any)["start"].([]any)
					names := make([]string, 30)
					for i := range names {
						at := 30 + i
						if side == 1 {
							at = 59 - at
						}
						names[i] = strings.TrimPrefix(start[at].(string), []string{"r", "b"}[side])
						if len(start[59-at].(string)) > 1 {
							t.Fatal("opponent army exposed")
						}
					}
					post("home", key, score.GomokuCommand{Action: "deploy", Code: code, Version: sync.Version, Formation: names}, 200)
					version++
				}
			}
			post("home", a, score.GomokuCommand{Action: "draw", Code: code, Version: version}, 200)
			result := post("discover", b, score.GomokuCommand{Action: "respond", Code: code, Yes: true, Version: version + 1}, 200)
			if result["phase"] != "result" || post("home", a, sync, 200)["phase"] != "result" {
				t.Fatal("entry closure blocked a draw or the result")
			}
			again := score.GomokuCommand{Action: "rematch", Code: code, Version: version + 2}
			post("home", a, again, 403)
			settings.Enabled = true
			set(settings)
			post("discover", a, again, 200)
			settings.Enabled = false
			set(settings)
			respond := score.GomokuCommand{Action: "respond", Code: code, Yes: true, Version: version + 3}
			if got := post("discover", b, respond, 403); got["error"] != "mini_feature_restricted" {
				t.Fatal("declined rematch reported a lost seat", got)
			}
			settings.Enabled = true
			settings.VisiblePlacements = []string{"home"}
			set(settings)
			post("home", b, respond, 403)
			post("discover", b, score.GomokuCommand{Action: "leave", Code: code, Version: version + 3}, 200)
		})
	}
}

func TestGomokuAdminPublicationAndAccess(t *testing.T) {
	testBoardGameAdmin(t, "gomoku", "五子棋对战")
}

func TestXiangqiAdminPublicationAndAccess(t *testing.T) {
	testBoardGameAdmin(t, "xiangqi", "中国象棋")
}

func enableTestJunqi(t *testing.T, admin *miniadmin.Store) {
	t.Helper()
	_, err := admin.UpdateFeature(context.Background(), "junqi", "owner", 0, miniadmin.FeatureSettings{
		Enabled: true, Audience: "all", VisiblePlacements: []string{"home", "discover", "recent"},
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestJunqiAdminPublicationAndAccess(t *testing.T) {
	testBoardGameAdmin(t, "junqi", "军棋对战")
}

func testBoardGameAdmin(t *testing.T, game, title string) {
	t.Helper()
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root, client := f.Server.URL+"/api/v1", f.Server.Client()
	call := func(method, url, body, token string, status int) map[string]any {
		t.Helper()
		return requestJSON[map[string]any](t, client, method, root+url, body, token, status)
	}
	feature := "/mini-admin/features/" + game
	key := "game." + game
	page := "/miniprogram/templates/" + key + "?contract=3&placement="
	features := requestJSON[struct{ Features []miniadmin.Feature }](t, client, "GET", root+"/mini-admin/features", "", f.AdminToken, 200)
	found := false
	for _, item := range features.Features {
		if item.ID == game {
			found = item.Name == title && strings.Join(item.Placements, ",") == "home,discover,recent"
		}
	}
	if !found {
		t.Fatal("missing managed entry", game)
	}
	rev := 0
	if game == "junqi" {
		page = "/miniprogram/page-entry/" + key + "?contract=3&placement="
		for _, placement := range []string{"home", "discover", "recent"} {
			if v := call("GET", page+placement, "", "", 403); v["spec"] != nil || v["error"] != "mini_feature_restricted" {
				t.Fatal("disabled template exposed", v)
			}
		}
		call("PUT", feature, `{"enabled":true,"maintenance":false,"audience":"all","visiblePlacements":["home","discover"],"revision":0}`, f.AdminToken, 200)
		rev++
		call("GET", page+"recent", "", "", 403)
		if v := call("GET", page+"discover", "", "", 200); v["access"] != "visible" {
			t.Fatal("enabled template missing", v)
		}
	}
	h := requestJSON[miniadmin.TemplateHistory](t, client, "GET", root+"/mini-admin/templates/"+key+"/revisions", "", f.AdminToken, 200)
	spec := h.Revisions[0].Spec
	spec.Blocks[0]["title"] = "周末棋局"
	draft, _ := json.Marshal(miniadmin.TemplateDraft{Base: 1, Spec: spec, Note: "更新大厅文案"})
	call("PUT", "/mini-admin/templates/"+key+"/draft", string(draft), f.AdminToken, 200)
	if call("GET", page+"home", "", "", 200)["revision"] != float64(1) {
		t.Fatal("draft is public")
	}
	call("POST", "/mini-admin/template-releases", `{"pageKey":"`+key+`","revision":2,"baseReleaseId":1}`, f.AdminToken, 200)
	updated := requestJSON[miniadmin.TemplateRevision](t, client, "GET", root+page+"home", "", "", 200)
	if updated.Revision != 2 || updated.Spec.Blocks[0]["title"] != "周末棋局" {
		t.Fatal("published text not returned")
	}
	limit := fmt.Sprintf(`{"enabled":true,"maintenance":false,"audience":"vip","visiblePlacements":["recent"],"revision":%d}`, rev)
	call("PUT", feature, limit, f.MemberToken, 403)
	call("PUT", feature, limit, f.AdminToken, 200)
	call("GET", page+"recent", "", "", 403)
	call("GET", page+"discover", "", f.VIPToken, 403)
	call("GET", page+"recent", "", f.VIPToken, 200)
	call("PUT", feature, fmt.Sprintf(`{"enabled":true,"maintenance":true,"audience":"all","visiblePlacements":["home"],"revision":%d}`, rev+1), f.AdminToken, 200)
	call("GET", page+"home", "", "", 503)
	call("PUT", feature, fmt.Sprintf(`{"enabled":false,"maintenance":false,"audience":"all","visiblePlacements":["home"],"revision":%d}`, rev+2), f.AdminToken, 200)
	call("GET", page+"home", "", f.VIPToken, 403)
}

func TestGomokuHistoryHTTP(t *testing.T) {
	server, auth := battleTestServer(t)
	ctx := context.Background()
	register := func(phone, name string) string {
		t.Helper()
		session, err := auth.Register(ctx, phone, "1", name, "问题", "答案")
		if err != nil {
			t.Fatal(err)
		}
		return session.AccessToken
	}
	a := register("13800138001", "北")
	b := register("13800138002", "南")
	base := server.URL + "/api/v1/miniprogram/gomoku"
	play := func(token string, c score.GomokuCommand) score.GomokuView {
		t.Helper()
		raw, _ := json.Marshal(c)
		return requestJSON[score.GomokuView](t, server.Client(), "POST", base+"?placement=discover", string(raw), token, 200)
	}
	host := play(a, score.GomokuCommand{Action: "create", Title: "对弈", Password: "1234", RequestID: "create", First: "guest"})
	joined := play(b, score.GomokuCommand{Action: "join", Invite: host.Invite})
	start := play(a, score.GomokuCommand{Action: "start", Code: host.Code, Version: joined.Version})
	play(a, score.GomokuCommand{Action: "resign", Code: host.Code, Version: start.Version})

	get := func(token, query string, status int) map[string]any {
		t.Helper()
		return requestJSON[map[string]any](t, server.Client(), "GET", server.URL+"/api/v1/miniprogram/game-history?"+query, "", token, status)
	}
	const profile = "placement=profile"
	get("", profile, 401)
	get(a, "placement=home", 403)
	get(b, profile+"&limit=320", 200)
	get(b, profile+"&limit=321", 400)
	get(b, profile+"&from=invalid", 400)
	data := get(b, profile+"&limit=5&offset=0", 200)
	match := data["matches"].([]any)[0].(map[string]any)
	if data["wins"] != float64(1) || match["opponent"] != "北" || match["gameType"] != "gomoku" || match["details"].(map[string]any)["black"] != true || match["reason"] != "认输" ||
		match["code"] != nil || match["invite"] != nil || match["actors"] != nil {
		t.Fatal(data)
	}
	if data := get(a, profile, 200); data["losses"] != float64(1) {
		t.Fatal(data)
	}
	admin := auth.MiniAdmin()
	if _, err := admin.UpdateFeature(ctx, "game-history", "owner", 0, miniadmin.FeatureSettings{
		Enabled: true, Maintenance: true, Audience: "all", VisiblePlacements: []string{"profile"},
	}); err != nil {
		t.Fatal(err)
	}
	get(a, profile, 503)
}

func TestBoardDuplicateAccountPhotos(t *testing.T) {
	server, _ := battleTestServer(t)
	register := func(phone string) string {
		return scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
			"username": phone, "password": "password-123", "displayName": "棋手", "securityQuestion": "Question?", "securityAnswer": "Answer",
		}, "", 201).AccessToken
	}
	a, b := register("13800138001"), register("13800138002")
	for _, game := range []string{"gomoku", "xiangqi"} {
		post := func(token string, c score.GomokuCommand) score.GomokuView {
			t.Helper()
			return scoreRequestJSON[score.GomokuView](t, server.Client(), "POST", server.URL+"/api/v1/miniprogram/"+game+"?placement=home", c, token, 200)
		}
		for _, id := range []string{"girl-beret", "panda", "upload"} {
			upload := func(token string) string {
				if id == "upload" {
					return uploadTestAvatar(t, server, token)
				}
				data, err := os.ReadFile(filepath.Join("..", "..", "..", "frontend", "assets", "avatars", id+".jpg"))
				if err != nil {
					t.Fatal(err)
				}
				return uploadAvatarBytes(t, server, token, data)
			}
			first, second := upload(a), upload(b)
			if first == second {
				t.Fatal("expected unique filenames")
			}
			create := score.GomokuCommand{Action: "create", Title: "棋局", Name: "甲", Password: "1234", First: "host", RequestID: id}
			room := post(a, create)
			joined := post(b, score.GomokuCommand{Action: "join", Invite: room.Invite, Name: "乙"})
			host, guest := joined.Members[0], joined.Members[1]
			if host.AvatarURL != first || (id != "upload" && host.AvatarPreset != id) ||
				guest.AvatarURL != "" || guest.AvatarPreset == "" || guest.AvatarPreset == id ||
				strings.HasPrefix(guest.AvatarPreset, "girl-") || strings.HasPrefix(guest.AvatarPreset, "boy-") {
				t.Fatalf("%s %s: %+v", game, id, joined.Members)
			}
			if !slices.Equal(post(a, score.GomokuCommand{Action: "sync", Code: room.Code}).Members, joined.Members) {
				t.Fatal("different seat views")
			}
			if post(b, create).Members[0].AvatarURL != second {
				t.Fatal("account avatar changed")
			}
		}
	}
}
