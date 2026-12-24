package score

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestPointsHoldemStatementRetainsPersonalExit(t *testing.T) {
	h, _ := endedPointsHoldem(t)
	h.act("A", "rematch")
	h.act("B", "respond")
	decline := h.command("respond")
	decline.Yes = false
	left := h.run("C", decline)
	h.act("A", "sync")
	h.act(h.turn(), "fold")
	end := h.act("A", "settle")
	h.reject("D", h.command("statement"), ErrForbidden)
	own := h.act("A", "statement")
	if own.Final == nil || own.Statement == nil || own.MatchID != end.MatchID || !reflect.DeepEqual(own.Match, end.Match) {
		t.Fatalf("completed match missing from statement: %+v", own)
	}
	prior := h.act("C", "statement")
	if prior.MatchID != left.MatchID || !reflect.DeepEqual(prior.Match, left.Match) || prior.Completed != 1 || prior.Final != nil || prior.Statement != nil {
		t.Fatalf("later hands leaked through statement: %+v", prior)
	}
	history, err := h.s.ListGameHistory(h.ctx, "C", HistoryOptions{})
	if err != nil || history.Total != 1 {
		t.Fatal(history, err)
	}
	var d struct {
		PointsMatch     bool
		Exit            string
		Rank, Completed int
	}
	if err = json.Unmarshal(history.Matches[0].Details, &d); err != nil || !d.PointsMatch || d.Exit != "leave" || d.Completed != 1 || d.Rank != left.Match.Players[left.MatchID].ExitRank {
		t.Fatal("wrong personal history", d, err)
	}
}

func TestPointsBattleHistoryRanksAtExit(t *testing.T) {
	g, _, _ := endedPointsBattle(t)
	poll := g.send("u:A", BattleCommand{Action: "rematch", HandNo: 1}).Continue
	g.send("u:B", BattleCommand{Action: "respond", Poll: poll.ID, HandNo: 1, Yes: true})
	left := g.send("u:C", BattleCommand{Action: "respond", Poll: poll.ID, HandNo: 1})
	live := g.send("u:A", BattleCommand{Action: "sync"})
	g.send("u:"+live.Members[live.Hand.Turn].Name, BattleCommand{Action: "fold"})
	end := g.send("u:A", BattleCommand{Action: "settle", HandNo: 2})
	for user, view := range map[string]BattleView{"A": end, "C": left} {
		got := g.history(user).Matches[0].Details
		var d struct {
			PointsMatch bool
			Exit        string
			Completed   int
			Rows        []struct{ ID, Rank, Net int }
		}
		if err := json.Unmarshal(got, &d); err != nil {
			t.Fatal(err)
		}
		if !d.PointsMatch || d.Completed != view.Match.Completed || len(d.Rows) != 3 || d.Exit != view.Match.Players[view.MatchID].Exit {
			t.Fatal("wrong points history", string(got))
		}
		last := 0
		for _, row := range d.Rows {
			p := view.Match.Players[row.ID]
			rank := 1
			for _, other := range view.Match.Players {
				if other.Balance > p.Balance {
					rank++
				}
			}
			if row.Rank != rank || row.Rank < last || row.Net != p.Balance-p.Initial {
				t.Fatal("wrong rank or net", string(got))
			}
			last = row.Rank
		}
		for _, field := range []string{"balance", "reward", "spent", "initial", "charges", "avatar", "cards"} {
			if strings.Contains(string(got), field) {
				t.Fatal("private data", string(got))
			}
		}
	}
}
