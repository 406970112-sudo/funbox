package httpapi

import (
	"context"
	"slices"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestSangongHTTPEntryAndIsolation(t *testing.T) {
	server, users := battleTestServer(t)
	ctx := context.Background()
	admin := users.MiniAdmin()
	url := server.URL + "/api/v1/miniprogram/"
	endpoint := url + "sangong?placement=home"
	post := func(token string, c score.BattleCommand, status int) score.BattleView {
		t.Helper()
		return scoreRequestJSON[score.BattleView](t, server.Client(), "POST", endpoint, c, token, status)
	}
	post("", score.BattleCommand{Action: "guest"}, 403)
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}}
	f, err := admin.UpdateFeature(ctx, "sangong", "operator", 0, settings)
	if err != nil {
		t.Fatal(err)
	}
	var tokens []string
	for _, phone := range []string{"13800138001", "13800138002", "13800138003"} {
		user, err := users.Register(ctx, phone, "1", phone[len(phone)-2:], "问题", "答案")
		if err != nil {
			t.Fatal(err)
		}
		tokens = append(tokens, user.AccessToken)
	}
	host := tokens[0]
	create := score.BattleCommand{Action: "create", RequestID: "sg-create", Title: "好友局", Password: "1234", Limit: 3, Cap: 9999, Sangong: &score.SangongRules{Bank: "rotate"}}
	defaults := post(host, create, 200)
	if defaults.Sangong.XMode != "eight" || !slices.Equal(defaults.Sangong.Xs, []int{2, 3, 4, 5, 5, 6}) {
		t.Fatal("missing default multipliers", defaults.Sangong)
	}
	post(host, score.BattleCommand{Action: "close", Code: defaults.Code, Version: defaults.Version, RequestID: "sg-close"}, 200)
	create.RequestID, create.Sangong.XMode = "sg-custom", "custom"
	create.Sangong.Xs = []int{2, 3, 4, 5, 6, 7, 8}
	post(host, create, 400)
	create.Sangong.Xs = create.Sangong.Xs[:6]
	room := post(host, create, 200)
	if room.Cap != 9999 || room.Sangong == nil || room.Sangong.XMode != "custom" || !slices.Equal(room.Sangong.Xs, create.Sangong.Xs) {
		t.Fatal("bad room", room)
	}
	image := scoreRequestJSON[score.InviteCodeResult](t, server.Client(), "POST", endpoint, score.BattleCommand{Action: "qr", Code: room.Code}, host, 200)
	if image.InviteScene != "sg_h_"+room.Invite {
		t.Fatal("wrong qr", image)
	}
	// A room ID alone must never grant the other card game access.
	other := url + "three-card?placement=home"
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", other, score.BattleCommand{Action: "sync", Code: room.Code}, host, 404)
	initial := room
	for _, token := range tokens[1:] {
		post(token, score.BattleCommand{Action: "join", Invite: initial.Invite, RequestID: "sg-join"}, 200)
		room = post(token, score.BattleCommand{Action: "ready", Code: room.Code, Version: initial.Version, Yes: true, RequestID: "sg-ready"}, 200)
	}
	room = post(host, score.BattleCommand{Action: "start", Code: room.Code, Version: room.Version, RequestID: "sg-start"}, 200)
	voice := score.BattleCommand{Action: "voice", Code: room.Code, VoiceEpoch: room.VoiceEpoch}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", other, voice, host, 403)
	ticket := scoreRequestJSON[map[string]string](t, server.Client(), "POST", endpoint, voice, host, 200)
	if ticket["ticket"] == "" {
		t.Fatal("missing voice ticket")
	}
	var after int64
	chat := score.BattleCommand{Action: "chat", Code: room.Code, VoiceEpoch: room.VoiceEpoch, RequestID: "sg-chat", Text: "你好", ChatAfter: &after}
	scoreRequestJSON[map[string]string](t, server.Client(), "POST", other, chat, host, 403)
	if len(post(host, chat, 200).Messages) != 1 {
		t.Fatal("chat not delivered")
	}
	settings.Enabled = false
	if _, err = admin.UpdateFeature(ctx, "sangong", "operator", f.Revision, settings); err != nil {
		t.Fatal(err)
	}
	post(host, score.BattleCommand{Action: "create"}, 403)
	post(host, score.BattleCommand{Action: "start", Code: room.Code}, 403)
	bet := score.BattleCommand{Code: room.Code, Action: "bet", Version: room.Version, Wager: 9999, HandNo: 1, RequestID: "sg-bet"}
	for _, token := range tokens[1:] {
		room = post(token, bet, 200)
	}
	if room.Hand.Sangong.Phase != "reveal" || room.Hand.Deadline != room.Hand.Sangong.RevealAt+6000 || len(room.Hand.Players[room.Me].Cards) != 0 {
		t.Fatal("bet response exposed cards")
	}
	reveal := score.BattleCommand{Code: room.Code, Action: "reveal", Version: room.Version, HandNo: 1, RequestID: "sg-reveal"}
	post(host, reveal, 409)
	time.Sleep(time.Until(time.UnixMilli(room.Hand.Sangong.RevealAt)) + time.Millisecond)
	// A full sync is needed to see the private cards without a public version change.
	sync := score.BattleCommand{Action: "sync", Code: room.Code}
	for i, token := range tokens {
		private := post(token, sync, 200)
		for seat, p := range private.Hand.Players {
			if p.Seen != (seat < i) || (p.Kind != "") != p.Seen || (len(p.Cards) == 3) != (seat <= i) {
				t.Fatalf("wrong public/private hand for seat %d: %+v", i, p)
			}
		}
		room = post(token, reveal, 200)
	}
	if room.Hand.Turn != -1 || len(room.Records) != 1 {
		t.Fatal("entry closure interrupted active seats")
	}
	if !slices.Equal(room.Records[0].Sangong.Xs, create.Sangong.Xs) || room.Records[0].Sangong.XMode != "custom" {
		t.Fatal("record lost its multiplier snapshot")
	}
	post(host, score.BattleCommand{Action: "rematch", Code: room.Code, RequestID: "sg-next", Version: room.Version}, 403)
	done := post(host, score.BattleCommand{Action: "settle", Code: room.Code, Version: room.Version, RequestID: "sg-settle", Cents: 100}, 200)
	if done.Final == nil || done.Final.Cents != 100 {
		t.Fatal("entry closure blocked final statement")
	}
}
