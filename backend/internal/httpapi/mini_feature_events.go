package httpapi

import (
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"my-first-expo-app/backend/internal/miniadmin"
)

// A feature event invalidates a decision. Only the authenticated entry
// endpoint can make a new decision for a specific account and placement.
type featureEvents struct {
	mu      sync.Mutex
	clients map[chan featureChange]string
	closed  bool
}

type featureChange struct {
	Type       string   `json:"type"`
	FeatureID  string   `json:"featureId,omitempty"`
	FeatureIDs []string `json:"featureIds,omitempty"`
}

func (h *featureEvents) subscribe(version string) chan featureChange {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || len(h.clients) >= 4096 {
		return nil
	}
	if h.clients == nil {
		h.clients = make(map[chan featureChange]string)
	}
	ch := make(chan featureChange, 8)
	h.clients[ch] = version
	return ch
}

func (h *featureEvents) unsubscribe(ch chan featureChange) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.clients, ch)
}

func (h *featureEvents) notify(version string, ids ...string) {
	// One event per commit, even when a batch exceeds the socket queue.
	// Older clients refresh the whole snapshot when featureId is absent.
	change := featureChange{Type: "features-changed"}
	if len(ids) == 1 {
		change.FeatureID = ids[0]
	} else {
		change.FeatureIDs = ids
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch, subscribed := range h.clients {
		if version != "" && version != subscribed {
			continue
		}
		select {
		case ch <- change:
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
	changes := s.featureEvents.subscribe(miniadmin.FeatureVersion(r.Context()))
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
		case change, ok := <-changes:
			if !ok {
				return
			}
			conn.SetWriteDeadline(time.Now().Add(4 * time.Second))
			if conn.WriteJSON(change) != nil {
				return
			}
		case <-ticker.C:
			if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(4*time.Second)) != nil {
				return
			}
		}
	}
}
