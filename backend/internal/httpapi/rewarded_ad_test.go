package httpapi

import (
	"context"
	"crypto/sha256"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/roles"
)

func TestRewardedAdHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.MemberID); err != nil {
		t.Fatal(err)
	}
	c := f.Server.Client()
	points := f.Server.URL + rewardsPath
	cfg := f.Server.URL + "/api/v1/mini-admin/features/rewarded-ad"
	body := `{"revision":0,"enabled":true,"maintenance":false,"visiblePlacements":["points"],"audience":"mini_admin","rewardedAd":{"adUnitId":"adunit-1234","reward":75,"dailyLimit":2,"cooldownSeconds":0}}`
	type response struct {
		Feature  miniadmin.Feature
		Features []miniadmin.Feature
		Wallet   miniadmin.Wallet
		Ticket   string
		AdReward int
	}
	requestJSON[response](t, c, "PUT", cfg, body, f.AdminToken, 403)
	got := requestJSON[response](t, c, "PUT", cfg, body, f.MemberToken, 200)
	if got.Feature.RewardedAd == nil || got.Feature.RewardedAd.Reward != 75 {
		t.Fatal(got)
	}
	requestJSON[response](t, c, "PUT", cfg, body, f.MemberToken, 409)
	for _, feature := range requestJSON[response](t, c, "GET", f.Server.URL+"/api/v1/miniprogram/features", "", "", 200).Features {
		if feature.RewardedAd != nil {
			t.Fatal("public configuration leak")
		}
	}
	for _, token := range []string{f.MemberToken, f.AdminToken} {
		w := requestJSON[response](t, c, "GET", points, "", token, 200).Wallet
		if (w.RewardedAd != nil) != (token == f.MemberToken) {
			t.Fatal(w)
		}
	}
	start := points + "/ad/start"
	requestJSON[response](t, c, "POST", start, `{"revision":1}`, "", 401)
	requestJSON[response](t, c, "POST", start, `{"revision":1}`, f.AdminToken, 409)
	ticket := requestJSON[response](t, c, "POST", start, `{"revision":1}`, f.MemberToken, 200).Ticket
	if ticket == "" {
		t.Fatal("missing ticket")
	}
	requestJSON[response](t, c, "POST", points+"/ad/claim", `{"ticket":"`+ticket+`","reward":5000}`, f.MemberToken, 400)
	requestJSON[response](t, c, "POST", points+"/ad/claim", `{"ticket":"fake"}`, f.MemberToken, 409)
	// Start in the past so the HTTP test can exercise settlement without sleeping.
	session := sha256.Sum256([]byte(f.MemberToken))
	ready, err := f.Store.MiniAdmin().StartAd(context.Background(), f.MemberID, roles.Normal, session, 1, time.Now().Add(-time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []int{75, 0} {
		result := requestJSON[response](t, c, "POST", points+"/ad/claim", `{"ticket":"`+ready+`"}`, f.MemberToken, 200)
		ad := result.Wallet.RewardedAd
		if result.AdReward != want || ad == nil || ad.Watched != 1 || ad.Earned != 75 || result.Wallet.Balance != 75 {
			t.Fatal(result)
		}
	}
}
