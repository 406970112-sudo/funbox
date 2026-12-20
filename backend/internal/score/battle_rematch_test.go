package score

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"
)

func TestBattleRematchDeadline(t *testing.T) {
	for n := 3; n <= 8; n++ {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			r := testBattle(t, n)
			r.finish(500, "比牌")
			if err := r.apply(0, BattleCommand{Action: "rematch"}, 1000); err != nil {
				t.Fatal(err)
			}
			r.Version++
			accept := BattleCommand{Action: "respond", Poll: r.Continue.ID, Yes: true}
			if err := r.apply(n-1, accept, 30999); err != nil {
				t.Fatal(err)
			}
			r.Version++
			if r.expire(30999) || len(r.Members) != n {
				t.Fatal("removed a seat before 30 seconds")
			}
			if !r.expire(31000) || r.Hand != nil || r.Continue != nil || r.LobbyVersion != 3 {
				t.Fatal("the invitation should expire at 30 seconds and return to the lobby")
			}
			if !slices.Equal(r.Actors, []string{"P0", fmt.Sprint("P", n-1)}) ||
				len(r.Members) != 2 || r.Members[1].ID != n || r.Members[1].Ready || !r.Members[0].Ready {
				t.Fatalf("only accepted seats should remain, in seating order: %v %+v", r.Actors, r.Members)
			}
			if len(r.Records) != 1 || len(r.Records[0].Players) != n || r.expire(60000) {
				t.Fatal("timeout must preserve scores and fire only once")
			}
		})
	}
}

func TestBattleRematchRestoreAfterTimeout(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	var room BattleView
	play := func(who string, cmd BattleCommand) {
		t.Helper()
		cmd.Code, cmd.RequestID, cmd.Version = room.Code, cmd.Action, room.Version
		var err error
		room, _, err = s.Battle(ctx, who, cmd)
		if err != nil {
			t.Fatal(who, cmd.Action, err)
		}
	}
	play("A", BattleCommand{Action: "create", Title: "续局", Name: "A", Password: "1234", Limit: 4, Cap: 10})
	invite := room.Invite
	for _, actor := range []string{"B", "C", "D"} {
		play(actor, BattleCommand{Action: "join", Name: actor, Invite: invite})
		play(actor, BattleCommand{Action: "ready", Yes: true})
	}
	play("A", BattleCommand{Action: "start"})
	now = now.Add(2 * time.Minute)
	play("A", BattleCommand{Action: "sync"})
	play("A", BattleCommand{Action: "rematch"})
	poll := room.Continue.ID
	now = now.Add(5 * time.Second)
	play("C", BattleCommand{Action: "respond", Poll: poll, Yes: true})
	before := room
	s = NewService(s.store, []byte("test-score-signing-key-with-enough-bytes"), battleLifetime)
	s.now = func() time.Time { return now }
	now = now.Add(25 * time.Second)
	if _, err := s.BattleVoiceSeat(ctx, "B", room.Code); !errors.Is(err, ErrForbidden) {
		t.Errorf("expired table still allows voice access: %v", err)
	}
	late := BattleCommand{Action: "respond", Code: room.Code, Poll: poll, Yes: true, RequestID: "late"}
	gone, recipients, err := s.Battle(ctx, "B", late)
	if err != nil || !gone.Left || gone.Members != nil || gone.Hand != nil || gone.Records != nil {
		t.Fatalf("late reply should only receive a departure: %+v %v", gone, err)
	}
	slices.Sort(recipients)
	if !slices.Equal(recipients, []string{"A", "B", "C", "D"}) {
		t.Fatalf("all devices need the timeout notification: %v", recipients)
	}
	play("C", BattleCommand{Action: "sync"})
	if room.Version != before.Version+1 || room.IdleUntil != before.IdleUntil || room.Me != 1 ||
		len(room.Members) != 2 || room.Members[1].Name != "C" || room.Continue != nil || room.Hand != nil {
		t.Fatal("stale seat, repeated expiration or extended idle deadline", room)
	}
	for _, actor := range []string{"B", "D"} {
		if _, _, err := s.Battle(ctx, actor, BattleCommand{Action: "sync", Code: room.Code}); !errors.Is(err, ErrForbidden) {
			t.Fatalf("missing removal of %s: %v", actor, err)
		}
	}
	play("A", BattleCommand{Action: "settle", Cents: 100})
	if len(room.Final.Rows) != 4 {
		t.Fatal("timed-out players lost their settlement")
	}
}
