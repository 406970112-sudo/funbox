package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/score"
)

func TestBattleConfigRealtime(t *testing.T) {
	base, play, desk := voiceTestRoom(t)
	room := desk(1, 3)
	post := func(player byte, cmd score.BattleCommand) score.BattleView {
		t.Helper()
		cmd.Code = room.Code
		data, _ := json.Marshal(cmd)
		req, err := http.NewRequest(http.MethodPost, base+"/api/v1/miniprogram/three-card?placement=home", bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Battle-Key", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{player}, 32)))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var v score.BattleView
		if err := json.NewDecoder(res.Body).Decode(&v); err != nil || res.StatusCode != 200 {
			t.Fatal(cmd.Action, err, res.Status)
		}
		return v
	}
	post(4, score.BattleCommand{Action: "join", Waitlist: true, Name: "旁观", Password: "5555", RequestID: "viewer"})
	room = play(1, "fold", room, 200).BattleView
	room = play(3, "fold", room, 200).BattleView
	room = play(1, "return", room, 200).BattleView
	var sockets []*websocket.Conn
	for _, id := range []int{1, 2, 3, 4} {
		ws := dialScoreSocket(t, base, play(id, "ticket", room, 200).Ticket)
		defer ws.Close()
		sockets = append(sockets, ws)
	}
	expect := func(socket *websocket.Conn, version int64) {
		t.Helper()
		_ = socket.SetReadDeadline(time.Now().Add(2 * time.Second))
		var event struct {
			Type string
			Data map[string]any
		}
		if err := socket.ReadJSON(&event); err != nil || event.Type != "battle.updated" || len(event.Data) != 2 ||
			event.Data["roomId"] != room.Code || event.Data["roomVersion"] != float64(version) {
			t.Fatal("expected room version only", event, err)
		}
	}
	updated := post(1, score.BattleCommand{Action: "configure", Title: "第二局", Cap: 50, Limit: 6, Version: room.Version, RequestID: "update"})
	for i, ws := range sockets {
		expect(ws, updated.Version)
		if i == 0 {
			continue
		}
		v := post(byte(i+1), score.BattleCommand{Action: "sync", Version: room.Version})
		if v.ConfigNotice == nil || v.ConfigNotice.Unread != 1 || v.ConfigNotice.After.Cap != 50 || len(v.Records) != 1 || v.ConfigNotice.Readers != nil {
			t.Fatal("missing personalized notice", i, v)
		}
	}
	reply := post(2, score.BattleCommand{Action: "configRead", ChangeID: updated.ConfigNotice.ID, Version: updated.Version, Yes: true, RequestID: "ack"})
	expect(sockets[0], reply.Version)
	host := post(1, score.BattleCommand{Action: "sync", Version: updated.Version})
	if !host.Members[1].Ready || !host.ConfigNotice.Readers[0].Read || host.ConfigNotice.Readers[1].Read {
		t.Fatal(host)
	}
}
