package score

import (
	"slices"
	"testing"
	"time"
)

func tableWithReturningPlayer(t *testing.T, limit int) (*waitTable, int) {
	t.Helper()
	g := openWaitTable(t, limit)
	g.end()
	id := g.send("A", BattleCommand{Action: "return"}).Members[1].ID
	g.send("B", BattleCommand{Action: "leave"})
	g.send("D", BattleCommand{Action: "join", Name: "D", Invite: g.invite})
	for _, actor := range []string{"C", "D"} {
		g.send(actor, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	return g, id
}

func TestBattleReturnAutoSeatsForNextHand(t *testing.T) {
	for _, mode := range []string{"playing", "ended", "poll", "lobby"} {
		t.Run(mode, func(t *testing.T) {
			g, id := tableWithReturningPlayer(t, 4)
			end := func() {
				g.send("A", BattleCommand{Action: "fold"})
				g.send("D", BattleCommand{Action: "fold"})
			}
			if mode == "ended" {
				end()
			}
			before := g.send("A", BattleCommand{Action: "sync"})
			join := BattleCommand{Action: "join", Name: "回来", Invite: g.invite, Waitlist: true, AutoSeat: true, RequestID: "back"}
			v := g.send("B", join)
			if v.Viewer == nil || v.Me != -1 || len(v.NextSeats) != 1 || v.NextSeats[0].ID != id || v.NextSeats[0].Ready ||
				len(v.Hand.Players) != 3 || v.Hand.Pot != before.Hand.Pot || v.Hand.Deadline != before.Hand.Deadline || v.ChatEnabled {
				t.Fatalf("expected B to have a seat only for the next hand: %+v", v)
			}
			if !slices.Contains(g.targets, "A") || !slices.Contains(g.targets, "C") {
				t.Fatal("returning player not announced", g.targets)
			}
			g.send("B", BattleCommand{Action: "call"}, ErrForbidden)
			g.send("E", BattleCommand{Action: "join", Name: "E", Invite: g.invite, Waitlist: true}, ErrRoomFull)
			var poll int64
			if mode == "poll" {
				end()
				poll = g.send("A", BattleCommand{Action: "rematch"}).Continue.ID
			}
			ready := BattleCommand{Action: "readyNext", HandNo: 2, Yes: true, RequestID: "ready-next"}
			g.send("B", BattleCommand{Action: "readyNext", HandNo: 1, Yes: true}, ErrVersionConflict)
			g.now = g.now.Add(time.Second)
			v = g.send("B", ready)
			if !v.Viewer.Ready || !slices.Contains(g.targets, "A") || v.IdleUntil != g.now.Add(10*time.Minute).UnixMilli() {
				t.Fatal("readying must notify the room and count as player activity")
			}
			if dup := g.send("B", join); dup.Version != v.Version || !dup.Viewer.Ready || len(dup.NextSeats) != 1 {
				t.Fatal("join replay reset or duplicated the seat")
			}
			host := g.send("A", BattleCommand{Action: "sync"})
			if len(host.NextSeats) != 1 || !host.NextSeats[0].Ready || host.NextSeats[0].Name != "回来" {
				t.Fatal("host cannot see B's ready seat", host.NextSeats)
			}
			if mode == "playing" || mode == "lobby" {
				// Reserving and readying must not invalidate A's current turn.
				g.send("A", BattleCommand{Action: "fold", Version: before.Version})
				g.send("D", BattleCommand{Action: "fold"})
			}
			if mode == "lobby" {
				lobby := g.send("A", BattleCommand{Action: "return"})
				if len(lobby.Members) != 4 || !lobby.Members[3].Ready || lobby.Members[3].ID != id || len(lobby.NextSeats) != 0 {
					t.Fatal("returning to the lobby lost B's ready seat", lobby)
				}
				for _, who := range []string{"C", "D"} {
					g.send(who, BattleCommand{Action: "ready", Yes: true})
				}
				g.send("A", BattleCommand{Action: "start"})
			} else {
				if poll == 0 {
					poll = g.send("A", BattleCommand{Action: "rematch"}).Continue.ID
				}
				for _, who := range []string{"C", "D"} {
					g.send(who, BattleCommand{Action: "respond", Poll: poll, Yes: true})
				}
			}
			next := g.send("B", BattleCommand{Action: "sync"})
			if next.Viewer != nil || next.Me != 3 || len(next.NextSeats) != 0 || next.Hand.Number != 3 ||
				next.Hand.Pot != 4 || next.Hand.Players[3].ID != id || len(next.Records[1].Players) != 3 {
				t.Fatalf("B did not start the next hand exactly once: %+v", next)
			}
			final := g.send("A", BattleCommand{Action: "settle", Cents: 100}).Final
			if len(final.Rows) != 4 || !slices.ContainsFunc(final.Rows, func(row BattleTotal) bool {
				return row.ID == id && row.Count == 1 && row.Net == 2
			}) {
				t.Fatal("the hand B missed changed their previous score", final.Rows)
			}
		})
	}
}

func TestBattleAutoSeatRestoresExistingViewerInLobby(t *testing.T) {
	g, id := tableWithReturningPlayer(t, 4)
	g.send("B", BattleCommand{Action: "join", Name: "B", Invite: g.invite, Waitlist: true})
	g.send("A", BattleCommand{Action: "fold"})
	g.send("D", BattleCommand{Action: "fold"})
	g.send("A", BattleCommand{Action: "return"})
	before := g.send("B", BattleCommand{Action: "sync"})
	if before.Viewer == nil || len(before.Members) != 3 {
		t.Fatal("a background room lookup took a seat")
	}
	restore := BattleCommand{Action: "sync", AutoSeat: true}
	v := g.send("B", restore)
	if v.Me != 3 || v.Viewer != nil || v.Members[3].ID != id || v.Members[3].Ready || !slices.Contains(g.targets, "A") {
		t.Fatalf("opening the lobby did not restore B's seat: %+v", v)
	}
	if again := g.send("B", restore); again.Version != v.Version || len(g.targets) != 0 {
		t.Fatal("a second restore changed the room")
	}
}

func TestBattleAutoSeatBeforeFirstPlayedHand(t *testing.T) {
	g := openWaitTable(t, 4)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	join := BattleCommand{Action: "join", Name: "D", Invite: g.invite, Waitlist: true, AutoSeat: true}
	id := g.send("D", join).Members[3].ID
	g.send("D", BattleCommand{Action: "leave"})
	for _, actor := range []string{"B", "C"} {
		g.send(actor, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	if v := g.send("D", join); len(v.NextSeats) != 1 || v.NextSeats[0].ID != id || v.NextSeats[0].Ready {
		t.Fatal("a returning player should not need a previous score to get a seat", v.NextSeats)
	}
}

func TestBattleUnreadySeatExpiresOnDeal(t *testing.T) {
	g, _ := tableWithReturningPlayer(t, 5)
	guest := g.queue("E")
	other := g.queue("F")
	g.send("B", BattleCommand{Action: "join", Name: "B", Invite: g.invite, Waitlist: true, AutoSeat: true})
	g.send("B", BattleCommand{Action: "readyNext", Yes: true, HandNo: 2})
	g.send("A", BattleCommand{Action: "fold"})
	g.send("D", BattleCommand{Action: "fold"})
	g.send("A", BattleCommand{Action: "rematch", IDs: []int{guest, other}}, ErrInvalidInput)
	poll := g.send("A", BattleCommand{Action: "rematch", IDs: []int{guest}}).Continue.ID
	g.send("B", BattleCommand{Action: "readyNext", Yes: false, HandNo: 2})
	g.send("E", BattleCommand{Action: "waitReply", Yes: true, Poll: poll})
	for _, actor := range []string{"C", "D"} {
		g.send(actor, BattleCommand{Action: "respond", Yes: true, Poll: poll})
	}
	next := g.send("A", BattleCommand{Action: "sync"})
	if len(next.Members) != 4 || next.Members[3].ID != guest || len(next.NextSeats) != 0 || len(next.Waiting) != 1 {
		t.Fatal("an unready player must neither join nor hold the seat after the deal", next.Members, next.NextSeats, next.Waiting)
	}
	g.send("G", BattleCommand{Action: "join", Name: "G", Invite: g.invite, Waitlist: true})
}

func TestBattleRejoinKeepsOneBalance(t *testing.T) {
	for _, mode := range []string{"lobby", "rematch", "timeout", "joinAtDeadline"} {
		t.Run(mode, func(t *testing.T) {
			g := openWaitTable(t, 3)
			g.end() // B wins two points.
			id := g.send("B", BattleCommand{Action: "sync"}).Members[1].ID
			if mode == "lobby" {
				g.send("A", BattleCommand{Action: "return"})
				g.send("B", BattleCommand{Action: "leave"})
			} else {
				poll := g.send("A", BattleCommand{Action: "rematch"}).Continue.ID
				g.send("C", BattleCommand{Action: "respond", Poll: poll, Yes: true})
				if mode == "rematch" {
					g.send("B", BattleCommand{Action: "leave", Poll: poll})
				} else {
					g.now = g.now.Add(30 * time.Second)
				}
			}
			if mode != "joinAtDeadline" {
				lobby := g.send("A", BattleCommand{Action: "sync"})
				if len(lobby.Members) != 2 || len(lobby.RemovedMembers) != 0 {
					t.Fatal("ordinary departure must free the seat without requiring approval")
				}
				g.send("B", BattleCommand{Action: "sync"}, ErrForbidden)
				g.send("B", BattleCommand{Action: "join", Name: "B", Password: "4321"}, ErrPasswordInvalid)
			}
			// Rejoin in a different position, with the same identity.
			v := g.send("B", BattleCommand{Action: "join", Name: "B", Password: "1234"})
			if v.Left || v.Me != 2 || v.Members[v.Me].Ready {
				t.Fatalf("failed to return to the lobby: %+v", v)
			}
			if v.Members[v.Me].ID != id {
				t.Errorf("returning player got ID %d instead of %d", v.Members[v.Me].ID, id)
			}
			for _, actor := range []string{"B", "C"} {
				g.send(actor, BattleCommand{Action: "ready", Yes: true})
			}
			g.send("A", BattleCommand{Action: "start"})
			g.send("A", BattleCommand{Action: "fold"})
			g.send("B", BattleCommand{Action: "fold"}) // B loses one point.
			final := g.send("A", BattleCommand{Action: "settle", Cents: 100}).Final
			if len(final.Rows) != 3 {
				t.Fatalf("expected one row per player: %+v", final.Rows)
			}
			for _, row := range final.Rows {
				if row.ID == id && row.Count == 2 && row.Wins == 1 && row.Net == 1 && row.Amount == 100 {
					return
				}
			}
			t.Fatalf("missing cumulative score for B: %+v", final.Rows)
		})
	}
}

func TestBattleRenameBetweenHands(t *testing.T) {
	g := openWaitTable(t, 3)
	rename := BattleCommand{Action: "rename", Name: "第二局"}
	g.send("B", rename, ErrInvalidInput)
	g.end()
	g.send("B", rename, ErrInvalidInput) // The result screen is still part of the hand.
	id := g.send("A", BattleCommand{Action: "return"}).Members[1].ID
	g.send("B", BattleCommand{Action: "ready", Yes: true})
	g.send("B", BattleCommand{Action: "rename", Name: "C"}, ErrNicknameConflict)
	g.send("B", rename)
	g.send("C", BattleCommand{Action: "ready", Yes: true})
	next := g.send("A", BattleCommand{Action: "start"})
	if next.Hand.Players[1].Name != "第二局" || next.Hand.Players[1].ID != id {
		t.Fatal("next hand did not use the renamed seat")
	}
	g.send("B", BattleCommand{Action: "rename", Name: "局中"}, ErrInvalidInput)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	g.send("A", BattleCommand{Action: "rename", Name: "房主"})
	g.send("B", BattleCommand{Action: "rename", Name: "最新"})
	v := g.send("A", BattleCommand{Action: "settle", Cents: 100})
	if v.Records[0].Players[1].Name != "B" || v.Records[1].Players[1].Name != "第二局" ||
		v.Records[1].Players[0].Name != "A" {
		t.Fatal("renaming changed a completed hand")
	}
	winner := v.Final.Rows[0]
	if len(v.Final.Rows) != 3 || winner.ID != id || winner.Name != "最新" || winner.Count != 2 ||
		winner.Net != 4 || winner.Amount != 400 || v.Final.Rows[1].Name != "房主" {
		t.Fatal("expected one balance per player under their latest name", v.Final.Rows)
	}
	g.send("B", rename, ErrInvalidState)
}

func TestBattleRenameThenLeaveBeforeSettlement(t *testing.T) {
	for _, action := range []string{"leave", "remove"} {
		t.Run(action, func(t *testing.T) {
			g := openWaitTable(t, 3)
			g.end()
			id := g.send("A", BattleCommand{Action: "return"}).Members[1].ID
			g.send("B", BattleCommand{Action: "rename", Name: "离桌前"})
			if action == "leave" {
				g.send("B", BattleCommand{Action: "leave"})
			} else {
				g.send("A", BattleCommand{Action: "remove", MemberID: id})
			}
			v := g.send("A", BattleCommand{Action: "settle", Cents: 100})
			if row := v.Final.Rows[0]; row.ID != id || row.Name != "离桌前" || v.Records[0].Players[1].Name != "B" {
				t.Fatal("departure lost the latest name or rewrote the first hand", row)
			}
		})
	}
}

func TestBattleRejoinBeforeImmediateSettlement(t *testing.T) {
	g := openWaitTable(t, 3)
	g.end()
	id := g.send("A", BattleCommand{Action: "return"}).Members[1].ID
	for _, name := range []string{"回来一次", "回来两次"} {
		g.send("B", BattleCommand{Action: "leave"})
		g.send("B", BattleCommand{Action: "join", Name: name, Invite: g.invite})
	}
	v := g.send("A", BattleCommand{Action: "settle", Cents: 100})
	winner := v.Final.Rows[0]
	if len(v.Final.Rows) != 3 || winner.ID != id || winner.Name != "回来两次" || winner.Count != 1 || winner.Net != 2 {
		t.Fatal("settlement must use current name and only played hands", v.Final.Rows)
	}
	if v.Records[0].Players[1].Name != "B" {
		t.Fatal("rejoining must not rename the original hand")
	}
}

func TestBattleRejoinThroughWaitlistUsesIdentityNotName(t *testing.T) {
	g := openWaitTable(t, 4)
	g.end()
	id := g.send("A", BattleCommand{Action: "return"}).Members[1].ID
	g.send("B", BattleCommand{Action: "leave"})
	other := g.send("D", BattleCommand{Action: "join", Name: "B", Invite: g.invite})
	if other.Members[other.Me].ID == id {
		t.Fatal("a different player inherited B's score by reusing the nickname")
	}
	for _, actor := range []string{"C", "D"} {
		g.send(actor, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	join := BattleCommand{Action: "join", Name: "改名后", Invite: g.invite, Waitlist: true}
	view := g.send("B", join)
	if view.Viewer == nil || view.Viewer.ID != id || view.Viewer.Name != join.Name || view.Me != -1 {
		t.Fatalf("returning watcher lost their identity: %+v", view.Viewer)
	}
	g.send("B", BattleCommand{Action: "queue"})
	g.send("A", BattleCommand{Action: "fold"})
	g.send("D", BattleCommand{Action: "fold"})
	poll := g.send("A", BattleCommand{Action: "rematch", IDs: []int{id}}).Continue.ID
	for _, actor := range []string{"C", "D"} {
		g.send(actor, BattleCommand{Action: "respond", Poll: poll, Yes: true})
	}
	v := g.send("B", BattleCommand{Action: "waitReply", Poll: poll, Yes: true})
	if v.Me != 3 || v.Hand.Players[v.Me].ID != id {
		t.Fatal("new seat must use the returning player's ID")
	}
	for _, actor := range []string{"A", "B", "D"} {
		g.send(actor, BattleCommand{Action: "fold"})
	}
	final := g.send("A", BattleCommand{Action: "settle", Cents: 100}).Final
	if len(final.Rows) != 4 {
		t.Fatal(final.Rows)
	}
	for _, p := range final.Rows {
		if p.ID == id && (p.Name != join.Name || p.Net != 1 || p.Count != 2) {
			t.Fatalf("B should only count the first and third hands: %+v", p)
		}
		if p.ID == other.Members[other.Me].ID && (p.Name != "B" || p.Net != -2 || p.Count != 2) {
			t.Fatalf("D should have a separate balance: %+v", p)
		}
	}
}
