package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"my-first-expo-app/backend/internal/score"
)

func TestBattleLoginKeepsActiveSeatAndLedger(t *testing.T) {
	s, _ := battleTestServer(t)
	base := s.URL + "/api/v1"
	account := scoreRequestJSON[sessionResponse](t, s.Client(), "POST", base+"/auth/register", map[string]any{
		"username": "13800138001", "password": "password-123", "displayName": "玩家B",
		"securityQuestion": "Question?", "securityAnswer": "Answer",
	}, "", 201)
	key := func(n byte) string { return base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{n}, 32)) }
	var room score.BattleView
	seq := 0
	post := func(guest, token string, cmd score.BattleCommand, status int) score.BattleView {
		t.Helper()
		seq++
		if cmd.Invite == "" {
			cmd.Code = room.Code
		}
		if cmd.RequestID == "" {
			cmd.RequestID = fmt.Sprint(seq)
		}
		if cmd.Action != "sync" {
			cmd.Version = room.Version
		}
		raw, _ := json.Marshal(cmd)
		req, _ := http.NewRequest("POST", base+"/miniprogram/three-card?placement=home", bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		if guest != "" {
			req.Header.Set("X-Battle-Key", guest)
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		res, err := s.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body json.RawMessage
		if err := json.NewDecoder(res.Body).Decode(&body); err != nil || res.StatusCode != status {
			t.Fatalf("%s: got %d %s, want %d: %v", cmd.Action, res.StatusCode, body, status, err)
		}
		if status == 200 {
			if bytes.Contains(body, []byte(account.User.ID)) || bytes.Contains(body, []byte(key(2))) {
				t.Fatal("identity leaked to room")
			}
			room = score.BattleView{}
			if err := json.Unmarshal(body, &room); err != nil {
				t.Fatal(err)
			}
		}
		return room
	}
	play := func(id byte, cmd score.BattleCommand) score.BattleView {
		t.Helper()
		return post(key(id), "", cmd, 200)
	}
	host := play(1, score.BattleCommand{Action: "create", Name: "房主", Title: "周末", Limit: 5, Password: "1234", Cap: 10})
	a := play(2, score.BattleCommand{Action: "join", Invite: host.Invite, Name: "玩家A"}).Members[1]
	play(3, score.BattleCommand{Action: "join", Invite: host.Invite, Name: "丙"})
	play(2, score.BattleCommand{Action: "ready", Yes: true})
	play(3, score.BattleCommand{Action: "ready", Yes: true})
	play(1, score.BattleCommand{Action: "start"})
	play(1, score.BattleCommand{Action: "fold"})
	play(3, score.BattleCommand{Action: "fold"})
	poll := play(1, score.BattleCommand{Action: "rematch"}).Continue.ID
	play(2, score.BattleCommand{Action: "respond", Poll: poll, Yes: true})
	play(3, score.BattleCommand{Action: "respond", Poll: poll, Yes: true})
	before := play(2, score.BattleCommand{Action: "look", HandNo: 2, RequestID: "seen"})
	sync := score.BattleCommand{Action: "sync"}
	token := account.AccessToken
	post(key(4), token, sync, 403)
	join := score.BattleCommand{Action: "join", Invite: host.Invite, Waitlist: true, AutoSeat: true}
	after := post(key(2), token, join, 200)
	if after.Me != 1 || after.Viewer != nil || len(after.Members) != 3 || after.Members[1].ID != a.ID || after.Members[1].Name != "玩家A" {
		t.Fatalf("login split player A into a second identity: seat=%d viewer=%+v", after.Me, after.Viewer)
	}
	if after.IdleUntil != before.IdleUntil || after.Hand.Deadline != before.Hand.Deadline || len(after.Hand.Players[1].Cards) != 3 ||
		!slices.Equal(before.Hand.Players[1].Cards, after.Hand.Players[1].Cards) || len(after.Hand.Players[0].Cards) != 0 {
		t.Fatal("login reset the clock or changed card visibility")
	}
	post(key(2), "", sync, 403)
	post("", token, sync, 200)
	post(key(2), token, join, 200)
	post("", token, score.BattleCommand{Action: "look", HandNo: 2, RequestID: "seen"}, 200)
	play(1, score.BattleCommand{Action: "fold"})
	// A blind call can award a random straight-flush or trips bonus and change A's balance.
	play(3, score.BattleCommand{Action: "look", HandNo: 2})
	play(3, score.BattleCommand{Action: "call"})
	post("", token, score.BattleCommand{Action: "fold"}, 200)
	final := play(1, score.BattleCommand{Action: "settle", Cents: 100}).Final
	if len(final.Rows) != 3 || !slices.ContainsFunc(final.Rows, func(row score.BattleTotal) bool {
		return row.ID == a.ID && row.Name == "玩家A" && row.Count == 2 && row.Net == 1
	}) {
		t.Fatal("expected one cumulative row for A", final.Rows)
	}
	history := requestJSON[score.GameHistory](t, s.Client(), "GET", base+"/miniprogram/game-history?placement=profile", "", token, 200)
	if history.Total != 1 || history.Wins != 1 {
		t.Fatal("account did not receive the whole table result", history)
	}
}
