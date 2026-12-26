package httpapi

import (
	"bytes"
	"context"
	"crypto/sha1"
	"fmt"
	"io"
	"net/http/httptest"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/user"
	wx "my-first-expo-app/backend/internal/wechatminiprogram"
)

func TestManagedPaymentLifecycle(t *testing.T) {
	ctx := context.Background()
	store, err := user.OpenStore(filepath.Join(t.TempDir(), "users.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	db := store.MiniAdmin()
	cfg := wx.Config{AppID: "wx1c056466c78d8934", AppSecret: "fake-secret", Page: "page", PaymentStorageKey: bytes.Repeat([]byte{1}, 32)}
	client, err := wx.NewClient(cfg)
	if err != nil {
		t.Fatal(err)
	}
	service := auth.NewService(store, bytes.Repeat([]byte{2}, 32), time.Hour, client)
	owner, err := service.Register(ctx, "13800138000", "1", "管理", "问题", "答案")
	if err != nil {
		t.Fatal(err)
	}
	admin, err := service.Register(ctx, "13800138001", "1", "运营", "问题", "答案")
	if err != nil {
		t.Fatal(err)
	}
	if err = db.BootstrapOwner(ctx, owner.User.ID); err != nil {
		t.Fatal(err)
	}
	api := NewServer(config.Config{Security: config.SecurityConfig{MaxRequestBodyBytes: 64 << 10, RateLimitMax: 100, RateLimitWindow: time.Minute}}, nil, nil, service, nil, nil)
	ts := httptest.NewServer(api.Handler)
	defer ts.Close()
	url := ts.URL + "/api/v1/mini-admin/xpay"
	post := func(method, body, token string, status int) map[string]any {
		return requestJSON[map[string]any](t, ts.Client(), method, url, body, token, status)
	}
	token := admin.AccessToken
	post("GET", "", "", 401)
	post("GET", "", token, 403)
	post("PUT", "{}", token, 403)
	grant := func(perms ...string) {
		if _, err := db.UpdateGrant(ctx, owner.User.ID, admin.User.ID, perms); err != nil {
			t.Fatal(err)
		}
	}
	grant(miniadmin.PaymentsManage)
	before := post("GET", "", token, 200)
	if before["offerId"] != "1450774799" || before["configured"] != false || len(before["products"].([]any)) != 18 {
		t.Fatal("bad initial state")
	}
	pair := requestJSON[map[string]string](t, ts.Client(), "POST", url+"/generate", "{}", token, 200)
	secret := "temporary-test-key"
	first := fmt.Sprintf(`{"revision":0,"offerId":"1450774799","appKey":"%s","token":"%s","encodingAESKey":"%s","enabled":[]}`, secret, pair["token"], pair["encodingAESKey"])
	post("PUT", strings.Replace(first, pair["encodingAESKey"], "bad", 1), token, 400)
	saved := post("PUT", first, token, 200)
	if saved["configured"] != true || saved["revision"] != float64(1) {
		t.Fatal("not saved")
	}
	post("PUT", first, token, 409)
	record, err := db.PaymentRecord(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range []string{secret, pair["encodingAESKey"], pair["token"]} {
		if bytes.Contains(record.Sealed, []byte(v)) || strings.Contains(fmt.Sprint(saved), v) || strings.Contains(fmt.Sprint(post("GET", "", token, 200)), v) {
			t.Fatal("private data exposed")
		}
	}
	// A new process must resolve the same settings from the persisted independent key.
	restored, _ := wx.NewClient(cfg)
	snap, _, err := restored.PaymentSnapshot(ctx, db)
	if err != nil || !snap.Ready() || len(snap.Products()) != 0 {
		t.Fatal("not restored with sales off")
	}
	enable := `{"revision":1,"offerId":"1450774799","enabled":["qixi"],"confirmPublished":true}`
	post("PUT", enable, token, 400)
	endpoint := ts.URL + rewardsPath + "/pay/notify"
	stamp := strconv.FormatInt(time.Now().Unix(), 10)
	parts := []string{pair["token"], stamp, "n"}
	sort.Strings(parts)
	for _, valid := range []bool{false, true} {
		sig := "bogus"
		if valid {
			sig = fmt.Sprintf("%x", sha1.Sum([]byte(strings.Join(parts, ""))))
		}
		res, err := ts.Client().Get(endpoint + "?signature=" + sig + "&timestamp=" + stamp + "&nonce=n&echostr=verify")
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if valid && (res.StatusCode != 200 || string(b) != "verify") || !valid && res.StatusCode != 403 {
			t.Fatal("challenge verification")
		}
	}
	post("PUT", strings.Replace(enable, "true", "false", 1), token, 400)
	post("PUT", strings.Replace(enable, "qixi", "role-tanjiro", 1), token, 400)
	post("PUT", enable, token, 200)
	summary := requestJSON[struct {
		Summary struct {
			PaymentState   string
			ActiveProducts int
		}
	}](t, ts.Client(), "GET", ts.URL+"/api/v1/mini-admin/summary", "", token, 200)
	if summary.Summary.PaymentState != "active" || summary.Summary.ActiveProducts != 1 {
		t.Fatal("workbench summary does not reflect enabled product")
	}

	wallet := requestJSON[struct {
		Cash []string `json:"cashThemes"`
	}](t, ts.Client(), "GET", ts.URL+rewardsPath, "", token, 200)
	if len(wallet.Cash) != 1 || wallet.Cash[0] != "qixi" {
		t.Fatal("live catalog")
	}
	// Listing changes only pause collection. They must not erase the owner's
	// product mapping, or activate unconfigured products after relisting.
	for _, step := range []struct {
		listed        bool
		price, active int
	}{{false, 10, 0}, {true, 0, 0}, {true, 17, 1}} {
		catalog, err := db.ThemeCatalog(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for i, item := range catalog.Items {
			if item.ID == "qixi" {
				catalog.Items[i].Enabled, catalog.Items[i].Price = step.listed, step.price
			}
		}
		if err := db.UpdateThemes(ctx, owner.User.ID, catalog); err != nil {
			t.Fatal(err)
		}
		status := requestJSON[wx.PaymentStatus](t, ts.Client(), "GET", url, "", token, 200)
		for _, item := range status.Products {
			if item.Theme == "qixi" && (!item.Active || item.Listed != step.listed || (step.listed && item.Price != step.price)) {
				t.Fatal(item)
			}
		}
		updated := requestJSON[struct{ Summary struct{ ActiveProducts int } }](t, ts.Client(), "GET", ts.URL+"/api/v1/mini-admin/summary", "", token, 200)
		live := requestJSON[struct{ CashThemes []string }](t, ts.Client(), "GET", ts.URL+rewardsPath, "", token, 200)
		if updated.Summary.ActiveProducts != step.active || len(live.CashThemes) != step.active {
			t.Fatal(step, updated, live)
		}
	}
	snap, _, err = restored.PaymentSnapshot(ctx, db)
	if err != nil || snap.Products()["qixi"] != "fb_qixi" {
		t.Fatal("wrong product")
	}
	rotated := post("PUT", `{"revision":2,"offerId":"1450774799","enabled":[],"token":"replacementToken123"}`, token, 200)
	if rotated["verifiedAt"] != float64(0) {
		t.Fatal("verification retained after token change")
	}
	cfg.PaymentStorageKey = bytes.Repeat([]byte{9}, 32)
	other, _ := wx.NewClient(cfg)
	if c, _, err := other.PaymentSnapshot(ctx, db); err == nil || c != nil {
		t.Fatal("wrong key should fail closed")
	}
	grant()
	post("GET", "", token, 403)
	post("PUT", first, token, 403)

}
