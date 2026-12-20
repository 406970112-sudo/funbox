//go:build holdem_e2e

package httpapi

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
)

// Run with -tags=holdem_e2e on a checkout with Node.js. Every scenario has
// its own throwaway database, feature policy and HTTP rate-limit window.
func TestHoldemMiniProgram(t *testing.T) {
	for _, part := range []string{"TEXT", "CREATE", "VOICE"} {
		t.Setenv("HOLDEM_DISABLE_"+part, "0")
	}
	for _, mode := range []string{"heads-up", "play", "chat", "voice"} {
		t.Run(mode, func(t *testing.T) {
			s, auth := battleTestServer(t)
			ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			defer cancel()
			admin := auth.MiniAdmin()
			f, err := admin.GetFeature(ctx, "holdem")
			if err != nil {
				t.Fatal(err)
			}
			_, err = admin.UpdateFeature(ctx, "holdem", "operator", f.Revision, miniadmin.FeatureSettings{
				Enabled: true, Audience: "all", VisiblePlacements: []string{"home"},
			})
			if err != nil {
				t.Fatal(err)
			}
			file := filepath.Join("..", "..", "..", "scripts", "e2e-holdem.cjs")
			command := exec.CommandContext(ctx, "node", file, s.URL, mode)
			if output, err := command.CombinedOutput(); err != nil {
				t.Fatalf("%s: %v\n%s", mode, err, output)
			}
		})
	}
}
