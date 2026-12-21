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
	if _, _, err := s.SendBattleChat(ctx, "outsider", cmd); !errors.Is(err, ErrForbidden) {
		t.Fatal("outsider can chat", err)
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

func TestChatPhraseGames(t *testing.T) {
	for _, holdem := range []bool{false, true} {
		for id := 1; id <= len(chatPhrases); id++ {
			body, icon, err := chatContent(id, "", 0, true, holdem)
			allowed := id <= 22 || id >= 32 || (id <= 25 && !holdem) || (id >= 26 && holdem)
			if !allowed {
				if !errors.Is(err, ErrInvalidInput) {
					t.Fatalf("wrong game holdem=%t id=%d err=%v", holdem, id, err)
				}
			} else if err != nil || body != chatPhrases[id-1].text || icon != chatPhrases[id-1].sticker {
				t.Fatalf("holdem=%t id=%d: %q, %d, %v", holdem, id, body, icon, err)
			}
		}
	}
}

func TestBattleChatReaction(t *testing.T) {
	g := openWaitTable(t, 3)
	var after int64
	zero, self, other, beyond := 0, 1, 2, 3
	cmd := BattleCommand{Code: g.code, RequestID: "tea", ChatAfter: &after, Sticker: 7, ChatTarget: &zero}
	send := func(c BattleCommand, want error) []BattleMessage {
		t.Helper()
		messages, _, err := g.s.SendBattleChat(context.Background(), "B", c)
		if !errors.Is(err, want) {
			t.Fatalf("got %v want %v", err, want)
		}
		return messages
	}
	for _, target := range []*int{&self, &beyond} {
		bad := cmd
		bad.ChatTarget = target
		send(bad, ErrInvalidInput)
	}
	bad := cmd
	bad.Sticker = 3
	send(bad, ErrInvalidInput)
	bad.Sticker, bad.PhraseID = 0, 22
	send(bad, ErrInvalidInput)
	for i := 0; i < 2; i++ {
		msg := send(cmd, nil)
		if len(msg) != 1 || msg[0].Sticker != 7 || msg[0].ChatTarget == nil || *msg[0].ChatTarget != 0 || msg[0].Seat != 1 {
			t.Fatal(msg)
		}
	}
	cmd.ChatTarget = &other
	send(cmd, ErrActionIDReused)
	cmd.ChatTarget = nil
	send(cmd, ErrActionIDReused)
}

func TestBattleLobbyChat(t *testing.T) {
	ctx := context.Background()
	g := &waitTable{t: t, s: newTestService(t)}
	host := g.send("A", BattleCommand{Action: "create", Limit: 4, Cap: 10, Title: "牌友", Name: "A", Password: "1234"})
	g.code, g.invite = host.Code, host.Invite
	if !host.ChatEnabled || host.ChatID == "" {
		t.Fatal("missing lobby chat")
	}
	if _, err := g.s.BattleVoiceSeat(ctx, "A", g.code); !errors.Is(err, ErrForbidden) {
		t.Fatal("voice before deal", err)
	}
	var after int64
	cmd := BattleCommand{Code: g.code, RequestID: "hello", PhraseID: 33, ChatAfter: &after, VoiceEpoch: host.VoiceEpoch}
	if batch, _, err := g.s.SendBattleChat(ctx, "A", cmd); err != nil || len(batch) != 1 || batch[0].Text != "再喊一位" {
		t.Fatal(batch, err)
	}
	for _, name := range []string{"B", "C", "D"} {
		guest := g.send(name, BattleCommand{Action: "join", Invite: g.invite, Name: name, ChatAfter: &after})
		if !guest.ChatEnabled || guest.ChatID != host.ChatID || len(guest.Messages) != 1 {
			t.Fatal("joining lost chat", guest.Messages)
		}
	}
	g.send("B", BattleCommand{Action: "leave"})
	lobby := g.send("A", BattleCommand{Action: "sync", ChatAfter: &after})
	if lobby.VoiceEpoch == host.VoiceEpoch || len(lobby.Messages) != 0 {
		t.Fatal("chat carried over a seat change")
	}
	if _, _, err := g.s.SendBattleChat(ctx, "C", cmd); !errors.Is(err, ErrForbidden) {
		t.Fatal("stale target accepted", err)
	}
	target := 0
	cmd.VoiceEpoch, cmd.Sticker, cmd.PhraseID, cmd.ChatTarget = lobby.VoiceEpoch, 7, 0, &target
	if batch, targets, err := g.s.SendBattleChat(ctx, "C", cmd); err != nil || len(targets) != 3 || len(batch) != 1 || batch[0].Seat != 1 {
		t.Fatal(batch, targets, err)
	}
	for _, name := range []string{"C", "D"} {
		g.send(name, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	table := g.send("D", BattleCommand{Action: "sync", ChatAfter: &after})
	if table.ChatID != host.ChatID || table.VoiceEpoch != lobby.VoiceEpoch || len(table.Messages) != 1 || table.Messages[0].Sticker != 7 {
		t.Fatal("deal lost lobby message", table.Messages)
	}
}
