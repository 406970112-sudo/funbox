package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
)

type zombieClient struct {
	t *testing.T
	*websocket.Conn
}

func dialZombie(t *testing.T, base, query string, headers http.Header, want int) zombieClient {
	t.Helper()
	ws := "ws" + strings.TrimPrefix(base, "http") + "/api/v1/miniprogram/zombie/ws?" + query
	conn, resp, err := websocket.DefaultDialer.Dial(ws, headers)
	if resp == nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != want || (want == 101) != (err == nil) {
		t.Fatalf("websocket handshake: got %d, want %d, err=%v", resp.StatusCode, want, err)
	}
	if conn != nil {
		t.Cleanup(func() { conn.Close() })
	}
	return zombieClient{t, conn}
}

func (c zombieClient) send(msg map[string]any) {
	c.t.Helper()
	if err := c.WriteJSON(msg); err != nil {
		c.t.Fatal(err)
	}
}

func (c zombieClient) receive(kind string) map[string]any {
	c.t.Helper()
	var m map[string]any
	c.SetReadDeadline(time.Now().Add(3 * time.Second))
	if err := c.ReadJSON(&m); err != nil {
		c.t.Fatalf("reading %s: %v", kind, err)
	}
	if m["type"] != kind {
		c.t.Fatalf("received %v, expected %s", m["type"], kind)
	}
	if kind == "error" && m["message"] == nil {
		c.t.Fatal("missing user-facing error")
	}
	if kind != "welcome" && (m["token"] != nil || m["invite"] != nil) {
		c.t.Fatal("private room credentials leaked")
	}
	return m
}

func TestZombieRoom(t *testing.T) {
	server, _ := battleTestServer(t)
	dial := func() zombieClient { return dialZombie(t, server.URL, "from=home", nil, 101) }
	host := dial()
	host.send(map[string]any{"type": "create"})
	a := host.receive("welcome")
	invite := a["invite"].(string)
	if a["role"] != float64(0) || a["paired"] != false || len(invite) < 24 || a["token"] == invite || len(a["token"].(string)) < 24 {
		t.Fatal("invalid host handshake")
	}
	join := map[string]any{"type": "join", "invite": invite}
	otherSource := dialZombie(t, server.URL, "from=discover", nil, 101)
	otherSource.send(join)
	otherSource.receive("error")
	guest := dial()
	guest.send(join)
	b := guest.receive("welcome")
	if b["role"] != float64(1) || b["paired"] != true || b["invite"] != invite || b["token"] == a["token"] || b["token"] == invite {
		t.Fatal("invalid guest handshake")
	}
	if host.receive("presence")["paired"] != true {
		t.Fatal("host didn't see arrival")
	}
	extra := dial()
	extra.send(join)
	extra.receive("error")

	for _, step := range []struct {
		from, to zombieClient
		kind     string
	}{
		{host, guest, "kit"}, {guest, host, "kit"}, {guest, host, "action"}, {host, guest, "frame"},
	} {
		step.from.send(map[string]any{"type": step.kind, "data": map[string]int{"seq": 42}, "token": "ignored", "invite": "ignored", "role": 9})
		m := step.to.receive(step.kind)
		if len(m) != 2 || m["data"].(map[string]any)["seq"] != float64(42) {
			t.Fatal("relay must deliver only the agreed envelope and data")
		}
	}

	guest.Close()
	if host.receive("presence")["paired"] != false {
		t.Fatal("host didn't see disconnect")
	}
	reuse := dial()
	reuse.send(join)
	reuse.receive("error")
	for _, m := range []map[string]any{
		{"type": "resume", "token": invite},
		{"type": "resume", "invite": "wrong", "token": b["token"]},
	} {
		fake := dial()
		fake.send(m)
		fake.receive("error")
	}

	restored := dial()
	restored.send(map[string]any{"type": "resume", "token": b["token"]})
	if r := restored.receive("welcome"); r["role"] != b["role"] || r["paired"] != true || r["invite"] != invite || host.receive("presence")["paired"] != true {
		t.Fatal("guest did not recover its seat")
	}
	replacement := dial()
	replacement.send(map[string]any{"type": "resume", "token": a["token"], "invite": invite})
	replacement.receive("welcome")
	host.receive("error")
	restored.receive("presence")
	restored.send(map[string]any{"type": "action", "data": map[string]string{"move": "left"}})
	replacement.receive("action")
	replacement.send(map[string]any{"type": "leave"})
	restored.receive("ended")
	expired := dial()
	expired.send(map[string]any{"type": "resume", "token": b["token"]})
	expired.receive("error")
}

func TestZombiePolicies(t *testing.T) {
	server, svc := battleTestServer(t)
	for _, q := range []string{"", "from=profile", "from=home&from=recent", "from=home&token=secret"} {
		dialZombie(t, server.URL, q, nil, 400)
	}
	dialZombie(t, server.URL, "from=home", http.Header{"Origin": {"https://untrusted.example"}}, 403)
	dialZombie(t, server.URL, "from=home", http.Header{"Authorization": {"Bearer invalid"}}, 401)
	ctx := context.Background()
	settings := miniadmin.FeatureSettings{Enabled: true, Audience: "signed_in", VisiblePlacements: []string{"recent"}}
	f, err := svc.MiniAdmin().UpdateFeature(ctx, "zombie", "operator", 0, settings)
	if err != nil {
		t.Fatal(err)
	}
	dialZombie(t, server.URL, "from=recent", nil, 403)
	dialZombie(t, server.URL, "from=recent", http.Header{"X-Zombie-Resume": {"1"}}, 403)
	account := scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
		"username": "13800138001", "password": "password-123", "displayName": "Host", "securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
	auth := http.Header{"Authorization": {"Bearer " + account.AccessToken}}
	dialZombie(t, server.URL, "from=home", auth, 403)
	host := dialZombie(t, server.URL, "from=recent", auth, 101)
	host.send(map[string]any{"type": "create"})
	token := host.receive("welcome")["token"]
	settings.Audience = "all"
	f, err = svc.MiniAdmin().UpdateFeature(ctx, "zombie", "operator", f.Revision, settings)
	if err != nil {
		t.Fatal(err)
	}
	visitor := dialZombie(t, server.URL, "from=recent", nil, 101)
	visitor.send(map[string]any{"type": "resume", "token": token})
	visitor.receive("error")
	settings.Maintenance = true
	if _, err = svc.MiniAdmin().UpdateFeature(ctx, "zombie", "operator", f.Revision, settings); err != nil {
		t.Fatal(err)
	}
	dialZombie(t, server.URL, "from=recent", auth, 503)
}

func TestZombieClosingEntryAllowsOnlyCurrentRun(t *testing.T) {
	server, svc := battleTestServer(t)
	dial := func() zombieClient { return dialZombie(t, server.URL, "from=home", nil, 101) }
	host := dial()
	host.send(map[string]any{"type": "create"})
	invite := host.receive("welcome")["invite"]
	guest := dial()
	guest.send(map[string]any{"type": "join", "invite": invite})
	token := guest.receive("welcome")["token"]
	host.receive("presence")
	start := map[string]any{"type": "frame", "data": map[string]any{"id": 11, "config": map[string]any{}}}
	host.send(start)
	guest.receive("frame")
	waiting := dial()
	waiting.send(map[string]any{"type": "create"})
	wait := waiting.receive("welcome")
	settings := miniadmin.FeatureSettings{Enabled: true, Maintenance: true, Audience: "all", VisiblePlacements: []string{"home"}}
	if _, err := svc.MiniAdmin().UpdateFeature(context.Background(), "zombie", "operator", 0, settings); err != nil {
		t.Fatal(err)
	}
	dialZombie(t, server.URL, "from=home", nil, 503)
	resume := func() zombieClient {
		return dialZombie(t, server.URL, "from=home", http.Header{"X-Zombie-Resume": {"1"}}, 101)
	}
	for _, msg := range []map[string]any{
		{"type": "create"}, {"type": "join", "invite": wait["invite"]},
		{"type": "resume", "token": invite}, {"type": "resume", "token": wait["token"]},
	} {
		denied := resume()
		denied.send(msg)
		denied.receive("error")
	}
	rejoin := func() {
		guest.Close()
		if host.receive("presence")["paired"] != false {
			t.Fatal("guest still paired")
		}
		guest = resume()
		guest.send(map[string]any{"type": "resume", "token": token, "invite": invite})
		guest.receive("welcome")
		host.receive("presence")
	}
	rejoin()
	// The initial configuration may be repeated until the peer acknowledges it.
	host.send(start)
	guest.receive("frame")
	end := map[string]any{"type": "frame", "data": map[string]any{"id": 11, "end": true}}
	host.send(end)
	guest.receive("frame")
	rejoin()
	host.send(end)
	guest.receive("frame")
	guest.send(map[string]any{"type": "action", "data": map[string]int{"id": 11, "tick": 40}})
	host.receive("action")
	host.send(map[string]any{"type": "frame", "data": map[string]any{"id": 12, "config": map[string]any{}}})
	host.receive("error")
}

func TestZombieSweepKeepsRunAndResultButEnforcesAudience(t *testing.T) {
	h := newZombieHub()
	host := &zombiePeer{out: make(chan any, 8), stop: make(chan any, 1)}
	seat, err := h.attach(context.Background(), host, zombieHello{Type: "create"}, "home", "", "", false)
	if err != "" {
		t.Fatal(err)
	}
	guest := &zombiePeer{out: make(chan any, 8), stop: make(chan any, 1)}
	if _, err := h.attach(context.Background(), guest, zombieHello{Type: "join", Invite: seat.room.invite}, "home", "", "", false); err != "" {
		t.Fatal(err)
	}
	id := uint32(0)
	h.observeFrame(seat.room, zombieVoiceFrame{ID: &id, Config: &struct{}{}})
	h.sweep(time.Now(), nil)
	if len(h.rooms) != 1 {
		t.Fatal("feature lookup failure evicted an active room")
	}
	f := miniadmin.Feature{FeatureSettings: miniadmin.FeatureSettings{Audience: "all"}}
	h.sweep(time.Now(), zombiePolicies{"release": f})
	if len(h.rooms) != 1 {
		t.Fatal("disabling the entry interrupted an active run")
	}
	h.observeFrame(seat.room, zombieVoiceFrame{ID: &id, End: true})
	f.Enabled = true
	f.VisiblePlacements = []string{"discover"}
	h.sweep(time.Now(), zombiePolicies{"release": f})
	if len(h.rooms) != 1 {
		t.Fatal("hiding the entry interrupted the final acknowledgement")
	}
	f.Audience = "signed_in"
	h.sweep(time.Now(), zombiePolicies{"release": f})
	if len(h.tokens) != 0 {
		t.Fatal("guest retained access after audience change")
	}
}

func TestZombieRoomUsesEachSeatsVersion(t *testing.T) {
	ctx := context.Background()
	h := newZombieHub()
	host, problem := h.attach(ctx, &zombiePeer{out: make(chan any, 8), stop: make(chan any, 1)}, zombieHello{Type: "create"}, "home", "", "", false)
	if problem != "" {
		t.Fatal(problem)
	}
	open := miniadmin.Feature{FeatureSettings: miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}}}
	closed := open
	closed.Enabled = false
	policies := zombiePolicies{"release": open, "trial": closed}
	if !host.room.allowed(policies, false) {
		t.Fatal("trial affected a release-only room")
	}
	_, problem = h.attach(miniadmin.WithFeatureVersion(ctx, "trial"), &zombiePeer{out: make(chan any, 8), stop: make(chan any, 1)}, zombieHello{Type: "join", Invite: host.room.invite}, "home", "", "", false)
	if problem != "" {
		t.Fatal(problem)
	}
	if host.room.allowed(policies, false) || !host.room.allowed(policies, true) {
		t.Fatal("trial must prevent a new game but allow finishing the current one")
	}
	policies["trial"] = open
	if !host.room.allowed(policies, false) {
		t.Fatal("both versions are open")
	}
	policies["release"] = closed
	h.sweep(time.Now(), policies)
	if len(h.rooms) != 0 {
		t.Fatal("release host retained access after closure")
	}
}

func TestZombieMessageLimits(t *testing.T) {
	server, _ := battleTestServer(t)
	host := func() zombieClient {
		c := dialZombie(t, server.URL, "from=home", nil, 101)
		c.send(map[string]any{"type": "create"})
		c.receive("welcome")
		return c
	}
	for _, m := range []map[string]any{
		{"type": "action", "data": map[string]int{}}, {"type": "ended"}, {"type": "kit", "data": []int{1}},
		{"type": "kit", "data": map[string]string{"blob": strings.Repeat("x", 8192)}},
	} {
		c := host()
		c.send(m)
		c.receive("error")
	}
	large := host()
	large.send(map[string]any{"type": "frame", "data": map[string]string{"blob": strings.Repeat("x", zombieFrameMax+512)}})
	large.SetReadDeadline(time.Now().Add(2 * time.Second))
	if _, _, err := large.ReadMessage(); !websocket.IsCloseError(err, websocket.CloseMessageTooBig) {
		t.Fatalf("expected websocket frame size rejection, got %v", err)
	}
	fast := host()
	for i := 0; i < 11; i++ {
		fast.send(map[string]any{"type": "kit", "data": map[string]int{"weapon": i}})
	}
	fast.receive("error")
	var rate zombieRate
	if rate.accept(zombieMessage{Type: "frame", Data: json.RawMessage("{}")}, 1) {
		t.Fatal("guest must not broadcast game state")
	}
}

func TestZombieConcurrentSeatsAndCleanup(t *testing.T) {
	h := newZombieHub()
	peer := func() *zombiePeer { return &zombiePeer{out: make(chan any, 8), stop: make(chan any, 1)} }
	create := func() *zombieSeat {
		seat, err := h.attach(context.Background(), peer(), zombieHello{Type: "create"}, "home", "", "", false)
		if err != "" {
			t.Fatal(err)
		}
		return seat
	}
	host := create()
	var wg sync.WaitGroup
	claimed := make(chan *zombieSeat, 20)
	for i := 0; i < cap(claimed); i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			guest, _ := h.attach(context.Background(), peer(), zombieHello{Type: "join", Invite: host.room.invite}, "home", "", "", false)
			if guest != nil {
				claimed <- guest
			}
		}()
	}
	wg.Wait()
	if len(claimed) != 1 || len(h.tokens) != 2 || len(h.rooms) != 1 {
		t.Fatal("only one concurrent join may claim the second seat")
	}
	guest := <-claimed
	h.detach(guest, guest.peer)
	f := miniadmin.Feature{FeatureSettings: miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}}}
	h.sweep(guest.offline.Add(zombieGrace-time.Second), zombiePolicies{"release": f})
	if len(h.rooms) != 1 {
		t.Fatal("grace period ended too soon")
	}
	h.sweep(guest.offline.Add(zombieGrace), zombiePolicies{"release": f})
	if len(h.rooms) != 0 || len(h.tokens) != 0 {
		t.Fatal("abandoned seat kept room alive")
	}
	idle := create()
	h.sweep(idle.room.active.Add(zombieIdle), nil)
	if len(h.rooms) != 0 {
		t.Fatal("idle room retained")
	}
	create()
	f.Maintenance = true
	h.sweep(time.Now(), zombiePolicies{"release": f})
	if len(h.rooms) != 0 || len(h.tokens) != 0 {
		t.Fatal("live access revocation failed")
	}
}
