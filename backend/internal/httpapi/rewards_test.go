package httpapi

import (
	"context"
	"database/sql"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/pointtasks"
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

func TestAdminPointsDeductionsAndLedger(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+"/api/v1/mini-admin/users/"
	store := f.Store.MiniAdmin()
	ctx := context.Background()
	if err := store.BootstrapOwner(ctx, f.AdminID); err != nil {
		t.Fatal(err)
	}
	target := root + f.MemberID + "/points"
	points := f.Server.URL + rewardsPath
	deduct := `{"operation":"deduct","amount":12,"reason":" 重复发放 ","requestId":"debit","expectedBalance":12}`
	type object = map[string]any
	for _, token := range []string{"", f.VIPToken} {
		status := 403
		if token == "" {
			status = 401
		}
		requestJSON[object](t, c, "GET", target+"/ledger", "", token, status)
		requestJSON[object](t, c, "POST", target, deduct, token, status)
	}
	if _, err := store.UpdateGrant(ctx, f.AdminID, f.VIPID, []string{miniadmin.UsersPoints}); err != nil {
		t.Fatal(err)
	}
	self := root + f.VIPID + "/points"
	requestJSON[object](t, c, "GET", self+"/ledger", "", f.VIPToken, 400)
	requestJSON[object](t, c, "POST", self, deduct, f.VIPToken, 400)
	requestJSON[object](t, c, "GET", root+"missing/points/ledger", "", f.VIPToken, 404)
	for _, query := range []string{"limit=101", "limit=0", "before=-1", "before=x", "filter=bad"} {
		requestJSON[object](t, c, "GET", target+"/ledger?"+query, "", f.VIPToken, 400)
	}
	for _, body := range []string{
		strings.Replace(deduct, "重复发放", "", 1),
		strings.Replace(deduct, "deduct", "unknown", 1),
		strings.Replace(deduct, `,"expectedBalance":12`, "", 1),
		strings.Replace(deduct, `"amount":12`, `"amount":-12`, 1),
	} {
		requestJSON[object](t, c, "POST", target, body, f.VIPToken, 400)
	}
	checkConflict := func(body, code string) {
		t.Helper()
		if result := requestJSON[object](t, c, "POST", target, body, f.VIPToken, 409); result["error"] != code {
			t.Fatal(result)
		}
	}
	checkConflict(deduct, "points_insufficient")
	ledger := func(query string) miniadmin.PointsLedger {
		t.Helper()
		return requestJSON[miniadmin.PointsLedger](t, c, "GET", target+"/ledger"+query, "", f.VIPToken, 200)
	}
	if l := ledger(""); l.Entries == nil || len(l.Entries) != 0 || l.HasMore {
		t.Fatal(l)
	}
	credit := `{"amount":12,"requestId":"credit","reason":"测试充值"}`
	requestJSON[object](t, c, "POST", target, credit, f.VIPToken, 200)
	requestJSON[object](t, c, "POST", points+"/sign", "{}", f.MemberToken, 200)
	checkConflict(deduct, "points_balance_changed")
	requestJSON[object](t, c, "POST", points+"/redeem", `{"theme":"new-year"}`, f.MemberToken, 200)
	checkConflict(strings.Replace(deduct, "debit", "credit", 1), "points_topup_conflict")
	for i := 0; i < 2; i++ {
		if result := requestJSON[miniadmin.AdminPoints](t, c, "POST", target, deduct, f.VIPToken, 200); result.Balance != 0 {
			t.Fatal(result)
		}
	}
	checkConflict(strings.Replace(deduct, "重复发放", "变更原因", 1), "points_topup_conflict")
	first := ledger("?limit=2")
	if first.Balance != 0 || !first.HasMore || len(first.Entries) != 2 {
		t.Fatal(first)
	}
	debit, redeem := first.Entries[0], first.Entries[1]
	if debit.ID != 4 || debit.Delta != -12 || debit.Source != "admin" || debit.Balance != 0 || debit.Reason != "重复发放" ||
		debit.OperatorID != f.VIPID || debit.CreatedAt.IsZero() || redeem.ID != 3 || redeem.Theme != "new-year" || redeem.Balance != 12 {
		t.Fatal(first)
	}
	wallet := requestJSON[object](t, c, "GET", points, "", f.MemberToken, 200)["wallet"].(object)
	history := wallet["history"].([]any)
	entry := history[0].(object)
	if wallet["balance"] != float64(0) || wallet["days"] != float64(1) || len(history) != 4 ||
		entry["source"] != "admin" || entry["delta"] != float64(-12) || entry["reason"] != nil || entry["operatorId"] != nil || entry["operatorName"] != nil {
		t.Fatal(wallet)
	}
	requestJSON[object](t, c, "POST", points+"/redeem", `{"theme":"lantern"}`, f.MemberToken, 409)
	requestJSON[object](t, c, "POST", target, credit, f.AdminToken, 200)
	older := ledger("?limit=2&before=3")
	if older.HasMore || len(older.Entries) != 2 || older.Entries[0].Source != "sign" || older.Entries[0].Balance != 22 ||
		older.Entries[1].Balance != 12 || older.Entries[1].Reason != "测试充值" {
		t.Fatal(older)
	}
	if l := ledger("?filter=admin"); len(l.Entries) != 3 || l.Entries[0].OperatorID != f.AdminID || l.Entries[1].Balance != 0 {
		t.Fatal(l)
	}
	if l := ledger("?filter=income"); len(l.Entries) != 3 || l.Entries[0].Balance != 12 {
		t.Fatal(l)
	}
	if l := ledger("?filter=expense"); len(l.Entries) != 2 || l.Entries[1].Balance != 12 {
		t.Fatal(l)
	}
	if _, err := store.UpdateGrant(ctx, f.AdminID, f.VIPID, []string{miniadmin.UsersRead}); err != nil {
		t.Fatal(err)
	}
	requestJSON[object](t, c, "GET", target+"/ledger", "", f.VIPToken, 403)
	requestJSON[object](t, c, "POST", target, deduct, f.VIPToken, 403)
}

func TestAddGuideHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	ctx, db := context.Background(), f.Store.MiniAdmin()
	c, url := f.Server.Client(), f.Server.URL+rewardsPath+"/add-guide"
	home := f.Server.URL + "/api/v1/miniprogram/templates/account.addGuide?contract=3&placement=home"
	points := strings.Replace(home, "placement=home", "placement=points", 1)
	get := func(url, token string, status int) {
		t.Helper()
		requestJSON[map[string]any](t, c, "GET", url, "", token, status)
	}
	post := func(body, token string, status int) miniadmin.AddGuideResult {
		t.Helper()
		return requestJSON[miniadmin.AddGuideResult](t, c, "POST", url, body, token, status)
	}
	const start = `{"added":false,"placement":"home"}`
	const finish = `{"added":true,"placement":"points"}`
	get(home, "", 403)
	get(home, f.MemberToken, 403)
	get(points, f.MemberToken, 403)
	post(start, f.MemberToken, 403)
	post(finish, f.MemberToken, 403)
	if err := db.BootstrapOwner(ctx, f.AdminID); err != nil {
		t.Fatal(err)
	}
	enabled := requestJSON[struct{ Feature miniadmin.Feature }](t, c, "PUT", f.Server.URL+"/api/v1/mini-admin/features/add-guide",
		`{"enabled":true,"visiblePlacements":["home","points"],"audience":"all","maintenance":false,"revision":0}`, f.AdminToken, 200)
	get(home, "", 200)
	get(points, "", 401)
	get(points, f.MemberToken, 200)
	post(start, "", 401)
	for _, bad := range []string{`{"placement":"home"}`, `{"added":true,"placement":"profile"}`, `{"added":true,"placement":"home","amount":999}`, `{"added":true,"placement":"home","userId":"other"}`} {
		post(bad, f.MemberToken, 400)
	}
	post(start, f.MemberToken, 200)
	if r := post(finish, f.VIPToken, 200); r.Claimed || r.Gain != 0 {
		t.Fatal(r)
	}
	revision := enabled.Feature.Revision
	update := func(enabled, maintenance bool, audience string, placements ...string) {
		t.Helper()
		feature, err := db.UpdateFeature(ctx, "add-guide", f.AdminID, revision, miniadmin.FeatureSettings{
			Enabled: enabled, Maintenance: maintenance, Audience: audience, VisiblePlacements: placements,
		})
		if err != nil {
			t.Fatal(err)
		}
		revision = feature.Revision
	}
	update(false, false, "all", "home", "points")
	get(home, "", 403)
	post(finish, f.MemberToken, 403)
	update(true, true, "all", "home", "points")
	get(points, f.MemberToken, 503)
	post(finish, f.MemberToken, 403)
	update(true, false, "vip", "points")
	get(home, f.VIPToken, 403)
	get(points, f.MemberToken, 403)
	post(start, f.VIPToken, 403)
	post(finish, f.MemberToken, 403)
	post(`{"added":false,"placement":"points"}`, f.VIPToken, 200)
	if r := post(finish, f.VIPToken, 200); !r.Claimed || r.Gain != 500 || r.Balance != 500 {
		t.Fatal(r)
	}
	update(true, false, "signed_in", "home", "points")
	get(home, "", 403)
	if r := post(finish, f.MemberToken, 200); !r.Claimed || r.Gain != 500 || r.Balance != 500 {
		t.Fatal(r)
	}
	if r := post(finish, f.VIPToken, 200); !r.Claimed || r.Gain != 0 {
		t.Fatal(r)
	}
}

func TestTaskClaimsHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	root, c := f.Server.URL+rewardsPath, f.Server.Client()
	type result struct {
		Wallet     miniadmin.Wallet
		TaskReward int
	}
	w := requestJSON[result](t, c, "GET", root, "", f.MemberToken, 200).Wallet
	if w.Tasks.Day == "" || w.Tasks.Pending != 0 || len(w.Tasks.Items) != 5 {
		t.Fatal(w)
	}
	path := root + "/tasks/claim"
	body := "{\"day\":\"" + w.Tasks.Day + "\",\"ids\":[\"first\"]}"
	requestJSON[map[string]any](t, c, "POST", path, body, "", 401)
	for _, extra := range []string{"\"reward\":500", "\"userId\":\"admin\"", "\"rounds\":3"} {
		requestJSON[map[string]any](t, c, "POST", path, body[:len(body)-1]+","+extra+"}", f.MemberToken, 400)
	}
	requestJSON[map[string]any](t, c, "POST", path, strings.Replace(body, "first", "unknown", 1), f.MemberToken, 400)
	requestJSON[map[string]any](t, c, "POST", path, body, f.MemberToken, 409)
	requestJSON[map[string]any](t, c, "POST", path, strings.Replace(body, w.Tasks.Day, "2020-01-01", 1), f.MemberToken, 409)
	w = requestJSON[result](t, c, "GET", root, "", f.MemberToken, 200).Wallet
	if w.Balance != 0 || w.Signed || len(w.History) > 0 {
		t.Fatal(w)
	}
	// Settlements and the wallet use different handles to the same file.
	db, err := sql.Open("sqlite", f.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	at := time.Now().UnixMilli()
	if err = pointtasks.Record(context.Background(), tx, "gomoku", "game/1", at-60000, at, []string{"u:" + f.MemberID, "u:" + f.VIPID}); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	requestJSON[map[string]any](t, c, "POST", path, body, f.AdminToken, 409)
	for _, want := range []int{10, 0} {
		got := requestJSON[result](t, c, "POST", path, body, f.MemberToken, 200)
		if got.TaskReward != want || got.Wallet.Balance != 10 || got.Wallet.Signed || got.Wallet.Tasks.Pending != 0 || len(got.Wallet.History) != 1 || got.Wallet.History[0].Source != "task" {
			t.Fatal(got)
		}
	}
	vip := requestJSON[result](t, c, "GET", root, "", f.VIPToken, 200)
	if vip.Wallet.Balance != 0 || vip.Wallet.Tasks.Pending != 10 {
		t.Fatal(vip)
	}
}
