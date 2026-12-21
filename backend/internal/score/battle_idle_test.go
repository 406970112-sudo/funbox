package score

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

func openBattleForHistory(t *testing.T) *waitTable {
	t.Helper()
	g := &waitTable{t: t, s: newTestService(t), now: time.Now()}
	g.s.now = func() time.Time { return g.now }
	v := g.send("u:host", BattleCommand{Action: "create", Title: "老友局", Name: "甲", Limit: 5, Cap: 10, Password: "1234", AvatarURL: "/avatars/private.jpg"})
	g.code, g.invite = v.Code, v.Invite
	for _, p := range []struct{ actor, name string }{{"u:second", "乙"}, {"u:third", "丙"}, {"g:guest", "丁"}} {
		g.send(p.actor, BattleCommand{Action: "join", Invite: g.invite, Name: p.name})
		g.send(p.actor, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("u:host", BattleCommand{Action: "start"})
	return g
}

func (g *waitTable) history(user string) GameHistory {
	g.t.Helper()
	h, err := g.s.ListGameHistory(context.Background(), user, HistoryOptions{})
	if err != nil {
		g.t.Fatal(err)
	}
	return h
}

func TestBattleIdleSweepSettlesOfflineAndKeepsAccountHistory(t *testing.T) {
	ctx := context.Background()
	g := openBattleForHistory(t)
	deadline := g.now.Add(10 * time.Minute)
	g.queue("u:watcher")
	cursor := int64(0)
	if _, _, err := g.s.SendBattleChat(ctx, "u:host", BattleCommand{Code: g.code, RequestID: "chat", Text: "下次再玩", ChatAfter: &cursor}); err != nil {
		t.Fatal(err)
	}
	// Nobody reconnects to advance the hand. The first three seats to act
	// time out, so 乙 wins the four antes even if the sweep is delayed.
	g.now = deadline.Add(4 * time.Second)
	for range 2 {
		if err := g.s.CloseIdleRooms(ctx); err != nil {
			t.Fatal(err)
		}
	}
	var results, messages int
	if err := g.s.store.db.QueryRow(`SELECT (SELECT count(*) FROM mini_game_results), (SELECT count(*) FROM battle_chat)`).Scan(&results, &messages); err != nil || results != 3 || messages != 0 {
		t.Fatalf("after two sweeps: results=%d messages=%d err=%v", results, messages, err)
	}
	got := g.send("u:host", BattleCommand{Action: "sync"})
	if got.Final == nil || got.Final.Cents != 100 || got.Final.SettledAt != deadline.UnixMilli() || got.Hand != nil || got.IdleUntil != 0 || got.Invite != "" || len(got.Records) != 1 {
		t.Fatalf("missing idle settlement: %+v", got)
	}
	if winner := got.Final.Rows[0]; winner.Name != "乙" || winner.Net != 3 || winner.Amount != 300 || len(got.Final.Transfers) != 3 {
		t.Fatalf("wrong amounts: %+v", got.Final)
	}
	g.send("u:host", BattleCommand{Action: "sync", Invite: g.invite}, ErrRoomNotFound)
	g.send("u:new", BattleCommand{Action: "join", Name: "戊", Password: "1234"}, ErrRoomNotFound)
	g.send("u:host", BattleCommand{Action: "settle", Cents: 500}, ErrInvalidState)
	if got := g.send("g:guest", BattleCommand{Action: "sync"}); got.Final == nil || got.Final.Cents != 100 {
		t.Fatal("seated guest lost the final statement")
	}
	g.now = deadline.Add(8 * 24 * time.Hour)
	g.send("u:host", BattleCommand{Action: "create", Title: "下一桌", Name: "甲", Limit: 3, Cap: 10, Password: "1234"})
	g.send("u:host", BattleCommand{Action: "sync"}, ErrRoomNotFound)
	h := g.history("second")
	if h.Total != 1 || h.Wins != 1 || len(h.Matches) != 1 || g.history("third").Losses != 1 || g.history("watcher").Total != 0 {
		t.Fatalf("wrong history after room cleanup: %+v", h)
	}
	m := h.Matches[0]
	if m.GameType != "three-card" || m.Opponent != "老友局" || m.Reason != "idle" || m.FinishedAt != deadline.UnixMilli() {
		t.Fatalf("wrong history metadata: %+v", m)
	}
	var details struct {
		MemberID, Completed, Cents int
		Rows                       []BattleTotal
		Transfers                  []Transfer
	}
	if err := json.Unmarshal(m.Details, &details); err != nil || details.MemberID != 2 || details.Completed != 1 || details.Cents != 100 || len(details.Rows) != 4 || details.Rows[0].Amount != 300 || len(details.Transfers) != 3 {
		t.Fatalf("history missing table details: %s, %v", m.Details, err)
	}
	for _, secret := range []string{"u:host", "g:guest", "private.jpg", "cards", g.invite, "下次再玩"} {
		if strings.Contains(string(m.Details), secret) {
			t.Fatalf("private table data in history: %s", m.Details)
		}
	}
}

func TestBattleIdleAtDeadlineBeforeSweep(t *testing.T) {
	for _, first := range []string{"sync", "history", "late settle"} {
		t.Run(first, func(t *testing.T) {
			g := openBattleForHistory(t)
			g.now = g.now.Add(9 * time.Minute)
			g.send("u:host", BattleCommand{Action: "sync"})
			g.send("u:host", BattleCommand{Action: "return"})
			g.send("u:second", BattleCommand{Action: "rename", Name: "老乙"})
			g.send("u:second", BattleCommand{Action: "leave"})
			g.send("u:host", BattleCommand{Action: "remove", MemberID: 3})
			g.now = g.now.Add(10*time.Minute - time.Millisecond)
			if v := g.send("u:host", BattleCommand{Action: "sync"}); v.Final != nil || g.history("second").Total != 0 {
				t.Fatal("settled early")
			}
			g.now = g.now.Add(time.Millisecond)
			switch first {
			case "sync":
				if v := g.send("u:host", BattleCommand{Action: "sync"}); v.Final == nil || v.Final.Rows[0].Name != "老乙" {
					t.Fatalf("missing renamed winner: %+v", v.Final)
				}
			case "history":
				if h := g.history("second"); h.Wins != 1 {
					t.Fatalf("missing history at deadline: %+v", h)
				}
			case "late settle":
				_, _, err := g.s.Battle(context.Background(), "u:host", BattleCommand{Action: "settle", Code: g.code, Version: g.version, Cents: 500, RequestID: "late"})
				if !errors.Is(err, ErrRoomNotFound) && !errors.Is(err, ErrInvalidState) {
					t.Fatalf("late settle: %v", err)
				}
			}
			if h := g.history("third"); h.Losses != 1 || g.history("second").Wins != 1 {
				t.Fatalf("missing former players: %+v", h)
			}
			v := g.send("u:host", BattleCommand{Action: "sync"})
			if v.Final == nil || v.Final.Cents != 100 || v.Final.SettledAt != g.now.UnixMilli() || v.Final.Rows[0].Name != "老乙" {
				t.Fatalf("wrong settlement: %+v", v.Final)
			}
		})
	}
}

func TestBattleManualSettlementKeepsRateAndRecordsOnce(t *testing.T) {
	g := openBattleForHistory(t)
	g.now = g.now.Add(2 * time.Minute)
	g.send("u:host", BattleCommand{Action: "sync"})
	cmd := BattleCommand{Action: "settle", RequestID: "manual", Cents: 25}
	g.send("u:host", cmd)
	g.send("u:host", cmd)
	g.now = g.now.Add(time.Hour)
	if err := g.s.CloseIdleRooms(context.Background()); err != nil {
		t.Fatal(err)
	}
	h := g.history("second")
	if h.Total != 1 || h.Wins != 1 || h.Matches[0].Reason != "manual" {
		t.Fatalf("manual result: %+v", h)
	}
	var d struct {
		Cents int
		Rows  []BattleTotal
	}
	if err := json.Unmarshal(h.Matches[0].Details, &d); err != nil || d.Cents != 25 || len(d.Rows) != 4 || d.Rows[0].Amount != 75 {
		t.Fatalf("manual rate lost: %+v, %v", d, err)
	}
}

func TestBattleIdleRetriesWholeSettlementAfterRestart(t *testing.T) {
	ctx := context.Background()
	g := openBattleForHistory(t)
	g.now = g.now.Add(10 * time.Minute)
	db := g.s.store.db
	// Fail after the winner's insert. Neither a partial result nor the
	// terminal room may survive, or a subsequent sweep cannot safely retry.
	if _, err := db.Exec(`CREATE TEMP TRIGGER fail_history BEFORE INSERT ON mini_game_results
		WHEN NEW.user_id='host' BEGIN SELECT RAISE(ABORT,'failed insert'); END`); err != nil {
		t.Fatal(err)
	}
	if err := g.s.CloseIdleRooms(ctx); err == nil || !strings.Contains(err.Error(), "failed insert") {
		t.Fatalf("wanted simulated history write failure, got %v", err)
	}
	var pending bool
	if err := db.QueryRow(`SELECT invitation IS NOT NULL AND NOT EXISTS(SELECT 1 FROM mini_game_results)
		FROM battle_rooms WHERE code=?`, g.code).Scan(&pending); err != nil || !pending {
		t.Fatalf("partially committed settlement: pending=%v err=%v", pending, err)
	}
	var file string
	if err := db.QueryRow("SELECT file FROM pragma_database_list WHERE name='main'").Scan(&file); err != nil {
		t.Fatal(err)
	}
	if err := g.s.store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := OpenStore(file)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	g.s = NewService(store, []byte("test-score-signing-key-with-enough-bytes"), battleLifetime)
	g.s.now = func() time.Time { return g.now }
	deadline := g.now.UnixMilli()
	g.now = g.now.Add(8 * 24 * time.Hour)
	// The first new room after downtime also runs the retention cleanup.
	g.send("u:host", BattleCommand{Action: "create", Title: "新桌", Name: "甲", Limit: 3, Cap: 10, Password: "1234"})
	for _, user := range []string{"host", "second", "third"} {
		if h := g.history(user); h.Total != 1 || h.Matches[0].FinishedAt != deadline {
			t.Fatalf("lost or duplicated result after restart for %s: %+v", user, h)
		}
	}
}

func TestBattleIdleSumsAllHandsWithoutStartingPendingRematch(t *testing.T) {
	g := openBattleForHistory(t)
	g.now = g.now.Add(2 * time.Minute)
	g.send("u:host", BattleCommand{Action: "sync"})
	poll := g.send("u:host", BattleCommand{Action: "rematch"}).Continue.ID
	for _, actor := range []string{"u:second", "u:third", "g:guest"} {
		g.send(actor, BattleCommand{Action: "respond", Poll: poll, Yes: true})
	}
	for _, actor := range []string{"u:host", "g:guest", "u:third"} {
		g.send(actor, BattleCommand{Action: "fold"})
	}
	g.send("u:host", BattleCommand{Action: "rematch"})
	g.now = g.now.Add(10 * time.Minute)
	if err := g.s.CloseIdleRooms(context.Background()); err != nil {
		t.Fatal(err)
	}
	v := g.send("u:host", BattleCommand{Action: "sync"})
	if v.Continue != nil || v.Hand != nil || len(v.Records) != 2 || v.Final == nil || v.Final.Excluded != 0 {
		t.Fatalf("unexpected extra hand: %+v", v)
	}
	if winner := v.Final.Rows[0]; winner.Name != "乙" || winner.Count != 2 || winner.Net != 6 || winner.Amount != 600 {
		t.Fatalf("wrong combined result: %+v", winner)
	}
	if h := g.history("second"); h.Total != 1 || h.Wins != 1 {
		t.Fatalf("expected a single match per table: %+v", h)
	}
}
