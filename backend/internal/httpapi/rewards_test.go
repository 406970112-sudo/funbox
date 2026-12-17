package httpapi

import (
	"context"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestPointsHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	root := f.Server.URL + rewardsPath
	c := f.Server.Client()
	type balance struct {
		Wallet     miniadmin.Wallet
		CashThemes []string
		SignReward int
	}
	requestJSON[map[string]any](t, c, "GET", root, "", "", 401)
	for _, expected := range []int{10, 0} {
		b := requestJSON[balance](t, c, "POST", root+"/sign", "{}", f.MemberToken, 200)
		if b.SignReward != expected || b.Wallet.Balance != 10 || !b.Wallet.Signed || len(b.CashThemes) > 0 {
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

func TestMiniAdminPointsTopUp(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+"/api/v1/mini-admin"
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.MemberID); err != nil {
		t.Fatal(err)
	}
	target := root + "/users/" + f.MemberID + "/points"
	body := `{"amount":53,"reason":"活动奖励","requestId":"first"}`
	requestJSON[map[string]any](t, c, "POST", target, body, "", 401)
	requestJSON[map[string]any](t, c, "POST", target, body, f.AdminToken, 403)
	requestJSON[map[string]any](t, c, "POST", target, body, f.MemberToken, 400)
	requestJSON[map[string]any](t, c, "GET", target, "", f.MemberToken, 400)
	grant := func(permissions string) {
		requestJSON[map[string]any](t, c, "PUT", root+"/grants/"+f.VIPID, `{"permissions":`+permissions+`}`, f.MemberToken, 200)
	}
	grant(`["users.role","payments.manage"]`)
	requestJSON[map[string]any](t, c, "GET", target, "", f.VIPToken, 403)
	requestJSON[map[string]any](t, c, "POST", target, body, f.VIPToken, 403)
	grant(`["users.points"]`)
	requestJSON[map[string]any](t, c, "GET", root+"/users/"+f.MemberID, "", f.VIPToken, 200)
	requestJSON[map[string]any](t, c, "POST", root+"/users/missing/points", body, f.VIPToken, 404)
	for _, invalid := range []string{
		`{"amount":0,"requestId":"a"}`, `{"amount":-1,"requestId":"a"}`,
		`{"amount":1.2,"requestId":"a"}`, `{"amount":1000001,"requestId":"a"}`, `{"amount":2}`,
		`{"amount":1,"requestId":"a","reason":"` + strings.Repeat("字", 101) + `"}`,
	} {
		requestJSON[map[string]any](t, c, "POST", target, invalid, f.VIPToken, 400)
	}
	type status struct {
		Balance int
		Latest  *struct {
			Amount             int
			OperatorID, Reason string
		}
	}
	for _, method := range []string{"POST", "POST", "GET"} {
		payload := body
		if method == "GET" {
			payload = ""
		}
		s := requestJSON[status](t, c, method, target, payload, f.VIPToken, 200)
		if s.Balance != 53 || s.Latest == nil || s.Latest.Amount != 53 || s.Latest.OperatorID != f.VIPID || s.Latest.Reason != "活动奖励" {
			t.Fatalf("unexpected top-up: %+v", s)
		}
	}
	requestJSON[map[string]any](t, c, "POST", target, `{"amount":54,"requestId":"first"}`, f.VIPToken, 409)
	requestJSON[map[string]any](t, c, "POST", root+"/users/"+f.AdminID+"/points", body, f.VIPToken, 409)
	grant(`[]`)
	requestJSON[map[string]any](t, c, "POST", target, body, f.VIPToken, 403)

	type result struct{ Wallet miniadmin.Wallet }
	points := f.Server.URL + rewardsPath
	w := requestJSON[result](t, c, "GET", points, "", f.MemberToken, 200).Wallet
	if w.Balance != 53 || w.Signed || w.Days != 0 || w.Reward != 10 || len(w.History) != 1 || w.History[0].Source != "admin" || w.History[0].Delta != 53 {
		t.Fatal(w)
	}
	w = requestJSON[result](t, c, "POST", points+"/redeem", `{"theme":"role-giyu"}`, f.MemberToken, 200).Wallet
	if w.Balance != 3 || w.History[0].Delta != -50 {
		t.Fatal(w)
	}
	w = requestJSON[result](t, c, "POST", points+"/sign", "{}", f.MemberToken, 200).Wallet
	if w.Balance != 13 || !w.Signed || w.Days != 1 {
		t.Fatal(w)
	}
	s := requestJSON[status](t, c, "POST", root+"/users/"+f.VIPID+"/points", body, f.MemberToken, 200)
	if s.Balance != 53 {
		t.Fatal(s)
	}
}
