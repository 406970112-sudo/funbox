package score

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"my-first-expo-app/backend/internal/social"
)

var ErrRematchRestricted = errors.New("rematch entry closed")

type GomokuCommand struct {
	FinishOnly       bool   `json:"-"`
	Placement        string `json:"-"`
	ChatAfter        *int64 `json:"chatAfter,omitempty"`
	VoiceEpoch       int64  `json:"voiceEpoch,omitempty"`
	Text             string `json:"text,omitempty"`
	PhraseID         int    `json:"phraseId,omitempty"`
	Sticker          int    `json:"sticker,omitempty"`
	ChatTarget       *int   `json:"chatTarget,omitempty"`
	PropReplyTo      int64  `json:"propReplyTo,omitempty"`
	PropID           string `json:"propId,omitempty"`
	ExpectedUsePrice *int   `json:"expectedUsePrice,omitempty"`
	PropAfter        *int64 `json:"propAfter,omitempty"`
	Action           string `json:"action"`
	Code             string `json:"code"`
	Invite           string `json:"invite"`
	Password         string `json:"password"`
	Title            string `json:"title"`
	Name             string `json:"name"`
	AvatarURL        string `json:"-"`
	GuestActor       string `json:"-"`
	First            string `json:"first"`
	Seconds          int    `json:"seconds"`
	RequestID        string `json:"requestId"`
	Version          int64  `json:"version"`
	Point            *int   `json:"point"`
	Yes              bool   `json:"yes"`

	// Junqi alone accepts a variant at creation and an army at deployment.
	// Each player sends their bottom 30 cells in their own orientation.
	Variant   string   `json:"variant,omitempty"`
	Formation []string `json:"formation,omitempty"`

	LookupAvatar func(string) (preset, digest string) `json:"-"`
}

type GomokuPlayer struct {
	Name         string `json:"name"`
	AvatarURL    string `json:"avatarUrl,omitempty"`
	AvatarPreset string `json:"avatarPreset,omitempty"`
}
type GomokuOffer struct {
	Action string `json:"action"`
	By     int    `json:"by"`
	Until  int64  `json:"until"`
}

// A missing gameType denotes a legacy Gomoku room. Black is the black
// (Junqi: blue) seat. Xiangqi and Junqi encode moves as 100*from+to;
// Junqi uses the virtual source 60 for flips, with red at the bottom.
// All clocks are server milliseconds. Elapsed excludes the current turn.
type GomokuState struct {
	VoiceEpoch int64          `json:"voiceEpoch"`
	GameType   string         `json:"gameType,omitempty"`
	Variant    string         `json:"variant,omitempty"`
	Code       string         `json:"code"`
	Title      string         `json:"title"`
	Version    int64          `json:"version"`
	Phase      string         `json:"phase"`
	First      string         `json:"first"`
	Seconds    int            `json:"seconds"`
	Members    []GomokuPlayer `json:"members"`
	Score      [2]int         `json:"score"`
	Round      int            `json:"round"`
	Black      int            `json:"black"`
	Moves      []int          `json:"moves"`
	StartedAt  int64          `json:"startedAt"`
	Elapsed    [2]int64       `json:"elapsed"`
	Offer      *GomokuOffer   `json:"offer,omitempty"`
	Winner     int            `json:"winner"`
	Reason     string         `json:"reason,omitempty"`
	IdleUntil  int64          `json:"idleUntil"`
}

type gomokuRoom struct {
	GomokuState
	rematchOrigin
	Actors []string
	// Persist both armies privately. Never embed this in GomokuState or send
	// it to either seat, even after settlement.
	Armies *social.JunqiGame `json:"armies,omitempty"`
	// Only set by the transition to result, never restored on a later sync.
	finishedAt int64
}
type GomokuView struct {
	Junqi      *social.JunqiView `json:"junqi,omitempty"`
	VoiceCount int               `json:"voiceCount,omitempty"`
	PropSeq    int64             `json:"propSeq,omitempty"`
	Props      []BoardPropEvent  `json:"props,omitempty"`
	GomokuState
	Me     int    `json:"me"`
	Now    int64  `json:"now"`
	Invite string `json:"invite,omitempty"`
	Left   bool   `json:"left,omitempty"`
}

func (r *gomokuRoom) redFirst() bool { return r.GameType == "xiangqi" || r.GameType == "junqi" }
func (r *gomokuRoom) firstSeat() int {
	if r.redFirst() {
		return 1 - r.Black
	}
	return r.Black
}
func (r *gomokuRoom) turn() int { return (r.firstSeat() + len(r.Moves)) % 2 }

// The rules engine indexes armies by colour, independently of seat order.
func (r *gomokuRoom) junqiSide(seat int) int {
	if seat == r.Black {
		return 1
	}
	return 0
}

func (r *gomokuRoom) start(now int64) error {
	var armies *social.JunqiGame
	if r.GameType == "junqi" {
		var err error
		armies, err = social.NewJunqiGame(r.Variant)
		if err != nil {
			return err
		}
	}
	switch {
	case r.First == "random":
		var b [1]byte
		if _, err := rand.Read(b[:]); err != nil {
			return err
		}
		r.Black = int(b[0] & 1)
	case r.Round > 0:
		r.Black = 1 - r.Black
	default:
		r.Black = 0
		if (r.First == "guest") != r.redFirst() {
			r.Black = 1
		}
	}
	r.Round++
	r.Phase = "playing"
	r.StartedAt = now
	r.Armies = armies
	if armies != nil && r.Variant != "flip" {
		r.Phase = "deploy"
		r.StartedAt = 0
	}
	r.Elapsed = [2]int64{}
	r.Moves = []int{}
	r.Offer = nil
	r.Winner = -1
	r.Reason = ""
	return nil
}

func (r *gomokuRoom) finish(winner int, reason string, now int64) {
	r.finishedAt = now
	r.Phase = "result"
	r.Winner = winner
	r.Reason = reason
	r.Offer = nil
	r.StartedAt = 0
	if winner >= 0 {
		r.Score[winner]++
	}
}

func (r *gomokuRoom) charge(now int64) {
	r.Elapsed[r.turn()] += max(int64(0), now-r.StartedAt)
	r.StartedAt = now
}

func (r *gomokuRoom) expire(now int64) bool {
	if r.Phase == "playing" && r.Seconds > 0 {
		deadline := r.StartedAt + int64(r.Seconds)*1000
		if now >= deadline {
			r.charge(deadline)
			r.finish(1-r.turn(), "超时", deadline)
			return true
		}
	}
	if r.Offer != nil && now >= r.Offer.Until {
		r.Offer = nil
		return true
	}
	return false
}

func gomokuWin(moves []int) bool {
	last := len(moves) - 1
	var stones [225]bool
	for i := last; i >= 0; i -= 2 {
		stones[moves[i]] = true
	}
	row, col := moves[last]/15, moves[last]%15
	for _, d := range [][2]int{{0, 1}, {1, 0}, {1, 1}, {1, -1}} {
		count := 1
		for _, sign := range []int{-1, 1} {
			dr, dc := d[0]*sign, d[1]*sign
			for y, x := row+dr, col+dc; y >= 0 && y < 15 && x >= 0 && x < 15 && stones[y*15+x]; y, x = y+dr, x+dc {
				count++
			}
		}
		if count >= 5 {
			return true
		}
	}
	return false
}

func (r *gomokuRoom) apply(i int, c GomokuCommand, now int64) error {
	if c.Version != r.Version {
		// The two secret deployments are independent. The only intervening
		// revision allowed here is the other seat locking its own formation.
		if c.Action != "deploy" || r.Phase != "deploy" || r.Armies == nil || c.Version != r.Version-1 ||
			!r.Armies.Ready[1-r.junqiSide(i)] {
			return ErrVersionConflict
		}
	}
	switch c.Action {
	case "leave":
		if r.Phase == "playing" {
			return ErrInvalidState
		}
		if r.Phase == "waiting" && i == 1 {
			r.VoiceEpoch++ // Never show messages from a previous guest to a new seat.
			r.Actors = r.Actors[:1]
			r.Members = r.Members[:1]
		} else {
			r.Phase = "closed"
			r.Offer = nil
		}
	case "start":
		if i != 0 {
			return ErrForbidden
		}
		if r.Phase != "waiting" || len(r.Members) != 2 {
			return ErrInvalidState
		}
		return r.start(now)
	case "deploy":
		if r.Phase != "deploy" || r.Armies == nil {
			return ErrInvalidState
		}
		if !r.Armies.Deploy(r.junqiSide(i), c.Formation) {
			return ErrInvalidInput
		}
		if r.Armies.Ready[0] && r.Armies.Ready[1] {
			r.Phase = "playing"
			r.StartedAt = now
		}
	case "resign":
		if r.Phase != "playing" {
			return ErrInvalidState
		}
		r.charge(now)
		r.finish(1-i, "认输", now)
	case "move":
		if r.Phase != "playing" {
			return ErrInvalidState
		}
		if i != r.turn() {
			return ErrNotYourTurn
		}
		if c.Point == nil {
			return ErrInvalidInput
		}
		if r.redFirst() {
			turn, draw := social.XiangqiTurn, social.XiangqiDraw
			if r.GameType == "junqi" {
				turn, draw = r.Armies.Turn, social.JunqiDraw
			}
			reason, ok := turn(r.Moves, *c.Point)
			if !ok {
				return ErrInvalidInput
			}
			r.charge(now)
			r.Offer = nil
			r.Moves = append(r.Moves, *c.Point)
			if draw(reason) {
				r.finish(-1, reason, now)
			} else if reason != "" {
				r.finish(i, reason, now)
			}
			return nil
		}
		if *c.Point < 0 || *c.Point >= 225 || slices.Contains(r.Moves, *c.Point) {
			return ErrInvalidInput
		}
		r.charge(now)
		r.Offer = nil
		r.Moves = append(r.Moves, *c.Point)
		if gomokuWin(r.Moves) {
			r.finish(i, "五连", now)
		} else if len(r.Moves) == 225 {
			r.finish(-1, "和棋", now)
		}
	case "undo", "draw", "rematch":
		if r.Offer != nil || (c.Action == "rematch" && r.Phase != "result") ||
			(c.Action != "rematch" && r.Phase != "playing") {
			return ErrInvalidState
		}
		if c.Action == "undo" && len(r.Moves) < 1+(i+r.firstSeat())%2 {
			return ErrInvalidState
		}
		// Offering a draw or takeback does not stop the clock.
		r.Offer = &GomokuOffer{Action: c.Action, By: i, Until: now + 30000}
	case "respond":
		offer := r.Offer
		if offer == nil || offer.By == i {
			return ErrInvalidState
		}
		if c.FinishOnly && c.Yes && offer.Action == "rematch" {
			return ErrRematchRestricted
		}
		if !c.Yes {
			r.Offer = nil
			return nil
		}
		switch offer.Action {
		case "undo":
			r.charge(now)
			n := 1
			if r.turn() == offer.By {
				n = 2
			}
			r.Moves = r.Moves[:len(r.Moves)-n]
			r.Offer = nil
		case "draw":
			r.charge(now)
			r.finish(-1, "双方同意和棋", now)
		case "rematch":
			return r.start(now)
		}
	default:
		return ErrInvalidInput
	}
	return nil
}

func (r *gomokuRoom) view(actor, invite string, now int64) GomokuView {
	i := slices.Index(r.Actors, actor)
	if i < 0 || r.Phase == "closed" {
		return GomokuView{GomokuState: GomokuState{Code: r.Code, Version: r.Version}, Left: true, Now: now}
	}
	v := GomokuView{GomokuState: r.GomokuState, Me: i, Now: now, Junqi: r.junqiView(i)}
	if i == 0 && r.Phase == "waiting" && len(r.Members) == 1 {
		v.Invite = invite
	}
	return v
}

func (r *gomokuRoom) junqiView(seat int) *social.JunqiView {
	if r.Armies == nil {
		return nil
	}
	return r.Armies.View(r.junqiSide(seat), r.Moves)
}

func (r *gomokuRoom) seat(actor string, c GomokuCommand) error {
	if len(r.Actors) >= 2 {
		return ErrRoomFull
	}
	if !validBattleName(c.Name, battleNameLimit) {
		return ErrInvalidInput
	}
	player := GomokuPlayer{Name: c.Name, AvatarURL: c.AvatarURL}
	var digest, exclude string
	if player.AvatarURL != "" && c.LookupAvatar != nil {
		player.AvatarPreset, digest = c.LookupAvatar(player.AvatarURL)
	}
	if len(r.Members) != 0 {
		host := &r.Members[0]
		// Only compare file contents at entry. Never publish or persist photo digests.
		if host.AvatarURL != "" {
			var hostDigest string
			if c.LookupAvatar != nil && host.AvatarPreset == "" {
				host.AvatarPreset, hostDigest = c.LookupAvatar(host.AvatarURL)
			}
			if host.AvatarURL == player.AvatarURL || (digest != "" && digest == hostDigest) ||
				(player.AvatarPreset != "" && player.AvatarPreset == host.AvatarPreset) {
				// An identical account picture yields to the existing seat in this room only.
				player.AvatarURL, player.AvatarPreset = "", ""
			}
		} else if !slices.Contains(battleAvatarPresets, host.AvatarPreset) || host.AvatarPreset == player.AvatarPreset {
			// Repair legacy seats and let a joining player's own picture take precedence.
			preset, err := drawBoardAvatar(player.AvatarPreset)
			if err != nil {
				return err
			}
			host.AvatarPreset = preset
		}
		exclude = host.AvatarPreset
	}
	if player.AvatarURL == "" {
		preset, err := drawBoardAvatar(exclude)
		if err != nil {
			return err
		}
		player.AvatarPreset = preset
	}
	r.Actors = append(r.Actors, actor)
	r.Members = append(r.Members, player)
	return nil
}

func drawBoardAvatar(exclude string) (string, error) {
	available := slices.DeleteFunc(slices.Clone(battleAvatarPresets), func(id string) bool { return id == exclude })
	return pickBattleAvatar(available)
}

func (r *gomokuRoom) bump(now int64) {
	r.Version++
	ttl := roomIdleTimeout
	if r.Phase == "deploy" || r.Phase == "playing" || r.Phase == "result" {
		ttl = 24 * time.Hour
	}
	r.IdleUntil = now + ttl.Milliseconds()
}

func (s *Service) createBoardRoom(ctx context.Context, game, actor string, c GomokuCommand) (GomokuView, []string, error) {
	var empty GomokuView
	if !validBattleName(c.Title, 12) || !battlePassword.MatchString(c.Password) || !slices.Contains([]string{"host", "guest", "random"}, c.First) ||
		!slices.Contains([]int{0, 30, 60}, c.Seconds) || len(c.RequestID) == 0 || len(c.RequestID) > 96 {
		return empty, nil, ErrInvalidInput
	}
	prefix := ""
	if game != "gomoku" {
		prefix = game + ":"
	}
	creator := prefix + actor
	r := gomokuRoom{GomokuState: GomokuState{GameType: game, Title: c.Title, First: c.First, Seconds: c.Seconds, Phase: "waiting", Moves: []int{}, Winner: -1}}
	if game == "junqi" {
		if c.Variant != "dark" && c.Variant != "open" && c.Variant != "flip" {
			return empty, nil, ErrInvalidInput
		}
		r.Variant = c.Variant
	}
	if err := r.seat(actor, c); err != nil {
		return empty, nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if err != nil {
		return empty, nil, err
	}
	var b [16]byte
	if _, err = rand.Read(b[:]); err != nil {
		return empty, nil, err
	}
	invitation := base64.RawURLEncoding.EncodeToString(b[:])
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, nil, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	if err = expireGomokuRooms(ctx, tx, now); err != nil {
		return empty, nil, err
	}
	var prior []byte
	// Keep the original creator receipt so delayed guest retries cannot open
	// another room. The signed-in host may also retry their inherited request.
	var matches int
	err = tx.QueryRowContext(ctx, `SELECT state,invitation,count(*) OVER () FROM gomoku_rooms
		WHERE request_id=? AND (creator=? OR
			(creator GLOB ? AND json_extract(CAST(state AS TEXT),'$.Actors[0]')=?))`,
		c.RequestID, creator, prefix+"g:*", actor).Scan(&prior, &invitation, &matches)
	if err == nil {
		if matches > 1 {
			return empty, nil, ErrActionIDReused
		}
		var existing gomokuRoom
		if err = json.Unmarshal(prior, &existing); err != nil {
			return empty, nil, err
		}
		return existing.view(actor, invitation, now), nil, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return empty, nil, err
	}
	r.VoiceEpoch = now
	r.Code, err = nextBattleCode(ctx, tx)
	if err != nil {
		return empty, nil, err
	}
	r.bump(now)
	raw, err := json.Marshal(r)
	if err != nil {
		return empty, nil, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO gomoku_rooms(code,invitation,creator,request_id,password_hash,state,expires_at)
 VALUES(?,?,?,?,?,?,?)`, r.Code, invitation, creator, c.RequestID, hash, raw, r.IdleUntil)
	if err != nil {
		return empty, nil, err
	}
	if err = tx.Commit(); err != nil {
		return empty, nil, err
	}
	return r.view(actor, invitation, now), nil, nil
}

// Gomoku serializes moves, clock expiry and offers in one transaction. Replaying
// a move can only hit a stale version. Joining twice restores the original seat.
func (s *Service) Gomoku(ctx context.Context, actor string, c GomokuCommand) (GomokuView, []string, error) {
	return s.boardGame(ctx, "gomoku", actor, c)
}
func (s *Service) Xiangqi(ctx context.Context, actor string, c GomokuCommand) (GomokuView, []string, error) {
	return s.boardGame(ctx, "xiangqi", actor, c)
}
func (s *Service) Junqi(ctx context.Context, actor string, c GomokuCommand) (GomokuView, []string, error) {
	return s.boardGame(ctx, "junqi", actor, c)
}
func (s *Service) boardGame(ctx context.Context, game, actor string, c GomokuCommand) (GomokuView, []string, error) {
	var empty GomokuView
	if actor == "" {
		return empty, nil, ErrUnauthorized
	}
	c.Name = strings.TrimSpace(c.Name)
	c.Title = strings.TrimSpace(c.Title)
	if c.Action == "create" {
		return s.createBoardRoom(ctx, game, actor, c)
	}
	if c.Invite == "" && !battleCode.MatchString(c.Code) {
		return empty, nil, ErrInvalidInput
	}
	if c.Action == "join" && c.Invite == "" {
		// Verify outside the single score DB connection. Look up the same immutable
		// invitation afterwards, in case the six-digit code expired during bcrypt.
		var hash []byte
		err := s.store.db.QueryRowContext(ctx, "SELECT invitation,password_hash FROM gomoku_rooms WHERE code=? AND expires_at>? AND COALESCE(json_extract(CAST(state AS TEXT),'$.gameType'),'gomoku')=?", c.Code, s.now().UnixMilli(), game).Scan(&c.Invite, &hash)
		if errors.Is(err, sql.ErrNoRows) {
			return empty, nil, ErrRoomNotFound
		}
		if err != nil {
			return empty, nil, err
		}
		if !battlePassword.MatchString(c.Password) || bcrypt.CompareHashAndPassword(hash, []byte(c.Password)) != nil {
			return empty, nil, ErrPasswordInvalid
		}
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, nil, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	var raw []byte
	var invitation string
	if c.Invite != "" && (c.Action == "join" || c.Action == "sync") {
		err = tx.QueryRowContext(ctx, "SELECT state,invitation FROM gomoku_rooms WHERE invitation=? AND expires_at>?", c.Invite, now).Scan(&raw, &invitation)
	} else {
		err = tx.QueryRowContext(ctx, "SELECT state,invitation FROM gomoku_rooms WHERE code=? AND expires_at>?", c.Code, now).Scan(&raw, &invitation)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return empty, nil, ErrRoomNotFound
	}
	if err != nil {
		return empty, nil, err
	}
	var r gomokuRoom
	if err = json.Unmarshal(raw, &r); err != nil {
		return empty, nil, err
	}
	if r.GameType == "" {
		r.GameType = "gomoku"
	}
	if r.GameType != game {
		return empty, nil, ErrRoomNotFound
	}
	if c.FinishOnly && r.Phase == "waiting" && c.Action != "leave" {
		return empty, nil, ErrForbidden
	}
	i := slices.Index(r.Actors, actor)
	if r.Phase == "closed" {
		if i >= 0 && c.Action == "sync" {
			return r.view(actor, "", now), nil, nil
		}
		return empty, nil, ErrRoomNotFound
	}
	targets := slices.Clone(r.Actors)
	changed := false
	if i < 0 && canClaimGuest(c.Action, actor, c.GuestActor) {
		i = slices.Index(r.Actors, c.GuestActor)
		if i >= 0 {
			// The position and clocks are unchanged. A login must not invalidate
			// the opponent's pending move or extend the room's lifetime.
			r.Actors[i] = actor
			changed = true
		}
	}
	if i < 0 {
		if c.Action != "join" {
			return empty, nil, ErrForbidden
		}
		if err = r.seat(actor, c); err != nil {
			return empty, nil, err
		}
		r.bump(now)
		changed = true
	}
	if r.expire(now) {
		r.bump(now)
		changed = true
	}
	var commandErr error
	if c.Action != "sync" && c.Action != "join" {
		if c.Action == "respond" && c.Yes && !c.FinishOnly && r.Offer != nil && r.Offer.Action == "rematch" && r.RematchFrom != "" {
			allowed, err := r.rematchAllowed(ctx, tx, game)
			if err != nil {
				return empty, nil, err
			}
			c.FinishOnly = !allowed
		}
		commandErr = r.apply(i, c, now)
		if commandErr == nil {
			if c.Action == "rematch" {
				r.recordRematchOrigin(ctx, c.Placement)
			}
			r.bump(now)
			changed = true
		}
	}
	if !changed {
		return r.view(actor, invitation, now), nil, commandErr
	}
	if err = r.persist(ctx, tx); err != nil {
		return empty, nil, err
	}
	if err = tx.Commit(); err != nil {
		return empty, nil, err
	}
	return r.view(actor, invitation, now), targets, commandErr
}
