package httpapi

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
)

func TestMiniFeatureSwitches(t *testing.T) {
	f := newAdminUsersTestServer(t)
	store := f.Store.MiniAdmin()
	ctx := context.Background()
	if err := store.BootstrapOwner(ctx, f.AdminID); err != nil {
		t.Fatal(err)
	}
	root := f.Server.URL + "/api/v1/mini-admin/features"
	put := func(body, token string, status int) []miniadmin.Feature {
		t.Helper()
		return requestJSON[struct{ Features []miniadmin.Feature }](t, f.Server.Client(), "PUT", root+"/batch", body, token, status).Features
	}
	read := func() []miniadmin.Feature {
		t.Helper()
		all, err := store.ListAdminFeatures(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return all
	}
	custom := miniadmin.FeatureSettings{Enabled: true, Maintenance: true, Audience: "vip", VisiblePlacements: []string{"discover"}}
	if _, err := store.UpdateFeature(ctx, "notebook", f.AdminID, 0, custom); err != nil {
		t.Fatal(err)
	}
	before := read()
	const closeBatch = `{"enabled":false,"items":[{"id":"mahjong","revision":0},{"id":"notebook","revision":1},{"id":"holdem","revision":0}]}`
	put(closeBatch, "", 401)
	put(closeBatch, f.MemberToken, 403)
	for _, body := range []string{
		`{"items":[{"id":"mahjong","revision":0}]}`, `{"enabled":false,"items":[]}`,
		`{"enabled":false,"items":[{"id":"mahjong"}]}`, `{"enabled":false,"items":[{"id":"mahjong","revision":-1}]}`,
		`{"enabled":false,"items":[{"id":"mahjong","revision":0},{"id":"mahjong","revision":0}]}`,
		`{"enabled":true,"items":[{"id":"holdem","revision":0},{"id":"rewarded-ad","revision":0}]}`,
	} {
		put(body, f.AdminToken, 400)
	}
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(f.Server.URL, "http")+"/api/v1/miniprogram/feature-events", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetReadDeadline(time.Now().Add(4 * time.Second))
	var event featureChange
	if err := conn.ReadJSON(&event); err != nil || event.Type != "ready" {
		t.Fatalf("ready: %+v %v", event, err)
	}

	put(strings.Replace(closeBatch, "notebook", "unknown", 1), f.AdminToken, 404)
	put(strings.Replace(closeBatch, `"revision":1`, `"revision":0`, 1), f.AdminToken, 409)
	if !reflect.DeepEqual(before, read()) {
		t.Fatal("failed batch changed an entry or audit ID")
	}
	changed := put(closeBatch, f.AdminToken, 200)
	custom.Enabled = false
	if len(changed) != 2 || changed[0].ID != "mahjong" || changed[0].Revision != 1 || changed[0].Enabled || changed[0].LastChangeID == 0 ||
		changed[1].ID != "notebook" || changed[1].Revision != 2 || !reflect.DeepEqual(changed[1].FeatureSettings, custom) || changed[1].LastChangeID <= changed[0].LastChangeID {
		t.Fatalf("bad changes %+v", changed)
	}
	var wire map[string]json.RawMessage
	if err := conn.ReadJSON(&wire); err != nil || len(wire) != 2 || string(wire["type"]) != `"features-changed"` || string(wire["featureIds"]) != `["mahjong","notebook"]` {
		t.Fatalf("batch notification %+v %v", wire, err)
	}
	put(closeBatch, f.AdminToken, 409)
	const undo = `{"enabled":true,"undo":true,"items":[{"id":"mahjong","revision":1},{"id":"notebook","revision":2}]}`
	restored := put(undo, f.AdminToken, 200)
	custom.Enabled = true
	if len(restored) != 2 || !restored[0].Enabled || !reflect.DeepEqual(restored[1].FeatureSettings, custom) {
		t.Fatalf("undo: %+v", restored)
	}
	after := read()
	for i, original := range before {
		if original.ID != "mahjong" && original.ID != "notebook" && !reflect.DeepEqual(original, after[i]) {
			t.Fatal("changed unrelated entry", original.ID)
		}
	}
}

func TestMiniFeatureBatchAdAndUndoConflict(t *testing.T) {
	f := newAdminUsersTestServer(t)
	ctx := context.Background()
	store := f.Store.MiniAdmin()
	if err := store.BootstrapOwner(ctx, f.AdminID); err != nil {
		t.Fatal(err)
	}
	root := f.Server.URL + "/api/v1/mini-admin"
	requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+"/grants/"+f.MemberID, `{"permissions":["features.manage"]}`, f.AdminToken, 200)
	put := func(body, token string, status int) []miniadmin.Feature {
		t.Helper()
		return requestJSON[struct{ Features []miniadmin.Feature }](t, f.Server.Client(), "PUT", root+"/features/batch", body, token, status).Features
	}
	ad, err := store.GetFeature(ctx, miniadmin.RewardedAdID)
	if err != nil {
		t.Fatal(err)
	}
	ad.Enabled = true
	ad.RewardedAd.AdUnitID = "adunit-testing"
	if _, err = store.UpdateFeature(ctx, ad.ID, f.AdminID, 0, ad.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	const closeAd = `{"enabled":false,"items":[{"id":"rewarded-ad","revision":1}]}`
	const undoAd = `{"enabled":true,"undo":true,"items":[{"id":"rewarded-ad","revision":2}]}`
	put(closeAd, f.MemberToken, 200)
	put(strings.Replace(undoAd, `"undo":true`, `"undo":false`, 1), f.MemberToken, 400)
	put(undoAd, f.AdminToken, 409)
	result := put(undoAd, f.MemberToken, 200)
	if len(result) != 1 || !reflect.DeepEqual(result[0].FeatureSettings, ad.FeatureSettings) {
		t.Fatalf("ad was not restored: %+v", result)
	}
	closed := put(`{"enabled":false,"items":[{"id":"general","revision":0},{"id":"poker","revision":0}]}`, f.MemberToken, 200)
	settings := closed[1].FeatureSettings
	settings.Audience = "signed_in"
	if _, err := store.UpdateFeature(ctx, "poker", f.AdminID, 1, settings); err != nil {
		t.Fatal(err)
	}
	put(`{"enabled":true,"undo":true,"items":[{"id":"general","revision":1},{"id":"poker","revision":1}]}`, f.MemberToken, 409)
	all, err := store.ListAdminFeatures(ctx)
	if err != nil || slices.ContainsFunc(all, func(item miniadmin.Feature) bool { return (item.ID == "poker" || item.ID == "general") && item.Enabled }) {
		t.Fatalf("undo partially applied: %v", err)
	}
}
