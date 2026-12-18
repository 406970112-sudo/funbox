package httpapi

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

// For devices that can reach the table over HTTPS but cannot upgrade to WSS.
// The session is a short-lived bearer capability for exactly one admitted peer.
// All poll state is protected by battleVoiceHub.mu, including timer resets.
type voicePoll struct {
	id      string
	timer   *time.Timer
	checkAt time.Time
	waiting bool
	ready   chan struct{}
	members json.RawMessage
	audio   []voicePacket
}

func (h *battleVoiceHub) attachPoll(p *voicePeer) {
	if h.sessions == nil {
		h.sessions = make(map[string]*voicePeer)
	}
	q := p.poll
	h.sessions[q.id] = p
	q.checkAt = time.Now().Add(15 * time.Second)
	q.timer = time.AfterFunc(14*time.Second, func() { h.leave(p) })
}

func (q *voicePoll) offer(packet voicePacket) {
	if packet.kind == websocket.TextMessage {
		// Roster notifications are complete snapshots. Keep only the newest.
		q.members = packet.data
	} else {
		if len(q.audio) == 24 {
			q.audio = q.audio[1:]
		}
		q.audio = append(q.audio, packet)
	}
	select {
	case q.ready <- struct{}{}:
	default:
	}
}

type voiceHTTPCommand struct {
	Action  string   `json:"action"`
	Ticket  string   `json:"ticket"`
	Session string   `json:"session"`
	Mic     *bool    `json:"mic"`
	Frames  [][]byte `json:"frames"`
}

type voiceHTTPReply struct {
	Members json.RawMessage `json:"members,omitempty"`
	Frames  [][]byte        `json:"frames,omitempty"`
}

func (s *Server) handleBattleVoiceHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	var c voiceHTTPCommand
	if err := decodeJSONBody(r, &c); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	h := &s.battleVoice
	if c.Action == "open" {
		principal, err := s.realtimeHub.ConsumeTicket(c.Ticket)
		if err != nil || !strings.HasPrefix(principal, voicePrefix) {
			writeJSON(w, 401, map[string]string{"error": "realtime_ticket_invalid"})
			return
		}
		g, ok := s.checkVoiceGrant(w, r, strings.TrimPrefix(principal, voicePrefix))
		if !ok {
			return
		}
		var b [32]byte
		if _, err := rand.Read(b[:]); err != nil {
			writeJSON(w, 500, map[string]string{"error": "voice_session_failed"})
			return
		}
		q := &voicePoll{id: base64.RawURLEncoding.EncodeToString(b[:]), ready: make(chan struct{}, 1)}
		h.join(&voicePeer{voiceMember: voiceMember{Seat: g.Seat.Index}, grant: g, poll: q})
		writeJSON(w, 200, map[string]string{"session": q.id})
		return
	}

	h.mu.Lock()
	p := h.sessions[c.Session]
	h.mu.Unlock()
	if p == nil {
		writeJSON(w, 410, map[string]string{"error": "voice_session_closed"})
		return
	}
	switch c.Action {
	case "poll":
		s.pollBattleVoice(w, r, p)
		return
	case "close":
		h.leave(p)
	case "send":
		if !h.sendVoiceHTTP(p, c) {
			writeJSON(w, 400, map[string]string{"error": "voice_packet_invalid"})
			return
		}
	default:
		writeJSON(w, 400, map[string]string{"error": "score_invalid_input"})
		return
	}
	writeJSON(w, 200, struct{}{})
}

func (h *battleVoiceHub) sendVoiceHTTP(p *voicePeer, c voiceHTTPCommand) bool {
	if c.Mic != nil && len(c.Frames) == 0 {
		control := "off"
		if *c.Mic {
			control = "on"
		}
		return h.relay(p, websocket.TextMessage, []byte(control))
	}
	if c.Mic != nil || len(c.Frames) == 0 || len(c.Frames) > 4 {
		return false
	}
	for _, data := range c.Frames {
		if len(data) == 0 || len(data) > 1024 {
			return false
		}
	}
	for _, data := range c.Frames {
		if !h.relay(p, websocket.BinaryMessage, data) {
			return false
		}
	}
	return true
}

func (s *Server) pollBattleVoice(w http.ResponseWriter, r *http.Request, p *voicePeer) {
	h, q := &s.battleVoice, p.poll
	h.mu.Lock()
	if h.sessions[q.id] != p || q.waiting {
		h.mu.Unlock()
		writeJSON(w, 409, map[string]string{"error": "voice_poll_conflict"})
		return
	}
	q.waiting = true
	q.timer.Reset(14 * time.Second)
	check := time.Now().After(q.checkAt)
	h.mu.Unlock()
	if check && !s.voiceAllowed(r.Context(), p.grant) {
		h.leave(p)
		writeJSON(w, 403, map[string]string{"error": "score_action_forbidden"})
		return
	}

	// Only the receiver refreshes the lease. A stalled uplink cannot keep a
	// microphone alive after the listener has disappeared.
	timer := time.NewTimer(3 * time.Second)
	defer timer.Stop()
	select {
	case <-q.ready:
	case <-timer.C:
	case <-r.Context().Done():
		h.leave(p)
		return
	}
	h.mu.Lock()
	if h.sessions[q.id] != p {
		h.mu.Unlock()
		writeJSON(w, 410, map[string]string{"error": "voice_session_closed"})
		return
	}
	q.waiting = false
	if check {
		q.checkAt = time.Now().Add(15 * time.Second)
	}
	reply := voiceHTTPReply{Members: q.members}
	for _, packet := range q.audio {
		if time.Since(packet.at) <= 200*time.Millisecond {
			reply.Frames = append(reply.Frames, packet.data)
		}
	}
	q.members, q.audio = nil, nil
	h.mu.Unlock()
	writeJSON(w, 200, reply)
}
