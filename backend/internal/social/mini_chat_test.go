package social

import (
	"context"
	"errors"

	"sync"
	"testing"
)

func chatErr(t *testing.T, e, want error) {
	t.Helper()
	if !errors.Is(e, want) {
		t.Fatalf("error %v, want %v", e, want)
	}
}

func chatBadge(t *testing.T, s *Store, actor string, want int) {
	t.Helper()
	ctx := context.Background()
	n, e := s.MiniUnread(ctx, actor)
	chatErr(t, e, nil)
	threads, e := s.MiniChatThreads(ctx, actor)
	chatErr(t, e, nil)
	if n != want || threads.Unread != n {
		t.Fatalf("unread badge=%d list=%d want=%d", n, threads.Unread, want)
	}
}

func TestMiniChatPrivateLifecycle(t *testing.T) {
	s, u := openGameTestStore(t, "Alice", "Bob", "Carol")
	a, b, d := u[0].ID, u[1].ID, u[2].ID
	ctx := context.Background()
	ab, ba := MiniChatTarget{PeerID: b}, MiniChatTarget{PeerID: a}
	input := MiniChatInput{MiniChatTarget: ab, ClientID: "id-1", Kind: "text", Text: "喝茶吗？"}
	_, e := s.SendMiniChat(ctx, a, input)
	chatErr(t, e, ErrForbidden)
	makeGameTestFriends(t, s, a, b)
	makeGameTestFriends(t, s, b, d)
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			m, e := s.SendMiniChat(ctx, a, input)
			if e != nil || m.ID != 1 {
				t.Errorf("idempotency: %d %v", m.ID, e)
			}
		}()
	}
	wg.Wait()
	chatBadge(t, s, b, 1)
	input.Text = "not a retry"
	_, e = s.SendMiniChat(ctx, a, input)
	chatErr(t, e, ErrMiniChatConflict)
	act := func(name string, id int64) error {
		return s.ChangeMiniChat(ctx, b, MiniChatAction{MiniChatTarget: ba, Action: name, MessageID: id, Enabled: true})
	}
	chatErr(t, act("read", 1), nil)
	chatBadge(t, s, b, 0)
	h, e := s.MiniChatHistory(ctx, a, ab, 0, 10, "", "")
	chatErr(t, e, nil)
	if !h.Messages[0].Read || h.Messages[0].Sender.Name != "Alice" {
		t.Fatal(h)
	}
	chatErr(t, act("unread", 0), nil)
	chatBadge(t, s, b, 1)
	chatErr(t, act("hide", 0), nil)
	chatBadge(t, s, b, 0)
	found, e := s.SearchMiniChat(ctx, b, "喝茶")
	chatErr(t, e, nil)
	if len(found) != 1 || found[0].Last.ID != 1 || found[0].PeerID != a {
		t.Fatal(found)
	}
	_, e = s.SendMiniChat(ctx, b, MiniChatInput{MiniChatTarget: MiniChatTarget{PeerID: d}, ClientID: "cross", ReplyID: 1, Kind: "text", Text: "no"})
	chatErr(t, e, ErrNotFound)
	input.Kind = "sticker"
	input.ClientID = "id-2"
	input.Text = ""
	input.Sticker = "3"
	input.Caption = "上\n下"
	input.ReplyID = 1
	m, e := s.SendMiniChat(ctx, a, input)
	chatErr(t, e, nil)
	chatBadge(t, s, b, 1)
	h, e = s.MiniChatHistory(ctx, b, ba, 0, 1, "", "")
	chatErr(t, e, nil)
	if !h.HasMore || h.Messages[0].Caption != "上\n下" || h.Messages[0].ReplyID != 1 {
		t.Fatal(h)
	}
	chatErr(t, act("revoke", m.ID), ErrForbidden)
	chatErr(t, s.ChangeMiniChat(ctx, a, MiniChatAction{MiniChatTarget: ab, Action: "revoke", MessageID: m.ID}), nil)
	h, e = s.MiniChatHistory(ctx, b, ba, 0, 10, "", "")
	chatErr(t, e, nil)
	if !h.Messages[1].Revoked || h.Messages[1].Caption != "" {
		t.Fatal(h)
	}
	_, e = s.db.Exec("UPDATE mini_chat_messages SET created_at=created_at-120000 WHERE id=1")
	chatErr(t, e, nil)
	chatErr(t, s.ChangeMiniChat(ctx, a, MiniChatAction{MiniChatTarget: ab, Action: "revoke", MessageID: 1}), ErrMiniChatConflict)
	chatErr(t, act("clear", 0), nil)
	found, e = s.SearchMiniChat(ctx, b, "喝茶")
	chatErr(t, e, nil)
	if len(found) != 0 {
		t.Fatal(found)
	}
	h, e = s.MiniChatHistory(ctx, a, ab, 0, 10, "", "")
	chatErr(t, e, nil)
	if len(h.Messages) != 2 {
		t.Fatal(h)
	}
	chatErr(t, s.ChangeMiniContact(ctx, a, MiniContactAction{PeerID: b, Action: "block"}), nil)
	_, e = s.MiniChatHistory(ctx, b, ba, 0, 10, "", "")
	chatErr(t, e, ErrForbidden)
	_, e = s.SendMiniChat(ctx, a, input)
	chatErr(t, e, ErrForbidden)
}

func TestMiniChatMediaAndForward(t *testing.T) {
	s, u := openGameTestStore(t, "Alice", "Bob", "Carol")
	a, b, d := u[0].ID, u[1].ID, u[2].ID
	ctx := context.Background()
	makeGameTestFriends(t, s, a, b)
	makeGameTestFriends(t, s, b, d)
	chatErr(t, s.SaveMiniMedia(ctx, "media", a, "voice", "audio/mpeg", []byte("sample")), nil)
	check := func(actor string, want bool) {
		t.Helper()
		ok, e := s.CanReadMiniMedia(ctx, actor, "media")
		chatErr(t, e, nil)
		if ok != want {
			t.Fatalf("media access=%v want %v", ok, want)
		}
	}
	check(a, true)
	check(b, false)
	in := MiniChatInput{MiniChatTarget: MiniChatTarget{PeerID: d}, ClientID: "spoof", Kind: "voice", MediaID: "media", Duration: 5}
	_, e := s.SendMiniChat(ctx, b, in)
	chatErr(t, e, ErrForbidden)
	in.Kind = "text"
	in.Text = "fake"
	_, e = s.SendMiniChat(ctx, b, in)
	chatErr(t, e, ErrMessageInvalid)
	in.Kind = "voice"
	in.PeerID = b
	m, e := s.SendMiniChat(ctx, a, in)
	chatErr(t, e, nil)
	check(b, true)
	check(d, false)
	f := MiniChatAction{MiniChatTarget: MiniChatTarget{PeerID: a}, ToPeerID: d, MessageIDs: []int64{m.ID, 99}, ClientID: "fwd", Text: "hello"}
	chatErr(t, s.ForwardMiniChat(ctx, b, f), ErrNotFound)
	check(d, false)
	f.MessageIDs = []int64{m.ID}
	chatErr(t, s.ForwardMiniChat(ctx, b, f), nil)
	chatErr(t, s.ForwardMiniChat(ctx, b, f), nil)
	check(d, true)
	chatBadge(t, s, d, 2)
	chatErr(t, s.ChangeMiniChat(ctx, a, MiniChatAction{MiniChatTarget: in.MiniChatTarget, Action: "revoke", MessageID: m.ID}), nil)
	// Bob's separately delivered copy survives the withdrawal from Alice's thread.
	check(b, true)
	check(d, true)
	h, e := s.MiniChatHistory(ctx, b, MiniChatTarget{PeerID: d}, 0, 50, "", "")
	chatErr(t, e, nil)
	chatErr(t, s.ChangeMiniChat(ctx, b, MiniChatAction{MiniChatTarget: MiniChatTarget{PeerID: d}, Action: "delete", MessageID: h.Messages[0].ID}), nil)
	check(b, false)
	check(d, true)
	chatErr(t, s.ForwardMiniChat(ctx, b, f), ErrMiniChatConflict)
}

func TestMiniChatGroupManagement(t *testing.T) {
	s, u := openGameTestStore(t, "Alice", "Bob", "Carol")
	a, b, d := u[0].ID, u[1].ID, u[2].ID
	ctx := context.Background()
	makeGameTestFriends(t, s, a, b)
	yes, no := true, false
	create := MiniGroupCommand{Action: "create", MemberIDs: []string{b}, Name: "周末组", ClientID: "group", Approval: &yes}
	g, e := s.MiniGroup(ctx, a, create)
	chatErr(t, e, nil)
	again, e := s.MiniGroup(ctx, a, create)
	chatErr(t, e, nil)
	if g.ID != again.ID || len(g.Invited) != 1 || g.MemberCount != 1 || g.Token == "" {
		t.Fatal(g)
	}
	chatBadge(t, s, b, 1)
	run := func(actor, name, peer string, want error) MiniChatGroup {
		t.Helper()
		v, e := s.MiniGroup(ctx, actor, MiniGroupCommand{Action: name, GroupID: g.ID, PeerID: peer, Enabled: true})
		chatErr(t, e, want)
		return v
	}
	to := MiniChatTarget{GroupID: g.ID}
	_, e = s.MiniChatHistory(ctx, b, to, 0, 50, "", "")
	chatErr(t, e, ErrForbidden)
	run(d, "join", "", ErrForbidden)
	run(b, "join", "", nil)
	chatBadge(t, s, b, 0)
	run(b, "remove", a, ErrForbidden)
	run(a, "leave", "", ErrMiniChatConflict)
	apply := func(token string, want error) {
		t.Helper()
		v, e := s.MiniGroup(ctx, d, MiniGroupCommand{Action: "join", Token: token})
		chatErr(t, e, want)
		if want == nil && v.Role != "pending" {
			t.Fatal(v)
		}
	}
	apply(g.Token, nil)
	run(d, "decline", "", nil)
	apply(g.Token, nil)
	run(b, "approve", d, ErrForbidden)
	run(a, "admin", b, nil)
	run(b, "approve", d, nil)
	run(b, "remove", d, nil)
	apply(g.Token, ErrForbidden)
	run(a, "unban", d, nil)
	_, e = s.MiniGroup(ctx, a, MiniGroupCommand{Action: "update", GroupID: g.ID, QrEnabled: &no})
	chatErr(t, e, nil)
	_, e = s.MiniGroup(ctx, a, MiniGroupCommand{Action: "update", GroupID: g.ID, QrEnabled: &yes})
	chatErr(t, e, nil)
	apply(g.Token, ErrNotFound)
	run(a, "transfer", b, nil)
	run(a, "dissolve", "", ErrForbidden)
	run(a, "leave", "", nil)
	run(b, "dissolve", "", nil)
	run(a, "", "", ErrNotFound)
}

func TestMiniChatGroupActivity(t *testing.T) {
	s, u := openGameTestStore(t, "Alice", "Bob")
	a, b := u[0].ID, u[1].ID
	ctx := context.Background()
	makeGameTestFriends(t, s, a, b)
	g, e := s.MiniGroup(ctx, a, MiniGroupCommand{Action: "create", MemberIDs: []string{b}})
	chatErr(t, e, nil)
	to := MiniChatTarget{GroupID: g.ID}
	send := func(kind, client string, options []string) MiniChatMessage {
		t.Helper()
		m, e := s.SendMiniChat(ctx, a, MiniChatInput{MiniChatTarget: to, Kind: kind, ClientID: client, Text: "周末去哪", Options: options})
		chatErr(t, e, nil)
		return m
	}
	send("text", "before", nil)
	_, e = s.MiniGroup(ctx, b, MiniGroupCommand{Action: "join", GroupID: g.ID})
	chatErr(t, e, nil)
	chatBadge(t, s, b, 0)
	poll := send("poll", "poll", []string{"公园", "茶楼"})
	chain := send("chain", "list", nil)
	act := func(actor, name string, id int64, choices ...int) error {
		return s.ChangeMiniChat(ctx, actor, MiniChatAction{MiniChatTarget: to, Action: name, MessageID: id, Choices: choices, Enabled: true, Text: "我也参加"})
	}
	chatBadge(t, s, b, 2)
	chatErr(t, act(b, "vote", poll.ID, 2), ErrMessageInvalid)
	chatErr(t, act(b, "vote", poll.ID, 0, 1), ErrMessageInvalid)
	chatErr(t, act(b, "vote", poll.ID, 1), nil)
	chatErr(t, act(b, "chain", chain.ID), nil)
	chatErr(t, act(b, "feature", poll.ID), ErrForbidden)
	chatErr(t, act(a, "feature", poll.ID), nil)
	chatErr(t, act(b, "close", poll.ID), ErrForbidden)
	chatErr(t, act(a, "close", poll.ID), nil)
	chatErr(t, act(b, "vote", poll.ID, 0), ErrMiniChatConflict)
	chatErr(t, act(b, "clear", 0), nil)
	chatBadge(t, s, b, 0)
	h, e := s.MiniChatHistory(ctx, b, to, 0, 10, "", "activity")
	chatErr(t, e, nil)
	if len(h.Messages) != 2 || h.Messages[0].Votes[b][0] != 1 || h.Messages[1].Entries[b] != "我也参加" {
		t.Fatal(h)
	}
	h, e = s.MiniChatHistory(ctx, b, to, 0, 10, "", "featured")
	chatErr(t, e, nil)
	if len(h.Messages) != 1 || h.Messages[0].ID != poll.ID {
		t.Fatal(h)
	}
	chatErr(t, act(b, "hide", 0), nil)
	list, e := s.MiniChatThreads(ctx, b)
	chatErr(t, e, nil)
	if list.GroupCount != 1 || len(list.Threads) != 0 || list.Unread != 0 {
		t.Fatalf("hiding a thread changed membership or retained unread items: %+v", list)
	}
	gs, e := s.MiniChatGroups(ctx, b)
	chatErr(t, e, nil)
	if len(gs) != 1 {
		t.Fatal(gs)
	}
	_, e = s.MiniGroup(ctx, a, MiniGroupCommand{Action: "archive", GroupID: g.ID, Enabled: true})
	chatErr(t, e, nil)
	_, e = s.SendMiniChat(ctx, b, MiniChatInput{MiniChatTarget: to, Kind: "text", Text: "x", ClientID: "blocked"})
	chatErr(t, e, ErrForbidden)
}

func TestMiniChatMediaCleanup(t *testing.T) {
	s, u := openGameTestStore(t, "A", "B")
	a, b := u[0].ID, u[1].ID
	ctx := context.Background()
	makeGameTestFriends(t, s, a, b)
	for _, id := range []string{"new", "abandoned", "used"} {
		chatErr(t, s.SaveMiniMedia(ctx, id, a, "file", "application/pdf", []byte("file")), nil)
	}
	_, err := s.SendMiniChat(ctx, a, MiniChatInput{MiniChatTarget: MiniChatTarget{PeerID: b}, ClientID: "id", Kind: "file", Filename: "test.pdf", MediaID: "used"})
	chatErr(t, err, nil)
	_, err = s.db.Exec("UPDATE mini_chat_media SET created_at=1 WHERE id<>'new'")
	chatErr(t, err, nil)
	chatErr(t, s.pruneMiniChatMedia(ctx), nil)
	for _, id := range []string{"new", "abandoned", "used"} {
		ok, e := s.CanReadMiniMedia(ctx, a, id)
		chatErr(t, e, nil)
		if ok != (id != "abandoned") {
			t.Fatal(id, ok)
		}
	}
}
