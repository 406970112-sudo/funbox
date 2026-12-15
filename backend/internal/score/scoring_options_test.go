package score

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

func TestLegacyRoomUsesMutualScoringAndKeepsQuickSteps(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	created, err := s.CreateRoom(ctx, "host", "房主", CreateRoomInput{Name: "通用记分", GameType: GameTypeGeneric, Password: "1234"})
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
	guest := join("朋友").Actor
	other := join("成员")
	host := created.Actor
	legacy := `{"scoringMode":"managed","recorderId":"` + guest.ParticipantID + `","quickSteps":[5,10,20,50]}`
	if _, err := s.store.db.ExecContext(ctx, "UPDATE score_rooms SET scoring_options = ? WHERE id = ?", legacy, created.Room.ID); err != nil {
		t.Fatal(err)
	}
	room, err := s.StartRoom(ctx, host, commandMeta("start", other.Room))
	if err != nil || !reflect.DeepEqual(room.QuickSteps, []int{5, 10, 20, 50}) {
		t.Fatalf("options %+v %v", room.ScoringOptions, err)
	}
	if _, err := s.UpdateScoringOptions(ctx, guest, commandMeta("steps", room), ScoringPatch{QuickSteps: []int{1, 2, 5, 10}}); !errors.Is(err, ErrForbidden) {
		t.Fatalf("guest settings: %v", err)
	}
	for _, actor := range []Actor{host, guest} {
		gift := SubmitGiftsInput{FromParticipantID: other.Actor.ParticipantID, Allocations: []GiftAllocationInput{
			{ToParticipantID: guest.ParticipantID, Points: 8},
		}}
		if _, err := s.SubmitGifts(ctx, actor, commandMeta("on-behalf", room), gift); !errors.Is(err, ErrForbidden) {
			t.Fatalf("delegated gift: %v", err)
		}
	}
	gift := SubmitGiftsInput{Allocations: []GiftAllocationInput{
		{ToParticipantID: host.ParticipantID, Points: 8},
		{ToParticipantID: guest.ParticipantID, Points: 3},
	}}
	room, err = s.SubmitGifts(ctx, other.Actor, commandMeta("gift", room), gift)
	if err != nil || len(room.GiftBatches) != 1 {
		t.Fatalf("submit: %v", err)
	}
	want := map[string]int64{host.ParticipantID: 8, guest.ParticipantID: 3, other.Actor.ParticipantID: -11}
	for _, p := range room.Participants {
		if p.TotalPoints != want[p.ID] {
			t.Fatalf("points %+v", p)
		}
	}
	id := room.GiftBatches[0].ID
	if _, err := s.ReverseGiftBatch(ctx, guest, commandMeta("wrong-undo", room), id); !errors.Is(err, ErrForbidden) {
		t.Fatalf("guest reversal: %v", err)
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
}

func TestMahjongSeatOrderAndRegularGifts(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	input := CreateRoomInput{Name: "麻将", GameType: GameTypeMahjong, Password: "1234"}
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
