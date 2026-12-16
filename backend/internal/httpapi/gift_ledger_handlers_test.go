package httpapi

import (
	"context"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/giftledger"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/user"
)

func TestGiftLedgerHTTP(t *testing.T) {
	path := filepath.Join(t.TempDir(), "app.db")
	users, err := user.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer users.Close()
	socialStore, err := social.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer socialStore.Close()
	cfg := config.Config{
		Database: config.DatabaseConfig{Path: path},
		Auth:     config.AuthConfig{TokenTTL: time.Hour},
		Security: config.SecurityConfig{MaxRequestBodyBytes: 64 << 10, RateLimitMax: 200, RateLimitWindow: time.Minute},
	}
	service := auth.NewService(users, []byte(strings.Repeat("k", 32)), time.Hour)
	server := NewServer(cfg, nil, nil, service, socialStore, nil)
	defer server.Shutdown(context.Background())
	ts := httptest.NewServer(server.Handler)
	defer ts.Close()
	client := ts.Client()
	url := ts.URL + "/api/v1/miniprogram/gift-ledger"
	login := func(phone string) string {
		return requestJSON[sessionResponse](t, client, "POST", ts.URL+"/api/v1/auth/register", `{"username":"`+phone+`","password":"password-123","displayName":"User","securityQuestion":"Question?","securityAnswer":"Answer"}`, "", 201).AccessToken
	}
	owner, other := login("13800138001"), login("13800138002")
	requestJSON[map[string]string](t, client, "GET", url, "", "", 401)
	post := func(token, body string, code int) giftledger.Change {
		return requestJSON[giftledger.Change](t, client, "POST", url, body, token, code)
	}
	read := func(token string) giftledger.Snapshot {
		return requestJSON[giftledger.Snapshot](t, client, "GET", url, "", token, 200)
	}
	if s := read(owner); s.Revision != 0 || len(s.Records) != 0 || len(s.Contacts) != 0 {
		t.Fatal(s)
	}
	c := post(owner, `{"action":"contact","revision":0,"contact":{"name":" 陈明 ","relation":"同事","memo":"研发部"}}`, 200).Contact
	if c == nil || c.Name != "陈明" {
		t.Fatal(c)
	}
	post(owner, `{"action":"contact","revision":1,"contact":{"name":"陈明","relation":"同事","memo":"研发部"}}`, 409)
	post(owner, `{"action":"contact","revision":1,"contact":{"name":"陈明","relation":"同事","memo":"设计部"}}`, 200)
	post(owner, `{"action":"reason","revision":2,"reason":"慰问家属"}`, 200)
	record := fmt.Sprintf(`{"contactId":%d,"fen":10501,"direction":"in","reason":"慰问家属","date":"2026-11-16","note":"邻里"}`, c.ID)
	add := func(rev int, r string) string {
		return fmt.Sprintf(`{"action":"record","revision":%d,"record":%s}`, rev, r)
	}
	post(other, add(0, record), 404)
	for _, bad := range []string{strings.Replace(record, "10501", "0", 1), strings.Replace(record, "11-16", "02-30", 1), strings.Replace(record, "10501", "4.2", 1)} {
		post(owner, add(3, bad), 400)
	}
	r := post(owner, add(3, record), 200).Record
	post(owner, add(3, record), 409)
	post(owner, add(4, record), 409)
	post(owner, strings.Replace(add(4, record), "{", `{"confirmDuplicate":true,`, 1), 200)
	edit := strings.Replace(record, "{", fmt.Sprintf(`{"id":%d,`, r.ID), 1)
	post(owner, add(5, strings.Replace(edit, "10501", "60000", 1)), 200)
	post(other, fmt.Sprintf(`{"action":"delete","deleteId":%d}`, r.ID), 404)
	post(other, fmt.Sprintf(`{"action":"contact","contact":{"id":%d,"name":"改名","relation":"朋友"}}`, c.ID), 404)
	if s := read(other); len(s.Records)+len(s.Reasons)+len(s.Contacts) != 0 || s.Revision != 0 {
		t.Fatal(s)
	}
	if s := read(owner); s.Revision != 6 || len(s.Records) != 2 || s.Records[1].Fen != 60000 || len(s.Contacts) != 2 || s.Reasons[0] != "慰问家属" {
		t.Fatal(s)
	}
	post(owner, fmt.Sprintf(`{"action":"delete","revision":6,"deleteId":%d}`, r.ID), 200)
	if s := read(owner); len(s.Records) != 1 || s.Records[0].Fen != 10501 {
		t.Fatal(s)
	}
	_, err = users.MiniAdmin().UpdateFeature(context.Background(), "gift-ledger", "operator", 0, miniadmin.FeatureSettings{Audience: "all", Maintenance: true, Enabled: true, VisiblePlacements: []string{"discover"}})
	if err != nil {
		t.Fatal(err)
	}
	requestJSON[map[string]string](t, client, "GET", url, "", owner, 503)
}
