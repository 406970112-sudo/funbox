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

func TestBattleVoice(t *testing.T) {
	server, _ := battleTestServer(t)
	endpoint := server.URL + "/api/v1/miniprogram/three-card?placement=home"
	ws := "ws" + strings.TrimPrefix(server.URL, "http") + "/api/v1/realtime/ws?ticket="
	type response struct {
		score.BattleView
		VoiceCount int
		Ticket     string
	}
	var seq int
	post := func(id int, action string, room score.BattleView, status int) response {
		t.Helper()
		seq++
		c := score.BattleCommand{Action: action, Code: room.Code, Title: "语音桌", Name: fmt.Sprint("玩家", id), Limit: 8,
			Cap: 10, Password: "5555", Yes: true, Version: room.Version, VoiceEpoch: room.VoiceEpoch, RequestID: fmt.Sprint(seq)}
		body, _ := json.Marshal(c)
		req, _ := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(body))
		req.Header.Set("X-Battle-Key", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{byte(id)}, 32)))
		req.Header.Set("Content-Type", "application/json")
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var got response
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
	isolated := dialScoreSocket(t, server.URL, post(10, "voice", other, 200).Ticket)
	roster(isolated, 1, -1)
	var peers []*websocket.Conn
	for i := 0; i < 8; i++ {
		ticket := post(i+1, "voice", r, 200).Ticket
		peers = append(peers, dialScoreSocket(t, server.URL, ticket))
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
	replacement := dialScoreSocket(t, server.URL, post(8, "voice", r, 200).Ticket)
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
	for _, id := range []int{10, 11} {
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
}
