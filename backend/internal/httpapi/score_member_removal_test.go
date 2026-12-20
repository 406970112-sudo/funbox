package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"

	"my-first-expo-app/backend/internal/score"
)

func TestScoreHTTPGuestRemovalAndApprovedReturn(t *testing.T) {
	server, _ := battleTestServer(t)
	client := server.Client()
	base := server.URL + "/api/v1/score-rooms"
	created := scoreRequestJSON[score.CreateRoomResult](t, client, http.MethodPost, base,
		map[string]any{"name": "周末", "displayName": "房主", "gameType": "generic", "password": "1234"}, "", http.StatusCreated)
	join := map[string]any{"inviteToken": created.InviteToken, "displayName": "小满"}
	guest := scoreRequestJSON[score.JoinRoomResult](t, client, http.MethodPost, base+"/join", join, "", http.StatusCreated)
	roomURL := base + "/" + created.Room.ID
	url := roomURL + "/participants/" + guest.Actor.ParticipantID + "/remove"
	body := map[string]any{"action": "remove", "expectedRoomVersion": guest.Room.Version, "clientActionId": "move"}
	scoreRequestJSON[map[string]string](t, client, http.MethodPost, url, body, guest.GuestToken, http.StatusForbidden)
	removed := scoreRequestJSON[scoreRoomResponse](t, client, http.MethodPost, url, body, created.GuestToken, http.StatusOK).Room
	reason := scoreRequestJSON[map[string]string](t, client, http.MethodGet, roomURL, nil, guest.GuestToken, http.StatusForbidden)
	if reason["error"] != "score_member_removed" || len(removed.Participants) != 2 || removed.Participants[1].Status != score.ParticipantRemoved {
		t.Fatal("missing removal", reason, removed.Participants)
	}
	rejoin := func(want int) {
		t.Helper()
		payload, err := json.Marshal(join)
		if err != nil {
			t.Fatal(err)
		}
		req, err := http.NewRequest(http.MethodPost, base+"/join", bytes.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Score-Previous-Token", guest.GuestToken)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var result struct {
			Error string `json:"error"`
			score.JoinRoomResult
		}
		if err := json.NewDecoder(res.Body).Decode(&result); err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want || (want == http.StatusForbidden && result.Error != "score_rejoin_approval") {
			t.Fatal(res.StatusCode, result.Error)
		}
		if want == http.StatusCreated && (result.Actor.ParticipantID != guest.Actor.ParticipantID || result.GuestToken == guest.GuestToken) {
			t.Fatal("wrong participant or credential")
		}
	}
	rejoin(http.StatusForbidden)
	scoreRequestJSON[scoreRoomResponse](t, client, http.MethodPost, url, map[string]any{"action": "allowRejoin", "clientActionId": "allow", "expectedRoomVersion": removed.Version}, created.GuestToken, http.StatusOK)
	rejoin(http.StatusCreated)
}
