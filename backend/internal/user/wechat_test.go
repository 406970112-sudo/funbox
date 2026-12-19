package user_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"unicode/utf8"

	"my-first-expo-app/backend/internal/user"
)

func TestWeChatSignupIsStableAndConcurrent(t *testing.T) {
	store := openTestStore(t)
	ctx := context.Background()
	const n = 10
	ids := make(chan string, n)
	errs := make(chan error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			u, err := store.FindOrCreateWeChat(ctx, "app", "open", "union")
			ids <- u.ID
			errs <- err
		}()
	}
	wg.Wait()
	close(ids)
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	id := ""
	for next := range ids {
		if id != "" && id != next {
			t.Fatal("duplicate accounts")
		}
		id = next
	}
	u, err := store.GetByID(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if u.AccountType != "wechat" || u.PasswordHash != "" || !u.WeChatBound || u.Role != "normal" {
		t.Fatalf("unexpected account %+v", u)
	}
	list, err := store.List(ctx, user.ListOptions{})
	if err != nil || list.Total != 1 {
		t.Fatalf("list=%+v err=%v", list, err)
	}
	other, err := store.FindOrCreateWeChat(ctx, "other-app", "open", "")
	if err != nil || other.ID == id {
		t.Fatal("cross-app identity collision")
	}
}

func TestWeChatDefaultNamesDistinguishUsersAndSurviveLogin(t *testing.T) {
	store := openTestStore(t)
	ctx := context.Background()
	names := make(map[string]bool)
	for i := 0; i < 20; i++ {
		openID := fmt.Sprintf("open-%d", i)
		account, err := store.FindOrCreateWeChat(ctx, "app", openID, "")
		if err != nil {
			t.Fatal(err)
		}
		name := account.DisplayName
		if name == "" || name == "微信牌友" || utf8.RuneCountInString(name) > 32 || names[name] {
			t.Fatalf("invalid or duplicate default name %q", name)
		}
		names[name] = true
		again, err := store.FindOrCreateWeChat(ctx, "app", openID, "")
		if err != nil || again.DisplayName != name {
			t.Fatalf("login changed %q to %q, err=%v", name, again.DisplayName, err)
		}
	}
}

func TestWeChatDefaultNameMigrationOnlyReplacesLegacyDefaultsOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "users.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE users (
		id TEXT PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT DEFAULT '',
		display_name TEXT, account_type TEXT, avatar_file TEXT DEFAULT '',
		token_version INTEGER DEFAULT 1, created_at INTEGER DEFAULT 1, updated_at INTEGER DEFAULT 2
	);
	INSERT INTO users (id, username, display_name, account_type) VALUES
		('a', 'wx_a', '微信牌友', 'wechat'),
		('b', 'wx_b', '微信牌友', 'wechat'),
		('c', 'wx_c', '小满', 'wechat'),
		('d', '13800138000', '微信牌友', 'password')`)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()
	store, err := user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	lookup := func(id string) string {
		t.Helper()
		account, err := store.GetByID(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return account.DisplayName
	}
	a, b := lookup("a"), lookup("b")
	if a == "" || b == "" || a == b || a == "微信牌友" || b == "微信牌友" {
		t.Fatalf("legacy default names = %q, %q", a, b)
	}
	if lookup("c") != "小满" || lookup("d") != "微信牌友" {
		t.Fatal("migration changed a custom or password account name")
	}
	result, err := store.List(ctx, user.ListOptions{Query: a, SearchID: true})
	if err != nil || len(result.Users) != 1 || result.Users[0].ID != "a" {
		t.Fatalf("admin search for %q returned %d users, err=%v", a, len(result.Users), err)
	}
	if _, err := store.UpdateDisplayName(ctx, "b", "微信牌友"); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if lookup("a") != a || lookup("b") != "微信牌友" {
		t.Fatal("restart replaced a generated or manually chosen name")
	}
}

func TestWeChatBindingKeepsLegacyAccountAndRejectsConflicts(t *testing.T) {
	store := openTestStore(t)
	ctx := context.Background()
	old, err := store.Create(ctx, "13800138000", "existing-hash", "老牌友", "问题", "answer")
	if err != nil {
		t.Fatal(err)
	}
	bound, err := store.BindWeChat(ctx, old.ID, "app", "open", "")
	if err != nil {
		t.Fatal(err)
	}
	if bound.ID != old.ID || bound.Username != old.Username || bound.PasswordHash != old.PasswordHash || bound.DisplayName != old.DisplayName || !bound.WeChatBound {
		t.Fatalf("changed legacy account %+v", bound)
	}
	again, err := store.FindOrCreateWeChat(ctx, "app", "open", "")
	if err != nil || again.ID != old.ID {
		t.Fatal("login did not use bound account")
	}
	if _, err = store.BindWeChat(ctx, old.ID, "app", "open", ""); err != nil {
		t.Fatal("binding is not idempotent", err)
	}
	other, err := store.FindOrCreateWeChat(ctx, "app", "other-open", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.BindWeChat(ctx, other.ID, "app", "open", ""); !errors.Is(err, user.ErrWeChatAlreadyBound) {
		t.Fatalf("identity stolen: %v", err)
	}
	if _, err = store.BindWeChat(ctx, old.ID, "app", "third-open", ""); !errors.Is(err, user.ErrWeChatAlreadyBound) {
		t.Fatalf("existing binding replaced: %v", err)
	}
	if _, err = store.BindWeChat(ctx, "missing-user", "app", "unbound-open", ""); !errors.Is(err, user.ErrNotFound) {
		t.Fatalf("bound nonexistent account: %v", err)
	}
}
