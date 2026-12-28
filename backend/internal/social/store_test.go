package social

import (
	"context"
	"errors"
	"testing"
)

func TestNativeSocialRetainsLegacyPrivacy(t *testing.T) {
	ctx := context.Background()
	s, users := openGameTestStore(t, "Alice", "Bob", "Carol")
	a, b, c := users[0].ID, users[1].ID, users[2].ID
	var count int
	if err := s.db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='table' AND
		(name GLOB 'mini_friend_*' OR name GLOB 'mini_chat_*' OR name='mini_invite_dismissals')`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("fresh install created %d retired tables: %v", count, err)
	}

	// After a block or removal, the native conversation can still exist.
	makeGameTestFriends(t, s, a, b)
	makeGameTestFriends(t, s, a, c)
	if _, err := s.db.Exec(`DELETE FROM friendships;
		CREATE TABLE mini_friend_links(owner_id TEXT, peer_id TEXT, blocked INTEGER);
		CREATE TABLE mini_friend_profiles(user_id TEXT, requests INTEGER);`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("INSERT INTO mini_friend_links VALUES(?,?,1)", b, a); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("INSERT INTO mini_friend_profiles VALUES(?,0)", c); err != nil {
		t.Fatal(err)
	}
	if err := s.migrate(); err != nil {
		t.Fatal(err)
	}
	for _, pair := range [][2]string{{a, b}, {b, a}, {a, c}} {
		if _, err := s.CreateFriendRequest(ctx, pair[0], pair[1]); !errors.Is(err, ErrForbidden) {
			t.Fatalf("request %v should be forbidden, got %v", pair, err)
		}
	}
	threads, err := s.ListConversations(ctx, a)
	if err != nil || len(threads) != 2 {
		t.Fatalf("existing conversations: %v, %v", threads, err)
	}
	for _, thread := range threads {
		if _, _, err := s.SendMessage(ctx, thread.ID, a, "test", "hello"); !errors.Is(err, ErrForbidden) {
			t.Fatalf("send to former friend: %v", err)
		}
	}
	if req, err := s.CreateFriendRequest(ctx, c, a); err != nil || req.Status != "pending" {
		t.Fatalf("allowed request: %v, %v", req, err)
	}
}
