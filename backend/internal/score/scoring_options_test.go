package score

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

func TestManagedScoringAuthorizationAndReversal(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	created, err := s.CreateRoom(ctx, "host", "房主", CreateRoomInput{Name: "统一记分", GameType: GameTypeGeneric, ScoringMode: "managed", Password: "1234"})
	if err != nil {
		t.Fatal(err)
	}
	join := func(name string) JoinRoomResult {
		guest, err := s.JoinRoom(ctx, JoinRoomInput{Code: created.Room.Code, Password: "1234", DisplayName: name})
		if err != nil {
			t.Fatal(err)
		}
		return guest
	}
	recorder := join("记分员").Actor
	other := join("成员")
	host := created.Actor
	room, err := s.StartRoom(ctx, host, commandMeta("start", other.Room))
	if err != nil {
		t.Fatal(err)
	}
	patch := ScoringPatch{RecorderID: &recorder.ParticipantID, QuickSteps: []int{5, 10, 20, 50}}
	if _, err := s.UpdateScoringOptions(ctx, recorder, commandMeta("appoint-self", room), patch); !errors.Is(err, ErrForbidden) {
		t.Fatalf("self appointment: %v", err)
	}
	room, err = s.UpdateScoringOptions(ctx, host, commandMeta("appoint", room), patch)
	if err != nil || room.RecorderID != recorder.ParticipantID || room.ScoringMode != "managed" || !reflect.DeepEqual(room.QuickSteps, patch.QuickSteps) {
		t.Fatalf("options %+v %v", room.ScoringOptions, err)
	}
	gift := SubmitGiftsInput{FromParticipantID: host.ParticipantID, Allocations: []GiftAllocationInput{
		{ToParticipantID: other.Actor.ParticipantID, Points: 8},
		{ToParticipantID: recorder.ParticipantID, Points: 3},
	}}
	if _, err := s.SubmitGifts(ctx, other.Actor, commandMeta("guest", room), gift); !errors.Is(err, ErrForbidden) {
		t.Fatalf("guest gift: %v", err)
	}
	self := SubmitGiftsInput{FromParticipantID: other.Actor.ParticipantID, Allocations: gift.Allocations}
	if _, err := s.SubmitGifts(ctx, host, commandMeta("self", room), self); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("self gift: %v", err)
	}
	room, err = s.SubmitGifts(ctx, recorder, commandMeta("managed-gift", room), gift)
	if err != nil || len(room.GiftBatches) != 1 {
		t.Fatalf("submit: %v", err)
	}
	want := map[string]int64{host.ParticipantID: -11, recorder.ParticipantID: 3, other.Actor.ParticipantID: 8}
	for _, p := range room.Participants {
		if p.TotalPoints != want[p.ID] {
			t.Fatalf("points %+v", p)
		}
	}
	id := room.GiftBatches[0].ID
	if _, err := s.ReverseGiftBatch(ctx, recorder, commandMeta("wrong-undo", room), id); !errors.Is(err, ErrForbidden) {
		t.Fatalf("recorder reversal: %v", err)
	}
	room, err = s.ReverseGiftBatch(ctx, host, commandMeta("undo", room), id)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range room.Participants {
		if p.TotalPoints != 0 {
			t.Fatalf("reversal %+v", p)
		}
	}
	none := ""
	room, err = s.UpdateScoringOptions(ctx, host, commandMeta("revoke", room), ScoringPatch{RecorderID: &none})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SubmitGifts(ctx, recorder, commandMeta("after-revocation", room), gift); !errors.Is(err, ErrForbidden) {
		t.Fatalf("after revocation: %v", err)
	}
	if _, err := s.SubmitGifts(ctx, host, commandMeta("host-gift", room), gift); err != nil {
		t.Fatal(err)
	}
}

func TestMahjongSeatOrderAndRegularGifts(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	input := CreateRoomInput{Name: "麻将", GameType: GameTypeMahjong, Password: "1234", ScoringMode: "managed"}
	if _, err := s.CreateRoom(ctx, "host", "房主", input); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("mahjong managed: %v", err)
	}
	input.ScoringMode = ""
	created, err := s.CreateRoom(ctx, "host", "房主", input)
	if err != nil {
		t.Fatal(err)
	}
	join := func(name string) JoinRoomResult {
		guest, err := s.JoinRoom(ctx, JoinRoomInput{Code: created.Room.Code, Password: "1234", DisplayName: name})
		if err != nil {
			t.Fatal(err)
		}
		return guest
	}
	guest := join("朋友")
	host := created.Actor
	for _, patch := range []ScoringPatch{{SeatOrder: []string{host.ParticipantID, host.ParticipantID}}, {QuickSteps: []int{2, 4, 4, 10}}} {
		if _, err := s.UpdateScoringOptions(ctx, host, commandMeta("invalid", guest.Room), patch); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("bad options: %v", err)
		}
	}
	patch := ScoringPatch{SeatOrder: []string{guest.Actor.ParticipantID, host.ParticipantID}}
	if _, err := s.UpdateScoringOptions(ctx, host, commandMeta("swap", guest.Room), patch); err != nil {
		t.Fatal(err)
	}
	extra := join("新朋友")
	want := map[string]int{guest.Actor.ParticipantID: 1, host.ParticipantID: 2, extra.Actor.ParticipantID: 3}
	check := func(room RoomSnapshot) {
		for _, p := range room.Participants {
			if p.MahjongSeat != want[p.ID] {
				t.Fatalf("%s seat %+v", room.Status, p)
			}
		}
	}
	check(extra.Room)
	room, err := s.StartRoom(ctx, host, commandMeta("start", extra.Room))
	if err != nil {
		t.Fatal(err)
	}
	check(room)
	if _, err := s.UpdateScoringOptions(ctx, host, commandMeta("late-swap", room), patch); !errors.Is(err, ErrInvalidState) {
		t.Fatalf("late swap: %v", err)
	}
	gift := SubmitGiftsInput{FromParticipantID: host.ParticipantID, Allocations: []GiftAllocationInput{{ToParticipantID: guest.Actor.ParticipantID, Points: 8}}}
	if _, err := s.SubmitGifts(ctx, guest.Actor, commandMeta("spoof", room), gift); !errors.Is(err, ErrForbidden) {
		t.Fatalf("spoof: %v", err)
	}
}
