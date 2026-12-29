package httpapi

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
)

func (s *Server) propError(w http.ResponseWriter, r *http.Request, err error) {
	status := 409
	code := err.Error()
	switch err {
	case miniadmin.ErrPropInvalid, miniadmin.ErrPropConfig:
		status = 400
	case miniadmin.ErrPropLogin:
		status = 401
	case miniadmin.ErrPropLocked:
		status = 403
	case score.ErrPropReply, miniadmin.ErrPropOwned, miniadmin.ErrPropDisabled, miniadmin.ErrPropConflict, miniadmin.ErrPropPrice, miniadmin.ErrPropReused:
	case miniadmin.ErrInsufficient:
		code = "points_insufficient"
	case score.ErrChatTooFast:
		status = 429
		code = "rate_limited"
	default:
		s.writeScoreError(w, err)
		return
	}
	body := map[string]any{"error": code}
	if errors.Is(err, miniadmin.ErrPropPrice) || errors.Is(err, miniadmin.ErrPropDisabled) || errors.Is(err, miniadmin.ErrInsufficient) {
		account, _ := authenticatedUserFromContext(r.Context())
		if cat, e := s.authService.MiniAdmin().PropCatalog(r.Context(), account.ID); e == nil {
			body["catalog"] = cat
		}
	}
	writeJSON(w, status, body)
}
func (s *Server) adminProps(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	db := s.authService.MiniAdmin()
	if r.Method == "PUT" {
		// Missing numeric fields must never turn an existing paid item into a free one.
		var patch struct {
			Revision int                  `json:"revision"`
			Settings miniadmin.PropLimits `json:"settings"`
			Items    []struct {
				ID      string `json:"id"`
				Name    string `json:"name"`
				Group   string `json:"groupName"`
				Number  int    `json:"number"`
				Enabled *bool  `json:"enabled"`
				Unlock  *int   `json:"unlockPrice"`
				Use     *int   `json:"usePrice"`
				Sort    *int   `json:"sortOrder"`
				Updated int64  `json:"updatedAt"`
			} `json:"items"`
			Changes []miniadmin.PropChange `json:"changes"`
		}
		if err := decodeJSONBody(r, &patch); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		in := miniadmin.PropConfig{Revision: patch.Revision, Settings: patch.Settings}
		for _, p := range patch.Items {
			if p.Enabled == nil || p.Unlock == nil || p.Use == nil || p.Sort == nil {
				s.propError(w, r, miniadmin.ErrPropConfig)
				return
			}
			in.Items = append(in.Items, miniadmin.Prop{ID: p.ID, Group: p.Group, Enabled: *p.Enabled, Unlock: *p.Unlock, Use: *p.Use, Sort: *p.Sort})
		}
		account, _ := authenticatedUserFromContext(ctx)
		if err := db.UpdateProps(ctx, account.ID, in); err != nil {
			s.propError(w, r, err)
			return
		}
	}
	cfg, err := db.PropConfig(ctx)
	if err != nil {
		writeMiniAdminError(w, err)
		return
	}
	writeJSON(w, 200, cfg)
}
func (s *Server) propCatalog(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	account, _ := authenticatedUserFromContext(r.Context())
	db := s.authService.MiniAdmin()
	if db == nil {
		rewardError(w, nil)
		return
	}
	c, err := db.PropCatalog(r.Context(), account.ID)
	if err != nil {
		rewardError(w, err)
		return
	}
	writeJSON(w, 200, c)
}
func (s *Server) unlockProp(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID    string `json:"propId"`
		Req   string `json:"requestId"`
		Price *int   `json:"expectedUnlockPrice"`
	}
	if err := decodeJSONBody(r, &in); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	ctx := r.Context()
	db := s.authService.MiniAdmin()
	if db == nil {
		rewardError(w, nil)
		return
	}
	account, _ := authenticatedUserFromContext(ctx)
	if err := db.UnlockProp(ctx, account.ID, miniadmin.PropOrder{ID: in.ID, Request: in.Req, Expected: in.Price}); err != nil {
		s.propError(w, r, err)
		return
	}
	wallet, err := db.Wallet(ctx, account.ID, time.Now())
	if err != nil {
		rewardError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"wallet": wallet, "ownedProps": wallet.OwnedProps, "propId": in.ID})
}
func (s *Server) tableProp(w http.ResponseWriter, r *http.Request, game, room, actor string, c score.BattleCommand, phrase int) {
	if c.Text != "" || c.Sticker != 0 || phrase != 0 || c.ChatTarget != nil {
		s.writeScoreError(w, score.ErrInvalidInput)
		return
	}
	s.propEvents(w, r, score.PropRequest{FinishOnly: c.FinishOnly, Sichuan: c.Sichuan, Sangong: c.SangongGame, Joker: c.JokerGame, Game: game, Room: room, Actor: actor, ID: c.PropID, ReplyTo: c.PropReplyTo, Epoch: c.VoiceEpoch, Target: c.TargetSeat, Request: c.RequestID, Price: c.ExpectedUsePrice, After: c.ChatAfter}, false)
}
func (s *Server) propEvents(w http.ResponseWriter, r *http.Request, c score.PropRequest, read bool) {
	ctx := r.Context()
	if read {
		out, err := s.scoreService.PropEvents(ctx, c, true, nil)
		if err != nil {
			s.propError(w, r, err)
			return
		}
		writeJSON(w, 200, out)
		return
	}
	account, _ := authenticatedUserFromContext(ctx)
	uid := account.ID
	db := s.authService.MiniAdmin()
	if db == nil {
		rewardError(w, nil)
		return
	}
	cat, err := db.PropCatalog(ctx, uid)
	if err != nil {
		rewardError(w, err)
		return
	}
	c.Cooldown, c.Window, c.Burst = cat.Limits.Cooldown, cat.Limits.Window, cat.Limits.Burst
	out, err := s.scoreService.PropEvents(ctx, c, false, nil)
	if err != nil {
		s.propError(w, r, err)
		return
	}
	var cost int
	var separate bool
	if !out.Replay {
		order := miniadmin.PropOrder{ID: c.ID, Request: c.Request, Expected: c.Price, Room: c.Game + ":" + c.Room}
		out, err = s.scoreService.PropEvents(ctx, c, false, func(tx *sql.Tx) error {
			// Free sticker replies still pass the room, price, rate and pairing checks.
			if c.ID == "heart" && c.ReplyTo > 0 {
				return nil
			}
			var e error
			cost, separate, e = db.ChargeForEvent(ctx, tx, uid, order)
			return e
		})
		if err != nil {
			if separate {
				refund, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
				defer cancel()
				if e := db.RefundPropUse(refund, uid, c.Request); e != nil {
					log.Printf("prop refund failed request=%q: %v", c.Request, e)
				}
			}
			s.propError(w, r, err)
			return
		}
	}
	if out.RoomVersion == 0 {
		out.Balance = cat.Balance - cost
		out.Charged = cost
		if uid != "" {
			if current, e := db.PropCatalog(ctx, uid); e == nil {
				out.Balance = current.Balance
			}
		}
	}
	for _, target := range out.Notify {
		if target == c.Actor && out.RoomVersion == 0 {
			continue
		}
		if c.Game == "holdem" {
			s.publishHoldem(c.Room, out.Version, []string{target}, out.Sequence)
			continue
		}
		s.realtimeHub.Publish(c.Game+":"+target, realtime.Event{Type: c.Game + ".updated", Data: map[string]any{"roomId": c.Room, "roomVersion": out.Version, "sequence": out.Sequence}})
	}
	writeJSON(w, 200, out)
}
