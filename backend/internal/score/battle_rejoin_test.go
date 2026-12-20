package score

import (
	"testing"
	"time"
)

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
