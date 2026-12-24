package httpapi

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestPointsBatchHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	ctx, store, c := context.Background(), f.Store.MiniAdmin(), f.Server.Client()
	if err := store.BootstrapOwner(ctx, f.AdminID); err != nil {
		t.Fatal(err)
	}
	base := f.Server.URL + "/api/v1/mini-admin"
	path := base + "/points-batches"
	entry := f.Server.URL + "/api/v1/miniprogram/page-entry/admin.pointsBatch?placement=admin&contract=3"
	type object = map[string]any
	if _, err := store.UpdateGrant(ctx, f.AdminID, f.VIPID, []string{miniadmin.UsersRead}); err != nil {
		t.Fatal(err)
	}
	requestJSON[object](t, c, "GET", path+"/preview", "", "", 401)
	for _, url := range []string{entry, path, path + "/preview", path + "/1", path + "/1/users"} {
		requestJSON[object](t, c, "GET", url, "", f.VIPToken, 403)
	}
	requestJSON[object](t, c, "POST", path, "{}", f.VIPToken, 403)
	if _, err := store.UpdateGrant(ctx, f.AdminID, f.VIPID, []string{miniadmin.UsersPoints}); err != nil {
		t.Fatal(err)
	}
	requestJSON[object](t, c, "GET", entry, "", f.VIPToken, 200)
	preview := requestJSON[miniadmin.BatchPreview](t, c, "GET", path+"/preview?amount=88", "", f.VIPToken, 200)
	if preview.Total != 2 || preview.ByRole["admin"] != 1 || preview.ByRole["normal"] != 1 || preview.Previous != nil {
		t.Fatal(preview)
	}
	body := fmt.Sprintf(`{"requestId":"spring","amount":88,"reason":"春节福利","expectedTotal":2,"expectedDay":%q,"previousId":0}`, preview.Day)
	for _, invalid := range []string{`{}`, strings.Replace(body, "88", "1.5", 1), strings.Replace(body, `"spring"`, `""`, 1), strings.Replace(body, `"amount"`, `"role":"vip","amount"`, 1)} {
		requestJSON[object](t, c, "POST", path, invalid, f.VIPToken, 400)
	}
	requestJSON[object](t, c, "GET", path+"/preview?amount=-2", "", f.VIPToken, 400)
	requestJSON[object](t, c, "GET", path+"/999/users", "", f.VIPToken, 404)
	requestJSON[object](t, c, "GET", path+"?limit=101", "", f.VIPToken, 400)
	requestJSON[object](t, c, "POST", path, strings.Replace(body, `"expectedTotal":2`, `"expectedTotal":3`, 1), f.VIPToken, 409)
	for i := 0; i < 2; i++ {
		r := requestJSON[miniadmin.PointsBatch](t, c, "POST", path, body, f.VIPToken, 200)
		if r.ID != 1 || r.Amount != 88 || r.Total != 2 || r.OperatorID != f.VIPID || r.Reason != "春节福利" {
			t.Fatal(r)
		}
	}
	dup := strings.Replace(body, "spring", "next", 1)
	for _, token := range []string{f.VIPToken, f.AdminToken} {
		if resp := requestJSON[object](t, c, "POST", path, dup, token, 409); resp["error"] != "points_batch_repeated" {
			t.Fatal(resp)
		}
	}
	requestJSON[object](t, c, "POST", path, strings.Replace(body, "88", "89", 1), f.VIPToken, 409)
	lookup := requestJSON[miniadmin.BatchPreview](t, c, "GET", path+"/preview?requestId=spring&amount=88", "", f.VIPToken, 200)
	if lookup.Receipt == nil || lookup.Previous == nil || lookup.Receipt.ID != lookup.Previous.ID {
		t.Fatal(lookup)
	}
	type wallet struct{ Wallet miniadmin.Wallet }
	for token, want := range map[string]int{f.AdminToken: 88, f.MemberToken: 88, f.VIPToken: 0} {
		w := requestJSON[wallet](t, c, "GET", f.Server.URL+rewardsPath, "", token, 200).Wallet
		if w.Balance != want || w.Signed {
			t.Fatal(w)
		}
	}
	requestJSON[sessionResponse](t, c, "POST", f.Server.URL+"/api/v1/auth/register", `{"username":"13800000004","password":"password-123","displayName":"新朋友","securityQuestion":"你的第一个昵称是什么？","securityAnswer":"新友"}`, "", 201)
	type users struct {
		Total int
		Users []adminUserSummaryResponse
	}
	for filter, want := range map[string]int{"": 2, "?role=vip": 0, "?q=" + f.MemberID: 1, "?q=" + f.VIPID: 0, "?q=林小满": 1, "?limit=1&offset=1": 2} {
		list := requestJSON[users](t, c, "GET", path+"/1/users"+filter, "", f.AdminToken, 200)
		if list.Total != want || (strings.Contains(filter, "limit") && len(list.Users) != 1) {
			t.Fatal(filter, list)
		}
		for _, u := range list.Users {
			if u.ID != f.MemberID && u.ID != f.AdminID {
				t.Fatal(u)
			}
		}
	}
	ledger := requestJSON[miniadmin.PointsLedger](t, c, "GET", base+"/users/"+f.MemberID+"/points/ledger?filter=admin", "", f.VIPToken, 200)
	if ledger.Balance != 88 || len(ledger.Entries) != 1 || ledger.Entries[0].Reason != "春节福利" || ledger.Entries[0].OperatorID != f.VIPID {
		t.Fatal(ledger)
	}
	requestJSON[object](t, c, "POST", path, body, f.VIPToken, 200)
	next := strings.NewReplacer(`"previousId":0`, `"previousId":1`, `"expectedTotal":2`, `"expectedTotal":3`).Replace(dup)
	requestJSON[object](t, c, "POST", path, next, f.AdminToken, 200)
	list := requestJSON[struct {
		Batches []miniadmin.PointsBatch
		Total   int
	}](t, c, "GET", path+"?limit=1", "", f.AdminToken, 200)
	if list.Total != 2 || len(list.Batches) != 1 || list.Batches[0].ID != 2 || list.Batches[0].Total != 3 {
		t.Fatal(list)
	}
	detail := requestJSON[miniadmin.PointsBatch](t, c, "GET", path+"/1", "", f.AdminToken, 200)
	if detail.Total != 2 || detail.OperatorID != f.VIPID {
		t.Fatal(detail)
	}
}
