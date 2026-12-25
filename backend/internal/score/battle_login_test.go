package score

import (
	"slices"
	"testing"
	"time"
)

func TestBattleLoginKeepsQueueAndInvitation(t *testing.T) {
	g := openWaitTable(t, 5)
	id := g.queue("g:visitor")
	g.end()
	poll := g.send("A", BattleCommand{Action: "rematch", IDs: []int{id}}).Continue
	v := g.send("u:visitor", BattleCommand{Action: "sync", GuestActor: "g:visitor", AutoSeat: true})
	if v.Me != -1 || v.Viewer == nil || v.Viewer.ID != id || len(v.Waiting) != 1 || v.Waiting[0].ID != id ||
		v.Continue.ID != poll.ID || v.Continue.Deadline != poll.Deadline || v.ChatEnabled {
		t.Fatal("login changed the guest's place in the queue or their invitation")
	}
	g.send("g:visitor", BattleCommand{Action: "sync"}, ErrForbidden)
	g.send("u:visitor", BattleCommand{Action: "waitReply", Poll: poll.ID, Yes: true})
	for _, who := range []string{"B", "C"} {
		g.send(who, BattleCommand{Action: "respond", Poll: poll.ID, Yes: true})
	}
	if v = g.send("u:visitor", BattleCommand{Action: "sync"}); v.Me != 3 || v.Members[3].ID != id || len(v.Waiting) != 0 {
		t.Fatal("guest invitation did not carry over")
	}
}

func TestBattleLoginExistingAccountAndRemoval(t *testing.T) {
	g := openWaitTable(t, 6)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	guest := g.send("g:one", BattleCommand{Action: "join", Name: "小叶", Invite: g.invite}).Members[3]
	me := g.send("u:other", BattleCommand{Action: "join", Name: "另一人", Invite: g.invite}).Me
	if v := g.send("u:other", BattleCommand{Action: "sync", GuestActor: "g:one"}); v.Me != me {
		t.Fatal("overwrote an existing account seat")
	}
	g.send("A", BattleCommand{Action: "remove", MemberID: guest.ID})
	restore := BattleCommand{Action: "join", GuestActor: "g:one", Invite: g.invite, Name: "登录昵称"}
	g.send("u:one", restore, ErrRejoinApproval)
	g.send("A", BattleCommand{Action: "allowRejoin", MemberID: guest.ID})
	v := g.send("u:one", restore)
	if v.Me < 0 || v.Members[v.Me].ID != guest.ID || v.Members[v.Me].Name != guest.Name {
		t.Fatal("allowed guest lost the original identity")
	}
}

func TestBattleLoginAfterRematchTimeout(t *testing.T) {
	g := openWaitTable(t, 4)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	id := g.send("g:one", BattleCommand{Action: "join", Name: "小叶", Invite: g.invite}).Members[3].ID
	for _, who := range []string{"B", "C", "g:one"} {
		g.send(who, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("A", BattleCommand{Action: "start"})
	for _, who := range []string{"A", "g:one", "C"} {
		g.send(who, BattleCommand{Action: "fold"})
	}
	poll := g.send("A", BattleCommand{Action: "rematch"}).Continue.ID
	for _, who := range []string{"B", "C"} {
		g.send(who, BattleCommand{Action: "respond", Poll: poll, Yes: true})
	}
	g.now = g.now.Add(31 * time.Second)
	g.send("A", BattleCommand{Action: "sync"})
	restore := BattleCommand{Action: "join", GuestActor: "g:one", Name: "账号昵称", Password: "9999"}
	g.send("u:one", restore, ErrPasswordInvalid)
	restore.Password = "1234"
	v := g.send("u:one", restore)
	if v.Me != 3 || v.Members[3].ID != id || v.Members[3].Name != "小叶" || v.Records[1].Players[3].ID != id {
		t.Fatal("lost an earlier hand after a real timeout")
	}
}

func TestBattleLoginAfterSettlementOnlyReadsGuestResult(t *testing.T) {
	for _, idle := range []bool{false, true} {
		g := openWaitTable(t, 4)
		g.end()
		g.send("A", BattleCommand{Action: "return"})
		g.send("g:one", BattleCommand{Action: "join", Name: "小叶", Invite: g.invite})
		if idle {
			g.now = g.now.Add(roomIdleTimeout)
		} else {
			g.send("A", BattleCommand{Action: "settle", Cents: 100})
		}
		sync := BattleCommand{Action: "sync"}
		v := g.send("u:one", BattleCommand{Action: "sync", GuestActor: "g:one"})
		if v.Me != 3 || v.Final == nil || len(v.Final.Rows) != 3 {
			t.Fatal("signed-in guest cannot view original statement")
		}
		g.send("u:one", sync, ErrForbidden)
		if old := g.send("g:one", sync); old.Me != v.Me || old.Version != v.Version {
			t.Fatal("viewing a settled room changed its ownership or version")
		}
	}
}

func TestBattleLoginSichuanHost(t *testing.T) {
	g := startSichuanRoom(t, false)
	before := g.table()
	sync := g.cmd("sync")
	sync.GuestActor = "g:A"
	g.prefix = "u:"
	view := g.send("account", sync)
	after := g.table()
	if view.Me != 0 || view.Members[0].Name != "A" || len(view.Members) != 4 ||
		before.ActionID != after.ActionID || !slices.Equal(before.Hand, after.Hand) {
		t.Fatal("login changed host, hand or action during exchange")
	}
	g.send("account", g.cmd("sync"))
	g.prefix = "g:"
	g.expectError("A", g.cmd("sync"), ErrForbidden)
}
