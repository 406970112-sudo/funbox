package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/atelier"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

type atelierTestServer struct {
	t      *testing.T
	client *http.Client
	root   string
	admin  *miniadmin.Store
	owner  sessionResponse
}

func newAtelierTest(t *testing.T) *atelierTestServer {
	t.Helper()
	server, auth := battleTestServer(t)
	fixture := &atelierTestServer{t: t, client: server.Client(), root: server.URL + "/api/v1", admin: auth.MiniAdmin()}
	fixture.owner = fixture.register(1)
	if err := fixture.admin.BootstrapOwner(context.Background(), fixture.owner.User.ID); err != nil {
		t.Fatal(err)
	}
	return fixture
}
func (f *atelierTestServer) register(n int) sessionResponse {
	f.t.Helper()
	return scoreRequestJSON[sessionResponse](f.t, f.client, "POST", f.root+"/auth/register", map[string]any{
		"username": fmt.Sprintf("13800010%03d", n), "displayName": fmt.Sprintf("User%d", n),
		"password": "password-123", "securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
}
func (f *atelierTestServer) grant(user sessionResponse, points int) {
	f.t.Helper()
	if _, err := f.admin.AdminPoints(context.Background(), f.owner.User.ID, user.User.ID, &miniadmin.PointsAdjustment{Amount: points, RequestID: "grant" + user.User.ID}); err != nil {
		f.t.Fatal(err)
	}
}
func (f *atelierTestServer) query(user sessionResponse, path string, body any, status int) atelier.State {
	f.t.Helper()
	method := "GET"
	if body != nil {
		method = "POST"
	}
	return scoreRequestJSON[atelier.State](f.t, f.client, method, f.root+"/miniprogram/atelier/"+path, body, user.AccessToken, status)
}
func (f *atelierTestServer) buy(user sessionResponse, item string, days, price int, request string, status int) atelier.State {
	f.t.Helper()
	return f.query(user, "buy", atelier.Order{ID: item, Days: days, Expected: &price, Request: request}, status)
}

func TestAtelierHTTPWardrobeAndReports(t *testing.T) {
	f := newAtelierTest(t)
	u := f.register(2)
	other := f.register(3)
	ctx := context.Background()
	f.query(sessionResponse{}, "state", nil, 401)
	f.query(sessionResponse{}, "buy", map[string]any{}, 401)
	f.grant(u, 2200)
	if _, err := f.admin.Sign(ctx, u.User.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	if n := len(f.query(u, "state", nil, 200).Catalog); n != 96 {
		t.Fatal(n)
	}
	f.query(u, "buy", map[string]any{"id": "aqua", "requestId": "unknown", "price": 0}, 400)
	f.query(u, "buy", map[string]any{"id": "aqua", "requestId": "missing"}, 400)
	f.buy(u, "aqua", 90, 30, "attempt", 400)
	f.buy(u, "aqua", 0, 30, "attempt", 409)
	f.buy(u, "room-7", 0, 88, "attempt", 400)
	f.query(u, "equip", map[string]any{"id": "sakura"}, 403)
	s := f.buy(u, "aqua", 7, 30, "aqua-7", 200)
	if s.Balance != 2190 || s.Owned["aqua"].Until != s.Now+7*86400000 {
		t.Fatal(s.Balance, s.Owned)
	}
	s = f.buy(u, "aqua", 7, 30, "aqua-7", 200)
	if s.Balance != 2190 {
		t.Fatal("retried purchase charged twice")
	}
	f.buy(u, "sun", 7, 30, "aqua-7", 409)
	worn := f.query(u, "equip", map[string]any{"id": "aqua"}, 200)
	if worn.Equipped["frame"] != "aqua" {
		t.Fatal(worn.Equipped)
	}
	looks := scoreRequestJSON[struct{ Looks atelier.Looks }](t, f.client, "GET", f.root+"/miniprogram/atelier/looks?ids="+u.User.ID, nil, other.AccessToken, 200)
	if looks.Looks[u.User.ID]["frame"] != "aqua" {
		t.Fatal(looks)
	}
	saved := f.query(u, "favorite", map[string]any{"id": "aqua", "saved": true}, 200)
	if !slices.Equal(saved.Saved, []string{"aqua"}) {
		t.Fatal(saved.Saved)
	}
	f.buy(u, "pass-week", 7, 100, "pass", 200)
	f.query(u, "equip", map[string]any{"id": "luna"}, 403)
	f.query(u, "equip", map[string]any{"id": "spring"}, 403)
	f.query(u, "equip", map[string]any{"id": "sakura"}, 200)
	f.buy(u, "skin-paws", 0, 280, "skin", 200)
	f.query(u, "equip", map[string]any{"id": "skin-paws"}, 200)
	s = f.query(u, "equip", map[string]any{"id": "all", "remove": true}, 200)
	if len(s.Equipped) != 1 || s.Equipped["skin-paws"] != "skin-paws" {
		t.Fatal(s.Equipped)
	}
	f.buy(u, "skin-paws", 0, 280, "dup", 409)

	statsURL := f.root + "/mini-admin/atelier/stats?days=7"
	scoreRequestJSON[any](t, f.client, "GET", statsURL, nil, u.AccessToken, 403)
	report := scoreRequestJSON[atelier.Report](t, f.client, "GET", statsURL, nil, f.owner.AccessToken, 200)
	if report.Spent != 410 || report.Issued != 20 || report.Net != -390 || report.Rate != 2050 || len(report.Sales) != 3 || len(report.Daily) != 7 || report.Balances[0].Count != 2 {
		t.Fatalf("accounting: %+v", report)
	}
	wallet, err := f.admin.Wallet(ctx, u.User.ID, time.Now())
	if err != nil || wallet.Balance != 1810 || len(wallet.Owned) > 0 || wallet.History[0].Source != "atelier" || wallet.History[0].TaskLabel != "星河旅猫" {
		t.Fatal(wallet, err)
	}
	ledger, err := f.admin.AdminPointsLedger(ctx, f.owner.User.ID, u.User.ID, "", 0, 10)
	if err != nil || ledger.Entries[0].Balance != wallet.Balance || ledger.Entries[0].Source != "atelier" || ledger.Entries[0].PropID != "skin-paws" {
		t.Fatal(ledger, err)
	}
	f.query(u, "equip", map[string]any{"id": "aqua"}, 200)
	feature, err := f.admin.GetFeature(ctx, atelier.Wardrobe)
	if err != nil {
		t.Fatal(err)
	}
	feature.Audience = "vip"
	feature, err = f.admin.UpdateFeature(ctx, feature.ID, f.owner.User.ID, feature.Revision, feature.FeatureSettings)
	if err != nil {
		t.Fatal(err)
	}
	f.query(u, "equip", map[string]any{"id": "aqua"}, 403)
	f.buy(u, "aqua", 30, 100, "blocked", 403)
	s = f.query(u, "state", nil, 200)
	if len(s.Saved) != 0 || s.Equipped["frame"] != "" || s.Owned["aqua"].Until != 0 || slices.ContainsFunc(s.Catalog, func(p atelier.Product) bool { return p.Feature == atelier.Wardrobe }) {
		t.Fatal("restricted wardrobe leaked")
	}
	feature.Maintenance = true
	if _, err = f.admin.UpdateFeature(ctx, feature.ID, f.owner.User.ID, feature.Revision, feature.FeatureSettings); err != nil {
		t.Fatal(err)
	}
	f.buy(u, "aqua", 30, 100, "blocked", 503)
	f.query(u, "favorite", map[string]any{"id": "aqua", "saved": false}, 503)
}

func TestAtelierFriendGiftAndMeetup(t *testing.T) {
	f := newAtelierTest(t)
	sender := f.register(2)
	peer := f.register(3)
	f.grant(sender, 1000)
	f.grant(peer, 100)
	order := map[string]any{"id": "cloud", "requestId": "gift", "days": 7, "expectedPrice": 30, "recipientId": peer.User.ID, "wish": "谢谢陪伴"}
	f.query(sender, "buy", order, 403)
	req := scoreRequestJSON[map[string]friendRequestResponse](t, f.client, "POST", f.root+"/friend-requests", map[string]string{"userId": peer.User.ID}, sender.AccessToken, 201)
	scoreRequestJSON[any](t, f.client, "POST", f.root+"/friend-requests/"+req["request"].ID+"/accept", map[string]any{}, peer.AccessToken, 200)
	friends := scoreRequestJSON[map[string][]map[string]string](t, f.client, "GET", f.root+"/miniprogram/atelier/friends", nil, sender.AccessToken, 200)
	if len(friends["friends"]) != 1 || friends["friends"][0]["id"] != peer.User.ID || friends["friends"][0]["username"] != "" {
		t.Fatal(friends)
	}
	order["wish"] = "free text"
	f.query(sender, "buy", order, 400)
	order["wish"] = "谢谢陪伴"
	for range 2 {
		s := f.query(sender, "buy", order, 200)
		if s.Balance != 970 || s.Owned["cloud"].Until != 0 {
			t.Fatal(s.Balance, s.Owned)
		}
	}
	s := f.query(peer, "state", nil, 200)
	if s.Balance != 100 || s.Owned["cloud"].Until <= s.Now || len(s.Gifts) != 1 || s.Gifts[0].Wish != "谢谢陪伴" || s.Gifts[0].SenderID != sender.User.ID {
		t.Fatal(s.Balance, s.Gifts)
	}
	order["recipientId"] = sender.User.ID
	f.query(sender, "buy", order, 409)
	order["requestId"] = "myself"
	f.query(sender, "buy", order, 403)
	order["recipientId"] = peer.User.ID
	order["id"] = "skin-paws"
	order["days"] = 0
	order["expectedPrice"] = 280
	f.query(sender, "buy", order, 400)
	order["id"] = "gift-friend"
	order["expectedPrice"] = 30
	f.query(sender, "buy", order, 200)

	meet := scoreRequestJSON[score.Meetup](t, f.client, "POST", f.root+"/miniprogram/meetups", map[string]any{
		"requestId": "picnic", "title": "周末", "kind": "other", "startsAt": time.Now().Add(time.Hour), "place": "茶馆", "capacity": 3,
	}, sender.AccessToken, 201)
	invitation := map[string]any{"id": "tool-meetup", "meetupId": meet.ID, "expectedPrice": 20, "requestId": "invitation"}
	f.query(peer, "buy", invitation, 403)
	s = f.query(sender, "buy", invitation, 200)
	if _, ok := s.Owned["tool-meetup"]; !ok {
		t.Fatal(s.Owned)
	}
	if _, ok := f.query(sender, "state?meetupId=other", nil, 200).Owned["tool-meetup"]; ok {
		t.Fatal("meetup entitlement leaked")
	}
	invitation["requestId"] = "duplicate"
	f.query(sender, "buy", invitation, 409)
}

func TestAtelierRoomThemeGiftsHistory(t *testing.T) {
	f := newAtelierTest(t)
	players := []sessionResponse{f.register(2), f.register(3), f.register(4)}
	host := players[0]
	f.grant(host, 1000)
	f.grant(players[1], 100)
	run := func(index int, c score.BattleCommand, status int) score.BattleView {
		t.Helper()
		return scoreRequestJSON[score.BattleView](t, f.client, "POST", f.root+"/miniprogram/three-card?placement=home", c, players[index].AccessToken, status)
	}
	room := run(0, score.BattleCommand{Action: "create", Title: "测试场", Name: "甲", RequestID: "room", Cap: 10, Limit: 4, Password: "3256"}, 200)
	code := room.Code
	get := func(user sessionResponse, after int64, status int) atelier.RoomState {
		t.Helper()
		return scoreRequestJSON[atelier.RoomState](t, f.client, "GET", f.root+"/miniprogram/atelier/room?roomId="+code+"&after="+strconv.FormatInt(after, 10), nil, user.AccessToken, status)
	}
	get(players[1], 0, 403)
	get(f.owner, 0, 403)
	for j := 1; j < 3; j++ {
		room = run(j, score.BattleCommand{Action: "join", Invite: room.Invite, Name: fmt.Sprintf("玩家%d", j), RequestID: "join"}, 200)
		room = run(j, score.BattleCommand{Action: "ready", Yes: true, Code: code, Version: room.Version, RequestID: "ready"}, 200)
		room = run(0, score.BattleCommand{Action: "sync", Code: code}, 200)
	}
	gift := map[string]any{"roomId": code, "id": "gift-cat", "requestId": "gift", "expectedPrice": 128}
	f.query(host, "buy", gift, 403)
	price := 10
	start := score.BattleCommand{Action: "start", Code: code, Version: room.Version, RequestID: "start", AtelierTheme: &atelier.Theme{ID: "room-7", Expected: &price}}
	run(0, start, 409)
	if s := get(host, 0, 200); s.Balance != 1000 || s.ThemeID != 0 {
		t.Fatal(s)
	}
	price = 88
	for range 2 {
		room = run(0, start, 200)
		if room.Hand == nil {
			t.Fatal("deal missing")
		}
	}
	if s := get(host, 0, 200); s.Balance != 912 || s.ThemeID != 7 || len(s.Looks) != 3 {
		t.Fatal(s)
	}
	poster := map[string]any{"roomId": code, "id": "tool-poster", "requestId": "poster", "expectedPrice": 20}
	f.query(host, "buy", poster, 403)
	f.query(f.owner, "buy", gift, 403)
	f.query(players[2], "buy", gift, 409)
	for range 2 {
		if s := f.query(host, "buy", gift, 200); s.Balance != 784 {
			t.Fatal(s.Balance)
		}
	}
	seen := get(players[1], 0, 200)
	if len(seen.Events) != 1 || seen.Events[0].ID != "gift-cat" || seen.Events[0].SenderID != strconv.Itoa(room.Members[0].ID) {
		t.Fatal(seen)
	}
	raw, _ := json.Marshal(seen)
	if strings.Contains(string(raw), host.User.ID) || strings.Contains(string(raw), room.ChatID) {
		t.Fatal("private identifiers in room projection", string(raw))
	}
	if len(get(players[1], seen.Events[0].Seq, 200).Events) != 0 {
		t.Fatal("duplicate event")
	}
	for room.Hand.Turn >= 0 {
		room = run(room.Hand.Turn, score.BattleCommand{Action: "fold", Code: code, Version: room.Version, RequestID: fmt.Sprintf("fold%d", room.Version)}, 200)
	}
	room = run(0, score.BattleCommand{Action: "settle", Cents: 100, Code: code, Version: room.Version, RequestID: "settle"}, 200)
	if room.Final == nil {
		t.Fatal("settlement missing")
	}
	f.query(host, "buy", poster, 200)
	poster["requestId"] = "second"
	f.query(host, "buy", poster, 409)
	if !get(host, 0, 200).Poster || get(players[1], 0, 200).Poster {
		t.Fatal("poster scope")
	}
	year := time.UnixMilli(room.Final.SettledAt).In(time.FixedZone("CST", 28800)).Year()
	yearURL := f.root + "/miniprogram/atelier/year?id=tool-year&year=" + strconv.Itoa(year)
	scoreRequestJSON[any](t, f.client, "GET", yearURL, nil, host.AccessToken, 403)
	f.query(host, "buy", map[string]any{"id": "tool-year", "year": year, "expectedPrice": 100, "requestId": "year"}, 200)
	y := scoreRequestJSON[atelier.YearReport](t, f.client, "GET", yearURL, nil, host.AccessToken, 200)
	if y.Matches != 1 || y.Days != 1 || len(y.Games) != 1 || len(y.Opponents) != 0 {
		t.Fatal(y)
	}
	f.query(host, "year?id=tool-year-rank&year="+strconv.Itoa(year), nil, 403)
}
