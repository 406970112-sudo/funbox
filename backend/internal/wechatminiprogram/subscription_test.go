package wechatminiprogram

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestSubscriptionWeChatTokenRefresh(t *testing.T) {
	var tokens, sends atomic.Int32
	wx := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" {
			t.Errorf("unexpected method %s", r.Method)
		}
		switch r.URL.Path {
		case "/cgi-bin/stable_token":
			n := tokens.Add(1)
			var payload struct {
				Force bool `json:"force_refresh"`
			}
			if json.NewDecoder(r.Body).Decode(&payload) != nil || payload.Force != (n == 2) {
				t.Error("bad refresh flag")
			}
			fmt.Fprintf(w, `{"access_token":"token+%d","expires_in":7200}`, n)
		case "/cgi-bin/message/subscribe/send":
			n := sends.Add(1)
			if r.URL.Query().Get("access_token") != fmt.Sprintf("token+%d", min(2, n)) {
				t.Error("not using refreshed token")
			}
			var payload struct {
				State    string `json:"miniprogram_state"`
				Language string `json:"lang"`
			}
			if json.NewDecoder(r.Body).Decode(&payload) != nil || payload.State != "developer" || payload.Language != "zh_CN" {
				t.Error("missing environment or language")
			}
			if n == 1 {
				io.WriteString(w, `{"errcode":42001}`)
			} else {
				io.WriteString(w, `{"errcode":0,"errmsg":"ok"}`)
			}
		default:
			t.Error("unexpected endpoint")
		}
	}))
	defer wx.Close()
	c, err := NewClient(Config{AppID: "app", AppSecret: "secret", BaseURL: wx.URL, EnvVersion: "develop", Page: "pages/index/index"})
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := c.SendSubscription(context.Background(), "recipient", "tmpl", "page", map[string]string{"thing1": "生日"}); err != nil {
			t.Fatal(err)
		}
	}
	if sends.Load() != 3 || tokens.Load() != 2 {
		t.Fatal("unexpected token refresh count")
	}
}

func TestSubscriptionWeChatFailures(t *testing.T) {
	for _, tt := range []struct {
		name, body string
		want       error
	}{
		{"revoked", `{"errcode":43101}`, ErrSubscriptionRevoked},
		{"unbound", `{"errcode":40003}`, ErrSubscriptionRevoked},
		{"busy", `{"errcode":-1}`, ErrSubscriptionUnavailable},
		{"permanent", `{"errcode":47003,"errmsg":"sensitive"}`, nil},
		{"empty", `{}`, ErrSubscriptionUnknown},
		{"unknown", `unreadable`, ErrSubscriptionUnknown},
		{"token-failed", "", ErrSubscriptionUnavailable},
		{"network-failed", "", ErrSubscriptionUnknown},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/cgi-bin/stable_token" {
					if tt.name == "token-failed" {
						io.WriteString(w, `{"errcode":40013,"errmsg":"sensitive"}`)
						return
					}
					io.WriteString(w, `{"access_token":"sensitive","expires_in":7200}`)
					return
				}
				calls.Add(1)
				if tt.name == "network-failed" {
					panic(http.ErrAbortHandler)
				}
				io.WriteString(w, tt.body)
			}))
			defer server.Close()
			c, err := NewClient(Config{AppID: "app", AppSecret: "secret", BaseURL: server.URL, Page: "pages/index/index"})
			if err != nil {
				t.Fatal(err)
			}
			err = c.SendSubscription(context.Background(), "recipient", "tmpl", "page", nil)
			if err == nil || strings.Contains(err.Error(), "sensitive") || calls.Load() > 1 {
				t.Fatalf("bad failure response, calls %d", calls.Load())
			}
			if tt.want == nil {
				var apiErr *APIError
				if !errors.As(err, &apiErr) || apiErr.Code != 47003 {
					t.Fatal(err)
				}
			} else if !errors.Is(err, tt.want) {
				t.Fatal(err)
			}
		})
	}
}
