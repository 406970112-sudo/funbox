package httpapi

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestMiniFeatureEvents(t *testing.T) {
	f := newAdminUsersTestServer(t)
	if err := f.Store.MiniAdmin().BootstrapOwner(context.Background(), f.AdminID); err != nil {
		t.Fatal(err)
	}
	read := func(c *websocket.Conn, kind, id string) {
		t.Helper()
		c.SetReadDeadline(time.Now().Add(3 * time.Second))
		messageType, data, err := c.ReadMessage()
		if err != nil || messageType != websocket.TextMessage {
			t.Fatalf("read event: %d %v", messageType, err)
		}
		var fields map[string]string
		if json.Unmarshal(data, &fields) != nil || fields["type"] != kind || fields["featureId"] != id {
			t.Fatalf("unexpected event: %s", data)
		}
		delete(fields, "type")
		delete(fields, "featureId")
		if len(fields) != 0 {
			t.Fatal("private settings sent to a public socket", fields)
		}
	}
	connect := func() *websocket.Conn {
		t.Helper()
		url := "ws" + strings.TrimPrefix(f.Server.URL, "http") + "/api/v1/miniprogram/feature-events"
		c, _, err := websocket.DefaultDialer.Dial(url, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		read(c, "ready", "")
		return c
	}
	a, b := connect(), connect()
	root := f.Server.URL + "/api/v1/mini-admin/features/"
	body := `{"enabled":false,"visiblePlacements":["home"],"audience":"all","maintenance":false,"revision":0}`
	requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+"mahjong", body, f.MemberToken, 403)
	requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+"general", body, f.AdminToken, 200)
	read(a, "features-changed", "general")
	read(b, "features-changed", "general")
	a.Close()
	requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+"general", body, f.AdminToken, 409)
	requestJSON[map[string]any](t, f.Server.Client(), "PUT", root+"mahjong", body, f.AdminToken, 200)
	read(b, "features-changed", "mahjong")
	connect()
}

func TestMiniFeatureEventsReleaseBackloggedClients(t *testing.T) {
	var h featureEvents
	slow, fast := h.subscribe("release"), h.subscribe("release")
	for i := 0; i <= cap(slow); i++ {
		h.notify("release", "mahjong")
		if (<-fast).FeatureID != "mahjong" {
			t.Fatal("slow client delayed an active one")
		}
	}
	if len(h.clients) != 1 {
		t.Fatal("backlogged client retained")
	}
	h.unsubscribe(slow)
	h.shutdown()
	if _, ok := <-fast; ok || h.subscribe("release") != nil {
		t.Fatal("subscription survived shutdown")
	}
}
