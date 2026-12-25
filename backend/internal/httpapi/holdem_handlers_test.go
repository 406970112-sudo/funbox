package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/score"
)

func TestHoldemHTTPAndMedia(t *testing.T) {
	s, auth := battleTestServer(t)
	const path = "/holdem?placement=home"
	type body = map[string]any
	post := func(endpoint, key string, data any, status int) []byte {
		t.Helper()
		b, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		req, err := http.NewRequest("POST", s.URL+"/api/v1/miniprogram"+endpoint, bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", key)
		res, err := s.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var raw json.RawMessage
		if err = json.NewDecoder(res.Body).Decode(&raw); err != nil {
			t.Fatal(err)
		}
		if status != res.StatusCode {
			t.Fatalf("endpoint %s got %d want %d: %s", endpoint, res.StatusCode, status, raw)
		}
		if res.Header.Get("Cache-Control") != "private, no-store" {
			t.Fatal("private state can be cached")
		}
		return raw
	}
	field := func(data []byte, name string) string {
		t.Helper()
		var v body
		if json.Unmarshal(data, &v) != nil || v[name] == nil {
			t.Fatalf("missing %s", name)
		}
		return v[name].(string)
	}
	play := func(key string, data body) score.HoldemView {
		t.Helper()
		var v score.HoldemView
		if err := json.Unmarshal(post(path, key, data, 200), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	ctx := context.Background()
	game := auth.MiniAdmin()
	f, err := game.GetFeature(ctx, "holdem")
	if err != nil || f.Enabled {
		t.Fatal("new game must start hidden", err)
	}
	enable := func(on, maintenance bool, positions ...string) {
		t.Helper()
		f, err = game.UpdateFeature(ctx, "holdem", "operator", f.Revision, miniadmin.FeatureSettings{
			Enabled: on, Maintenance: maintenance, Audience: "all", VisiblePlacements: positions,
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	guest := body{"action": "guest"}
	post(path, "", guest, 403)
	post("/three-card?placement=home", "", guest, 200)
	enable(true, false, "home", "recent")
	post("/holdem?placement=discover", "", guest, 403)
	post("/holdem?placement=recent", "", guest, 200)
	host := field(post(path, "", guest, 200), "key")
	other := field(post(path, "", guest, 200), "key")
	outsider := field(post(path, "", guest, 200), "key")
	create := body{"action": "create", "password": "0039", "limit": 2, "cap": 20, "bigBlind": 2, "turnSeconds": 30, "name": "小满", "title": "周末好友局", "requestId": "host"}
	t.Setenv("HOLDEM_DISABLE_CREATE", "1")
	post(path, host, create, 503)
	t.Setenv("HOLDEM_DISABLE_CREATE", "0")
	v := play(host, create)
	if v.Version != 1 || v.Me != 0 || v.RoomID == "" || len(v.Invite) != 22 || v.Rules.Cap != 20 {
		t.Fatal("invalid table")
	}
	room := v.RoomID
	invitation := body{"action": "sync", "invite": v.Invite, "preview": true}
	var preview body
	if err = json.Unmarshal(post(path, other, invitation, 200), &preview); err != nil ||
		len(preview) != 3 || preview["preview"] != true || preview["roomId"] != room || preview["title"] != v.Title {
		t.Fatal("unexpected invitation preview", preview, err)
	}
	post(path, other, body{"action": "sync", "roomId": room}, 403)
	post(path, other, body{"action": "sync", "invite": "expired", "preview": true}, 404)
	qr := field(post(path, host, body{"action": "qr", "roomId": room}, 200), "imageBase64")
	if qr != base64.StdEncoding.EncodeToString([]byte("/th_h_"+v.Invite)) {
		t.Fatal("wrong QR page or scene")
	}
	post("/three-card?placement=home", host, body{"action": "sync", "code": v.Code}, 404)
	ticket := field(post(path, host, body{"action": "ticket", "roomId": room}, 200), "ticket")
	sub := dialScoreSocket(t, s.URL, ticket)
	defer sub.Close()
	state := play(other, body{"action": "join", "invite": v.Invite, "waitlist": true, "name": "小周", "requestId": "join"})
	if state.Me != 1 || state.Invite != "" {
		t.Fatal("join")
	}
	_ = sub.SetReadDeadline(time.Now().Add(3 * time.Second))
	var ev struct {
		Type string
		Data body
	}
	if err = sub.ReadJSON(&ev); err != nil || ev.Type != "holdem.updated" || ev.Data["roomId"] != room || len(ev.Data) != 2 {
		t.Fatal("notification", ev, err)
	}
	enable(false, false, "home")
	post(path, host, body{"action": "sync", "roomId": room}, 403)
	post(path, other, body{"action": "ready", "roomId": room, "lobbyId": state.LobbyID, "version": state.Version, "yes": true, "requestId": "prepare"}, 403)
	enable(true, false, "home")
	state = play(other, body{"action": "ready", "roomId": room, "lobbyId": state.LobbyID, "version": state.Version, "yes": true, "requestId": "prepare"})
	v = play(host, body{"action": "start", "roomId": room, "lobbyId": state.LobbyID, "version": state.Version, "requestId": "deal"})
	if len(v.Hand.Mine.Hole) != 2 || len(v.Hand.Players[1].Hole) != 0 || v.Hand.Mine.TotalNet != 0 || v.Hand.Pot != 3 {
		t.Fatal("invalid initial state")
	}
	if restored := play(other, invitation); restored.MemberID != state.MemberID || restored.Version != v.Version ||
		restored.Hand == nil || len(restored.Hand.Mine.Hole) != 2 || len(restored.Hand.Players[0].Hole) != 0 {
		t.Fatal("returning guest did not recover own seat")
	}
	post(path, host, body{"action": "call", "roomId": room, "to": 2000}, 400)
	post(path, host, body{"action": "sync", "roomId": room, "deck": []string{"As", "Ah"}}, 400)
	enable(false, false, "home")
	post(path, outsider, invitation, 403)
	post(path, outsider, body{"action": "sync", "roomId": room}, 403)
	t.Setenv("HOLDEM_DISABLE_TEXT", "1")
	msg := body{"action": "chat", "roomId": room, "voiceEpoch": v.VoiceEpoch, "requestId": "greeting", "chatAfter": 0, "phraseId": 1}
	m := play(other, msg)
	if len(m.Messages) != 1 || m.Messages[0].Text != "这也能赢！" {
		t.Fatal("chat")
	}
	voice := body{"action": "voice", "roomId": room, "voiceEpoch": v.VoiceEpoch}
	guide := body{"action": "voiceGuide", "roomId": room, "voiceEpoch": v.VoiceEpoch}
	t.Setenv("HOLDEM_DISABLE_VOICE", "1")
	post(path, host, guide, 503)
	t.Setenv("HOLDEM_DISABLE_VOICE", "0")
	for _, want := range []bool{true, false} {
		var got body
		if err := json.Unmarshal(post(path, host, guide, 200), &got); err != nil || len(got) != 1 || got["show"] != want {
			t.Fatal("voice guide", got, err)
		}
	}
	grant := func(k string) string { return field(post(path, k, voice, 200), "ticket") }
	post("/three-card/voice", "", body{"action": "open", "ticket": grant(host)}, 403)
	ws := dialScoreSocket(t, s.URL, grant(host))
	defer ws.Close()
	_ = ws.SetReadDeadline(time.Now().Add(4 * time.Second))
	var roster []voiceMember
	if err := ws.ReadJSON(&roster); err != nil || len(roster) != 1 {
		t.Fatal("host roster", err)
	}
	session := field(post("/holdem/voice", "", body{"action": "open", "ticket": grant(other)}, 200), "session")
	if err = ws.ReadJSON(&roster); err != nil || len(roster) != 2 {
		t.Fatal("mixed voice roster", err)
	}
	post("/three-card/voice", "", body{"action": "close", "session": session}, 410)
	post("/holdem/voice", "", body{"action": "send", "session": session, "mic": true}, 200)
	if err = ws.ReadJSON(&roster); err != nil {
		t.Fatal(err)
	}
	post("/holdem/voice", "", body{"action": "send", "session": session, "frames": [][]byte{{5, 7, 9}}}, 200)
	if typ, b, err := ws.ReadMessage(); err != nil || typ != websocket.BinaryMessage || !bytes.Equal(b, []byte{1, 5, 7, 9}) {
		t.Fatalf("cross transport relay %v %v", b, err)
	}
	// A second device takes the seat. Its predecessor must not be told
	// to restore audio on the next roster change, even on a late poll.
	oldSession := session
	session = field(post("/holdem/voice", "", body{"action": "open", "ticket": grant(other)}, 200), "session")
	for _, operation := range []string{"poll", "send"} {
		reply := post("/holdem/voice", "", body{"action": operation, "session": oldSession}, 410)
		if field(reply, "error") != "voice_session_replaced" {
			t.Fatal("lost device takeover reason")
		}
	}
	wrongGame := post("/three-card/voice", "", body{"action": "poll", "session": oldSession}, 410)
	if field(wrongGame, "error") != "voice_session_closed" {
		t.Fatal("cross-game disconnect reason")
	}
	t.Setenv("HOLDEM_DISABLE_VOICE", "1")
	post(path, other, voice, 503)
	t.Setenv("HOLDEM_DISABLE_VOICE", "0")
	action := body{"roomId": room, "action": "fold", "playVersion": v.PlayVersion, "turnId": v.Hand.TurnID, "handNo": 1, "requestId": "fold"}
	key := []string{host, other}[v.Hand.Turn]
	out := play(key, action)
	if out.Phase != "handEnd" || play(key, action).Completed != 1 {
		t.Fatal("duplicate result")
	}
	post(path, host, body{"action": "rematch", "roomId": room, "version": out.Version, "requestId": "again"}, 403)
	enable(true, false, "home")
	play(host, body{"action": "rematch", "roomId": room, "version": out.Version, "requestId": "vote"})
	enable(true, true, "home")
	out = play(other, body{"action": "sync", "roomId": room})
	if out.Rematch != nil || out.Phase != "handEnd" || out.Completed != 1 || len(out.Members) != 2 {
		t.Fatal("maintenance during a pending rematch did not restore settlement")
	}
	settled := play(host, body{"action": "settle", "roomId": room, "version": out.Version, "requestId": "settle"})
	if settled.Final == nil || len(settled.Final.Rows) != 2 || settled.Final.Rows[0].TotalNet+settled.Final.Rows[1].TotalNet != 0 {
		t.Fatal("statement")
	}
	post(path, other, invitation, 404)
	if reply := post("/holdem/voice", "", body{"action": "poll", "session": session}, 410); field(reply, "error") != "voice_session_revoked" {
		t.Fatal("lost roster change reason")
	}
	post(path, host, voice, 403)
	enable(true, true, "home")
	post(path, host, body{"action": "sync", "roomId": room}, 200)
	post(path, host, create, 503)
	post("/three-card?placement=home", "", guest, 200)
	enable(false, false, "home")
	if v := play(other, body{"action": "statement", "roomId": room}); v.Statement == nil || len(v.Statement.Rows) != 2 {
		t.Fatal("entry closure hid the final statement")
	}
	post(path, outsider, body{"action": "statement", "roomId": room}, 403)
}
