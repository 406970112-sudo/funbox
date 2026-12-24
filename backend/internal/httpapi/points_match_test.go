package httpapi

import (
	"context"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestPointsMatchHTTP(t *testing.T) {
	server, auth := battleTestServer(t)
	admin := auth.MiniAdmin()
	feature, err := admin.GetFeature(context.Background(), "holdem")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = admin.UpdateFeature(context.Background(), "holdem", "operator", feature.Revision, miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}}); err != nil {
		t.Fatal(err)
	}
	c, root := server.Client(), server.URL+"/api/v1"
	player := scoreRequestJSON[sessionResponse](t, c, "POST", root+"/auth/register", map[string]any{
		"username": "13800138001", "password": "password-123", "displayName": "主持人", "securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
	token := player.AccessToken
	points := root + "/miniprogram/points"
	type response struct {
		Wallet     miniadmin.Wallet
		SignReward int
	}
	wallet := func(want, held int) {
		t.Helper()
		w := requestJSON[response](t, c, "GET", points, "", token, 200).Wallet
		if w.Balance != want || w.Held != held {
			t.Fatalf("balance %d held %d", w.Balance, w.Held)
		}
	}
	battle := root + "/miniprogram/three-card?placement=home"
	cmd := score.BattleCommand{Action: "create", RequestID: "create", Name: "房主", Title: "周末场", Limit: 4, Cap: 20, Password: "1234", PointsMatch: true}
	if e := scoreRequestJSON[map[string]string](t, c, "POST", battle, cmd, token, 409); e["error"] != "match_low" {
		t.Fatal(e)
	}
	if r := requestJSON[response](t, c, "POST", points+"/sign", "{}", token, 200); r.SignReward != 20 {
		t.Fatal(r)
	}
	room := scoreRequestJSON[score.BattleView](t, c, "POST", battle, cmd, token, 200)
	if room.Match == nil || room.Match.Players[room.MatchID].Initial != 20 {
		t.Fatal(room)
	}
	wallet(0, 20)
	holdem := root + "/miniprogram/holdem?placement=home"
	create := score.HoldemCommand{BattleCommand: cmd, BigBlind: 2}
	if e := scoreRequestJSON[map[string]string](t, c, "POST", holdem, create, token, 409); e["error"] != "match_busy" {
		t.Fatal(e)
	}
	scoreRequestJSON[score.BattleView](t, c, "POST", battle, score.BattleCommand{Action: "close", Code: room.Code, Version: room.Version, RequestID: "cancel"}, token, 200)
	wallet(20, 0)
	texas := scoreRequestJSON[score.HoldemView](t, c, "POST", holdem, create, token, 200)
	if texas.Match == nil || texas.Match.Players[texas.MatchID].Balance != 20 {
		t.Fatal(texas)
	}
	wallet(0, 20)
	scoreRequestJSON[score.HoldemView](t, c, "POST", holdem, score.HoldemCommand{RoomID: texas.RoomID, BattleCommand: score.BattleCommand{Action: "close", Code: texas.Code, Version: texas.Version, RequestID: "cancel"}}, token, 200)
	wallet(20, 0)
}
