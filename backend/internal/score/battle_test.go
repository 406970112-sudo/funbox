package score

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

func testBattle(t *testing.T, n int) *battleRoom {
	t.Helper()
	r := &battleRoom{BattleState: BattleState{Title: "好友局", Limit: n, Cap: 10}}
	for i := 0; i < n; i++ {
		name := fmt.Sprintf("P%d", i)
		if err := r.add(name, name, ""); err != nil {
			t.Fatal(err)
		}
		r.Members[i].Ready = true
	}
	if err := r.deal(0); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestBattleDealingAndPublicViews(t *testing.T) {
	for n := 3; n <= 8; n++ {
		r := testBattle(t, n)
		used := map[int]bool{}
		for i, p := range r.Hand.Players {
			for _, card := range p.Cards {
				if card < 0 || card >= 52 || used[card] {
					t.Fatal("bad deck", card)
				}
				used[card] = true
			}
			r.Hand.Players[i].Seen = true
		}
		for i := range r.Members {
			v := r.view(i, 0)
			if len(v.Hand.Players[i].Cards) != 3 {
				t.Fatal("own cards missing")
			}
			raw, _ := json.Marshal(v)
			if strings.Count(string(raw), `"cards"`) != 1 || strings.Count(string(raw), `"kind"`) != 2 || strings.Contains(string(raw), "Actors") {
				t.Fatalf("exposed another hand: %s", raw)
			}
		}
	}
}

func TestBattleCounterclockwiseTurns(t *testing.T) {
	for n := 3; n <= 8; n++ {
		r := testBattle(t, n)
		h := r.Hand
		if h.Turn != 0 || h.Starter != 0 {
			t.Fatal("host should open the first hand")
		}
		if err := r.move(0, BattleCommand{Action: "fold"}, 100); err != nil {
			t.Fatal(err)
		}
		for seat := n - 1; seat > 0; seat-- {
			if h.Turn != seat || h.Round != 1 {
				t.Fatalf("%d players: expected seat %d in round 1, got seat %d in round %d", n, seat, h.Turn, h.Round)
			}
			if err := r.move(seat, BattleCommand{Action: "call"}, 200); err != nil {
				t.Fatal(err)
			}
		}
		if h.Turn != n-1 || h.Round != 2 {
			t.Fatalf("%d players: crossing the folded starter should start round 2 at seat %d", n, n-1)
		}
	}
}

func TestBattleLegacyHandChangesDirectionOnlyOnNextDeal(t *testing.T) {
	r := testBattle(t, 3)
	r.Counterclockwise = false // A hand persisted before the direction change.
	for _, seat := range []int{0, 1} {
		if err := r.move(seat, BattleCommand{Action: "fold"}, 100); err != nil {
			t.Fatal(err)
		}
	}
	if !slices.Equal(r.Hand.Winners, []int{2}) {
		t.Fatal("changed direction during the previous hand")
	}
	if err := r.deal(200); err != nil {
		t.Fatal(err)
	}
	if r.Hand.Turn != 1 {
		t.Fatal("seat 1 should open after seat 2 won")
	}
	if err := r.move(1, BattleCommand{Action: "call"}, 300); err != nil || r.Hand.Turn != 0 {
		t.Fatal("new deal must proceed counterclockwise", err)
	}
}

func TestBattleRematchSkipsDepartedSeatsCounterclockwise(t *testing.T) {
	r := testBattle(t, 5)
	for i := range r.Hand.Players {
		if i != 4 {
			r.Hand.Players[i].Out = "弃牌"
		}
	}
	r.finish(100, "其余玩家已出局")
	// The winner at seat 4 and their counterclockwise neighbor at seat 3 left.
	r.Members = slices.Delete(r.Members, 3, 5)
	if err := r.deal(200); err != nil {
		t.Fatal(err)
	}
	if r.Hand.Starter != 2 || r.Hand.Turn != 2 {
		t.Fatalf("expected seat 2 to open after seats 4 and 3 left, got seat %d", r.Hand.Turn)
	}
}

func TestBattleDirectCallRaiseDuelAndTimeout(t *testing.T) {
	r := testBattle(t, 3)
	h := r.Hand
	h.Players[0].Cards = []int{0, 16, 32}
	h.Players[2].Cards = []int{12, 25, 38}
	act := func(i int, a string, price float64, want error) {
		t.Helper()
		got := r.move(i, BattleCommand{Action: a, Price: price}, 100)
		if !errors.Is(got, want) {
			t.Fatalf("%s: got %v want %v", a, got, want)
		}
	}
	act(2, "call", 0, ErrNotYourTurn)
	act(0, "raise", 5.5, ErrInvalidInput)
	act(0, "raise", 5, nil)
	if h.Turn != 2 || h.Pot != 8 || !h.Players[0].Eligible {
		t.Fatal("blind raise must pass turn immediately")
	}
	act(2, "propose", 0, ErrInvalidState)
	act(2, "startDuel", 0, ErrInvalidState)
	act(2, "look", 0, nil)
	act(2, "raise", 11, ErrInvalidInput)
	act(2, "call", 1, nil)
	if h.Pot != 18 || h.Turn != 1 || h.Players[2].Eligible {
		t.Fatal("seen player must pay double")
	}
	act(1, "call", 5, nil)
	act(0, "startDuel", 0, nil)
	if !h.Choosing || h.Pot != 28 || h.Turn != 0 {
		t.Fatal("duel charge missing")
	}
	act(0, "call", 0, ErrInvalidState)
	target := 2
	if err := r.move(0, BattleCommand{Action: "compare", Target: &target}, 200); err != nil {
		t.Fatal(err)
	}
	if h.Turn != 2 || h.Pot != 28 || h.Players[0].Out == "" || h.Events[len(h.Events)-2].Target != 2 || h.Events[len(h.Events)-1].Kind != "duel" {
		t.Fatal("target's turn skipped, wrong notification or extra charge")
	}
	for i, want := range []BattleEvent{
		{Kind: "raise", Seat: 0, Amount: 5, Target: -1},
		{Kind: "look", Seat: 2, Target: -1},
		{Kind: "call", Seat: 2, Amount: 10, Target: -1},
		{Kind: "call", Seat: 1, Amount: 5, Target: -1},
		{Kind: "startDuel", Seat: 0, Amount: 5, Target: -1},
		{Kind: "challenge", Seat: 0, Target: 2},
		{Kind: "duel", Seat: 2, Target: 0},
	} {
		got := h.Events[i+1]
		if got.Kind != want.Kind || got.Seat != want.Seat || got.Target != want.Target || got.Amount != want.Amount {
			t.Fatalf("incorrect public event %d: %+v", i, got)
		}
	}
	deadline := h.Deadline
	act(2, "startDuel", 0, nil)
	if r.expire(deadline-1) || !r.expire(deadline) || h.Turn != 1 || h.Players[2].Out != "" || h.Pot != 38 {
		t.Fatal("paid player should only pass")
	}
	if !r.expire(deadline+turnMS) || h.Turn != -1 || !h.Players[2].Won || h.Players[1].Out != "超时弃牌" {
		t.Fatal("late player must fold")
	}
	if h.Events[9].At != deadline || h.Events[10].At != deadline+turnMS || h.Events[11].Kind != "pot" || h.Events[11].At != deadline+turnMS {
		t.Fatal("timeouts and the resulting payout must use the actual turn deadlines")
	}
	if h.Events[9].Kind != "choiceTimeout" || h.Events[9].Seat != 2 || h.Events[10].Kind != "timeout" || h.Events[10].Seat != 1 {
		t.Fatal("paid timeout and automatic fold must be distinguishable")
	}
}

func TestBattleConfirmDuel(t *testing.T) {
	for _, seen := range []bool{false, true} {
		r := testBattle(t, 4)
		h := r.Hand
		h.Turn = 1
		h.Players[1].Seen = seen
		h.Players[1].Cards = []int{12, 25, 38}
		h.Players[0].Cards = []int{0, 16, 32}
		h.Players[2].Out = "弃牌"
		h.Level = 2.5
		before := len(h.Events)
		target := 0
		cmd := BattleCommand{Action: "compare", Target: &target}
		if err := r.move(1, cmd, 100); !errors.Is(err, ErrInvalidState) {
			t.Fatal("round one", err)
		}
		h.Round = 2
		if err := r.move(1, BattleCommand{Action: "compare"}, 100); !errors.Is(err, ErrInvalidInput) {
			t.Fatal("missing target", err)
		}
		for _, bad := range []int{-1, 1, 2, 4} {
			if err := r.move(1, BattleCommand{Action: "compare", Target: &bad}, 100); err == nil {
				t.Fatal("accepted invalid target", bad)
			}
		}
		if h.Choosing || h.Pot != 4 || len(h.Events) != before || h.Turn != 1 {
			t.Fatal("invalid comparison changed the turn or charged points")
		}
		if err := r.move(1, cmd, 100); err != nil {
			t.Fatal(err)
		}
		cost := h.Level
		if seen {
			cost *= 2
		}
		if h.Choosing || h.Turn != 3 || h.Pot != 4+cost || h.Players[1].Paid != 1+cost || h.Players[1].Net != -1-cost || h.Players[0].Out != "比牌出局" {
			t.Fatalf("incorrect direct comparison: %+v", h)
		}
		events := h.Events[before:]
		if len(events) != 3 || events[0].Kind != "startDuel" || events[0].Amount != cost ||
			events[1].Kind != "challenge" || events[1].Target != 0 || events[2].Kind != "duel" {
			t.Fatalf("incorrect comparison events: %+v", events)
		}
		if err := r.move(1, cmd, 101); err == nil || h.Pot != 4+cost {
			t.Fatal("repeated confirmation charged points")
		}
	}
}

func TestBattleBonusWithoutWinning(t *testing.T) {
	r := testBattle(t, 5)
	h := r.Hand
	for i, cards := range [][]int{{12, 25, 38}, {0, 13, 26}, {1, 2, 3}, {14, 15, 16}, {17, 20, 32}} {
		h.Players[i].Cards = cards
	}
	for _, i := range []int{0, 4, 3, 2, 1} {
		if i == 3 {
			if err := r.move(i, BattleCommand{Action: "look"}, 0); err != nil {
				t.Fatal(err)
			}
		}
		if err := r.move(i, BattleCommand{Action: "call"}, 0); err != nil {
			t.Fatal(err)
		}
	}
	for _, i := range []int{0, 4, 3, 2, 1} {
		action := "fold"
		if i == 4 {
			action = "call"
		}
		if err := r.move(i, BattleCommand{Action: action}, 1); err != nil {
			t.Fatal(err)
		}
	}
	var sum float64
	for i, p := range h.Players {
		if p.Bonus != []float64{65, 15, -10, -35, -35}[i] || len(r.Records[0].Players[i].Cards) != 0 {
			t.Fatalf("wrong bonus or private hand in history: %v", p)
		}
		sum += p.Net
	}
	count := 0
	for _, e := range h.Events {
		if e.Kind == "bonus" && (e.Bonus != []string{"AAA", "豹子", "顺金"}[e.Seat] || e.Amount != []float64{80, 40, 20}[e.Seat]) {
			t.Fatalf("wrong bonus broadcast: %+v", e)
		}
		if e.Kind == "transfer" {
			count++
		}
	}
	if count != 12 || sum != 0 || !h.Players[4].Won {
		t.Fatalf("transfers %d net %g", count, sum)
	}
	s, err := BattleSummary(r.Records, 5, 2)
	if err != nil || s.Rows[0].Bonus != 65 || s.Rows[0].Amount != 315 {
		t.Fatal(s, err)
	}
}

func TestBattleNoAutomaticRevealAndDeclinedVote(t *testing.T) {
	r := testBattle(t, 3)
	for turn := 0; turn < 18; turn++ {
		if err := r.move(r.Hand.Turn, BattleCommand{Action: "call"}, 100); err != nil {
			t.Fatal(err)
		}
	}
	h := r.Hand
	if h.Round != 7 || h.Turn != 0 {
		t.Fatal("unexpected auto showdown")
	}
	if r.move(0, BattleCommand{Action: "propose"}, 200) != ErrInvalidState {
		t.Fatal("not at cap")
	}
	h.Level = 5
	if err := r.move(0, BattleCommand{Action: "propose"}, 200); err != nil {
		t.Fatal(err)
	}
	if err := r.move(2, BattleCommand{Action: "vote", Poll: h.Vote.ID}, 400); err != nil {
		t.Fatal(err)
	}
	if h.Deadline != 30300 || h.Vote != nil || h.Turn != 0 || !h.Proposed {
		t.Fatal("failed to resume after no")
	}
	if err := r.move(0, BattleCommand{Action: "call"}, 500); err != nil {
		t.Fatal(err)
	}
	if err := r.move(2, BattleCommand{Action: "propose"}, 600); err != nil {
		t.Fatal(err)
	}
	if !r.expire(30600) || h.Deadline != 60500 || h.Turn != 2 || h.Vote != nil {
		t.Fatal("poll timeout lost remaining time")
	}
}

func TestBattleConcurrentVotesAndRecovery(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	var room BattleView
	play := func(who string, cmd BattleCommand, want error) {
		t.Helper()
		cmd.Code = room.Code
		if cmd.RequestID == "" {
			cmd.RequestID = fmt.Sprint(cmd.Action, room.Version)
		}
		cmd.Version = room.Version
		got, _, err := s.Battle(ctx, who, cmd)
		if !errors.Is(err, want) {
			t.Fatalf("%s %s: got %v want %v", who, cmd.Action, err, want)
		}
		if err == nil {
			room = got
		}
	}
	play("A", BattleCommand{Action: "create", Title: "好友局", Name: "甲", AvatarURL: "/avatars/a.jpg", Password: "1234", Cap: 10, Limit: 8}, nil)
	invitation := room.Invite
	play("B", BattleCommand{Action: "join", Password: "4567", Name: "乙"}, ErrPasswordInvalid)
	play("A", BattleCommand{Action: "start"}, ErrInvalidState)
	others := []string{"B", "C", "D", "E", "F", "G", "H"}
	for _, actor := range others {
		play(actor, BattleCommand{Action: "join", Invite: invitation, Name: actor}, nil)
		play(actor, BattleCommand{Action: "ready", Yes: true}, nil)
	}
	play("I", BattleCommand{Action: "join", Invite: invitation}, ErrRoomFull)
	play("B", BattleCommand{Action: "start"}, ErrForbidden)
	seats := slices.Clone(room.Members)
	used := map[string]bool{}
	for _, seat := range seats {
		if seat.AvatarURL != "" {
			if seat.AvatarPreset != "" {
				t.Fatal("a player with an account photo got a random preset")
			}
			continue
		}
		if !slices.Contains(battleAvatarPresets, seat.AvatarPreset) || used[seat.AvatarPreset] {
			t.Fatalf("invalid fallback avatar: %+v", seats)
		}
		used[seat.AvatarPreset] = true
	}
	if seats[0].AvatarURL != "/avatars/a.jpg" || seats[1].AvatarURL != "" {
		t.Fatalf("unexpected profile avatars: %+v", seats)
	}
	play("A", BattleCommand{Action: "start"}, nil)
	debit := BattleCommand{Action: "raise", Price: 5, RequestID: "debit-1"}
	play("A", debit, nil)
	play("A", debit, nil)
	if room.Hand.Pot != 13 || room.Hand.Turn != 7 {
		t.Fatal("duplicate debit")
	}
	for i := len(others) - 1; i >= 0; i-- {
		play(others[i], BattleCommand{Action: "call"}, nil)
	}
	play("A", BattleCommand{Action: "propose"}, nil)
	parallel := func(action string, poll int64) {
		t.Helper()
		responses := make(chan error, len(others))
		cmd := BattleCommand{Action: action, Code: room.Code, Poll: poll, Version: room.Version, RequestID: action, Yes: true}
		for _, actor := range others {
			go func(who string) { _, _, e := s.Battle(ctx, who, cmd); responses <- e }(actor)
		}
		for range others {
			if e := <-responses; e != nil {
				t.Fatal(e)
			}
		}
		play("A", BattleCommand{Action: "sync"}, nil)
	}
	parallel("vote", room.Hand.Vote.ID)
	if len(room.Records) != 1 || room.Hand.Turn != -1 {
		t.Fatal("unanimous vote did not finish hand")
	}
	first := (room.Hand.Winners[0] + 7) % 8
	play("A", BattleCommand{Action: "rematch"}, nil)
	parallel("respond", room.Continue.ID)
	if room.Hand.Turn != first || room.Hand.Number != 2 || room.Continue != nil {
		t.Fatal("next hand order")
	}
	// Re-open the service over persisted state and let every deadline elapse.
	s = NewService(s.store, []byte("test-score-signing-key-with-enough-bytes"), battleLifetime)
	now = now.Add(4 * time.Minute)
	s.now = func() time.Time { return now }
	play("A", BattleCommand{Action: "call"}, ErrVersionConflict)
	play("A", BattleCommand{Action: "sync"}, nil)
	if len(room.Records) != 2 || !slices.Equal(room.Hand.Winners, []int{(first + 1) % 8}) {
		t.Fatal("missing deadline recovery")
	}
	play("B", BattleCommand{Action: "settle", Cents: 10}, ErrForbidden)
	play("A", BattleCommand{Action: "settle", Cents: 10}, nil)
	play("C", BattleCommand{Action: "sync"}, nil)
	if room.Final == nil || len(room.Final.Rows) != 8 || room.Hand != nil {
		t.Fatal("missing shared statement")
	}
	for _, row := range room.Final.Rows {
		if row.BattleSeat != seats[row.ID-1] {
			t.Fatalf("seat changed between entry and settlement: %+v", row)
		}
	}
	play("I", BattleCommand{Action: "join", Invite: invitation}, ErrRoomNotFound)
	now = now.Add(8 * 24 * time.Hour)
	play("A", BattleCommand{Action: "sync"}, ErrRoomNotFound)
}

func TestBattleAvatarFollowsMemberAcrossSeatChanges(t *testing.T) {
	left := BattleSeat{ID: 2, Avatar: 1, AvatarPreset: "panda"}
	active := BattleSeat{ID: 3, Avatar: 2, AvatarPreset: "cat"}
	r := battleRoom{BattleState: BattleState{
		Members: []BattleSeat{active},
		Records: []BattleHand{{Players: []BattlePlayer{{BattleSeat: left}, {BattleSeat: active}}}},
	}}
	if !r.setAvatar(0, "/avatars/new.jpg", "girl-bow") || r.setAvatar(0, "/avatars/new.jpg", "girl-bow") {
		t.Fatal("only a changed avatar should invalidate the room")
	}
	summary, err := BattleSummary(r.Records, 100, 123)
	if err != nil {
		t.Fatal(err)
	}
	if summary.Rows[0].BattleSeat != left || summary.Rows[1].BattleSeat != r.Members[0] ||
		summary.Rows[1].AvatarURL != "/avatars/new.jpg" || summary.Rows[1].AvatarPreset != "girl-bow" {
		t.Fatalf("avatar applied to wrong player in settlement: %+v", summary.Rows)
	}
}

func TestBattleLeaveDuringRematch(t *testing.T) {
	r := testBattle(t, 4)
	for r.Hand.Turn >= 0 {
		if err := r.move(r.Hand.Turn, BattleCommand{Action: "fold"}, 100); err != nil {
			t.Fatal(err)
		}
	}
	r.Version = 10
	if err := r.apply(0, BattleCommand{Action: "rematch", Version: 10}, 110); err != nil {
		t.Fatal(err)
	}
	r.Version++
	leave := BattleCommand{Action: "leave", Version: 11, Poll: r.Continue.ID}
	if err := r.apply(2, BattleCommand{Action: "respond", Poll: leave.Poll, Yes: true}, 120); err != nil {
		t.Fatal(err)
	}
	r.Version++
	for seat, cmd := range []BattleCommand{leave, {Action: "leave", Poll: 9, Version: 12}, leave, {Action: "leave", Version: 12}} {
		if err := r.apply(seat, cmd, 130); err == nil {
			t.Fatalf("invalid exit accepted for seat %d", seat)
		}
	}
	if err := r.apply(1, leave, 140); err != nil {
		t.Fatal(err)
	}
	r.Version++
	if !slices.Equal(r.Actors, []string{"P0", "P2", "P3"}) || len(r.Members) != 3 || r.Members[1].ID != 3 {
		t.Fatalf("wrong seats after exit: %v %v", r.Actors, r.Members)
	}
	if r.Hand != nil || r.Continue != nil || r.LobbyVersion != r.Version || !r.Members[0].Ready || r.Members[1].Ready || r.Members[2].Ready {
		t.Fatal("remaining players should be back in the lobby")
	}
	leave.Version = r.Version
	if err := r.apply(1, leave, 150); err == nil {
		t.Fatal("stale rematch exit removed a lobby member")
	}
	summary, err := BattleSummary(r.Records, 100, 160)
	if err != nil || len(summary.Rows) != 4 || summary.Rows[0].Name != "P1" {
		t.Fatalf("the winner's settlement was lost: %v %v", summary, err)
	}
}

func TestBattleHalfCentRounding(t *testing.T) {
	h := BattleHand{}
	for i, n := range []float64{-1.5, 3, -1.5} {
		h.Players = append(h.Players, BattlePlayer{BattleSeat: BattleSeat{ID: i + 1}, Net: n})
	}
	s, err := BattleSummary([]BattleHand{h}, 1, 0)
	if err != nil || !s.Rounded || s.Rows[1].Amount != -1 || s.Rows[2].Amount != -2 {
		t.Fatal(s, err)
	}
}
