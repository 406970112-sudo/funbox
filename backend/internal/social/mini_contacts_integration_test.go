package social_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

func TestMiniInvitationsAndAttendance(t *testing.T) {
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
	r, e := s.CreateFriendRequest(ctx, a, d)
	chatErr(t, e, nil)
	_, _, e = s.RespondToFriendRequest(ctx, r.ID, d, true)
	chatErr(t, e, nil)

	invite := social.MiniChatInput{MiniChatTarget: social.MiniChatTarget{PeerID: d}, Kind: "meetup", MeetupID: event.ID}
	send := func(id string) {
		t.Helper()
		invite.ClientID = id
		_, e := s.SendMiniChat(ctx, a, invite)
		chatErr(t, e, nil)
	}
	check := func(count int, full bool) {
		t.Helper()
		invites, e := s.MiniInvitations(ctx, d)
		chatErr(t, e, nil)
		if len(invites) != count || count > 0 && (invites[0].ID != event.ID || invites[0].Full != full) {
			t.Fatalf("want %d invitation(s), full=%v, got %+v", count, full, invites)
		}
	}
	send("first")
	send("duplicate")
	_, e = s.SendMiniChat(ctx, a, social.MiniChatInput{MiniChatTarget: invite.MiniChatTarget, ClientID: "later", Kind: "text", Text: "到时见"})
	chatErr(t, e, nil)
	check(1, false)
	chatErr(t, s.DismissMiniInvitation(ctx, d, event.ID), nil)
	check(0, false)
	send("new")
	check(1, false)
	joined, e := svc.ChangeMeetup(ctx, event.ID, bob, score.MeetupCommand{Action: "join"})
	chatErr(t, e, nil)
	check(1, true)
	_, e = svc.ChangeMeetup(ctx, event.ID, carol, score.MeetupCommand{Action: "wait"})
	chatErr(t, e, nil)
	check(0, false)
	_, e = s.MiniCoplayer(ctx, a, event.ID, "", joined.SelfID)
	chatErr(t, e, social.ErrNotFound)
	_, e = svc.ChangeMeetup(ctx, event.ID, host, score.MeetupCommand{Action: "start", Present: []string{event.SelfID, joined.SelfID}})
	chatErr(t, e, nil)
	peer, e := s.MiniCoplayer(ctx, a, event.ID, "", joined.SelfID)
	chatErr(t, e, nil)
	if peer != b {
		t.Fatal("wrong attendee", peer)
	}
	_, e = s.MiniCoplayer(ctx, d, event.ID, "", joined.SelfID)
	chatErr(t, e, social.ErrNotFound)
	created, e := svc.CreateRoom(ctx, a, "Alice", score.CreateRoomInput{Name: "牌局", MaxPlayers: 4, CentsPerPoint: 50})
	chatErr(t, e, nil)
	seat, e := svc.JoinRoom(ctx, score.JoinRoomInput{UserID: b, DisplayName: "Bob", Code: created.Room.Code})
	chatErr(t, e, nil)
	_, e = svc.StartRoom(ctx, created.Actor, score.CommandMeta{ClientActionID: "privacy-start", ExpectedRoomVersion: seat.Room.Version})
	chatErr(t, e, nil)
	book, e := s.MiniContactList(ctx, b)
	chatErr(t, e, nil)
	for _, allow := range []bool{true, false, true} {
		book.Settings.AllowCoplayer = allow
		chatErr(t, s.ChangeMiniContact(ctx, b, social.MiniContactAction{Action: "settings", Settings: &book.Settings}), nil)
		for _, target := range [][3]string{{event.ID, "", joined.SelfID}, {"", created.Room.ID, seat.Actor.ParticipantID}} {
			got, err := s.MiniCoplayer(ctx, a, target[0], target[1], target[2])
			if allow {
				chatErr(t, err, nil)
				if got != b {
					t.Fatal("wrong user", got)
				}
			} else {
				chatErr(t, err, social.ErrNotFound)
				if got != "" {
					t.Fatal("hidden ID leaked")
				}
			}
		}
	}

}

func TestMiniContactPrivacy(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "privacy.db")
	us, e := user.OpenStore(path)
	chatErr(t, e, nil)
	defer us.Close()
	s, e := social.OpenStore(path)
	chatErr(t, e, nil)
	defer s.Close()
	db, e := sql.Open("sqlite", path)
	chatErr(t, e, nil)
	defer db.Close()
	create := func(name string) string {
		u, e := us.Create(ctx, name, "hash", name, "question", "answer")
		chatErr(t, e, nil)
		return u.ID
	}
	a, b, c := create("Alice"), create("Bob"), create("Carol")
	for _, pair := range [][2]string{{a, b}, {b, c}, {a, c}} {
		req, e := s.CreateFriendRequest(ctx, pair[0], pair[1])
		chatErr(t, e, nil)
		_, _, e = s.RespondToFriendRequest(ctx, req.ID, pair[1], true)
		chatErr(t, e, nil)
	}
	muted, e := s.MiniMuted(ctx, a)
	chatErr(t, e, nil)
	if muted {
		t.Fatal("muted without settings")
	}
	book := func(id string) social.MiniContacts {
		t.Helper()
		v, e := s.MiniContactList(ctx, id)
		chatErr(t, e, nil)
		return v
	}
	save := func(id string, cfg social.MiniPreferences) {
		t.Helper()
		chatErr(t, s.ChangeMiniContact(ctx, id, social.MiniContactAction{Action: "settings", Settings: &cfg}), nil)
	}
	cfg := book(a).Settings
	if !cfg.AllowCard || !cfg.AllowCoplayer || cfg.Muted || cfg.StatusFavorites {
		t.Fatal(cfg)
	}
	card := func(from, to, key string, want error) social.MiniChatMessage {
		t.Helper()
		m, e := s.SendMiniChat(ctx, from, social.MiniChatInput{MiniChatTarget: social.MiniChatTarget{PeerID: to}, Kind: "contact", ContactID: a, ClientID: key})
		chatErr(t, e, want)
		return m
	}
	card(b, c, "initial", nil)
	own := card(a, b, "own", nil)
	cfg.AllowCard = false
	cfg.Muted = true
	cfg.Status = "今晚有空"
	cfg.PublishStatus = true
	before := time.Now().Add(24 * time.Hour).UnixMilli()
	save(a, cfg)
	expiry := func() int64 {
		var n int64
		chatErr(t, db.QueryRow("SELECT status_expires_at FROM mini_friend_profiles WHERE user_id=?", a).Scan(&n), nil)
		return n
	}
	if n := expiry(); n < before || n > time.Now().Add(24*time.Hour).UnixMilli() {
		t.Fatal("expected 24h status", n)
	}
	muted, e = s.MiniMuted(ctx, a)
	chatErr(t, e, nil)
	if !muted || book(a).Settings.AllowCard {
		t.Fatal("privacy settings not saved")
	}
	card(a, b, "own-while-hidden", nil)
	card(b, c, "blocked", social.ErrForbidden)
	forward := social.MiniChatAction{MiniChatTarget: social.MiniChatTarget{PeerID: a}, ToPeerID: c, MessageIDs: []int64{own.ID}, ClientID: "fwd"}
	chatErr(t, s.ForwardMiniChat(ctx, b, forward), social.ErrForbidden)
	group, e := s.MiniGroup(ctx, b, social.MiniGroupCommand{Action: "create", MemberIDs: []string{c}})
	chatErr(t, e, nil)
	forward.ToPeerID = ""
	forward.ToGroupID = group.ID
	chatErr(t, s.ForwardMiniChat(ctx, b, forward), social.ErrForbidden)
	cfg = book(a).Settings
	cfg.AllowCard = true
	cfg.Muted = false
	save(a, cfg)
	chatErr(t, s.ForwardMiniChat(ctx, b, forward), nil)
	muted, e = s.MiniMuted(ctx, a)
	chatErr(t, e, nil)
	if muted {
		t.Fatal("mute did not clear")
	}

	edit := func(owner, peer string, favorite, hidden bool) {
		t.Helper()
		chatErr(t, s.ChangeMiniContact(ctx, owner, social.MiniContactAction{Action: "edit", PeerID: peer, Favorite: favorite, HideStatus: hidden}), nil)
	}
	check := func(viewer, target, status string, hide bool) {
		t.Helper()
		v, e := s.MiniLookup(ctx, viewer, target, "")
		chatErr(t, e, nil)
		var list *social.MiniContact
		for _, p := range book(viewer).Friends {
			if p.ID == target {
				list = &p
			}
		}
		if list == nil || v.Status != status || v.HideStatus != hide || list.Status != status || list.HideStatus != hide {
			t.Fatalf("lookup=%+v list=%+v expected status=%q own hide=%v", v, list, status, hide)
		}
		if !hide {
			raw, _ := json.Marshal(v)
			if strings.Contains(string(raw), "hideStatus") {
				t.Fatal("exposed private hide flag")
			}
		}
	}
	check(b, a, "今晚有空", false)
	edit(a, b, true, true)
	check(a, b, "", true)
	check(b, a, "", false)
	check(c, a, "今晚有空", false)
	cfg.StatusFavorites = true
	save(a, cfg)
	check(b, a, "", false)
	check(c, a, "", false)
	edit(c, a, true, false)
	check(c, a, "", false)
	edit(a, b, true, false)
	check(b, a, "今晚有空", false)
	cfg.ShowStatus = false
	save(a, cfg)
	check(b, a, "", false)
	cfg.ShowStatus = true
	save(a, cfg)
	check(b, a, "今晚有空", false)
	// Expire the row without waiting a day, then change an unrelated preference
	// using a stale device snapshot. It must not renew the previous status.
	_, e = db.Exec("UPDATE mini_friend_profiles SET status_expires_at=1 WHERE user_id=?", a)
	chatErr(t, e, nil)
	cfg.Muted = true
	save(a, cfg)
	self, e := s.MiniLookup(ctx, a, a, "")
	chatErr(t, e, nil)
	if expiry() != 1 || book(a).Me.Status != "" || book(a).Settings.Status != "" || self.Status != "" {
		t.Fatal("expired status was revived")
	}
	check(b, a, "", false)
	cfg.PublishStatus = true
	save(a, cfg)
	check(b, a, "今晚有空", false)
	cfg.Status = ""
	save(a, cfg)
	check(b, a, "", false)
	if expiry() != 0 {
		t.Fatal("clearing status must remove the expiry")
	}
}
