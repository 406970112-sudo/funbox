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

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestSangongHandRanking(t *testing.T) {
	// In descending order. Each card is encoded like the three-card table.
	hands := []struct {
		cards    []int
		kind, fx string
	}{
		{[]int{1, 14, 27}, "333", "boom"},
		{[]int{11, 24, 37}, "大三公", "big"},
		{[]int{9, 22, 35}, "大三公", "big"},
		{[]int{8, 21, 34}, "小三公", "small"},
		{[]int{12, 25, 38}, "小三公", "small"},
		{[]int{11, 23, 35}, "混三公", "mixed"},
		{[]int{11, 23, 7}, "双公九", "nine"},
		{[]int{24, 10, 20}, "双公九", "nine"},
		{[]int{10, 22, 33}, "双公九", "nine"},
		{[]int{11, 7, 8}, "单公九", "nine"},
		{[]int{7, 8, 21}, "9点", "nine"},
		{[]int{12, 0, 4}, "9点", "nine"},
		{[]int{9, 24, 6}, "双公八", ""},
		{[]int{7, 12, 8}, "0点", ""},
	}
	var last sangongRank
	for i, h := range hands {
		v := sangongValue(h.cards)
		if v.kind != h.kind || v.fx != h.fx || i > 0 && !last.beats(v) {
			t.Fatalf("hand %v ranked as %+v after %+v", h, v, last)
		}
		slices.Reverse(h.cards)
		if sangongValue(h.cards) != v {
			t.Fatal("rank changed with deal order")
		}
		last = v
	}
}

func TestSangongWinnerMultipliers(t *testing.T) {
	standard := SangongRules{Bank: "nine"}.snapshot()
	custom := SangongRules{Bank: "nine", XMode: "custom", Xs: []int{99, 7, 5, 12, 2, 9}}
	for _, tc := range []struct {
		cards            []int
		standard, custom int
	}{
		{[]int{11, 9, 5}, 1, 1},  // 双公七
		{[]int{11, 9, 6}, 2, 99}, // 双公八
		{[]int{8, 21, 6}, 2, 99}, // 八点
		{[]int{10, 8, 7}, 3, 7},  // 单公九
		{[]int{11, 23, 35}, 4, 5},
		{[]int{8, 21, 34}, 5, 12},
		{[]int{11, 24, 37}, 5, 2},
		{[]int{1, 14, 27}, 6, 9},
	} {
		rank := sangongValue(tc.cards)
		if standard.factor(rank) != tc.standard || custom.factor(rank) != tc.custom {
			t.Fatalf("%s: default %d, custom %d", rank.kind, standard.factor(rank), custom.factor(rank))
		}
	}

	// Big triples beat small triples even with equal or reversed multipliers.
	// Different opponents can settle against two different winners in one deal.
	for _, rules := range []SangongRules{standard, custom} {
		r := testBattle(t, 3)
		r.Sangong, r.Cap = &rules, 20
		if err := r.beginSangong(0, [][]int{{11, 1, 8}, {24, 14, 21}, {37, 27, 34}}); err != nil {
			t.Fatal(err)
		}
		h := r.Hand
		want := float64(15 * rules.Xs[4])
		other := float64(15 * rules.Xs[5])
		r.Sangong.Xs[4] = 88
		for _, seat := range []int{1, 2} {
			if err := h.sangongBet(seat, 15, 1); err != nil {
				t.Fatal(err)
			}
		}
		for i := range h.Players {
			if err := r.revealSangong(i, h.Sangong.RevealAt); err != nil {
				t.Fatal(err)
			}
		}
		if h.Pot != 30 || h.Players[0].Net != want-other || h.Players[1].Net != -want || h.Players[2].Net != other {
			t.Fatal("wrong winner multiplier, wager or snapshot", h.Players)
		}
	}
}

func TestSangongNextDealer(t *testing.T) {
	r := testBattle(t, 5)
	r.Sangong = &SangongRules{Bank: "nine"}
	if err := r.deal(100); err != nil {
		t.Fatal(err)
	}
	h := r.Hand
	for i, cards := range [][]int{{1, 14, 27}, {12, 0, 4}, {24, 23, 7}, {11, 22, 20}, {6, 25, 13}} {
		h.Players[i].Cards = cards
		if i > 0 {
			if err := h.sangongBet(i, i+1, 100); err != nil {
				t.Fatal(err)
			}
		}
	}
	for i := range h.Players {
		if err := r.revealSangong(i, h.Sangong.RevealAt); err != nil {
			t.Fatal(err)
		}
	}
	if h.Sangong.NextDealer != 3 || h.Pot != 14 || h.Players[0].Net != 14*6 {
		t.Fatal("the strongest nine takes the bank even when a 333 wins", h)
	}
	r.leaveSeat(3)
	if r.sangongStarter(r.Members) != 2 {
		t.Fatal("next highest nine should succeed")
	}
	r.leaveSeat(2)
	r.leaveSeat(1)
	if r.sangongStarter(r.Members) != 0 {
		t.Fatal("no nine should retain the bank")
	}
	r.Sangong.Bank = "rotate"
	if r.sangongStarter(r.Members) != 1 {
		t.Fatal("rotation failed after seat changes")
	}
}

func TestSangongSeatOrderAndDealGuard(t *testing.T) {
	durations := []int64{2070, 2480, 2890, 3300, 3710, 4120}
	for n := 3; n <= 8; n++ {
		r := testBattle(t, n)
		r.Sangong = &SangongRules{Bank: "rotate"}
		cards := make([][]int, n)
		for i := range cards {
			cards[i] = []int{3 * i, 3*i + 1, 3*i + 2}
		}
		if err := r.beginSangong(100, cards); err != nil {
			t.Fatal(err)
		}
		seat := 0
		for i := 0; i < 3*n; i++ {
			if r.Hand.Players[seat].Cards[i/n] != i {
				t.Fatal("wrong card destination", i, seat)
			}
			seat = (seat + n - 1) % n
		}
		if got := sangongDealDuration(n); got != durations[n-3] {
			t.Fatalf("%d seats: %d ms", n, got)
		}
	}
}

type sangongFixture struct {
	*holdemTestTable
	v      BattleView
	admin  *miniadmin.Store
	secret string
}

func (g *sangongFixture) cmd(action string) BattleCommand {
	g.seq++
	c := BattleCommand{Action: action, SangongGame: true, Code: g.v.Code, RequestID: fmt.Sprintf("sg-%d", g.seq), Version: g.v.Version, Yes: true, PointsMatch: g.admin != nil}
	if g.v.Hand != nil {
		c.HandNo = g.v.Hand.Number
	}
	if g.v.Continue != nil {
		c.Poll = g.v.Continue.ID
	}
	return c
}
func (g *sangongFixture) send(user string, c BattleCommand) BattleView {
	g.t.Helper()
	v, _, err := g.s.Battle(g.ctx, "u:"+user, c)
	if err != nil {
		g.t.Fatalf("%s %s: %v", user, c.Action, err)
	}
	g.v = v
	return v
}
func (g *sangongFixture) fail(user string, c BattleCommand, want error) {
	g.t.Helper()
	if _, _, err := g.s.Battle(g.ctx, "u:"+user, c); !errors.Is(err, want) {
		g.t.Fatalf("%s %s: got %v, want %v", user, c.Action, err, want)
	}
}
func (g *sangongFixture) bet(user string, wager int) BattleView {
	g.t.Helper()
	c := g.cmd("bet")
	c.Wager = wager
	return g.send(user, c)
}
func newSangongFixture(t *testing.T, n int, match bool) *sangongFixture {
	t.Helper()
	g := &sangongFixture{}
	if match {
		g.holdemTestTable, g.admin = matchFixture(t)
		if n == 4 {
			if _, err := g.admin.Sign(g.ctx, "D", g.s.now()); err != nil {
				t.Fatal(err)
			}
		}
		// 120 points cover ten rounds of two minimum bets at 6× even
		// when the same dealer loses every comparison.
		for _, name := range []string{"A", "B", "C", "D"}[:n] {
			operator := "D"
			if name == operator {
				operator = "A"
			}
			g.exec(`INSERT INTO mini_points_topups(user_id,operator_id,request_id,amount,reason,created,after_point_id)
 VALUES(?,?,?,100,'活动',1,4)`, name, operator, "fund-"+name)
		}
	} else {
		g.holdemTestTable = &holdemTestTable{t: t, s: newTestService(t), ctx: context.Background(), now: 1700000000000}
		g.s.now = func() time.Time { return time.UnixMilli(g.now) }
	}
	c := g.cmd("create")
	c.Name, c.Password, c.Title = "A", "1234", "好友局"
	v := g.send("A", c)
	if v.Limit != 6 || v.Cap != 20 || v.Sangong.Bank != "nine" || v.Sangong.Timed != match ||
		v.Sangong.XMode != "eight" || !slices.Equal(v.Sangong.Xs, []int{2, 3, 4, 5, 5, 6}) {
		t.Fatal("defaults", v)
	}
	g.secret = v.Invite
	for _, name := range []string{"B", "C", "D", "E", "F"}[:n-1] {
		join := g.cmd("join")
		join.Name, join.Invite, join.Code = name, v.Invite, ""
		g.send(name, join)
		g.send(name, g.cmd("ready"))
	}
	g.send("A", g.cmd("start"))
	return g
}

func TestSangongParallelBetsRevealsAndPrivacy(t *testing.T) {
	g := newSangongFixture(t, 6, false)
	if g.v.Hand.Starter != 0 || g.v.Hand.Sangong.Phase != "bet" || g.v.Hand.Deadline != 0 {
		t.Fatal("wrong opener")
	}
	g.fail("A", BattleCommand{Action: "sync", Code: g.v.Code}, ErrRoomNotFound)
	g.fail("A", BattleCommand{Action: "sync", Code: g.v.Code, Sichuan: true}, ErrRoomNotFound)
	spectator := g.cmd("join")
	spectator.Name, spectator.Invite, spectator.Waitlist = "G", g.secret, true
	g.fail("G", spectator, ErrRoomFull)
	for _, action := range []string{"look", "call", "fold", "reveal", "bet"} {
		g.fail("A", g.cmd(action), ErrInvalidState)
	}
	for _, amount := range []int{-1, 0, 21} {
		c := g.cmd("bet")
		c.Wager = amount
		g.fail("B", c, ErrInvalidInput)
	}
	before := g.v.Version
	names := []string{"A", "B", "C", "D", "E", "F"}
	amounts := []int{0, 1, 7, 11, 15, 20}
	var bets []BattleCommand
	results := make(chan error, len(names))
	async := func(user string, c BattleCommand) {
		go func() {
			_, _, err := g.s.Battle(g.ctx, "u:"+user, c)
			results <- err
		}()
	}
	for i, user := range names[1:] {
		c := g.cmd("bet")
		c.Wager = amounts[i+1]
		bets = append(bets, c)
		async(user, c)
	}
	for range bets {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	v := g.send("B", bets[0])
	if v.Version != before+5 || v.Hand.Sangong.Phase != "reveal" || v.Hand.Sangong.DealAt != g.now ||
		v.Hand.Sangong.RevealAt != g.now+3300 || v.Hand.Deadline != v.Hand.Sangong.RevealAt+6000 {
		t.Fatal("replay changed bets", v)
	}
	g.fail("B", g.cmd("bet"), ErrInvalidState)
	g.now = v.Hand.Sangong.RevealAt - 1
	g.fail("C", g.cmd("reveal"), ErrInvalidState)
	for _, user := range names {
		view := g.send(user, g.cmd("sync"))
		wire, _ := json.Marshal(view)
		if strings.Contains(string(wire), "\"cards\"") || strings.Contains(string(wire), "\"Actors\"") || len(view.Records) != 0 {
			t.Fatalf("leaked hand before reveal: %s", wire)
		}
	}
	g.now++
	for _, user := range names {
		view := g.send(user, g.cmd("sync"))
		if view.Version != v.Version || len(view.Hand.Events) != len(v.Hand.Events) {
			t.Fatal("a private peek changed the public hand")
		}
		for i, p := range view.Hand.Players {
			expected := 0
			if i == view.Me {
				expected = 3
			}
			if len(p.Cards) != expected || p.Seen || p.Kind != "" || p.FX != "" || p.Net != 0 {
				t.Fatalf("wrong private peek for %s: %+v", user, p)
			}
		}
	}
	first := g.cmd("reveal")
	g.send("B", first)
	g.fail("B", g.cmd("reveal"), ErrInvalidState)
	for _, user := range names {
		v := g.send(user, g.cmd("sync"))
		for i, p := range v.Hand.Players {
			if p.Seen != (i == 1) || (p.Kind != "") != p.Seen || (len(p.Cards) == 3) != (p.Seen || i == v.Me) || p.Net != 0 {
				t.Fatal("leak or missing public reveal", p)
			}
		}
	}
	for i, user := range names {
		if i != 1 {
			async(user, g.cmd("reveal"))
		}
	}
	for range bets {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	v = g.send("B", first)
	h := v.Hand
	if v.Version != before+11 || len(v.Records) != 1 || h.Sangong.Phase != "done" || h.Turn != -1 {
		t.Fatal("bad final view", h)
	}
	sum := 0
	used := map[int]bool{}
	for i, p := range h.Players {
		if !p.Seen || len(p.Cards) != 3 || int(p.Paid) != amounts[i] {
			t.Fatal("bad payout", p)
		}
		if i > 0 {
			rank, bank := sangongValue(p.Cards), sangongValue(h.Players[0].Cards)
			expected := -p.Paid * float64(h.Sangong.factor(bank))
			if rank.beats(bank) {
				expected = p.Paid * float64(h.Sangong.factor(rank))
			}
			if p.Net != expected {
				t.Fatalf("%+v, want %v against %s", p, expected, bank.kind)
			}
		}
		for _, card := range p.Cards {
			if used[card] {
				t.Fatal("duplicate", card)
			}
			used[card] = true
		}
		sum += int(p.Net)
	}
	if sum != 0 {
		t.Fatal("unbalanced", sum)
	}
	g.fail("B", g.cmd("rematch"), ErrForbidden)
	g.send("A", g.cmd("rematch"))
	for _, user := range names[1:] {
		g.send(user, g.cmd("respond"))
	}
	if g.v.Hand.Number != 2 || g.v.Hand.Starter != h.Sangong.NextDealer || g.v.Hand.Sangong.Phase != "bet" {
		t.Fatal("wrong next hand")
	}
	g.fail("D", BattleCommand{SangongGame: true, Action: "reveal", Code: v.Code, RequestID: "late", Version: v.Version, HandNo: 1}, ErrVersionConflict)
	settle := g.cmd("settle")
	settle.Cents = 50
	v = g.send("A", settle)
	if v.Final.Excluded != 2 || len(v.Final.Rows) != 6 || v.Final.Cents != 50 {
		t.Fatal("bad statement", v.Final)
	}
	for _, row := range v.Final.Rows {
		if row.Amount != int64(row.Net)*50 {
			t.Fatal("conversion", row)
		}
	}
	g.send("A", settle)
	hist, err := g.s.ListGameHistory(g.ctx, "B", HistoryOptions{})
	if err != nil || hist.Total != 1 || hist.Matches[0].GameType != "sangong" {
		t.Fatal(hist, err)
	}
}

func TestSangongSixSecondReveal(t *testing.T) {
	for _, points := range []bool{false, true} {
		t.Run(fmt.Sprintf("points=%t", points), func(t *testing.T) {
			g := newSangongFixture(t, 3, points)
			g.bet("B", 2)
			v := g.bet("C", 3)
			at := v.Hand.Sangong.RevealAt
			if v.Hand.Deadline != at+6000 || v.Hand.Sangong.Timed != points {
				t.Fatal("reveal clock depended on betting timer", v.Hand)
			}
			g.now = at
			if !points {
				for _, action := range []string{"return", "close", "settle"} {
					c := g.cmd(action)
					c.Cents = 100
					g.fail("A", c, ErrInvalidState)
				}
			}
			g.now = at + 5999
			v = g.send("B", g.cmd("reveal"))
			if v.Hand.Deadline != at+6000 || !v.Hand.Players[1].Seen || v.Hand.Players[0].Seen || v.Hand.Players[2].Seen {
				t.Fatal("manual reveal delayed the deadline or revealed other seats", v.Hand)
			}
			// Six concurrent phones/devices at the exact cutoff must see a
			// single settlement, including the one earlier manual reveal.
			g.now = at + 6000
			type result struct {
				view BattleView
				err  error
			}
			results := make(chan result, 6)
			for _, user := range []string{"A", "B", "C", "C", "B", "A"} {
				c := g.cmd("sync")
				go func() {
					view, _, err := g.s.Battle(g.ctx, "u:"+user, c)
					results <- result{view, err}
				}()
			}
			for range 6 {
				got := <-results
				r := got.view
				if got.err != nil || r.Version != v.Version+1 || len(r.Records) != 1 || r.Hand.Turn >= 0 || r.Hand.Deadline != 0 {
					t.Fatalf("timeout: %+v", got)
				}
				reveals := 0
				for _, e := range r.Records[0].Events {
					if e.Kind == "reveal" {
						reveals++
						if e.Seat == 1 && e.At != at+5999 || e.Seat != 1 && e.At != at+6000 {
							t.Fatal("wrong reveal time", e)
						}
					}
				}
				if reveals != 3 || points && r.Match.Completed != 1 {
					t.Fatal("duplicate or missing settlement")
				}
				for _, p := range r.Hand.Players {
					if !p.Seen || p.Kind == "" || len(p.Cards) != 3 {
						t.Fatal("missing public cards", p)
					}
				}
			}
		})
	}
}

func TestSangongOfflineAutoReveal(t *testing.T) {
	g := newSangongFixture(t, 3, false)
	g.bet("B", 15)
	v := g.bet("C", 20)
	g.now = v.Hand.Deadline + 3500
	if err := g.s.CloseIdleRooms(g.ctx); err != nil {
		t.Fatal(err)
	}
	var raw []byte
	if err := g.s.store.db.QueryRowContext(g.ctx, "SELECT state FROM battle_rooms WHERE code=? AND match_poll_ms IS NULL", v.Code).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var r battleRoom
	if err := json.Unmarshal(raw, &r); err != nil || len(r.Records) != 1 || r.Hand.Sangong.Phase != "done" {
		t.Fatal("offline table did not settle", err, r.Hand)
	}
	for _, e := range r.Hand.Events {
		if (e.Kind == "reveal" || e.Kind == "end") && e.At != v.Hand.Deadline {
			t.Fatal("late wake-up extended the window", e)
		}
	}
	reconnected := g.send("C", g.cmd("sync"))
	if reconnected.Version != v.Version+1 || len(reconnected.Records) != 1 {
		t.Fatal("reconnect repeated settlement")
	}
}

func TestSangongKeepPublishedDeadlineAfterUpgrade(t *testing.T) {
	g := newSangongFixture(t, 3, false)
	g.bet("B", 15)
	v := g.bet("C", 20)
	// The previous version gave this table five seconds to reveal.
	deadline := v.Hand.Sangong.RevealAt + 5000
	g.exec(`UPDATE battle_rooms SET state=json_set(CAST(state AS TEXT),'$.hand.deadline',?) WHERE code=?`, deadline, v.Code)
	g.now = deadline - 1
	if view := g.send("B", g.cmd("sync")); view.Hand.Deadline != deadline || view.Version != v.Version {
		t.Fatal("sync changed the published deadline")
	}
	g.now = deadline
	if view := g.send("A", g.cmd("sync")); len(view.Records) != 1 || view.Hand.Sangong.Phase != "done" {
		t.Fatal("an in-flight hand gained extra time")
	}
}

func TestSangongLateRevealAfterUpgrade(t *testing.T) {
	g := newSangongFixture(t, 3, false)
	g.bet("B", 15)
	v := g.bet("C", 20)
	late := g.cmd("reveal")
	// The old client had an untimed table. A restart cannot create a new
	// six-second window based on the time a player comes back.
	g.exec(`UPDATE battle_rooms SET state=json_set(CAST(state AS TEXT),'$.hand.deadline',0) WHERE code=?`, v.Code)
	g.now = v.Hand.Sangong.RevealAt + 7000
	g.fail("B", late, ErrVersionConflict)
	done := g.send("A", g.cmd("sync"))
	if done.Version != v.Version+1 || len(done.Records) != 1 {
		t.Fatal("late peek did not commit the timeout")
	}
	for _, e := range done.Hand.Events {
		if e.Kind == "reveal" && e.At != v.Hand.Sangong.RevealAt+6000 {
			t.Fatal("deadline reset on restart", e)
		}
	}
}

func TestSangongCancelReconfigureAndExit(t *testing.T) {
	g := newSangongFixture(t, 4, false)
	old := g.cmd("bet")
	old.Wager = 1
	g.now += 60000
	if g.send("B", g.cmd("sync")).Hand.Players[1].Paid != 0 {
		t.Fatal("untimed hand automatically wagered")
	}
	g.fail("B", g.cmd("return"), ErrForbidden)
	g.send("A", g.cmd("return"))
	g.send("B", g.cmd("ready"))
	config := g.cmd("configure")
	config.Limit, config.Title, config.Sangong = 4, g.v.Title, &SangongRules{Bank: "rotate", Timed: true}
	config.Cap = 10000
	g.fail("A", config, ErrInvalidInput)
	config.Cap = 9999
	v := g.send("A", config)
	if v.Members[1].Ready || v.Sangong.Bank != "rotate" || v.ConfigNotice.Before.Sangong.Bank != "nine" || v.ConfigNotice.After.Sangong.Bank != "rotate" {
		t.Fatal("lost rule notice or approval carried over")
	}
	for _, user := range []string{"B", "C", "D"} {
		g.send(user, g.cmd("ready"))
	}
	g.send("A", g.cmd("start"))
	g.fail("B", old, ErrVersionConflict)
	g.bet("B", 9999)
	g.now += turnMS
	v = g.send("C", g.cmd("sync"))
	if v.Hand.Sangong.Phase != "reveal" || v.Hand.Players[2].Paid != 1 || v.Hand.Players[1].Paid != 9999 {
		t.Fatal(v.Hand)
	}
	g.now = v.Hand.Deadline
	done := g.send("A", g.cmd("sync"))
	if done.Hand.Turn != -1 || done.Hand.Sangong.NextDealer != 1 {
		t.Fatal(done.Hand)
	}
	g.send("A", g.cmd("rematch"))
	g.send("B", g.cmd("respond"))
	if !g.send("B", g.cmd("leave")).Left {
		t.Fatal("accepted guest could not leave")
	}
	v = g.send("A", g.cmd("sync"))
	if v.Hand != nil || len(v.Members) != 3 || v.Members[1].Name != "C" {
		t.Fatal(v)
	}
	for _, user := range []string{"C", "D"} {
		g.send(user, g.cmd("ready"))
	}
	g.send("A", g.cmd("start"))
	if g.v.Hand.Starter != 1 {
		t.Fatal("removed seat changed rotation")
	}
	g.now += turnMS * 3
	g.send("A", g.cmd("sync"))
	g.send("A", g.cmd("rematch"))
	no := g.cmd("respond")
	no.Yes = false
	if !g.send("C", no).Left {
		t.Fatal("declining a rematch must release the seat")
	}
	if !g.send("C", no).Left {
		t.Fatal("retrying a lost decline response must still return left")
	}
	v = g.send("A", g.cmd("sync"))
	if len(v.Members) != 2 || len(v.Records) != 2 || v.Hand != nil {
		t.Fatal("decline corrupted the ledger")
	}
}

func TestSangongMultiplierConfigAndHistory(t *testing.T) {
	g := newSangongFixture(t, 3, false)
	// An already dealt hand on an older server has no multiplier snapshot.
	g.exec(`UPDATE battle_rooms SET state=json_remove(CAST(state AS TEXT),
	 '$.sangong.xs','$.sangong.xMode','$.hand.sangong.xs','$.hand.sangong.xMode') WHERE code=?`, g.v.Code)
	g.bet("B", 15)
	g.bet("C", 20)
	g.now = g.v.Hand.Sangong.RevealAt
	for _, user := range []string{"A", "B", "C"} {
		g.send(user, g.cmd("reveal"))
	}
	first := g.v.Records[0]
	for _, p := range first.Players[1:] {
		if p.Net != p.Paid && p.Net != -p.Paid {
			t.Fatal("retroactively multiplied an old hand", p)
		}
	}
	g.send("A", g.cmd("return"))
	g.send("B", g.cmd("ready"))
	cfg := g.cmd("configure")
	cfg.Title, cfg.Limit, cfg.Cap = g.v.Title, g.v.Limit, g.v.Cap
	for _, invalid := range []SangongRules{
		{Bank: "nine", XMode: "off"},
		{Bank: "nine", XMode: "nine"},
		{Bank: "nine", XMode: "eight", Xs: []int{2, 3, 4, 5, 6, 7}},
		{Bank: "nine", XMode: "custom"},
		{Bank: "nine", XMode: "custom", Xs: []int{2, 3, 4, 5, 5}},
		{Bank: "nine", XMode: "custom", Xs: []int{2, 3, 4, 5, 5, 6, 7}},
		{Bank: "nine", XMode: "custom", Xs: []int{1, 3, 4, 5, 5, 6}},
		{Bank: "nine", XMode: "custom", Xs: []int{2, 3, 4, 5, 100, 6}},
	} {
		cfg.Sangong = &invalid
		g.fail("A", cfg, ErrInvalidInput)
	}
	cfg.Sangong = &SangongRules{Bank: "nine", XMode: "custom", Xs: []int{2, 3, 4, 5, 5, 99}}
	g.fail("B", cfg, ErrForbidden)
	v := g.send("A", cfg)
	if v.Members[1].Ready || v.ConfigNotice == nil || !v.ConfigNotice.After.Sangong.equal(*cfg.Sangong) {
		t.Fatal("lost notice or did not clear ready state", v.ConfigNotice)
	}
	cfg.Version, cfg.RequestID = v.Version, "unchanged"
	g.fail("A", cfg, ErrInvalidInput)
	cfg.Sangong.Xs[5] = 10
	if v.Sangong.Xs[5] != 99 {
		t.Fatal("room shares mutable request data")
	}
	g.send("B", g.cmd("ready"))
	g.send("C", g.cmd("ready"))
	v = g.send("A", g.cmd("start"))
	if v.Hand.Sangong.XMode != "custom" || v.Hand.Sangong.maxFactor() != 99 || v.Records[0].Sangong.maxFactor() != 1 {
		t.Fatal("incorrect history after reconfiguration")
	}
}

func TestSangongFinishOnlyCanReleaseStalledFirstHand(t *testing.T) {
	g := newSangongFixture(t, 3, false)
	closeRoom := g.cmd("close")
	closeRoom.FinishOnly = true
	g.fail("C", closeRoom, ErrForbidden)
	if v := g.send("A", closeRoom); !v.Left || v.Hand != nil || len(v.Records) != 0 {
		t.Fatal("an unplayed first hand was scored or left open")
	}
}

func TestSangongMatchFundsAndLeave(t *testing.T) {
	g := newSangongFixture(t, 3, true)
	if g.v.Hand.Players[1].MaxBet != 10 || g.v.Hand.Players[1].Reserved != 60 || g.v.Hand.Players[0].Reserved != 120 {
		t.Fatal("bank not covered")
	}
	g.fail("A", g.cmd("settle"), ErrInvalidState)
	tooMuch := g.cmd("bet")
	tooMuch.Wager = 11
	g.fail("B", tooMuch, ErrInvalidInput)
	c := testPropRequest("battle", g.v.Code, "u:A")
	c.Epoch = g.v.VoiceEpoch
	if _, err := g.sendMatchProp(c); !errors.Is(err, ErrForbidden) {
		t.Fatalf("wrong-game prop: %v", err)
	}
	c.Sangong = true
	if _, err := g.sendMatchProp(c); !errors.Is(err, miniadmin.ErrInsufficient) {
		t.Fatalf("spent guarantee: %v", err)
	}
	if p := g.bet("B", 9).Hand.Players; p[1].Reserved != 54 || p[0].Reserved != 114 {
		t.Fatal("reservation did not shrink after placing wager", p)
	}
	out, err := g.sendMatchProp(c)
	if err != nil || out.Balance != 5 || out.Charged != 1 {
		t.Fatalf("released difference: %+v %v", out, err)
	}
	g.send("A", g.cmd("sync"))
	left := g.send("C", g.cmd("leave"))
	if !left.Match.Players[left.MatchID].Leaving || left.Hand.Players[2].Paid != 1 {
		t.Fatal("leaving did not delegate")
	}
	g.now = left.Hand.Sangong.RevealAt
	v := g.send("A", g.cmd("sync"))
	if !v.Hand.Players[2].Seen || v.Hand.Players[0].Seen {
		t.Fatal("wrong auto-reveal")
	}
	g.send("A", g.cmd("reveal"))
	v = g.send("B", g.cmd("reveal"))
	if !v.Match.Done || v.Match.Completed != 1 || v.Final == nil || len(v.Records) != 1 {
		t.Fatal("match not settled", v)
	}
	total := 0
	for i, m := range v.Members {
		amount := 120 + int(v.Records[0].Players[i].Net)
		if i == 0 {
			amount--
		}
		if amount < 0 || v.Match.stack(m.ID) != amount {
			t.Fatal("bad stack", amount, v.Match)
		}
		matchWallet(t, g.holdemTestTable, g.admin, m.Name, amount, 0)
		total += amount
	}
	if total != 359 {
		t.Fatal("unexpected net", total)
	}
	g.count("mini_match_holds", 0)
}

func TestSangongPointsTenHands(t *testing.T) {
	g := newSangongFixture(t, 3, true)
	for round := 1; round <= 10; round++ {
		if round > 1 {
			g.send("A", g.cmd("rematch"))
			g.send("B", g.cmd("respond"))
			g.send("C", g.cmd("respond"))
		}
		h := g.v.Hand
		if h == nil || h.Number != round || !h.Sangong.Timed || h.Deadline == 0 {
			t.Fatal("bad start", round, h)
		}
		g.now += turnMS * 3
		v := g.send("A", g.cmd("sync"))
		if v.Match.Completed != round || v.Match.Done != (round == 10) {
			t.Fatal("bad completion", round, v.Match)
		}
		sum := 0
		for _, p := range v.Match.Players {
			if p.Balance < 0 || p.Settled != (round == 10) {
				t.Fatal("invalid wallet", round, p)
			}
			sum += p.Balance
		}
		if sum != 360 {
			t.Fatal("match did not conserve points", round, sum)
		}
	}
	g.count("mini_match_holds", 0)
}

func TestSangongPointsDealerCoverage(t *testing.T) {
	r := testBattle(t, 4)
	r.Sangong = &SangongRules{Bank: "rotate", Timed: true}
	r.Match = newPointsMatch()
	for _, seat := range r.Members {
		r.Match.Players[seat.ID] = &MatchPlayer{BattleSeat: seat, Balance: 120}
	}
	// The next dealer will have 6 points left but needs 18 to cover three opponents.
	next := r.Match.Players[r.Members[1].ID]
	next.Balance = 12
	// The 333 goes to the host as the deck is dealt in three passes.
	cards := [][]int{{1, 0, 2}, {3, 14, 4}, {5, 6, 27}, {7, 8, 9}}
	if err := r.beginSangong(100, cards); err != nil {
		t.Fatal(err)
	}
	if p := r.Hand.Players; p[1].MaxBet != 2 || p[2].MaxBet != 6 || p[0].Reserved != 84 {
		t.Fatal("insufficient protection for a small stack", p)
	}
	if !r.advanceSangong(100+turnMS*3) || next.Balance != 6 || !r.matchComplete() {
		t.Fatal("rematch offered without dealer funds", r.Match)
	}
	if err := r.beginSangong(100+turnMS*3, cards); !errors.Is(err, ErrMatchLow) {
		t.Fatal("an underfunded dealer started a hand", err)
	}
}

func TestSangongPointsCustomCoverage(t *testing.T) {
	r := testBattle(t, 3)
	r.Hand = nil
	r.Sangong = &SangongRules{Bank: "rotate", Timed: true, XMode: "custom", Xs: []int{12, 3, 4, 5, 5, 6}}
	r.Match = newPointsMatch()
	for i, seat := range r.Members {
		r.Match.Players[seat.ID] = &MatchPlayer{BattleSeat: seat, Balance: []int{23, 12, 12}[i]}
	}
	// Both opponents have 8 points. The largest multiplier is *not* on 333.
	cards := [][]int{{0, 10, 9}, {7, 11, 23}, {8, 6, 19}}
	checkLow := func() {
		t.Helper()
		if r.sangongCanContinue() || !errors.Is(r.beginSangong(0, cards), ErrMatchLow) || r.Hand != nil {
			t.Fatal("a seat cannot cover the highest multiplier")
		}
	}
	checkLow()
	r.Match.Players[r.Members[0].ID].Balance = 24
	r.Match.Players[r.Members[1].ID].Balance = 11
	checkLow()
	r.Match.Players[r.Members[1].ID].Balance = 12
	if err := r.beginSangong(0, cards); err != nil {
		t.Fatal(err)
	}
	if p := r.Hand.Players; p[0].Reserved != 24 || p[1].MaxBet != 1 || p[1].Reserved != 12 {
		t.Fatal("bad custom reservation", p)
	}
	if !r.advanceSangong(3*turnMS) || r.Match.stack(r.Members[0].ID) != 0 || !r.matchComplete() {
		t.Fatal("custom auto-settlement", r.Match)
	}
}

func TestSangongPointsRematchTimeoutAndHistory(t *testing.T) {
	g := newSangongFixture(t, 4, true)
	g.now += turnMS * 3
	g.send("A", g.cmd("sync"))
	g.send("A", g.cmd("rematch"))
	g.send("C", g.cmd("respond"))
	g.send("D", g.cmd("respond"))
	g.now += matchInviteMS
	v := g.send("A", g.cmd("sync"))
	if v.Match.Done || len(v.Members) != 3 || v.Hand.Number != 2 || v.Hand.Sangong.Phase != "bet" {
		t.Fatal("failed to reseat", v)
	}
	g.now += turnMS * 3
	g.send("A", g.cmd("sync"))
	v = g.send("A", g.cmd("settle"))
	if !v.Match.Done || v.Match.Completed != 2 || v.Final.Cents != 0 {
		t.Fatal("wrong final", v)
	}
	for _, name := range []string{"A", "B", "C", "D"} {
		history, err := g.s.ListGameHistory(g.ctx, name, HistoryOptions{})
		if err != nil || history.Total != 1 || history.Matches[0].GameType != "sangong" {
			t.Fatal(history, err)
		}
		var details battleHistoryDetails
		if err = json.Unmarshal(history.Matches[0].Details, &details); err != nil || !details.PointsMatch || (details.Completed == 1) != (name == "B") {
			t.Fatal("history leaked after departure", details, err)
		}
	}
	g.count("mini_match_holds", 0)
}
