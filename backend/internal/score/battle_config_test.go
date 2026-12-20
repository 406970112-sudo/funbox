package score

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestBattleConfigureLobbyPreservesLedger(t *testing.T) {
	g := openWaitTable(t, 5)
	g.queue("D")
	change := BattleCommand{Action: "configure", Title: "新房间", Limit: 3, Cap: 25, Password: "091725", RequestID: "save"}
	g.send("A", change, ErrInvalidState)
	g.end()
	g.send("A", change, ErrInvalidState)
	g.send("A", BattleCommand{Action: "return"})
	for _, a := range []string{"B", "C"} {
		g.send(a, BattleCommand{Action: "ready", Yes: true})
	}
	old := g.send("A", BattleCommand{Action: "sync"})
	change.Version = old.Version
	g.send("B", change, ErrForbidden)
	g.send("D", change, ErrForbidden)
	got := g.send("A", change)
	if !slices.Equal(g.targets, []string{"A", "B", "C", "D"}) || len(got.Waiting) != 0 ||
		got.Invite != g.invite || got.Title != change.Title || got.Cap != 25 || got.Limit != 3 ||
		got.Members[1].Ready || got.Members[2].Ready || !got.Members[0].Ready ||
		!reflect.DeepEqual(old.Records, got.Records) || got.PasswordVersion != change.RequestID {
		t.Fatal("configuration changed the ledger, credentials or audience", got, g.targets)
	}
	n := got.ConfigNotice
	if n == nil || !n.PasswordChanged || len(n.Readers) != 3 || !n.Readers[2].Viewer || n.Before.Cap != 10 || n.After.Cap != 25 || n.NextHand != 2 {
		t.Fatal(n)
	}
	if dup := g.send("A", change); dup.Version != got.Version || len(g.targets) != 0 {
		t.Fatal("duplicate save notified twice", dup, g.targets)
	}
	g.send("B", BattleCommand{Action: "ready", Yes: true, Version: old.Version}, ErrVersionConflict)
	g.send("A", BattleCommand{Action: "start"}, ErrInvalidState)
	g.send("E", BattleCommand{Action: "join", Name: "E", Password: "1234"}, ErrPasswordInvalid)
	g.send("E", BattleCommand{Action: "join", Name: "E", Password: "091725"}, ErrRoomFull)
	ack := BattleCommand{Action: "configRead", ChangeID: n.ID, Version: got.Version, Yes: true}
	g.send("D", ack, ErrForbidden)
	g.send("A", ack, ErrForbidden)
	for _, actor := range []string{"D", "C", "B"} {
		v := g.send(actor, BattleCommand{Action: "sync"})
		raw, _ := json.Marshal(v)
		if v.ConfigNotice == nil || v.ConfigNotice.ID != n.ID || v.ConfigNotice.Unread != 1 || v.ConfigNotice.Readers != nil ||
			strings.Contains(string(raw), change.Password) || strings.Contains(string(raw), "Hash") || v.PasswordVersion != "" {
			t.Fatal("missing notice or private information leaked", string(raw))
		}
		reply := ack
		reply.Yes = actor != "D"
		read := g.send(actor, reply)
		if read.ConfigNotice.Unread != 0 || (actor != "D" && !read.Members[read.Me].Ready) {
			t.Fatal(read)
		}
	}
	host := g.send("A", BattleCommand{Action: "sync"})
	for _, reader := range host.ConfigNotice.Readers {
		if !reader.Read {
			t.Fatal("missing read receipt", reader)
		}
	}
	next := g.send("A", BattleCommand{Action: "start"})
	if next.Hand.Number != 2 || next.Hand.Turn != 0 || next.Cap != 25 || !reflect.DeepEqual(next.Records, old.Records) {
		t.Fatal(next)
	}
	g.send("A", BattleCommand{Action: "raise", Price: 12.5})
	g.send("C", BattleCommand{Action: "fold"})
	g.send("B", BattleCommand{Action: "fold"})
	final := g.send("A", BattleCommand{Action: "settle", Cents: 100})
	if len(final.Records) != 2 || !reflect.DeepEqual(final.Records[0], old.Records[0]) || len(final.Final.Rows) != 3 {
		t.Fatal("lost hand", final)
	}
	for _, row := range final.Final.Rows {
		if row.Count != 2 || row.Net != final.Records[0].Players[row.ID-1].Net+final.Records[1].Players[row.ID-1].Net {
			t.Fatal("lost cumulative points", row)
		}
	}
	g.send("A", BattleCommand{Action: "configure", Title: "修改", Limit: 4, Cap: 10}, ErrInvalidState)
}

func TestBattleConfigQueueAndValidation(t *testing.T) {
	g := openWaitTable(t, 5)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	g.send("D", BattleCommand{Action: "join", Name: "D", Invite: g.invite})
	g.send("C", BattleCommand{Action: "ready", Yes: true})
	bad := func(title string, limit, cap int, pass string) {
		g.send("A", BattleCommand{Action: "configure", Title: title, Limit: limit, Cap: cap, Password: pass}, ErrInvalidInput)
	}
	bad("  ", 4, 10, "")
	bad("1234567890123", 4, 10, "")
	bad("小桌", 3, 10, "")
	bad("小桌", 9, 10, "")
	bad("小桌", 5, 1, "")
	bad("小桌", 5, 1000, "")
	bad("小桌", 5, 10, "abc")
	bad("候补", 5, 10, "1234")
	start := g.version
	one := g.send("A", BattleCommand{Action: "configure", Title: "  一  ", Limit: 6, Cap: 10})
	if one.Title != "一" || !one.Members[2].Ready || one.Members[1].Ready || one.Version != start+1 {
		t.Fatal("metadata must preserve readiness", one)
	}
	g.send("A", BattleCommand{Action: "configure", Title: "过期", Limit: 6, Cap: 10, Version: start}, ErrVersionConflict)
	g.send("B", BattleCommand{Action: "leave"})
	v := g.send("E", BattleCommand{Action: "join", Name: "B", Password: "1234"})
	if v.ConfigNotice != nil {
		t.Fatal("late joiner got another seat's notice")
	}
	two := g.send("A", BattleCommand{Action: "configure", Title: "二", Limit: 6, Cap: 50})
	v = g.send("C", BattleCommand{Action: "sync"})
	if v.ConfigNotice.Unread != 2 || v.ConfigNotice.ID != one.Version {
		t.Fatal(v)
	}
	g.send("C", BattleCommand{Action: "configRead", ChangeID: two.Version}, ErrVersionConflict)
	g.send("C", BattleCommand{Action: "configRead", ChangeID: one.Version, Yes: true}, ErrVersionConflict)
	v = g.send("C", BattleCommand{Action: "configRead", ChangeID: one.Version})
	if v.ConfigNotice.ID != two.Version || v.ConfigNotice.Unread != 1 || v.Members[v.Me].Ready {
		t.Fatal(v)
	}
	g.send("C", BattleCommand{Action: "configRead", ChangeID: one.Version}, ErrVersionConflict)
	g.send("C", BattleCommand{Action: "configRead", ChangeID: two.Version})
	if g.send("A", BattleCommand{Action: "sync"}).ConfigNotice.Readers[0].Read != true {
		t.Fatal("read by wrong seat")
	}
}

func TestBattleConfigReadDoesNotInterruptDeal(t *testing.T) {
	g := openWaitTable(t, 4)
	g.end()
	g.send("A", BattleCommand{Action: "return"})
	for _, a := range []string{"B", "C"} {
		g.send(a, BattleCommand{Action: "ready", Yes: true})
	}
	v := g.send("A", BattleCommand{Action: "configure", Title: "新名称", Limit: 4, Cap: 10})
	g.send("C", BattleCommand{Action: "configRead", ChangeID: v.Version})
	dealt := g.send("A", BattleCommand{Action: "start", Version: v.Version})
	b := g.send("B", BattleCommand{Action: "sync"})
	if b.ConfigNotice == nil || b.ConfigNotice.Unread != 1 {
		t.Fatal("missed change on quick start")
	}
	g.send("B", BattleCommand{Action: "configRead", ChangeID: v.Version, Yes: true}, ErrVersionConflict)
	ack := g.send("B", BattleCommand{Action: "configRead", ChangeID: v.Version})
	if ack.Hand.Deadline != dealt.Hand.Deadline || ack.IdleUntil != dealt.IdleUntil || ack.ConfigNotice != nil || dealt.ConfigNotice != nil {
		t.Fatal("read extended a clock or sent an already seen notice during play")
	}
	g.send("A", BattleCommand{Action: "call", Version: dealt.Version})
}
