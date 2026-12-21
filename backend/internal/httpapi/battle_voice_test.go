package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"my-first-expo-app/backend/internal/score"
)

type battleVoiceResponse struct {
	score.BattleView
	VoiceCount int
	Ticket     string
	Show       bool
}

type battlePost func(int, string, score.BattleView, int) battleVoiceResponse

func voiceTestRoom(t *testing.T) (string, battlePost, func(int, int) score.BattleView) {
	t.Helper()
	server, _ := battleTestServer(t)
	endpoint := server.URL + "/api/v1/miniprogram/three-card?placement=home"
	var seq int
	post := func(id int, action string, room score.BattleView, status int) battleVoiceResponse {
		t.Helper()
		seq++
		c := score.BattleCommand{Action: action, Code: room.Code, Title: "语音桌", Name: fmt.Sprint("玩家", id), Limit: 8,
			Cap: 10, Password: "5555", Yes: true, Version: room.Version, VoiceEpoch: room.VoiceEpoch, RequestID: fmt.Sprint(seq)}
		if action == "leave" && room.Continue != nil {
			c.Poll = room.Continue.ID
		}
		body, _ := json.Marshal(c)
		req, _ := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(body))
		req.Header.Set("X-Battle-Key", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{byte(id)}, 32)))
		req.Header.Set("Content-Type", "application/json")
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var got battleVoiceResponse
		if err := json.NewDecoder(res.Body).Decode(&got); err != nil || res.StatusCode != status {
			t.Fatalf("%s(%d): got %d, want %d, %v", action, id, res.StatusCode, status, err)
		}
		if action == "voice" && status == 200 && (got.Ticket == "" || got.Hand != nil || got.Members != nil) {
			t.Fatal("voice response must only issue a ticket")
		}
		return got
	}
	desk := func(host, size int) score.BattleView {
		r := post(host, "create", score.BattleView{}, 200).BattleView
		post(host, "voice", r, 403)
		for i := 1; i < size; i++ {
			r = post(host+i, "join", r, 200).BattleView
			r = post(host+i, "ready", r, 200).BattleView
		}
		return post(host, "start", r, 200).BattleView
	}
	return server.URL, post, desk
}

func TestBattleVoiceGuide(t *testing.T) {
	_, post, desk := voiceTestRoom(t)
	room := desk(1, 3)
	post(4, "voiceGuide", room, 403)
	if !post(1, "voiceGuide", room, 200).Show || post(1, "voiceGuide", room, 200).Show ||
		!post(2, "voiceGuide", room, 200).Show {
		t.Fatal("guide should be shared by the same guest only")
	}
}

func TestBattleVoice(t *testing.T) {
	base, post, desk := voiceTestRoom(t)
	ws := "ws" + strings.TrimPrefix(base, "http") + "/api/v1/realtime/ws?ticket="
	roster := func(c *websocket.Conn, count int, speaker int) {
		t.Helper()
		_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
		var list []voiceMember
		if err := c.ReadJSON(&list); err != nil || len(list) != count {
			t.Fatalf("roster want %d, got %v %v", count, list, err)
		}
		for _, entry := range list {
			if entry.Mic != (entry.Seat == speaker) {
				t.Fatalf("wrong mic state: %v", list)
			}
		}
	}
	write := func(c *websocket.Conn, kind int, body string) {
		t.Helper()
		if err := c.WriteMessage(kind, []byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	closed := func(c *websocket.Conn, code int) {
		t.Helper()
		_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
		if _, _, err := c.ReadMessage(); !websocket.IsCloseError(err, code) {
			t.Fatalf("want close %d, got %v", code, err)
		}
	}
	denied := func(ticket string, status int) {
		t.Helper()
		c, res, err := websocket.DefaultDialer.Dial(ws+ticket, nil)
		if c != nil {
			c.Close()
		}
		if err == nil || res == nil || res.StatusCode != status {
			t.Fatalf("ticket accepted or wrong status: %v", err)
		}
		res.Body.Close()
	}

	r := desk(1, 8)
	post(10, "voice", r, 403)
	other := desk(10, 3)
	isolated := dialScoreSocket(t, base, post(10, "voice", other, 200).Ticket)
	roster(isolated, 1, -1)
	var peers []*websocket.Conn
	for i := 0; i < 8; i++ {
		ticket := post(i+1, "voice", r, 200).Ticket
		peers = append(peers, dialScoreSocket(t, base, ticket))
		if i == 0 {
			denied(ticket, 401)
		}
		for _, p := range peers {
			roster(p, i+1, -1)
		}
	}
	pulse := post(1, "sync", r, 200)
	if pulse.VoiceCount != 8 || pulse.Version != r.Version || pulse.Hand != nil {
		t.Fatal("voice changed battle version or omitted occupancy")
	}
	write(peers[7], websocket.TextMessage, "on")
	for _, p := range peers {
		roster(p, 8, 7)
	}
	sound := strings.Repeat("\x00\x91\xff\x80", 256)
	write(peers[7], websocket.BinaryMessage, sound)
	for _, p := range peers[:7] {
		kind, data, err := p.ReadMessage()
		if err != nil || kind != websocket.BinaryMessage || string(data) != "\x07"+sound {
			t.Fatal("sender seat or frame mismatch", err)
		}
	}
	// The sender and a different room see no echo or cross-room traffic.
	for _, p := range []*websocket.Conn{peers[7], isolated} {
		write(p, websocket.TextMessage, "ping")
		kind, data, err := p.ReadMessage()
		if err != nil || kind != websocket.TextMessage || string(data) != "pong" {
			t.Fatal("unexpected audio", err)
		}
	}
	replacement := dialScoreSocket(t, base, post(8, "voice", r, 200).Ticket)
	closed(peers[7], 4001)
	peers[7] = replacement
	for _, p := range peers {
		roster(p, 8, -1)
	}
	// A new device may not send audio before opting in again.
	write(replacement, websocket.BinaryMessage, "forged")
	closed(replacement, websocket.CloseNormalClosure)
	for _, p := range peers[:7] {
		roster(p, 7, -1)
	}
	pending := post(3, "voice", r, 200).Ticket
	post(1, "close", r, 200)
	for _, p := range peers[:7] {
		closed(p, 4002)
	}
	denied(pending, 403)
	post(1, "voice", r, 403)

	// A fresh deal following the lobby must not reuse a pending credential,
	// even if all three players return to their previous seat.
	oldTicket := post(11, "voice", other, 200).Ticket
	for _, id := range []int{10, 12} {
		other = post(id, "fold", other, 200).BattleView
	}
	other = post(10, "return", other, 200).BattleView
	closed(isolated, 4002)
	for _, id := range []int{11, 12} {
		other = post(id, "ready", other, 200).BattleView
	}
	other = post(10, "start", other, 200).BattleView
	if other.VoiceEpoch == 0 {
		t.Fatal("lobby did not rotate the epoch")
	}
	denied(oldTicket, 403)
	post(11, "voice", other, 200)

	// Declining a rematch releases the seat and ends the old table's audio.
	peer := dialScoreSocket(t, base, post(12, "voice", other, 200).Ticket)
	roster(peer, 1, -1)
	for other.Hand.Turn >= 0 {
		other = post(10+other.Hand.Turn, "fold", other, 200).BattleView
	}
	other = post(10, "rematch", other, 200).BattleView
	if !post(11, "leave", other, 200).Left {
		t.Fatal("confirmed exit must release the seat")
	}
	closed(peer, 4002)
	post(11, "sync", other, 403)
	lobby := post(10, "sync", other, 200)
	if lobby.Hand != nil || lobby.Continue != nil || len(lobby.Members) != 2 || len(lobby.Records) != 2 {
		t.Fatal("expected both completed hands in the remaining players' lobby")
	}
}

// One player's repeated connection failures must not lock out the whole Wi-Fi network.
func TestBattleVoiceSharedNetwork(t *testing.T) {
	_, post, desk := voiceTestRoom(t)
	r := desk(1, 3)
	for _, action := range []string{"voice", "ticket"} {
		for i := 0; i < 100; i++ {
			post(3, action, r, 200)
		}
		post(3, action, r, 429)
		post(2, action, r, 200)
	}
}

func TestBattleVoiceHTTP(t *testing.T) {
	base, post, desk := voiceTestRoom(t)
	r := desk(1, 3)
	type reply struct {
		Session string
		Members []voiceMember
		Frames  [][]byte
	}
	call := func(body map[string]any, status int) reply {
		t.Helper()
		b, _ := json.Marshal(body)
		res, err := http.Post(base+"/api/v1/miniprogram/three-card/voice", "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var data reply
		if res.StatusCode != status || json.NewDecoder(res.Body).Decode(&data) != nil {
			t.Fatalf("%s: got %d, want %d and JSON", body["action"], res.StatusCode, status)
		}
		return data
	}
	open := func(ticket string, status int) string {
		return call(map[string]any{"action": "open", "ticket": ticket}, status).Session
	}
	poll := func(id string, status int) reply {
		return call(map[string]any{"action": "poll", "session": id}, status)
	}
	open(post(2, "ticket", r, 200).Ticket, 401)
	ticket := post(2, "voice", r, 200).Ticket
	id := open(ticket, 200)
	open(ticket, 401)
	if members := poll(id, 200).Members; id == "" || len(members) != 1 || members[0] != (voiceMember{Seat: 1}) {
		t.Fatalf("non-host should be able to join first, muted: %+v", members)
	}
	sound := []byte{0, 255, 6, 128}
	send := map[string]any{"action": "send", "session": id, "frames": [][]byte{sound}}
	call(send, 400)
	host := dialScoreSocket(t, base, post(1, "voice", r, 200).Ticket)
	defer host.Close()
	_ = host.SetReadDeadline(time.Now().Add(3 * time.Second))
	var roster []voiceMember
	if err := host.ReadJSON(&roster); err != nil || len(roster) != 2 {
		t.Fatal("missing HTTP peer", err)
	}
	call(map[string]any{"action": "send", "session": id, "mic": true}, 200)
	call(send, 200)
	if err := host.ReadJSON(&roster); err != nil {
		t.Fatal(err)
	}
	kind, data, err := host.ReadMessage()
	if err != nil || kind != websocket.BinaryMessage || !bytes.Equal(data, append([]byte{1}, sound...)) {
		t.Fatal("HTTP → WebSocket", err)
	}
	if err := host.WriteMessage(websocket.TextMessage, []byte("on")); err != nil {
		t.Fatal(err)
	}
	if err := host.WriteMessage(websocket.BinaryMessage, sound); err != nil {
		t.Fatal(err)
	}
	in := poll(id, 200)
	for i := 0; i < 2 && len(in.Frames) == 0; i++ {
		in = poll(id, 200)
	}
	if len(in.Frames) != 1 || !bytes.Equal(in.Frames[0], append([]byte{0}, sound...)) {
		t.Fatal("WebSocket → HTTP", in.Frames)
	}
	second := open(post(3, "voice", r, 200).Ticket, 200)
	poll(second, 200)
	call(send, 200)
	got := poll(second, 200)
	if len(got.Frames) != 1 || !bytes.Equal(got.Frames[0], append([]byte{1}, sound...)) {
		t.Fatal("HTTP → HTTP", got.Frames)
	}
	if post(2, "sync", r, 200).VoiceCount != 3 {
		t.Fatal("wrong voice count")
	}
	call(map[string]any{"action": "close", "session": second}, 200)
	poll(second, 410)
	replacement := dialScoreSocket(t, base, post(2, "voice", r, 200).Ticket)
	defer replacement.Close()
	poll(id, 410)
	call(send, 410)
	id = open(post(2, "voice", r, 200).Ticket, 200)
	pending := post(3, "voice", r, 200).Ticket
	post(1, "close", r, 200)
	poll(id, 410)
	open(pending, 403)
}
