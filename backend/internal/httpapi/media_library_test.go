package httpapi

import (
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"my-first-expo-app/backend/internal/tingyou"
)

func TestMediaLibraryGates(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+"/api/v1/miniprogram/media/"
	entry := f.Server.URL + "/api/v1/miniprogram/page-entry/media.listening?contract=3&placement="
	for _, placement := range []string{"discover", "recent", "home"} {
		page := requestJSON[map[string]any](t, c, "GET", entry+placement, "", "", 200)
		if page["access"] != "visible" || page["pageKey"] != "media.listening" || page["spec"] == nil {
			t.Fatalf("missing listening template for %s", placement)
		}
	}
	requestJSON[map[string]any](t, c, "GET", entry+"profile", "", "", 403)
	requestJSON[map[string]any](t, c, "GET", root+"books?page=0", "", "", 400)
	requestJSON[map[string]any](t, c, "GET", root+"books?page=1&category=unsupported", "", "", 400)
	requestJSON[map[string]any](t, c, "GET", root+"books/bad", "", "", 400)
	requestJSON[map[string]any](t, c, "POST", root+"books/10/play/0", "{}", f.MemberToken, 400)
	requestJSON[map[string]any](t, c, "GET", f.Server.URL+"/miniprogram/library/covers/not-an-image.jpg", "", "", 400)
}

func TestMediaLibraryOnlyRoutesBooks(t *testing.T) {
	mux := http.NewServeMux()
	registerMediaLibrary(mux, &Server{})
	for _, tc := range []struct{ method, path string }{
		{"GET", "other"}, {"GET", "other/1"}, {"POST", "other/1/play/1"},
	} {
		r := httptest.NewRequest(tc.method, "/api/v1/miniprogram/media/"+tc.path, nil)
		if _, pattern := mux.Handler(r); pattern != "" {
			t.Fatalf("unexpected media route: %s", pattern)
		}
	}
}

func TestMediaTicketExpiry(t *testing.T) {
	m := newMediaLibrary()
	key := m.issue("https://invalid.example/test")
	ticket := m.tickets[key]
	ticket.expires = time.Now().Add(-time.Minute)
	m.tickets[key] = ticket
	r := httptest.NewRequest("GET", "/miniprogram/library/streams/"+key, nil)
	r.SetPathValue("key", key)
	w := httptest.NewRecorder()
	m.stream(w, r)
	if w.Code != 410 {
		t.Fatal(w.Code)
	}
	m.issue("new")
	if len(m.tickets) != 1 {
		t.Fatal("expired tickets retained")
	}
}

// Explicit, opt-in provider smoke test. No credentials or media are persisted.
func TestMediaLibraryLive(t *testing.T) {
	if os.Getenv("TINGYOU_LIVE_TEST") != "1" {
		t.Skip("set TINGYOU_LIVE_TEST=1 for live catalog and byte-range requests")
	}
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+"/api/v1/miniprogram/media/books"
	for _, query := range []string{"", "?category=" + url.QueryEscape("玄幻"), "?keyword=" + url.QueryEscape("西游记")} {
		list := requestJSON[tingyou.List](t, c, "GET", root+query, "", "", 200)
		if len(list.Items) == 0 || list.Items[0].ID == "" || len(list.Categories) == 0 {
			t.Fatal("empty list")
		}
		t.Logf("%s list: %d items; more=%t", query, len(list.Items), list.HasMore)
	}
	const id = "9610055882"
	b := requestJSON[tingyou.Detail](t, c, "GET", root+"/"+id, "", "", 200)
	if len(b.Episodes) == 0 || b.Cover == "" || b.ID != id {
		t.Fatal("incomplete book")
	}
	t.Logf("book with %d chapters", len(b.Episodes))
	img, err := c.Get(f.Server.URL + "/miniprogram/" + b.Cover)
	if err != nil {
		t.Fatal(err)
	}
	defer img.Body.Close()
	if _, err := jpeg.DecodeConfig(img.Body); err != nil || img.StatusCode != 200 {
		t.Fatalf("cover %d %v", img.StatusCode, err)
	}
	resp := requestJSON[map[string]string](t, c, "POST", root+"/"+id+"/play/"+b.Episodes[0].ID, "{}", "", 200)
	if !strings.HasPrefix(resp["key"], "library/streams/") {
		t.Fatal("expected a ticket")
	}
	for _, offset := range []string{"0-1", "65536-65537"} {
		req, _ := http.NewRequest("GET", f.Server.URL+"/miniprogram/"+resp["key"], nil)
		req.Header.Set("Range", "bytes="+offset)
		res, err := c.Do(req)
		if err != nil {
			t.Fatal("range request failed")
		}
		data, err := io.ReadAll(io.LimitReader(res.Body, 3))
		res.Body.Close()
		t.Logf("range status=%d type=%s content-range=%s", res.StatusCode, res.Header.Get("Content-Type"), res.Header.Get("Content-Range"))
		if err != nil || res.StatusCode != 206 || len(data) != 2 || !strings.HasPrefix(res.Header.Get("Content-Range"), "bytes "+offset+"/") {
			t.Fatal("bad range response")
		}
	}
}
