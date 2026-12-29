package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/roles"
	"my-first-expo-app/backend/internal/score"
)

// Both transports consume a single-use voice ticket. The grant and player
// identity remain on the server.
const voicePrefix = "battle-voice:"

type voiceGrant struct {
	Game, Room             string
	ConfigVersion          string
	Code, Actor, Placement string
	HoldemID               string
	Role                   roles.Role
	Seat                   score.BattleVoiceSeat
}

func (s *Server) claimVoiceGuide(w http.ResponseWriter, r *http.Request, actor, game, room string, epoch int64) {
	show, err := s.scoreService.ClaimVoiceGuide(r.Context(), actor, game, room, epoch)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"show": show})
}

func (s *Server) issueBattleVoice(w http.ResponseWriter, r *http.Request, actor, code string, epoch int64, role roles.Role) {
	seat, err := s.scoreService.BattleVoiceSeat(r.Context(), actor, code)
	if err == nil && (seat.Epoch != epoch || seat.Sichuan != (r.URL.Path == "/api/v1/miniprogram/sichuan") ||
		seat.Sangong != (r.URL.Path == "/api/v1/miniprogram/sangong") || seat.Joker != (r.URL.Path == "/api/v1/miniprogram/joker")) {
		err = score.ErrForbidden
	}
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	s.issueVoiceTicket(w, r, voiceGrant{Code: code, Actor: actor, Placement: r.URL.Query().Get("placement"), Role: role, Seat: seat})
}

func (s *Server) issueVoiceTicket(w http.ResponseWriter, r *http.Request, grant voiceGrant) {
	if !s.allowRateLimitedRequest(w, r, "battle-voice:"+grant.Actor) {
		return
	}
	key, err := s.voiceTicket(r.Context(), grant)
	if err != nil {
		s.writeScoreError(w, err)
		return
	}
	writeJSON(w, 200, map[string]string{"ticket": key})
}

func (s *Server) voiceTicket(ctx context.Context, grant voiceGrant) (string, error) {
	grant.ConfigVersion = miniadmin.FeatureVersion(ctx)
	raw, err := json.Marshal(grant)
	if err != nil {
		return "", err
	}
	key, _, err := s.realtimeHub.IssueTicket(voicePrefix + string(raw))
	return key, err
}

func (s *Server) voiceAllowed(ctx context.Context, g voiceGrant) bool {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	feature := "three-card"
	if g.Seat.Sichuan {
		feature = "sichuan"
	}
	if g.Seat.Sangong {
		feature = "sangong"
	}
	if g.Seat.Joker {
		feature = "joker"
	}
	if g.Game != "" {
		feature = g.Game
	}
	if g.HoldemID != "" {
		if holdemDisabled("VOICE") {
			return false
		}
		feature = "holdem"
	}
	f, err := s.authService.MiniAdmin().GetFeature(miniadmin.WithFeatureVersion(ctx, g.ConfigVersion), feature)
	// A grant is bound to a live seat and epoch below. Entry visibility only
	// governs new games, while audience restrictions still apply to this one.
	if err != nil || !f.Allows(g.Role) || !slices.Contains(f.Placements, g.Placement) {
		return false
	}
	if g.HoldemID != "" {
		seat, err := s.scoreService.HoldemVoiceSeat(ctx, g.Actor, g.HoldemID)
		return err == nil && seat == g.Seat && g.Code == holdemVoiceKey(g.HoldemID, seat.Epoch)
	}
	if g.Game == "zombie" {
		return s.zombieRooms != nil && s.zombieRooms.authorizeVoice(g)
	}
	if g.Game != "" {
		seat, err := s.scoreService.BoardVoiceSeat(ctx, g.Game, g.Actor, g.Room)
		return err == nil && seat == g.Seat && g.Code == boardVoiceKey(g.Game, g.Room, seat.Epoch, seat.Revision)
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
	grant            voiceGrant
	conn             *websocket.Conn
	out              chan voicePacket
	done             chan int
	poll             *voicePoll
	window           time.Time
	frames, controls int
}

type battleVoiceHub struct {
	mu             sync.Mutex
	rooms          map[string]map[int]*voicePeer
	sessions       map[string]*voicePeer
	holdemClosures map[string]string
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
		h.detach(p, 4002)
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
		h.detach(old, 4001)
	}
	room[p.Seat] = p
	if p.poll != nil {
		h.attachPoll(p)
	}
	voiceRoster(room)
}

func (h *battleVoiceHub) detach(p *voicePeer, code int) {
	if p.poll == nil {
		p.done <- code
		return
	}
	delete(h.sessions, p.poll.id)
	if p.grant.HoldemID != "" && (code == 4001 || code == 4002) {
		h.rememberHoldemClosure(p.poll.id, code)
	}
	p.poll.timer.Stop()
	close(p.poll.ready)
}

func (h *battleVoiceHub) leave(p *voicePeer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.removeLocked(p, websocket.CloseNormalClosure)
}

// A forfeiting player stays in the score table for settlement. Revoke just
// their live transport without interrupting the other players' conversation.
func (h *battleVoiceHub) revokeJokerSeat(code string, seat int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if p := h.rooms[code][seat]; p != nil && p.grant.Seat.Joker {
		h.removeLocked(p, 4002)
	}
}

func (h *battleVoiceHub) removeLocked(p *voicePeer, reason int) {
	room := h.rooms[p.grant.Code]
	if room[p.Seat] != p {
		return
	}
	delete(room, p.Seat)
	h.detach(p, reason)
	if len(room) == 0 {
		delete(h.rooms, p.grant.Code)
	} else {
		voiceRoster(room)
	}
}

// Slow devices may lose audio. Never queue seconds of speech or block a
// different table. A lost control message instead forces a fresh join.
func (p *voicePeer) offer(packet voicePacket) {
	if p.poll != nil {
		p.poll.offer(packet)
		return
	}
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
	now := time.Now()
	if now.Sub(p.window) >= time.Second {
		p.window, p.frames, p.controls = now, 0, 0
	}
	if kind == websocket.TextMessage {
		p.controls++
	}
	p.frames++
	if p.frames > 64 || p.controls > 10 {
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
	packet := voicePacket{kind: kind, data: append([]byte{byte(p.Seat)}, data...), at: now}
	for _, peer := range room {
		if peer != p && peer.grant.Seat.Epoch == p.grant.Seat.Epoch {
			peer.offer(packet)
		}
	}
	return true
}

func (s *Server) checkVoiceGrant(w http.ResponseWriter, r *http.Request, principal string) (voiceGrant, bool) {
	var g voiceGrant
	if json.Unmarshal([]byte(principal), &g) != nil || !s.voiceAllowed(r.Context(), g) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "score_action_forbidden"})
		return g, false
	}
	return g, true
}

func (s *Server) serveBattleVoice(w http.ResponseWriter, r *http.Request, principal string) {
	g, ok := s.checkVoiceGrant(w, r, principal)
	if !ok {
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
		if !s.battleVoice.relay(p, kind, data) {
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
