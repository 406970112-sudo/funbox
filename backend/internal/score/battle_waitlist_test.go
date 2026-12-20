package score

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

type waitTable struct {
	t            *testing.T
	s            *Service
	now          time.Time
	seq          int
	code, invite string
	version      int64
	targets      []string
}

func (g *waitTable) send(actor string, cmd BattleCommand, want ...error) BattleView {
	g.t.Helper()
	g.seq++
	cmd.Code = g.code
	if cmd.Version == 0 {
		cmd.Version = g.version
	}
	if cmd.RequestID == "" {
		cmd.RequestID = fmt.Sprint(g.seq)
	}
	v, targets, err := g.s.Battle(context.Background(), actor, cmd)
	var expected error
	if len(want) > 0 {
		expected = want[0]
	}
	if !errors.Is(err, expected) {
		g.t.Fatalf("%s %s: got %v want %v", actor, cmd.Action, err, expected)
	}
	if v.Version > g.version {
		g.version = v.Version
	}
	g.targets = targets
	return v
}

func openWaitTable(t *testing.T, limit int) *waitTable {
	g := &waitTable{t: t, s: newTestService(t), now: time.Now()}
	g.s.now = func() time.Time { return g.now }
	v := g.send("A", BattleCommand{Action: "create", Limit: limit, Cap: 10, Title: "候补", Name: "A", Password: "1234"})
	g.code, g.invite = v.Code, v.Invite
	for _, a := range []string{"B", "C"} {
		g.send(a, BattleCommand{Action: "join", Invite: g.invite, Name: a})
		g.send(a, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	return g
}

func (g *waitTable) queue(name string) int {
	g.t.Helper()
	v := g.send(name, BattleCommand{Action: "join", Invite: g.invite, Name: name, Waitlist: true})
	g.send(name, BattleCommand{Action: "queue"})
	return v.Viewer.ID
}
func (g *waitTable) end() {
	g.send("A", BattleCommand{Action: "fold"})
	g.send("C", BattleCommand{Action: "fold"})
}

func TestBattleWaitlistIsolation(t *testing.T) {
	g := openWaitTable(t, 4)
	game := g.send("A", BattleCommand{Action: "look"})
	g.now = g.now.Add(time.Second)
	join := BattleCommand{Action: "join", Name: "D", Password: "4567", Waitlist: true}
	g.send("guest-key", join, ErrPasswordInvalid)
	join.Password = "1234"
	join.Name = "A"
	g.send("guest-key", join, ErrNicknameConflict)
	join.Name = "D"
	v := g.send("guest-key", join)
	if v.Viewer == nil || v.Me != -1 || len(v.Waiting) != 0 || len(v.Members) != 3 || v.ChatEnabled || v.Invite != "" || v.Hand.Players[0].Cards != nil || v.Hand.Deadline != game.Hand.Deadline || v.IdleUntil != game.IdleUntil {
		t.Fatalf("invalid spectator view: %+v", v)
	}
	cmd := BattleCommand{Action: "queue", RequestID: "first-queue"}
	queued := g.send("guest-key", cmd)
	if len(queued.Waiting) != 1 || queued.Waiting[0].ID != v.Viewer.ID || !slices.Contains(g.targets, "A") {
		t.Fatal("queue not synchronized")
	}
	if got := g.send("guest-key", cmd); got.Version != queued.Version {
		t.Fatal("duplicate receipt changed queue")
	}
	for _, action := range []string{"ready", "look", "call", "fold", "vote", "respond", "rematch", "remove", "close", "settle", "start"} {
		g.send("guest-key", BattleCommand{Action: action}, ErrForbidden)
	}
	if _, err := g.s.BattleVoiceSeat(context.Background(), "guest-key", g.code); !errors.Is(err, ErrForbidden) {
		t.Fatal("spectator joined voice", err)
	}
	after := int64(0)
	if _, _, err := g.s.SendBattleChat(context.Background(), "guest-key", BattleCommand{Code: g.code, Text: "hi", ChatAfter: &after, RequestID: "chat"}); !errors.Is(err, ErrForbidden) {
		t.Fatal("spectator sent chat", err)
	}
	g.send("guest-key", BattleCommand{Action: "unqueue"})
	g.send("guest-key", BattleCommand{Action: "queue"})
	// Opening the table and changing the queue cannot invalidate an in-flight turn.
	fold := g.send("A", BattleCommand{Action: "fold", Version: game.Version})
	if !slices.Contains(g.targets, "guest-key") || fold.Hand.Turn != 2 || len(fold.Waiting) != 1 {
		t.Fatal("observer or turn lost")
	}
	g.send("C", BattleCommand{Action: "call", Version: game.Version}, ErrVersionConflict)
	g.send("C", BattleCommand{Action: "fold"})
	v = g.send("guest-key", BattleCommand{Action: "sync", Invite: g.invite, ChatAfter: &after})
	raw, _ := json.Marshal(v)
	for _, hidden := range []string{"guest-key", g.invite, "\"cards\"", "Actors", "Watchers"} {
		if strings.Contains(string(raw), hidden) {
			t.Fatal("leaked", hidden)
		}
	}
	if v.Hand.Turn >= 0 || len(v.Records[0].Players) != 3 || len(v.Messages) != 0 {
		t.Fatal("spectator changed scores")
	}
	g.send("A", BattleCommand{Action: "settle", Cents: 100})
	if !slices.Contains(g.targets, "guest-key") {
		t.Fatal("missing end notification")
	}
	g.send("guest-key", BattleCommand{Action: "sync"}, ErrForbidden)
}

func TestBattleWaitlistSelectionAndAdmission(t *testing.T) {
	g := openWaitTable(t, 5)
	d, e, f := g.queue("D"), g.queue("E"), g.queue("F")
	g.end()
	for _, ids := range [][]int{{d, d}, {d, 42}, {1}, {d, e, f}} {
		g.send("A", BattleCommand{Action: "rematch", IDs: ids}, ErrInvalidInput)
	}
	g.send("B", BattleCommand{Action: "rematch", IDs: []int{d}}, ErrForbidden)
	v := g.send("A", BattleCommand{Action: "rematch", IDs: []int{e, d}})
	poll := v.Continue.ID
	reply := BattleCommand{Action: "waitReply", Poll: poll, Yes: true}
	g.send("F", reply, ErrForbidden)
	g.send("D", BattleCommand{Action: "unqueue"}, ErrInvalidState)
	g.send("D", BattleCommand{Action: "waitReply", Poll: poll - 1, Yes: true}, ErrVersionConflict)
	g.send("E", reply)
	g.send("E", reply, ErrVersionConflict)
	g.s = NewService(g.s.store, []byte("test-score-signing-key-with-enough-bytes"), battleLifetime)
	g.s.now = func() time.Time { return g.now }
	v = g.send("D", BattleCommand{Action: "sync"})
	if !slices.Equal(v.Continue.Accepted, []int{e}) || len(v.Members) != 3 {
		t.Fatal("restart lost invitation or seated early")
	}
	yes := BattleCommand{Action: "respond", Poll: poll, Yes: true, Version: poll}
	g.send("B", yes)
	g.send("C", yes)
	v = g.send("D", reply)
	if v.Viewer != nil || v.Me != 3 || len(v.Members) != 5 || v.Members[4].ID != e || v.Hand.Number != 2 || v.Hand.Pot != 5 || v.Hand.Players[3].Paid != 1 || len(v.Records[0].Players) != 3 || !v.ChatEnabled || len(v.Waiting) != 0 || v.Continue != nil {
		t.Fatalf("wrong new hand %+v", v)
	}
	if spot, err := g.s.BattleVoiceSeat(context.Background(), "D", g.code); err != nil || spot.Index != 3 {
		t.Fatal(spot, err)
	}
	full := g.send("F", BattleCommand{Action: "sync"})
	if full.Viewer == nil || len(full.Waiting) != 0 {
		t.Fatal("full table retained queue")
	}
	g.send("G", BattleCommand{Action: "join", Waitlist: true, Invite: g.invite, Name: "G"}, ErrRoomFull)
	g.send("F", BattleCommand{Action: "queue"}, ErrRoomFull)
	for i := 0; i < 4; i++ {
		v = g.send(v.Members[v.Hand.Turn].Name, BattleCommand{Action: "fold"})
	}
	final := g.send("A", BattleCommand{Action: "settle", Cents: 100}).Final
	if len(final.Rows) != 5 {
		t.Fatal(final.Rows)
	}
	for _, row := range final.Rows {
		if row.Count != map[bool]int{true: 1, false: 2}[row.ID == d || row.ID == e] {
			t.Fatal(row)
		}
	}
}

func TestBattleWaitlistRematchBranches(t *testing.T) {
	for _, mode := range []string{"original", "decline", "timeout", "memberTimeout", "memberLeaves", "cancel"} {
		t.Run(mode, func(t *testing.T) {
			g := openWaitTable(t, 5)
			d, e := g.queue("D"), g.queue("E")
			g.end()
			ids := []int{d, e}
			if mode == "original" {
				ids = nil
			}
			v := g.send("A", BattleCommand{Action: "rematch", IDs: ids})
			poll := v.Continue.ID
			yes := BattleCommand{Action: "respond", Poll: poll, Yes: true}
			if mode != "original" {
				g.send("D", BattleCommand{Action: "waitReply", Poll: poll, Yes: true})
			}
			g.send("B", yes)
			switch mode {
			case "cancel":
				v = g.send("A", BattleCommand{Action: "return"})
			case "memberLeaves":
				v = g.send("C", BattleCommand{Action: "leave", Poll: poll})
			case "memberTimeout":
				g.now = g.now.Add(30 * time.Second)
				v = g.send("D", BattleCommand{Action: "sync"})
			case "timeout":
				g.send("C", yes)
				g.now = g.now.Add(30 * time.Second)
				g.send("E", BattleCommand{Action: "waitReply", Poll: poll, Yes: true}, ErrVersionConflict)
				v = g.send("A", BattleCommand{Action: "sync"})
			case "decline":
				g.send("C", yes)
				v = g.send("E", BattleCommand{Action: "waitReply", Poll: poll})
			default:
				v = g.send("C", yes)
			}
			if v.Continue != nil {
				t.Fatal("poll stuck")
			}
			switch mode {
			case "cancel", "memberLeaves", "memberTimeout":
				v = g.send("A", BattleCommand{Action: "sync"})
				if v.Hand != nil || len(v.Members) > 3 || len(v.Waiting) != 2 {
					t.Fatalf("canceled rematch changed seats: %+v", v)
				}
			case "original":
				if v.Hand.Number != 2 || len(v.Members) != 3 || len(v.Waiting) != 2 {
					t.Fatal("original table changed")
				}
			default:
				if v.Hand.Number != 2 || len(v.Members) != 4 || v.Members[3].ID != d || len(v.Waiting) != 1 || v.Waiting[0].ID != e {
					t.Fatalf("bad partial admission: %+v", v)
				}
			}
		})
	}
}

func TestBattleWaitlistOrderAndLobbyRejoin(t *testing.T) {
	g := openWaitTable(t, 5)
	g.send("old-client", BattleCommand{Action: "join", Invite: g.invite, Name: "legacy"}, ErrInvalidState)
	d := g.queue("D")
	e := g.queue("E")
	g.send("D", BattleCommand{Action: "unqueue"})
	again := g.send("D", BattleCommand{Action: "queue"})
	if len(again.Waiting) != 2 || again.Waiting[0].ID != e || again.Waiting[1].ID != d {
		t.Fatal("requeued guest did not move to the back", again.Waiting)
	}
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	restore := g.send("D", BattleCommand{Action: "sync"})
	if restore.Viewer == nil || restore.Hand != nil || len(restore.Members) != 3 {
		t.Fatal("restoring a watcher took a seat")
	}
	g.send("D", BattleCommand{Action: "join", Password: "4567", Waitlist: true}, ErrPasswordInvalid)
	lobby := g.send("D", BattleCommand{Action: "join", Invite: g.invite, Waitlist: true})
	if lobby.Me != 3 || lobby.Members[3].ID != d || lobby.Members[3].Ready || lobby.Viewer != nil || len(lobby.Waiting) != 1 {
		t.Fatal("bad lobby rejoin", lobby)
	}
	g.send("A", BattleCommand{Action: "remove", MemberID: d})
	for _, a := range []string{"B", "C"} {
		g.send(a, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	join := BattleCommand{Action: "join", Name: "new-name", Invite: g.invite, Waitlist: true}
	g.send("D", join, ErrRejoinApproval)
	g.send("A", BattleCommand{Action: "allowRejoin", MemberID: d})
	returning := g.send("D", join)
	if returning.Viewer == nil || returning.Viewer.ID != d || returning.Viewer.Name != "D" || returning.Kicked {
		t.Fatal("removed member lost identity or bypassed seat approval", returning)
	}
}

func TestBattleWaitlistConcurrentReplies(t *testing.T) {
	g := openWaitTable(t, 5)
	d, e := g.queue("D"), g.queue("E")
	g.end()
	poll := g.send("A", BattleCommand{Action: "rematch", IDs: []int{d, e}}).Continue.ID
	errs := make(chan error, 4)
	for _, actor := range []string{"B", "C", "D", "E"} {
		go func(actor string) {
			action := "respond"
			if actor == "D" || actor == "E" {
				action = "waitReply"
			}
			_, _, err := g.s.Battle(context.Background(), actor, BattleCommand{
				Action: action, Code: g.code, RequestID: "confirm", Version: poll, Poll: poll, Yes: true,
			})
			errs <- err
		}(actor)
	}
	for i := 0; i < 4; i++ {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
	v := g.send("A", BattleCommand{Action: "sync"})
	if v.Hand.Number != 2 || v.Version != poll+4 || v.Hand.Pot != 5 || len(v.Members) != 5 || v.Members[3].ID != d || v.Members[4].ID != e || v.Continue != nil {
		t.Fatalf("unexpected concurrent result: %+v", v)
	}
	replay := g.send("D", BattleCommand{Action: "waitReply", RequestID: "confirm", Poll: poll, Yes: true})
	if replay.Version != v.Version || replay.Me != 3 || replay.Viewer != nil {
		t.Fatal("lost reply should restore seat without another deal")
	}
}
