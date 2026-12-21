package score

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"
)

func TestBattleHostRemovalAtHandBoundary(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	now := time.Now()
	s.now = func() time.Time { return now }
	var room BattleView
	var serial int
	play := func(who string, cmd BattleCommand) []string {
		t.Helper()
		serial++
		cmd.Code, cmd.Version, cmd.RequestID = room.Code, room.Version, fmt.Sprint(serial)
		var err error
		var recipients []string
		room, recipients, err = s.Battle(ctx, who, cmd)
		if err != nil {
			t.Fatal(who, cmd.Action, err)
		}
		return recipients
	}
	play("A", BattleCommand{Action: "create", Title: "测试", Name: "A", Password: "1234", Limit: 4, Cap: 10})
	invite := room.Invite
	for _, name := range []string{"B", "C", "D"} {
		play(name, BattleCommand{Action: "join", Invite: invite, Name: name})
		play(name, BattleCommand{Action: "ready", Yes: true})
	}
	id := room.Members[1].ID
	remove := BattleCommand{Action: "remove", MemberID: id}
	play("A", BattleCommand{Action: "start"})
	play("A", remove)
	if !slices.Equal(room.Scheduled, []int{id}) || len(room.Members) != 4 || room.Hand == nil {
		t.Fatal("removal disrupted an active hand")
	}
	play("C", BattleCommand{Action: "sync"})
	if len(room.Scheduled) > 0 {
		t.Fatal("schedule visible to guests")
	}
	play("A", BattleCommand{Action: "undoRemove", MemberID: id})
	if len(room.Scheduled) > 0 {
		t.Fatal("undo did not clear the schedule")
	}
	play("A", remove)
	now = now.Add(2 * time.Minute)
	recipients := play("B", BattleCommand{Action: "sync"})
	slices.Sort(recipients)
	if !slices.Equal(recipients, []string{"A", "B", "C", "D"}) || !room.Kicked || !room.Left || room.Hand != nil || len(room.Records) > 0 || len(room.Members) > 0 {
		t.Fatalf("invalid departure or recipients: %+v %v", room, recipients)
	}
	play("C", BattleCommand{Action: "sync"})
	if room.Me != 1 || len(room.RemovedMembers) != 0 || room.Hand != nil || len(room.Records) != 1 || len(room.Records[0].Players) != 4 {
		t.Fatal("unexpected table after automatic removal", room)
	}
	play("A", BattleCommand{Action: "sync"})
	if len(room.RemovedMembers) != 1 || room.RemovedMembers[0].ID != id || room.RemovedMembers[0].Allowed {
		t.Fatal(room.RemovedMembers)
	}
	for _, cmd := range []BattleCommand{
		{Action: "join", RequestID: "password", Code: room.Code, Password: "1234", Name: "different"},
		{Action: "join", RequestID: "invite", Invite: invite, Name: "different"},
	} {
		if _, _, err := s.Battle(ctx, "B", cmd); !errors.Is(err, ErrRejoinApproval) {
			t.Fatal("admission without approval", err)
		}
	}
	play("A", BattleCommand{Action: "allowRejoin", MemberID: id})
	play("B", BattleCommand{Action: "join", Invite: invite, Name: "different"})
	if room.Members[room.Me].ID != id || room.Members[room.Me].Name != "B" || room.Members[room.Me].Ready {
		t.Fatal(room.Members)
	}
	recipients = play("A", remove)
	if len(room.Members) != 3 || !slices.Contains(recipients, "B") || room.RemovedMembers[0].Allowed {
		t.Fatal("lobby removal or one-time approval failed")
	}
	play("A", BattleCommand{Action: "settle", Cents: 100})
	if len(room.Final.Rows) != 4 {
		t.Fatal("a removed seat was dropped from settlement")
	}
}

func TestBattleRemovalTargetsStableMemberID(t *testing.T) {
	r := testBattle(t, 4)
	id := r.Members[2].ID
	cmd := BattleCommand{Action: "remove", MemberID: id}
	if err := r.apply(1, cmd, 0); !errors.Is(err, ErrForbidden) {
		t.Fatal(err)
	}
	if err := r.apply(0, BattleCommand{Action: "remove", MemberID: r.Members[0].ID}, 0); !errors.Is(err, ErrForbidden) {
		t.Fatal(err)
	}
	r.Version++
	if err := r.apply(0, cmd, 0); !errors.Is(err, ErrVersionConflict) {
		t.Fatal(err)
	}
	r.finish(100, "比牌")
	if err := r.apply(0, BattleCommand{Action: "rematch", Version: r.Version}, 100); err != nil {
		t.Fatal(err)
	}
	cmd.Version = r.Version
	if err := r.apply(0, cmd, 101); err != nil {
		t.Fatal(err)
	}
	if r.Hand != nil || r.Continue != nil || !slices.Equal(r.Actors, []string{"P0", "P1", "P3"}) {
		t.Fatal("rematch or indexed seat left behind")
	}
	if err := r.apply(0, cmd, 102); !errors.Is(err, ErrParticipantMissing) {
		t.Fatal("another player could be removed by a stale id", err)
	}
}

func TestScoreRemovalRevokesAccessAndRequiresApproval(t *testing.T) {
	for _, userID := range []string{"", "registered"} {
		t.Run("account="+userID, func(t *testing.T) {
			s := newTestService(t)
			ctx := context.Background()
			created, err := s.CreateRoom(ctx, "host", "房主", CreateRoomInput{Name: "记分", GameType: GameTypeGeneric, Password: "1234"})
			if err != nil {
				t.Fatal(err)
			}
			input := JoinRoomInput{InviteToken: created.InviteToken, DisplayName: "牌友", UserID: userID}
			guest, err := s.JoinRoom(ctx, input)
			if err != nil {
				t.Fatal(err)
			}
			r, err := s.StartRoom(ctx, created.Actor, commandMeta("start", guest.Room))
			if err != nil {
				t.Fatal(err)
			}
			id := guest.Actor.ParticipantID
			r, err = s.SubmitGifts(ctx, created.Actor, commandMeta("gift", r), SubmitGiftsInput{Allocations: []GiftAllocationInput{{ToParticipantID: id, Points: 9}}})
			if err != nil {
				t.Fatal(err)
			}
			for _, actor := range []Actor{guest.Actor, created.Actor} {
				if _, err = s.RemoveParticipant(ctx, actor, commandMeta("deny", r), created.Actor.ParticipantID); !errors.Is(err, ErrForbidden) {
					t.Fatal("removed host", err)
				}
			}
			if _, err = s.RemoveParticipant(ctx, guest.Actor, commandMeta("deny-guest", r), id); !errors.Is(err, ErrForbidden) {
				t.Fatal(err)
			}
			r, err = s.RemoveParticipant(ctx, created.Actor, commandMeta("remove", r), id)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = s.AuthenticateGuestToken(ctx, guest.GuestToken); !errors.Is(err, ErrParticipantRemoved) {
				t.Fatal(err)
			}
			if _, err = s.GetRoom(ctx, guest.Actor); !errors.Is(err, ErrUnauthorized) {
				t.Fatal("stale actor reading room", err)
			}
			if userID != "" {
				if _, err = s.ActorForUser(ctx, r.ID, userID); !errors.Is(err, ErrParticipantRemoved) {
					t.Fatal(err)
				}
				rooms, err := s.ListHistory(ctx, userID, HistoryOptions{Scope: "participated"})
				if err != nil || len(rooms) > 0 {
					t.Fatal("removed account can read live history", err)
				}
			} else {
				input.PreviousToken = guest.GuestToken
			}
			preview, err := s.PreviewInvite(ctx, userID, InvitePreviewInput{InviteToken: created.InviteToken})
			if err != nil || len(preview.Room.GiftBatches) != 0 || len(preview.Room.Participants) != 0 {
				t.Fatal("invite leaked private ledger", err)
			}
			input.DisplayName = "其他名字"
			if _, err = s.JoinRoom(ctx, input); !errors.Is(err, ErrRejoinApproval) {
				t.Fatal("got in without approval", err)
			}
			r, err = s.ManageRemoval(ctx, created.Actor, commandMeta("allow", r), id, "allowRejoin")
			if err != nil {
				t.Fatal(err)
			}
			input.InviteToken, input.Code = "", r.Code
			if _, err = s.JoinRoom(ctx, input); !errors.Is(err, ErrPasswordRequired) {
				t.Fatal("approval bypassed password", err)
			}
			input.Password = "1234"
			back, err := s.JoinRoom(ctx, input)
			if err != nil || back.Actor.ParticipantID != id || back.Room.Participants[1].TotalPoints != 9 || back.Room.Participants[1].DisplayName != "牌友" || len(back.Room.Participants) != 2 {
				t.Fatal("lost seat or score", err)
			}
			if _, err = s.AuthenticateGuestToken(ctx, guest.GuestToken); !errors.Is(err, ErrUnauthorized) {
				t.Fatal("old credential revived", err)
			}
			if _, err = s.AuthenticateGuestToken(ctx, back.GuestToken); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestPokerRemovalAfterBonusOrCancellation(t *testing.T) {
	for _, cancel := range []bool{false, true} {
		t.Run(fmt.Sprint("cancel=", cancel), func(t *testing.T) {
			s, _, a := v2Room(t, 3, v2Settings())
			r := v2Start(t, s, a)
			ctx := context.Background()
			id := a[1].ParticipantID
			hand := r.CurrentZhaJinHuaHand.ID
			for i, action := range []string{"remove", "undoRemove", "remove"} {
				var err error
				r, err = s.ManageRemoval(ctx, a[0], commandMeta(fmt.Sprint(i), r), id, action)
				if err != nil || len(seatedV2(r.Participants)) != 3 || (r.Participants[1].Removal == "scheduled") != (action == "remove") {
					t.Fatal(action, err)
				}
			}
			var err error
			if cancel {
				r, err = s.CancelZhaJinHuaHand(ctx, a[0], commandMeta("cancel", r), hand)
			} else {
				r = v2Act(t, s, r, a[0], ZhaJinHuaActionInput{ActionType: ZhaJinHuaActionFold})
				r = v2Act(t, s, r, a[2], ZhaJinHuaActionInput{ActionType: ZhaJinHuaActionFollow})
				r = v2Act(t, s, r, a[1], ZhaJinHuaActionInput{ActionType: ZhaJinHuaActionFold})
				if r.Participants[1].Status != ParticipantActive || r.CurrentZhaJinHuaHand.Phase != "bonus" {
					t.Fatal("removed before the ledger was committed")
				}
				r, err = s.ConfirmZhaJinHuaBonuses(ctx, a[0], commandMeta("finish", r), hand, ZhaJinHuaBonusInput{Bonuses: []ZhaJinHuaBonusEntry{}})
			}
			if err != nil {
				t.Fatal(err)
			}
			if r.CurrentZhaJinHuaHand != nil || len(seatedV2(r.Participants)) != 2 || r.Participants[1].SeatStatus != "removed" || r.Participants[1].Removal != "" {
				t.Fatal("seat not released", r.Participants)
			}
			if !cancel && r.Participants[1].TotalPoints != -1 {
				t.Fatal("lost final ante", r.Participants)
			}
			if _, err = s.ManageZhaJinHuaMember(ctx, a[0], commandMeta("offer", r), id, ZhaJinHuaMemberInput{Action: "offer_host"}); !errors.Is(err, ErrParticipantMissing) {
				t.Fatal(err)
			}
		})
	}
}

func TestRemovedMahjongSuccessorKeepsWindBalance(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	r, host, guests := startMahjongTable(t, s)
	from := guests[0].Actor.ParticipantID
	r, err := s.SubmitGifts(ctx, host, commandMeta("gift", r), SubmitGiftsInput{Allocations: []GiftAllocationInput{{ToParticipantID: from, Points: 7}}})
	if err != nil {
		t.Fatal(err)
	}
	r = manageHandover(t, s, host, r, "invite", "invite", from, "")
	code, preview := previewHandover(t, s, host, r, "")
	_, r, err = s.AcceptMahjongHandover(ctx, MahjongHandoverAcceptance{Scene: code.InviteScene, ClaimToken: preview.ClaimToken, DisplayName: "接手", Points: 7})
	if err != nil {
		t.Fatal(err)
	}
	r = manageHandover(t, s, host, r, "confirm", "confirm", "", r.MahjongHandover.ID)
	completed, err := s.PreviewMahjongHandover(ctx, code.InviteScene, preview.ClaimToken)
	if err != nil {
		t.Fatal(err)
	}
	r, err = s.RemoveParticipant(ctx, host, commandMeta("remove", r), completed.ParticipantID)
	if err != nil {
		t.Fatal(err)
	}
	assertMahjongParticipant(t, r, completed.ParticipantID, 7, 700, ParticipantRemoved)
	r, err = s.SettleRoom(ctx, host, commandMeta("settle", r), SettleRoomInput{})
	if err != nil || len(r.Settlement.Balances) != 4 || len(r.Settlement.Transfers) != 1 || r.Settlement.Transfers[0].ToParticipantID != completed.ParticipantID || r.Settlement.Transfers[0].AmountCents != 700 {
		t.Fatal("unbalanced settlement", err, r.Settlement)
	}
}

func TestPokerPendingMemberRemovalDoesNotAffectHand(t *testing.T) {
	s, _, actors := v2Room(t, 3, v2Settings())
	r := v2Start(t, s, actors)
	ctx := context.Background()
	pending, err := s.JoinRoom(ctx, JoinRoomInput{Code: r.Code, DisplayName: "牌友"})
	if err != nil {
		t.Fatal(err)
	}
	id := pending.Actor.ParticipantID
	r, err = s.RemoveParticipant(ctx, actors[0], commandMeta("reject", pending.Room), id)
	if err != nil || r.CurrentZhaJinHuaHand == nil || len(r.CurrentZhaJinHuaHand.Players) != 3 || r.Participants[3].Status != ParticipantRemoved {
		t.Fatal("pending removal disturbed hand", err)
	}
	r, err = s.ManageRemoval(ctx, actors[0], commandMeta("allow", r), id, "allowRejoin")
	if err != nil {
		t.Fatal(err)
	}
	input := JoinRoomInput{Code: r.Code, DisplayName: "牌友", PreviousToken: pending.GuestToken}
	if _, err = s.JoinRoom(ctx, input); !errors.Is(err, ErrInvalidState) {
		t.Fatal(err)
	}
	if _, err = s.CancelZhaJinHuaHand(ctx, actors[0], commandMeta("cancel", r), r.CurrentZhaJinHuaHand.ID); err != nil {
		t.Fatal(err)
	}
	back, err := s.JoinRoom(ctx, input)
	if err != nil || len(seatedV2(back.Room.Participants)) != 4 {
		t.Fatal("approved return failed", err)
	}
}

func TestBattleEarlySettlementAppliesScheduledRemoval(t *testing.T) {
	r := testBattle(t, 3)
	r.finish(100, "比牌")
	if err := r.deal(200); err != nil {
		t.Fatal(err)
	}
	if err := r.apply(0, BattleCommand{Action: "remove", MemberID: r.Members[1].ID}, 300); err != nil {
		t.Fatal(err)
	}
	if err := r.apply(0, BattleCommand{Action: "settle", Cents: 100}, 400); err != nil {
		t.Fatal(err)
	}
	if len(r.Scheduled) != 0 || len(r.Members) != 2 || len(r.Final.Rows) != 3 || r.Final.Excluded != 2 {
		t.Fatal("early settlement left a scheduled seat active or changed the ledger")
	}
}
