package httpapi

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"my-first-expo-app/backend/internal/tingyou"
)

type mediaTicket struct {
	source  string
	expires time.Time
}

type mediaLibrary struct {
	books   *tingyou.Client
	mu      sync.Mutex
	tickets map[string]mediaTicket
	covers  chan struct{}
	streams chan struct{}
}

func newMediaLibrary() *mediaLibrary {
	return &mediaLibrary{books: tingyou.New(), tickets: make(map[string]mediaTicket), covers: make(chan struct{}, 6), streams: make(chan struct{}, 64)}
}

func registerMediaLibrary(mux *http.ServeMux, s *Server) {
	library := newMediaLibrary()
	gate := func(w http.ResponseWriter, r *http.Request) {
		feature := map[string]string{"books": "listening", "movies": "cinema", "shorts": "shorts"}[r.PathValue("kind")]
		if feature == "" {
			http.NotFound(w, r)
			return
		}
		if !s.allowMiniFeature(w, r, feature) {
			return
		}
		library.catalog(w, r)
	}
	for _, route := range []string{"GET /api/v1/miniprogram/media/{kind}", "GET /api/v1/miniprogram/media/{kind}/{id}", "POST /api/v1/miniprogram/media/{kind}/{id}/play/{episode}"} {
		mux.HandleFunc(route, s.withOptionalAuth(s.withRateLimitedAPIPipeline("media-library", gate)))
	}
	// The native player cannot attach Authorization. A short-lived opaque ticket
	// is issued by the gated play endpoint. Never redirect to a provider URL.
	limit := NewRateLimiter(time.Minute, 360)
	mux.HandleFunc("GET /miniprogram/library/covers/{key}", s.withJSONPipelineAndLimiter("media-cover", limit, library.cover))
	mux.HandleFunc("GET /miniprogram/library/streams/{key}", s.withJSONPipelineAndLimiter("media-stream", limit, library.stream))
}

func mediaError(w http.ResponseWriter, err error) {
	status, code, message := 502, "media_upstream", "听友服务暂时不可用，请稍后再试"
	switch {
	case errors.Is(err, tingyou.ErrInvalid):
		status, code, message = 400, "media_selection", "请选择有效的内容或章节"
	case errors.Is(err, tingyou.ErrUnavailable):
		status, code, message = 404, "media_unavailable", "该内容暂时无法播放，请尝试其他章节"
	}
	writeJSON(w, status, map[string]string{"error": code, "detail": message})
}

func (m *mediaLibrary) catalog(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.PathValue("kind") != "books" {
		// No third-party substitute or fabricated episode is returned while
		// Tingyou's video integration is pending, even if enabled in the console.
		writeJSON(w, 503, map[string]string{"error": "tingyou_video_pending", "detail": "听友视频服务暂未开放"})
		return
	}
	id, episode := r.PathValue("id"), r.PathValue("episode")
	var result any
	var err error
	switch {
	case id == "":
		q := r.URL.Query()
		page := 1
		if q.Has("page") {
			page, _ = strconv.Atoi(q.Get("page"))
		}
		result, err = m.books.Books(r.Context(), page, strings.TrimSpace(q.Get("keyword")), q.Get("category"))
	case episode == "":
		result, err = m.books.Book(r.Context(), id)
	default:
		var source string
		source, err = m.books.Play(r.Context(), id, episode)
		if err == nil {
			key := m.issue(source)
			if key == "" {
				writeJSON(w, 503, map[string]string{"detail": "播放人数较多，请稍后再试"})
				return
			}
			result = map[string]string{"key": "library/streams/" + key}
		}
	}
	if err != nil {
		mediaError(w, err)
		return
	}
	writeJSON(w, 200, result)
}

func (m *mediaLibrary) issue(source string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	for k, t := range m.tickets {
		if !now.Before(t.expires) {
			delete(m.tickets, k)
		}
	}
	if len(m.tickets) >= 8192 {
		return ""
	}
	key := uuid.NewString() + ".m4a"
	m.tickets[key] = mediaTicket{source, now.Add(90 * time.Minute)}
	return key
}

func (m *mediaLibrary) cover(w http.ResponseWriter, r *http.Request) {
	select {
	case m.covers <- struct{}{}:
		defer func() { <-m.covers }()
	case <-r.Context().Done():
		return
	}
	jpg, err := m.books.Cover(r.Context(), r.PathValue("key"))
	if err != nil {
		mediaError(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Length", strconv.Itoa(len(jpg)))
	if r.Method != "HEAD" {
		_, _ = w.Write(jpg)
	}
}

func (m *mediaLibrary) stream(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	m.mu.Lock()
	ticket, ok := m.tickets[key]
	m.mu.Unlock()
	w.Header().Set("Cache-Control", "private, no-store")
	if !ok || !time.Now().Before(ticket.expires) {
		w.WriteHeader(http.StatusGone)
		return
	}
	select {
	case m.streams <- struct{}{}:
		defer func() { <-m.streams }()
	default:
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Minute)
	defer cancel()
	src, err := m.books.Stream(ctx, ticket.source, r.Method, r.Header.Get("Range"))
	if errors.Is(err, tingyou.ErrInvalid) {
		w.WriteHeader(416)
		return
	}
	if err != nil {
		w.WriteHeader(502)
		return
	}
	defer src.Body.Close()
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if src.StatusCode == 416 {
		w.Header().Set("Content-Range", src.Header.Get("Content-Range"))
		w.WriteHeader(416)
		return
	}
	for _, name := range []string{"Content-Type", "Content-Range", "Accept-Ranges", "Content-Length", "Last-Modified", "ETag"} {
		if value := src.Header.Get(name); value != "" {
			w.Header().Set(name, value)
		}
	}
	// Override the short JSON response timeout only for this media request.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(90 * time.Minute))
	w.WriteHeader(src.StatusCode)
	if r.Method != "HEAD" {
		_, _ = io.Copy(w, src.Body)
	}
}
