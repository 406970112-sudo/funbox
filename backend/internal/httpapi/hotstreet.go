package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/roles"
)

// The clock and both input streams are owned by the room. Neither player can
// send the other player's commands, change the tick rate or unilaterally win.
const (
	streetLimit   = 256
	streetGrace   = 60 * time.Second
	streetHistory = 360
	streetIntro   = 60 // two seconds at 30 packets/sec, four simulation steps per packet
)

type streetHub struct {
	sync.Mutex
	rooms  map[string]*streetRoom
	slots  chan struct{}
	closed bool
}

type streetSeat struct {
	token, user, version string
	audience             roles.Role
	peer                 *arcadePeer
	offline              time.Time
	heard                time.Time
}
type streetReport struct {
	Tick   int    `json:"tick"`
	HP     [2]int `json:"hp"`
	Hits   [2]int `json:"hits"`
	Winner int    `json:"winner"`
}
type streetState struct {
	Type     string         `json:"type"`
	Phase    string         `json:"phase"`
	Players  [2]int         `json:"players"`
	Stage    int            `json:"stage"`
	Online   [2]bool        `json:"online"`
	Occupied bool           `json:"occupied"`
	Ready    [2]bool        `json:"ready"`
	Serial   int            `json:"serial"`
	Frame    int            `json:"frame"`
	Wins     [2]int         `json:"wins"`
	Records  []streetReport `json:"records"`
}
type streetTick struct {
	Type   string   `json:"type"`
	Serial int      `json:"serial"`
	Frame  int      `json:"frame"`
	Ops    [2][]int `json:"ops"`
	Ack    [2]int   `json:"ack"`
}

type streetRoom struct {
	streetState
	invite, from string
	active       time.Time
	seats        [2]streetSeat
	pending      [2][]int
	seq          [2]int
	history      [streetHistory]*streetTick
	reports      [2]*streetReport
}
type streetMessage struct {
	Type                                string
	Invite, Token                       string
	Protocol, Serial, Frame, Value, Seq int
	Ops                                 []int
	Report                              *streetReport
	Stage                               *int
}

func newStreetHub() *streetHub {
	return &streetHub{rooms: make(map[string]*streetRoom), slots: make(chan struct{}, streetLimit*2+32)}
}

func (r *streetRoom) paired() bool { return r.Online[0] && r.Online[1] }
func (r *streetRoom) expired(now time.Time) bool {
	limit := 10 * time.Minute
	if r.Phase == "load" {
		limit = 90 * time.Second
	}
	if now.Sub(r.active) > limit {
		return true
	}
	for _, seat := range r.seats {
		if seat.peer == nil && seat.token != "" && now.Sub(seat.offline) > streetGrace {
			return true
		}
	}
	return false
}
func (r *streetRoom) allowed(policies arcadePolicies, continuing bool) bool {
	for _, seat := range r.seats {
		if seat.token == "" {
			continue
		}
		f, ok := policies[seat.version]
		if !ok || !f.Allows(seat.audience) || !continuing && (!f.Enabled || f.Maintenance || !slices.Contains(f.VisiblePlacements, r.from)) {
			return false
		}
	}
	return true
}

func (r *streetRoom) broadcast(v any) {
	for _, seat := range r.seats {
		if seat.peer != nil {
			seat.peer.send(v)
		}
	}
}
func (r *streetRoom) publish() {
	state := r.streetState
	state.Records = slices.Clone(state.Records)
	r.broadcast(state)
}
func (h *streetHub) end(r *streetRoom, reason string) {
	delete(h.rooms, r.invite)
	for i, seat := range r.seats {
		if seat.peer != nil {
			seat.peer.finish(map[string]string{"type": "end", "message": reason})
		}
		r.seats[i].peer = nil
	}
}
func (h *streetHub) attach(ctx context.Context, p *arcadePeer, m streetMessage, from, user string, audience roles.Role, finishOnly bool) (*streetRoom, int, string) {
	h.Lock()
	defer h.Unlock()
	if h.closed || m.Protocol != 1 {
		return nil, 0, "请更新小程序后再试"
	}
	now := time.Now()
	r, side := h.rooms[m.Invite], 0
	version := miniadmin.FeatureVersion(ctx)
	if finishOnly && (m.Type != "resume" || r == nil || r.Phase == "pick") {
		return nil, 0, "当前入口已关闭"
	}
	if m.Type == "create" {
		if len(h.rooms) >= streetLimit {
			return nil, 0, "房间已满，请稍后再试"
		}
		invite, err := arcadeSecret()
		if err != nil {
			return nil, 0, "建房失败"
		}
		r = &streetRoom{invite: invite, from: from, active: now, streetState: streetState{Type: "state", Phase: "pick", Players: [2]int{0, 1}, Stage: 5}}
		if m.Stage != nil && *m.Stage >= 0 && *m.Stage < 6 {
			r.Stage = *m.Stage
		}
		if m.Value >= 0 && m.Value < 16 {
			r.Players = [2]int{m.Value, m.Value ^ 1}
		}
	} else if r == nil || r.expired(now) || from != r.from {
		return nil, 0, "邀请已失效，请好友重新分享"
	}
	switch m.Type {
	case "create", "join":
		if m.Type == "join" {
			if r.seats[1].token != "" || r.Phase != "pick" {
				return nil, 0, "房间已有两位选手"
			}
			if user != "" && user == r.seats[0].user {
				return nil, 0, "请邀请另一位好友加入"
			}
			side = 1
		}
		token, err := arcadeSecret()
		if err != nil {
			return nil, 0, "入房失败"
		}
		r.seats[side] = streetSeat{token: token, user: user, version: version, audience: audience}
		h.rooms[r.invite] = r
	case "resume":
		if m.Token != "" && r.seats[1].token == m.Token {
			side = 1
		}
		seat := &r.seats[side]
		if m.Token == "" || seat.token != m.Token || seat.user != user || seat.version != version {
			return nil, 0, "无法恢复这个席位"
		}
		if r.Phase == "play" && r.Frame > 0 {
			if m.Serial != r.Serial || m.Frame < 0 || m.Frame > r.Frame || r.Frame-m.Frame > streetHistory {
				return nil, 0, "中断时间过长，请重新约战"
			}
		}
		if seat.peer != nil {
			seat.peer.finish(arcadeError("已在新连接中回到房间"))
			if r.Phase == "play" {
				r.pending[side] = []int{0}
			}
		}
		seat.audience = audience
	default:
		return nil, 0, "无效的入房请求"
	}
	r.seats[side].peer = p
	r.Online[side] = true
	r.Occupied = r.seats[1].token != ""
	if r.paired() {
		r.seats[0].heard, r.seats[1].heard = now, now
	}
	p.send(map[string]any{"type": "welcome", "invite": r.invite, "token": r.seats[side].token, "side": side})
	if r.Phase == "play" && r.Frame > 0 && m.Frame < r.Frame {
		missing := make([]*streetTick, 0, r.Frame-m.Frame)
		for i := m.Frame + 1; i <= r.Frame; i++ {
			missing = append(missing, r.history[i%streetHistory])
		}
		p.send(map[string]any{"type": "replay", "frames": missing})
	}
	r.publish()
	return r, side, ""
}

func (h *streetHub) detach(r *streetRoom, side int, p *arcadePeer) {
	h.Lock()
	defer h.Unlock()
	r.disconnect(side, p)
}

func (r *streetRoom) disconnect(side int, p *arcadePeer) {
	s := &r.seats[side]
	if s.peer != p {
		return
	}
	s.peer = nil
	s.offline = time.Now()
	r.Online[side] = false
	// Release held buttons on both devices at the same logical boundary.
	if r.Phase == "play" {
		r.pending = [2][]int{{0}, {0}}
	}
	r.publish()
}

func (r *streetRoom) countdown() {
	r.Phase = "play"
	r.Frame = -streetIntro
	now := time.Now()
	r.seats[0].heard, r.seats[1].heard = now, now
	r.pending = [2][]int{}
	r.seq = [2]int{}
	r.reports = [2]*streetReport{}
	r.history = [streetHistory]*streetTick{}
}

func (h *streetHub) step(now time.Time, policies arcadePolicies) {
	h.Lock()
	defer h.Unlock()
	for _, r := range h.rooms {
		if r.expired(now) {
			h.end(r, "等待超时，房间已关闭")
			continue
		}
		if policies != nil && !r.allowed(policies, r.Phase != "pick") {
			h.end(r, "入口状态已变化，不能继续约战")
			continue
		}
		if !r.paired() || r.Phase != "play" {
			continue
		}
		// Detect half-open sockets even if the OS has not yet dropped TCP.
		// Buttons can stay down for a whole round, so use a separate heartbeat.
		for i, seat := range r.seats {
			if now.Sub(seat.heard) > 4*time.Second {
				seat.peer.finish(nil)
				r.disconnect(i, seat.peer)
			}
		}
		if !r.paired() {
			continue
		}
		if r.Frame >= 3600 {
			h.end(r, "对战同步超时，请重新约战")
			continue
		}
		r.Frame++
		t := &streetTick{Type: "tick", Serial: r.Serial, Frame: r.Frame, Ops: r.pending, Ack: r.seq}
		r.pending = [2][]int{}
		if r.Frame > 0 {
			r.history[r.Frame%streetHistory] = t
		}
		r.broadcast(t)
	}
}

// Use the same input vocabulary as the native pad. Non-negative values are
// held direction/button masks. Negative values are discrete presses.
func validStreetInput(ops []int) bool {
	if len(ops) == 0 || len(ops) > 32 {
		return false
	}
	for _, op := range ops {
		if op < -12 || op >= 2048 || op >= 0 && (op&3 == 3 || op&12 == 12) {
			return false
		}
	}
	return true
}
func validStreetReport(v *streetReport, frame int) bool {
	if v == nil || v.Tick <= 0 || v.Tick > frame || v.Winner < -1 || v.Winner > 1 {
		return false
	}
	for i, hp := range v.HP {
		if hp < 0 || hp > 100 || v.Hits[i] < 0 || v.Hits[i] > 1000 {
			return false
		}
	}
	if v.Tick < 1800 && v.HP[0] > 0 && v.HP[1] > 0 {
		return false
	}
	if v.Winner == -1 {
		return v.HP[0] == v.HP[1]
	}
	return v.HP[v.Winner] >= v.HP[1-v.Winner]
}

func (h *streetHub) action(r *streetRoom, side int, p *arcadePeer, m streetMessage, policies arcadePolicies) bool {
	h.Lock()
	defer h.Unlock()
	if r.seats[side].peer != p {
		return false
	}
	if m.Type == "leave" {
		h.end(r, "好友已退出房间")
		return false
	}
	if m.Serial != r.Serial {
		return true
	}
	switch m.Type {
	case "pick", "stage":
		if r.Phase != "pick" || r.Ready[side] {
			return true
		}
		if m.Type == "stage" {
			if side != 0 || m.Value < 0 || m.Value >= 6 {
				return true
			}
			r.Stage = m.Value
		} else {
			if m.Value < 0 || m.Value >= 16 {
				return true
			}
			if m.Value == r.Players[1-side] {
				if r.Occupied {
					p.send(map[string]string{"type": "notice", "message": "该角色已被对方选中"})
					return true
				}
				r.Players[1] = r.Players[0]
			}
			r.Players[side] = m.Value
		}
		r.Ready = [2]bool{}
	case "ready":
		if r.Phase != "pick" && r.Phase != "end" || !r.paired() {
			return true
		}
		if !r.allowed(policies, false) {
			h.end(r, "暂时无法从此入口开新局")
			return false
		}
		r.Ready[side] = m.Value == 1
		if r.Ready[0] && r.Ready[1] {
			r.Ready = [2]bool{}
			r.Serial++
			if r.Phase == "end" {
				r.Phase = "pick"
				r.Wins = [2]int{}
				r.Records = nil
				r.Frame = 0
			} else {
				r.Phase = "load"
			}
		}
	case "loaded":
		if r.Phase != "load" {
			return true
		}
		r.Ready[side] = true
		if r.Ready[0] && r.Ready[1] {
			r.countdown()
		}
	case "heartbeat":
		r.seats[side].heard = time.Now()
		return true
	case "input":
		if r.Phase != "play" || r.Frame < 0 || !r.paired() || m.Seq <= r.seq[side] {
			return true
		}
		if !validStreetInput(m.Ops) || len(r.pending[side])+len(m.Ops) > 96 {
			p.finish(arcadeError("操作数据异常"))
			return false
		}
		r.seq[side] = m.Seq
		r.pending[side] = append(r.pending[side], m.Ops...)
		return true
	case "result":
		if r.Phase != "play" || r.reports[side] != nil {
			return true
		}
		if !validStreetReport(m.Report, r.Frame) {
			h.end(r, "对战结果异常，请重新约战")
			return false
		}
		r.reports[side] = m.Report
		if r.reports[1-side] == nil {
			return true
		}
		v := *m.Report
		if v != *r.reports[1-side] {
			h.end(r, "双方对战数据不一致，本局不计胜负")
			return false
		}
		r.Records = append(r.Records, v)
		if v.Winner >= 0 {
			r.Wins[v.Winner]++
		}
		if r.Wins[0] >= 2 || r.Wins[1] >= 2 || len(r.Records) >= 5 {
			r.Phase = "end"
			r.Ready = [2]bool{}
		} else {
			r.Serial++
			r.countdown()
		}
	default:
		p.finish(arcadeError("操作无效"))
		return false
	}
	r.active = time.Now()
	r.publish()
	return true
}

func (s *Server) monitorStreet(ctx context.Context, h *streetHub) {
	clock := time.NewTicker(time.Second / 30)
	defer clock.Stop()
	// Policy reads never run on the match clock.
	updates := make(chan arcadePolicies, 1)
	go func() {
		t := time.NewTicker(5 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				h.Lock()
				active := len(h.rooms) > 0
				h.Unlock()
				if active {
					policies, err := s.arcadePolicies(ctx, "hotstreet")
					if err == nil {
						select {
						case updates <- policies:
						case <-ctx.Done():
							return
						}
					}
				}
			}
		}
	}()
	var policies arcadePolicies
	for {
		select {
		case <-ctx.Done():
			h.Lock()
			h.closed = true
			for _, r := range h.rooms {
				h.end(r, "服务正在重启")
			}
			h.Unlock()
			return
		case policies = <-updates:
		case now := <-clock.C:
			h.step(now, policies)
			policies = nil
		}
	}
}

func (s *Server) streetSocket(h *streetHub) http.HandlerFunc {
	upgrader := s.arcadeUpgrader()
	return func(w http.ResponseWriter, r *http.Request) {
		q, err := url.ParseQuery(r.URL.RawQuery)
		from := q.Get("from")
		if err != nil || len(q) != 1 || len(q["from"]) != 1 || !slices.Contains([]string{"home", "discover", "recent"}, from) {
			writeJSON(w, 400, map[string]string{"error": "invalid_placement"})
			return
		}
		gate := r.Clone(r.Context())
		gate.URL.RawQuery = "placement=" + from
		finishOnly := false
		if r.Header.Get("X-Hotstreet-Resume") == "1" {
			if !s.allowBattleCommand(w, gate, "hotstreet", "resume", &finishOnly) {
				return
			}
		} else if !s.allowBattleFeature(w, gate, "hotstreet") {
			return
		}
		select {
		case h.slots <- struct{}{}:
			defer func() { <-h.slots }()
		default:
			writeJSON(w, 503, map[string]string{"error": "rooms_busy"})
			return
		}
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		conn.SetReadLimit(2048)
		conn.SetReadDeadline(time.Now().Add(8 * time.Second))
		read := func(m *streetMessage) bool {
			kind, raw, e := conn.ReadMessage()
			return e == nil && kind == websocket.TextMessage && json.Unmarshal(raw, m) == nil
		}
		p := &arcadePeer{out: make(chan any, 48), stop: make(chan any, 1)}
		go p.write(conn)
		defer p.finish(nil)
		var hello streetMessage
		if !read(&hello) {
			p.finish(arcadeError("入房请求无效"))
			return
		}
		account, _ := authenticatedUserFromContext(r.Context())
		room, side, problem := h.attach(r.Context(), p, hello, from, account.ID, account.Role, finishOnly)
		if problem != "" {
			p.finish(arcadeError(problem))
			return
		}
		defer h.detach(room, side, p)
		pong := func(string) error { return conn.SetReadDeadline(time.Now().Add(50 * time.Second)) }
		conn.SetPongHandler(pong)
		_ = pong("")
		var window time.Time
		var inputs, controls int
		for {
			var m streetMessage
			if !read(&m) {
				return
			}
			if time.Since(window) >= time.Second {
				window = time.Now()
				inputs = 0
				controls = 0
			}
			if m.Type == "input" {
				inputs++
			} else {
				controls++
			}
			if inputs > 100 || controls > 16 {
				p.finish(arcadeError("操作过于频繁"))
				return
			}
			var policies arcadePolicies
			if m.Type == "ready" {
				policies, err = s.arcadePolicies(r.Context(), "hotstreet")
				if err != nil {
					p.finish(arcadeError("暂时无法确认入口状态"))
					return
				}
			}
			if !h.action(room, side, p, m, policies) {
				return
			}
		}
	}
}
