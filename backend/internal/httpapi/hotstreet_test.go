package httpapi

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
)

func TestHotstreetRoomAdmission(t *testing.T) {
	server, svc := battleTestServer(t)
	dial := func(from string, resume bool, want int) zombieClient {
		t.Helper()
		header := http.Header{}
		if resume {
			header.Set("X-Hotstreet-Resume", "1")
		}
		conn, res, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/api/v1/miniprogram/hotstreet/ws?from="+from, header)
		if res == nil || res.StatusCode != want || (want == 101) != (err == nil) {
			t.Fatalf("unexpected handshake: %v %v", res, err)
		}
		res.Body.Close()
		if conn != nil {
			t.Cleanup(func() { conn.Close() })
		}
		return zombieClient{t, conn}
	}
	dial("home", false, 403)
	dial("recent&from=discover", false, 400)
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"recent", "discover"}}
	ctx := context.Background()
	f, err := svc.MiniAdmin().UpdateFeature(ctx, "hotstreet", "operator", 0, settings)
	if err != nil {
		t.Fatal(err)
	}
	dial("home", false, 403)
	a := dial("recent", false, 101)
	a.send(map[string]any{"type": "create", "protocol": 1})
	hello := a.receive("welcome")
	if hello["invite"] == hello["token"] || hello["side"] != float64(0) {
		t.Fatal("missing private seat")
	}
	a.receive("state")
	join := map[string]any{"type": "join", "protocol": 1, "invite": hello["invite"]}
	wrong := dial("discover", false, 101)
	wrong.send(join)
	wrong.receive("error")
	b := dial("recent", false, 101)
	b.send(join)
	guest := b.receive("welcome")
	if guest["token"] == hello["token"] || guest["side"] != float64(1) {
		t.Fatal("invalid opponent")
	}
	b.receive("state")
	a.receive("state")
	for _, msg := range []map[string]any{join, {"type": "resume", "protocol": 1, "invite": hello["invite"], "token": hello["invite"]}} {
		extra := dial("recent", false, 101)
		extra.send(msg)
		extra.receive("error")
	}
	b.send(map[string]any{"type": "stage", "value": 2})
	b.send(map[string]any{"type": "pick", "value": 0})
	b.receive("notice")
	b.send(map[string]any{"type": "pick", "value": 14})
	if state := a.receive("state"); state["stage"] != float64(5) || state["players"].([]any)[1] != float64(14) {
		t.Fatal(state)
	}
	b.receive("state")
	settings.Maintenance = true
	if _, err := svc.MiniAdmin().UpdateFeature(ctx, "hotstreet", "operator", f.Revision, settings); err != nil {
		t.Fatal(err)
	}
	dial("recent", false, 503)
	trespass := dial("recent", true, 101)
	trespass.send(map[string]any{"type": "create", "protocol": 1})
	trespass.receive("error")
	a.send(map[string]any{"type": "ready", "value": 1})
	b.receive("end")
}

func TestStreetClockAndResume(t *testing.T) {
	hub := newStreetHub()
	ctx := context.Background()
	peer := func() *arcadePeer { return &arcadePeer{out: make(chan any, 128), stop: make(chan any, 1)} }
	a, b := peer(), peer()
	r, _, problem := hub.attach(ctx, a, streetMessage{Type: "create", Protocol: 1}, "discover", "a", "", false)
	if problem != "" {
		t.Fatal(problem)
	}
	join := streetMessage{Type: "join", Invite: r.invite, Protocol: 1}
	if _, _, err := hub.attach(ctx, b, join, "discover", "a", "", false); err == "" {
		t.Fatal("self join")
	}
	if _, _, err := hub.attach(ctx, b, join, "discover", "b", "", false); err != "" {
		t.Fatal(err)
	}
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"discover"}}
	policies := arcadePolicies{"release": {FeatureSettings: settings}}
	act := func(i int, m streetMessage) {
		t.Helper()
		if !hub.action(r, i, r.seats[i].peer, m, policies) {
			t.Fatalf("action rejected: %v", m)
		}
	}
	act(0, streetMessage{Type: "ready", Value: 1})
	act(1, streetMessage{Type: "ready", Value: 1})
	if r.Phase != "load" {
		t.Fatal("both clients must load")
	}
	act(1, streetMessage{Type: "loaded", Serial: 1})
	hub.step(time.Now(), nil)
	if r.Phase != "load" {
		t.Fatal("started without host")
	}
	act(0, streetMessage{Type: "loaded", Serial: 1})
	for i := 0; i < streetIntro; i++ {
		hub.step(time.Now(), nil)
	}
	if r.Frame != 0 || r.Phase != "play" {
		t.Fatal("countdown")
	}
	input := streetMessage{Type: "input", Serial: 1, Seq: 1, Ops: []int{1, -2}}
	act(1, input)
	act(1, input)
	act(0, streetMessage{Type: "input", Serial: 1, Seq: 1, Ops: []int{2, -1}})
	hub.step(time.Now(), nil)
	if ops := r.history[1].Ops; len(ops[1]) != 2 || ops[0][0] != 2 || ops[1][0] != 1 {
		t.Fatal("incorrect input order", ops)
	}
	hub.detach(r, 1, b)
	hub.step(time.Now(), nil)
	if r.Frame != 1 {
		t.Fatal("clock ran while disconnected")
	}
	resume := streetMessage{Type: "resume", Protocol: 1, Invite: r.invite, Token: r.seats[1].token, Serial: 1, Frame: 0}
	if _, _, err := hub.attach(ctx, peer(), resume, "discover", "c", "", true); err == "" {
		t.Fatal("token reused under another account")
	}
	c := peer()
	if _, _, err := hub.attach(ctx, c, resume, "discover", "b", "", true); err != "" {
		t.Fatal(err)
	}
	<-c.out
	replay := (<-c.out).(map[string]any)
	if replay["type"] != "replay" || replay["frames"].([]*streetTick)[0].Frame != 1 {
		t.Fatal(replay)
	}
	hub.step(time.Now(), nil)
	if r.Frame != 2 || r.history[2].Ops[0][0] != 0 {
		t.Fatal("stale press on reconnect")
	}
	act(0, streetMessage{Type: "result", Serial: 1, Report: &streetReport{Tick: 1, HP: [2]int{55, 0}, Winner: 0}})
	if len(r.Records) > 0 {
		t.Fatal("one player awarded a win")
	}
	if hub.action(r, 1, c, streetMessage{Type: "result", Serial: 1, Report: &streetReport{Tick: 1, HP: [2]int{0, 92}, Winner: 1}}, policies) || len(hub.rooms) > 0 {
		t.Fatal("conflicting results accepted")
	}
}

func TestStreetInputLimits(t *testing.T) {
	for _, ops := range [][]int{nil, {2048}, {-13}, {3}, {12}, make([]int, 33)} {
		if validStreetInput(ops) {
			t.Fatal("invalid pad event accepted", ops)
		}
	}
	if !validStreetInput([]int{0, 5, 10, -1, -12, 16}) {
		t.Fatal("valid pad events rejected")
	}
}

func TestStreetSharingAndSilentConnection(t *testing.T) {
	h := newStreetHub()
	ctx := context.Background()
	peer := func() *arcadePeer { return &arcadePeer{out: make(chan any, 16), stop: make(chan any, 1)} }
	a, b := peer(), peer()
	stage := 3
	r, _, err := h.attach(ctx, a, streetMessage{Type: "create", Protocol: 1, Value: 14, Stage: &stage}, "home", "host", "", false)
	if err != "" || r.Occupied || r.Players[0] != 14 || r.Stage != 3 {
		t.Fatalf("host selections were lost: %s", err)
	}
	h.action(r, 0, a, streetMessage{Type: "pick", Value: 15}, nil)
	if r.Players != [2]int{15, 14} {
		t.Fatalf("unclaimed seat blocked selection: %v", r.Players)
	}
	h.detach(r, 0, a)
	if _, _, err := h.attach(ctx, b, streetMessage{Type: "join", Protocol: 1, Invite: r.invite}, "home", "guest", "", false); err != "" || !r.Occupied || r.paired() {
		t.Fatalf("could not join while host was sharing: %s", err)
	}
	a = peer()
	if _, _, err := h.attach(ctx, a, streetMessage{Type: "resume", Protocol: 1, Invite: r.invite, Token: r.seats[0].token}, "home", "host", "", false); err != "" || !r.paired() {
		t.Fatalf("could not restore host: %s", err)
	}
	r.countdown()
	r.Frame = 7
	r.seats[0].heard = time.Now().Add(-5 * time.Second)
	r.seats[1].heard = r.seats[0].heard
	h.action(r, 1, b, streetMessage{Type: "heartbeat"}, nil)
	h.step(time.Now(), nil)
	if r.Online != [2]bool{false, true} || r.Frame != 7 || !r.Occupied {
		t.Fatal("lost connection did not pause play and reserve both seats")
	}
	h.step(r.seats[0].offline.Add(streetGrace+time.Second), nil)
	if len(h.rooms) != 0 {
		t.Fatal("abandoned room did not expire")
	}
}
