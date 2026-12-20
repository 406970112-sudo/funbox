package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/score"
)

func TestBattleRejoinAutoSeatRealtime(t *testing.T) {
	base, play, desk := voiceTestRoom(t)
	room := desk(1, 4)
	b := room.Members[1]
	for _, id := range []int{1, 4, 3} {
		room = play(id, "fold", room, 200).BattleView
	}
	room = play(1, "return", room, 200).BattleView
	room = play(2, "leave", room, 200).BattleView
	for _, id := range []int{3, 4} {
		room = play(id, "ready", room, 200).BattleView
	}
	room = play(1, "start", room, 200).BattleView
	room = play(1, "look", room, 200).BattleView
	socket := dialScoreSocket(t, base, play(1, "ticket", room, 200).Ticket)
	defer socket.Close()

	post := func(cmd map[string]any) score.BattleView {
		t.Helper()
		cmd["code"], cmd["version"] = room.Code, room.Version
		body, _ := json.Marshal(cmd)
		req, err := http.NewRequest(http.MethodPost, base+"/api/v1/miniprogram/three-card?placement=home", bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{2}, 32)))
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var v score.BattleView
		if err := json.NewDecoder(resp.Body).Decode(&v); err != nil || resp.StatusCode != 200 {
			t.Fatal(cmd["action"], resp.Status, err)
		}
		return v
	}
	checkUpdate := func(guest score.BattleView, ready bool) {
		t.Helper()
		if guest.Me != -1 || guest.Viewer == nil || guest.Viewer.ID != b.ID || guest.ChatEnabled {
			t.Fatal("returning player gained access to the current hand")
		}
		_ = socket.SetReadDeadline(time.Now().Add(2 * time.Second))
		var event struct {
			Type string
			Data map[string]any
		}
		if err := socket.ReadJSON(&event); err != nil || event.Type != "battle.updated" || len(event.Data) != 2 ||
			event.Data["roomId"] != room.Code || event.Data["roomVersion"] != float64(guest.Version) {
			t.Fatal("missing host notification", event, err)
		}
		host := play(1, "sync", room, 200).BattleView
		for _, v := range []score.BattleView{guest, host} {
			if v.Version != guest.Version || v.Hand == nil || v.Hand.Number != 2 || v.Hand.Deadline != room.Hand.Deadline ||
				len(v.Hand.Players) != 3 || len(v.Members) != 3 || len(v.NextSeats) != 1 ||
				v.NextSeats[0].ID != b.ID || v.NextSeats[0].Name != b.Name || v.NextSeats[0].Ready != ready {
				t.Fatalf("viewer %d got inconsistent next seats: %+v", v.Me, v.NextSeats)
			}
		}
		if len(host.Hand.Players[0].Cards) != 3 || len(guest.Hand.Players[0].Cards) != 0 {
			t.Fatal("the host's private cards must stay visible only to the host")
		}
		room = host
	}
	checkUpdate(post(map[string]any{"action": "join", "password": "5555", "name": b.Name,
		"waitlist": true, "autoSeat": true, "requestId": "rejoin"}), false)
	checkUpdate(post(map[string]any{"action": "readyNext", "yes": true, "handNo": 2, "requestId": "next"}), true)
	room = play(1, "fold", room, 200).BattleView
	room = play(4, "fold", room, 200).BattleView
	lobby := play(1, "return", room, 200)
	back := play(2, "sync", room, 200)
	if len(lobby.Members) != 4 || lobby.Members[3].ID != b.ID || !lobby.Members[3].Ready ||
		back.Me != 3 || back.Viewer != nil || len(back.NextSeats) != 0 || len(back.Members) != 4 || back.Members[3] != lobby.Members[3] {
		t.Fatal("host and returning player did not see the same ready seat in the lobby")
	}
}
