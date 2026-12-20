package score

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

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
