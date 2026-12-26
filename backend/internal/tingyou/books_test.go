package tingyou

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type testTransport func(*http.Request) (*http.Response, error)

func (f testTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func testClient(reply func(*http.Request) string) *Client {
	c := New()
	c.http.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(reply(req)))}, nil
	})
	return c
}

func TestBookLists(t *testing.T) {
	ctx := context.Background()
	c := testClient(func(r *http.Request) string {
		if r.URL.Host != "tingyoufm.com" {
			t.Errorf("host %s", r.URL.Host)
		}
		switch r.URL.Path {
		case "/listening-api/rank":
			return `{"items":[{"id":9610055882,"title":"西游记","cover_url":"https://file.tingyou8.vip/pic/book.webp","teller":"主播"}],"has_more":true}`
		case "/listening-api/search":
			var query struct {
				Keyword string
				Page    int
			}
			if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&query) != nil || query.Keyword != "西游记" || query.Page != 2 {
				t.Error("search params")
			}
			return `{"results":[],"has_more":false}`
		case "/listening-api/category":
			if r.URL.Query().Get("category") != "2" || r.URL.Query().Get("type") != "46" {
				t.Error("wrong genre")
			}
			return `{"data":{"data":[{"id":1,"title":"作品"},{"id":2,"available":false,"title":"下架作品"}],"page":1,"pages":2},"cache":{}}`
		}
		t.Error("unexpected route")
		return "{}"
	})
	rank, err := c.Books(ctx, 1, "", "")
	if err != nil || !rank.HasMore || len(rank.Items) != 1 || rank.Items[0].ID != "9610055882" || rank.Items[0].Narrator != "主播" || rank.Items[0].Cover != "library/covers/book.webp.jpg" {
		t.Fatalf("rank %v %v", rank, err)
	}
	search, err := c.Books(ctx, 2, "西游记", "")
	if err != nil || search.Items == nil || len(search.Items) != 0 || search.HasMore {
		t.Fatal("search", err)
	}
	genre, err := c.Books(ctx, 1, "", "玄幻")
	if err != nil || len(genre.Items) != 1 || genre.Items[0].Category != "玄幻" || !genre.HasMore {
		t.Fatal("genre", err)
	}
}

func TestBookChapterIdentityAndPlayback(t *testing.T) {
	ctx := context.Background()
	c := testClient(func(r *http.Request) string {
		switch r.URL.Path {
		case "/listening-api/album/35":
			return `{"id":35,"available":true,"shelf_status":"on","title":"作品","synopsis":"简介"}`
		case "/listening-api/chapters/35":
			return `{"id":35,"available":true,"chapters":[{"id":87777,"index":2,"duration":60,"title":"第二集"}]}`
		case "/listening-api/play":
			var params map[string]any
			if json.NewDecoder(r.Body).Decode(&params) != nil || params["album_id"] != "35" || params["chapter_idx"] != float64(2) {
				t.Error("wrong chapter")
			}
			return `{"play_url":"https://fmfm.fdhtbz.cn/stream/test..?ts=1"}`
		}
		t.Error("unexpected route")
		return "{}"
	})
	b, err := c.Book(ctx, "35")
	if err != nil || b.Description != "简介" || b.Count != 1 || b.Episodes[0].ID != "2" {
		t.Fatal("book", err)
	}
	if _, err = c.Play(ctx, b.ID, b.Episodes[0].ID); err != nil {
		t.Fatal(err)
	}
	off := testClient(func(r *http.Request) string { return `{"id":1,"title":"作品","available":false}` })
	if _, err := off.Book(ctx, "1"); !errors.Is(err, ErrUnavailable) {
		t.Fatal(err)
	}
}

func TestRejectForeignSourcesAndNonMedia(t *testing.T) {
	c := testClient(func(r *http.Request) string { return "<html></html>" })
	ctx := context.Background()
	for _, src := range []string{"http://fmfm.fdhtbz.cn/stream/a", "https://localhost/stream/track", "https://fmfm.fdhtbz.cn/stream/../test", "https://fmfm.fdhtbz.cn/stream/%2e%2e%2fsecret", "https://user@fmfm.fdhtbz.cn/stream/test"} {
		if _, err := c.Stream(ctx, src, "GET", ""); !errors.Is(err, ErrInvalid) {
			t.Fatal("unexpected source")
		}
	}
	const src = "https://fmfm.fdhtbz.cn/stream/track"
	if _, err := c.Stream(ctx, src, "GET", "bytes=0-2,5-6"); !errors.Is(err, ErrInvalid) {
		t.Fatal("multi-range accepted")
	}
	if _, err := c.Stream(ctx, src, "GET", "bytes=0-1"); !errors.Is(err, ErrProvider) {
		t.Fatal("HTML accepted as audio")
	}
	if _, err := c.Cover(ctx, "cover.gif.jpg"); !errors.Is(err, ErrProvider) {
		t.Fatal("HTML accepted as image")
	}
	if coverKey("https://untrusted.example/pic/book.jpg") != "" {
		t.Error("unexpected cover")
	}
	if _, err := c.Cover(ctx, "../test.png.jpg"); !errors.Is(err, ErrInvalid) {
		t.Fatal("bad cover path")
	}
}
