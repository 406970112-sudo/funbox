package httpapi

import (
	"context"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestJokerEntryAndRoomIsolation(t *testing.T) {
	server, users := battleTestServer(t)
	ctx := context.Background()
	admin := users.MiniAdmin()
	base := server.URL + "/api/v1/miniprogram/"
	endpoint := base + "joker?placement=home"
	other := base + "three-card?placement=home"
	post := func(token string, c score.BattleCommand, status int) score.BattleView {
		t.Helper()
		return scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, c, token, status)
	}
	post("", score.BattleCommand{Action: "guest"}, 403)
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}}
	f, err := admin.UpdateFeature(ctx, "joker", "operator", 0, settings)
	if err != nil {
		t.Fatal(err)
	}
	register := func(phone string) string {
		t.Helper()
		user, err := users.Register(ctx, phone, "1", phone[len(phone)-2:], "问题", "答案")
		if err != nil {
			t.Fatal(err)
		}
		return user.AccessToken
	}
	host, friend := register("13800138001"), register("13800138002")
	create := score.BattleCommand{Action: "create", RequestID: "jk-create", Title: "巡演", Password: "1234", Limit: 2}
	room := post(host, create, 200)
	image := scoreRequestJSON[score.InviteCodeResult](t, server.Client(), "POST", endpoint, score.BattleCommand{Action: "qr", Code: room.Code}, host, 200)
	if image.InviteScene != "jk_h_"+room.Invite || len(room.Invite) != 22 {
		t.Fatal(image)
	}
	sync := score.BattleCommand{Action: "sync", Code: room.Code}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", other, sync, host, 404)
	room = post(friend, score.BattleCommand{Action: "join", Invite: room.Invite, RequestID: "jk-join"}, 200)
	room = post(friend, score.BattleCommand{Action: "ready", Code: room.Code, Yes: true, Version: room.Version, RequestID: "jk-ready"}, 200)
	room = post(host, score.BattleCommand{Action: "start", Code: room.Code, Version: room.Version, RequestID: "jk-start"}, 200)
	if room.Joker == nil || room.Joker.Seed == 0 || room.VoiceEpoch != post(friend, sync, 200).VoiceEpoch {
		t.Fatal(room)
	}
	var after int64
	chat := score.BattleCommand{Action: "chat", Code: room.Code, VoiceEpoch: room.VoiceEpoch, RequestID: "jk-chat", Text: "加油", ChatAfter: &after}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", other, chat, host, 403)
	if len(post(host, chat, 200).Messages) != 1 {
		t.Fatal("missing chat")
	}
	voice := score.BattleCommand{Action: "voice", Code: room.Code, VoiceEpoch: room.VoiceEpoch}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", other, voice, host, 403)
	ticket := scoreRequestJSON[map[string]string](t, server.Client(), "POST", endpoint, voice, friend, 200)
	transport := base + "joker/voice"
	open := voiceHTTPCommand{Action: "open", Ticket: ticket["ticket"]}
	session := scoreRequestJSON[map[string]string](t, server.Client(), "POST", transport, open, "", 200)["session"]
	if session == "" {
		t.Fatal("no voice session")
	}
	poll := voiceHTTPCommand{Action: "poll", Session: session}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", base+"three-card/voice", poll, "", 410)
	// Neither an independent score nor a score smuggled inside a decision can enter the replay.
	for _, extra := range []map[string]any{{"score": 999}, {"jokerMove": map[string]any{"kind": "play", "seq": 1, "seed": room.Joker.Seed, "total": 999}}} {
		extra["action"], extra["code"], extra["requestId"] = "move", room.Code, "fake"
		scoreRequestJSON[map[string]any](t, server.Client(), "POST", endpoint, extra, host, 400)
	}
	settings.Enabled = false
	if _, err = admin.UpdateFeature(ctx, "joker", "operator", f.Revision, settings); err != nil {
		t.Fatal(err)
	}
	post(host, create, 403)
	zero, one := 0, 1
	move := score.BattleCommand{Action: "move", Code: room.Code, RequestID: "jk-move", JokerMove: &score.JokerMove{Seed: room.Joker.Seed, Seq: 1, Kind: "move", From: &zero, To: &one}}
	room = post(host, move, 200)
	if room.Joker.Moves[0].Kind != "move" || len(post(friend, sync, 200).Joker.Moves) != 0 {
		t.Fatal(room.Joker)
	}
	leave := score.BattleCommand{Action: "leave", Code: room.Code, Version: room.Version, RequestID: "jk-leave"}
	room = post(friend, leave, 200)
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", transport, poll, "", 410)
	leave.Version = room.Version
	room = post(host, leave, 200)
	if room.Final == nil || room.Joker.Phase != "finished" || post(friend, sync, 200).Joker.Players[0].Phase != "left" {
		t.Fatal(room)
	}
}
