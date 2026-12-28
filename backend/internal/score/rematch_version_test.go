package score

import (
	"encoding/json"
	"errors"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestRematchUsesInvitingFeatureVersion(t *testing.T) {
	closed := miniadmin.FeatureSettings{Audience: "all", VisiblePlacements: []string{"home"}}
	t.Run("three-card sweep respects trial closure", func(t *testing.T) {
		g, h, admin := endedPointsBattle(t)
		trial := miniadmin.WithFeatureVersion(h.ctx, "trial")
		v, _, err := h.s.Battle(trial, "u:A", BattleCommand{
			Code: g.code, Action: "rematch", Placement: "home", HandNo: 1, Version: g.version, RequestID: "trial",
		})
		if err != nil || v.Continue == nil {
			t.Fatal(v, err)
		}
		g.version = v.Version
		g.send("u:B", BattleCommand{Action: "respond", HandNo: 1, Poll: v.Continue.ID, Yes: true})
		if _, err := admin.UpdateFeature(trial, "three-card", "owner", 0, closed); err != nil {
			t.Fatal(err)
		}
		h.now = v.Continue.Deadline
		if err := h.s.CloseIdleRooms(h.ctx); err != nil {
			t.Fatal(err)
		}
		v = g.send("u:A", BattleCommand{Action: "sync"})
		if v.Continue != nil || v.Hand == nil || v.Hand.Number != 1 || v.Match.active() != 3 {
			t.Fatal("trial closed, yet the sweep advanced the match or removed a player")
		}
	})
	t.Run("holdem sweep respects develop opening", func(t *testing.T) {
		h, admin := endedPointsHoldem(t)
		release := h.ctx
		h.ctx = miniadmin.WithFeatureVersion(release, "develop")
		open := closed
		open.Enabled = true
		if _, err := admin.UpdateFeature(h.ctx, "holdem", "owner", 0, open); err != nil {
			t.Fatal(err)
		}
		if f, err := admin.GetFeature(release, "holdem"); err != nil || f.Enabled {
			t.Fatal("develop affected release", f, err)
		}
		invite := h.command("rematch")
		invite.Placement = "home"
		poll := h.run("A", invite).Rematch
		h.ctx = release
		h.act("B", "respond")
		h.now = poll.Deadline
		if _, err := h.s.SweepHoldem(release); err != nil {
			t.Fatal(err)
		}
		v := h.act("A", "sync")
		if v.Hand == nil || v.Hand.Number != 2 || v.Match.active() != 2 {
			t.Fatal("release settings cancelled a development rematch")
		}
	})
	t.Run("gomoku response respects trial closure", func(t *testing.T) {
		h, admin := matchFixture(t)
		trial := miniadmin.WithFeatureVersion(h.ctx, "trial")
		var v GomokuView
		for i, c := range []GomokuCommand{
			{Action: "create", Name: "A", Title: "续局", First: "host", Seconds: 30, Password: "1234", RequestID: "create"},
			{Action: "join", Name: "B", Password: "1234"},
			{Action: "start"},
			{Action: "resign"},
			{Action: "rematch", Placement: "home"},
		} {
			c.Code, c.Version = v.Code, v.Version
			var err error
			v, _, err = h.s.Gomoku(trial, []string{"u:A", "u:B"}[i%2], c)
			if err != nil {
				t.Fatal(c.Action, err)
			}
		}
		if _, err := admin.UpdateFeature(trial, "gomoku", "owner", 0, closed); err != nil {
			t.Fatal(err)
		}
		_, _, err := h.s.Gomoku(h.ctx, "u:B", GomokuCommand{Action: "respond", Yes: true, Code: v.Code, Version: v.Version})
		if !errors.Is(err, ErrRematchRestricted) {
			t.Fatalf("release accepted a closed trial rematch: %v", err)
		}
	})
}

func TestLegacyRematchUsesRelease(t *testing.T) {
	h, admin := matchFixture(t)
	trial := miniadmin.WithFeatureVersion(h.ctx, "trial")
	closed := miniadmin.FeatureSettings{Audience: "all", VisiblePlacements: []string{"home"}}
	if _, err := admin.UpdateFeature(trial, "three-card", "owner", 0, closed); err != nil {
		t.Fatal(err)
	}
	var room battleRoom
	if err := json.Unmarshal([]byte(`{"RematchFrom":"home","rematch":{"id":1}}`), &room); err != nil {
		t.Fatal(err)
	}
	tx, err := h.s.store.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := room.advanceDeadlines(trial, tx, h.now); err != nil || room.RematchFrom != "home" || room.Continue == nil {
		t.Fatal("old rematch lost its placement or inherited the responder's trial settings", err)
	}
}
