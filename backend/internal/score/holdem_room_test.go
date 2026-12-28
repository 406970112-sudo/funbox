package score

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

type holdemTestTable struct {
	t      *testing.T
	s      *Service
	ctx    context.Context
	v      HoldemView
	invite string
	now    int64
	seq    int
}

func newHoldemTestTable(t *testing.T, players, limit, seconds int) *holdemTestTable {
	t.Helper()
	h := &holdemTestTable{t: t, s: newTestService(t), ctx: context.Background(), now: 1700000000000}
	h.s.now = func() time.Time { return time.UnixMilli(h.now) }
	c := h.command("create")
	c.Title, c.Name, c.Password, c.Limit, c.Cap, c.BigBlind, c.TurnSeconds = "周末局", "A", "0012", limit, 20, 2, seconds
	host := h.run("A", c)
	h.invite = host.Invite
	if len(h.invite) != 22 || host.Me != 0 || !host.Members[0].Ready || host.LobbyID != 1 {
		t.Fatal(host)
	}
	for i := 1; i < players; i++ {
		name := string(rune('A' + i))
		v := h.join(name, name)
		if v.MemberID != i+1 || v.Invite != "" || v.Me != i {
			t.Fatal(v)
		}
		h.act(name, "ready")
	}
	return h
}

func (h *holdemTestTable) command(action string) HoldemCommand {
	h.seq++
	v := h.v
	c := HoldemCommand{BattleCommand: BattleCommand{Action: action, Code: v.Code, Version: v.Version, Yes: true, VoiceEpoch: v.VoiceEpoch,
		RequestID: fmt.Sprintf("cmd-%d", h.seq)}, RoomID: v.RoomID, LobbyID: v.LobbyID, PlayVersion: v.PlayVersion}
	if v.Hand != nil {
		c.HandNo, c.TurnID = v.Hand.Number, v.Hand.TurnID
	}
	if v.Rematch != nil {
		c.PollID = v.Rematch.ID
	}
	return c
}

func (h *holdemTestTable) run(name string, c HoldemCommand) HoldemView {
	h.t.Helper()
	return h.as("u:"+name, c)
}

func (h *holdemTestTable) as(actor string, c HoldemCommand) HoldemView {
	h.t.Helper()
	v, _, err := h.s.Holdem(h.ctx, actor, c)
	if err != nil {
		h.t.Fatalf("%s %s (v%d): %v", actor, c.Action, c.Version, err)
	}
	if v.Phase != "" && (!holdemRead(c.Action) || c.Action == "sync") {
		h.v = v
	}
	return v
}

func (h *holdemTestTable) playGuestHand() (HoldemView, HoldemCommand) {
	h.t.Helper()
	join := h.command("join")
	join.Invite, join.Name = h.invite, "B"
	guest := h.as("g:device", join)
	ready := h.command("ready")
	h.as("g:device", ready)
	h.act("A", "start")
	if h.turn() == "A" {
		h.act("A", "fold")
	} else {
		h.as("g:device", h.command("fold"))
	}
	return guest, ready
}

func TestHoldemGuestLoginKeepsHandAndLedger(t *testing.T) {
	h := newHoldemTestTable(t, 1, 3, 30)
	_, ready := h.playGuestHand()
	h.act("A", "rematch")
	guest := h.as("g:device", h.command("respond"))
	h.now += 2000
	claim := h.command("join")
	claim.GuestActor, claim.Name, claim.Invite, claim.Waitlist = "g:device", "账号昵称", h.invite, true
	logged := h.run("B", claim)
	if logged.Me != guest.Me || logged.MemberID != guest.MemberID || logged.Viewer != nil ||
		logged.Members[logged.Me].Name != "B" || logged.Hand.TurnID != guest.Hand.TurnID ||
		logged.Hand.Deadline != guest.Hand.Deadline || logged.IdleUntil != guest.IdleUntil ||
		!slices.Equal(logged.Hand.Mine.Hole, guest.Hand.Mine.Hole) || !logged.ChatEnabled {
		t.Fatal("login changed the player's seat, cards or deadline", logged)
	}
	if _, _, err := h.s.Holdem(h.ctx, "g:device", h.command("sync")); !errors.Is(err, ErrForbidden) {
		t.Fatal("old guest still controls the seat", err)
	}
	if !h.run("B", claim).Replayed || !h.run("B", ready).Replayed {
		t.Fatal("retry lost its receipt across login")
	}
	if rooms := h.act("B", "myRooms").Rooms; len(rooms) != 1 || rooms[0].MemberID != guest.MemberID || rooms[0].Count != 1 {
		t.Fatal("account did not inherit the first hand", rooms)
	}
	h.act(h.turn(), "fold")
	h.act("A", "settle")
	if history, err := h.s.ListGameHistory(h.ctx, "B", HistoryOptions{}); err != nil || history.Total != 1 {
		t.Fatal(err, history)
	}
	if rooms := h.act("B", "myRooms").Rooms; len(rooms) != 1 || rooms[0].Count != 2 || rooms[0].SettlementID == "" {
		t.Fatal(rooms)
	}
}

func TestHoldemGuestLoginKeepsQueueAndExistingAccount(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 30)
	h.act("A", "start")
	join := h.command("join")
	join.Name, join.Invite, join.Waitlist = "旁观", h.invite, true
	h.as("g:viewer", join)
	guest := h.as("g:viewer", h.command("queue"))
	sync := h.command("sync")
	sync.GuestActor, sync.Invite, sync.Preview = "g:viewer", h.invite, true
	if v := h.run("A", sync); v.Me != 0 || v.WatchCount != 1 {
		t.Fatal("login replaced an existing account", v)
	}
	if v := h.run("C", sync); v.Viewer == nil || v.Viewer.ID != guest.MemberID || v.ChatEnabled || v.Hand.Mine != nil {
		t.Fatal("viewer lost their position or gained access to private cards", v)
	}
	if v := h.act("C", "sync"); len(v.Waiting) != 1 || v.Waiting[0].ID != guest.MemberID {
		t.Fatal(v)
	}
}

func TestHoldemGuestLoginHonorsRemovalAndPassword(t *testing.T) {
	h := newHoldemTestTable(t, 1, 3, 30)
	join := h.command("join")
	join.Name, join.Invite = "B", h.invite
	guest := h.as("g:device", join)
	remove := h.command("remove")
	remove.MemberID = guest.MemberID
	h.run("A", remove)
	claim := h.command("join")
	claim.Name, claim.Invite, claim.GuestActor = "账号昵称", h.invite, "g:device"
	h.reject("B", claim, ErrRejoinApproval)
	allow := h.command("allowRejoin")
	allow.MemberID = guest.MemberID
	h.run("A", allow)
	claim.Invite, claim.Password = "", "1234"
	h.reject("B", claim, ErrPasswordInvalid)
	claim.Password = "0012"
	if v := h.run("B", claim); v.MemberID != guest.MemberID || v.Me != guest.Me || v.Members[v.Me].Name != "B" {
		t.Fatal(v)
	}
}

func TestHoldemGuestLoginLimitsReceiptAccess(t *testing.T) {
	h := &holdemTestTable{t: t, s: newTestService(t), ctx: context.Background()}
	create := h.command("create")
	create.Title, create.Name, create.Password, create.Limit, create.Cap, create.BigBlind = "好友局", "房主", "0012", 3, 20, 2
	host := h.as("g:device", create)
	restore := h.command("sync")
	restore.GuestActor = "g:device"
	if v := h.run("owner", restore); v.Me != 0 || v.Invite != host.Invite {
		t.Fatal("lost host rights", v)
	}
	if v := h.as("g:device", create); !v.Replayed || !v.Left || v.Invite != "" {
		t.Fatal("guest create retry created a second room or restored host access", v)
	}
	// If the device later enters as a new player, that player's request IDs
	// must not collide with subsequent commands from the original member.
	join := h.command("join")
	join.Invite, join.Name = host.Invite, "新玩家"
	h.as("g:device", join)
	closeRoom := h.command("close")
	closeRoom.RequestID = join.RequestID
	h.run("owner", closeRoom)
}

func TestHoldemGuestLoginReadsSettlementWithoutClaimingIt(t *testing.T) {
	for _, reason := range []string{"host", "idle"} {
		t.Run(reason, func(t *testing.T) {
			h := newHoldemTestTable(t, 1, 3, 30)
			guest, _ := h.playGuestHand()
			if reason == "host" {
				h.act("A", "settle")
			} else {
				h.now = h.v.IdleUntil
			}
			restore := h.command("sync")
			restore.GuestActor, restore.Version = "g:device", 0
			v := h.run("B", restore)
			if v.Final == nil || v.Final.Reason != reason || v.MemberID != guest.MemberID || v.Me != guest.Me || v.ChatEnabled {
				t.Fatal("could not read the guest's final result", v)
			}
			if host := h.run("A", restore); host.Me != 0 || host.MemberID == guest.MemberID {
				t.Fatal("guest proof replaced the signed-in player's own result", host)
			}
			if old := h.as("g:device", h.command("sync")); old.Final == nil || old.Final.SettlementID != v.Final.SettlementID {
				t.Fatal("login changed the original guest settlement", old)
			}
			h.reject("B", h.command("sync"), ErrForbidden)
			restore.GuestActor = "g:other"
			h.reject("B", restore, ErrForbidden)
			if rooms := h.act("B", "myRooms").Rooms; len(rooms) != 0 {
				t.Fatal("settled guest room was reassigned to the account", rooms)
			}
			h.count("mini_game_results", 1)
		})
	}
}

func (h *holdemTestTable) act(name, action string) HoldemView {
	h.t.Helper()
	return h.run(name, h.command(action))
}

func (h *holdemTestTable) join(actor, name string) HoldemView {
	h.t.Helper()
	c := h.command("join")
	c.RoomID, c.Code, c.Name, c.Invite, c.Waitlist = "", "", name, h.invite, true
	return h.run(actor, c)
}

func (h *holdemTestTable) reject(name string, c HoldemCommand, want error) {
	h.t.Helper()
	if _, _, err := h.s.Holdem(h.ctx, "u:"+name, c); !errors.Is(err, want) {
		h.t.Fatalf("%s %s got %v, want %v", name, c.Action, err, want)
	}
}

func (h *holdemTestTable) turn() string { return h.v.Members[h.v.Hand.Turn].Name }
func (h *holdemTestTable) exec(sql string, params ...any) {
	h.t.Helper()
	if _, err := h.s.store.db.ExecContext(h.ctx, sql, params...); err != nil {
		h.t.Fatal(err)
	}
}
func (h *holdemTestTable) count(table string, want int) {
	h.t.Helper()
	var n int
	if err := h.s.store.db.QueryRowContext(h.ctx, "SELECT COUNT(*) FROM "+table).Scan(&n); err != nil || n != want {
		h.t.Fatalf("%s count %d, want %d (%v)", table, n, want, err)
	}
}

func TestHoldemRoomVisibilityAndLedger(t *testing.T) {
	h := newHoldemTestTable(t, 3, 5, 30)
	h.reject("B", h.command("qr"), ErrForbidden)
	h.act("A", "qr")
	h.act("A", "start")
	initial := h.v
	for _, name := range []string{"A", "B", "C"} {
		v := h.act(name, "sync")
		if !v.ChatEnabled || v.VoiceEpoch == 0 || len(v.Hand.Mine.Hole) != 2 || (v.Hand.Legal != nil) != (v.Me == v.Hand.Turn) {
			t.Fatal(v)
		}
		for i, p := range v.Hand.Players {
			if (len(p.Hole) == 2) != (i == v.Me) {
				t.Fatal(p)
			}
		}
		raw, _ := json.Marshal(v)
		for _, key := range []string{"u:", "Deck", "Hash", "People", "Pending", "Actors", "Aggressor"} {
			if strings.Contains(string(raw), key) {
				t.Fatalf("leaked %s: %s", key, raw)
			}
		}
	}
	turn := h.turn()
	raise := h.command("raise")
	raise.To = 20
	watch := h.join("D", "D")
	if watch.Me != -1 || watch.Viewer == nil || watch.ChatEnabled || watch.Hand.Legal != nil || watch.Hand.Mine != nil || watch.PlayVersion != initial.PlayVersion {
		t.Fatal(watch)
	}
	if _, err := h.s.HoldemVoiceSeat(h.ctx, "u:D", h.v.RoomID); !errors.Is(err, ErrForbidden) {
		t.Fatal(err)
	}
	h.reject("D", h.command("statement"), ErrForbidden)
	h.act("D", "queue")
	h.run(turn, raise)
	h.act(h.turn(), "fold")
	end := h.act(h.turn(), "fold")
	if end.Completed != 1 || end.Phase != "handEnd" || end.Hand.Pot != 5 || end.Hand.Players[end.Hand.Dealer].HandNet != 3 {
		t.Fatal(end)
	}
	if replay := h.run(turn, raise); !replay.Replayed || replay.CommittedVersion >= replay.Version || replay.Hand.Pot != 5 {
		t.Fatal(replay)
	}
	raise.To = 8
	h.reject(turn, raise, ErrActionIDReused)
	for _, action := range []string{"records", "detail", "sync"} {
		v := h.act("A", action)
		raw, _ := json.Marshal(v)
		if strings.Contains(string(raw), "\"hole\"") || strings.Contains(string(raw), "\"rank\"") {
			t.Fatal(action, string(raw))
		}
	}
	h.reject("D", h.command("detail"), ErrForbidden)
	h.count("holdem_hands", 1)
	h.count("holdem_result_refs", 3)
	h.act("A", "rematch")
	h.act("B", "respond")
	next := h.act("C", "respond")
	if next.VoiceEpoch != initial.VoiceEpoch || next.Phase != "playing" || next.Hand.Number != 2 || next.Hand.Dealer != (initial.Hand.Dealer+1)%3 {
		t.Fatal(next)
	}
	h.act("A", "settleAfterHand")
	h.act("A", "cancelSettle")
	h.act("A", "settleAfterHand")
	for h.v.Phase == "playing" {
		p := h.v.Hand.Players[h.v.Hand.Turn]
		action := "check"
		if p.StreetPaid < h.v.Hand.Highest {
			action = "call"
		}
		h.act(h.turn(), action)
	}
	if h.v.Phase != "settled" || h.v.Final.Completed != 2 || h.v.Final.SettlementID == "" || h.v.Invite != "" || h.v.ChatEnabled {
		t.Fatal(h.v)
	}
	detail := h.command("detail")
	detail.HandNo = 2
	final := h.run("A", detail)
	for _, p := range final.Detail.Players {
		if len(p.Hole) != 2 || len(p.Best) != 5 || p.Kind == "" {
			t.Fatal(p)
		}
	}
	h.count("mini_game_results", 3)
	rooms := h.act("A", "myRooms")
	if len(rooms.Rooms) != 1 || rooms.Rooms[0].SettlementID != h.v.Final.SettlementID || rooms.Rooms[0].Count != 2 {
		t.Fatal(rooms)
	}
	history, err := h.s.ListGameHistory(h.ctx, "A", HistoryOptions{})
	if err != nil || history.Total != 1 || history.Matches[0].GameType != "holdem" {
		t.Fatal(err, history)
	}
	var resultID int64
	if err := h.s.store.db.QueryRow("SELECT game_result_id FROM holdem_result_refs WHERE actor='u:A'").Scan(&resultID); err != nil || resultID != history.Matches[0].ID {
		t.Fatalf("settlement points to result %d, want %d: %v", resultID, history.Matches[0].ID, err)
	}
	var summary holdemHistoryDetails
	if err = json.Unmarshal(history.Matches[0].Details, &summary); err != nil || summary.RoomID != h.v.RoomID || summary.Count != 2 || summary.SettlementID != rooms.Rooms[0].SettlementID {
		t.Fatal(err, summary)
	}
	h.now += battleLifetime.Milliseconds()
	if _, err = h.s.SweepHoldem(h.ctx); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"holdem_rooms", "holdem_hands", "holdem_hand_members", "holdem_receipts", "holdem_result_refs"} {
		h.count(table, 0)
	}
	h.count("mini_game_results", 3)
}

func TestHoldemSettlementAtomicityAndConcurrentActions(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 30)
	h.act("A", "start")
	who := h.turn()
	first, second := h.command("fold"), h.command("fold")
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i, c := range []HoldemCommand{first, second} {
		wg.Add(1)
		go func(i int, c HoldemCommand) { defer wg.Done(); _, _, errs[i] = h.s.Holdem(h.ctx, "u:"+who, c) }(i, c)
	}
	wg.Wait()
	if !(errs[0] == nil && errors.Is(errs[1], ErrVersionConflict) || errs[1] == nil && errors.Is(errs[0], ErrVersionConflict)) {
		t.Fatal(errs)
	}
	h.act("A", "sync")
	h.count("holdem_hands", 1)
	c := h.command("settle")
	h.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON mini_game_results WHEN NEW.user_id='B'
		BEGIN SELECT RAISE(ABORT,'simulated account write failure'); END`)
	if _, targets, err := h.s.Holdem(h.ctx, "u:A", c); err == nil || len(targets) > 0 {
		t.Fatal(err, targets)
	}
	h.count("mini_game_results", 0)
	h.exec("DROP TRIGGER fail_second")
	if h.act("A", "sync").Phase != "handEnd" {
		t.Fatal("failed settlement committed")
	}
	f := h.run("A", c)
	secondView := h.run("A", c)
	if f.Final.SettlementID != secondView.Final.SettlementID || !secondView.Replayed {
		t.Fatal(f, secondView)
	}
	h.count("mini_game_results", 2)
	stale := h.command("settle")
	h.reject("A", stale, ErrVersionConflict)
	h.count("mini_game_results", 2)
}

func TestHoldemDeadlineAndIdle(t *testing.T) {
	h := newHoldemTestTable(t, 3, 4, 30)
	h.act("A", "start")
	h.now = h.v.Hand.Deadline
	v, targets, err := h.s.Holdem(h.ctx, "u:"+h.turn(), h.command("call"))
	if !errors.Is(err, ErrVersionConflict) || len(targets) != 3 || v.Version <= h.v.Version {
		t.Fatal(v, targets, err)
	}
	v = h.act("A", "sync")
	if v.Hand.Deadline != h.now+30000 || v.Hand.Events[2].Auto != "timeout" {
		t.Fatal(v.Hand)
	}
	// Simulate restart with a fresh service, then catch up without clients.
	h.now += 60000
	restarted := NewService(h.s.store, h.s.signingKey, 0)
	restarted.now = h.s.now
	h.s = restarted
	changes, err := h.s.SweepHoldem(h.ctx)
	if err != nil || len(changes) != 1 || changes[0].RoomID != v.RoomID {
		t.Fatal(changes, err)
	}
	if v = h.act("A", "sync"); v.Phase != "handEnd" || v.Hand.FinishedAt != h.now-30000 {
		t.Fatal(v)
	}
	h.act("A", "rematch")
	h.act("B", "respond")
	h.now = h.v.Rematch.Deadline
	v = h.act("A", "sync")
	if v.Phase != "waiting" || len(v.Members) != 2 || v.Members[1].Ready || !v.MediaReset {
		t.Fatal(v)
	}
	h.act("B", "ready")
	h.act("A", "start")
	// Set the idle limit to the exact action deadline. Idle wins and
	// the current hand must be excluded even if the task runs much later.
	h.exec(`UPDATE holdem_rooms SET idle_until_ms=next_due_ms,state=CAST(json_set(CAST(state AS TEXT),'$.IdleUntil',next_due_ms) AS BLOB)`)
	deadline := h.v.Hand.Deadline
	h.now = deadline + 300000
	f := h.act("A", "sync")
	if f.Final.Reason != "idle" || f.Final.SettledAt != deadline || f.Final.Excluded != 2 || f.Final.Completed != 1 || f.ChatEnabled {
		t.Fatal(f)
	}
	h.count("holdem_hands", 1)
	h.count("mini_game_results", 3)
}

func TestHoldemNoLimitStillCloses(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 0)
	h.act("A", "start")
	if h.v.Hand.Deadline != 0 {
		t.Fatal("unexpected deadline")
	}
	h.now = h.v.IdleUntil
	if changes, err := h.s.SweepHoldem(h.ctx); err != nil || len(changes) != 1 || !changes[0].MediaReset {
		t.Fatal(err, changes)
	}
	if v := h.act("A", "sync"); !v.Left || v.Final != nil {
		t.Fatal(v)
	}
	h.count("mini_game_results", 0)
}

func TestHoldemMemberContinuityAndRemoval(t *testing.T) {
	h := newHoldemTestTable(t, 3, 4, 30)
	h.act("A", "start")
	h.act(h.turn(), "fold")
	h.act(h.turn(), "fold")
	first := h.v.Hand.Players[1]
	exit := h.command("leave")
	left := h.run("B", exit)
	if !left.Left || left.Hand != nil || len(left.Members) != 0 {
		t.Fatal(left)
	}
	h.act("A", "sync")
	newB := h.join("X", "B")
	if newB.MemberID == first.ID {
		t.Fatal("merged by name")
	}
	c := h.command("join")
	c.Name, c.Invite = "B", h.invite
	h.reject("B", c, ErrNicknameConflict)
	second := h.join("B", "B2")
	if second.MemberID != first.ID || second.Members[second.Me].Ready {
		t.Fatal(second)
	}
	if v := h.run("B", exit); !v.Left || !v.Replayed {
		t.Fatal(v)
	}
	stmt := h.act("A", "statement").Statement
	for _, p := range stmt.Rows {
		if p.ID == first.ID && (p.TotalNet != first.HandNet || p.Name != "B2" || p.Count != 1 || p.FirstSeat != 2) {
			t.Fatal(p)
		}
		if p.ID == newB.MemberID && (p.TotalNet != 0 || p.Count != 0 || p.Rank != 0 || p.FirstSeat != 4) {
			t.Fatal(p)
		}
	}
	c = h.command("detail")
	c.HandNo = 1
	if v := h.run("B", c); v.Detail.Players[1].Name != "B" {
		t.Fatal(v)
	}
	h.reject("X", c, ErrRoundNotFound)
	c = h.command("remove")
	c.MemberID = first.ID
	h.run("A", c)
	if kicked := h.act("B", "sync"); !kicked.Kicked || !kicked.Left || len(kicked.Members) > 0 || kicked.Invite != "" {
		t.Fatal(kicked)
	}
	c = h.command("join")
	c.Invite, c.Name = h.invite, "B3"
	h.reject("B", c, ErrRejoinApproval)
	h.reject("B", HoldemCommand{BattleCommand: BattleCommand{Action: "sync", Invite: h.invite}, Preview: true}, ErrRejoinApproval)
	h.reject("B", h.command("statement"), ErrForbidden)
	if len(h.act("B", "records").Records) != 1 {
		t.Fatal("lost personal history")
	}
	allow := h.command("allowRejoin")
	allow.MemberID = first.ID
	h.run("A", allow)
	v := h.join("B", "B3")
	if v.MemberID != first.ID || v.Members[v.Me].Name != "B3" {
		t.Fatal(v)
	}
}

func TestHoldemWaitlistAndMedia(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 30)
	initial := h.act("A", "start")
	for _, name := range []string{"C", "D", "E"} {
		h.join(name, name)
		h.act(name, "queue")
	}
	h.act("A", "sync")
	h.act(h.turn(), "fold")
	for _, ids := range [][]int{{3, 3}, {3, 4, 5}, {6}} {
		c := h.command("rematch")
		c.IDs = ids
		h.reject("A", c, ErrInvalidInput)
	}
	c := h.command("rematch")
	c.IDs = []int{4, 3}
	invite := h.run("A", c).Rematch
	if !slices.Equal(invite.Invited, []int{3, 4}) {
		t.Fatal(invite)
	}
	h.now = invite.Deadline - 1
	h.act("D", "waitReply")
	h.reject("D", h.command("waitReply"), ErrVersionConflict)
	h.act("B", "respond")
	if h.v.Rematch.Deadline != invite.Deadline {
		t.Fatal("rematch reset")
	}
	h.act("C", "waitReply")
	if h.v.Phase != "playing" || h.v.VoiceEpoch == initial.VoiceEpoch || !h.v.MediaReset || h.v.Members[2].Name != "C" || h.v.Members[3].Name != "D" {
		t.Fatal(h.v)
	}
	if full := h.act("E", "sync"); !full.Full || !full.Left || full.Hand != nil {
		t.Fatal(full)
	}
	c = h.command("voice")
	c.VoiceEpoch = initial.VoiceEpoch
	h.reject("A", c, ErrForbidden)
	seat, err := h.s.HoldemVoiceSeat(h.ctx, "u:C", h.v.RoomID)
	if err != nil || seat.Index != 2 || seat.Epoch != h.v.VoiceEpoch {
		t.Fatal(err, seat)
	}
	other := "C"
	if h.turn() == other {
		other = "D"
	}
	leave := h.act(other, "leaveAfterHand")
	if leave.ChatEnabled || !slices.Equal(leave.MediaRemoved, []string{"u:" + other}) {
		t.Fatal(leave)
	}
	if _, err = h.s.HoldemVoiceSeat(h.ctx, "u:"+other, h.v.RoomID); !errors.Is(err, ErrForbidden) {
		t.Fatal(err)
	}
	if !h.act(other, "undoLeave").ChatEnabled {
		t.Fatal("did not restore seat")
	}
	if fresh, err := h.s.HoldemVoiceSeat(h.ctx, "u:"+other, h.v.RoomID); err != nil || fresh.Revision == 0 || fresh.Epoch != seat.Epoch {
		t.Fatal("stale grant could rejoin", fresh, err)
	}
	c = h.command("remove")
	c.MemberID = 2
	h.run("A", c)
	if !h.act("B", "sync").ChatEnabled {
		t.Fatal("removal changed rights before settlement")
	}
	c = h.command("undoRemove")
	c.MemberID = 2
	h.run("A", c)
	h.act(other, "leaveAfterHand")
	for h.v.Phase == "playing" {
		h.act(h.turn(), "fold")
	}
	if h.v.Phase != "waiting" || len(h.v.Members) != 3 || h.v.Completed != 2 {
		t.Fatal(h.v)
	}
	h.count("holdem_hands", 2)
}

func TestHoldemStrictCommandJSON(t *testing.T) {
	for _, bad := range []string{
		`{"action":"call","to":0}`, `{"action":"call","to":18}`,
		`{"action":"raise","to":2.5}`, `{"action":"bet","to":"10"}`,
		`{"action":"bet","to":null}`, `{"action":"start","deck":[]}`, `{"action":"start","winner":1}`,
		`{"action":"join","avatarUrl":"spoofed"}`,
	} {
		var c HoldemCommand
		if err := json.Unmarshal([]byte(bad), &c); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	var c HoldemCommand
	if err := json.Unmarshal([]byte(`{"action":"raise","to":20,"roomId":"a","requestId":"r","playVersion":1,"turnId":17,"handNo":3}`), &c); err != nil || c.To != 20 || c.Action != "raise" || c.TurnID != 17 {
		t.Fatal(err, c)
	}
	if err := json.Unmarshal([]byte(`{"action":"create","name":"A","title":"T","password":"0012","limit":6,"cap":20,"bigBlind":2,"turnSeconds":0}`), &c); err != nil || c.BigBlind != 2 || c.Name != "A" || c.Limit != 6 || c.Password != "0012" {
		t.Fatal(err, c)
	}
}

func TestHoldemLateRematchAndProfile(t *testing.T) {
	h := newHoldemTestTable(t, 3, 4, 30)
	h.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,avatar_file TEXT)`)
	h.exec(`INSERT INTO users(id,avatar_file) VALUES('A','new.jpg')`)
	first := h.act("A", "start")
	action := h.command("call")
	me := h.turn()
	c := h.command("sync")
	c.LookupAvatarPreset = func(s string) string { return "new" }
	v := h.run("B", c)
	if v.Members[0].AvatarURL != "/avatars/new.jpg" || v.Hand.Players[0].AvatarURL != "" || v.Version <= first.Version || v.PlayVersion != first.PlayVersion {
		t.Fatal(v)
	}
	h.run(me, action)
	for h.v.Phase == "playing" {
		action := "check"
		if h.v.Hand.Players[h.v.Hand.Turn].StreetPaid < h.v.Hand.Highest {
			action = "fold"
		}
		h.act(h.turn(), action)
	}
	h.join("D", "D")
	h.act("D", "queue")
	h.act("D", "unqueue")
	h.act("D", "queue")
	c = h.command("rematch")
	c.IDs = []int{4}
	h.run("A", c)
	answer := h.command("respond")
	h.act("A", "cancelRematch")
	h.reject("C", answer, ErrVersionConflict)
	if h.v.Phase != "waiting" || len(h.v.Waiting) != 1 || h.v.Members[1].Ready || h.v.Members[2].Ready {
		t.Fatal(h.v)
	}
	b, other := h.command("ready"), h.command("ready")
	h.run("B", b)
	h.run("C", other)
	b.Yes = false
	b.RequestID = "stale-cancel"
	h.reject("B", b, ErrVersionConflict)
	h.act("A", "start")
	h.now += 2 * turnMS
	if v = h.act("A", "sync"); v.Phase != "handEnd" {
		t.Fatal(v)
	}
	h.act("A", "rematch")
	h.act("B", "respond")
	if v = h.act("C", "leave"); !v.Left {
		t.Fatal(v)
	}
	if v = h.act("A", "sync"); v.Phase != "waiting" || len(v.Members) != 2 || v.Rematch != nil {
		t.Fatal(v)
	}
	h.act("A", "settle")
	if v = h.act("C", "statement"); len(v.Final.Rows) != 3 || v.Final.Completed != 2 {
		t.Fatal(v)
	}
}

func TestHoldemReconcileAndExpiredRestart(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 30)
	h.act("A", "start")
	h.act(h.turn(), "fold")
	h.exec("UPDATE holdem_result_refs SET total_net=total_net+1 WHERE actor='u:B'")
	h.reject("A", h.command("settle"), ErrBalancesNotZero)
	h.count("mini_game_results", 0)
	h.reject("A", h.command("rematch"), ErrBalancesNotZero)
	h.reject("A", h.command("return"), ErrBalancesNotZero)
	v, targets, err := h.s.Holdem(h.ctx, "u:B", h.command("sync"))
	if !errors.Is(err, ErrBalancesNotZero) || v.Hand != nil || v.Invite != "" || len(v.Messages) > 0 || len(targets) > 0 {
		t.Fatal("invalid room exposed a view", v, err)
	}
	if _, err = h.s.HoldemVoiceSeat(h.ctx, "u:B", h.v.RoomID); !errors.Is(err, ErrForbidden) {
		t.Fatal("voice available during hold", err)
	}
	if rooms := h.act("B", "myRooms"); len(rooms.Rooms) != 0 {
		t.Fatal("corrupt summary exposed", rooms)
	}
	h.count("holdem_hands", 1)
	h.exec("UPDATE holdem_result_refs SET total_net=total_net-1 WHERE actor='u:B'")
	h.now += battleLifetime.Milliseconds() + roomIdleTimeout.Milliseconds() + 1
	if updates, err := h.s.SweepHoldem(h.ctx); err != nil || len(updates) != 1 {
		t.Fatal(err, updates)
	}
	h.count("mini_game_results", 2)
	if _, err := h.s.SweepHoldem(h.ctx); err != nil {
		t.Fatal(err)
	}
	h.count("holdem_rooms", 0)
	h.count("mini_game_results", 2)
}

func TestHoldemGuestHistoryAndIdentity(t *testing.T) {
	h := newHoldemTestTable(t, 1, 2, 30)
	guest := "g:device-one"
	send := func(c HoldemCommand) HoldemView {
		t.Helper()
		v, _, err := h.s.Holdem(h.ctx, guest, c)
		if err != nil {
			t.Fatal(err)
		}
		h.v = v
		return v
	}
	c := h.command("join")
	c.Invite, c.Name = h.invite, "游"
	g := send(c)
	send(h.command("ready"))
	h.act("A", "start")
	if h.v.Hand.Turn == 0 {
		h.act("A", "fold")
	} else {
		send(h.command("fold"))
	}
	f := h.act("A", "settle")
	if len(f.Final.Rows) != 2 {
		t.Fatal(f)
	}
	h.count("mini_game_results", 1)
	detail := h.command("detail")
	detail.HandNo = 1
	if _, _, err := h.s.Holdem(h.ctx, "g:device-two", detail); !errors.Is(err, ErrForbidden) {
		t.Fatal(err)
	}
	if stmt := send(h.command("statement")); stmt.MemberID != g.MemberID || stmt.Final.SettlementID != f.Final.SettlementID {
		t.Fatal(stmt)
	}
	if rooms := send(h.command("myRooms")); len(rooms.Rooms) != 1 || rooms.Rooms[0].SettlementID != f.Final.SettlementID {
		t.Fatal(rooms)
	}
}

func TestHoldemLedgerHoldSurvivesRestartAndPreventsOverwrite(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 30)
	h.act("A", "start")
	h.act(h.turn(), "fold")
	h.act("A", "rematch")
	h.act("B", "respond")
	before := h.v
	h.exec("UPDATE holdem_result_refs SET total_net=total_net+100 WHERE actor='u:B'")
	turn := h.turn()
	fold := h.command("fold")
	h.reject(turn, fold, ErrBalancesNotZero)
	h.count("holdem_integrity_holds", 1)
	h.count("holdem_hands", 1)
	h.count("holdem_hand_members", 2)
	var net int
	if err := h.s.store.db.QueryRowContext(h.ctx, "SELECT total_net FROM holdem_result_refs WHERE actor='u:B'").Scan(&net); err != nil || net != before.Hand.Players[1].TotalNet+100 {
		t.Fatal("overwrote evidence", net, err)
	}
	// Both the sweep and commands must find the persistent hold after restart.
	restart := NewService(h.s.store, h.s.signingKey, 0)
	restart.now = h.s.now
	h.s = restart
	h.reject("A", h.command("statement"), ErrBalancesNotZero)
	h.reject("A", h.command("records"), ErrBalancesNotZero)
	h.reject(turn, h.command("call"), ErrBalancesNotZero)
	h.now = before.Hand.Deadline
	if updates, err := h.s.SweepHoldem(h.ctx); !errors.Is(err, ErrBalancesNotZero) || len(updates) != 0 {
		t.Fatal(updates, err)
	}
	h.count("holdem_hands", 1)
	h.exec("UPDATE holdem_result_refs SET total_net=total_net-100 WHERE actor='u:B'")
	if updates, err := h.s.SweepHoldem(h.ctx); err != nil || len(updates) != 1 {
		t.Fatal(updates, err)
	}
	h.count("holdem_integrity_holds", 0)
	h.count("holdem_hands", 2)
	h.reject(turn, fold, ErrVersionConflict)
	if final := h.act("A", "sync"); final.Phase != "handEnd" || final.Completed != 2 {
		t.Fatal(final)
	}
	h.act("A", "settle")
	h.count("mini_game_results", 2)
}

func TestHoldemHandCorruptionBlocksRematchUntilReconciled(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 30)
	h.act("A", "start")
	h.act(h.turn(), "fold")
	var original []byte
	if err := h.s.store.db.QueryRowContext(h.ctx, "SELECT result FROM holdem_hands").Scan(&original); err != nil {
		t.Fatal(err)
	}
	h.exec("UPDATE holdem_hands SET result=CAST(json_set(CAST(result AS TEXT),'$.pot',1000) AS BLOB)")
	h.reject("A", h.command("settle"), ErrBalancesNotZero)
	h.reject("A", h.command("rematch"), ErrBalancesNotZero)
	h.reject("B", h.command("detail"), ErrBalancesNotZero)
	h.count("holdem_integrity_holds", 1)
	h.exec("UPDATE holdem_hands SET result=?", original)
	if v := h.act("A", "rematch"); v.Phase != "rematch" {
		t.Fatal(v)
	}
	h.count("holdem_integrity_holds", 0)
}

func TestHoldemFirstHandFrozenUntilSnapshotReconciles(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 30)
	initial := h.act("A", "start")
	actor := h.turn()
	call := h.command("call")
	var original []byte
	if err := h.s.store.db.QueryRowContext(h.ctx, "SELECT state FROM holdem_rooms").Scan(&original); err != nil {
		t.Fatal(err)
	}
	h.exec(`UPDATE holdem_rooms SET state=CAST(json_set(CAST(state AS TEXT),'$.Deal.players[0].totalNet',1) AS BLOB)`)
	h.reject(actor, h.command("fold"), ErrBalancesNotZero)
	h.count("holdem_integrity_holds", 1)
	h.count("holdem_hands", 0)
	h.reject(actor, h.command("sync"), ErrBalancesNotZero)
	h.reject(actor, call, ErrBalancesNotZero)
	h.count("holdem_integrity_holds", 1)

	// Fixing one field cannot clear the hold while the original seat order,
	// member identity or the first hand's zero starting score still disagrees.
	for _, bad := range []string{
		`'$.Seats[0]',2,'$.Seats[1]',1`,
		`'$.People.1.id',2`,
		`'$.People.1.Actor','u:B'`,
		`'$.Deal.players[0].totalNet',1,'$.People.1.totalNet',1`,
	} {
		h.exec(`UPDATE holdem_rooms SET state=CAST(json_set(CAST(? AS TEXT),`+bad+`) AS BLOB)`, original)
		h.reject(actor, h.command("sync"), ErrBalancesNotZero)
		h.count("holdem_integrity_holds", 1)
	}
	h.exec("UPDATE holdem_rooms SET state=?", original)
	v := h.act(actor, "sync")
	if v.Version != initial.Version || v.Hand.TurnID != initial.Hand.TurnID || v.Hand.Pot != 3 {
		t.Fatal("frozen hand changed", v)
	}
	h.count("holdem_integrity_holds", 0)
	if v = h.run(actor, call); v.Hand.Pot != 4 || v.Hand.TurnID == initial.Hand.TurnID {
		t.Fatal("repaired hand did not resume", v)
	}
}
