package httpapi

import (
	"context"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestPointsMatchPropsAndGuideHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, api := f.Server.Client(), f.Server.URL+"/api/v1/miniprogram"
	points := api + "/points"
	guide := points + "/add-guide"
	battle := api + "/three-card?placement=home"
	for _, token := range []string{f.AdminToken, f.MemberToken, f.VIPToken} {
		requestJSON[map[string]any](t, c, "POST", points+"/sign", "{}", token, 200)
	}
	room := scoreRequestJSON[score.BattleView](t, c, "POST", battle, score.BattleCommand{
		Action: "create", RequestID: "create", Name: "房主", Title: "积分赛", Limit: 4, Cap: 20, Password: "1234", PointsMatch: true,
	}, f.AdminToken, 200)
	invite := room.Invite
	for i, token := range []string{f.MemberToken, f.VIPToken} {
		room = scoreRequestJSON[score.BattleView](t, c, "POST", battle, score.BattleCommand{
			Action: "join", RequestID: "join", Name: []string{"阿南", "小北"}[i], Invite: invite, PointsMatch: true,
		}, token, 200)
		room = scoreRequestJSON[score.BattleView](t, c, "POST", battle, score.BattleCommand{
			Action: "ready", RequestID: "ready", Code: room.Code, Version: room.Version, Yes: true,
		}, token, 200)
	}
	room = scoreRequestJSON[score.BattleView](t, c, "POST", battle, score.BattleCommand{
		Action: "start", RequestID: "start", Code: room.Code, Version: room.Version,
	}, f.AdminToken, 200)
	one := 1
	var after int64
	prop := score.BattleCommand{Action: "prop", Code: room.Code, VoiceEpoch: room.VoiceEpoch, RequestID: "first",
		PropID: "slipper", ExpectedUsePrice: &one, TargetSeat: &one, ChatAfter: &after}
	for _, cost := range []int{1, 0} {
		result := scoreRequestJSON[score.PropResult](t, c, "POST", battle, prop, f.AdminToken, 200)
		if result.Balance != 18 || result.Charged != cost || result.RoomVersion != room.Version+1 {
			t.Fatal(result)
		}
	}
	body := map[string]any{"game": "battle", "roomId": room.ChatID, "code": room.Code, "placement": "points", "added": false}
	scoreRequestJSON[map[string]any](t, c, "POST", guide, body, f.AdminToken, 403)
	db := f.Store.MiniAdmin()
	if _, err := db.UpdateFeature(context.Background(), "add-guide", f.AdminID, 0, miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"points"}}); err != nil {
		t.Fatal(err)
	}
	scoreRequestJSON[score.MatchGuideResult](t, c, "POST", guide, body, f.AdminToken, 200)
	body["added"] = true
	body["gain"] = 1000
	scoreRequestJSON[map[string]any](t, c, "POST", guide, body, f.AdminToken, 400)
	delete(body, "gain")
	result := scoreRequestJSON[score.MatchGuideResult](t, c, "POST", guide, body, f.AdminToken, 200)
	if result.RoomVersion != room.Version+2 || result.TableBalance != 518 || result.Balance != 0 || !result.Claimed || result.Gain != 500 {
		t.Fatal(result)
	}
	if retry := scoreRequestJSON[score.MatchGuideResult](t, c, "POST", guide, body, f.AdminToken, 200); retry.Gain != 0 || retry.RoomVersion != 0 {
		t.Fatal(retry)
	}
	view := scoreRequestJSON[score.BattleView](t, c, "POST", battle, score.BattleCommand{Action: "sync", Code: room.Code, Version: room.Version}, f.AdminToken, 200)
	p := view.Match.Players[view.MatchID]
	if view.Version != result.RoomVersion || p.Reward != 500 || p.Balance != 519 || p.Spent != 1 || len(p.Charges) != 1 || p.Charges[0].Name != "飞拖鞋" {
		t.Fatal(view, p)
	}
	wallet := requestJSON[struct{ Wallet miniadmin.Wallet }](t, c, "GET", points, "", f.AdminToken, 200).Wallet
	if wallet.Held != 520 || wallet.Balance != 0 {
		t.Fatal(wallet)
	}
	tokens := []string{f.AdminToken, f.MemberToken, f.VIPToken}
	members := view.Members
	act := func(seat int, action, request string) {
		t.Helper()
		cmd := score.BattleCommand{Action: action, RequestID: request, Code: view.Code, Version: view.Version, HandNo: view.Hand.Number, Yes: true}
		if view.Continue != nil {
			cmd.Poll = view.Continue.ID
		}
		view = scoreRequestJSON[score.BattleView](t, c, "POST", battle, cmd, tokens[seat], 200)
	}
	act(view.Hand.Turn, "fold", "fold-1")
	act(view.Hand.Turn, "fold", "fold-2")
	act(0, "rematch", "invite")
	act(1, "respond", "accept-1")
	if view.Continue == nil || view.Hand.Number != 1 || len(view.Continue.Yes) != 2 {
		t.Fatal("started without all confirmations")
	}
	act(2, "respond", "accept-2")
	if view.Hand.Number != 2 || view.Continue != nil {
		t.Fatal("did not start hand two")
	}
	act(view.Hand.Turn, "fold", "fold-3")
	act(view.Hand.Turn, "fold", "fold-4")
	act(0, "settle", "settle")
	if view.Final == nil || !view.Match.Done || view.Match.Completed != 2 {
		t.Fatal(view)
	}
	total := 0
	for seat, token := range tokens {
		w := requestJSON[struct{ Wallet miniadmin.Wallet }](t, c, "GET", points, "", token, 200).Wallet
		if w.Held != 0 || w.Balance != view.Match.Players[members[seat].ID].Balance {
			t.Fatal(w)
		}
		total += w.Balance
	}
	if total != 3*20+500-1 {
		t.Fatal(total)
	}
}

func TestPointsMatchHoldemPlayAndSettleHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	client, root := f.Server.Client(), f.Server.URL+"/api/v1/miniprogram"
	tokens := []string{f.AdminToken, f.MemberToken}
	ctx, db := context.Background(), f.Store.MiniAdmin()
	for _, key := range []string{"holdem", "add-guide"} {
		entry, err := db.GetFeature(ctx, key)
		if err != nil {
			t.Fatal(err)
		}
		placement := "home"
		if key == "add-guide" {
			placement = "points"
		}
		if _, err = db.UpdateFeature(ctx, key, f.AdminID, entry.Revision, miniadmin.FeatureSettings{
			Enabled: true, Audience: "all", VisiblePlacements: []string{placement},
		}); err != nil {
			t.Fatal(err)
		}
	}
	for _, token := range tokens {
		requestJSON[map[string]any](t, client, "POST", root+"/points/sign", "{}", token, 200)
	}
	api := root + "/holdem?placement=home"
	var room score.HoldemView
	post := func(seat int, cmd score.HoldemCommand) {
		t.Helper()
		room = scoreRequestJSON[score.HoldemView](t, client, "POST", api, cmd, tokens[seat], 200)
	}
	post(0, score.HoldemCommand{BigBlind: 2, TurnSeconds: 30, BattleCommand: score.BattleCommand{
		Action: "create", RequestID: "create", Name: "甲", Title: "友谊赛", Password: "1234", Limit: 4, Cap: 20, PointsMatch: true,
	}})
	post(1, score.HoldemCommand{BattleCommand: score.BattleCommand{
		Action: "join", RequestID: "join", Name: "乙", Invite: room.Invite, PointsMatch: true,
	}})
	act := func(seat int, action, request string) {
		t.Helper()
		cmd := score.HoldemCommand{RoomID: room.RoomID, LobbyID: room.LobbyID, PlayVersion: room.PlayVersion,
			BattleCommand: score.BattleCommand{Action: action, RequestID: request, Code: room.Code, Version: room.Version, Yes: true}}
		if room.Hand != nil {
			cmd.HandNo, cmd.TurnID = room.Hand.Number, room.Hand.TurnID
		}
		if room.Rematch != nil {
			cmd.PollID = room.Rematch.ID
		}
		post(seat, cmd)
	}
	act(1, "ready", "ready")
	act(0, "start", "start")
	one := 1
	prop := score.HoldemCommand{RoomID: room.RoomID, BattleCommand: score.BattleCommand{
		Action: "prop", Code: room.Code, VoiceEpoch: room.VoiceEpoch, RequestID: "gift",
		PropID: "slipper", TargetSeat: &one, ExpectedUsePrice: &one, ChatAfter: new(int64),
	}}
	gift := scoreRequestJSON[score.PropResult](t, client, "POST", api, prop, tokens[0], 200)
	if gift.Charged != 1 || gift.Balance != 19-room.Hand.Players[0].Paid {
		t.Fatal(gift)
	}
	guide := root + "/points/add-guide"
	body := map[string]any{"game": "holdem", "roomId": room.RoomID, "code": room.Code, "placement": "points", "added": false}
	scoreRequestJSON[score.MatchGuideResult](t, client, "POST", guide, body, tokens[0], 200)
	body["added"] = true
	result := scoreRequestJSON[score.MatchGuideResult](t, client, "POST", guide, body, tokens[0], 200)
	if result.TableBalance != gift.Balance+500 || result.Gain != 500 || result.Balance != 0 {
		t.Error(result)
	}
	act(0, "sync", "sync")
	act(room.Hand.Turn, "fold", "fold-first")
	act(0, "rematch", "invite")
	if room.Rematch == nil || room.Hand.Number != 1 || len(room.Rematch.Yes) != 1 {
		t.Fatal("missing invitation")
	}
	act(1, "respond", "accept")
	if room.Hand.Number != 2 || room.Rematch != nil {
		t.Fatal("did not start hand two")
	}
	act(room.Hand.Turn, "fold", "fold-second")
	members := room.Members
	act(0, "settle", "settle")
	if room.Final == nil || !room.Match.Done || room.Match.Completed != 2 {
		t.Fatal(room)
	}
	total := 0
	for seat, token := range tokens {
		wallet := requestJSON[struct{ Wallet miniadmin.Wallet }](t, client, "GET", root+"/points", "", token, 200).Wallet
		if wallet.Held != 0 || wallet.Balance != room.Match.Players[members[seat].ID].Balance {
			t.Fatal(wallet)
		}
		total += wallet.Balance
	}
	if total != 20+20+500-1 {
		t.Fatal(total)
	}
}
