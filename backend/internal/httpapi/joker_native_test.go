//go:build joker_e2e

package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
)

func TestJokerMiniProgram(t *testing.T) {
	t.Run("Guests", func(t *testing.T) { runJokerMiniProgram(t, "release", false) })
	t.Run("Points", func(t *testing.T) { runJokerMiniProgram(t, "release", true) })
	t.Run("Development", func(t *testing.T) { runJokerMiniProgram(t, "develop", false) })
	t.Run("Trial", func(t *testing.T) { runJokerMiniProgram(t, "trial", true) })
}

// Each pair of native page controllers uses an isolated HTTP server and SQLite database.
func runJokerMiniProgram(t *testing.T, version string, points bool) {
	t.Helper()
	server, auth := battleTestServer(t)
	ctx, cancel := context.WithTimeout(miniadmin.WithFeatureVersion(context.Background(), version), 40*time.Second)
	defer cancel()
	admin := auth.MiniAdmin()
	f, err := admin.GetFeature(ctx, "joker")
	if err != nil {
		t.Fatal(err)
	}
	_, err = admin.UpdateFeature(ctx, "joker", "operator", f.Revision, miniadmin.FeatureSettings{
		Enabled: true, Audience: "all", VisiblePlacements: []string{"home", "discover", "recent"},
	})
	if err != nil {
		t.Fatal(err)
	}
	script := filepath.Join("..", "..", "..", "scripts", "e2e-joker.cjs")
	cmd := exec.CommandContext(ctx, "node", script, server.URL, version)
	if points {
		var accounts []sessionResponse
		for i, name := range []string{"小北", "阿南"} {
			user := scoreRequestJSON[sessionResponse](t, server.Client(), "POST", server.URL+"/api/v1/auth/register", map[string]any{
				"username": fmt.Sprintf("1380013800%d", i+1), "displayName": name, "password": "password-123",
				"securityQuestion": "Question?", "securityAnswer": "Answer",
			}, "", 201)
			reward := requestJSON[struct{ SignReward int }](t, server.Client(), "POST",
				server.URL+"/api/v1/miniprogram/points/sign", "{}", user.AccessToken, 200)
			if reward.SignReward != 20 {
				t.Fatalf("sign-in reward %d, want 20", reward.SignReward)
			}
			accounts = append(accounts, user)
		}
		data, err := json.Marshal(accounts)
		if err != nil {
			t.Fatal(err)
		}
		// Only send test credentials to this child process. Never put them on the command line.
		cmd.Args = append(cmd.Args, "--points")
		cmd.Stdin = bytes.NewReader(data)
	}
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, output)
	}
	t.Logf("%s", output)
}
