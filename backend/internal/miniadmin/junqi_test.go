package miniadmin

import (
	"context"
	"slices"
	"testing"
)

func TestJunqiEntryVersionAndHomeLayout(t *testing.T) {
	store := rewardsStore(t)
	release := context.Background()
	trial := WithFeatureVersion(release, "trial")
	develop := WithFeatureVersion(release, "develop")
	for _, ctx := range []context.Context{release, trial, develop} {
		feature, err := store.GetFeature(ctx, "junqi")
		if err != nil || feature.Enabled || feature.Revision != 0 || feature.Name != "军棋对战" ||
			!slices.Equal(feature.VisiblePlacements, []string{"home", "discover", "recent"}) {
			t.Fatal(FeatureVersion(ctx), feature, err)
		}
	}
	layout, err := store.HomeLayout(release)
	if err != nil || slices.Contains(layout.IDs, "junqi") {
		t.Fatal(layout, err)
	}
	trialCards := []string{"junqi", "xiangqi"}
	if _, err := store.UpdateHomeLayout(trial, "owner", HomeLayout{IDs: trialCards}); err != nil {
		t.Fatal(err)
	}
	settings := FeatureSettings{Enabled: true, Audience: "vip", VisiblePlacements: []string{"home", "recent"}}
	if _, err := store.UpdateFeature(trial, "junqi", "owner", 0, settings); err != nil {
		t.Fatal(err)
	}
	// Reopening an upgraded store must preserve independent version policies and layouts.
	store, err = Open(store.db)
	if err != nil {
		t.Fatal(err)
	}
	for _, ctx := range []context.Context{release, trial, develop} {
		feature, err := store.GetFeature(ctx, "junqi")
		if err != nil || feature.Enabled != (ctx == trial) {
			t.Fatal(FeatureVersion(ctx), feature, err)
		}
		want := layout.IDs
		if ctx == trial {
			want = trialCards
			if feature.Allows("normal") || !feature.Allows("vip") ||
				!slices.Equal(feature.VisiblePlacements, settings.VisiblePlacements) {
				t.Fatal(feature)
			}
		}
		got, err := store.HomeLayout(ctx)
		if err != nil || !slices.Equal(got.IDs, want) {
			t.Fatal(FeatureVersion(ctx), got, err)
		}
	}
}
