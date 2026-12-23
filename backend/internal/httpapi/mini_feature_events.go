package httpapi

import (
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// A feature event invalidates a decision. Only the authenticated entry
// endpoint can make a new decision for a specific account and placement.
type featureEvents struct {
	mu      sync.Mutex
	clients map[chan string]struct{}
	closed  bool
}

func (h *featureEvents) subscribe() chan string {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || len(h.clients) >= 4096 {
		return nil
	}
	if h.clients == nil {
		h.clients = make(map[chan string]struct{})
	}
	ch := make(chan string, 8)
	h.clients[ch] = struct{}{}
	return ch
}

func (h *featureEvents) unsubscribe(ch chan string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.clients, ch)
}

func (h *featureEvents) notify(featureID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.clients {
		select {
		case ch <- featureID:
		default:
			// Never block a settings update or silently lose a revocation.
			// Reconnecting clients must refresh their snapshot on ready.
			delete(h.clients, ch)
			close(ch)
		}
	}
}

func (h *featureEvents) shutdown() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	for ch := range h.clients {
		close(ch)
	}
	h.clients = nil
}

func (s *Server) handleFeatureEvents(w http.ResponseWriter, r *http.Request) {
	changes := s.featureEvents.subscribe()
	if changes == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "feature_events_busy"})
		return
	}
	defer s.featureEvents.unsubscribe(changes)
	upgrader := websocket.Upgrader{HandshakeTimeout: 5 * time.Second, CheckOrigin: s.allowOrigin}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	// This socket is server-to-client only. A read keeps the control frames
	// flowing and releases the subscription as soon as the peer goes away.
	done := make(chan struct{})
	conn.SetReadLimit(128)
	conn.SetReadDeadline(time.Now().Add(time.Minute))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(time.Minute)) })
	go func() {
		defer close(done)
		_, _, _ = conn.ReadMessage()
	}()
	conn.SetWriteDeadline(time.Now().Add(4 * time.Second))
	if conn.WriteJSON(map[string]string{"type": "ready"}) != nil {
		return
	}
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case <-r.Context().Done():
			return
		case id, ok := <-changes:
			if !ok {
				return
			}
			conn.SetWriteDeadline(time.Now().Add(4 * time.Second))
			if conn.WriteJSON(map[string]string{"type": "features-changed", "featureId": id}) != nil {
				return
			}
		case <-ticker.C:
			if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(4*time.Second)) != nil {
				return
			}
		}
	}
}
