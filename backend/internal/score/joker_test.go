package score

import (
	"bytes"
	"errors"
	"fmt"
	"slices"
	"testing"
)

// Golden decisions and running totals from packages/three-card/joker/engine.js.
// Includes the high bits of a JS-safe seed, a redraw, two shops, reordering,
// a replacement at index zero, all four lights and the last possible play.
func TestJokerClientReplay(t *testing.T) {
	s := jokerRun{seed: 1234567890123401, partners: slices.Clone(jokerPartners[:2])}
	s.deal()
	zero, two := 0, 2
	for i, step := range []struct {
		m            JokerMove
		total, coins int
		phase        string
	}{
		{JokerMove{Kind: "swap", IDs: []string{"C2"}}, 0, 0, "play"},
		{JokerMove{Kind: "play", IDs: []string{"DQ", "H10", "S10", "C8"}}, 170, 0, "play"},
		{JokerMove{Kind: "play", IDs: []string{"S7", "HK", "H7", "SK"}}, 314, 6, "shop"},
		{JokerMove{Kind: "refresh"}, 314, 5, "shop"},
		{JokerMove{Kind: "buy", ID: "rocket"}, 314, 2, "shop"},
		{JokerMove{Kind: "move", From: &two, To: &zero}, 314, 2, "shop"},
		{JokerMove{Kind: "next"}, 314, 2, "play"},
		{JokerMove{Kind: "play", IDs: []string{"DA", "HK", "CJ", "SQ", "H10"}}, 548, 2, "play"},
		{JokerMove{Kind: "play", IDs: []string{"HJ", "S3", "SJ", "D3"}}, 680, 2, "play"},
		{JokerMove{Kind: "play", IDs: []string{"S7", "C6", "H6", "H7"}}, 812, 7, "shop"},
		{JokerMove{Kind: "buy", ID: "flower", Replace: &zero}, 812, 3, "shop"},
		{JokerMove{Kind: "next"}, 812, 3, "play"},
		{JokerMove{Kind: "play", IDs: []string{"H8", "C8", "D4", "S4"}}, 1063, 3, "play"},
		{JokerMove{Kind: "play", IDs: []string{"HQ", "HJ", "SJ", "DQ"}}, 1258, 3, "play"},
		{JokerMove{Kind: "play", IDs: []string{"HK"}}, 1320, 3, "play"},
		{JokerMove{Kind: "play", IDs: []string{"SA"}}, 1383, 3, "won"},
	} {
		if err := s.apply(step.m); err != nil || s.Total != step.total || s.coins != step.coins || s.Phase != step.phase {
			t.Fatalf("step %d: %+v %v", i, s, err)
		}
		if i == 2 && !slices.Equal(s.offers, []string{"magpie", "flower", "crown"}) {
			t.Fatal(s.offers)
		}
		if i == 4 && s.apply(JokerMove{Kind: "buy", ID: "moon", Replace: &zero}) == nil {
			t.Fatal("purchased partner without sufficient coins")
		}
	}
	if s.Best != 251 || s.Act != 3 || s.apply(JokerMove{Kind: "next"}) == nil {
		t.Fatal(s)
	}
}

func TestJokerPointsRoom(t *testing.T) {
	h, a := matchFixture(t)
	var v BattleView
	n := 0
	cmd := func(action string) BattleCommand {
		n++
		return BattleCommand{JokerGame: true, Action: action, RequestID: fmt.Sprintf("jk-%d", n), Code: v.Code, Version: v.Version, Yes: true, PointsMatch: true}
	}
	run := func(actor string, c BattleCommand, want error) {
		t.Helper()
		c.Name = actor
		next, _, err := h.s.Battle(h.ctx, actor, c)
		if !errors.Is(err, want) {
			t.Fatalf("%s %+v: got %v, want %v", actor, c, err, want)
		}
		if err == nil {
			v = next
		}
	}
	create := cmd("create")
	create.Title, create.Password, create.Limit = "好友场", "0123", 5
	run("u:A", create, ErrInvalidInput)
	create.Limit = 4
	run("g:a", create, ErrUnauthorized)
	run("u:A", create, nil)
	if v.Joker.Phase != "waiting" || v.Joker.Seed != 0 {
		t.Fatal(v.Joker)
	}
	invite := v.Invite
	preview, _, err := h.s.Battle(h.ctx, "g:b", BattleCommand{Action: "sync", Invite: invite, JokerGame: true})
	if err != nil || !preview.MatchPreview || preview.Joker != nil || len(preview.Members) != 0 {
		t.Fatal(preview, err)
	}
	join := cmd("join")
	join.Invite = invite
	run("g:b", join, ErrUnauthorized)
	run("u:D", join, ErrMatchLow)
	run("u:B", join, nil)
	matchWallet(t, h, a, "B", 0, 20)
	run("u:A", cmd("start"), ErrInvalidState)
	remove := cmd("remove")
	remove.MemberID = v.Members[1].ID
	run("u:A", remove, nil)
	matchWallet(t, h, a, "B", 20, 0)
	join.RequestID = "again"
	run("u:B", join, ErrRejoinApproval)
	allow := cmd("allowRejoin")
	allow.MemberID = remove.MemberID
	run("u:A", allow, nil)
	for _, actor := range []string{"u:B", "u:C"} {
		run(actor, join, nil)
		run(actor, cmd("ready"), nil)
	}
	staleLeave := cmd("leave")
	run("u:B", cmd("start"), ErrForbidden)
	run("u:A", cmd("start"), nil)
	seed := v.Joker.Seed
	if seed <= 0 || seed >= 1<<52 || v.Invite != "" || v.Joker.Phase != "playing" || v.Joker.Players[1].ID != remove.MemberID {
		t.Fatal(v.Joker)
	}
	funds, err := battleFunds(&battleRoom{BattleState: v.BattleState, Joker: &jokerDeal{}}, 1)
	if err != nil || funds.available() != 10 {
		t.Fatal(funds, err)
	}
	run("u:C", staleLeave, ErrVersionConflict)
	run("u:A", cmd("close"), ErrInvalidState)
	run("u:A", cmd("settle"), ErrInvalidInput)
	run("u:A", cmd("remove"), ErrInvalidState)
	run("u:D", join, ErrMatchStarted)
	s := jokerRun{seed: seed}
	s.deal()
	card := func(i int) string { c := s.hand[i]; return "SHCD"[c/13:c/13+1] + jokerRanks[c%13] }
	move := func(seq int, ids ...string) BattleCommand {
		c := cmd("move")
		c.JokerMove = &JokerMove{Kind: "play", IDs: ids, Seed: seed, Seq: seq}
		return c
	}
	run("u:D", move(1, card(0)), ErrForbidden)
	run("u:A", move(1, card(0), card(0)), ErrInvalidInput)
	run("u:A", move(1, "unknown"), ErrInvalidInput)
	run("u:A", move(2, card(0)), ErrVersionConflict)
	bad := move(1, card(0))
	bad.JokerMove.Seed++
	run("u:A", bad, ErrVersionConflict)
	first, parallel := move(1, card(0)), move(1, card(1))
	run("u:A", first, nil)
	version := v.Version
	run("u:A", first, nil)
	if v.Version != version || len(v.Joker.Moves) != 1 {
		t.Fatal("retry consumed a play")
	}
	run("u:A", move(1, card(0)), ErrVersionConflict)
	run("u:A", move(2, card(0)), ErrInvalidInput)
	run("u:B", cmd("sync"), nil)
	if len(v.Joker.Moves) != 0 || v.Joker.Players[0].Total <= 0 {
		t.Fatal("leaked private moves or missing public score", v.Joker)
	}
	run("u:B", parallel, nil)
	run("u:B", cmd("leave"), nil)
	if v.ChatEnabled || v.Joker.Players[1].Phase != "left" || v.Joker.Players[1].Total != 0 {
		t.Fatal(v.Joker)
	}
	if _, err := h.s.BattleVoiceSeat(h.ctx, "u:B", v.Code); err == nil {
		t.Fatal("left player still has voice access")
	}
	run("u:B", move(2, card(0)), ErrInvalidState)
	for i := 1; i < 4; i++ {
		run("u:A", move(i+1, card(i)), nil)
	}
	if v.Joker.Players[0].Phase != "lost" || len(v.Joker.Moves) != 4 || v.Match.Done {
		t.Fatal(v.Joker)
	}
	run("u:A", move(5, card(4)), ErrInvalidState)
	matchWallet(t, h, a, "B", 0, 20)
	h.now += roomIdleTimeout.Milliseconds()
	run("u:A", cmd("sync"), nil)
	if v.Joker.Phase != "finished" || v.Joker.Players[2].Phase != "left" || v.Final.Reason != "idle" || !v.Match.Done || v.Joker.Players[0].Delta != 20 {
		t.Fatal(v)
	}
	run("u:B", cmd("sync"), nil)
	if len(v.Joker.Moves) != 1 || v.Joker.Players[1].Delta != -10 {
		t.Fatal(v.Joker)
	}
	for user, want := range map[string]int{"A": 40, "B": 10, "C": 10} {
		matchWallet(t, h, a, user, want, 0)
		history, err := h.s.ListGameHistory(h.ctx, user, HistoryOptions{})
		if err != nil || history.Total != 1 || history.Matches[0].GameType != "joker" || bytes.Contains(history.Matches[0].Details, []byte("moves")) || (history.Wins == 1) != (user == "A") {
			t.Fatalf("%s %+v: %v", user, history, err)
		}
	}
}

func TestJokerTieAndNoFinisher(t *testing.T) {
	for _, phase := range []string{"play", "lost"} {
		r := battleRoom{Joker: &jokerDeal{Seed: 1}, BattleState: BattleState{Match: newPointsMatch()}}
		for i := 1; i <= 3; i++ {
			p := BattleSeat{ID: i}
			r.Members = append(r.Members, p)
			r.Match.Players[i] = &MatchPlayer{BattleSeat: p, Balance: 10}
			r.Joker.Players = append(r.Joker.Players, JokerPlayer{ID: i, Total: 150, Phase: phase})
		}
		r.Joker.Players[2].Phase = "play"
		if err := r.finishJoker(1, "idle"); err != nil {
			t.Fatal(err)
		}
		for _, p := range r.Joker.Players {
			if p.Delta != 0 || r.Match.stack(p.ID) != 10 || p.active() {
				t.Fatal(phase, p)
			}
		}
	}
}
