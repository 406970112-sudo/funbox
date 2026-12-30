//go:build hotstreet_e2e

package httpapi

import (
	"context"
	"os"
	"os/exec"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
)

// Exercise two independent instances of the actual page, transport, pad and
// fight engine against a private server and a disposable user database.
func TestHotstreetPeers(t *testing.T) {
	server, svc := battleTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Second)
	defer cancel()
	_, err := svc.MiniAdmin().UpdateFeature(ctx, "hotstreet", "operator", 0, miniadmin.FeatureSettings{Enabled: true, Audience: "all", VisiblePlacements: []string{"discover"}})
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(ctx, "node", "../../../miniprogram/tests/helpers/hotstreet-peers.cjs", server.URL)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
