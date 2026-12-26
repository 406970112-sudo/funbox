// Package tingyou adapts Tingyou's listening API. Website sessions and
// provider playback URLs must never be forwarded to the mini program.
package tingyou

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const api = "https://tingyoufm.com/listening-api"

var (
	ErrUnavailable = errors.New("tingyou: content unavailable")
	ErrInvalid     = errors.New("tingyou: invalid selection")
	ErrProvider    = errors.New("tingyou: invalid upstream response")
	bookID         = regexp.MustCompile(`^[1-9][0-9]{0,17}$`)
)

type Client struct {
	http *http.Client
}

func New() *Client {
	// Never follow a redirect to another host, including for covers and audio.
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.ResponseHeaderTimeout = 10 * time.Second
	transport.MaxIdleConnsPerHost = 8
	return &Client{http: &http.Client{
		Transport:     transport,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

type Item struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Category    string `json:"category"`
	Author      string `json:"author"`
	Narrator    string `json:"narrator"`
	Description string `json:"description"`
	Cover       string `json:"cover"`
	Count       int    `json:"count"`
	Year        string `json:"year"`
	Status      string `json:"status"`
}

type Episode struct {
	ID       string `json:"id"`
	Index    int    `json:"index"`
	Title    string `json:"title"`
	Duration int    `json:"duration"`
}

type Detail struct {
	Item
	Episodes []Episode `json:"episodes"`
}

type List struct {
	Items      []Item   `json:"items"`
	HasMore    bool     `json:"hasMore"`
	Categories []string `json:"categories"`
}

type album struct {
	ID                    json.Number
	Title, Author, Teller string
	Type, Cat             string
	Synopsis              string
	Count                 int
	Cover                 string `json:"cover_url"`
	Available             *bool
	Shelf                 string `json:"shelf_status"`
}

func (a album) item(category string) Item {
	if a.Type != "" {
		category = a.Type
	} else if category == "" {
		category = a.Cat
	}
	return Item{ID: a.ID.String(), Title: strings.TrimSpace(a.Title), Author: a.Author, Narrator: a.Teller,
		Cover: coverKey(a.Cover), Count: a.Count, Category: category, Description: strings.TrimSpace(a.Synopsis)}
}

func (c *Client) call(ctx context.Context, path string, body any, out any) error {
	method := http.MethodGet
	var payload io.Reader
	if body != nil {
		method = http.MethodPost
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		payload = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, api+path, payload)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode == 404 || res.StatusCode == 410 {
		return ErrUnavailable
	}
	if res.StatusCode != 200 {
		return ErrProvider
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil || json.Unmarshal(data, out) != nil {
		return ErrProvider
	}
	return nil
}

// Keep the short labels from the design and the provider’s /filters IDs.
var genres = []struct{ name, category, kind string }{
	{"玄幻", "2", "46"}, {"文学", "2", "10"}, {"历史", "2", "15"}, {"评书", "1", ""},
	{"武侠", "2", "11"}, {"广播剧", "2", "36"}, {"人物纪实", "2", "18"}, {"相声小品", "2", "21"}, {"有声小说", "2", ""},
}

func (c *Client) Books(ctx context.Context, page int, keyword, category string) (List, error) {
	var result List
	if page < 1 || page > 1000 || len([]rune(keyword)) > 80 {
		return result, ErrInvalid
	}
	q := url.Values{"page": {strconv.Itoa(page)}}
	for _, g := range genres {
		result.Categories = append(result.Categories, g.name)
		if g.name == category {
			q.Set("category", g.category)
			if g.kind != "" {
				q.Set("type", g.kind)
			}
		}
	}
	var payload any
	var path string
	switch {
	case keyword != "":
		category = ""
		path = "/search"
		payload = map[string]any{"keyword": keyword, "page": page}
	case category != "":
		if !q.Has("category") {
			return result, ErrInvalid
		}
		q.Set("sort", "comprehensive")
		q.Set("refresh", "0")
		q.Set("cache_meta", "1")
		path = "/category?" + q.Encode()
	default:
		q.Set("section", "latest")
		path = "/rank?" + q.Encode()
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	// The category endpoint wraps pages twice. Search and rank do not.
	var raw struct {
		Items, Results []album
		More           bool `json:"has_more"`
		Data           *struct {
			Data  []album
			Pages int
		}
	}
	if err := c.call(ctx, path, payload, &raw); err != nil {
		return result, err
	}
	rows := raw.Items
	result.HasMore = raw.More
	if keyword != "" {
		rows = raw.Results
	} else if raw.Data != nil {
		rows = raw.Data.Data
		result.HasMore = page < raw.Data.Pages
	}
	if rows == nil {
		return result, ErrProvider
	}
	result.Items = make([]Item, 0, len(rows))
	for _, a := range rows {
		if !bookID.MatchString(a.ID.String()) || strings.TrimSpace(a.Title) == "" || a.Available != nil && !*a.Available {
			continue
		}
		result.Items = append(result.Items, a.item(category))
	}
	return result, nil
}

func (c *Client) Book(ctx context.Context, id string) (Detail, error) {
	var result Detail
	if !bookID.MatchString(id) {
		return result, ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	var a album
	var chapters struct {
		ID        json.Number
		Available bool
		Chapters  []struct {
			Index, Duration int
			Title           string
		}
	}
	done := make(chan error, 1)
	go func() { done <- c.call(ctx, "/chapters/"+id, nil, &chapters) }()
	if err := c.call(ctx, "/album/"+id, nil, &a); err != nil {
		return result, err
	}
	if err := <-done; err != nil {
		return result, err
	}
	if a.ID.String() != id || chapters.ID.String() != id || a.Title == "" {
		return result, ErrProvider
	}
	if a.Available == nil || !*a.Available || !chapters.Available || a.Shelf != "" && a.Shelf != "on" {
		return result, ErrUnavailable
	}
	result.Item = a.item("")
	result.Episodes = make([]Episode, 0, len(chapters.Chapters))
	for _, ch := range chapters.Chapters {
		if ch.Index < 1 {
			continue
		}
		// /play takes chapter_idx, not the provider's opaque chapter id.
		result.Episodes = append(result.Episodes, Episode{ID: strconv.Itoa(ch.Index), Index: ch.Index, Title: ch.Title, Duration: ch.Duration})
	}
	result.Count = len(result.Episodes)
	return result, nil
}

func (c *Client) Play(ctx context.Context, id, episode string) (string, error) {
	idx, err := strconv.Atoi(episode)
	if !bookID.MatchString(id) || err != nil || idx < 1 || idx > 100000 || strconv.Itoa(idx) != episode {
		return "", ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	var raw struct {
		URL string `json:"play_url"`
	}
	if err := c.call(ctx, "/play", map[string]any{"album_id": id, "chapter_idx": idx}, &raw); err != nil {
		return "", err
	}
	if raw.URL == "" {
		return "", ErrUnavailable
	}
	if !validStream(raw.URL) {
		return "", ErrProvider
	}
	return raw.URL, nil
}
