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

type sichuanTestRoom struct {
	*holdemTestTable
	admin  *miniadmin.Store
	view   BattleView
	prefix string
}

func startSichuanRoom(t *testing.T, points bool) *sichuanTestRoom {
	t.Helper()
	return startSichuanWithCredits(t, points, 0)
}

func startSichuanWithCredits(t *testing.T, points bool, extraDays int) *sichuanTestRoom {
	t.Helper()
	g := &sichuanTestRoom{prefix: "g:"}
	if points {
		g.prefix = "u:"
		g.holdemTestTable, g.admin = matchFixture(t)
		if amount, err := g.admin.Sign(g.ctx, "D", g.s.now()); err != nil || amount != 20 {
			t.Fatal(amount, err)
		}
		for day := 1; day <= extraDays; day++ {
			for _, name := range []string{"A", "B", "C", "D"} {
				if _, err := g.admin.Sign(g.ctx, name, g.s.now().AddDate(0, 0, -day)); err != nil {
					t.Fatal(err)
				}
			}
		}
	} else {
		g.holdemTestTable = &holdemTestTable{t: t, s: newTestService(t), ctx: context.Background(), now: 1700000000000}
		g.s.now = func() time.Time { return time.UnixMilli(g.now) }
	}
	create := g.cmd("create")
	create.Name, create.Title, create.Password = "A", "川麻茶馆", "123456"
	create.Rules = &SichuanRules{Base: 1, Cap: 1, Exchange: true}
	host := g.send("A", create)
	if host.Me != 0 || host.Limit != 4 || len(host.Invite) == 0 || host.Rules == nil || *host.Rules != *create.Rules {
		t.Fatalf("bad lobby: %+v", host)
	}
	for _, name := range []string{"B", "C", "D"} {
		if name == "D" {
			g.expectError("A", g.cmd("start"), ErrInvalidState)
		}
		join := g.cmd("join")
		join.Name, join.Invite, join.Code = name, host.Invite, ""
		g.send(name, join)
		g.send(name, g.cmd("ready"))
	}
	g.send("A", g.cmd("start"))
	if g.table().Phase != "swap" || len(g.table().Hand) != 14 || g.table().Remaining != 55 {
		t.Fatalf("not dealt: %+v", g.view)
	}
	return g
}

func (g *sichuanTestRoom) cmd(action string) BattleCommand {
	g.seq++
	c := BattleCommand{
		Sichuan: true, Action: action, Code: g.view.Code, Version: g.view.Version,
		Yes: true, RequestID: fmt.Sprintf("sichuan-%d", g.seq), PointsMatch: g.admin != nil,
	}
	if h, ok := g.view.Table.(SichuanHandView); ok {
		c.HandNo, c.ActionID = h.Number, h.ActionID
	}
	if v := g.view.Continue; v != nil {
		c.Poll = v.ID
	}
	return c
}

func (g *sichuanTestRoom) table() SichuanHandView {
	g.t.Helper()
	h, ok := g.view.Table.(SichuanHandView)
	if !ok {
		g.t.Fatalf("no table in room v%d: %+v", g.view.Version, g.view)
	}
	return h
}

func (g *sichuanTestRoom) send(name string, c BattleCommand) BattleView {
	g.t.Helper()
	v, _, err := g.s.Battle(g.ctx, g.prefix+name, c)
	if err != nil {
		g.t.Fatalf("%s %s v%d: %v", name, c.Action, c.Version, err)
	}
	g.view = v
	return v
}

func (g *sichuanTestRoom) expectError(name string, c BattleCommand, want error) {
	g.t.Helper()
	_, _, got := g.s.Battle(g.ctx, g.prefix+name, c)
	if !errors.Is(got, want) {
		g.t.Fatalf("%s %s: got %v, want %v", name, c.Action, got, want)
	}
}

// Advance multiple missed deadlines at a time. Occasional manual interaction
// keeps this separate from the whole-room inactivity policy.
func (g *sichuanTestRoom) finishDeal() {
	g.t.Helper()
	for k := 0; k < 20; k++ {
		g.now += 8 * turnMS
		g.send("A", g.cmd("sync"))
		// A player who goes out receives only their private match statement.
		if g.view.Final != nil || g.view.Match != nil && g.view.Match.Done || g.table().Done {
			return
		}
		c := g.cmd("auto")
		c.Yes = !g.view.Auto
		g.send("A", c)
	}
	g.t.Fatal("missed deadlines did not finish the hand")
}

func TestSichuanRoomConcurrentExchangeAndReconnect(t *testing.T) {
	g := startSichuanRoom(t, false)
	g.expectError("A", BattleCommand{Action: "sync", Code: g.view.Code}, ErrRoomNotFound)
	g.expectError("A", g.cmd("look"), ErrInvalidState)
	g.expectError("other", g.cmd("sync"), ErrForbidden)
	initial := g.view.Version
	var commands [4]BattleCommand
	players := []string{"A", "B", "C", "D"}
	for i, name := range players {
		v := g.send(name, g.cmd("sync"))
		h := g.table()
		wire, err := json.Marshal(v)
		if err != nil || strings.Contains(string(wire), `"Wall"`) || strings.Contains(string(wire), `"Offer"`) ||
			strings.Contains(string(wire), `"Actors"`) || strings.Contains(string(wire), `"cards"`) {
			t.Fatalf("private state on wire: %s (%v)", wire, err)
		}
		if v.Me != i || len(h.Hand) != h.Players[i].Count || h.Players[i].Hand != nil || len(h.Suggest) != 3 {
			t.Fatalf("bad private hand for %s: %+v", name, h)
		}
		commands[i] = g.cmd("exchange")
		commands[i].Tiles = h.Suggest
	}
	// All four clients submit against exactly the same room version.
	results := make(chan error, 4)
	for i, name := range players {
		go func(name string, c BattleCommand) {
			_, _, err := g.s.Battle(g.ctx, g.prefix+name, c)
			results <- err
		}(name, commands[i])
	}
	for range players {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	for i, name := range players {
		v := g.send(name, g.cmd("sync"))
		h := g.table()
		if v.Version != initial+4 || h.Phase != "lack" || !slices.Equal(h.Gained, commands[(i+1)%4].Tiles) {
			t.Fatalf("exchange for %s: %+v", name, v)
		}
	}
	if replay := g.send("A", commands[0]); replay.Version != initial+4 {
		t.Fatal("receipt replay changed room")
	}
	stale := g.cmd("lack")
	stale.ActionID, stale.Tiles = commands[0].ActionID, []int{2}
	g.expectError("A", stale, ErrVersionConflict)
	lack := g.cmd("lack")
	lack.Tiles = g.table().Suggest
	g.send("A", lack)
	// Rehydrate through a new service over the same database.
	g.s = NewService(g.s.store, []byte("test-score-signing-key-with-enough-bytes"), 7*24*time.Hour)
	g.s.now = func() time.Time { return time.UnixMilli(g.now) }
	g.send("B", g.cmd("sync"))
	if h := g.table(); !h.Players[0].Ready || h.Players[0].Lack >= 0 {
		t.Fatal("hidden selection did not survive reconnect")
	}
	deadline := g.table().Deadline
	g.now = deadline + 2*turnMS
	g.send("A", g.cmd("sync"))
	if h := g.table(); h.Deadline != g.now+turnMS || h.ActionID != lack.ActionID+3 || h.Players[0].Lack != lack.Tiles[0] {
		t.Fatalf("wrong clock catchup: %+v", h)
	}
	g.finishDeal()
	if g.view.Hand.Turn >= 0 || len(g.view.Records) != 1 || !g.table().Done {
		t.Fatalf("not finished: %+v", g.view)
	}
	g.send("A", g.cmd("rematch"))
	for _, name := range players[1:] {
		g.send(name, g.cmd("respond"))
	}
	if h := g.table(); h.Number != 2 || h.Phase != "swap" || h.Dealer != 1 || g.view.Continue != nil || g.view.Auto {
		t.Fatalf("automatic rematch after consent failed: %+v", h)
	}
	g.finishDeal()
	g.send("A", g.cmd("rematch"))
	no := g.cmd("respond")
	no.Yes = false
	if v := g.send("C", no); !v.Left {
		t.Fatal("declining player still seated")
	}
	g.send("A", g.cmd("sync"))
	if len(g.view.Members) != 3 || g.view.Continue != nil || g.view.Hand != nil || g.view.Table != nil {
		t.Fatalf("decline did not restore lobby: %+v", g.view)
	}
	g.expectError("A", g.cmd("start"), ErrInvalidState)
	done := g.send("A", g.cmd("settle"))
	if len(done.Records) != 2 || done.Final == nil || len(done.Final.Rows) != 4 || done.Final.Cents != 0 || len(done.Final.Transfers) != 0 {
		t.Fatalf("unexpected ordinary statement: %+v", done)
	}
	edit := g.cmd("configure")
	edit.Title, edit.Rules = done.Title, &SichuanRules{Base: 20, Cap: 5}
	g.expectError("A", edit, ErrInvalidState)
}

func TestSichuanRoomPointsRematch(t *testing.T) {
	g := startSichuanRoom(t, true)
	for _, name := range []string{"A", "B", "C", "D"} {
		matchWallet(t, g.holdemTestTable, g.admin, name, 0, 20)
	}
	g.expectError("A", g.cmd("settle"), ErrInvalidState)
	g.finishDeal()
	if g.view.Match.Completed != 1 || g.view.Match.Done || !g.table().Done {
		t.Fatalf("first points hand: %+v", g.view.Match)
	}
	g.send("A", g.cmd("rematch"))
	for _, name := range []string{"D", "B", "C"} {
		g.send(name, g.cmd("respond"))
	}
	if g.table().Number != 2 || g.view.Match.Completed != 1 || g.view.Continue != nil {
		t.Fatal("points rematch did not start")
	}
	g.finishDeal()
	g.send("A", g.cmd("rematch"))
	g.send("B", g.cmd("respond"))
	no := g.cmd("respond")
	no.Yes = false
	g.send("D", no)
	v := g.send("A", g.cmd("sync"))
	if !v.Match.Done || v.Match.Completed != 2 || v.Continue != nil || v.Final == nil {
		t.Fatalf("points table did not stop after decline: %+v", v)
	}
	for i, member := range v.Members {
		balance := 20 + int(v.Records[0].Players[i].Net+v.Records[1].Players[i].Net)
		if balance < 0 || v.Match.stack(member.ID) != balance {
			t.Fatalf("bad balance %d: %+v", balance, member)
		}
		w := matchWallet(t, g.holdemTestTable, g.admin, member.Name, balance, 0)
		if balance != 20 && (w.History[0].Source != "match-sichuan" || w.History[0].Delta != balance-20) {
			t.Fatalf("wrong wallet source: %+v", w.History)
		}
		history, err := g.s.ListGameHistory(g.ctx, member.Name, HistoryOptions{})
		if err != nil || history.Total != 1 || history.Matches[0].GameType != "sichuan" {
			t.Fatal("incorrect history", history, err)
		}
	}
	g.count("mini_match_holds", 0)
}

func TestSichuanRoomTrusteeAndRuleChanges(t *testing.T) {
	g := startSichuanRoom(t, false)
	h := g.table()
	offer := g.cmd("exchange")
	offer.Tiles = h.Suggest
	g.send("A", g.cmd("auto"))
	g.expectError("A", offer, ErrVersionConflict)
	g.now += 1200
	g.send("B", g.cmd("sync"))
	if !g.table().Players[0].Ready || g.view.Auto || g.table().Deadline != h.Deadline {
		t.Fatal("trustee did not exchange privately within original time window")
	}
	manual := g.cmd("auto")
	manual.Yes = false
	g.send("A", manual)
	if g.view.Auto || len(g.table().Actions) != 0 {
		t.Fatal("trustee could not be cancelled or already answered twice")
	}
	g.finishDeal()
	g.send("A", g.cmd("return"))
	for _, name := range []string{"B", "C", "D"} {
		g.send(name, g.cmd("ready"))
	}
	beforeEdit := g.cmd("ready")
	edit := g.cmd("configure")
	edit.Title = g.view.Title
	edit.Rules = &SichuanRules{Base: 0, Cap: 6}
	g.expectError("A", edit, ErrInvalidInput)
	edit.Rules = &SichuanRules{Base: 30, Cap: 6, Sky: true}
	g.expectError("C", edit, ErrForbidden)
	v := g.send("A", edit)
	if *v.Rules != *edit.Rules || !v.Members[0].Ready || v.Members[1].Ready || v.Members[2].Ready || v.Members[3].Ready {
		t.Fatalf("rule change did not reset consent: %+v", v)
	}
	g.expectError("B", beforeEdit, ErrVersionConflict)
	g.expectError("A", g.cmd("start"), ErrInvalidState)
	for _, name := range []string{"B", "C", "D"} {
		g.send(name, g.cmd("ready"))
	}
	g.send("A", g.cmd("start"))
	if h = g.table(); h.Phase != "lack" || h.Number != 2 {
		t.Fatal("new hand did not use updated rules")
	}
}

func TestSichuanRoomPointsPropAndLeave(t *testing.T) {
	g := startSichuanRoom(t, true)
	c := testPropRequest("battle", g.view.Code, "u:A")
	price := 19
	c.Epoch, c.Price, c.Sichuan = g.view.VoiceEpoch, &price, true
	g.exec("UPDATE mini_prop_configs SET use_price=? WHERE prop_id='rose'", price)
	result, err := g.sendMatchProp(c)
	if err != nil || result.Charged != price || result.Balance != 1 {
		t.Fatal(result, err)
	}
	g.now += 1000
	c.Request = "second"
	if _, err = g.sendMatchProp(c); !errors.Is(err, miniadmin.ErrInsufficient) {
		t.Fatalf("unexpected second charge result: %v", err)
	}
	v := g.send("A", g.cmd("sync"))
	if p := v.Match.Players[v.MatchID]; p.Spent != 19 || p.Balance != 1 {
		t.Fatal("prop not deducted")
	}
	leaving := g.send("C", g.cmd("leave"))
	if !leaving.Auto || !leaving.Match.Players[leaving.MatchID].Leaving {
		t.Fatal("leaver was not placed in trustee mode")
	}
	g.expectError("C", g.cmd("auto"), ErrForbidden)
	g.finishDeal()
	v = g.send("B", g.cmd("sync"))
	if !v.Match.Done || v.Match.Completed != 1 || v.Final == nil || v.Table != nil {
		t.Fatalf("unfinished points table: %+v", v)
	}
	checkSichuanResult(t, v.Records)
	// The player who left receives the public reveal for the committed
	// hand through the scoped exit view, with no live table credentials.
	left := g.send("C", g.cmd("sync"))
	if left.Me != -1 || left.Table != nil || left.Invite != "" || !left.Match.Done {
		t.Fatal("leaver retained access to the table")
	}
	checkSichuanResult(t, left.Records)
	sum := 0
	for i, member := range v.Members {
		p := v.Match.Players[member.ID]
		if p.Balance < 0 || p.Balance != 20-p.Spent+int(v.Records[0].Players[i].Net) || len(p.Charges) != 0 {
			t.Fatalf("bad private receipt or balance: %+v", p)
		}
		sum += p.Balance
		matchWallet(t, g.holdemTestTable, g.admin, member.Name, p.Balance, 0)
	}
	if sum != 80-price {
		t.Fatal("points lost during settlement", sum)
	}
	g.count("mini_match_holds", 0)
	g.count("mini_match_prop_uses", 0)
	g.count("mini_prop_transactions", 1)
}

func checkSichuanResult(t *testing.T, records []BattleHand) {
	t.Helper()
	if len(records) == 0 {
		t.Fatal("no finished hand")
	}
	last := records[len(records)-1]
	result := last.Result
	if result == nil || !result.Done || result.Number != last.Number || result.Reason != last.Reason ||
		result.Drawn != 0 || result.Deadline != 0 || result.Win != nil || len(result.Hand) != 0 ||
		len(result.Actions)+len(result.Kongs)+len(result.Suggest)+len(result.Gained) != 0 {
		t.Fatalf("wrong public result: %+v", result)
	}
	for i, player := range result.Players {
		if player.Count == 0 || len(player.Hand) != player.Count ||
			float64(result.Net[i]) != last.Players[i].Net || (player.Won != nil) != last.Players[i].Won {
			t.Fatalf("seat %d: %+v", i, player)
		}
	}
	wire, err := json.Marshal(records)
	if err != nil || strings.Count(string(wire), `"result"`) != 1 || strings.Contains(string(wire), `"Wall"`) ||
		strings.Contains(string(wire), `"Balances"`) || strings.Contains(string(wire), `"Offer"`) ||
		strings.Contains(string(wire), `"Claims"`) {
		t.Fatalf("non-public or duplicated reveal: %s (%v)", wire, err)
	}
}

func TestSichuanTenthHandResultIsolation(t *testing.T) {
	// With one-point stakes and no meld claims, 120 points per seat
	// guarantees that the match reaches hand ten without an early exit.
	g := startSichuanWithCredits(t, true, 5)
	for hand := 1; hand <= 10; hand++ {
		g.finishDeal()
		if hand == 10 {
			break
		}
		if g.view.Match.Done || g.view.Records[hand-1].Result != nil {
			t.Fatal("premature settlement or duplicate hand details")
		}
		g.send("A", g.cmd("rematch"))
		for _, name := range []string{"B", "C", "D"} {
			g.send(name, g.cmd("respond"))
		}
	}
	v := g.send("C", g.cmd("sync"))
	if !v.Match.Done || v.Match.Completed != 10 || len(v.Records) != 10 || v.Table != nil || v.Final == nil {
		t.Fatalf("wrong tenth-hand settlement: %+v", v)
	}
	checkSichuanResult(t, v.Records)
	g.count("mini_match_holds", 0)
	// Exercise the exit snapshot boundary independently of the four-seat
	// rule that currently ends a match as soon as a participant leaves.
	room := battleRoom{BattleState: v.BattleState}
	room.Match.Players[v.MatchID].ExitHand = 9
	earlier := room.exitView(v.MatchID, g.now)
	wire, err := json.Marshal(earlier)
	if err != nil || len(earlier.Records) != 9 || strings.Contains(string(wire), `"result"`) {
		t.Fatal("an earlier exit was shown a later reveal")
	}
}

func TestSichuanRoomIdleFinishesDeal(t *testing.T) {
	for _, points := range []bool{false, true} {
		t.Run(fmt.Sprintf("points=%t", points), func(t *testing.T) {
			g := startSichuanRoom(t, points)
			// Nobody even chooses exchange tiles before all four disconnect.
			at := g.view.IdleUntil
			if at != g.now+roomIdleTimeout.Milliseconds() {
				t.Fatalf("wrong idle cutoff %d", at)
			}
			g.now = at + 1
			v := g.send("A", g.cmd("sync"))
			if v.Table != nil || v.Hand != nil || v.Final == nil || v.Final.Excluded != 0 ||
				v.Final.SettledAt != at || len(v.Records) != 1 || v.Records[0].Turn != -1 ||
				(v.Records[0].Reason != "三家已胡" && v.Records[0].Reason != "牌墙已空") {
				t.Fatalf("idle hand did not finish: %+v", v)
			}
			again := g.send("B", g.cmd("sync"))
			if again.Version != v.Version || again.Final == nil || again.Final.SettledAt != at {
				t.Fatal("reconnect settled a second time")
			}
			if points {
				if !v.Match.Done || v.Match.Completed != 1 {
					t.Fatalf("idle match: %+v", v.Match)
				}
				for i, member := range v.Members {
					matchWallet(t, g.holdemTestTable, g.admin, member.Name, 20+int(v.Records[0].Players[i].Net), 0)
				}
				g.count("mini_match_holds", 0)
				g.count("mini_game_results", 4)
			}
		})
	}
}
