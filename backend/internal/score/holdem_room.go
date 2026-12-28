package score

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"slices"
	"strings"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

type holdemAdmission struct {
	fresh  *holdemRoom
	roomID string
	hash   []byte
	preset string
}

// Only non-transactional work happens here. In particular a slow password
// check cannot stall unrelated tables sharing the single SQLite connection.
func (s *Service) prepareHoldem(ctx context.Context, actor string, c HoldemCommand) (holdemAdmission, error) {
	var a holdemAdmission
	if c.Action == "create" || c.Action == "join" {
		// Save bcrypt work on retries. The transaction checks again in
		// case the first request was still in flight during this lookup.
		if prev, err := s.holdemReceipt(ctx, s.store.db, actor, c); err != nil || prev.version > 0 {
			return a, err
		}
	}
	if (c.Action == "create" || c.Action == "join") && c.AvatarURL != "" && c.LookupAvatarPreset != nil {
		a.preset = c.LookupAvatarPreset(strings.TrimPrefix(c.AvatarURL, "/avatars/"))
	}
	switch c.Action {
	case "create":
		if !validBattleName(c.Title, 12) || !validBattleName(c.Name, battleNameLimit) || !battlePassword.MatchString(c.Password) ||
			c.Limit < 2 || c.Limit > 6 || c.Cap > 999 || c.Cap < c.BigBlind ||
			!slices.Contains([]int{2, 4, 10}, c.BigBlind) || !slices.Contains([]int{0, 30, 60}, c.TurnSeconds) {
			return a, ErrInvalidInput
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
		if err != nil {
			return a, err
		}
		var token [16]byte
		if _, err = rand.Read(token[:]); err != nil {
			return a, err
		}
		a.fresh = &holdemRoom{ID: uuid.NewString(), Title: c.Title, Limit: c.Limit, Rules: HoldemRules{Cap: c.Cap, BigBlind: c.BigBlind, TurnSeconds: c.TurnSeconds},
			Phase: "waiting", LobbyID: 1, Invite: base64.RawURLEncoding.EncodeToString(token[:]), Hash: hash, People: map[int]*holdemMember{}}
	case "join":
		if c.Invite != "" || !battleCode.MatchString(c.Code) || !battlePassword.MatchString(c.Password) {
			return a, nil
		}
		var hash []byte
		err := s.store.db.QueryRowContext(ctx, `SELECT room_id,password_hash FROM holdem_rooms WHERE code=? AND invitation IS NOT NULL AND expires_at>?`, c.Code, s.now().UnixMilli()).Scan(&a.roomID, &hash)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return a, err
		}
		if err == nil && bcrypt.CompareHashAndPassword(hash, []byte(c.Password)) == nil {
			a.hash = hash
		}
	}
	return a, nil
}

func (s *Service) holdemDigest(value any) []byte {
	mac := hmac.New(sha256.New, s.signingKey)
	mac.Write([]byte("holdem-v1"))
	_ = json.NewEncoder(mac).Encode(value)
	return mac.Sum(nil)
}

type holdemReceipt struct {
	roomID      string
	outcome     string
	version     int64
	fingerprint []byte
}

func (s *Service) holdemReceipt(ctx context.Context, tx queryer, actor string, c HoldemCommand) (holdemReceipt, error) {
	// Message cursors can change between retries. They are not part of an
	// action; all identity and game parameters, including credentials, are.
	key := c
	key.ChatAfter = nil
	row := tx.QueryRowContext(ctx, `SELECT room_id,outcome,committed_version,fingerprint FROM holdem_receipts WHERE actor=? AND request_id=?`, actor, c.RequestID)
	return scanHoldemReceipt(row, s.holdemDigest(key))
}

func scanHoldemReceipt(row *sql.Row, fp []byte) (holdemReceipt, error) {
	var prev holdemReceipt
	err := row.Scan(&prev.roomID, &prev.outcome, &prev.version, &prev.fingerprint)
	if errors.Is(err, sql.ErrNoRows) {
		return holdemReceipt{fingerprint: fp}, nil
	}
	if err != nil {
		return prev, err
	}
	if !hmac.Equal(fp, prev.fingerprint) {
		return prev, ErrActionIDReused
	}
	return prev, nil
}

func holdemRead(action string) bool {
	switch action {
	case "sync", "ticket", "qr", "voice", "records", "detail", "statement", "myRooms":
		return true
	}
	return false
}

// Holdem serializes the authoritative clock, game command and optional
// settlement. External notifications only leave this function after commit.
func (s *Service) Holdem(ctx context.Context, actor string, c HoldemCommand) (view HoldemView, recipients []string, resultErr error) {
	defer func() {
		if errors.Is(resultErr, ErrBalancesNotZero) || errors.Is(resultErr, errHoldemDeal) {
			// No actor, credentials, cards or request payload goes to logs.
			log.Printf("holdem integrity check failed, transaction rolled back: %v", resultErr)
		}
	}()
	var empty HoldemView
	write := !holdemRead(c.Action)
	if actor == "" || c.Action == "" || (write && strings.TrimSpace(c.RequestID) == "") || len(c.RequestID) > 96 ||
		(c.ChatAfter != nil && *c.ChatAfter < 0) || c.Cents != 0 || c.Price != 0 {
		return empty, nil, ErrInvalidInput
	}
	c.Title, c.Name = strings.TrimSpace(c.Title), strings.TrimSpace(c.Name)
	if c.Action == "myRooms" {
		v, err := s.myHoldemRooms(ctx, actor, c)
		return v, nil, err
	}
	if c.Action == "create" && c.PointsMatch && !strings.HasPrefix(actor, "u:") {
		return empty, nil, ErrUnauthorized
	}
	a, err := s.prepareHoldem(ctx, actor, c)
	if err != nil {
		return empty, nil, err
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, nil, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	var rec holdemReceipt
	if write && c.Action != "chat" {
		if rec, err = s.holdemReceipt(ctx, tx, actor, c); err != nil {
			return empty, nil, err
		}
	}
	replay := rec.version > 0
	r := a.fresh
	if !replay && r == nil && c.Action == "create" {
		return empty, nil, ErrRoomNotFound
	}
	if replay || r == nil {
		lookup := c
		if replay {
			lookup = HoldemCommand{RoomID: rec.roomID}
		}
		if r, err = loadHoldem(ctx, tx, lookup, now); err != nil {
			return empty, nil, err
		}
	} else {
		if r.Code, err = nextBattleCode(ctx, tx); err != nil {
			return empty, nil, err
		}
		r.CreatedAt = now
		if c.PointsMatch {
			r.Match = newPointsMatch()
		}
	}
	initial := r.checkpoint()
	if r.Version > 0 {
		if err = r.processDue(ctx, tx, now); err != nil {
			return empty, nil, err
		}
	}
	before := r.checkpoint()
	// Look up only this member's pre-login actions. The same guest key can
	// later rejoin as a different player or create unrelated rooms.
	if !replay && write && c.Action != "chat" && c.Action != "create" {
		if m := r.People[r.id(actor)]; m != nil && m.PreviousGuest != "" {
			row := tx.QueryRowContext(ctx, `SELECT room_id,outcome,committed_version,fingerprint FROM holdem_receipts
				WHERE actor=? AND request_id=? AND room_id=? AND committed_version<=?`, m.PreviousGuest, c.RequestID, r.ID, m.GuestVersion)
			if rec, err = scanHoldemReceipt(row, rec.fingerprint); err != nil {
				return empty, nil, err
			}
			replay = rec.version > 0
		}
	}
	// Preserve already-due changes on a rejected request, never a partial
	// command. No user-action writes have run when reject is called.
	due := r.updates(initial)
	reject := func(cause error) (HoldemView, []string, error) {
		if len(due.Targets) == 0 {
			return empty, nil, cause
		}
		if err := tx.Commit(); err != nil {
			return empty, nil, err
		}
		return HoldemView{RoomID: due.RoomID, Version: due.Version, MediaReset: due.MediaReset}, due.Targets, cause
	}
	var v HoldemView
	var chatSent bool
	// Stage the ownership change in memory. A returning player must still
	// pass the usual removal, password and admission checks before saving.
	var claimed *holdemMember
	if !replay && c.canClaimGuest(actor) && r.Match == nil && r.id(actor) == 0 {
		if r.Final != nil && c.Action == "sync" && c.Invite == "" {
			// A finished game is immutable. Use the guest's existing view
			// for this request only, including when this sync closed the room.
			actor = c.GuestActor
		} else if !r.terminal() {
			claimed = r.People[r.id(c.GuestActor)]
		}
	}
	if claimed != nil {
		claimed.Actor, claimed.PreviousGuest, claimed.GuestVersion = actor, c.GuestActor, before.version
		if c.Action == "join" && r.checkName(claimed.ID, claimed.Name) == nil {
			c.Name = claimed.Name
		}
	}
	if c.FinishOnly {
		id := r.id(actor)
		// Only participants can retrieve their own settlement after leaving.
		// The history/view checks below still limit each player's results.
		if !slices.Contains(r.Seats, id) && !r.Match.exited(id) && !(r.Final != nil && r.People[id] != nil && r.People[id].Count > 0) {
			return reject(ErrForbidden)
		}
		if r.Phase == "waiting" && c.Action != "leave" && c.Action != "close" && (r.Completed == 0 || c.Action == "chat") {
			return reject(ErrForbidden)
		}
	}
	switch {
	case replay:
		v = r.view(actor, now)
		if rec.outcome == "left" && v.MatchID == 0 {
			v = HoldemView{RoomID: r.ID, Code: r.Code, Version: r.Version, Now: now, Me: -1, Left: true}
		}
		v.Replayed, v.CommittedVersion = true, rec.version
	case c.Action == "chat":
		chatSent, err = s.sendHoldemChat(ctx, tx, r, actor, c, now)
		if err != nil {
			if errors.Is(err, ErrChatTooFast) || errors.Is(err, ErrInvalidInput) || errors.Is(err, ErrForbidden) || errors.Is(err, ErrActionIDReused) {
				return reject(err)
			}
			return empty, nil, err
		}
		v = r.view(actor, now)
	case write:
		switch c.Action {
		case "create", "join":
			authorized := c.Action == "create" || c.Invite != "" && c.Invite == r.Invite ||
				(a.roomID == r.ID && len(a.hash) > 0 && hmac.Equal(a.hash, r.Hash))
			if c.Action == "join" && authorized && !slices.Contains(r.Seats, r.id(actor)) {
				if r.Match != nil {
					if r.Phase != "waiting" || r.Completed > 0 {
						return reject(ErrMatchStarted)
					}
					if !c.PointsMatch {
						return HoldemView{MatchPreview: true, Title: r.Title, Limit: r.Limit, HostName: r.People[r.Seats[0]].Name, Me: -1}, nil, nil
					}
					if !strings.HasPrefix(actor, "u:") {
						return reject(ErrUnauthorized)
					}
				} else if c.PointsMatch {
					return reject(ErrInvalidState)
				}
			}
			err = r.join(actor, c, a.preset, authorized, now)
		default:
			if due.Version > initial.version && (c.Action == "respond" || c.Action == "waitReply" || c.Action == "leave" && c.PollID != 0) && (r.Poll == nil || c.PollID != r.Poll.ID) {
				return reject(ErrVersionConflict)
			}
			err = r.apply(actor, c, now)
			if err == nil {
				if c.Action == "rematch" {
					r.recordRematchOrigin(ctx, c.Placement)
				}
				r.Version++
			}
		}
		if err != nil {
			return reject(err)
		}
		if r.Version != before.version {
			if err = r.save(ctx, tx, before, now); err != nil {
				return empty, nil, err
			}
		}
		v = r.view(actor, now)
		outcome := "ok"
		if v.Left {
			outcome = "left"
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO holdem_receipts(actor,request_id,action,room_id,fingerprint,outcome,committed_version) VALUES(?,?,?,?,?,?,?)`,
			actor, c.RequestID, c.Action, r.ID, rec.fingerprint, outcome, r.Version)
		if err != nil {
			return empty, nil, err
		}
		v.CommittedVersion = r.Version
	case c.Action == "records" || c.Action == "detail" || c.Action == "statement":
		v, err = r.history(ctx, tx, actor, c, now)
		if err != nil {
			return reject(err)
		}
		v.Version = r.Version
	default:
		id := r.id(actor)
		if c.Action == "sync" && c.Preview && c.Invite != "" {
			if r.terminal() || c.Invite != r.Invite {
				return reject(ErrRoomNotFound)
			}
			// A valid invite lets a newcomer see the title before switching
			// tables. It grants neither a seat nor access to the live view.
			if !slices.Contains(r.Seats, id) && !slices.Contains(r.Watchers, id) {
				if m := r.People[id]; m != nil && m.Removed && !m.Allowed {
					return reject(ErrRejoinApproval)
				}
				v = HoldemView{Preview: true, RoomID: r.ID, Title: r.Title, Version: r.Version, Me: -1}
				if r.Match != nil {
					if r.Phase != "waiting" || r.Completed > 0 {
						return reject(ErrMatchStarted)
					}
					v.MatchPreview = true
					v.Limit = r.Limit
					v.HostName = r.People[r.Seats[0]].Name
				}
				break
			}
		}
		if id == 0 {
			return reject(ErrForbidden)
		}
		if c.Action == "sync" && c.LookupAvatarPreset != nil && !r.terminal() {
			changed, err := r.refreshHoldemAvatars(ctx, tx, actor, c.BattleCommand)
			if err != nil {
				return empty, nil, err
			}
			if changed {
				r.Version++
				if err = r.save(ctx, tx, before, now); err != nil {
					return empty, nil, err
				}
			}
		}
		v = r.view(actor, now)
		if c.Action == "ticket" && (v.Left || r.terminal()) || c.Action == "qr" && (v.Invite == "" || r.Phase != "waiting" || len(r.Seats) >= r.Limit) ||
			c.Action == "voice" && (r.Phase == "waiting" || !v.ChatEnabled || v.VoiceEpoch != c.VoiceEpoch) {
			return reject(ErrForbidden)
		}
	}
	if claimed != nil {
		if err = r.saveGuestLogin(ctx, tx, claimed, before, now); err != nil {
			return empty, nil, err
		}
		v.MediaRemoved = []string{c.GuestActor}
	}
	v.QuickOnly = c.QuickOnly
	if v.ChatEnabled {
		if v.Messages, err = r.messages(ctx, tx, c); err != nil {
			return empty, nil, err
		}
	}
	if err = tx.Commit(); err != nil {
		return empty, nil, err
	}
	update := r.updates(initial)
	v.MediaReset = update.MediaReset
	if !replay && c.Action == "leaveAfterHand" {
		v.MediaRemoved = []string{actor}
	}
	if chatSent {
		v.ChatTargets = r.targets(true)
	}
	return v, update.Targets, nil
}
