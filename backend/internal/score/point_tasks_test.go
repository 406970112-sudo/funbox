package score

import (
	"context"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/pointtasks"
)

func TestTaskBoardSettlementToWallet(t *testing.T) {
	s := newTestService(t)
	db := s.store.db
	if _, err := db.Exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT); INSERT INTO users(id) VALUES ('a'),('b')"); err != nil {
		t.Fatal(err)
	}
	admin, err := miniadmin.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	now := time.Date(2026, 2, 16, 5, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }
	var v GomokuView
	play := s.Gomoku
	send := func(actor string, c GomokuCommand) {
		t.Helper()
		c.Code, c.Version = v.Code, v.Version
		v, _, err = play(ctx, "u:"+actor, c)
		if err != nil {
			t.Fatal(err)
		}
	}
	send("a", GomokuCommand{Action: "create", First: "host", Seconds: 30, Title: "棋局", Name: "北", RequestID: "create", Password: "123456"})
	send("b", GomokuCommand{Action: "join", Name: "南", Invite: v.Invite})
	send("a", GomokuCommand{Action: "start"})
	for i, p := range []int{0, 15, 1, 16, 2, 17, 3, 18, 4} {
		now = now.Add(7 * time.Second)
		send([]string{"a", "b"}[i%2], GomokuCommand{Action: "move", Point: &p})
	}
	for _, id := range []string{"a", "b"} {
		send(id, GomokuCommand{Action: "sync"})
		w, err := admin.Wallet(ctx, id, now)
		if err != nil || w.Balance != 0 || w.Tasks.Pending != 20 || w.Tasks.Items[1].Current != 1 {
			t.Fatal(w, err)
		}
		if n, err := admin.ClaimTasks(ctx, id, w.Tasks.Day, w.Tasks.Batch, now); err != nil || n != 20 {
			t.Fatal(n, err)
		}
		if err = admin.Redeem(ctx, id, "new-year", now); err != nil {
			t.Fatal(err)
		}
		w, err = admin.Wallet(ctx, id, now)
		if err != nil || w.Balance != 10 || w.Signed || w.Days != 0 || len(w.Owned) != 1 {
			t.Fatal(w, err)
		}
	}
	play, v = s.Xiangqi, GomokuView{}
	send("a", GomokuCommand{Action: "create", First: "host", Title: "象棋", Name: "北", RequestID: "second", Password: "123456"})
	send("b", GomokuCommand{Action: "join", Name: "南", Invite: v.Invite})
	send("a", GomokuCommand{Action: "start"})
	for i, p := range []int{7069, 1982, 8182, 120, 6933, 2523} {
		now = now.Add(10 * time.Second)
		send([]string{"a", "b"}[i%2], GomokuCommand{Action: "move", Point: &p})
	}
	send("a", GomokuCommand{Action: "draw"})
	send("b", GomokuCommand{Action: "respond", Yes: true})
	w, err := admin.Wallet(ctx, "a", now)
	if err != nil || w.Tasks.Pending != 20 || len(w.Tasks.Batch) != 1 || w.Tasks.Batch[0] != "variety" || w.Tasks.Days != 1 {
		t.Fatal(w, err)
	}
}

func TestTaskCardSettlements(t *testing.T) {
	h := newHoldemTestTable(t, 2, 4, 30)
	h.act("A", "start")
	h.now += 9000
	h.act(h.turn(), "call")
	for i := 0; i < 7; i++ {
		h.now += 9000
		h.act(h.turn(), "check")
	}
	h.count("mini_task_matches", 2)
	g := waitTable{t: t, s: h.s}
	room := g.send("u:A", BattleCommand{Action: "create", Limit: 4, Cap: 10, Title: "好友局", Name: "A", Password: "1234"})
	g.code = room.Code
	for _, name := range []string{"B", "C"} {
		g.send("u:"+name, BattleCommand{Action: "join", Invite: room.Invite, Name: name})
		g.send("u:"+name, BattleCommand{Action: "ready", Yes: true})
	}
	v := g.send("u:A", BattleCommand{Action: "start"})
	for _, action := range []string{"call", "call", "call", "fold", "fold"} {
		h.now += 13000
		v = g.send("u:"+v.Members[v.Hand.Turn].Name, BattleCommand{Action: action, HandNo: v.Hand.Number})
	}
	h.count("mini_task_matches", 5)
	g.send("u:A", BattleCommand{Action: "sync"})
	h.count("mini_task_matches", 5)
}

func TestTaskRejectInvalidMatches(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	tx, err := s.store.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	count := func(want int) {
		t.Helper()
		var n int
		if err := tx.QueryRow("SELECT COUNT(*) FROM mini_task_matches").Scan(&n); err != nil || n != want {
			t.Fatal(n, err)
		}
	}
	both := []string{"u:a", "u:b"}
	for _, actors := range [][]string{{"u:a", "g:b"}, {"u:a", "u:a"}, {"u:a", ""}, both} {
		for _, reason := range []string{"超时", "认输", "双方同意和棋"} {
			r := gomokuRoom{Actors: actors, finishedAt: 120000, GomokuState: GomokuState{Reason: reason, Elapsed: [2]int64{30000, 30000}, Moves: []int{1, 2, 3, 4, 5, 6}}}
			if len(actors) == 2 && actors[1] == "u:b" && reason == "双方同意和棋" {
				r.Moves = nil
			}
			if err = r.recordTask(ctx, tx, "xiangqi"); err != nil {
				t.Fatal(err)
			}
		}
	}
	r := holdemRoom{ID: "room", People: map[int]*holdemMember{1: {Actor: "u:a"}, 2: {Actor: "u:b"}}, Last: &HoldemHand{Number: 1, FinishedAt: 120000, Events: []HoldemEvent{
		{At: 60000, Kind: "smallBlind"}, {At: 70000, Kind: "check", MemberID: 1}, {At: 120000, Kind: "check", MemberID: 2, Auto: "timeout"},
	}}}
	if err = r.recordTask(ctx, tx); err != nil {
		t.Fatal(err)
	}
	record := func(match string, start, end int64) {
		t.Helper()
		if err := pointtasks.Record(ctx, tx, "xiangqi", match, start, end, both); err != nil {
			t.Fatal(err)
		}
	}
	record("short", 60000, 119999)
	count(0)
	record("one", 60000, 120000)
	record("overlap", 119999, 180000)
	record("one", 200000, 260000)
	count(2)
}
