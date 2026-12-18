package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"my-first-expo-app/backend/internal/roles"
	"my-first-expo-app/backend/internal/score"
)

// Only a random, single-use ticket crosses the HTTP boundary. Its principal
// stays in the realtime hub and cannot be used as a social or game socket.
const voicePrefix = "battle-voice:"

type voiceGrant struct {
	Code, Actor, Placement string
	Role                   roles.Role
	Seat                   score.BattleVoiceSeat
}

func (s *Server) issueBattleVoice(w http.ResponseWriter, r *http.Request, actor, code string, epoch int64, role roles.Role) {
	seat, err := s.scoreService.BattleVoiceSeat(r.Context(), actor, code)
	if err == nil && seat.Epoch != epoch {
		err = score.ErrForbidden
	}
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	raw, err := json.Marshal(voiceGrant{code, actor, r.URL.Query().Get("placement"), role, seat})
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	key, _, err := s.realtimeHub.IssueTicket(voicePrefix + string(raw))
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, 200, map[string]string{"ticket": key})
}

func (s *Server) voiceAllowed(ctx context.Context, g voiceGrant) bool {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	f, err := s.authService.MiniAdmin().GetFeature(ctx, "three-card")
	if err != nil || !f.Enabled || f.Maintenance || !f.Allows(g.Role) || !slices.Contains(f.VisiblePlacements, g.Placement) {
		return false
	}
	seat, err := s.scoreService.BattleVoiceSeat(ctx, g.Actor, g.Code)
	return err == nil && seat == g.Seat
}

type voiceMember struct {
	Seat int  `json:"seat"`
	Mic  bool `json:"mic"`
}

type voicePacket struct {
	kind int
	data []byte
	at   time.Time
}

type voicePeer struct {
	voiceMember
	grant voiceGrant
	conn  *websocket.Conn
	out   chan voicePacket
	done  chan int
}

type battleVoiceHub struct {
	mu    sync.Mutex
	rooms map[string]map[int]*voicePeer
}

func (h *battleVoiceHub) count(code string) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.rooms[code])
}

func (h *battleVoiceHub) closeRoom(code string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, p := range h.rooms[code] {
		p.done <- 4002
	}
	delete(h.rooms, code)
}

func (h *battleVoiceHub) join(p *voicePeer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms == nil {
		h.rooms = make(map[string]map[int]*voicePeer)
	}
	code := p.grant.Code
	room := h.rooms[code]
	if room == nil {
		room = make(map[int]*voicePeer)
		h.rooms[code] = room
	}
	if old := room[p.Seat]; old != nil {
		old.done <- 4001
	}
	room[p.Seat] = p
	voiceRoster(room)
}

func (h *battleVoiceHub) leave(p *voicePeer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	room := h.rooms[p.grant.Code]
	if room[p.Seat] != p {
		return
	}
	delete(room, p.Seat)
	p.done <- websocket.CloseNormalClosure
	if len(room) == 0 {
		delete(h.rooms, p.grant.Code)
	} else {
		voiceRoster(room)
	}
}

// Slow devices may lose audio. Never queue seconds of speech or block a
// different table. A lost control message instead forces a fresh join.
func (p *voicePeer) offer(packet voicePacket) {
	select {
	case p.out <- packet:
	default:
		if packet.kind == websocket.TextMessage {
			_ = p.conn.Close()
		}
	}
}

func voiceRoster(room map[int]*voicePeer) {
	list := make([]voiceMember, 0, len(room))
	for _, peer := range room {
		list = append(list, peer.voiceMember)
	}
	data, _ := json.Marshal(list)
	for _, peer := range room {
		peer.offer(voicePacket{kind: websocket.TextMessage, data: data})
	}
}

func (h *battleVoiceHub) relay(p *voicePeer, kind int, data []byte) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	room := h.rooms[p.grant.Code]
	if room[p.Seat] != p {
		return false
	}
	if kind == websocket.TextMessage {
		switch string(data) {
		case "ping":
			p.offer(voicePacket{kind: websocket.TextMessage, data: []byte("pong")})
			return true
		case "on", "off":
			if on := string(data) == "on"; on != p.Mic {
				p.Mic = on
				voiceRoster(room)
			}
			return true
		}
		return false
	}
	// 16 kHz mono μ-law. The wire seat is always added by the server.
	if kind != websocket.BinaryMessage || !p.Mic || len(data) == 0 || len(data) > 1024 {
		return false
	}
	packet := voicePacket{kind: kind, data: append([]byte{byte(p.Seat)}, data...), at: time.Now()}
	for _, peer := range room {
		if peer != p && peer.grant.Seat.Epoch == p.grant.Seat.Epoch {
			peer.offer(packet)
		}
	}
	return true
}

func (s *Server) serveBattleVoice(w http.ResponseWriter, r *http.Request, principal string) {
	var g voiceGrant
	if json.Unmarshal([]byte(principal), &g) != nil || !s.voiceAllowed(r.Context(), g) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "score_action_forbidden"})
		return
	}
	// handleRealtime has already checked the configured origin and ticket.
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	p := &voicePeer{voiceMember: voiceMember{Seat: g.Seat.Index}, grant: g, conn: conn, out: make(chan voicePacket, 24), done: make(chan int, 1)}
	s.battleVoice.join(p)
	defer s.battleVoice.leave(p)
	go p.write()
	conn.SetReadLimit(1024)
	checkAt := time.Now().Add(15 * time.Second)
	var frames, controls int
	window := time.Now()
	for {
		_ = conn.SetReadDeadline(time.Now().Add(14 * time.Second))
		kind, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		now := time.Now()
		if now.After(checkAt) {
			if !s.voiceAllowed(r.Context(), g) {
				return
			}
			checkAt = now.Add(15 * time.Second)
		}
		if now.Sub(window) >= time.Second {
			window, frames, controls = now, 0, 0
		}
		if kind == websocket.TextMessage {
			controls++
		}
		frames++
		if frames > 64 || controls > 10 || !s.battleVoice.relay(p, kind, data) {
			return
		}
	}
}

func (p *voicePeer) write() {
	defer p.conn.Close()
	for {
		select {
		case code := <-p.done:
			_ = p.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, ""), time.Now().Add(time.Second))
			return
		case packet := <-p.out:
			if packet.kind == websocket.BinaryMessage && time.Since(packet.at) > 200*time.Millisecond {
				continue
			}
			_ = p.conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
			if p.conn.WriteMessage(packet.kind, packet.data) != nil {
				return
			}
		}
	}
}
