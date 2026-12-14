package score

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestMeetupRoster(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	host := MeetupMember{UserID: "host", Name: "小满"}
	in := MeetupInput{Kind: "mahjong", Title: "约一局", Place: "茶室", StartsAt: time.Now().Add(time.Hour), Capacity: 4, Waitlist: true}
	m, err := s.CreateMeetup(ctx, host, "one", in)
	if err != nil {
		t.Fatal(err)
	}
	again, err := s.CreateMeetup(ctx, host, "one", in)
	if err != nil || again.ID != m.ID {
		t.Fatal(again, err)
	}
	id := m.ID
	change := func(uid, action string, ids ...string) Meetup {
		cmd := MeetupCommand{Action: action, Present: ids}
		if action == "leave" {
			cmd.MemberID = ids[0]
		}
		result, err := s.ChangeMeetup(ctx, id, MeetupMember{UserID: uid, Name: "小满"}, cmd)
		if err != nil {
			t.Fatal(action, err)
		}
		return result
	}
	a := change("a", "join")
	if change("a", "join").SelfID != a.SelfID {
		t.Fatal("duplicate")
	}
	b := change("b", "join")
	c := change("c", "join")
	d := change("d", "wait")
	e := change("e", "wait")
	if len(e.Queue) != 2 {
		t.Fatal(e)
	}
	if _, err = s.ChangeMeetup(ctx, id, host, MeetupCommand{Action: "start", Present: []string{m.SelfID, d.SelfID}}); !errors.Is(err, ErrVersionConflict) {
		t.Fatal(err)
	}
	change("e", "leave", e.SelfID)
	promoted := change("b", "leave", b.SelfID)
	if promoted.Members[3].ID != d.SelfID || len(promoted.Queue) != 0 {
		t.Fatal(promoted)
	}
	started := change("host", "start", m.SelfID, a.SelfID, d.SelfID)
	if started.RoomID == "" || change("host", "start", m.SelfID, a.SelfID, d.SelfID).RoomID != started.RoomID {
		t.Fatal(started)
	}
	if _, err = s.ActorForUser(ctx, started.RoomID, "c"); err == nil {
		t.Fatal("absent participant admitted", c)
	}
	actor, err := s.ActorForUser(ctx, started.RoomID, "d")
	if err != nil {
		t.Fatal(err)
	}
	room, err := s.GetRoom(ctx, actor)
	if err != nil || room.GameType != GameTypeMahjong || room.Status != RoomActive || len(room.Participants) != 3 {
		t.Fatal(room, err)
	}
	if _, err = s.ChangeMeetup(ctx, id, host, MeetupCommand{Action: "cancel"}); !errors.Is(err, ErrInvalidState) {
		t.Fatal(err)
	}
	if _, err = s.ChangeMeetup(ctx, id, MeetupMember{UserID: "f"}, MeetupCommand{Action: "join"}); !errors.Is(err, ErrInvalidState) {
		t.Fatal(err)
	}
}

func TestMeetupConcurrentLastSeatAndLifecycle(t *testing.T) {
	s := newTestService(t)
	ctx := context.Background()
	host := MeetupMember{UserID: "host", Name: "阿哲"}
	now := time.Now()
	s.now = func() time.Time { return now }
	in := MeetupInput{Kind: "meal", Title: "聚餐", Place: "湖边", StartsAt: now.Add(time.Hour), Capacity: 2}
	m, err := s.CreateMeetup(ctx, host, "1", in)
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, err := s.ChangeMeetup(ctx, m.ID, MeetupMember{UserID: fmt.Sprint(i)}, MeetupCommand{Action: "join"})
			if err != nil && !errors.Is(err, ErrRoomFull) {
				t.Error(err)
			}
		}(i)
	}
	wg.Wait()
	all, err := s.ListMeetups(ctx, "host", true)
	if err != nil || len(all) != 1 || len(all[0].Members) != 2 || len(all[0].Queue) != 0 {
		t.Fatal(all, err)
	}
	if list, err := s.ListMeetups(ctx, "stranger", false); err != nil || len(list) != 0 {
		t.Fatal(list, err)
	}
	started, err := s.ChangeMeetup(ctx, m.ID, host, MeetupCommand{Action: "start", Present: []string{m.SelfID, all[0].Members[1].ID}})
	if err != nil || started.RoomID != "" || started.Status != "started" {
		t.Fatal(started, err)
	}
	if _, err = s.ChangeMeetup(ctx, m.ID, host, MeetupCommand{Action: "finish"}); err != nil {
		t.Fatal(err)
	}
	if list, err := s.ListMeetups(ctx, "host", true); err != nil || len(list) != 0 {
		t.Fatal(list, err)
	}
	m, err = s.CreateMeetup(ctx, host, "2", in)
	if err != nil {
		t.Fatal(err)
	}
	if cancelled, err := s.ChangeMeetup(ctx, m.ID, host, MeetupCommand{Action: "cancel"}); err != nil || cancelled.Status != "cancelled" {
		t.Fatal(cancelled, err)
	}
	_, err = s.CreateMeetup(ctx, host, "3", in)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(26 * time.Hour)
	if list, err := s.ListMeetups(ctx, "host", true); err != nil || len(list) != 0 {
		t.Fatal(list, err)
	}
}

func TestMeetupFourSeatsSettlementAndNext(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	actor := MeetupMember{UserID: "host", Name: "房主"}
	in := MeetupInput{Title: "麻将", Place: "好友家", StartsAt: s.now().Add(2 * time.Hour), Capacity: 4, Kind: "mahjong"}
	later, err := s.CreateMeetup(ctx, actor, "later", in)
	if err != nil {
		t.Fatal(err)
	}
	in.StartsAt = s.now().Add(time.Hour)
	m, err := s.CreateMeetup(ctx, actor, "first", in)
	if err != nil {
		t.Fatal(err)
	}
	ids := []string{m.SelfID}
	for _, uid := range []string{"甲", "乙", "丙"} {
		guest, err := s.ChangeMeetup(ctx, m.ID, MeetupMember{UserID: uid, Name: uid}, MeetupCommand{Action: "join"})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, guest.SelfID)
	}
	before, err := s.ListMeetups(ctx, actor.UserID, false)
	if err != nil || len(before) != 2 || before[0].ID != m.ID {
		t.Fatal(before, err)
	}
	if _, err = s.ChangeMeetup(ctx, m.ID, actor, MeetupCommand{Action: "start", Present: ids[:2], Roster: ids[:3]}); !errors.Is(err, ErrVersionConflict) {
		t.Fatal(err)
	}
	started, err := s.ChangeMeetup(ctx, m.ID, actor, MeetupCommand{Action: "start", Present: ids, Roster: ids})
	if err != nil {
		t.Fatal(err)
	}
	host, err := s.ActorForUser(ctx, started.RoomID, actor.UserID)
	if err != nil {
		t.Fatal(err)
	}
	room, err := s.GetRoom(ctx, host)
	if err != nil || len(room.Participants) != 4 {
		t.Fatal(room, err)
	}
	seats := map[int]bool{}
	recipient := ""
	for _, p := range room.Participants {
		seats[p.MahjongSeat] = true
		if p.UserID == "甲" {
			recipient = p.ID
		}
	}
	if len(seats) != 4 || seats[0] {
		t.Fatal(seats)
	}
	room, err = s.SubmitGifts(ctx, host, commandMeta("meetup-gift", room), SubmitGiftsInput{Allocations: []GiftAllocationInput{{ToParticipantID: recipient, Points: 2}}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.SettleRoom(ctx, host, commandMeta("meetup-settle", room), SettleRoomInput{CentsPerPoint: 100, UseSettlementRate: true})
	if err != nil {
		t.Fatal(err)
	}
	done, err := s.GetMeetup(ctx, m.ID, "甲")
	if err != nil || done.Status != "ended" || done.RoomID != room.ID {
		t.Fatal(done, err)
	}
	next, err := s.ListMeetups(ctx, "host", true)
	if err != nil || len(next) != 1 || next[0].ID != later.ID {
		t.Fatal(next, err)
	}
}
