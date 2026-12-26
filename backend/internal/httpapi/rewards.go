package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/wechatminiprogram"
)

const rewardsPath = "/api/v1/miniprogram/points"

func registerRewards(mux *http.ServeMux, s *Server) {
	for _, path := range []string{"/share/code", "/share/accept"} {
		mux.HandleFunc("POST "+rewardsPath+path, s.withAuth(s.withRateLimitedAPIPipeline("mini-points", s.shareRewards)))
	}
	for _, path := range []string{"/ad/start", "/ad/claim"} {
		mux.HandleFunc("POST "+rewardsPath+path, s.withAuth(s.withRateLimitedAPIPipeline("mini-rewarded-ad", s.rewards)))
	}
	mux.HandleFunc("POST "+rewardsPath+"/add-guide", s.withAuth(s.withRateLimitedAPIPipeline("mini-points", s.observeAddGuide)))
	mux.HandleFunc("POST "+rewardsPath+"/tasks/claim", s.withAuth(s.withRateLimitedAPIPipeline("mini-task-claim", s.rewards)))
	for _, pattern := range []string{"GET " + rewardsPath, "POST " + rewardsPath + "/sign", "POST " + rewardsPath + "/redeem", "POST " + rewardsPath + "/pay/order", "POST " + rewardsPath + "/pay/query"} {
		mux.HandleFunc(pattern, s.withAuth(s.withRateLimitedAPIPipeline("mini-points", s.rewards)))
	}
	mux.HandleFunc("GET "+rewardsPath+"/pay/notify", s.paymentPush)
	mux.HandleFunc("POST "+rewardsPath+"/pay/notify", s.paymentPush)
}

func (s *Server) observeAddGuide(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	var in struct {
		Placement string `json:"placement"`
		Added     *bool  `json:"added"`
		Game      string `json:"game"`
		RoomID    string `json:"roomId"`
		Code      string `json:"code"`
	}
	if err := decodeJSONBody(r, &in); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	match := in.Game != "" || in.RoomID != "" || in.Code != ""
	if in.Added == nil || (in.Placement != "home" && in.Placement != "points") || match && in.Placement != "points" {
		writeJSON(w, 400, map[string]string{"error": "invalid_add_guide"})
		return
	}
	db := s.authService.MiniAdmin()
	if db == nil || match && s.scoreService == nil {
		rewardError(w, nil)
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	// withAuth has already authenticated this bearer. Never persist the token.
	session := sha256.Sum256([]byte(strings.Fields(r.Header.Get("Authorization"))[1]))
	var result score.MatchGuideResult
	var err error
	if match {
		result, err = s.scoreService.ObserveMatchAddGuide(r.Context(), account.ID, account.Role, session, *in.Added, in.Game, in.RoomID, in.Code)
	} else {
		result.AddGuideResult, err = db.ObserveAddGuide(r.Context(), account.ID, account.Role, in.Placement, session, *in.Added, time.Now())
	}
	if errors.Is(err, score.ErrInvalidInput) {
		writeJSON(w, 400, map[string]string{"error": "invalid_add_guide"})
		return
	}
	if errors.Is(err, miniadmin.ErrGuideClosed) {
		writeJSON(w, 403, map[string]string{"error": "mini_feature_restricted"})
		return
	}
	if err != nil {
		rewardError(w, err)
		return
	}
	if result.NotifyVersion > 0 && in.Game == "holdem" {
		s.battleVoice.revokeHoldem(in.RoomID, result.MediaReset, nil)
		s.publishHoldem(in.RoomID, result.NotifyVersion, result.Notify, 0)
	} else if result.NotifyVersion > 0 {
		for _, target := range result.Notify {
			s.realtimeHub.Publish("battle:"+target, realtime.Event{Type: "battle.updated", Data: map[string]any{"roomId": in.Code, "roomVersion": result.NotifyVersion}})
		}
	}
	writeJSON(w, 200, result)
}

func rewardError(w http.ResponseWriter, err error) {
	status, detail := http.StatusServiceUnavailable, "暂时无法处理，请稍后再试"
	switch {
	case errors.Is(err, miniadmin.ErrThemeDisabled):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "theme_disabled", "detail": "该主题已下架"})
		return
	case errors.Is(err, miniadmin.ErrThemePrice):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "theme_price_changed", "detail": "主题价格已更新，请重新确认"})
		return
	case errors.Is(err, miniadmin.ErrAdUnavailable), errors.Is(err, miniadmin.ErrAdLimit), errors.Is(err, miniadmin.ErrAdTicket):
		status, detail = http.StatusConflict, err.Error()
	case errors.Is(err, miniadmin.ErrInvalidTask):
		status, detail = http.StatusBadRequest, err.Error()
	case errors.Is(err, miniadmin.ErrStaleTask), errors.Is(err, miniadmin.ErrTaskLocked):
		status, detail = http.StatusConflict, err.Error()
	case errors.Is(err, miniadmin.ErrOwned), errors.Is(err, miniadmin.ErrPending), errors.Is(err, miniadmin.ErrInsufficient), errors.Is(err, miniadmin.ErrBinding):
		status, detail = http.StatusConflict, err.Error()
	case errors.Is(err, miniadmin.ErrThemeInvalid), errors.Is(err, miniadmin.ErrPayment), errors.Is(err, sql.ErrNoRows):
		status, detail = http.StatusBadRequest, "请检查主题或订单"
	case errors.Is(err, wechatminiprogram.ErrPayUnavailable):
		detail = err.Error()
	}
	writeJSON(w, status, map[string]string{"error": "rewards_error", "detail": detail})
}
func (s *Server) rewards(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	db := s.authService.MiniAdmin()
	if db == nil {
		rewardError(w, nil)
		return
	}
	user, _ := authenticatedUserFromContext(r.Context())
	uid, ctx, now := user.ID, r.Context(), time.Now()
	client, _, _ := s.authService.WeChatPayments().PaymentSnapshot(ctx, db) // Points remain available if payment settings cannot be read.
	var in struct {
		Theme         string `json:"theme"`
		ExpectedPrice *int   `json:"expectedPrice"`
		Code          string `json:"code"`
		ID            string `json:"outTradeNo"`
	}
	var err error
	var taskReward, adReward int
	if r.URL.Path == rewardsPath+"/ad/start" || r.URL.Path == rewardsPath+"/ad/claim" {
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		session := sha256.Sum256([]byte(strings.Fields(r.Header.Get("Authorization"))[1]))
		if r.URL.Path == rewardsPath+"/ad/start" {
			var start struct {
				Revision int `json:"revision"`
			}
			if err = decodeJSONBody(r, &start); err != nil {
				writeRequestBodyError(w, err)
				return
			}
			ticket, err := db.StartAd(ctx, uid, user.Role, session, start.Revision, now)
			if err != nil {
				rewardError(w, err)
				return
			}
			writeJSON(w, 200, map[string]string{"ticket": ticket})
			return
		}
		var claim struct {
			Ticket string `json:"ticket"`
		}
		if err = decodeJSONBody(r, &claim); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		adReward, err = db.ClaimAd(ctx, uid, user.Role, session, claim.Ticket, now)
	} else if r.URL.Path == rewardsPath+"/tasks/claim" {
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		var claim struct {
			Day string   `json:"day"`
			IDs []string `json:"ids"`
		}
		if err = decodeJSONBody(r, &claim); err != nil {
			writeRequestBodyError(w, err)
			return
		}
		taskReward, err = db.ClaimTasks(ctx, uid, claim.Day, claim.IDs, now)
	} else if r.Method == "POST" && r.URL.Path != rewardsPath+"/sign" {
		if err = decodeJSONBody(r, &in); err != nil {
			writeRequestBodyError(w, err)
			return
		}
	}
	var signReward int
	switch r.URL.Path {
	case rewardsPath + "/sign":
		signReward, err = db.Sign(ctx, uid, now)
	case rewardsPath + "/redeem":
		err = db.RedeemTheme(ctx, uid, in.Theme, in.ExpectedPrice, now)
	case rewardsPath + "/pay/order":
		// Skip WeChat code exchange for a stale storefront. CreateThemeOrder
		// checks the listing again inside its write transaction.
		if _, fen := miniadmin.ThemePrice(in.Theme); fen > 0 {
			cfg, err := db.ThemeCatalog(ctx)
			if err != nil {
				rewardError(w, err)
				return
			}
			price, err := cfg.ListedPrice(in.Theme)
			if err != nil {
				rewardError(w, err)
				return
			}
			if price == 0 {
				rewardError(w, miniadmin.ErrThemePrice)
				return
			}
		}
		id, pay, err := client.NewPayment(ctx, db, uid, in.Theme, in.Code)
		if err != nil {
			rewardError(w, err)
			return
		}
		writeJSON(w, 200, map[string]any{"outTradeNo": id, "payData": pay})
		return
	case rewardsPath + "/pay/query":
		order, err := db.ThemeOrder(ctx, uid, in.ID)
		if err != nil {
			rewardError(w, err)
			return
		}
		if order.State == "pending" {
			_ = client.CheckOrder(ctx, db, order)
			order, err = db.ThemeOrder(ctx, uid, in.ID)
			if err != nil {
				rewardError(w, err)
				return
			}
		}
		if order.State == "ack_pending" {
			order.State = "delivered"
		}
		writeJSON(w, 200, map[string]any{"status": order.State})
		return
	}
	if err != nil {
		rewardError(w, err)
		return
	}
	wallet, err := db.WalletForRole(ctx, uid, user.Role, now)
	if err != nil {
		rewardError(w, err)
		return
	}
	catalog, err := db.ThemeCatalog(ctx)
	if err != nil {
		rewardError(w, err)
		return
	}
	cash := []string{}
	products := client.Products()
	for _, item := range catalog.Items {
		if item.Enabled && item.Price > 0 && products[item.ID] != "" {
			cash = append(cash, item.ID)
		}
	}
	response := map[string]any{"wallet": wallet, "cashThemes": cash, "themeCatalog": catalog}
	if r.URL.Path == rewardsPath+"/sign" {
		response["signReward"] = signReward
	} else if r.URL.Path == rewardsPath+"/tasks/claim" {
		response["taskReward"] = taskReward
	} else if r.URL.Path == rewardsPath+"/ad/claim" {
		response["adReward"] = adReward
	}
	writeJSON(w, 200, response)
}
func (s *Server) paymentPush(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	db := s.authService.MiniAdmin()
	c, record, err := s.authService.WeChatPayments().PaymentSnapshot(r.Context(), db)
	q := r.URL.Query()
	ts, nonce := q.Get("timestamp"), q.Get("nonce")
	if r.Method == "GET" {
		if err != nil || q.Get("echostr") == "" || !c.VerifyURL(q.Get("signature"), ts, nonce) {
			w.WriteHeader(403)
			return
		}
		if record.Revision > 0 && record.VerifiedAt == 0 {
			stamp, parseErr := strconv.ParseInt(ts, 10, 64)
			now := time.Now().Unix()
			if parseErr != nil || stamp < now-300 || stamp > now+300 || db.RecordPaymentVerification(r.Context(), record.Revision) != nil {
				w.WriteHeader(403)
				return
			}
		}
		io.WriteString(w, q.Get("echostr"))
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if db == nil || err != nil || c.ProcessPush(r.Context(), db, q.Get("msg_signature"), ts, nonce, raw) != nil {
		w.WriteHeader(400)
		return
	}
	// Secure message mode accepts literal success without an encrypted reply.
	io.WriteString(w, "success")
}

func (s *Server) handleMiniPayment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	db, client := s.authService.MiniAdmin(), s.authService.WeChatPayments()
	fail := func(status int, reason string) {
		writeJSON(w, status, map[string]string{"error": "xpay_config", "detail": reason})
	}
	if r.Method == http.MethodPut {
		var in wechatminiprogram.PaymentUpdate
		if decodeJSONBody(r, &in) != nil {
			fail(400, "配置格式错误，请刷新后重试")
			return
		}
		user, _ := authenticatedUserFromContext(ctx)
		err := client.SavePayment(ctx, db, user.ID, in)
		switch err {
		case nil:
		case miniadmin.ErrPaymentConflict:
			fail(409, "配置已变化，请刷新后重新编辑")
			return
		case miniadmin.ErrPermissionInvalid:
			fail(403, "支付管理权限已撤销")
			return
		case wechatminiprogram.ErrInvalidSetting, wechatminiprogram.ErrInvalidGoods, wechatminiprogram.ErrUnverified:
			fail(400, err.Error())
			return
		default:
			fail(503, "无法保存，请检查小程序登录配置和密钥存储")
			return
		}
	}
	status, err := client.PaymentStatus(ctx, db)
	if err != nil {
		fail(503, "请检查小程序登录配置和密钥存储")
		return
	}
	writeJSON(w, 200, status)
}

// Generate an unsaved pair. No endpoint returns previously stored secrets.
func (s *Server) generatePushSettings(w http.ResponseWriter, r *http.Request) {
	var raw [48]byte
	if _, err := rand.Read(raw[:]); err != nil {
		writeJSON(w, 503, map[string]string{"error": "xpay_config"})
		return
	}
	writeJSON(w, 200, map[string]string{"token": hex.EncodeToString(raw[:16]), "encodingAESKey": base64.RawStdEncoding.EncodeToString(raw[16:])})
}
