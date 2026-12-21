package score

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func TestHoldemChatDedupeAndRoster(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 0)
	h.act("A", "start")
	h.join("C", "C")
	initial := h.act("A", "sync")
	var after int64
	first := h.command("chat")
	first.Text, first.ChatAfter = "好牌！", &after
	v, targets, err := h.s.Holdem(h.ctx, "u:A", first)
	if err != nil || len(targets) != 0 || !slices.Equal(v.ChatTargets, []string{"u:A", "u:B"}) || len(v.Messages) != 1 || v.Messages[0].ID != 1 {
		t.Fatal(v, targets, err)
	}
	if w := h.act("C", "sync"); len(w.Messages) > 0 || w.ChatEnabled || w.VoiceEpoch != 0 {
		t.Fatal(w)
	}
	h.reject("C", first, ErrForbidden)
	h.act("A", "sync")
	bad := first
	bad.Text = "不同的内容"
	h.reject("A", bad, ErrActionIDReused)
	h.now += 699
	bad.RequestID = "tooSoon"
	h.reject("A", bad, ErrChatTooFast)
	h.now++
	for _, text := range []string{"\t", "\nOK", "\u200b", strings.Repeat("好", 81), "你好\u202e", "  "} {
		bad.Text = text
		h.reject("A", bad, ErrInvalidInput)
	}
	bad.Text, bad.Sticker = "ok", 8
	h.reject("A", bad, ErrInvalidInput)
	bad.Text, bad.Sticker = "", chatStickerCount+1
	h.reject("A", bad, ErrInvalidInput)
	bad.Text, bad.Sticker, bad.QuickOnly = "好牌！", 0, true
	h.reject("A", bad, ErrInvalidInput)
	bad.Text, bad.PhraseID = "", len(chatPhrases)+1
	h.reject("A", bad, ErrInvalidInput)
	bad.PhraseID = 7
	if v = h.run("A", bad); v.Messages[1].Text != "别走，决战到天亮！" || v.Messages[1].QuickSticker != 1 {
		t.Fatal(v)
	}
	for i := 3; i <= 62; i++ {
		h.now += 700
		c := h.command("chat")
		c.Sticker, c.ChatAfter, c.QuickOnly = i%chatStickerCount+1, &after, true
		v = h.run("A", c)
		if v.Version != initial.Version || v.IdleUntil != initial.IdleUntil || v.Hand.TurnID != initial.Hand.TurnID || v.PlayVersion != initial.PlayVersion {
			t.Fatal("chat advanced the game")
		}
	}
	v, targets, err = h.s.Holdem(h.ctx, "u:A", first)
	if err != nil || len(targets) != 0 || len(v.ChatTargets) != 0 || len(v.Messages) != 60 || v.Messages[0].ID != 3 || v.Messages[59].ID != 62 {
		t.Fatal(err, v.Messages, targets)
	}
	after = 60
	v = h.run("A", first)
	if len(v.Messages) != 2 {
		t.Fatal(v)
	}
	h.count("holdem_chat", 60)
	h.count("holdem_chat_receipts", 62)
	h.act(h.turn(), "fold")
	h.act("A", "rematch")
	v = h.act("B", "respond")
	if v.VoiceEpoch != initial.VoiceEpoch || len(v.Messages) != 60 {
		t.Fatal(v)
	}
	h.act(h.turn(), "fold")
	c := h.command("rematch")
	c.IDs = []int{3}
	h.act("C", "queue")
	c.Version = h.v.Version
	h.run("A", c)
	h.act("C", "waitReply")
	v = h.act("B", "respond")
	if !v.MediaReset || v.VoiceEpoch == initial.VoiceEpoch || len(v.Messages) != 0 {
		t.Fatal(v)
	}
	h.count("holdem_chat", 0)
	h.count("holdem_chat_receipts", 0)
	h.reject("A", first, ErrForbidden)
}

func TestHoldemPasswordAndRoomCode(t *testing.T) {
	h := newHoldemTestTable(t, 1, 2, 30)
	c := h.command("join")
	c.RoomID, c.Password, c.Name = "", "1200", "B"
	h.reject("B", c, ErrPasswordInvalid)
	c.Password = "0012"
	if v := h.run("B", c); v.Me != 1 || v.MemberID != 2 {
		t.Fatal(v)
	}
	again := h.run("B", c)
	if !again.Replayed || again.Version != 2 {
		t.Fatal(again)
	}
	c.Password = "0112"
	h.reject("B", c, ErrActionIDReused)
	extra := h.command("join")
	extra.Name, extra.Invite = "C", h.invite
	h.reject("C", extra, ErrRoomFull)
	wrong := h.command("sync")
	wrong.RoomID = "incorrect"
	h.reject("A", wrong, ErrRoomNotFound)
	wrong.RoomID = ""
	h.reject("A", wrong, ErrInvalidInput)
	wrong.Invite = h.invite
	h.run("A", wrong)
	h.reject("C", wrong, ErrForbidden)
	if _, err := h.s.HoldemVoiceSeat(h.ctx, "u:A", h.v.RoomID); !errors.Is(err, ErrForbidden) {
		t.Fatal(err)
	}
	tx, err := h.s.store.db.BeginTx(h.ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	retry, err := h.s.insertRoom(h.ctx, tx, "duplicate", "p", h.v.Code, "C", "C", CreateRoomInput{}, "", h.s.now())
	if err != nil || !retry {
		t.Fatal("offline score accepted holdem room code", retry, err)
	}
	if used, err := sharedRoomCodeUsed(h.ctx, tx, h.v.Code); err != nil || !used {
		t.Fatal("occupied code not found", err)
	}
	for i := 0; i < 10; i++ {
		code, err := nextBattleCode(h.ctx, tx)
		if err != nil || code == h.v.Code || !battleCode.MatchString(code) {
			t.Fatal("code occupied", code, err)
		}
	}
}

func TestHoldemWaitlistTimeoutAtBoundary(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 0)
	h.act("A", "start")
	for _, name := range []string{"C", "D"} {
		h.join(name, name)
		h.act(name, "queue")
	}
	h.act(h.turn(), "fold")
	c := h.command("rematch")
	c.IDs = []int{4, 3}
	v := h.run("A", c)
	h.now = v.Rematch.Deadline - 1
	h.act("B", "respond")
	h.act("D", "waitReply")
	h.now++
	h.reject("C", h.command("waitReply"), ErrVersionConflict)
	v = h.act("A", "sync")
	if v.Phase != "playing" || v.Hand.Number != 2 || len(v.Members) != 3 || v.Members[2].Name != "D" || len(v.Waiting) != 1 || v.Waiting[0].Name != "C" {
		t.Fatal(v)
	}
	if v.Hand.Deadline != 0 || v.Hand.TurnID < 2 {
		t.Fatal("unlimited timer or reused turn ID", v.Hand)
	}
}

func TestHoldemSummaryAfterLastHandExit(t *testing.T) {
	h := newHoldemTestTable(t, 3, 4, 0)
	h.act("A", "start")
	c := h.command("remove")
	c.MemberID = 2
	h.run("A", c)
	h.act("A", "settleAfterHand")
	h.act("C", "leaveAfterHand")
	for h.v.Phase == "playing" {
		action := "check"
		if h.v.Hand.Players[h.v.Hand.Turn].StreetPaid < h.v.Hand.Highest {
			action = "fold"
		}
		v := h.act(h.turn(), action)
		if v.Left {
			h.act("A", "sync")
		}
	}
	if h.v.Final == nil || len(h.v.Final.Rows) != 3 || h.v.Completed != 1 {
		t.Fatal(h.v)
	}
	for _, row := range h.v.Final.Rows {
		if row.Count != 1 || row.Left != (row.Name != "A") {
			t.Fatal(row)
		}
		stmt := h.act(row.Name, "statement")
		if stmt.Final.SettlementID != h.v.Final.SettlementID {
			t.Fatal(stmt)
		}
	}
	if v := h.act("B", "sync"); !v.Left || !v.Kicked || v.Final != nil || v.Hand != nil {
		t.Fatal(v)
	}
	h.count("mini_game_results", 3)
}

func TestHoldemInvalidCreate(t *testing.T) {
	h := newHoldemTestTable(t, 1, 2, 30)
	for i, input := range [][4]int{{1, 20, 2, 30}, {7, 20, 2, 30}, {2, 1, 2, 30}, {2, 1000, 2, 30}, {2, 20, 8, 30}, {2, 5, 10, 30}, {2, 20, 2, 31}} {
		c := h.command("create")
		c.Name, c.Password, c.Title = "A", "0000", fmt.Sprint("rule", i)
		c.Limit, c.Cap, c.BigBlind, c.TurnSeconds = input[0], input[1], input[2], input[3]
		h.reject("A", c, ErrInvalidInput)
	}
	h.count("holdem_rooms", 1)
}

func TestHoldemChatAndOverdueTurnNotifyDifferentAudiences(t *testing.T) {
	h := newHoldemTestTable(t, 4, 5, 30)
	h.act("A", "start")
	h.join("E", "E")
	leaving := h.v.Members[(h.v.Hand.Turn+2)%4].Name
	if leaving == "A" {
		leaving = h.v.Members[(h.v.Hand.Turn+3)%4].Name
	}
	h.act(leaving, "leaveAfterHand")
	initial := h.act("A", "sync")
	h.now = initial.Hand.Deadline
	c := h.command("chat")
	c.Text, c.ChatAfter = "这手好难", new(int64)
	v, targets, err := h.s.Holdem(h.ctx, "u:A", c)
	if err != nil || v.Version <= initial.Version || v.Hand.TurnID == initial.Hand.TurnID || len(v.Messages) != 1 {
		t.Fatal(err, v)
	}
	if !slices.Equal(targets, []string{"u:A", "u:B", "u:C", "u:D", "u:E"}) {
		t.Fatal("missing game update", targets)
	}
	if len(v.ChatTargets) != 3 || slices.Contains(v.ChatTargets, "u:E") || slices.Contains(v.ChatTargets, "u:"+leaving) {
		t.Fatal("chat leak", v.ChatTargets)
	}
	raw, err := json.Marshal(v)
	if err != nil || strings.Contains(string(raw), "u:") || strings.Contains(string(raw), "ChatTargets") {
		t.Fatal("private notification targets in JSON")
	}
}

func TestHoldemOldWaitlistCommandsCannotChangeNewPosition(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 30)
	h.act("A", "start")
	h.join("C", "C")
	h.join("D", "D")
	first, other := h.command("queue"), h.command("queue")
	h.run("C", first)
	h.run("D", other)
	old := h.command("unqueue")
	h.run("C", old)
	first.RequestID = "stale-queue"
	h.reject("C", first, ErrVersionConflict)
	h.act("C", "queue")
	old.RequestID = "stale-unqueue"
	h.reject("C", old, ErrVersionConflict)
	old.Version = 0
	h.reject("C", old, ErrVersionConflict)
	v := h.act("C", "sync")
	if len(v.Waiting) != 2 || v.Waiting[0].Name != "D" || v.Waiting[1].Name != "C" {
		t.Fatal(v.Waiting)
	}
}

func TestHoldemChatReaction(t *testing.T) {
	h := newHoldemTestTable(t, 3, 3, 0)
	h.act("A", "start")
	var after int64
	zero, self, other := 0, 1, 2
	c := h.command("chat")
	c.ChatAfter, c.Sticker, c.ChatTarget = &after, 28, &self
	h.reject("B", c, ErrInvalidInput)
	c.ChatTarget = &zero
	for i := 0; i < 2; i++ {
		v, _, err := h.s.Holdem(h.ctx, "u:B", c)
		if err != nil || len(v.Messages) != 1 || v.Messages[0].ChatTarget == nil || *v.Messages[0].ChatTarget != 0 || v.Messages[0].Sticker != 28 {
			t.Fatal(err, v.Messages)
		}
	}
	c.ChatTarget = &other
	h.reject("B", c, ErrActionIDReused)
	c.ChatTarget = nil
	h.reject("B", c, ErrActionIDReused)
}

func TestHoldemLobbyChat(t *testing.T) {
	h := newHoldemTestTable(t, 1, 4, 30)
	initial := h.v
	if !initial.ChatEnabled || initial.VoiceEpoch == 0 {
		t.Fatal("missing lobby chat")
	}
	h.reject("A", h.command("voice"), ErrForbidden)
	if _, err := h.s.HoldemVoiceSeat(h.ctx, "u:A", initial.RoomID); !errors.Is(err, ErrForbidden) {
		t.Fatal("voice before deal", err)
	}
	var after int64
	c := h.command("chat")
	c.Text, c.QuickOnly, c.ChatAfter = "等等", true, &after
	h.reject("A", c, ErrInvalidInput)
	c.Text, c.PhraseID = "", 32
	h.reject("Z", c, ErrForbidden)
	if v := h.run("A", c); len(v.Messages) != 1 || v.Version != initial.Version || v.IdleUntil != initial.IdleUntil {
		t.Fatal(v)
	}
	for _, actor := range []string{"B", "C", "D"} {
		v := h.join(actor, actor)
		if !v.ChatEnabled || v.VoiceEpoch != initial.VoiceEpoch || len(v.Messages) != 1 || v.Messages[0].Text != "等我一下" {
			t.Fatal("append lost chat", v.Messages)
		}
	}
	h.act("B", "leave")
	lobby := h.act("A", "sync")
	if lobby.VoiceEpoch == initial.VoiceEpoch || len(lobby.Messages) != 0 {
		t.Fatal("seat change kept stale messages")
	}
	h.reject("C", c, ErrForbidden)
	c = h.command("chat")
	target := 0
	c.Sticker, c.ChatTarget, c.ChatAfter = 2, &target, &after
	if v := h.run("C", c); len(v.Messages) != 1 || v.Messages[0].Seat != 1 || len(v.ChatTargets) != 3 {
		t.Fatal(v)
	}
	h.act("C", "ready")
	h.act("D", "ready")
	v := h.act("A", "start")
	if v.VoiceEpoch != lobby.VoiceEpoch || len(v.Messages) != 1 || v.Messages[0].Sticker != 2 {
		t.Fatal("deal lost lobby message", v.Messages)
	}
	after = 1
	c = h.command("sync")
	c.ChatAfter = &after
	if v := h.run("D", c); len(v.Messages) != 0 {
		t.Fatal("cursor replayed lobby message", v.Messages)
	}
}
