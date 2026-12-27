package score

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestSharedGamesSignedPerspectives(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	const a, b = "account-a", "account-b"
	var v GomokuView
	send := func(actor string, c GomokuCommand) {
		t.Helper()
		c.Version = v.Version
		c.Code = v.Code
		var e error
		v, _, e = s.Gomoku(ctx, "u:"+actor, c)
		if e != nil {
			t.Fatal(e)
		}
	}
	send(a, GomokuCommand{Action: "create", First: "host", Seconds: 30, Title: "棋局", Name: "北", RequestID: "first", Password: "123456"})
	send(b, GomokuCommand{Action: "join", Name: "南", Password: "123456"})
	send(a, GomokuCommand{Action: "start"})
	send(a, GomokuCommand{Action: "resign"})
	mine, e := s.SharedGames(ctx, a, b)
	if e != nil || len(mine) != 1 || mine[0].Outcome != "loss" || mine[0].Opponent != "南" {
		t.Fatal(mine, e)
	}
	other, e := s.SharedGames(ctx, b, a)
	if e != nil || len(other) != 1 || other[0].Outcome != "win" || other[0].Opponent != "北" || mine[0].ID == other[0].ID {
		t.Fatal(other, e)
	}
	raw, _ := json.Marshal(mine)
	if strings.Contains(string(raw), "account-") || strings.Contains(string(raw), "peer_result_id") {
		t.Fatalf("private data leaked %s", raw)
	}
	// Deliberately duplicate names, outcome and timestamps. Unlinked legacy
	// results cannot appear in a pair's history.
	if _, e = s.store.db.Exec(`INSERT INTO mini_game_results(user_id,finished_at,outcome,opponent,game_type,reason,duration_ms,details)
 SELECT 'unrelated',finished_at,outcome,opponent,game_type,reason,duration_ms,details FROM mini_game_results`); e != nil {
		t.Fatal(e)
	}
	none, e := s.SharedGames(ctx, a, "unrelated")
	if e != nil || len(none) != 0 {
		t.Fatal(none, e)
	}
	if _, e = s.SharedGames(ctx, a, a); e != ErrInvalidInput {
		t.Fatal(e)
	}
}

func TestSharedGamesBattleReplacementAndGuests(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	// A and D share a settlement but never sat at the table simultaneously.
	r := testBattle(t, 5)
	r.Actors = []string{"u:A", "u:B", "u:C", "u:D", "g:device"}
	hand := func(ids ...int) BattleHand {
		h := BattleHand{}
		for _, i := range ids {
			h.Players = append(h.Players, BattlePlayer{BattleSeat: r.Members[i]})
		}
		return h
	}
	r.Records = []BattleHand{hand(0, 1, 2, 4), hand(0, 1, 2), hand(1, 2, 3)}
	var e error
	r.Final, e = BattleSummary(r.Records, 1, 1000)
	if e != nil {
		t.Fatal(e)
	}
	tx, e := s.store.db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	if e = r.saveHistory(ctx, tx); e != nil {
		t.Fatal(e)
	}
	if e = tx.Commit(); e != nil {
		t.Fatal(e)
	}
	for _, tc := range []struct {
		actor, peer string
		n           int
	}{{"A", "D", 0}, {"A", "B", 1}, {"A", "device", 0}, {"C", "D", 1}, {"D", "B", 1}, {"D", "A", 0}} {
		got, e := s.SharedGames(ctx, tc.actor, tc.peer)
		if e != nil || len(got) != tc.n {
			t.Fatalf("pair %#v got %v %v", tc, got, e)
		}
	}
}

func TestSharedGamesHoldemSettlement(t *testing.T) {
	h := newHoldemTestTable(t, 2, 2, 30)
	h.act("A", "start")
	h.act(h.turn(), "fold")
	before, e := h.s.SharedGames(h.ctx, "A", "B")
	if e != nil || len(before) != 0 {
		t.Fatal(before, e)
	}
	h.act("A", "settle")
	h.count("mini_game_peers", 2)
	got, e := h.s.SharedGames(h.ctx, "A", "B")
	if e != nil || len(got) != 1 || got[0].GameType != "holdem" {
		t.Fatal(got, e)
	}
	var expected int64
	if e = h.s.store.db.QueryRow("SELECT game_result_id FROM holdem_result_refs WHERE actor='u:A'").Scan(&expected); e != nil || expected != got[0].ID {
		t.Fatal(expected, e)
	}
}
func TestSharedGamesLimit(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	tx, e := s.store.db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	for i := 1; i <= 23; i++ {
		m := GameResult{GameType: "xiangqi", FinishedAt: int64(i), Outcome: "draw", Details: json.RawMessage("{}")}
		a, e := saveGameResult(ctx, tx, "A", m)
		if e != nil {
			t.Fatal(e)
		}
		b, e := saveGameResult(ctx, tx, "B", m)
		if e != nil {
			t.Fatal(e)
		}
		if e = linkGameResults(ctx, tx, a, b); e != nil {
			t.Fatal(e)
		}
	}
	if e = tx.Commit(); e != nil {
		t.Fatal(e)
	}
	got, e := s.SharedGames(ctx, "A", "B")
	if e != nil || len(got) != 20 || got[0].FinishedAt != 23 || got[19].FinishedAt != 4 {
		t.Fatal(got, e)
	}
}
