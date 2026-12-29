package wechatminiprogram

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestClientGeneratesCodeAndCachesAccessToken(t *testing.T) {
	var tokenCalls atomic.Int32
	var codeCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Fatalf("method = %s", r.Method)
		}
		switch r.URL.Path {
		case "/cgi-bin/stable_token":
			tokenCalls.Add(1)
			var payload map[string]any
			if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
				t.Fatal(err)
			}
			if payload["appid"] != "app-id" || payload["secret"] != "app-secret" {
				t.Fatalf("stable token payload = %#v", payload)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "token-1", "expires_in": 7200})
		case "/wxa/getwxacodeunlimit":
			codeCalls.Add(1)
			if r.URL.Query().Get("access_token") != "token-1" {
				t.Fatalf("access token = %q", r.URL.Query().Get("access_token"))
			}
			var payload map[string]any
			if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
				t.Fatal(err)
			}
			expectedPage := "pages/score/room/index"
			env, check := "release", true
			if payload["scene"] == "h_0123456789012345678901" {
				expectedPage = "packages/three-card/table/index"
			} else if payload["scene"] == "th_r_0123456789012345678901" {
				expectedPage, env, check = "packages/three-card/holdem/index", "trial", false
			} else if payload["scene"] == "sg_d_0123456789012345678901" {
				expectedPage, env, check = "packages/three-card/sangong/index", "trial", false
			} else if payload["scene"] == "jk_d_0123456789012345678901" {
				expectedPage, env, check = "packages/three-card/joker/index", "trial", false
			} else if payload["scene"] == "gmd_0123456789012345678901" {
				expectedPage, env, check = "packages/gomoku/table/index", "trial", false
			} else if payload["scene"] == "xqr_0123456789012345678901" {
				expectedPage, env, check = "packages/xiangqi/table/index", "develop", false
			} else if payload["scene"] == "jqh_0123456789012345678901" {
				expectedPage, env, check = "packages/junqi/table/index", "trial", false
			} else if payload["scene"] == "trial" || payload["scene"] == "develop" {
				expectedPage, env, check = "packages/three-card/table/index", payload["scene"].(string), false
			} else if payload["scene"] != "scene-1" {
				t.Errorf("unexpected scene %v", payload["scene"])
			}
			if payload["page"] != expectedPage {
				t.Fatalf("code payload = %#v", payload)
			}
			if payload["width"] != float64(430) || payload["env_version"] != env || payload["check_path"] != check {
				t.Fatalf("code options = %#v", payload)
			}
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 0x50, 0x4e, 0x47})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)

	client, err := NewClient(Config{
		AppID: "app-id", AppSecret: "app-secret", BaseURL: server.URL,
		Page: "pages/score/room/index", EnvVersion: "release", Width: 430,
		CheckPath: true, RequestTimeout: time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		data, mediaType, width, err := client.Generate(context.Background(), "scene-1")
		if err != nil {
			t.Fatal(err)
		}
		if len(data) != 4 || mediaType != "image/png" || width != 430 {
			t.Fatalf("data=%v mediaType=%q width=%d", data, mediaType, width)
		}
	}
	for _, env := range []string{"trial", "develop", "release", "other", ""} {
		scene := "h_0123456789012345678901"
		if env == "trial" || env == "develop" {
			scene = env
		}
		if _, _, _, err := client.GenerateBattle(context.Background(), scene, env); err != nil {
			t.Fatal(err)
		}
	}
	if _, _, _, err := client.GenerateBattle(context.Background(), "xqr_0123456789012345678901", "develop"); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := client.GenerateBattle(context.Background(), "jqh_0123456789012345678901", "trial"); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := client.GenerateBattle(context.Background(), "th_r_0123456789012345678901", "trial"); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := client.GenerateBattle(context.Background(), "sg_d_0123456789012345678901", "trial"); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := client.GenerateBattle(context.Background(), "jk_d_0123456789012345678901", "trial"); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := client.GenerateBattle(context.Background(), "gmd_0123456789012345678901", "trial"); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := client.Generate(context.Background(), "scene-1"); err != nil {
		t.Fatal(err)
	}
	if tokenCalls.Load() != 1 || codeCalls.Load() != 14 {
		t.Fatalf("tokenCalls=%d codeCalls=%d", tokenCalls.Load(), codeCalls.Load())
	}
}

func TestClientReturnsWechatAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/cgi-bin/stable_token":
			_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "token-1", "expires_in": 7200})
		case "/wxa/getwxacodeunlimit":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"errcode": 41030, "errmsg": "invalid page"})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)

	client, err := NewClient(Config{
		AppID: "app-id", AppSecret: "app-secret", BaseURL: server.URL,
		Page: "pages/score/room/index", EnvVersion: "release", Width: 430,
		CheckPath: true, RequestTimeout: time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	_, _, _, err = client.Generate(context.Background(), "scene-1")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.Code != 41030 {
		t.Fatalf("error = %v", err)
	}
}
