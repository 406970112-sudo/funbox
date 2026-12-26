package httpapi

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestThemeCatalogPublicationAndCheckout(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	root, c := f.Server.URL+"/api/v1", f.Server.Client()
	admin, points := root+"/mini-admin", root+"/miniprogram/points"
	catalog := admin + "/themes"
	entry := root + "/miniprogram/page-entry/admin.themes?placement=admin&contract=3"
	type object = map[string]any
	type summary struct{ Summary map[string]int }
	type storefront struct {
		Wallet        miniadmin.Wallet
		ThemeCatalog  miniadmin.ThemeConfig
		OwnedThemeIds []string
	}
	requestJSON[object](t, c, "GET", catalog, "", "", 401)
	requestJSON[object](t, c, "GET", catalog, "", f.MemberToken, 403)
	requestJSON[object](t, c, "PUT", admin+"/grants/"+f.VIPID, `{"permissions":["features.manage"]}`, f.AdminToken, 200)
	for _, path := range []string{entry, catalog} {
		requestJSON[object](t, c, "GET", path, "", f.VIPToken, 403)
	}
	requestJSON[object](t, c, "PUT", catalog, "{}", f.VIPToken, 403)
	s := requestJSON[struct{ Summary object }](t, c, "GET", admin+"/summary", "", f.VIPToken, 200).Summary
	if _, ok := s["themesTotalCount"]; ok {
		t.Fatal("unrelated permission exposed theme summary")
	}
	requestJSON[object](t, c, "PUT", admin+"/grants/"+f.VIPID, `{"permissions":["themes.manage"]}`, f.AdminToken, 200)
	requestJSON[object](t, c, "GET", entry, "", f.VIPToken, 200)
	for _, path := range []string{"/theme", "/xpay", "/props"} {
		requestJSON[object](t, c, "GET", admin+path, "", f.VIPToken, 403)
	}
	cfg := requestJSON[miniadmin.ThemeConfig](t, c, "GET", catalog, "", f.AdminToken, 200)
	if cfg.Revision != 1 || len(cfg.Items) != 35 || len(cfg.Changes) != 0 {
		t.Fatal(cfg)
	}
	for _, item := range cfg.Items {
		if price, _ := miniadmin.ThemePrice(item.ID); !item.Enabled || item.Price != price {
			t.Fatal(item)
		}
	}
	encode := func(cfg miniadmin.ThemeConfig) string {
		cfg.Changes = nil
		b, err := json.Marshal(cfg)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	for _, field := range []string{`"enabled":true,`, `,"price":10`} {
		malformed := strings.Replace(encode(cfg), field, "", 1)
		if e := requestJSON[object](t, c, "PUT", catalog, malformed, f.VIPToken, 400); e["error"] != "theme_config_invalid" {
			t.Fatal(e)
		}
	}
	requestJSON[storefront](t, c, "POST", points+"/sign", "{}", f.MemberToken, 200)
	cfg.Items[0].Price = 17
	cfg.Items[1].Price = 0
	cfg.Items[2].Enabled = false
	cfg.Items[0], cfg.Items[1] = cfg.Items[1], cfg.Items[0]
	body := encode(cfg)
	next := requestJSON[miniadmin.ThemeConfig](t, c, "PUT", catalog, body, f.VIPToken, 200)
	if next.Revision != 2 || len(next.Changes) != 1 || next.Changes[0].Operator != f.VIPID ||
		next.Changes[0].Before.Items[0].Price != 10 || !slices.Equal(next.Changes[0].After.Items, cfg.Items) {
		t.Fatal(next)
	}
	if err := requestJSON[object](t, c, "PUT", catalog, body, f.AdminToken, 409); err["error"] != "theme_config_changed" {
		t.Fatal(err)
	}
	counts := requestJSON[summary](t, c, "GET", admin+"/summary", "", f.VIPToken, 200).Summary
	if counts["themesEnabledCount"] != 34 || counts["themesTotalCount"] != 35 {
		t.Fatal(counts)
	}
	for path, token := range map[string]string{root + "/miniprogram/theme": "", points: f.MemberToken} {
		got := requestJSON[storefront](t, c, "GET", path, "", token, 200).ThemeCatalog
		if got.Revision != next.Revision || !slices.Equal(got.Items, cfg.Items) || len(got.Changes) != 0 {
			t.Fatal("public catalog mismatch or audit data leak", got)
		}
	}
	for _, tc := range []struct{ path, body, code string }{
		{"/redeem", `{"theme":"new-year"}`, "theme_price_changed"},
		{"/redeem", `{"theme":"new-year","expectedPrice":10}`, "theme_price_changed"},
		{"/redeem", `{"theme":"valentine","expectedPrice":10}`, "theme_disabled"},
		{"/pay/order", `{"theme":"valentine"}`, "theme_disabled"},
		{"/pay/order", `{"theme":"new-years-day"}`, "theme_price_changed"},
	} {
		got := requestJSON[object](t, c, "POST", points+tc.path, tc.body, f.MemberToken, 409)
		if got["error"] != tc.code {
			t.Fatal(tc, got)
		}
	}
	paid := requestJSON[storefront](t, c, "POST", points+"/redeem", `{"theme":"new-year","expectedPrice":17}`, f.MemberToken, 200)
	if paid.Wallet.Balance != 3 || paid.Wallet.History[0].Delta != -17 || len(paid.Wallet.Owned) != 1 {
		t.Fatal(paid)
	}
	free := requestJSON[storefront](t, c, "POST", points+"/redeem", `{"theme":"new-years-day","expectedPrice":0}`, f.MemberToken, 200)
	if free.Wallet.Balance != 3 || len(free.Wallet.Owned) != 2 {
		t.Fatal(free)
	}
	next.Items[0].Enabled, next.Items[1].Enabled = false, false
	requestJSON[miniadmin.ThemeConfig](t, c, "PUT", catalog, encode(next), f.AdminToken, 200)
	owned := requestJSON[storefront](t, c, "GET", root+"/miniprogram/theme", "", f.MemberToken, 200)
	if !slices.Contains(owned.OwnedThemeIds, "new-year") || !slices.Contains(owned.OwnedThemeIds, "new-years-day") || owned.ThemeCatalog.Revision != 3 {
		t.Fatal(owned)
	}
	requestJSON[object](t, c, "PUT", admin+"/grants/"+f.VIPID, `{"permissions":[]}`, f.AdminToken, 200)
	requestJSON[object](t, c, "PUT", catalog, encode(next), f.VIPToken, 403)
}
