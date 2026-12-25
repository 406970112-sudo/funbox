package score

import (
	"reflect"
	"slices"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
)

func endedPointsBattle(t *testing.T) (*waitTable, *holdemTestTable, *miniadmin.Store) {
	t.Helper()
	h, a := matchFixture(t)
	g := &waitTable{t: t, s: h.s}
	v := g.send("u:A", BattleCommand{Action: "create", Name: "A", Title: "续局", Limit: 4, Cap: 10, PointsMatch: true, Password: "1234"})
	g.code, g.invite = v.Code, v.Invite
	for _, name := range []string{"B", "C"} {
		g.send("u:"+name, BattleCommand{Action: "join", Invite: g.invite, Name: name, PointsMatch: true})
		g.send("u:"+name, BattleCommand{Action: "ready", Yes: true})
	}
	g.send("u:A", BattleCommand{Action: "start"})
	g.send("u:A", BattleCommand{Action: "fold"})
	g.send("u:C", BattleCommand{Action: "fold"})
	return g, h, a
}

func endedPointsHoldem(t *testing.T) (*holdemTestTable, *miniadmin.Store) {
	t.Helper()
	h, a := matchFixture(t)
	c := h.command("create")
	c.Title, c.Name, c.Password, c.Limit, c.Cap, c.BigBlind, c.TurnSeconds, c.PointsMatch = "续局", "A", "0012", 4, 30, 2, 30, true
	h.invite = h.run("A", c).Invite
	for _, name := range []string{"B", "C"} {
		c = h.command("join")
		c.Code, c.RoomID, c.Invite, c.Name, c.PointsMatch = "", "", h.invite, name, true
		h.run(name, c)
		h.act(name, "ready")
	}
	h.act("A", "start")
	h.act(h.turn(), "fold")
	h.act(h.turn(), "fold")
	return h, a
}

func TestPointsBattleRematchCancellationAndDecline(t *testing.T) {
	g, h, a := endedPointsBattle(t)
	invite := BattleCommand{Action: "rematch", HandNo: 1}
	g.send("u:B", invite, ErrForbidden)
	g.send("u:A", BattleCommand{Action: "rematch", HandNo: 2}, ErrVersionConflict)
	poll := g.send("u:A", invite).Continue
	if poll == nil || !slices.Equal(poll.Yes, []int{0}) || poll.No != -1 || poll.Deadline != h.now+30000 {
		t.Fatal(poll)
	}
	yes := BattleCommand{Action: "respond", Poll: poll.ID, HandNo: 1, Yes: true}
	g.send("u:C", yes)
	g.send("u:C", yes, ErrVersionConflict)
	cancel := BattleCommand{Action: "cancelRematch", Poll: poll.ID, HandNo: 1}
	g.send("u:B", cancel, ErrForbidden)
	g.send("u:A", BattleCommand{Action: "settle", HandNo: 1}, ErrInvalidState)
	h.now = poll.Deadline - 1
	v := g.send("u:A", cancel)
	if v.Continue != nil || v.Match.active() != 3 || v.Hand.Number != 1 || v.Hand.Turn >= 0 {
		t.Fatal(v)
	}
	h.now++
	g.send("u:B", BattleCommand{Action: "next"}, ErrInvalidState)
	poll = g.send("u:A", invite).Continue
	g.send("u:B", yes, ErrVersionConflict)
	g.send("u:A", cancel, ErrVersionConflict)
	yes.Poll, yes.Version = poll.ID, g.version
	g.send("u:B", yes)
	no := yes
	no.Yes, no.RequestID = false, "decline"
	v = g.send("u:C", no)
	checkExit(t, v.Match, v.MatchID, "leave")
	if v.Left || v.Hand != nil || v.Continue != nil || v.ChatEnabled || len(v.Records) != 1 {
		t.Fatal(v)
	}
	matchWallet(t, h, a, "C", 19, 0)
	again := g.send("u:C", no)
	if !reflect.DeepEqual(again.Match, v.Match) {
		t.Fatal("replay lost the exit statement")
	}
	next := g.send("u:A", BattleCommand{Action: "sync"})
	if next.Hand.Number != 2 || next.Hand.Pot != 2 || len(next.Members) != 2 || next.Continue != nil {
		t.Fatal(next)
	}
	g.send("u:B", yes, ErrVersionConflict)
	g.send("u:"+next.Members[next.Hand.Turn].Name, BattleCommand{Action: "fold"})
	g.send("u:B", BattleCommand{Action: "settle", HandNo: 2}, ErrForbidden)
	end := g.send("u:A", BattleCommand{Action: "settle", HandNo: 2})
	if !end.Match.Done || end.Final == nil || len(end.Final.Rows) != 3 || end.Final.Cents != 0 || end.Final.Excluded != 0 {
		t.Fatal(end)
	}
	again = g.send("u:C", BattleCommand{Action: "sync"})
	if !reflect.DeepEqual(again.Match, v.Match) || !reflect.DeepEqual(again.Records, v.Records) {
		t.Fatal("later hands changed the exit statement")
	}
	h.count("mini_match_holds", 0)
	h.count("mini_game_results", 3)
}

// The deadline worker can run before any player reconnects. Never count an
// unconfirmed seat as a forfeit or deal another hand after the switch.
func TestClosedEntryCancelsPendingRematchOnSweep(t *testing.T) {
	settings := miniadmin.FeatureSettings{Audience: "all", VisiblePlacements: []string{"home"}}
	t.Run("three-card", func(t *testing.T) {
		g, h, admin := endedPointsBattle(t)
		// Polls issued by a previous server have no originating placement.
		p := g.send("u:A", BattleCommand{Action: "rematch", HandNo: 1}).Continue
		g.send("u:B", BattleCommand{Action: "respond", HandNo: 1, Poll: p.ID, Yes: true})
		if _, err := admin.UpdateFeature(h.ctx, "three-card", "owner", 0, settings); err != nil {
			t.Fatal(err)
		}
		h.now = p.Deadline
		if err := h.s.CloseIdleRooms(h.ctx); err != nil {
			t.Fatal(err)
		}
		v := g.send("u:A", BattleCommand{Action: "sync", FinishOnly: true})
		if v.Continue != nil || v.Hand == nil || v.Hand.Number != 1 || v.Match.active() != 3 {
			t.Fatal("switch did not preserve the finished hand and all three players")
		}
		g.send("u:A", BattleCommand{Action: "settle", HandNo: 1, FinishOnly: true})
		h.count("mini_match_holds", 0)
	})
	t.Run("holdem", func(t *testing.T) {
		h, admin := endedPointsHoldem(t)
		open := settings
		open.Enabled = true
		f, err := admin.UpdateFeature(h.ctx, "holdem", "owner", 0, open)
		if err != nil {
			t.Fatal(err)
		}
		invite := h.command("rematch")
		invite.Placement = "home"
		p := h.run("A", invite).Rematch
		h.act("B", "respond")
		if _, err = admin.UpdateFeature(h.ctx, "holdem", "owner", f.Revision, settings); err != nil {
			t.Fatal(err)
		}
		h.now = p.Deadline
		if _, err = h.s.SweepHoldem(h.ctx); err != nil {
			t.Fatal(err)
		}
		v := h.act("A", "sync")
		if v.Rematch != nil || v.Phase != "handEnd" || v.Completed != 1 || v.Match.active() != 3 {
			t.Fatal("switch did not preserve the finished hand and all three players")
		}
		h.act("A", "settle")
		h.count("mini_match_holds", 0)
	})
}

func checkExit(t *testing.T, m *PointsMatch, id int, why string) {
	t.Helper()
	if m == nil || m.Players[id] == nil {
		t.Fatal("missing exit statement")
	}
	p := m.Players[id]
	rank := 1
	for _, other := range m.Players {
		if other.Balance > p.Balance {
			rank++
		}
	}
	if !p.Settled || p.Exit != why || p.ExitHand != 1 || m.Completed != 1 || p.ExitRank != rank {
		t.Fatalf("wrong exit statement: %+v", p)
	}
}

func TestPointsBattleRematchTimeout(t *testing.T) {
	for _, mode := range []string{"sync", "sweep", "alone"} {
		t.Run(mode, func(t *testing.T) {
			g, h, a := endedPointsBattle(t)
			poll := g.send("u:A", BattleCommand{Action: "rematch", HandNo: 1}).Continue
			yes := BattleCommand{Action: "respond", HandNo: 1, Poll: poll.ID, Yes: true}
			if mode != "alone" {
				g.send("u:C", yes)
			}
			h.now = poll.Deadline - 1
			if err := g.s.CloseIdleRooms(h.ctx); err != nil {
				t.Fatal(err)
			}
			matchWallet(t, h, a, "B", 0, 20)
			h.now += 2
			g.s = NewService(h.s.store, []byte("test-score-signing-key-with-enough-bytes"), battleLifetime)
			g.s.now = func() time.Time { return time.UnixMilli(h.now) }
			if mode != "sync" {
				for range 2 {
					if err := g.s.CloseIdleRooms(h.ctx); err != nil {
						t.Fatal(err)
					}
				}
				matchWallet(t, h, a, "B", 22, 0)
			}
			v := g.send("u:B", BattleCommand{Action: "sync"})
			checkExit(t, v.Match, v.MatchID, "timeout")
			if v.Left || v.Hand != nil || v.Continue != nil || v.ChatEnabled || len(v.Records) != 1 || v.Match.Players[v.MatchID].Balance != 22 {
				t.Fatal(v)
			}
			for _, p := range v.Records[0].Players {
				if len(p.Cards) != 0 {
					t.Fatal("private cards in the exit history")
				}
			}
			v = g.send("u:A", BattleCommand{Action: "sync"})
			if mode == "alone" {
				if v.Final == nil || !v.Match.Done || v.Final.SettledAt != poll.Deadline || len(v.Records) != 1 {
					t.Fatal(v)
				}
				h.count("mini_match_holds", 0)
				return
			}
			g.send("u:B", BattleCommand{Action: "join", Invite: g.invite, PointsMatch: true}, ErrMatchStarted)
			if v.Hand.Number != 2 || v.Hand.Deadline != poll.Deadline+30000 || len(v.Members) != 2 || v.Members[1].Name != "C" || v.Hand.Pot != 2 {
				t.Fatal(v)
			}
			h.count("mini_match_holds", 2)
			g.send("u:"+v.Members[v.Hand.Turn].Name, BattleCommand{Action: "fold"})
			poll = g.send("u:A", BattleCommand{Action: "rematch", HandNo: 2}).Continue
			g.send("u:C", yes, ErrVersionConflict)
			yes.Poll = poll.ID
			g.send("u:C", yes, ErrVersionConflict)
			yes.HandNo = 2
			if v = g.send("u:C", yes); v.Hand.Number != 3 || len(v.Members) != 2 {
				t.Fatal(v)
			}
		})
	}
}

func TestPointsHoldemRematchCancellationAndDecline(t *testing.T) {
	h, a := endedPointsHoldem(t)
	h.reject("C", h.command("rematch"), ErrForbidden)
	bad := h.command("rematch")
	bad.HandNo = 2
	h.reject("A", bad, ErrVersionConflict)
	v := h.act("A", "rematch")
	if v.Phase != "rematch" || v.Rematch == nil || !slices.Equal(v.Rematch.Yes, []int{v.MatchID}) || v.Rematch.Deadline != h.now+30000 {
		t.Fatal(v)
	}
	old := h.command("respond")
	h.act("B", "respond")
	h.reject("B", h.command("respond"), ErrVersionConflict)
	h.reject("B", h.command("cancelRematch"), ErrForbidden)
	h.reject("A", h.command("settle"), ErrInvalidState)
	h.now = v.Rematch.Deadline - 1
	v = h.act("A", "cancelRematch")
	if v.Phase != "handEnd" || v.Rematch != nil || v.Match.active() != 3 {
		t.Fatal(v)
	}
	h.now++
	h.act("A", "rematch")
	h.reject("B", old, ErrVersionConflict)
	decline := h.command("respond")
	decline.Yes = false
	h.act("B", "respond")
	v = h.run("C", decline)
	checkExit(t, v.Match, v.MatchID, "leave")
	if v.Hand != nil || v.Rematch != nil || v.Left || v.Phase != "settled" || v.ChatEnabled {
		t.Fatal(v)
	}
	matchWallet(t, h, a, "C", v.Match.stack(v.MatchID), 0)
	live := h.act("A", "sync")
	if live.Hand.Number != 2 || len(live.Members) != 2 || live.Hand.Pot != 3 {
		t.Fatal(live)
	}
	h.act(h.turn(), "fold")
	h.reject("B", h.command("settle"), ErrForbidden)
	final := h.act("A", "settle")
	if !final.Match.Done || final.Final == nil || len(final.Final.Rows) != 3 || final.Final.Excluded != 0 {
		t.Fatal(final)
	}
	if again := h.run("C", decline); !again.Replayed || !reflect.DeepEqual(again.Match, v.Match) {
		t.Fatal("exit statement changed on replay")
	}
	h.count("mini_match_holds", 0)
	h.count("mini_game_results", 3)
}

func TestPointsHoldemRematchTimeout(t *testing.T) {
	for _, mode := range []string{"reply", "sweep", "alone"} {
		t.Run(mode, func(t *testing.T) {
			h, a := endedPointsHoldem(t)
			v := h.act("A", "rematch")
			late := h.command("respond")
			if mode != "alone" {
				h.act("C", "respond")
			}
			h.now = v.Rematch.Deadline
			if mode == "reply" {
				h.reject("B", late, ErrVersionConflict)
			} else if updates, err := h.s.SweepHoldem(h.ctx); err != nil || len(updates) != 1 || !slices.Contains(updates[0].Targets, "u:B") {
				t.Fatal(updates, err)
			}
			matchWallet(t, h, a, "B", v.Match.stack(2), 0)
			gone := h.act("B", "sync")
			checkExit(t, gone.Match, gone.MatchID, "timeout")
			if gone.Left || gone.Phase != "settled" || gone.Hand != nil || gone.Rematch != nil || gone.ChatEnabled {
				t.Fatal(gone)
			}
			live := h.act("A", "sync")
			if mode == "alone" {
				if live.Final == nil || !live.Match.Done || live.Final.SettledAt != v.Rematch.Deadline || live.Completed != 1 {
					t.Fatal(live)
				}
				h.count("mini_match_holds", 0)
				return
			}
			if live.Hand.Number != 2 || live.Hand.Deadline != h.now+30000 || len(live.Members) != 2 || live.Members[1].Name != "C" || live.Hand.Pot != 3 {
				t.Fatal(live)
			}
			join := h.command("join")
			join.Invite, join.PointsMatch = h.invite, true
			h.reject("B", join, ErrMatchStarted)
			h.act(h.turn(), "fold")
			if history := h.act("B", "records"); len(history.Records) != 1 || history.Records[0].Number != 1 {
				t.Fatal(history)
			}
			detail := h.command("detail")
			detail.HandNo = 2
			h.reject("B", detail, ErrRoundNotFound)
			detail.HandNo = 1
			if h.run("B", detail).Detail == nil {
				t.Fatal("removed player's last hand missing")
			}
			h.act("A", "rematch")
			h.reject("C", late, ErrVersionConflict)
			if v := h.act("C", "respond"); v.Hand.Number != 3 || len(v.Members) != 2 {
				t.Fatal(v)
			}
		})
	}
}

func TestPointsRematchRetryAfterFailedUnlock(t *testing.T) {
	// Simulate a failed wallet write followed by downtime long enough for
	// the new hand and idle settlement to have become due as well.
	const failUnlock = `CREATE TEMP TRIGGER fail_unlock BEFORE DELETE ON mini_match_holds
		WHEN OLD.user_id='B' BEGIN SELECT RAISE(ABORT,'failed unlock'); END`
	t.Run("battle", func(t *testing.T) {
		g, h, a := endedPointsBattle(t)
		v := g.send("u:A", BattleCommand{Action: "rematch", HandNo: 1})
		g.send("u:C", BattleCommand{Action: "respond", HandNo: 1, Poll: v.Continue.ID, Yes: true})
		h.now = v.Continue.Deadline
		h.exec(failUnlock)
		if err := h.s.CloseIdleRooms(h.ctx); err == nil {
			t.Fatal("partial settlement accepted")
		}
		h.count("mini_match_holds", 3)
		h.exec("DROP TRIGGER fail_unlock")
		h.now += roomIdleTimeout.Milliseconds()
		if err := h.s.CloseIdleRooms(h.ctx); err != nil {
			t.Fatal(err)
		}
		gone := g.send("u:B", BattleCommand{Action: "sync"})
		checkExit(t, gone.Match, gone.MatchID, "timeout")
		if gone.Match.stack(1) != v.Match.stack(1) || gone.Match.stack(3) != v.Match.stack(3) || len(gone.Records) != 1 {
			t.Fatal("departure leaked the next hand")
		}
		if final := g.send("u:A", BattleCommand{Action: "sync"}); final.Final == nil || len(final.Records) != 2 || len(final.Records[1].Players) != 2 {
			t.Fatal(final)
		}
		matchWallet(t, h, a, "B", v.Match.stack(2), 0)
		h.count("mini_match_holds", 0)
		h.count("mini_game_results", 3)
	})
	t.Run("holdem", func(t *testing.T) {
		h, a := endedPointsHoldem(t)
		v := h.act("A", "rematch")
		h.act("C", "respond")
		h.now = v.Rematch.Deadline
		h.exec(failUnlock)
		if updates, err := h.s.SweepHoldem(h.ctx); err == nil || len(updates) != 0 {
			t.Fatal("partial settlement accepted")
		}
		h.count("mini_match_holds", 3)
		h.exec("DROP TRIGGER fail_unlock")
		h.now += roomIdleTimeout.Milliseconds()
		if _, err := h.s.SweepHoldem(h.ctx); err != nil {
			t.Fatal(err)
		}
		gone := h.act("B", "sync")
		checkExit(t, gone.Match, gone.MatchID, "timeout")
		if gone.Match.stack(1) != v.Match.stack(1) || gone.Match.stack(3) != v.Match.stack(3) || gone.Completed != 1 {
			t.Fatal("departure leaked the next hand")
		}
		if final := h.act("A", "sync"); final.Final == nil || final.Completed != 2 {
			t.Fatal(final)
		}
		matchWallet(t, h, a, "B", v.Match.stack(2), 0)
		h.count("mini_match_holds", 0)
		h.count("mini_game_results", 3)
	})
}

func TestPointsHoldemHostChangeAndPendingDecline(t *testing.T) {
	h, a := endedPointsHoldem(t)
	v := h.act("A", "leave")
	checkExit(t, v.Match, v.MatchID, "leave")
	h.act("B", "sync")
	h.reject("C", h.command("rematch"), ErrForbidden)
	invite := h.act("B", "rematch")
	if !slices.Equal(invite.Rematch.Yes, []int{invite.MatchID}) {
		t.Fatal(invite)
	}
	decline := h.command("respond")
	decline.Yes = false
	gone := h.run("C", decline)
	checkExit(t, gone.Match, gone.MatchID, "leave")
	f := h.act("B", "sync")
	if !f.Match.Done || f.Final == nil || f.Completed != 1 {
		t.Fatal(f)
	}
	for _, p := range f.Match.Players {
		matchWallet(t, h, a, p.Name, p.Balance, 0)
	}
}

func TestPointsBattleDeclineSurvivesCancellation(t *testing.T) {
	g, h, a := endedPointsBattle(t)
	invite := BattleCommand{Action: "rematch", HandNo: 1}
	poll := g.send("u:A", invite).Continue
	gone := g.send("u:B", BattleCommand{Action: "respond", HandNo: 1, Poll: poll.ID})
	checkExit(t, gone.Match, gone.MatchID, "leave")
	matchWallet(t, h, a, "B", 22, 0)
	g.send("u:A", BattleCommand{Action: "cancelRematch", HandNo: 1, Poll: poll.ID})
	poll = g.send("u:A", invite).Continue
	v := g.send("u:C", BattleCommand{Action: "respond", HandNo: 1, Poll: poll.ID, Yes: true})
	if v.Hand.Number != 2 || len(v.Members) != 2 || v.Members[1].Name != "C" || v.Match.Players[2].Exit != "leave" {
		t.Fatal(v)
	}
	h.count("mini_match_holds", 2)
}

func TestPointsLeaveAfterAcceptingRematch(t *testing.T) {
	// A confirmed guest can still use the explicit leave action. The other
	// guests must get the rest of the original countdown to decide.
	g, _, _ := endedPointsBattle(t)
	poll := g.send("u:A", BattleCommand{Action: "rematch", HandNo: 1}).Continue
	yes := BattleCommand{Action: "respond", Poll: poll.ID, HandNo: 1, Yes: true}
	g.send("u:B", yes)
	gone := g.send("u:B", BattleCommand{Action: "leave", HandNo: 1, Poll: poll.ID})
	checkExit(t, gone.Match, gone.MatchID, "leave")
	waiting := g.send("u:C", BattleCommand{Action: "sync"})
	if !reflect.DeepEqual(waiting.Continue, poll) || waiting.Hand.Number != 1 {
		t.Fatal("withdrawal counted as consent", waiting.Continue)
	}
	if next := g.send("u:C", yes); next.Hand.Number != 2 || len(next.Members) != 2 {
		t.Fatal(next)
	}

	// Leaving as host cancels that host's invitation. The new host can
	// explicitly invite again without inheriting an old deadline.
	h, _ := endedPointsHoldem(t)
	h.act("A", "rematch")
	h.act("C", "respond")
	left := h.act("A", "leave")
	checkExit(t, left.Match, left.MatchID, "leave")
	v := h.act("B", "sync")
	if v.Phase != "handEnd" || v.Rematch != nil || v.Completed != 1 {
		t.Fatal(v)
	}
	h.act("B", "rematch")
	if next := h.act("C", "respond"); next.Hand.Number != 2 || len(next.Members) != 2 {
		t.Fatal(next)
	}
}
