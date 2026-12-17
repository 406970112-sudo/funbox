package httpapi

import (
	"my-first-expo-app/backend/internal/miniadmin"
	"testing"
)

func TestPointsHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	root := f.Server.URL + rewardsPath
	c := f.Server.Client()
	type balance struct {
		Wallet     miniadmin.Wallet
		CashThemes []string
	}
	requestJSON[map[string]any](t, c, "GET", root, "", "", 401)
	for i := 0; i < 2; i++ {
		b := requestJSON[balance](t, c, "POST", root+"/sign", "{}", f.MemberToken, 200)
		if b.Wallet.Balance != 10 || !b.Wallet.Signed || len(b.CashThemes) > 0 {
			t.Fatal(b)
		}
	}
	requestJSON[map[string]any](t, c, "POST", root+"/redeem", `{"theme":"role-giyu"}`, f.MemberToken, 409)
	requestJSON[map[string]any](t, c, "POST", root+"/pay/order", `{"theme":"role-giyu","code":"123"}`, f.MemberToken, 503)
	b := requestJSON[balance](t, c, "POST", root+"/redeem", `{"theme":"new-year"}`, f.MemberToken, 200)
	if b.Wallet.Balance != 0 || len(b.Wallet.Owned) != 1 || b.Wallet.History[0].Delta != -10 {
		t.Fatal(b)
	}
	requestJSON[map[string]any](t, c, "POST", root+"/redeem", `{"theme":"new-year"}`, f.MemberToken, 409)
	type grant struct {
		OwnedThemeIds                []string
		FestivalAdminId, ThemeUserId string
	}
	for _, token := range []string{"", f.VIPToken, f.MemberToken} {
		g := requestJSON[grant](t, c, "GET", f.Server.URL+"/api/v1/miniprogram/theme", "", token, 200)
		if token == f.MemberToken {
			if g.ThemeUserId != f.MemberID || g.FestivalAdminId != "" || len(g.OwnedThemeIds) != 1 || g.OwnedThemeIds[0] != "new-year" {
				t.Fatal(g)
			}
		} else if len(g.OwnedThemeIds) > 0 || g.ThemeUserId != "" {
			t.Fatal("cross-account leak")
		}
	}
}
