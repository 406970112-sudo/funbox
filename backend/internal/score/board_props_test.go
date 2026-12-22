package score

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"testing"
	"time"
)

func testPropRequest(game, room, actor string) PropRequest {
	var after int64
	one := 1
	return PropRequest{Game: game, Room: room, Actor: actor, After: &after, Price: &one, Request: "first", ID: "rose", Target: &one, Cooldown: 800, Burst: 3, Window: 5}
}
func TestBoardProps(t *testing.T) {
	for _, game := range []string{"gomoku", "xiangqi"} {
		t.Run(game, func(t *testing.T) {
			s := newTestService(t)
			now := time.Now()
			s.now = func() time.Time { return now }
			ctx := context.Background()
			run := s.Gomoku
			if game == "xiangqi" {
				run = s.Xiangqi
			}
			v, _, err := run(ctx, "u:A", GomokuCommand{Action: "create", First: "host", Seconds: 30, Name: "北", Title: "棋局", Password: "123456", RequestID: "desk"})
			if err != nil {
				t.Fatal(err)
			}
			c := testPropRequest(game, v.Code, "u:A")
			if _, err = s.PropEvents(ctx, c, false, nil); err == nil {
				t.Fatal("waiting room")
			}
			v, _, err = run(ctx, "u:B", GomokuCommand{Action: "join", Name: "南", Invite: v.Invite})
			if err != nil {
				t.Fatal(err)
			}
			v, _, err = run(ctx, "u:A", GomokuCommand{Action: "start", Code: v.Code, Version: v.Version})
			if err != nil {
				t.Fatal(err)
			}
			paid := 0
			charge := func(*sql.Tx) error { paid++; return nil }
			if _, err = s.PropEvents(ctx, c, false, nil); err != nil {
				t.Fatal(err)
			}
			first, err := s.PropEvents(ctx, c, false, charge)
			if err != nil || len(first.Props) != 1 || first.Props[0].Target != 1 || len(first.Notify) != 2 {
				t.Fatal(first, err)
			}
			if dup, err := s.PropEvents(ctx, c, false, charge); err != nil || !dup.Replay || len(dup.Notify) > 0 || paid != 1 {
				t.Fatal(dup, err)
			}
			c.ID = "egg"
			if _, err = s.PropEvents(ctx, c, false, charge); !errors.Is(err, ErrActionIDReused) {
				t.Fatal(err)
			}
			c.Actor = "u:C"
			if _, err = s.PropEvents(ctx, c, true, nil); !errors.Is(err, ErrForbidden) {
				t.Fatal(err)
			}
			c.Actor = "u:A"
			c.Request = "next"
			if _, err = s.PropEvents(ctx, c, false, charge); !errors.Is(err, ErrChatTooFast) {
				t.Fatal(err)
			}
			for j := 0; j < 3; j++ {
				now = now.Add(800 * time.Millisecond)
				c.Request = fmt.Sprint(j)
				_, err = s.PropEvents(ctx, c, false, charge)
				if (j < 2 && err != nil) || (j == 2 && !errors.Is(err, ErrChatTooFast)) {
					t.Fatal(j, err)
				}
			}
			c.Actor = "u:B"
			c.After = &first.Sequence
			next, err := s.PropEvents(ctx, c, true, nil)
			if err != nil || len(next.Props) != 2 || next.Sequence != 3 || paid != 3 {
				t.Fatal(next, paid, err)
			}
			after, _, err := run(ctx, "u:A", GomokuCommand{Action: "sync", Code: v.Code})
			if err != nil || v.IdleUntil != after.IdleUntil || v.StartedAt != after.StartedAt || v.Version != after.Version {
				t.Fatal(after, err)
			}
		})
	}
}
func TestPokerProps(t *testing.T) {
	ctx := context.Background()
	send := func(s *Service, c PropRequest) {
		t.Helper()
		bad := c
		zero := 0
		bad.Target = &zero
		if _, err := s.PropEvents(ctx, bad, false, nil); err == nil {
			t.Fatal("self")
		}
		bad = c
		bad.Actor = "u:outsider"
		if _, err := s.PropEvents(ctx, bad, false, nil); err == nil {
			t.Fatal("spectator")
		}
		out, err := s.PropEvents(ctx, c, false, func(*sql.Tx) error { return nil })
		if err != nil || len(out.Messages) != 1 || out.Messages[0].PropID != c.ID || *out.Messages[0].ChatTarget != 1 || len(out.Notify) < 2 {
			t.Fatal(c.Game, out, err)
		}
	}
	g := openWaitTable(t, 4)
	v := g.send("A", BattleCommand{Action: "sync"})
	c := testPropRequest("battle", g.code, "A")
	c.Epoch = v.VoiceEpoch
	send(g.s, c)
	if after := g.send("A", BattleCommand{Action: "sync", ChatAfter: c.After}); after.Version != v.Version || len(after.Messages) != 1 || after.IdleUntil != v.IdleUntil {
		t.Fatal(after)
	}
	h := newHoldemTestTable(t, 2, 4, 0)
	h.act("A", "start")
	before := h.act("A", "sync")
	c = testPropRequest("holdem", before.RoomID, "u:A")
	c.Epoch = before.VoiceEpoch
	send(h.s, c)
	if after := h.act("A", "sync"); after.Version != before.Version || after.IdleUntil != before.IdleUntil || after.Hand.TurnID != before.Hand.TurnID {
		t.Fatal(after)
	}
}
