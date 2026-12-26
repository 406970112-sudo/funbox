package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestPropsHTTPGuestLoginKeepsSeat(t *testing.T) {
	s, auth := battleTestServer(t)
	root := s.URL + "/api/v1"
	client := s.Client()
	registered := scoreRequestJSON[sessionResponse](t, client, "POST", root+"/auth/register", map[string]any{"username": "13800138001", "password": "password-123", "displayName": "Host", "securityQuestion": "Question?", "securityAnswer": "Answer"}, "", 201)
	token := registered.AccessToken
	ctx := context.Background()
	db := auth.MiniAdmin()
	catalog := requestJSON[miniadmin.PropCatalog](t, client, "GET", root+"/miniprogram/props/catalog", "", "", 200)
	if len(catalog.Props) != 76 {
		t.Fatal(catalog)
	}
	admin := root + "/mini-admin/props"
	requestJSON[map[string]any](t, client, "GET", admin, "", token, 403)
	if err := db.BootstrapOwner(ctx, registered.User.ID); err != nil {
		t.Fatal(err)
	}
	cfg := requestJSON[miniadmin.PropConfig](t, client, "GET", admin, "", token, 200)
	requestJSON[map[string]any](t, client, "PUT", admin, `{"revision":1,"items":[{"id":"tomato","enabled":true}]}`, token, 400)
	cfg.Items[2].Use = 0
	cfg.Items[2].Group = "送礼"
	cfg.Items[2].Number = 99
	raw, _ := json.Marshal(cfg)
	cfg = requestJSON[miniadmin.PropConfig](t, client, "PUT", admin, string(raw), token, 200)
	if cfg.Revision != 2 || len(cfg.Changes) != 1 || cfg.Items[2].Group != "送礼" || cfg.Items[2].Number != 3 {
		t.Fatal(cfg)
	}
	requestJSON[map[string]any](t, client, "PUT", admin, string(raw), token, 409)
	if _, err := db.Sign(ctx, registered.User.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	path := root + "/miniprogram/three-card?placement=home"
	room := scoreRequestJSON[score.BattleView](t, client, "POST", path, score.BattleCommand{Action: "create", Title: "好友房", Name: "房主", Password: "3256", Cap: 10, Limit: 6, RequestID: "create"}, token, 200)
	post := func(cmd score.BattleCommand, login bool, status int) []byte {
		t.Helper()
		b, _ := json.Marshal(cmd)
		req, _ := http.NewRequest("POST", path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{4}, 32)))
		if login {
			req.Header.Set("Authorization", "Bearer "+token)
			req.Header.Set("X-Battle-Seat", "guest")
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body json.RawMessage
		if err = json.NewDecoder(res.Body).Decode(&body); err != nil || res.StatusCode != status {
			t.Fatalf("expected %d, got %d %s: %v", status, res.StatusCode, body, err)
		}
		return body
	}
	var guest score.BattleView
	if err := json.Unmarshal(post(score.BattleCommand{Action: "join", Invite: room.Invite, Name: "游客", RequestID: "guest1"}, false, 200), &guest); err != nil {
		t.Fatal(err)
	}
	zero, one := 0, 1
	var after int64
	c := score.BattleCommand{Action: "prop", RequestID: "paid", PropID: "tomato", TargetSeat: &zero, VoiceEpoch: guest.VoiceEpoch, Code: room.Code, ChatAfter: &after, ExpectedUsePrice: &one}
	post(c, false, 401)
	c.ExpectedUsePrice = &zero
	if !bytes.Contains(post(c, true, 409), []byte("prop_price_changed")) {
		t.Fatal("no price check")
	}
	c.ExpectedUsePrice = &one
	for _, charged := range []int{1, 0} {
		var result score.PropResult
		if err := json.Unmarshal(post(c, true, 200), &result); err != nil || result.Balance != 19 || result.Charged != charged || len(result.Messages) != 1 || result.Messages[0].Seat != guest.Me {
			t.Fatal(result, err)
		}
	}
	c.RequestID = "spam"
	post(c, true, 429)
	c.PropID = "rose"
	c.ExpectedUsePrice = &zero
	c.RequestID = "free"
	time.Sleep(810 * time.Millisecond)
	var rose score.PropResult
	if err := json.Unmarshal(post(c, false, 200), &rose); err != nil {
		t.Fatal(err)
	}
	reply := score.BattleCommand{Action: "prop", RequestID: "counter", PropID: "heart", TargetSeat: &one, VoiceEpoch: guest.VoiceEpoch, Code: room.Code, ChatAfter: &rose.Sequence, ExpectedUsePrice: &zero, PropReplyTo: rose.Sequence}
	for range 2 {
		answer := scoreRequestJSON[score.PropResult](t, client, "POST", path, reply, token, 200)
		if len(answer.Messages) != 1 || answer.Messages[0].ReplyTo != rose.Sequence || answer.Charged != 0 || answer.Balance != 19 {
			t.Fatal(answer)
		}
	}
	reply.RequestID = "wrong-reply"
	reply.PropID = "shield"
	scoreRequestJSON[map[string]any](t, client, "POST", path, reply, token, 409)
	wallet, err := db.Wallet(ctx, registered.User.ID, time.Now())
	if err != nil || wallet.Balance != 19 || len(wallet.History) != 2 {
		t.Fatal(wallet, err)
	}
	unlock := root + "/miniprogram/props/unlock"
	requestJSON[map[string]any](t, client, "POST", unlock, `{"propId":"bomb","expectedUnlockPrice":20,"requestId":"b"}`, token, 409)
	requestJSON[map[string]any](t, client, "POST", unlock, `{"propId":"bomb","expectedUnlockPrice":20,"requestId":"b"}`, "", 401)
}

func TestDirectedTeaReplyUsesManagedPrice(t *testing.T) {
	s, auth := battleTestServer(t)
	ctx := context.Background()
	root := s.URL + "/api/v1"
	client := s.Client()
	db := auth.MiniAdmin()
	register := func(phone, name string) sessionResponse {
		t.Helper()
		return scoreRequestJSON[sessionResponse](t, client, "POST", root+"/auth/register", map[string]any{
			"username": phone, "password": "password-123", "displayName": name,
			"securityQuestion": "Question?", "securityAnswer": "Answer",
		}, "", 201)
	}
	a, b := register("13800138001", "Host"), register("13800138002", "Guest")
	if _, err := db.Sign(ctx, b.User.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	path := root + "/miniprogram/three-card?placement=home"
	room := scoreRequestJSON[score.BattleView](t, client, "POST", path, score.BattleCommand{
		Action: "create", Title: "好友房", Name: "房主", Password: "3256", Cap: 10, Limit: 6, RequestID: "create",
	}, a.AccessToken, 200)
	guest := scoreRequestJSON[score.BattleView](t, client, "POST", path, score.BattleCommand{
		Action: "join", Invite: room.Invite, Name: "牌友", RequestID: "join",
	}, b.AccessToken, 200)
	var after int64
	zero, one := 0, 1
	tea := scoreRequestJSON[score.PropResult](t, client, "POST", path, score.BattleCommand{
		Action: "chat", Code: room.Code, RequestID: "tea", Sticker: 7, ChatTarget: &one, VoiceEpoch: guest.VoiceEpoch, ChatAfter: &after,
	}, a.AccessToken, 200)
	if len(tea.Messages) != 1 || tea.Messages[0].Sticker != 7 || tea.Messages[0].PropID != "" {
		t.Fatal(tea.Messages)
	}
	after = tea.Messages[0].ID
	reply := score.BattleCommand{Action: "prop", Code: room.Code, RequestID: "tap", PropID: "tap", TargetSeat: &zero,
		VoiceEpoch: guest.VoiceEpoch, ChatAfter: &after, ExpectedUsePrice: &zero, PropReplyTo: after}
	for _, want := range []string{"prop_disabled", "prop_price_changed"} {
		cfg, err := db.PropConfig(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for i, p := range cfg.Items {
			if p.ID == "tap" {
				cfg.Items[i].Enabled, cfg.Items[i].Use = want != "prop_disabled", 1
			}
		}
		if err := db.UpdateProps(ctx, a.User.ID, cfg); err != nil {
			t.Fatal(err)
		}
		failure := scoreRequestJSON[map[string]any](t, client, "POST", path, reply, b.AccessToken, 409)
		if failure["error"] != want {
			t.Fatal(failure)
		}
	}
	reply.ExpectedUsePrice = &one
	for _, charge := range []int{1, 0} {
		got := scoreRequestJSON[score.PropResult](t, client, "POST", path, reply, b.AccessToken, 200)
		if got.Charged != charge || got.Balance != 19 || len(got.Messages) != 1 || got.Messages[0].ReplyFrom != "tea" ||
			got.Messages[0].ReplyTo != after || got.Messages[0].PropID != "tap" {
			t.Fatal(got)
		}
	}
	reply.RequestID = "another"
	if got := scoreRequestJSON[map[string]any](t, client, "POST", path, reply, b.AccessToken, 409); got["error"] != "prop_reply_expired" {
		t.Fatal(got)
	}
	if w, err := db.Wallet(ctx, b.User.ID, time.Now()); err != nil || w.Balance != 19 || len(w.History) != 2 || w.History[0].PropID != "tap" {
		t.Fatal(w, err)
	}
}
