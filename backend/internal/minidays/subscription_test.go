package minidays

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"

	"my-first-expo-app/backend/internal/user"
)

func TestSubscriptionGrants(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "days.db")
	users, err := user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer users.Close()
	owner, err := users.FindOrCreateWeChat(ctx, "app", "recipient", "")
	if err != nil {
		t.Fatal(err)
	}
	other, err := users.FindOrCreateWeChat(ctx, "app", "different", "")
	if err != nil {
		t.Fatal(err)
	}
	s, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	sub := Subscription{AppID: "app", TemplateID: "template", Mode: "once"}
	grant := func(id string, accepted bool) {
		t.Helper()
		if err := s.RegisterSubscription(ctx, owner.ID, sub, id, accepted); err != nil {
			t.Fatal(err)
		}
	}
	check := func(left int) {
		t.Helper()
		if actual, bound, err := s.SubscriptionStatus(ctx, owner.ID, sub); err != nil || !bound || actual != left {
			t.Fatalf("expected %d, got %d (bound %v, error %v)", left, actual, bound, err)
		}
	}
	check(0)
	if err := s.RegisterSubscription(ctx, owner.ID, sub, "short", true); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	grant("request-1", true)
	grant("request-1", true)
	check(1)
	for _, test := range []struct {
		id  string
		sub Subscription
	}{
		{other.ID, sub},
		{owner.ID, Subscription{AppID: "another", TemplateID: "template", Mode: "once"}},
		{owner.ID, Subscription{AppID: "app", TemplateID: "changed", Mode: "once"}},
		{owner.ID, Subscription{AppID: "app", TemplateID: "template", Mode: "longterm"}},
	} {
		if r, err := s.ReserveSubscription(ctx, test.id, test.sub); err != nil || r.OpenID != "" {
			t.Fatal("cross-account or cross-template delivery", err)
		}
	}
	var wg sync.WaitGroup
	var grants atomic.Int32
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := s.ReserveSubscription(ctx, owner.ID, sub)
			if err != nil {
				t.Error(err)
			}
			if r.OpenID == "recipient" {
				grants.Add(1)
			}
		}()
	}
	wg.Wait()
	if grants.Load() != 1 {
		t.Fatal("expected exactly one reservation")
	}
	grant("request-1", true)
	check(0)
	grant("request-2", true)
	grant("request-3", true)
	check(2)
	reserve := func() Reservation {
		t.Helper()
		r, err := s.ReserveSubscription(ctx, owner.ID, sub)
		if err != nil || r.OpenID != "recipient" {
			t.Fatal("missing grant", err)
		}
		return r
	}
	reject := func(r Reservation, revoked bool) {
		t.Helper()
		if err := s.RejectSubscription(ctx, r, revoked); err != nil {
			t.Fatal(err)
		}
	}
	reject(reserve(), false)
	check(2)
	inFlight := reserve()
	grant("request-4", false)
	reject(inFlight, false)
	check(0)
	sub.Mode = "longterm"
	grant("request-5", true)
	grant("request-6", true)
	reserve()
	reserve()
	check(1)
	reject(reserve(), true)
	check(0)
}
