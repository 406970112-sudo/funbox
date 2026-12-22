package miniadmin

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/roles"
)

func TestRewardedAdGate(t *testing.T) {
	ctx, s := context.Background(), rewardsStore(t)
	now := time.Now()
	f, err := s.GetFeature(ctx, RewardedAdID)
	if err != nil || f.Enabled || f.Audience != "mini_admin" || f.RewardedAd == nil || *f.RewardedAd != (RewardedAdSettings{"", 50, 3, 60}) {
		t.Fatal(f, err)
	}
	settings := f.FeatureSettings
	settings.Enabled = true
	for _, bad := range []RewardedAdSettings{{"", 50, 3, 60}, {"not-an-ad", 1, 1, 1}, {"adunit-x", 0, 1, 1}, {"adunit-x", 10001, 1, 1}, {"adunit-x", 5, 0, 0}, {"adunit-x", 5, 101, 0}, {"adunit-x", 5, 1, -1}, {"adunit-x", 5, 1, 86401}} {
		settings.RewardedAd = &bad
		if _, err = s.UpdateFeature(ctx, RewardedAdID, "owner", 0, settings); !errors.Is(err, ErrFeatureInvalid) {
			t.Fatal(bad, err)
		}
	}
	settings.RewardedAd = &RewardedAdSettings{" adunit-test ", 50, 3, 60}
	if _, err = s.UpdateFeature(ctx, "add-guide", "owner", 0, settings); !errors.Is(err, ErrFeatureInvalid) {
		t.Fatal(err)
	}
	if err = s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	publish := func() {
		t.Helper()
		f, err = s.UpdateFeature(ctx, RewardedAdID, "owner", f.Revision, settings)
		if err != nil {
			t.Fatal(err)
		}
	}
	publish()
	publish()
	if f.Revision != 1 || f.RewardedAd.AdUnitID != "adunit-test" {
		t.Fatal(f)
	}
	check := func(uid string, role roles.Role, visible bool) {
		t.Helper()
		w, err := s.WalletForRole(ctx, uid, role, now)
		if err != nil || (w.RewardedAd != nil) != visible {
			t.Fatal(uid, w.RewardedAd, err)
		}
		_, err = s.StartAd(ctx, uid, role, [32]byte{}, f.Revision, now)
		if visible && err != nil || !visible && !errors.Is(err, ErrAdUnavailable) {
			t.Fatal(uid, err)
		}
	}
	check("u", roles.Admin, false)
	check("owner", roles.Normal, true)
	settings.Audience = "vip"
	publish()
	check("u", roles.Normal, false)
	check("u", roles.SVIP, true)
	settings.VisiblePlacements = []string{}
	publish()
	check("u", roles.SVIP, false)
	settings.VisiblePlacements = []string{"points"}
	settings.Maintenance = true
	publish()
	check("u", roles.SVIP, false)
	settings.Maintenance = false
	settings.Enabled = false
	settings.RewardedAd = nil
	publish()
	if f.RewardedAd.AdUnitID != "adunit-test" {
		t.Fatal(f)
	}
	check("u", roles.SVIP, false)
}

func TestRewardedAdCredits(t *testing.T) {
	ctx, s := context.Background(), rewardsStore(t)
	if err := s.BootstrapOwner(ctx, "owner"); err != nil {
		t.Fatal(err)
	}
	settings := FeatureSettings{Enabled: true, VisiblePlacements: []string{"points"}, Audience: "signed_in", RewardedAd: &RewardedAdSettings{"adunit-test", 50, 2, 60}}
	f, err := s.UpdateFeature(ctx, RewardedAdID, "owner", 0, settings)
	if err != nil {
		t.Fatal(err)
	}
	session := [32]byte{5}
	now := time.Date(2026, 12, 23, 23, 55, 0, 0, beijing)
	start := func() string {
		t.Helper()
		id, err := s.StartAd(ctx, "u", roles.Normal, session, f.Revision, now)
		if err != nil || id == "" {
			t.Fatal(id, err)
		}
		return id
	}
	claim := func(id string, gain int, want error) {
		t.Helper()
		got, err := s.ClaimAd(ctx, "u", roles.Normal, session, id, now)
		if got != gain || !errors.Is(err, want) {
			t.Fatalf("got %d %v, expected %d %v", got, err, gain, want)
		}
	}
	id := start()
	claim(id, 0, ErrAdTicket)
	now = now.Add(5 * time.Second)
	if _, err = s.ClaimAd(ctx, "owner", roles.Normal, session, id, now); !errors.Is(err, ErrAdTicket) {
		t.Fatal(err)
	}
	if _, err = s.ClaimAd(ctx, "u", roles.Normal, [32]byte{6}, id, now); !errors.Is(err, ErrAdTicket) {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	results := make(chan int, 12)
	for i := 0; i < cap(results); i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			gain, err := s.ClaimAd(ctx, "u", roles.Normal, session, id, now)
			if err != nil {
				t.Error(err)
			}
			results <- gain
		}()
	}
	wg.Wait()
	close(results)
	total := 0
	for v := range results {
		total += v
	}
	if total != 50 {
		t.Fatal(total)
	}
	if _, err = s.StartAd(ctx, "u", roles.Normal, session, f.Revision, now); !errors.Is(err, ErrAdLimit) {
		t.Fatal(err)
	}
	w, err := s.WalletForRole(ctx, "u", roles.Normal, now)
	if err != nil || w.Balance != 50 || w.Days != 0 || w.Signed || w.Tasks.WeekClaimed != 0 || w.RewardedAd.WaitSeconds != 60 || w.RewardedAd.Watched != 1 {
		t.Fatal(w, err)
	}
	if _, err = s.Sign(ctx, "u", now); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Minute)
	stale := start()
	settings.RewardedAd.Reward = 75
	f, err = s.UpdateFeature(ctx, RewardedAdID, "owner", 1, settings)
	if err != nil || f.Revision != 2 {
		t.Fatal(f, err)
	}
	now = now.Add(3 * time.Second)
	claim(stale, 0, ErrAdUnavailable)
	id = start()
	now = now.Add(5 * time.Second)
	claim(id, 75, nil)
	claim(id, 0, nil)
	now = now.Add(time.Minute)
	if _, err = s.StartAd(ctx, "u", roles.Normal, session, f.Revision, now); !errors.Is(err, ErrAdLimit) {
		t.Fatal(err)
	}
	w, err = s.WalletForRole(ctx, "u", roles.Normal, now)
	if err != nil || w.RewardedAd.Earned != 125 || w.Balance != 135 || w.History[0].Source != RewardedAdID || w.History[0].Delta != 75 || w.Tasks.DailyClaimed != 0 {
		t.Fatal(w, err)
	}
	ledger, err := s.AdminPointsLedger(ctx, "owner", "u", "income", 0, 10)
	if err != nil || len(ledger.Entries) != 3 || ledger.Entries[0].Balance != 135 || ledger.Entries[1].Balance != 60 || ledger.Entries[2].Balance != 50 {
		t.Fatal(ledger, err)
	}
	now = now.Add(3 * time.Minute)
	expired := start()
	now = now.Add(adTicketLife)
	claim(expired, 0, ErrAdTicket)
	disabled := start()
	settings.Enabled = false
	if _, err = s.UpdateFeature(ctx, RewardedAdID, "owner", f.Revision, settings); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Minute)
	claim(disabled, 0, ErrAdUnavailable)
}
