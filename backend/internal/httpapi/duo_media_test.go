package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// Exercise the same roster, mic and binary packet format as both poker games.
func joinDuoVoice(t *testing.T, base, first, second string) *websocket.Conn {
	t.Helper()
	roster := func(c *websocket.Conn, n int, mic bool) {
		t.Helper()
		c.SetReadDeadline(time.Now().Add(3 * time.Second))
		var list []voiceMember
		if err := c.ReadJSON(&list); err != nil || len(list) != n {
			t.Fatalf("roster %v: %v", list, err)
		}
		for _, seat := range list {
			if seat.Mic != (mic && seat.Seat == 1) {
				t.Fatalf("mic state %v", list)
			}
		}
	}
	a := dialScoreSocket(t, base, first)
	roster(a, 1, false)
	b := dialScoreSocket(t, base, second)
	roster(a, 2, false)
	roster(b, 2, false)
	if err := b.WriteMessage(websocket.TextMessage, []byte("on")); err != nil {
		t.Fatal(err)
	}
	roster(a, 2, true)
	roster(b, 2, true)
	payload := make([]byte, 1024)
	if err := b.WriteMessage(websocket.BinaryMessage, payload); err != nil {
		t.Fatal(err)
	}
	kind, got, err := a.ReadMessage()
	if err != nil || kind != websocket.BinaryMessage || !bytes.Equal(got, append([]byte{1}, payload...)) {
		t.Fatalf("missing seat-prefixed packet: %v", err)
	}
	return a
}

func TestBoardRoomTalk(t *testing.T) {
	server, users := battleTestServer(t)
	enableTestJunqi(t, users.MiniAdmin())
	for _, game := range []string{"gomoku", "xiangqi", "junqi"} {
		t.Run(game, func(t *testing.T) {
			post := func(key string, cmd map[string]any, want int) map[string]any {
				t.Helper()
				body, _ := json.Marshal(cmd)
				req, _ := http.NewRequest("POST", server.URL+"/api/v1/miniprogram/"+game+"?placement=home", bytes.NewReader(body))
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("X-Battle-Key", key)
				res, err := server.Client().Do(req)
				if err != nil {
					t.Fatal(err)
				}
				defer res.Body.Close()
				var data map[string]any
				if json.NewDecoder(res.Body).Decode(&data) != nil || res.StatusCode != want {
					t.Fatalf("%s got %d %v; want %d", cmd["action"], res.StatusCode, data, want)
				}
				return data
			}
			guest := func() string { return post("", map[string]any{"action": "guest"}, 200)["key"].(string) }
			a, b, c := guest(), guest(), guest()
			create := map[string]any{"action": "create", "password": "5218", "name": "小明", "title": "好友棋局", "first": "host", "requestId": game}
			if game == "junqi" {
				create["variant"] = "flip"
			}
			r := post(a, create, 200)
			code, epoch := r["code"], r["voiceEpoch"]
			join := map[string]any{"action": "join", "name": "小白", "invite": r["invite"]}
			post(b, join, 200)
			voice := map[string]any{"action": "voice", "code": code, "voiceEpoch": epoch}
			post(a, voice, 403)
			read := map[string]any{"action": "chatSync", "code": code, "voiceEpoch": epoch, "chatAfter": 0}
			post(c, read, 403)
			send := map[string]any{"action": "chat", "code": code, "voiceEpoch": epoch, "chatAfter": 0, "requestId": "one", "text": "你好"}
			post(b, send, 200)
			post(b, send, 200)
			if rows := post(a, read, 200)["messages"].([]any); len(rows) != 1 || rows[0].(map[string]any)["text"] != "你好" {
				t.Fatal(rows)
			}
			post(b, map[string]any{"action": "leave", "code": code, "version": 2}, 200)
			joined := post(c, join, 200)
			post(c, read, 403)
			read["voiceEpoch"] = joined["voiceEpoch"]
			voice["voiceEpoch"] = joined["voiceEpoch"]
			if got := post(c, read, 200)["messages"]; got != nil {
				t.Fatal("old messages exposed to new seat", got)
			}
			post(a, map[string]any{"action": "start", "code": code, "version": 4}, 200)
			post(b, voice, 403)
			v := joinDuoVoice(t, server.URL, post(a, voice, 200)["ticket"].(string), post(c, voice, 200)["ticket"].(string))
			send["voiceEpoch"] = joined["voiceEpoch"]
			delete(send, "text")
			send["phraseId"] = 121
			post(c, send, 400)
			text, sticker := "好棋！", float64(6)
			send["phraseId"] = 151
			if game == "junqi" {
				text, sticker = "小心地雷", 9
			} else {
				post(c, send, 400)
				send["phraseId"] = 101
			}
			post(c, send, 200)
			if got := post(a, read, 200)["messages"].([]any)[0].(map[string]any); got["text"] != text || got["quickSticker"] != sticker {
				t.Fatal(got)
			}
			post(a, map[string]any{"action": "resign", "code": code, "version": 5}, 200)
			post(c, voice, 403)
			if _, _, err := v.ReadMessage(); err == nil {
				t.Fatal("game ended but voice still connected")
			}
		})
	}
}

func TestSquadRoomTalk(t *testing.T) {
	server, _ := battleTestServer(t)
	a, b := dialZombie(t, server.URL, "from=home", nil, 101), dialZombie(t, server.URL, "from=home", nil, 101)
	a.send(map[string]any{"type": "create"})
	room := a.receive("welcome")
	b.send(map[string]any{"type": "join", "invite": room["invite"]})
	peer := b.receive("welcome")
	if room["talkId"] == nil || room["talkId"] != peer["talkId"] || room["talkId"] == room["invite"] || room["talkId"] == room["token"] {
		t.Fatal("missing separate squad history id")
	}
	a.receive("presence")
	call := func(c zombieClient, action string) map[string]any {
		cmd := map[string]any{"action": action, "chatAfter": 0}
		if action == "chat" {
			cmd["phraseId"] = 121
			cmd["requestId"] = "r1"
		}
		c.send(map[string]any{"type": "media", "data": map[string]any{"id": 7, "command": cmd}})
		return c.receive("media")
	}
	if call(a, "voice")["ticket"] != nil {
		t.Fatal("voice opened in lobby")
	}
	if msg := call(b, "chat"); msg["messages"] == nil {
		t.Fatal(msg)
	}
	if seq := a.receive("chatChanged"); seq["sequence"] != float64(1) || len(seq) != 2 {
		t.Fatal(seq)
	}
	msg := call(a, "chatSync")["messages"].([]any)[0].(map[string]any)
	if msg["text"] != "跟紧我" || msg["seat"] != float64(1) {
		t.Fatal(msg)
	}
	frame := func(end bool) {
		a.send(map[string]any{"type": "frame", "data": map[string]any{"id": 7, "config": map[string]any{}, "end": end}})
		b.receive("frame")
	}
	frame(false)
	v := joinDuoVoice(t, server.URL, call(a, "voice")["ticket"].(string), call(b, "voice")["ticket"].(string))
	frame(true)
	if call(a, "voice")["ticket"] != nil {
		t.Fatal("voice opened after round")
	}
	if _, _, err := v.ReadMessage(); err == nil {
		t.Fatal("squad call did not close")
	}
}
