package social_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

func chatErr(t *testing.T, e, want error) {
	t.Helper()
	if !errors.Is(e, want) {
		t.Fatalf("error %v, want %v", e, want)
	}
}

func chatBadge(t *testing.T, s *social.Store, actor string, want int) {
	t.Helper()
	n, e := s.MiniUnread(context.Background(), actor)
	chatErr(t, e, nil)
	if n != want {
		t.Fatal(n, want)
	}
}

func TestMiniChatMeetupGroup(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "meet.db")
	us, e := user.OpenStore(path)
	chatErr(t, e, nil)
	defer us.Close()
	s, e := social.OpenStore(path)
	chatErr(t, e, nil)
	defer s.Close()
	create := func(name string) string {
		u, e := us.Create(ctx, name, "hash", name, "question", "answer")
		chatErr(t, e, nil)
		return u.ID
	}
	a, b, d := create("Alice"), create("Bob"), create("Carol")
	ss, e := score.OpenStore(path)
	chatErr(t, e, nil)
	defer ss.Close()
	svc := score.NewService(ss, []byte("12345678901234567890123456789012"), time.Hour)
	host, bob, carol := score.MeetupMember{UserID: a, Name: "A"}, score.MeetupMember{UserID: b, Name: "B"}, score.MeetupMember{UserID: d, Name: "C"}
	event, e := svc.CreateMeetup(ctx, host, "id", score.MeetupInput{Title: "周末", Kind: "meal", StartsAt: time.Now().Add(time.Hour), Place: "餐厅", Capacity: 2, Waitlist: true})
	chatErr(t, e, nil)
	joined, e := svc.ChangeMeetup(ctx, event.ID, bob, score.MeetupCommand{Action: "join"})
	chatErr(t, e, nil)
	_, e = svc.ChangeMeetup(ctx, event.ID, carol, score.MeetupCommand{Action: "wait"})
	chatErr(t, e, nil)
	group := func(actor, action string, want error) social.MiniChatGroup {
		t.Helper()
		g, e := s.MiniGroup(ctx, actor, social.MiniGroupCommand{Action: action, MeetupID: event.ID})
		chatErr(t, e, want)
		return g
	}
	group(b, "create", social.ErrForbidden)
	g := group(a, "create", nil)
	group(d, "join", social.ErrForbidden)
	chatBadge(t, s, b, 1)
	group(b, "join", nil)
	group(a, "permanent", social.ErrForbidden)
	_, e = svc.ChangeMeetup(ctx, event.ID, bob, score.MeetupCommand{Action: "leave", MemberID: joined.SelfID})
	chatErr(t, e, nil)
	group(b, "", social.ErrForbidden)
	chatBadge(t, s, b, 0)
	group(d, "join", nil)
	to := social.MiniChatTarget{GroupID: g.ID}
	_, e = s.SendMiniChat(ctx, b, social.MiniChatInput{MiniChatTarget: to, ClientID: "failed", Kind: "text", Text: "x"})
	chatErr(t, e, social.ErrForbidden)
	v, _, e := svc.Gomoku(ctx, "u:"+a, score.GomokuCommand{Action: "create", First: "host", Seconds: 30, Title: "周末", Name: "北", RequestID: "board", Password: "123456"})
	chatErr(t, e, nil)
	card := social.MiniChatInput{MiniChatTarget: to, ClientID: "invite", Kind: "game", Game: "gomoku", Invite: v.Invite, From: "home", Text: "五子棋对战"}
	_, e = s.SendMiniChat(ctx, d, card)
	chatErr(t, e, social.ErrForbidden)
	card.Game = "xiangqi"
	_, e = s.SendMiniChat(ctx, a, card)
	chatErr(t, e, social.ErrMessageInvalid)
	card.Game = "gomoku"
	_, e = s.SendMiniChat(ctx, a, card)
	chatErr(t, e, nil)
	_, _, e = svc.Gomoku(ctx, "u:"+d, score.GomokuCommand{Action: "join", Invite: v.Invite, Name: "南"})
	chatErr(t, e, nil)
	card.ClientID = "invalid-after-join"
	_, e = s.SendMiniChat(ctx, a, card)
	chatErr(t, e, social.ErrMiniChatConflict)
	_, e = svc.ChangeMeetup(ctx, event.ID, host, score.MeetupCommand{Action: "cancel"})
	chatErr(t, e, nil)
	if !group(d, "", nil).Archived {
		t.Fatal("cancelled event must be read-only")
	}
	_, e = s.SendMiniChat(ctx, a, social.MiniChatInput{MiniChatTarget: to, ClientID: "cancelled", Kind: "text", Text: "x"})
	chatErr(t, e, social.ErrForbidden)

	// The same roster can only become a permanent group after a completed event.
	event, e = svc.CreateMeetup(ctx, host, "id2", score.MeetupInput{Title: "再聚", Kind: "meal", StartsAt: time.Now().Add(time.Hour), Place: "餐厅", Capacity: 3})
	chatErr(t, e, nil)
	joined, e = svc.ChangeMeetup(ctx, event.ID, bob, score.MeetupCommand{Action: "join"})
	chatErr(t, e, nil)
	g = group(a, "create", nil)
	group(b, "join", nil)
	_, e = svc.ChangeMeetup(ctx, event.ID, host, score.MeetupCommand{Action: "start", Present: []string{event.SelfID, joined.SelfID}})
	chatErr(t, e, nil)
	group(a, "permanent", social.ErrForbidden)
	_, e = svc.ChangeMeetup(ctx, event.ID, host, score.MeetupCommand{Action: "finish"})
	chatErr(t, e, nil)
	msg, e := s.SendMiniChat(ctx, b, social.MiniChatInput{MiniChatTarget: social.MiniChatTarget{GroupID: g.ID}, Kind: "recap", MeetupID: event.ID, ClientID: "recap", Text: "untrusted title"})
	chatErr(t, e, nil)
	if msg.Text != event.Title {
		t.Fatal(msg)
	}
	long := group(a, "permanent", nil)
	if !long.Permanent || long.MemberCount != 2 {
		t.Fatal(long)
	}
}
