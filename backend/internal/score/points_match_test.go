package score

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
)

func matchFixture(t *testing.T) (*holdemTestTable, *miniadmin.Store) {
	t.Helper()
	h := &holdemTestTable{t: t, s: newTestService(t), ctx: context.Background(), now: 1700000000000}
	h.s.now = func() time.Time { return time.UnixMilli(h.now) }
	h.exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT); INSERT INTO users(id) VALUES ('A'),('B'),('C'),('D')")
	a, err := miniadmin.Open(h.s.store.db)
	if err != nil {
		t.Fatal(err)
	}
	for _, uid := range []string{"A", "B", "C"} {
		if n, err := a.Sign(h.ctx, uid, h.s.now()); err != nil || n != 20 {
			t.Fatal(n, err)
		}
	}
	return h, a
}

func matchWallet(t *testing.T, h *holdemTestTable, a *miniadmin.Store, uid string, want, held int) miniadmin.Wallet {
	t.Helper()
	w, err := a.Wallet(h.ctx, uid, h.s.now())
	if err != nil || w.Balance != want || w.Held != held {
		t.Fatalf("%s: wallet=%+v err=%v", uid, w, err)
	}
	return w
}

func TestPointsMatchBattleAdmissionAndSettlement(t *testing.T) {
	h, a := matchFixture(t)
	var v BattleView
	seq := 0
	cmd := func(actor, action string) BattleCommand {
		seq++
		return BattleCommand{Action: action, RequestID: fmt.Sprint(seq), Name: actor, Title: "积分赛", Code: v.Code, Version: v.Version, Password: "1234", Limit: 4, Cap: 40, PointsMatch: true, Yes: true}
	}
	run := func(actor string, c BattleCommand) {
		t.Helper()
		next, _, err := h.s.Battle(h.ctx, "u:"+actor, c)
		if err != nil {
			t.Fatalf("%s %s v%d: %v", actor, c.Action, v.Version, err)
		}
		v = next
	}
	run("A", cmd("A", "create"))
	invite := v.Invite
	if v.Match == nil || v.MatchID == 0 || v.Match.stack(v.MatchID) != 20 {
		t.Fatal(v)
	}
	matchWallet(t, h, a, "A", 0, 20)
	if err := a.Redeem(h.ctx, "A", "new-year", h.s.now()); err == nil {
		t.Fatal("spent reserved points")
	}
	other := h.command("create")
	other.Name, other.Title, other.Password, other.Limit, other.Cap, other.BigBlind, other.PointsMatch = "A", "另一场", "0123", 4, 20, 2, true
	h.reject("A", other, ErrMatchBusy)
	guest := BattleCommand{Action: "sync", Invite: invite}
	if pv, _, err := h.s.Battle(h.ctx, "g:abc", guest); err != nil || !pv.MatchPreview || pv.Match != nil || len(pv.Members) > 0 {
		t.Fatal(pv, err)
	}
	if _, _, err := h.s.Battle(h.ctx, "g:abc", cmd("guest", "join")); !errors.Is(err, ErrUnauthorized) {
		t.Fatal(err)
	}
	if _, _, err := h.s.Battle(h.ctx, "u:D", cmd("D", "join")); !errors.Is(err, ErrMatchLow) {
		t.Fatal(err)
	}
	run("B", cmd("B", "join"))
	run("B", cmd("B", "leave"))
	matchWallet(t, h, a, "B", 20, 0)
	for _, id := range []string{"B", "C"} {
		run(id, cmd(id, "join"))
		run(id, cmd(id, "ready"))
	}
	run("A", cmd("A", "start"))
	// This scenario needs fixed balances after settlement. Keep the two
	// eligible hands below straight flush regardless of the shuffle.
	h.exec(`UPDATE battle_rooms SET state=json_set(CAST(state AS TEXT),
		'$.hand.players[0].cards',json('[0,14,32]'),
		'$.hand.players[1].cards',json('[4,21,36]'),
		'$.hand.players[2].cards',json('[7,16,31]')) WHERE code=?`, v.Code)
	if _, _, err := h.s.Battle(h.ctx, "u:D", cmd("D", "join")); !errors.Is(err, ErrMatchStarted) {
		t.Fatal(err)
	}
	if _, _, err := h.s.Battle(h.ctx, "u:A", cmd("A", "settle")); !errors.Is(err, ErrInvalidState) {
		t.Fatal(err)
	}
	// All players have paid one. A commits the remaining 19. The exact
	// caller can still win the pot, so neither seat can be removed yet.
	raise := cmd("A", "raise")
	raise.Price = 19
	run("A", raise)
	if v.Match.exited(v.MatchID) {
		t.Fatal("removed a player before pot distribution")
	}
	caller := v.Members[v.Hand.Turn].Name
	run(caller, cmd(caller, "call"))
	third := v.Members[v.Hand.Turn].Name
	run(third, cmd(third, "fold"))
	if v.Hand.Turn != 0 {
		t.Fatal(v.Hand.Turn)
	}
	if _, _, err := h.s.Battle(h.ctx, "u:A", cmd("A", "call")); !errors.Is(err, ErrInvalidState) {
		t.Fatal(err)
	}
	last := cmd("A", "fold")
	run("A", last)
	if v.Match.playersOutForTest() != 1 || v.Match.stack(v.MatchID) != 0 || v.Match.Done {
		t.Fatal(v.Match)
	}
	matchWallet(t, h, a, "A", 0, 0)
	run("A", last)
	run(caller, cmd(caller, "sync"))
	if _, _, err := h.s.Battle(h.ctx, "u:"+caller, cmd(caller, "next")); !errors.Is(err, ErrInvalidState) {
		t.Fatal(err)
	}
	inviteNext := cmd(third, "rematch")
	inviteNext.HandNo = v.Hand.Number
	run(third, inviteNext)
	if v.Continue == nil || len(v.Continue.Yes) != 1 || v.Members[v.Continue.Yes[0]].Name != third {
		t.Fatal("the first surviving seat must host the next hand")
	}
	accept := cmd(caller, "respond")
	accept.HandNo, accept.Poll = v.Hand.Number, v.Continue.ID
	run(caller, accept)
	if len(v.Members) != 2 || v.Members[0].Name == "A" || v.Hand.Number != 2 {
		t.Fatal(v)
	}
	run(third, cmd(third, "leave"))
	if !v.Match.Done {
		t.Fatal(v.Match)
	}
	for uid, balance := range map[string]int{"A": 0, caller: 42, third: 18} {
		run(uid, cmd(uid, "sync"))
		if v.Match.stack(v.MatchID) != balance {
			t.Fatal(uid, v.MatchID, v.Match)
		}
		w := matchWallet(t, h, a, uid, balance, 0)
		if w.History[0].Source != "match-three-card" || w.History[0].Delta != balance-20 {
			t.Fatal(w.History)
		}
	}
	h.count("mini_match_holds", 0)
	h.count("mini_points", 6)
}

func (m *PointsMatch) playersOutForTest() int {
	n := 0
	for _, p := range m.Players {
		if p.Exit == "out" && p.Settled {
			n++
		}
	}
	return n
}

func TestPointsMatchHoldemTenHandsAndRetry(t *testing.T) {
	h, a := matchFixture(t)
	c := h.command("create")
	c.Title, c.Name, c.Password, c.Limit, c.Cap, c.BigBlind, c.PointsMatch = "德州积分赛", "A", "0012", 4, 30, 2, true
	v := h.run("A", c)
	invite := v.Invite
	c = h.command("join")
	c.Code, c.RoomID, c.Invite, c.Name = "", "", invite, "B"
	if pv := h.run("B", c); !pv.MatchPreview || pv.Match != nil {
		t.Fatal(pv)
	}
	c.PointsMatch = true
	h.run("B", c)
	h.act("B", "ready")
	h.act("A", "start")
	var last HoldemCommand
	var actor string
	for i := 1; i <= 10; i++ {
		actor = h.turn()
		last = h.command("fold")
		v = h.run(actor, last)
		if v.Completed != i || v.Match.Done != (i == 10) {
			t.Fatal(i, v)
		}
		if i < 10 {
			h.reject("A", h.command("next"), ErrInvalidState)
			h.act("A", "rematch")
			h.act("B", "respond")
		}
	}
	h.run(actor, last)
	for _, p := range v.Match.Players {
		matchWallet(t, h, a, p.Name, p.Balance, 0)
	}
	h.count("mini_match_holds", 0)
}

func TestPointsMatchHoldemLeaveAndIdle(t *testing.T) {
	h, a := matchFixture(t)
	c := h.command("create")
	c.Title, c.Name, c.Password, c.Limit, c.Cap, c.BigBlind, c.PointsMatch = "德州积分赛", "A", "0012", 4, 30, 2, true
	v := h.run("A", c)
	invite := v.Invite
	for _, id := range []string{"B", "C"} {
		c = h.command("join")
		c.Code, c.RoomID, c.Invite, c.Name, c.PointsMatch = "", "", invite, id, true
		h.run(id, c)
		h.act(id, "ready")
	}
	v = h.act("A", "start")
	leaver := v.Members[(v.Hand.Turn+1)%3].Name
	v = h.act(leaver, "leave")
	if !v.Match.Players[v.MatchID].Leaving {
		t.Fatal(v)
	}
	h.act(h.turn(), "fold")
	v = h.act(leaver, "sync")
	if v.Match.Players[v.MatchID].Exit != "leave" || !v.Match.Players[v.MatchID].Settled {
		t.Fatal(v)
	}
	matchWallet(t, h, a, leaver, v.Match.stack(v.MatchID), 0)
	h.now += roomIdleTimeout.Milliseconds() + 1
	if _, err := h.s.SweepHoldem(h.ctx); err != nil {
		t.Fatal(err)
	}
	for _, p := range v.Match.Players {
		matchWallet(t, h, a, p.Name, p.Balance, 0)
	}
	h.count("mini_match_holds", 0)
}

func TestMatchShortCall(t *testing.T) {
	d := holdemDeal{HoldemHand: HoldemHand{Highest: 10, Turn: 0, LastFullRaise: 2, Players: []HoldemPlayer{{Stack: 10, Paid: 2, StreetPaid: 2}}}}
	rules := HoldemRules{Cap: 20, BigBlind: 2}
	if l := d.legal(rules); l.CallBy != 8 || l.MaxRaiseTo != 0 || !l.Fold || l.Check {
		t.Fatal(l)
	}
	d.Players[0].Paid++
	if l := d.legal(rules); l.ShortBy != 1 || l.CallBy != 0 || l.MaxRaiseTo != 0 || !l.Fold || l.Check {
		t.Fatal(l)
	}
}

func TestPointsMatchRemainingBalanceAndParallelCredit(t *testing.T) {
	h, a := matchFixture(t)
	// Both signed in for 20, then received another 48 before sitting.
	h.exec(`INSERT INTO mini_points_topups(user_id,operator_id,request_id,amount,reason,created,after_point_id)
 VALUES('A','D','beforeA',48,'奖励',1,3),('B','D','beforeB',48,'奖励',1,3)`)
	c := h.command("create")
	c.Title, c.Name, c.Password, c.Limit, c.Cap, c.BigBlind, c.PointsMatch = "积分赛", "A", "0012", 2, 100, 2, true
	room := h.run("A", c)
	c = h.command("join")
	c.Code, c.RoomID, c.Invite, c.Name, c.PointsMatch = "", "", room.Invite, "B", true
	h.run("B", c)
	h.act("B", "ready")
	h.act("A", "start")
	c = h.command("raise")
	c.To = 44
	h.run(h.turn(), c)
	h.act(h.turn(), "call")
	h.exec(`INSERT INTO mini_points_topups(user_id,operator_id,request_id,amount,reason,created,after_point_id)
 VALUES('B','D','duringB',7,'活动',2,3)`)
	matchWallet(t, h, a, "A", 0, 68)
	matchWallet(t, h, a, "B", 7, 68)
	end := h.command("leave")
	v := h.run("A", end)
	if !v.Match.Done || v.Match.stack(v.MatchID) != 24 || v.Match.Players[v.MatchID].LastPaid != 44 {
		t.Fatal(v)
	}
	h.run("A", end)
	loser := matchWallet(t, h, a, "A", 24, 0)
	winner := matchWallet(t, h, a, "B", 119, 0)
	if loser.History[0].Delta != -44 || winner.History[0].Delta != 44 || winner.History[0].Source != "match-holdem" {
		t.Fatal(loser, winner)
	}
}

func TestPointsMatchMinimumAndIdleUnlock(t *testing.T) {
	h, a := matchFixture(t)
	h.exec(`INSERT INTO mini_points_topups(user_id,operator_id,request_id,amount,reason,created,after_point_id)
 VALUES('D','C','nine',9,'活动',1,0)`)
	c := BattleCommand{Action: "create", PointsMatch: true, RequestID: "minimum", Title: "牌局", Name: "D", Password: "1234", Limit: 4, Cap: 10}
	if _, _, err := h.s.Battle(h.ctx, "u:D", c); !errors.Is(err, ErrMatchLow) {
		t.Fatal(err)
	}
	h.exec(`INSERT INTO mini_points_topups(user_id,operator_id,request_id,amount,reason,created,after_point_id)
 VALUES('D','C','one',1,'活动',2,0)`)
	if _, _, err := h.s.Battle(h.ctx, "u:D", c); err != nil {
		t.Fatal(err)
	}
	matchWallet(t, h, a, "D", 0, 10)
	h.now += roomIdleTimeout.Milliseconds() + 1
	if err := h.s.CloseIdleRooms(h.ctx); err != nil {
		t.Fatal(err)
	}
	matchWallet(t, h, a, "D", 10, 0)
}
