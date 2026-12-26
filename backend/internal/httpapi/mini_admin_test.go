package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestMiniAdminRequiresSeparateAuthorization(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client := fixture.Server.Client()
	root := fixture.Server.URL + "/api/v1/mini-admin"
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/session", "", "", http.StatusUnauthorized)
	for _, token := range []string{fixture.AdminToken, fixture.MemberToken} {
		session := requestJSON[struct {
			Owner       bool
			Permissions []string
		}](t, client, http.MethodGet, root+"/session", "", token, http.StatusOK)
		if session.Owner || len(session.Permissions) != 0 {
			t.Fatalf("unexpected mini-program permissions: %+v", session)
		}
		requestJSON[map[string]any](t, client, http.MethodGet, root+"/users", "", token, http.StatusForbidden)
	}
}

func TestMiniAdminGrantsAreScopedAndRevocable(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client, root := fixture.Server.Client(), fixture.Server.URL+"/api/v1"
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/admin/users", "", fixture.MemberToken, http.StatusForbidden)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.MemberID, `{"permissions":[]}`, fixture.MemberToken, http.StatusForbidden)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.VIPID, `{"permissions":["users.role","feedback.manage"]}`, fixture.MemberToken, http.StatusOK)
	page := requestJSON[adminUsersTestPage](t, client, http.MethodGet, root+"/mini-admin/users?q="+fixture.AdminID, "", fixture.VIPToken, http.StatusOK)
	if page.Total != 1 || page.Users[0].ID != fixture.AdminID {
		t.Fatalf("exact search did not find account: %+v", page)
	}
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/mini-admin/grants", "", fixture.VIPToken, http.StatusForbidden)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/users/"+fixture.MemberID+"/role",
		`{"expectedRole":"normal","role":"svip","reason":"运营测试"}`, fixture.VIPToken, http.StatusOK)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.VIPID, `{"permissions":[]}`, fixture.MemberToken, http.StatusOK)
	current := requestJSON[struct{ Grant miniadmin.Grant }](t, client, http.MethodGet, root+"/mini-admin/grants/"+fixture.VIPID, "", fixture.MemberToken, http.StatusOK)
	if len(current.Grant.Permissions) != 0 {
		t.Fatalf("the revoked grant remains active: %+v", current)
	}
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/mini-admin/users", "", fixture.VIPToken, http.StatusForbidden)
	audit := requestJSON[struct{ Changes []miniadmin.GrantChange }](t, client, http.MethodGet, root+"/mini-admin/grant-changes", "", fixture.MemberToken, http.StatusOK)
	if len(audit.Changes) != 3 || audit.Changes[0].UserID != fixture.VIPID || len(audit.Changes[0].Permissions) != 0 || audit.Changes[0].OperatorID != fixture.MemberID {
		t.Fatalf("unexpected grant audit: %+v", audit)
	}
}

func TestMiniAdminFeedbackReplyIsSharedWithUserAndWeb(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client, root := fixture.Server.Client(), fixture.Server.URL+"/api/v1"
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}
	body, contentType := feedbackMultipart(t, "在牌局里确认结算之后一直显示加载中。", [][]byte{feedbackPNGBytes(t)})
	upload := performFeedbackRequest(t, fixture.Server, http.MethodPost, "/api/v1/feedback", body, fixture.VIPToken, contentType)
	defer upload.Body.Close()
	var submitted struct{ ID string }
	if upload.StatusCode != http.StatusCreated || json.NewDecoder(upload.Body).Decode(&submitted) != nil {
		t.Fatalf("feedback upload returned %d", upload.StatusCode)
	}
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/mini-admin/feedback/"+submitted.ID, "", fixture.AdminToken, http.StatusForbidden)
	detail := requestJSON[struct {
		Item struct{ Images []struct{ Path string } }
	}](t, client, http.MethodGet, root+"/mini-admin/feedback/"+submitted.ID, "", fixture.MemberToken, http.StatusOK)
	if len(detail.Item.Images) != 1 || !strings.HasPrefix(detail.Item.Images[0].Path, "/api/v1/mini-admin/feedback/") {
		t.Fatalf("feedback image path: %+v", detail.Item.Images)
	}
	for token, status := range map[string]int{fixture.MemberToken: http.StatusOK, fixture.AdminToken: http.StatusForbidden} {
		image := performFeedbackRequest(t, fixture.Server, http.MethodGet, detail.Item.Images[0].Path, nil, token, "")
		image.Body.Close()
		if image.StatusCode != status || image.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("private image returned %d with cache-control %s", image.StatusCode, image.Header.Get("Cache-Control"))
		}
	}
	reply := "结算页的加载问题已经修复，请重试。"
	requestJSON[map[string]any](t, client, http.MethodPost, root+"/mini-admin/feedback/"+submitted.ID+"/resolve",
		`{"status":"resolved","reply":"`+reply+`"}`, fixture.MemberToken, http.StatusOK)
	type responseItem struct{ Status, AdminReply string }
	ownerRead := requestJSON[struct{ Item responseItem }](t, client, http.MethodGet, root+"/feedback/"+submitted.ID, "", fixture.VIPToken, http.StatusOK)
	webRead := requestJSON[struct{ Items []responseItem }](t, client, http.MethodGet, root+"/admin/feedback", "", fixture.AdminToken, http.StatusOK)
	if ownerRead.Item.Status != "resolved" || ownerRead.Item.AdminReply != reply || len(webRead.Items) != 1 || webRead.Items[0] != ownerRead.Item {
		t.Fatalf("user response %+v, web response %+v", ownerRead, webRead)
	}
}

func TestMiniFeatureRevisionAndRoomMaintenance(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client, root := fixture.Server.Client(), fixture.Server.URL+"/api/v1"
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}
	settings := `{"enabled":false,"visiblePlacements":["home"],"audience":"all","maintenance":true,"revision":0}`
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/features/general", settings, fixture.AdminToken, http.StatusForbidden)
	feature := requestJSON[struct{ Feature miniadmin.Feature }](t, client, http.MethodPut, root+"/mini-admin/features/general", settings, fixture.MemberToken, http.StatusOK)
	if feature.Feature.Revision != 1 || !feature.Feature.Maintenance || feature.Feature.Enabled {
		t.Fatalf("unexpected feature update: %+v", feature.Feature)
	}
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/features/general", settings, fixture.MemberToken, http.StatusConflict)
	room := `{"name":"测试牌局","displayName":"测试用户","gameType":"generic","password":"666666"}`
	disabled := requestJSON[map[string]string](t, client, http.MethodPost, root+"/miniprogram/score-rooms", room, "", http.StatusServiceUnavailable)
	if disabled["error"] != "mini_feature_maintenance" {
		t.Fatalf("maintenance error: %+v", disabled)
	}
	requestJSON[map[string]any](t, client, http.MethodPost, root+"/score-rooms", room, "", http.StatusCreated)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/features/general",
		strings.Replace(strings.Replace(settings, `"maintenance":true`, `"maintenance":false`, 1), `"revision":0`, `"revision":1`, 1), fixture.MemberToken, http.StatusOK)
	requestJSON[map[string]any](t, client, http.MethodPost, root+"/miniprogram/score-rooms", room, "", http.StatusForbidden)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/features/general",
		`{"enabled":true,"visiblePlacements":["home"],"audience":"all","maintenance":false,"revision":2}`, fixture.MemberToken, http.StatusOK)
	requestJSON[map[string]any](t, client, http.MethodPost, root+"/miniprogram/score-rooms", room, "", http.StatusCreated)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/features/room-join",
		`{"enabled":true,"visiblePlacements":["score"],"audience":"all","maintenance":true,"revision":0}`, fixture.MemberToken, http.StatusOK)
	requestJSON[map[string]any](t, client, http.MethodPost, root+"/miniprogram/score-rooms/join",
		`{"code":"123456","displayName":"测试用户"}`, "", http.StatusServiceUnavailable)
}

func TestMiniAdminFeatureChangesKeepLastPublicationPerEntry(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client, root := fixture.Server.Client(), fixture.Server.URL+"/api/v1"
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}
	type entry struct {
		ID           string
		Enabled      bool
		LastChangeID int64 `json:"lastChangeId"`
	}
	publish := func(id, body string) entry {
		t.Helper()
		return requestJSON[struct{ Feature entry }](t, client, http.MethodPut,
			root+"/mini-admin/features/"+id, body, fixture.MemberToken, http.StatusOK).Feature
	}
	off := `{"enabled":false,"visiblePlacements":["home"],"audience":"all","maintenance":false,"revision":0}`
	first := publish("general", off)
	second := publish("mahjong", off)
	latest := publish("general", `{"enabled":true,"visiblePlacements":["home"],"audience":"all","maintenance":false,"revision":1}`)
	if first.LastChangeID <= 0 || second.LastChangeID <= first.LastChangeID || latest.LastChangeID <= second.LastChangeID {
		t.Fatalf("missing publication order: %+v, %+v, %+v", first, second, latest)
	}
	if unchanged := publish("mahjong", strings.Replace(off, `"revision":0`, `"revision":1`, 1)); unchanged != second {
		t.Fatalf("unchanged settings moved the entry: %+v", unchanged)
	}
	list := requestJSON[struct{ Features []entry }](t, client, http.MethodGet,
		root+"/mini-admin/features", "", fixture.MemberToken, http.StatusOK)
	var changed []entry
	for _, item := range list.Features {
		if item.LastChangeID > 0 {
			changed = append(changed, item)
		}
	}
	if len(changed) != 2 || !slices.Contains(changed, latest) || !slices.Contains(changed, second) {
		t.Fatalf("unexpected changed entries: %+v", changed)
	}
	public := requestJSON[struct{ Features []entry }](t, client, http.MethodGet,
		root+"/miniprogram/features", "", "", http.StatusOK)
	for _, item := range public.Features {
		if item.LastChangeID != 0 {
			t.Fatalf("public catalog exposed the change order: %+v", item)
		}
	}
}

func TestMiniFeatureCatalogIsPublicAndUsesExistingDefaults(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}
	for _, endpoint := range []struct{ path, token string }{
		{"/api/v1/miniprogram/features", ""},
		{"/api/v1/mini-admin/features", fixture.MemberToken},
	} {
		response := requestJSON[struct{ Features []miniadmin.Feature }](t, fixture.Server.Client(), http.MethodGet,
			fixture.Server.URL+endpoint.path, "", endpoint.token, http.StatusOK)
		foundHolidays, foundMeetups, foundPanda := false, false, false
		for _, feature := range response.Features {
			switch feature.ID {
			case "lottery":
				t.Fatalf("retired lottery entry is still listed at %s", endpoint.path)
			case "panda":
				foundPanda = true
				if feature.Name != "熊猫咚咚" || !feature.Enabled || feature.Maintenance || feature.Audience != "all" ||
					!slices.Equal(feature.Placements, []string{"home", "discover", "recent"}) ||
					!slices.Equal(feature.VisiblePlacements, feature.Placements) {
					t.Fatalf("unexpected panda settings: %+v", feature)
				}
			case "meetups":
				foundMeetups = true
				if !feature.Enabled || feature.Maintenance || feature.Audience != "all" ||
					!slices.Equal(feature.Placements, []string{"home", "discover", "recent"}) ||
					!slices.Equal(feature.VisiblePlacements, feature.Placements) {
					t.Fatalf("unexpected meetup settings: %+v", feature)
				}
			case "holidays":
				foundHolidays = true
				if !feature.Enabled || feature.Audience != "all" || len(feature.VisiblePlacements) != 3 {
					t.Fatalf("unexpected holiday settings: %+v", feature)
				}
			}
		}
		if !foundHolidays {
			t.Fatalf("holidays not found at %s", endpoint.path)
		}
		if !foundMeetups {
			t.Fatalf("meetups not found at %s", endpoint.path)
		}
		if !foundPanda {
			t.Fatalf("panda not found at %s", endpoint.path)
		}
	}
}

func TestMiniAdminSummaryAndGrantChangeDisplayNames(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client, root := fixture.Server.Client(), fixture.Server.URL+"/api/v1"
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}
	// Non-admin user is forbidden from summary.
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/mini-admin/summary", "", fixture.AdminToken, http.StatusForbidden)

	// Grant feedback-only permission to VIP.
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.VIPID, `{"permissions":["feedback.manage"]}`, fixture.MemberToken, http.StatusOK)

	// Submit one pending feedback.
	body, contentType := feedbackMultipart(t, "反馈列表想看摘要和截图标记。", nil)
	upload := performFeedbackRequest(t, fixture.Server, http.MethodPost, "/api/v1/feedback", body, fixture.VIPToken, contentType)
	upload.Body.Close()
	if upload.StatusCode != http.StatusCreated {
		t.Fatalf("feedback upload returned %d", upload.StatusCode)
	}

	// Feedback-only operator only receives feedback counters.
	scoped := requestJSON[struct {
		Summary struct {
			PendingFeedback *int `json:"pendingFeedback"`
			UsersTotal      *int `json:"usersTotal"`
			GrantsTotal     *int `json:"grantsTotal"`
		} `json:"summary"`
	}](t, client, http.MethodGet, root+"/mini-admin/summary", "", fixture.VIPToken, http.StatusOK)
	if scoped.Summary.PendingFeedback == nil || *scoped.Summary.PendingFeedback != 1 || scoped.Summary.UsersTotal != nil || scoped.Summary.GrantsTotal != nil {
		t.Fatalf("unexpected scoped summary: %+v", scoped.Summary)
	}

	// Owner receives full summary.
	full := requestJSON[struct {
		Summary struct {
			PendingFeedback *int `json:"pendingFeedback"`
			FeaturesTotal   *int `json:"featuresTotal"`
			UsersTotal      *int `json:"usersTotal"`
			GrantsTotal     *int `json:"grantsTotal"`
		} `json:"summary"`
	}](t, client, http.MethodGet, root+"/mini-admin/summary", "", fixture.MemberToken, http.StatusOK)
	if full.Summary.PendingFeedback == nil || *full.Summary.PendingFeedback != 1 || full.Summary.FeaturesTotal == nil || *full.Summary.FeaturesTotal == 0 || full.Summary.UsersTotal == nil || *full.Summary.UsersTotal < 3 || full.Summary.GrantsTotal == nil || *full.Summary.GrantsTotal < 2 {
		t.Fatalf("unexpected owner summary: %+v", full.Summary)
	}

	// Grant changes include display names alongside IDs.
	audit := requestJSON[struct {
		Changes []struct {
			UserID              string `json:"userId"`
			UserDisplayName     string `json:"userDisplayName"`
			OperatorID          string `json:"operatorId"`
			OperatorDisplayName string `json:"operatorDisplayName"`
		} `json:"changes"`
	}](t, client, http.MethodGet, root+"/mini-admin/grant-changes", "", fixture.MemberToken, http.StatusOK)
	if len(audit.Changes) == 0 || audit.Changes[0].UserDisplayName == "" || audit.Changes[0].OperatorDisplayName == "" {
		t.Fatalf("expected display names in grant changes: %+v", audit.Changes)
	}
}

func TestMiniThemeSettingsPermissionsAndRevision(t *testing.T) {
	fixture := newAdminUsersTestServer(t)
	client, root := fixture.Server.Client(), fixture.Server.URL+"/api/v1"
	if err := fixture.Store.MiniAdmin().BootstrapOwner(context.Background(), fixture.MemberID); err != nil {
		t.Fatal(err)
	}

	// Public endpoint returns default theme without auth.
	initial := requestJSON[struct {
		Theme miniadmin.ThemeSettings `json:"theme"`
	}](t, client, http.MethodGet, root+"/miniprogram/theme", "", "", http.StatusOK)
	if initial.Theme.DefaultTheme != miniadmin.ThemeDefault || initial.Theme.Revision != 0 {
		t.Fatalf("unexpected initial theme: %+v", initial.Theme)
	}

	// Admin theme routes enforce authorization & features.manage permission.
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/mini-admin/theme", "", "", http.StatusUnauthorized)
	requestJSON[map[string]any](t, client, http.MethodGet, root+"/mini-admin/theme", "", fixture.AdminToken, http.StatusForbidden)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/theme", `{"defaultTheme":"winter","revision":0}`, fixture.VIPToken, http.StatusForbidden)

	// Grant features.manage to VIP and verify invalid/valid/conflict updates.
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.VIPID, `{"permissions":["features.manage"]}`, fixture.MemberToken, http.StatusOK)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/theme", `{"defaultTheme":"neon","revision":0}`, fixture.VIPToken, http.StatusBadRequest)

	updated := requestJSON[struct {
		Theme miniadmin.ThemeSettings `json:"theme"`
	}](t, client, http.MethodPut, root+"/mini-admin/theme", `{"defaultTheme":"winter","revision":0}`, fixture.VIPToken, http.StatusOK)
	if updated.Theme.DefaultTheme != miniadmin.ThemeWinter || updated.Theme.Revision != 1 || updated.Theme.UpdatedBy != fixture.VIPID {
		t.Fatalf("unexpected updated theme: %+v", updated.Theme)
	}

	// Stale revision is rejected with 409 conflict.
	conflict := requestJSON[map[string]string](t, client, http.MethodPut, root+"/mini-admin/theme", `{"defaultTheme":"default","revision":0}`, fixture.VIPToken, http.StatusConflict)
	if conflict["error"] != "theme_changed" {
		t.Fatalf("expected theme_changed conflict, got: %+v", conflict)
	}

	// Public endpoint and admin summary reflect the saved default theme.
	publicTheme := requestJSON[struct {
		Theme miniadmin.ThemeSettings `json:"theme"`
	}](t, client, http.MethodGet, root+"/miniprogram/theme", "", "", http.StatusOK)
	if publicTheme.Theme.DefaultTheme != miniadmin.ThemeWinter || publicTheme.Theme.Revision != 1 {
		t.Fatalf("public theme did not update: %+v", publicTheme.Theme)
	}

	summary := requestJSON[struct {
		Summary struct {
			DefaultTheme string `json:"defaultTheme"`
		} `json:"summary"`
	}](t, client, http.MethodGet, root+"/mini-admin/summary", "", fixture.VIPToken, http.StatusOK)
	if summary.Summary.DefaultTheme != miniadmin.ThemeWinter {
		t.Fatalf("summary defaultTheme mismatch: %+v", summary.Summary)
	}

	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/theme", `{"defaultTheme":"new-year","revision":1}`, fixture.VIPToken, http.StatusOK)
	festive := requestJSON[struct {
		Theme miniadmin.ThemeSettings `json:"theme"`
	}](t, client, http.MethodGet, root+"/miniprogram/theme", "", "", http.StatusOK)
	if festive.Theme.DefaultTheme != miniadmin.ThemeNewYear || festive.Theme.Revision != 2 {
		t.Fatalf("unexpected new year theme: %+v", festive.Theme)
	}

	ids := []string{"new-years-day", "valentine", "lantern", "womens-day", "arbor", "qingming",
		"labour", "mothers-day", "children", "dragon-boat", "qixi", "teachers-day",
		"mid-autumn", "national-day", "double-ninth", "halloween", "christmas"}
	type viewer struct {
		Theme   miniadmin.ThemeSettings `json:"theme"`
		AdminID string                  `json:"festivalAdminId"`
	}
	for i, id := range ids {
		body, _ := json.Marshal(map[string]any{"defaultTheme": id, "revision": i + 2})
		requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/theme", string(body), fixture.VIPToken, http.StatusOK)
		view := requestJSON[viewer](t, client, http.MethodGet, root+"/miniprogram/theme", "", "", http.StatusOK)
		if view.Theme.DefaultTheme != id || view.Theme.Revision != i+3 || view.Theme.UpdatedBy != "" || view.AdminID != "" {
			t.Fatalf("unexpected public default for %s: %+v", id, view)
		}
	}
	checkViewer := func(token, want string) {
		t.Helper()
		got := requestJSON[viewer](t, client, http.MethodGet, root+"/miniprogram/theme", "", token, http.StatusOK)
		if got.AdminID != want || got.Theme.DefaultTheme != "christmas" {
			t.Fatalf("unexpected theme access: %+v", got)
		}
	}
	checkViewer(fixture.MemberToken, fixture.MemberID)
	checkViewer(fixture.AdminToken, "") // Web role alone does not grant workbench access.
	checkViewer(fixture.VIPToken, fixture.VIPID)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.VIPID, `{"permissions":["users.read"]}`, fixture.MemberToken, http.StatusOK)
	checkViewer(fixture.VIPToken, fixture.VIPID)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/theme", `{"defaultTheme":"qixi","revision":19}`, fixture.VIPToken, http.StatusForbidden)
	requestJSON[map[string]any](t, client, http.MethodPut, root+"/mini-admin/grants/"+fixture.VIPID, `{"permissions":[]}`, fixture.MemberToken, http.StatusOK)
	checkViewer(fixture.VIPToken, "")
}

func TestMiniHomeLayout(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.MemberID); err != nil {
		t.Fatal(err)
	}
	root := f.Server.URL + "/api/v1"
	type response struct {
		HomeLayout miniadmin.HomeLayout
		Features   []miniadmin.Feature
	}
	get := func(path, token string) response {
		return requestJSON[response](t, f.Server.Client(), "GET", root+path, "", token, 200)
	}
	put := func(body, token string, status int) miniadmin.HomeLayout {
		return requestJSON[response](t, f.Server.Client(), "PUT", root+"/mini-admin/home-layout", body, token, status).HomeLayout
	}
	before := get("/miniprogram/features", "")
	if !slices.Equal(before.HomeLayout.IDs, []string{"three-card", "gomoku", "xiangqi", "holidays"}) || before.HomeLayout.Revision != 0 {
		t.Fatal(before.HomeLayout)
	}
	const body = `{"ids":["holdem","zombie","gomoku","three-card"],"revision":0}`
	put(body, f.AdminToken, 403)
	put(body, "", 401)
	for _, ids := range []string{`[]`, `["three-card","three-card"]`, `["share-rewards"]`, `["mahjong"]`, `["unknown"]`, `["gomoku","holdem","zombie","xiangqi","three-card"]`} {
		put(`{"revision":0,"ids":`+ids+`}`, f.MemberToken, 400)
	}
	put(`{"ids":["zombie"]}`, f.MemberToken, 400)
	updated := put(body, f.MemberToken, 200)
	if updated.Revision != 1 || !slices.Equal(updated.IDs, []string{"holdem", "zombie", "gomoku", "three-card"}) {
		t.Fatal(updated)
	}
	put(body, f.MemberToken, 409)
	for _, v := range []response{get("/miniprogram/features", ""), get("/mini-admin/features", f.MemberToken), get("/miniprogram/page-entry/score.mahjong?contract=3&placement=home", "")} {
		if v.HomeLayout.Revision != 1 || !slices.Equal(v.HomeLayout.IDs, updated.IDs) {
			t.Fatal(v.HomeLayout)
		}
		for i, feature := range v.Features {
			prev := before.Features[i]
			if feature.Enabled != prev.Enabled || feature.Revision != prev.Revision || !slices.Equal(feature.VisiblePlacements, prev.VisiblePlacements) {
				t.Fatal(feature)
			}
		}
	}
	for i, ids := range [][]string{{"xiangqi", "party", "gift-ledger"}, {"meetups", "notebook"}, {"memes"}, {"website", "holidays"}, {"fishing"}, {"paws"}, {"panda"}} {
		input, _ := json.Marshal(miniadmin.HomeLayout{Revision: i + 1, IDs: ids})
		if got := put(string(input), f.MemberToken, 200); got.Revision != i+2 || !slices.Equal(ids, got.IDs) {
			t.Fatal(got)
		}
	}
}
