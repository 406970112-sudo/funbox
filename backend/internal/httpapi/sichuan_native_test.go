//go:build sichuan_e2e

package httpapi

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
)

// Exercise four native controllers against the API and a throwaway database.
func TestSichuanMiniProgram(t *testing.T) {
	s, auth := battleTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	admin := auth.MiniAdmin()
	f, err := admin.GetFeature(ctx, "sichuan")
	if err != nil || f.Enabled {
		t.Fatal("expected an opt-in feature", err)
	}
	_, err = admin.UpdateFeature(ctx, "sichuan", "operator", f.Revision, miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"home"}})
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join("..", "..", "..", "scripts", "e2e-sichuan.cjs")
	command := exec.CommandContext(ctx, "node", file, s.URL)
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, output)
	}
}
