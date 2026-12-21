package score

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestBattleChatRestoreSeat(t *testing.T) {
	g := openWaitTable(t, 4)
	var after int64
	_, _, err := g.s.SendBattleChat(context.Background(), "B", BattleCommand{
		Code: g.code, RequestID: "greeting", Text: "大家好", ChatAfter: &after,
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"join", "sync"} {
		c := BattleCommand{Action: action, Invite: g.invite}
		if v := g.send("A", c); len(v.Messages) != 0 {
			t.Fatal(action, "legacy client received chat")
		}
		c.ChatAfter = &after
		if v := g.send("A", c); len(v.Messages) != 1 || v.Messages[0].Text != "大家好" {
			t.Error(action, "missing history on seat restore", v.Messages)
		}
		c.Name, c.Waitlist = "D", true
		if v := g.send("D", c); v.Viewer == nil || v.ChatEnabled || len(v.Messages) != 0 {
			t.Fatal(action, "spectator received chat")
		}
	}
	after = 1
	if v := g.send("A", BattleCommand{Action: "join", Invite: g.invite, ChatAfter: &after}); len(v.Messages) != 0 {
		t.Fatal("join repeated messages at the cursor", v.Messages)
	}
}

func TestBattleChatSyncAcrossLobby(t *testing.T) {
	g := openWaitTable(t, 3)
	g.end()
	previous := g.version
	lobby := g.send("A", BattleCommand{Action: "return"})
	for _, actor := range []string{"B", "C"} {
		g.send(actor, BattleCommand{Action: "ready", Yes: true})
	}
	table := g.send("A", BattleCommand{Action: "start"})
	var after int64
	for _, actor := range []string{"B", "C"} {
		_, _, err := g.s.SendBattleChat(context.Background(), actor, BattleCommand{
			Code: g.code, VoiceEpoch: table.VoiceEpoch, RequestID: actor, Text: actor, ChatAfter: &after,
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	after = 1
	for _, version := range []int64{0, previous, lobby.Version, table.Version} {
		v, _, err := g.s.Battle(context.Background(), "A", BattleCommand{
			Action: "sync", Code: g.code, Version: version, ChatAfter: &after,
		})
		if err != nil {
			t.Fatal(err)
		}
		if version == previous {
			if len(v.Messages) != 2 || v.Messages[0].Text != "B" || v.Messages[1].Text != "C" {
				t.Error("stale cursor skipped messages at new table", v.Messages)
			}
		} else if len(v.Messages) != 1 || v.Messages[0].Text != "C" {
			t.Error("ignored valid cursor", version, v.Messages)
		}
	}
}

func TestBattleChatLifecycle(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	var room BattleView
	var cursor int64
	play := func(actor, action string, cmd BattleCommand) {
		t.Helper()
		cmd.Action, cmd.Code, cmd.Version = action, room.Code, room.Version
		cmd.RequestID = fmt.Sprintf("%s-%d", action, room.Version)
		var err error
		room, _, err = s.Battle(ctx, actor, cmd)
		if err != nil {
			t.Fatal(action, err)
		}
	}
	play("a", "create", BattleCommand{Title: "牌桌聊天", Name: "a", Password: "1234", Limit: 3, Cap: 10})
	invite := room.Invite
	cmd := BattleCommand{Code: room.Code, Action: "chat", RequestID: "hello", Text: "大家好", ChatAfter: &cursor}
	for _, actor := range []string{"b", "c"} {
		play(actor, "join", BattleCommand{Name: actor, Invite: invite})
		play(actor, "ready", BattleCommand{Yes: true})
	}
	if _, _, err := s.SendBattleChat(ctx, "a", cmd); !errors.Is(err, ErrForbidden) {
		t.Fatal("lobby can chat", err)
	}
	play("a", "start", BattleCommand{})
	for i := 1; i <= battleChatLimit+3; i++ {
		cmd.RequestID = fmt.Sprint(i)
		now = now.Add(time.Second)
		batch, targets, err := s.SendBattleChat(ctx, "b", cmd)
		if err != nil || len(batch) != 1 || len(targets) != 3 || batch[0].ID != int64(i) {
			t.Fatal(i, batch, targets, err)
		}
		cursor = batch[0].ID
	}
	cursor = 0
	play("a", "sync", BattleCommand{ChatAfter: &cursor})
	if len(room.Messages) != battleChatLimit || room.Messages[0].ID != 4 || room.Hand.Turn >= 0 {
		t.Fatal("retention or timeout", room.Hand.Turn, len(room.Messages))
	}
	play("a", "rematch", BattleCommand{})
	for _, actor := range []string{"b", "c"} {
		play(actor, "respond", BattleCommand{Poll: room.Continue.ID, Yes: true})
	}
	play("c", "sync", BattleCommand{ChatAfter: &cursor})
	if len(room.Messages) != battleChatLimit {
		t.Fatal("rematch lost history")
	}
	now = now.Add(2 * time.Minute)
	play("a", "sync", BattleCommand{})
	play("a", "return", BattleCommand{})
	checkEmpty := func() {
		t.Helper()
		var n int
		if err := s.store.db.QueryRow("SELECT COUNT(*) FROM battle_chat WHERE code=?", room.Code).Scan(&n); err != nil || n != 0 {
			t.Fatal(n, err)
		}
	}
	checkEmpty()
	for _, actor := range []string{"b", "c"} {
		play(actor, "ready", BattleCommand{Yes: true})
	}
	play("a", "start", BattleCommand{})
	if _, _, err := s.SendBattleChat(ctx, "b", cmd); !errors.Is(err, ErrForbidden) {
		t.Fatal("stale table accepted", err)
	}
	cmd.VoiceEpoch = room.VoiceEpoch
	if batch, _, err := s.SendBattleChat(ctx, "b", cmd); err != nil || len(batch) != 1 || batch[0].ID != 1 {
		t.Fatal(batch, err)
	}
	now = now.Add(roomIdleTimeout)
	if err := s.CloseIdleRooms(ctx); err != nil {
		t.Fatal(err)
	}
	checkEmpty()
}
