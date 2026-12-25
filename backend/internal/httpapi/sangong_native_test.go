//go:build sangong_e2e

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

// Run native page controllers against the real API on an isolated test DB.
func TestSangongMiniProgram(t *testing.T) {
	t.Run("Guests", func(t *testing.T) { runSangongMiniProgram(t, false) })
	t.Run("Points", func(t *testing.T) { runSangongMiniProgram(t, true) })
}

func runSangongMiniProgram(t *testing.T, points bool) {
	t.Helper()
	s, auth := battleTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 110*time.Second)
	defer cancel()
	admin := auth.MiniAdmin()
	f, err := admin.GetFeature(ctx, "sangong")
	if err != nil {
		t.Fatal(err)
	}
	_, err = admin.UpdateFeature(ctx, "sangong", "operator", f.Revision, miniadmin.FeatureSettings{
		Enabled: true, Audience: "all", VisiblePlacements: []string{"home", "discover", "recent"},
	})
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join("..", "..", "..", "scripts", "e2e-sangong.cjs")
	cmd := exec.CommandContext(ctx, "node", file, s.URL)
	if points {
		type account struct {
			Name  string `json:"name"`
			Token string `json:"token"`
		}
		var seats []account
		for i, name := range []string{"阿星", "夏天", "小秋"} {
			user := scoreRequestJSON[sessionResponse](t, s.Client(), "POST", s.URL+"/api/v1/auth/register", map[string]any{
				"username": fmt.Sprintf("1380013800%d", i+1), "displayName": name, "password": "password-123",
				"securityQuestion": "Question?", "securityAnswer": "Answer",
			}, "", 201)
			reward := requestJSON[struct{ SignReward int }](t, s.Client(), "POST",
				s.URL+"/api/v1/miniprogram/points/sign", "{}", user.AccessToken, 200)
			if reward.SignReward != 20 {
				t.Fatalf("sign-in reward %d, want 20", reward.SignReward)
			}
			seats = append(seats, account{name, user.AccessToken})
		}
		data, err := json.Marshal(seats)
		if err != nil {
			t.Fatal(err)
		}
		// Keep local test credentials out of argv, logs and the source tree.
		cmd.Args = append(cmd.Args, "--points")
		cmd.Stdin = bytes.NewReader(data)
	}
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, output)
	}
	t.Logf("%s", output)
}
