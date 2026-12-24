package score

import (
	"database/sql"
	"errors"
	"fmt"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func walletTable(t *testing.T, n int) (*holdemTestTable, *miniadmin.Store) {
	t.Helper()
	h, a := matchFixture(t)
	c := h.command("create")
	c.Title, c.Name, c.Password, c.Limit, c.Cap, c.BigBlind, c.PointsMatch = "积分赛", "A", "0012", 4, 100, 2, true
	c.TurnSeconds = 30
	invite := h.run("A", c).Invite
	for _, name := range []string{"B", "C"}[:n-1] {
		c = h.command("join")
		c.Code, c.RoomID, c.Invite, c.Name, c.PointsMatch = "", "", invite, name, true
		h.run(name, c)
		h.act(name, "ready")
	}
	if _, err := a.UpdateFeature(h.ctx, "add-guide", "D", 0, miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"points"}}); err != nil {
		t.Fatal(err)
	}
	return h, a
}

func (h *holdemTestTable) sendMatchProp(c PropRequest) (PropResult, error) {
	return h.s.PropEvents(h.ctx, c, false, func(*sql.Tx) error { return errors.New("must not use ordinary wallet in a match") })
}

func TestMatchPropAtomicAndSpendable(t *testing.T) {
	h, a := walletTable(t, 2)
	v := h.act("A", "start")
	c := testPropRequest("holdem", v.RoomID, "u:A")
	c.Epoch = v.VoiceEpoch
	available := 20 - v.Hand.Mine.Paid
	h.exec("UPDATE mini_prop_configs SET use_price=? WHERE prop_id='rose'", available+1)
	if _, err := h.sendMatchProp(c); !errors.Is(err, miniadmin.ErrPropPrice) {
		t.Fatal(err)
	}
	tooMuch := available + 1
	c.Price = &tooMuch
	if _, err := h.sendMatchProp(c); !errors.Is(err, miniadmin.ErrInsufficient) {
		t.Fatal(err)
	}
	two := 2
	c.Price, c.ID = &two, "pan"
	if _, err := h.sendMatchProp(c); !errors.Is(err, miniadmin.ErrPropLocked) {
		t.Fatal(err)
	}
	h.exec("UPDATE mini_prop_configs SET use_price=? WHERE prop_id='rose'", available)
	c.Price, c.ID = &available, "rose"
	h.exec("CREATE TRIGGER reject_prop BEFORE INSERT ON holdem_chat BEGIN SELECT RAISE(ABORT,'undeliverable'); END")
	if _, err := h.sendMatchProp(c); err == nil {
		t.Fatal("expected delivery failure")
	}
	h.count("mini_match_prop_uses", 0)
	h.count("prop_receipts", 0)
	if retry := h.act("A", "sync"); retry.Version != v.Version || retry.Match.stack(v.MatchID) != 20 {
		t.Fatal(retry)
	}
	h.exec("DROP TRIGGER reject_prop")
	first, err := h.sendMatchProp(c)
	if err != nil || first.Charged != available || first.Balance != 0 || first.RoomVersion != v.Version+1 {
		t.Fatal(first, err)
	}
	h.exec("UPDATE mini_prop_configs SET use_price=3,enabled=0 WHERE prop_id='rose'")
	if replay, err := h.sendMatchProp(c); err != nil || !replay.Replay || replay.Charged != 0 || replay.Balance != 0 {
		t.Fatal(replay, err)
	}
	h.count("mini_match_prop_uses", 1)
	h.count("prop_receipts", 1)
	v = h.act("A", "sync")
	p := v.Match.Players[v.MatchID]
	if p.Spent != available || p.Balance != v.Hand.Mine.Paid || v.Hand.Mine.Stack != p.Balance || len(p.Charges) != 1 || p.Charges[0] != (MatchCharge{Number: 1, Name: "献玫瑰", Cost: available, Target: "B"}) {
		t.Fatal(p, v.Hand.Mine)
	}
	if other := h.act("B", "sync").Match.Players[v.MatchID]; other.Spent != available || len(other.Charges) > 0 {
		t.Fatal("other player's receipts exposed", other)
	}
	matchWallet(t, h, a, "A", 0, 20)
	leave := h.command("leave")
	result := h.run("A", leave)
	h.run("A", leave)
	if !result.Match.Done {
		t.Fatal(result)
	}
	// An unmatched big blind is refunded. Both seats lose at most one here.
	w := matchWallet(t, h, a, "A", 19-available, 0)
	if len(w.History) != 3 || w.History[0].Source != "prop_use" || w.History[0].Delta != -available || w.History[1].Delta != -1 {
		t.Fatal(w.History)
	}
	h.count("mini_match_prop_uses", 0)
	h.count("mini_prop_transactions", 1)
}

func TestMatchPropHoldemEmptyStackCannotCall(t *testing.T) {
	h, _ := walletTable(t, 3)
	v := h.act("A", "start")
	i := v.Hand.Turn
	p := v.Hand.Players[i]
	if p.Paid != 0 {
		t.Fatal("expected unposted player")
	}
	c := testPropRequest("holdem", v.RoomID, "u:"+p.Name)
	price, target := 20, (i+1)%3
	c.Price, c.Target, c.Epoch = &price, &target, v.VoiceEpoch
	h.exec("UPDATE mini_prop_configs SET use_price=20 WHERE prop_id='rose'")
	if _, err := h.sendMatchProp(c); err != nil {
		t.Fatal(err)
	}
	legal := h.act(p.Name, "sync").Hand.Legal
	if legal.CallBy != 0 || legal.MaxRaiseTo != 0 || legal.ShortBy != 2 {
		t.Fatal(legal)
	}
	h.reject(p.Name, h.command("call"), ErrInvalidInput)
}

func TestMatchPropLobbyReserveAndCancel(t *testing.T) {
	h, a := walletTable(t, 2)
	c := testPropRequest("holdem", h.v.RoomID, "u:A")
	c.Epoch = h.v.VoiceEpoch
	price := 20
	c.Price = &price
	h.exec("UPDATE mini_prop_configs SET use_price=20 WHERE prop_id='rose'")
	if _, err := h.sendMatchProp(c); !errors.Is(err, miniadmin.ErrInsufficient) {
		t.Fatal(err)
	}
	price = 19
	h.exec("UPDATE mini_prop_configs SET use_price=19 WHERE prop_id='rose'")
	if _, err := h.sendMatchProp(c); err != nil {
		t.Fatal(err)
	}
	h.act("A", "sync")
	h.act("A", "close")
	matchWallet(t, h, a, "A", 1, 0)
	h.count("mini_match_prop_uses", 0)
	h.count("mini_prop_transactions", 1)
	h.count("mini_points", 3)
}

func TestMatchGuideAtomicAndConcurrent(t *testing.T) {
	h, a := walletTable(t, 2)
	v := h.act("A", "start")
	observe := func(added bool, login byte) (MatchGuideResult, error) {
		return h.s.ObserveMatchAddGuide(h.ctx, "A", "normal", [32]byte{login}, added, "holdem", v.RoomID, v.Code)
	}
	if r, err := observe(false, 1); err != nil || r.Claimed {
		t.Fatal(r, err)
	}
	if r, err := observe(true, 2); err != nil || r.Claimed {
		t.Fatal(r, err)
	}
	h.exec("CREATE TRIGGER reject_credit BEFORE UPDATE ON holdem_rooms BEGIN SELECT RAISE(ABORT,'save failed'); END")
	if _, err := observe(true, 1); err == nil {
		t.Fatal("expected room write error")
	}
	matchWallet(t, h, a, "A", 0, 20)
	h.count("mini_add_guide", 0)
	h.exec("DROP TRIGGER reject_credit")
	const n = 8
	results := make(chan MatchGuideResult, n)
	for i := 0; i < n; i++ {
		go func() {
			r, err := observe(true, 1)
			if err != nil {
				t.Error(err)
			}
			results <- r
		}()
	}
	gain := 0
	for i := 0; i < n; i++ {
		r := <-results
		if !r.Claimed {
			t.Fatal(r)
		}
		gain += r.Gain
		if r.Gain != 0 && (r.RoomVersion != v.Version+1 || r.TableBalance != 520-v.Hand.Mine.Paid || r.Balance != 0 || len(r.Notify) != 2) {
			t.Fatal(r)
		}
	}
	if gain != 500 {
		t.Fatal(gain)
	}
	matchWallet(t, h, a, "A", 0, 520)
	v = h.act("A", "sync")
	p := v.Match.Players[v.MatchID]
	if p.Reward != 500 || p.Initial != 20 || p.Balance != 520 || v.Hand.Mine.Stack != 520 {
		t.Fatal(p, v)
	}
	h.act("A", "leave")
	w := matchWallet(t, h, a, "A", 519, 0)
	if len(w.History) != 3 || w.History[0].Delta != -1 || w.History[1].Source != "add-guide" {
		t.Fatal(w.History)
	}
}

func TestMatchGuideLateAfterLeave(t *testing.T) {
	h, a := walletTable(t, 2)
	v := h.act("A", "start")
	observe := func(added bool) (MatchGuideResult, error) {
		return h.s.ObserveMatchAddGuide(h.ctx, "A", "normal", [32]byte{1}, added, "holdem", v.RoomID, v.Code)
	}
	if _, err := observe(false); err != nil {
		t.Fatal(err)
	}
	final := h.act("A", "leave")
	if r, err := observe(true); err != nil || r.Gain != 500 || r.RoomVersion != 0 {
		t.Fatal(r, err)
	}
	matchWallet(t, h, a, "A", final.Match.stack(final.MatchID)+500, 0)
	if p := h.act("A", "sync").Match.Players[final.MatchID]; p.Reward != 0 {
		t.Fatal(p)
	}
}

func TestMatchBattleGuideAndProps(t *testing.T) {
	h, a := matchFixture(t)
	if _, err := a.UpdateFeature(h.ctx, "add-guide", "D", 0, miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"points"}}); err != nil {
		t.Fatal(err)
	}
	var v BattleView
	act := func(actor, action string) {
		h.seq++
		c := BattleCommand{Action: action, RequestID: fmt.Sprint(h.seq), Name: actor, Title: "积分赛", Code: v.Code, Version: v.Version, Password: "1234", Limit: 4, Cap: 40, PointsMatch: true, Yes: true}
		next, _, err := h.s.Battle(h.ctx, "u:"+actor, c)
		if err != nil {
			t.Fatal(action, err)
		}
		v = next
	}
	act("A", "create")
	for _, uid := range []string{"B", "C"} {
		act(uid, "join")
		act(uid, "ready")
	}
	act("A", "start")
	c := testPropRequest("battle", v.Code, "u:A")
	c.Epoch = v.VoiceEpoch
	if r, err := h.sendMatchProp(c); err != nil || r.Balance != 18 || r.Charged != 1 {
		t.Fatal(r, err)
	}
	for _, added := range []bool{false, true} {
		r, err := h.s.ObserveMatchAddGuide(h.ctx, "A", "normal", [32]byte{1}, added, "battle", v.ChatID, v.Code)
		if err != nil || added && (r.Gain != 500 || r.TableBalance != 518) {
			t.Fatal(r, err)
		}
	}
	act("A", "sync")
	p := v.Match.Players[v.MatchID]
	if p.Balance != 519 || p.Reward != 500 || p.Spent != 1 || len(p.Charges) != 1 {
		t.Fatal(p)
	}
	h.now += roomIdleTimeout.Milliseconds() + 1
	if err := h.s.CloseIdleRooms(h.ctx); err != nil {
		t.Fatal(err)
	}
	// The automatic folds at idle lose one ante for A.
	matchWallet(t, h, a, "A", 518, 0)
	h.count("mini_match_prop_uses", 0)
	h.count("mini_prop_transactions", 1)
	h.count("mini_points", 6)
}

// A winner can spend more than they brought in. Posting the net first keeps
// the account ledger nonnegative even when the prop history exceeds the view.
func TestMatchPropSpendWinningsAndBoundHistory(t *testing.T) {
	g, h, a := endedPointsBattle(t)
	v := g.send("u:B", BattleCommand{Action: "sync"})
	if v.Match.stack(v.MatchID) != 22 {
		t.Fatal(v)
	}
	c := testPropRequest("battle", v.Code, "u:B")
	zero := 0
	c.Target, c.Epoch = &zero, v.VoiceEpoch
	for i := 0; i < 21; i++ {
		h.now += 6000
		c.Request = fmt.Sprintf("use-%d", i)
		if i == 0 {
			c.ID = "tomato"
		} else {
			c.ID = "rose"
		}
		if result, err := h.sendMatchProp(c); err != nil || result.Balance != 21-i {
			t.Fatal(i, result, err)
		}
	}
	h.now += 6000
	c.Request = "last"
	if _, err := h.sendMatchProp(c); !errors.Is(err, miniadmin.ErrInsufficient) {
		t.Fatal(err)
	}
	v = g.send("u:B", BattleCommand{Action: "sync"})
	p := v.Match.Players[v.MatchID]
	if p.Spent != 21 || len(p.Charges) != 20 || p.Charges[0].Name != "献玫瑰" || p.Balance != 1 {
		t.Fatal(p)
	}
	matchWallet(t, h, a, "B", 0, 20)
	if _, err := a.UseProp(h.ctx, "B", miniadmin.PropOrder{ID: "rose", Expected: c.Price, Request: "use-20", Room: "other"}); !errors.Is(err, miniadmin.ErrPropReused) {
		t.Fatal(err)
	}
	h.exec("CREATE TRIGGER reject_debit BEFORE INSERT ON mini_prop_transactions BEGIN SELECT RAISE(ABORT,'post failed'); END")
	if _, _, err := h.s.Battle(h.ctx, "u:A", BattleCommand{Code: v.Code, Version: v.Version, RequestID: "settle", Action: "settle", HandNo: 1}); err == nil {
		t.Fatal("settlement must roll back")
	}
	matchWallet(t, h, a, "B", 0, 20)
	h.count("mini_match_prop_uses", 21)
	h.count("mini_prop_transactions", 0)
	h.exec("DROP TRIGGER reject_debit")
	g.send("u:A", BattleCommand{Action: "settle", HandNo: 1, RequestID: "settle"})
	w := matchWallet(t, h, a, "B", 1, 0)
	if len(w.History) != 23 || w.History[21].Delta != 2 || w.History[20].PropID != "tomato" || w.History[0].PropID != "rose" {
		t.Fatal(w.History)
	}
	h.count("mini_match_prop_uses", 0)
	h.count("mini_prop_transactions", 21)
}

func TestMatchGuideAndPropAtRematchTimeout(t *testing.T) {
	for _, late := range []bool{true, false} {
		t.Run(fmt.Sprint("late=", late), func(t *testing.T) {
			h, a := walletTable(t, 3)
			h.act("A", "start")
			h.act(h.turn(), "fold")
			h.act(h.turn(), "fold")
			v := h.act("C", "sync")
			before := v.Match.stack(v.MatchID)
			observe := func(added bool) MatchGuideResult {
				r, err := h.s.ObserveMatchAddGuide(h.ctx, "C", "normal", [32]byte{1}, added, "holdem", v.RoomID, v.Code)
				if err != nil {
					t.Fatal(err)
				}
				return r
			}
			observe(false)
			zero := 0
			c := testPropRequest("holdem", v.RoomID, "u:C")
			c.Target, c.Epoch = &zero, v.VoiceEpoch
			if r, err := h.sendMatchProp(c); err != nil || r.Balance != before-1 {
				t.Fatal(r, err)
			}
			h.act("A", "sync")
			h.act("A", "rematch")
			poll := h.act("B", "respond").Rematch
			if late {
				h.now = poll.Deadline
			}
			r := observe(true)
			if r.Gain != 500 || late != (r.RoomVersion == 0) {
				t.Fatal(r)
			}
			h.now = poll.Deadline
			for range 2 {
				if _, err := h.s.SweepHoldem(h.ctx); err != nil {
					t.Fatal(err)
				}
			}
			left := h.act("C", "sync")
			p := left.Match.Players[left.MatchID]
			if p.Exit != "timeout" || p.Spent != 1 || p.Balance != before-1+p.Reward || len(p.Charges) != 1 || late != (p.Reward == 0) {
				t.Fatal(p)
			}
			matchWallet(t, h, a, "C", before-1+500, 0)
			h.count("mini_match_holds", 2)
			h.count("mini_prop_transactions", 1)
			h.count("mini_add_guide", 1)
		})
	}
}

// The room has not been swept yet. The earlier automatic fold must still
// decide elimination before the newly observed reward is applied.
func TestMatchGuideAfterUnprocessedFold(t *testing.T) {
	h, a := walletTable(t, 2)
	v := h.act("A", "start")
	i := v.Hand.Turn
	uid := v.Members[i].Name
	if v.Hand.Deadline == 0 || v.Hand.Players[i].Paid != 1 {
		t.Fatal(v.Hand)
	}
	observe := func(added bool) MatchGuideResult {
		r, err := h.s.ObserveMatchAddGuide(h.ctx, uid, "normal", [32]byte{1}, added, "holdem", v.RoomID, v.Code)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	observe(false)
	c := testPropRequest("holdem", v.RoomID, "u:"+uid)
	price, target := 19, 1-i
	c.Price, c.Target, c.Epoch = &price, &target, v.VoiceEpoch
	h.exec("UPDATE mini_prop_configs SET use_price=19 WHERE prop_id='rose'")
	if _, err := h.sendMatchProp(c); err != nil {
		t.Fatal(err)
	}
	h.now = v.Hand.Deadline
	if r := observe(true); r.Gain != 500 || r.RoomVersion != 0 || r.Balance != 500 {
		t.Fatal(r)
	}
	v = h.act(uid, "sync")
	if p := v.Match.Players[v.MatchID]; p.Reward != 0 || p.Balance != 0 || p.Exit != "out" {
		t.Fatal(p)
	}
	matchWallet(t, h, a, uid, 500, 0)
}

func TestMatchPropConcurrentWithGuide(t *testing.T) {
	h, a := walletTable(t, 2)
	v := h.act("A", "start")
	c := testPropRequest("holdem", v.RoomID, "u:A")
	c.Epoch = v.VoiceEpoch
	observe := func(added bool) (MatchGuideResult, error) {
		return h.s.ObserveMatchAddGuide(h.ctx, "A", "normal", [32]byte{1}, added, "holdem", v.RoomID, v.Code)
	}
	if _, err := observe(false); err != nil {
		t.Fatal(err)
	}
	const n = 6
	costs, gains := make(chan int, n), make(chan int, n)
	for range n {
		go func() {
			result, err := h.sendMatchProp(c)
			if err != nil {
				t.Error(err)
			}
			costs <- result.Charged
		}()
		go func() {
			result, err := observe(true)
			if err != nil {
				t.Error(err)
			}
			gains <- result.Gain
		}()
	}
	total, reward := 0, 0
	for range n {
		total += <-costs
		reward += <-gains
	}
	if total != 1 || reward != 500 {
		t.Fatal(total, reward)
	}
	after := h.act("A", "sync")
	p := after.Match.Players[v.MatchID]
	if after.Version != v.Version+2 || p.Spent != 1 || p.Reward != 500 || p.Balance != 519 || after.Hand.Mine.Stack != 519 {
		t.Fatal(after, p)
	}
	matchWallet(t, h, a, "A", 0, 520)
	h.count("mini_match_prop_uses", 1)
	h.count("prop_receipts", 1)
	h.count("mini_add_guide", 1)
}
