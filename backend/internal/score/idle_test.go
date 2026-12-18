package score

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestScoreRoomIdleDeadline(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	create := func() CreateRoomResult {
		t.Helper()
		room, err := s.CreateRoom(ctx, "host", "房主", CreateRoomInput{Name: "牌局", MaxPlayers: 4, CentsPerPoint: 100})
		if err != nil {
			t.Fatal(err)
		}
		return room
	}
	waiting, playing := create(), create()
	now = now.Add(9 * time.Minute)
	guest, err := s.JoinRoom(ctx, JoinRoomInput{Code: playing.Room.Code, DisplayName: "小明"})
	if err != nil {
		t.Fatal(err)
	}
	started, err := s.StartRoom(ctx, playing.Actor, commandMeta("start", guest.Room))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.GetRoom(ctx, waiting.Actor); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Minute)
	if _, err = s.JoinRoom(ctx, JoinRoomInput{Code: waiting.Room.Code, DisplayName: "迟到"}); !errors.Is(err, ErrRoomNotFound) {
		t.Fatalf("late join: %v", err)
	}
	if _, err = s.PreviewInvite(ctx, "", InvitePreviewInput{InviteToken: waiting.InviteToken}); !errors.Is(err, ErrInviteInvalid) {
		t.Fatalf("expired preview: %v", err)
	}
	got, err := s.GetRoom(ctx, waiting.Actor)
	if err != nil || got.Status != RoomCancelled || got.Version != waiting.Room.Version+1 {
		t.Fatalf("waiting status %s version %d, %v", got.Status, got.Version, err)
	}
	now = now.Add(8 * time.Minute)
	gift, err := s.SubmitGifts(ctx, playing.Actor, commandMeta("gift", started), SubmitGiftsInput{Allocations: []GiftAllocationInput{{ToParticipantID: guest.Actor.ParticipantID, Points: 3}}})
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(10*time.Minute - time.Millisecond)
	if r, err := s.GetRoom(ctx, guest.Actor); err != nil || r.Status != RoomActive {
		t.Fatalf("early expiry %s, %v", r.Status, err)
	}
	now = now.Add(time.Millisecond)
	if _, err = s.StartRound(ctx, playing.Actor, commandMeta("late", gift), StartRoundInput{}); !errors.Is(err, ErrInvalidState) {
		t.Fatalf("late write: %v", err)
	}
	if _, err := s.StartRoom(ctx, playing.Actor, commandMeta("start", guest.Room)); !errors.Is(err, ErrInvalidState) {
		t.Fatalf("a replay returned an active snapshot after expiry: %v", err)
	}
	got, err = s.GetRoom(ctx, playing.Actor)
	if err != nil || got.Status != RoomCancelled || got.Version != gift.Version+1 || len(got.GiftBatches) != 1 || got.Settlement != nil {
		t.Fatalf("idle room lost its records or was settled: %+v, %v", got, err)
	}
}

func TestBattleIdleDeadline(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	create := BattleCommand{Action: "create", Title: "好友局", Name: "甲", Limit: 4, Cap: 10, Password: "1234", RequestID: "create"}
	r, _, err := s.Battle(ctx, "host", create)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(9 * time.Minute)
	join := BattleCommand{Action: "join", Name: "乙", Code: r.Code, Password: "1234", RequestID: "join"}
	if _, _, err = s.Battle(ctx, "guest", join); err != nil {
		t.Fatal(err)
	}
	now = now.Add(10*time.Minute - time.Millisecond)
	for _, cmd := range []BattleCommand{{Action: "sync", Code: r.Code}, create} {
		if _, _, err = s.Battle(ctx, "host", cmd); err != nil {
			t.Fatalf("early expiry: %v", err)
		}
	}
	now = now.Add(time.Millisecond)
	for _, cmd := range []BattleCommand{{Action: "sync", Code: r.Code}, {Action: "join", Invite: r.Invite, RequestID: "late", Name: "丙"}, join} {
		if _, _, err = s.Battle(ctx, "guest", cmd); !errors.Is(err, ErrRoomNotFound) {
			t.Fatalf("expired %s: %v", cmd.Action, err)
		}
	}
}

func TestIdleSweepSurvivesRestartAndCodeReuse(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now().Truncate(time.Second)
	s.now = func() time.Time { return now }
	score, err := s.CreateRoom(ctx, "host", "甲", CreateRoomInput{Name: "记分", MaxPlayers: 4, CentsPerPoint: 100})
	if err != nil {
		t.Fatal(err)
	}
	battle, _, err := s.Battle(ctx, "host", BattleCommand{Action: "create", RequestID: "1", Title: "对战", Name: "甲", Limit: 4, Cap: 10, Password: "1234"})
	if err != nil {
		t.Fatal(err)
	}
	// Upgrade a database that predates idle deadlines, then restart again.
	if _, err := s.store.db.Exec("UPDATE battle_rooms SET idle_until_ms=NULL; UPDATE score_rooms SET idle_until_ms=NULL"); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		now = now.Add(5 * time.Minute)
		if err := s.store.migrate(); err != nil {
			t.Fatal(err)
		}
		if err := s.CloseIdleRooms(ctx); err != nil {
			t.Fatal(err)
		}
	}
	var status string
	var events int
	if err := s.store.db.QueryRow(`SELECT status, (SELECT count(*) FROM score_room_events WHERE event_type='room.idle') FROM score_rooms WHERE id=?`, score.Room.ID).Scan(&status, &events); err != nil || status != "cancelled" || events != 1 {
		t.Fatalf("sweep: status %q, idle events %d: %v", status, events, err)
	}
	var invalidated bool
	if err := s.store.db.QueryRow(`SELECT invitation IS NULL FROM battle_rooms WHERE code=?`, battle.Code).Scan(&invalidated); err != nil || !invalidated {
		t.Fatalf("battle invitation not revoked: %v", err)
	}
	if _, _, err := s.Battle(ctx, "host", BattleCommand{Action: "sync", Code: battle.Code}); !errors.Is(err, ErrRoomNotFound) {
		t.Fatalf("idle battle still open: %v", err)
	}
	fresh, err := s.CreateRoom(ctx, "host", "甲", CreateRoomInput{Name: "新房间", MaxPlayers: 4, CentsPerPoint: 100, Password: "1234"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.store.db.Exec("UPDATE score_rooms SET code=? WHERE id=?", score.Room.Code, fresh.Room.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.JoinRoom(ctx, JoinRoomInput{InviteToken: score.InviteToken, DisplayName: "乙"}); !errors.Is(err, ErrInviteInvalid) {
		t.Fatalf("old invitation joined replacement room: %v", err)
	}
}

func TestBattleAutomaticFoldDoesNotExtendIdleTimeOrShortenFinalRetention(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	var room BattleView
	do := func(who string, cmd BattleCommand) {
		t.Helper()
		cmd.RequestID = cmd.Action
		cmd.Code, cmd.Version = room.Code, room.Version
		var err error
		room, _, err = s.Battle(ctx, who, cmd)
		if err != nil {
			t.Fatal(cmd.Action, err)
		}
	}
	do("A", BattleCommand{Action: "create", Title: "好友局", Name: "甲", Limit: 4, Cap: 10, Password: "1234"})
	for _, name := range []string{"B", "C"} {
		do(name, BattleCommand{Action: "join", Name: name, Password: "1234"})
		do(name, BattleCommand{Action: "ready", Yes: true})
	}
	now = now.Add(time.Minute)
	do("A", BattleCommand{Action: "start"})
	want := now.Add(10 * time.Minute).UnixMilli()
	now = now.Add(9 * time.Minute)
	do("A", BattleCommand{Action: "sync"})
	if room.IdleUntil != want || room.Hand.Turn >= 0 {
		t.Fatalf("idle deadline moved after timeout: %d want %d", room.IdleUntil, want)
	}
	do("A", BattleCommand{Action: "settle", Cents: 10})
	now = now.Add(24 * time.Hour)
	if err := s.CloseIdleRooms(ctx); err != nil {
		t.Fatal(err)
	}
	do("B", BattleCommand{Action: "sync"})
	if room.Final == nil || room.IdleUntil != 0 {
		t.Fatal("settlement lost")
	}
}
