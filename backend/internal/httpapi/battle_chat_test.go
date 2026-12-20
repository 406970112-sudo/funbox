package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/score"
)

func TestBattleChatHTTP(t *testing.T) {
	base, play, desk := voiceTestRoom(t)
	r := desk(1, 3)
	if !r.ChatEnabled {
		t.Fatal("missing chat capability")
	}
	socket := dialScoreSocket(t, base, play(1, "ticket", r, 200).Ticket)
	defer socket.Close()
	post := func(player byte, cmd score.BattleCommand, status int) score.BattleView {
		t.Helper()
		payload, _ := json.Marshal(cmd)
		req, _ := http.NewRequest("POST", base+"/api/v1/miniprogram/three-card?placement=home", bytes.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{player}, 32)))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body json.RawMessage
		if err := json.NewDecoder(res.Body).Decode(&body); err != nil || res.StatusCode != status {
			t.Fatalf("got %s %s, want %d: %v", res.Status, body, status, err)
		}
		var v score.BattleView
		if err := json.Unmarshal(body, &v); err != nil {
			t.Fatal(err)
		}
		if cmd.Action == "chat" && (v.Members != nil || v.Hand != nil || v.Invite != "") {
			t.Fatal("game data in chat")
		}
		return v
	}
	var after int64
	c := score.BattleCommand{Action: "chat", Code: r.Code, ChatAfter: &after, RequestID: "hello", Text: "  你有好牌吧？  "}
	post(9, c, 403)
	c.VoiceEpoch++
	post(2, c, 403)
	c.VoiceEpoch--
	for _, bad := range []string{"   ", "a\nb", "\u200b", "x\u202ed", strings.Repeat("啊", 81)} {
		invalid := c
		invalid.Text = bad
		post(2, invalid, 400)
	}
	first := post(2, c, 200).Messages
	if len(first) != 1 || first[0].Seat != 1 || first[0].Text != "你有好牌吧？" || first[0].ID != 1 {
		t.Fatal(first)
	}
	if dup := post(2, c, 200).Messages; len(dup) != 1 || dup[0] != first[0] {
		t.Fatal("duplicate send", dup)
	}
	_ = socket.SetReadDeadline(time.Now().Add(2 * time.Second))
	var event struct {
		Type string
		Data map[string]any
	}
	if err := socket.ReadJSON(&event); err != nil || event.Type != "battle.updated" || len(event.Data) != 2 ||
		event.Data["roomId"] != r.Code || event.Data["sequence"] != float64(1) {
		t.Fatal("expected cursor only", event, err)
	}
	c.Text = "不同内容"
	post(2, c, 409)
	c.RequestID = "sticker"
	post(2, c, 429)
	c.Sticker = 1
	post(3, c, 400)
	c.Text = ""
	c.Sticker = 25
	post(3, c, 400)
	c.Sticker = 24
	if msgs := post(3, c, 200).Messages; len(msgs) != 2 || msgs[1].Sticker != 24 || msgs[1].Seat != 2 {
		t.Fatal(msgs)
	}
	sync := score.BattleCommand{Action: "sync", Code: r.Code, Version: r.Version, ChatAfter: &after}
	post(9, sync, 403)
	after = 1
	pulse := post(1, sync, 200)
	if pulse.Version != r.Version || len(pulse.Messages) != 1 || pulse.Messages[0].ID != 2 || pulse.Messages[0].Sticker != 24 || pulse.Hand != nil {
		t.Fatal("missing delta", pulse)
	}
	after = 2
	if len(post(1, sync, 200).Messages) != 0 {
		t.Fatal("repeating messages")
	}
	sync.Version = 0
	after = 0
	full := post(1, sync, 200)
	if len(full.Messages) != 2 || full.IdleUntil != r.IdleUntil || full.Hand.Deadline != r.Hand.Deadline || len(full.Hand.Events) != 1 {
		t.Fatal("chat changed game", full)
	}
	if len(play(2, "sync", r, 200).Messages) > 0 {
		t.Fatal("legacy sync sent chat")
	}
	r = play(1, "fold", r, 200).BattleView
	c.PhraseID = 14
	post(1, c, 400)
	c.Sticker = 0
	if msgs := post(1, c, 200).Messages; len(msgs) != 3 || msgs[2].Text != "有点心虚" || msgs[2].QuickSticker != 10 || msgs[2].Sticker != 0 {
		t.Fatal(msgs)
	}
	if msgs := post(3, sync, 200).Messages; len(msgs) != 3 || msgs[2].Text != "有点心虚" || msgs[2].QuickSticker != 10 {
		t.Fatal(msgs)
	}
	play(1, "close", r, 200)
	post(3, c, 403)
}
