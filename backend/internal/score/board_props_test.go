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
	for _, game := range []string{"gomoku", "xiangqi", "junqi"} {
		t.Run(game, func(t *testing.T) {
			s := newTestService(t)
			now := time.Now()
			s.now = func() time.Time { return now }
			ctx := context.Background()
			run := s.Gomoku
			create := GomokuCommand{Action: "create", First: "host", Seconds: 30, Name: "北", Title: "棋局", Password: "123456", RequestID: "desk"}
			if game == "xiangqi" {
				run = s.Xiangqi
			} else if game == "junqi" {
				run = s.Junqi
				create.Variant = "flip"
			}
			v, _, err := run(ctx, "u:A", create)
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
			zero := 0
			c.Price = &zero
			c.Request = "board-response"
			c.ID = "heart"
			c.ReplyTo = first.Sequence
			c.After = &next.Sequence
			response, err := s.PropEvents(ctx, c, false, charge)
			if err != nil || len(response.Props) != 1 || response.Props[0].ReplyTo != first.Sequence || response.Props[0].Target != 0 || response.Props[0].ReplyFrom != "rose" {
				t.Fatal(response, err)
			}
			now = now.Add(5 * time.Second)
			tea := testPropRequest(game, v.Code, "u:A")
			tea.ID, tea.Request, tea.After = "gongfu", "tea", &response.Sequence
			poured, err := s.PropEvents(ctx, tea, false, charge)
			if err != nil {
				t.Fatal(err)
			}
			c.ID, c.Request, c.ReplyTo, c.After = "tap", "thanks", poured.Sequence, &poured.Sequence
			tap, err := s.PropEvents(ctx, c, false, charge)
			if err != nil || len(tap.Props) != 1 || tap.Props[0].ReplyFrom != "gongfu" || tap.Props[0].Target != 0 {
				t.Fatal(tap, err)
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
	zero := 0
	seq := int64(1)
	c.After = &seq
	c.Actor = "u:B"
	c.Target = &zero
	c.Request = "holdem-response"
	c.ReplyTo = seq
	c.Price = &zero
	c.ID = "heart"
	reply, err := h.s.PropEvents(ctx, c, false, func(*sql.Tx) error { return nil })
	if err != nil || len(reply.Messages) != 1 || reply.Messages[0].ReplyTo != seq || reply.Messages[0].Seat != 1 {
		t.Fatal(reply, err)
	}
	if after := h.act("A", "sync"); after.Version != before.Version || after.IdleUntil != before.IdleUntil || after.Hand.TurnID != before.Hand.TurnID {
		t.Fatal(after)
	}
}

func TestPropResponsePairs(t *testing.T) {
	for from, to := range map[string]string{
		"egg": "tomato", "bomb": "shield", "rose": "heart", "cheers": "cheers",
		"chicken": "cage", "slipper": "pan", "storm": "umbrella", "splash": "ice",
		"award": "director", "bowl": "leg", "wash": "clothes", "wind": "umbrella",
		"wall": "ladder", "apprentice": "seal", "match": "extinguisher",
		"hotpot": "cheers", "rod": "fish", "gongfu": "tap",
	} {
		t.Run(from, func(t *testing.T) {
			ctx := context.Background()
			g := openWaitTable(t, 4)
			a := testPropRequest("battle", g.code, "A")
			a.ID = from
			a.Epoch = g.send("A", BattleCommand{Action: "sync"}).VoiceEpoch
			count := 0
			pay := func(*sql.Tx) error { count++; return nil }
			sent, err := g.s.PropEvents(ctx, a, false, pay)
			if err != nil {
				t.Fatal(err)
			}
			zero := 0
			r := a
			r.Request = "respond"
			r.Target = &zero
			r.After = &sent.Sequence
			r.ReplyTo = sent.Sequence
			r.Actor = "B"
			r.ID = to
			if to == "heart" || to == "director" || to == "tap" {
				r.Price = &zero
			}
			reject := func(c PropRequest) {
				t.Helper()
				if _, e := g.s.PropEvents(ctx, c, false, pay); !errors.Is(e, ErrPropReply) {
					t.Fatalf("invalid reply accepted: %+v %v", c, e)
				}
			}
			bad := r
			bad.Actor = "C"
			reject(bad)
			bad = r
			bad.ID = "clap"
			reject(bad)
			g.now = g.now.Add(10001 * time.Millisecond)
			reject(r)
			g.now = g.now.Add(-time.Second)
			if count != 1 {
				t.Fatal("charged on rejection", count)
			}
			out, err := g.s.PropEvents(ctx, r, false, pay)
			if err != nil || len(out.Messages) != 1 || out.Messages[0].ReplyTo != sent.Sequence || out.Messages[0].PropID != to || out.Messages[0].ReplyFrom != from {
				t.Fatal(out, err)
			}
			replay, err := g.s.PropEvents(ctx, r, false, pay)
			if err != nil || !replay.Replay || count != 2 {
				t.Fatal(replay, err, count)
			}
			bad = r
			bad.ReplyTo = 0
			if _, err = g.s.PropEvents(ctx, bad, false, pay); !errors.Is(err, ErrActionIDReused) {
				t.Fatal("lost binding", err)
			}
			r.Request = "again"
			reject(r)
			if count != 2 {
				t.Fatal("duplicate charged")
			}
		})
	}
}

func TestHoldemTeaStickerReply(t *testing.T) {
	h, _ := walletTable(t, 2)
	v := h.act("A", "start")
	zero, one := 0, 1
	var after int64
	reply := testPropRequest("holdem", v.RoomID, "u:B")
	reply.ID, reply.Epoch, reply.Target, reply.Price, reply.After = "tap", v.VoiceEpoch, &zero, &zero, &after
	for _, msg := range []struct {
		sticker int
		target  *int
	}{
		{7, nil}, // a public sticker is not a directed gift
		{19, &one},
		{7, &one},
	} {
		h.now += 800
		chat := h.command("chat")
		chat.Sticker, chat.ChatTarget, chat.ChatAfter = msg.sticker, msg.target, &after
		messages := h.run("A", chat).Messages
		if len(messages) != 1 {
			t.Fatal(messages)
		}
		after = messages[0].ID
		reply.ReplyTo = after
		out, err := h.sendMatchProp(reply)
		if msg.target == nil || msg.sticker != 7 {
			if !errors.Is(err, ErrPropReply) {
				t.Fatal(msg, out, err)
			}
			continue
		}
		if err != nil || out.Charged != 0 || out.RoomVersion != v.Version || len(out.Messages) != 1 || out.Messages[0].ReplyFrom != "tea" || out.Messages[0].ReplyTo != after {
			t.Fatal(out, err)
		}
	}
	h.count("mini_match_prop_uses", 0)
}

func TestNewMatchPropPairs(t *testing.T) {
	sendPair := func(h *holdemTestTable, v BattleView, from, to string, sichuan bool) {
		t.Helper()
		c := testPropRequest("battle", v.Code, "u:A")
		c.Epoch, c.ID, c.Sichuan, c.Sangong = v.VoiceEpoch, from, sichuan, !sichuan
		sent, err := h.sendMatchProp(c)
		if err != nil || sent.Charged != 1 || sent.RoomVersion != v.Version+1 {
			t.Fatal(sent, err)
		}
		zero := 0
		c.Actor, c.ID, c.Request, c.Target = "u:B", to, "counter", &zero
		c.After, c.ReplyTo = &sent.Sequence, sent.Sequence
		reply, err := h.sendMatchProp(c)
		if err != nil || reply.Charged != 1 || len(reply.Messages) != 1 || reply.Messages[0].ReplyFrom != from || reply.RoomVersion != v.Version+2 {
			t.Fatal(reply, err)
		}
		replay, err := h.sendMatchProp(c)
		if err != nil || !replay.Replay || replay.Charged != 0 || replay.Balance != reply.Balance {
			t.Fatal(replay, err)
		}
		h.count("mini_match_prop_uses", 2)
	}
	sg := newSangongFixture(t, 3, true)
	sg.bet("B", 9) // Free some of the dealer's reserved points.
	sendPair(sg.holdemTestTable, sg.v, "wash", "clothes", false)
	sc := startSichuanRoom(t, true)
	sendPair(sc.holdemTestTable, sc.view, "match", "extinguisher", true)
}
