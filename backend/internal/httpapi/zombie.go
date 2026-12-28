package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/roles"
)

const (
	zombieRoomLimit = 512
	zombieFrameMax  = 128 << 10
	zombieGrace     = 90 * time.Second
	zombieIdle      = 10 * time.Minute
)

// Invitations grant the vacant player-two seat only. A separate private token
// reserves each assigned seat across mobile network interruptions.
type zombieHub struct {
	voices  *battleVoiceHub
	mu      sync.Mutex
	rooms   map[string]*zombieRoom
	tokens  map[string]*zombieSeat
	sockets chan struct{}
	closed  bool
}

func newZombieHub() *zombieHub {
	return &zombieHub{
		rooms: make(map[string]*zombieRoom), tokens: make(map[string]*zombieSeat),
		sockets: make(chan struct{}, 2*zombieRoomLimit+32),
	}
}

type zombieRoom struct {
	playing              bool
	settled              bool
	runID                uint32
	revision             int64
	invite, from, talkID string
	active               time.Time
	seats                [2]*zombieSeat
}

type zombieSeat struct {
	room          *zombieRoom
	role          int
	token, userID string
	audience      roles.Role
	version       string
	peer          *zombiePeer
	offline       time.Time
}

type zombieHello struct {
	Type, Invite, Token string
}

type zombieMessage struct {
	Type string          `json:"type"`
	Data json.RawMessage `json:"data"`
}

func zombieSecret() (string, error) {
	var key [24]byte
	_, err := rand.Read(key[:])
	return base64.RawURLEncoding.EncodeToString(key[:]), err
}

func zombieError(message string) any {
	return map[string]string{"type": "error", "message": message}
}

func (r *zombieRoom) expired(now time.Time) bool {
	for _, seat := range r.seats {
		if seat != nil && seat.peer == nil && now.Sub(seat.offline) >= zombieGrace {
			return true
		}
	}
	return now.Sub(r.active) >= zombieIdle
}

func (s *zombieSeat) partner() *zombiePeer {
	if other := s.room.seats[1-s.role]; other != nil {
		return other.peer
	}
	return nil
}

func (h *zombieHub) attach(ctx context.Context, p *zombiePeer, hello zombieHello, from, userID string, audience roles.Role, finishOnly bool) (*zombieSeat, string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil, "服务暂时不可用"
	}
	now := time.Now()
	var seat *zombieSeat
	switch hello.Type {
	case "resume":
		seat = h.tokens[hello.Token]
		if seat == nil || seat.userID != userID || seat.room.from != from ||
			(finishOnly && !seat.room.playing && !seat.room.settled) ||
			(hello.Invite != "" && hello.Invite != seat.room.invite) || seat.room.expired(now) {
			return nil, "小队已失效，请重新组队"
		}
		if seat.peer != nil {
			// A reconnect may beat the old socket's disconnect notification.
			h.revokeVoice(seat.room)
			seat.peer.finish(zombieError("已在新连接中返回小队"))
		}
	case "create", "join":
		if finishOnly {
			return nil, "暂时无法从此入口组队"
		}
		token, err := zombieSecret()
		if err != nil {
			return nil, "组队失败，请稍后重试"
		}
		seat = &zombieSeat{token: token, userID: userID}
		if hello.Type == "create" {
			if len(h.rooms) >= zombieRoomLimit {
				return nil, "小队数量已达上限，请稍后重试"
			}
			invite, err := zombieSecret()
			if err != nil {
				return nil, "组队失败，请稍后重试"
			}
			// History and read markers must never contain an invitation or reconnect token.
			talkID, err := zombieSecret()
			if err != nil {
				return nil, "组队失败，请稍后重试"
			}
			seat.room = &zombieRoom{invite: invite, from: from, talkID: talkID}
			h.rooms[invite] = seat.room
		} else {
			room := h.rooms[hello.Invite]
			if room == nil || room.from != from || room.expired(now) {
				return nil, "小队邀请已失效"
			}
			if room.seats[1] != nil {
				return nil, "小队已满"
			}
			seat.room, seat.role = room, 1
		}
		seat.room.seats[seat.role] = seat
		h.tokens[token] = seat
	default:
		return nil, "无效的组队请求"
	}

	seat.version = miniadmin.FeatureVersion(ctx)
	seat.peer, seat.audience, seat.room.active = p, audience, now
	other := seat.partner()
	p.send(map[string]any{"type": "welcome", "talkId": seat.room.talkID, "role": seat.role, "invite": seat.room.invite, "token": seat.token, "paired": other != nil})
	if other != nil {
		other.send(map[string]any{"type": "presence", "paired": true})
	}
	return seat, ""
}

func (h *zombieHub) detach(seat *zombieSeat, p *zombiePeer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if seat.peer != p {
		return
	}
	h.revokeVoice(seat.room)
	seat.peer, seat.offline = nil, time.Now()
	if other := seat.partner(); other != nil {
		other.send(map[string]any{"type": "presence", "paired": false})
	}
}

// Caller holds h.mu. No network I/O runs under the room lock.
func (h *zombieHub) end(room *zombieRoom) {
	h.revokeVoice(room)
	delete(h.rooms, room.invite)
	for _, seat := range room.seats {
		if seat == nil {
			continue
		}
		delete(h.tokens, seat.token)
		if seat.peer != nil {
			seat.peer.finish(map[string]string{"type": "ended"})
			seat.peer = nil
		}
	}
}

// Players may join the same room from different versions. Read all policies
// outside the hub lock and use each seat's runtime, including while reconnecting.
type zombiePolicies map[string]miniadmin.Feature

func (s *Server) zombiePolicies(ctx context.Context) (zombiePolicies, error) {
	versions := miniadmin.FeatureVersions()
	policies := make(zombiePolicies, len(versions))
	for _, v := range versions {
		f, err := s.authService.MiniAdmin().GetFeature(miniadmin.WithFeatureVersion(ctx, v), "zombie")
		if err != nil {
			return nil, err
		}
		policies[v] = f
	}
	return policies, nil
}

func (r *zombieRoom) allowed(policies zombiePolicies, continuing bool) bool {
	for _, seat := range r.seats {
		if seat == nil {
			continue
		}
		f, ok := policies[seat.version]
		if !ok || !f.Allows(seat.audience) {
			return false
		}
		if !continuing && (!f.Enabled || f.Maintenance || !slices.Contains(f.VisiblePlacements, r.from)) {
			return false
		}
	}
	return true
}

func (s *Server) relayZombie(ctx context.Context, h *zombieHub, seat *zombieSeat, p *zombiePeer, msg zombieMessage) bool {
	// Decode outside the hub lock, which is shared by every active game.
	var frame zombieVoiceFrame
	var start zombiePolicies
	if msg.Type == "frame" && seat.role == 0 {
		if err := json.Unmarshal(msg.Data, &frame); err != nil {
			frame.ID = nil
		}
		// Recheck admission only at a run boundary. The host repeats the
		// initial configuration until the guest confirms the first frame.
		if frame.ID != nil && frame.Config != nil && !frame.End {
			h.mu.Lock()
			newRun := !seat.room.playing || seat.room.runID != *frame.ID
			h.mu.Unlock()
			if newRun {
				policies, err := s.zombiePolicies(ctx)
				if err != nil {
					p.finish(zombieError("暂时无法确认入口状态，请稍后重试"))
					return false
				}
				start = policies
			}
		}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if seat.peer != p {
		return false
	}
	if msg.Type == "leave" || seat.room.expired(time.Now()) {
		h.end(seat.room)
		return false
	}
	if other := seat.partner(); other != nil {
		if start != nil && !seat.room.allowed(start, false) {
			p.finish(zombieError("暂时无法从此入口开始新对局"))
			return false
		}
		if frame.ID != nil {
			h.observeFrame(seat.room, frame)
		}
		seat.room.active = time.Now()
		other.send(msg)
	}
	return true
}

func (h *zombieHub) sweep(now time.Time, policies zombiePolicies) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, room := range h.rooms {
		if room.expired(now) || policies != nil && !room.allowed(policies, room.playing || room.settled) {
			h.end(room)
		}
	}
}

func (s *Server) monitorZombie(ctx context.Context, h *zombieHub) {
	tick := time.NewTicker(5 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			h.mu.Lock()
			h.closed = true
			for _, room := range h.rooms {
				h.end(room)
			}
			h.mu.Unlock()
			return
		case now := <-tick.C:
			h.mu.Lock()
			active := len(h.rooms) > 0
			h.mu.Unlock()
			if active {
				// A failed lookup must not evict existing seats. Expiry still applies.
				policies, _ := s.zombiePolicies(ctx)
				h.sweep(now, policies)
			}
		}
	}
}

// Each socket has a single writer. Slow consumers cannot block either the hub
// or the other player, and reconnecting always gets a fresh queue.
type zombiePeer struct {
	out  chan any
	stop chan any
}

func (p *zombiePeer) finish(last any) {
	select {
	case p.stop <- last:
	default:
	}
}

func (p *zombiePeer) send(msg any) {
	select {
	case p.out <- msg:
	default:
		p.finish(zombieError("网络拥堵，请重新连接"))
	}
}

func (p *zombiePeer) write(conn *websocket.Conn) {
	defer conn.Close()
	tick := time.NewTicker(20 * time.Second)
	defer tick.Stop()
	for {
		select {
		case last := <-p.stop:
			if last != nil {
				conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
				_ = conn.WriteJSON(last)
			}
			return
		case msg := <-p.out:
			conn.SetWriteDeadline(time.Now().Add(4 * time.Second))
			if conn.WriteJSON(msg) != nil {
				return
			}
		case <-tick.C:
			if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(4*time.Second)) != nil {
				return
			}
		}
	}
}

type zombieRate struct {
	window                       time.Time
	frames, actions, kits, media int
}

func (rate *zombieRate) accept(msg zombieMessage, role int) bool {
	if msg.Type == "leave" {
		return true
	}
	if len(msg.Data) == 0 || msg.Data[0] != '{' {
		return false
	}
	if time.Since(rate.window) >= time.Second {
		*rate = zombieRate{window: time.Now()}
	}
	switch msg.Type {
	case "frame":
		rate.frames++
		return role == 0 && rate.frames <= 45 && len(msg.Data) <= zombieFrameMax
	case "action":
		rate.actions++
		return role == 1 && rate.actions <= 60 && len(msg.Data) <= 4096
	case "media":
		rate.media++
		return len(msg.Data) <= 2048 && rate.media <= 12
	case "kit":
		rate.kits++
		return rate.kits <= 10 && len(msg.Data) <= 8192
	}
	return false
}

func (s *Server) zombieSocket(h *zombieHub) http.HandlerFunc {
	upgrader := websocket.Upgrader{HandshakeTimeout: 5 * time.Second, CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" || s.originAllowed(origin) {
			return true
		}
		u, err := url.Parse(origin)
		return err == nil && (u.Scheme == "https" || u.Scheme == "http") && strings.EqualFold(u.Host, r.Host)
	}}
	return func(w http.ResponseWriter, r *http.Request) {
		q, err := url.ParseQuery(r.URL.RawQuery)
		from := q.Get("from")
		if err != nil || len(q) != 1 || len(q["from"]) != 1 || (from != "home" && from != "discover" && from != "recent") {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_placement"})
			return
		}
		gate := r.Clone(r.Context())
		gate.URL.RawQuery = "placement=" + from
		finishOnly := false
		if r.Header.Get("X-Zombie-Resume") == "1" {
			// This hint cannot identify a seat. The first message must still
			// prove possession of its private token under the original account.
			if !s.allowBattleCommand(w, gate, "zombie", "resume", &finishOnly) {
				return
			}
		} else if !s.allowBattleFeature(w, gate, "zombie") {
			return
		}
		select {
		case h.sockets <- struct{}{}:
			defer func() { <-h.sockets }()
		default:
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "rooms_busy"})
			return
		}
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		conn.SetReadLimit(2048)
		conn.SetReadDeadline(time.Now().Add(7 * time.Second))
		kind, raw, err := conn.ReadMessage()
		var hello zombieHello
		if err != nil || kind != websocket.TextMessage || !utf8.Valid(raw) || json.Unmarshal(raw, &hello) != nil {
			conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
			_ = conn.WriteJSON(zombieError("无效的组队请求"))
			conn.Close()
			return
		}
		p := &zombiePeer{out: make(chan any, 8), stop: make(chan any, 1)}
		account, _ := authenticatedUserFromContext(r.Context())
		seat, failure := h.attach(r.Context(), p, hello, from, account.ID, account.Role, finishOnly)
		if failure != "" {
			conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
			_ = conn.WriteJSON(zombieError(failure))
			conn.Close()
			return
		}
		go p.write(conn)
		defer p.finish(nil)
		defer h.detach(seat, p)
		conn.SetReadLimit(zombieFrameMax + 256)
		pong := func(string) error { return conn.SetReadDeadline(time.Now().Add(55 * time.Second)) }
		conn.SetPongHandler(pong)
		_ = pong("")
		var rate zombieRate
		// Keep database reads off the frame relay. Each seat has one bounded, ordered worker.
		media := make(chan json.RawMessage, 4)
		defer close(media)
		go func() {
			for data := range media {
				s.squadMedia(r.Context(), h, seat, p, data)
			}
		}()
		for {
			kind, raw, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var msg zombieMessage
			if kind != websocket.TextMessage || !utf8.Valid(raw) || json.Unmarshal(raw, &msg) != nil || !rate.accept(msg, seat.role) {
				p.finish(zombieError("消息无效或发送过于频繁"))
				return
			}
			if msg.Type == "media" {
				select {
				case media <- msg.Data:
				default:
					p.finish(zombieError("发送过于频繁"))
					return
				}
				continue
			}
			if !s.relayZombie(r.Context(), h, seat, p, msg) {
				return
			}
		}
	}
}
