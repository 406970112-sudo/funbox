package httpapi

import (
	"database/sql"
	"errors"
	"io"
	"net/http"
	"time"

	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/wechatminiprogram"
)

const rewardsPath = "/api/v1/miniprogram/points"

func registerRewards(mux *http.ServeMux, s *Server) {
	for _, pattern := range []string{"GET " + rewardsPath, "POST " + rewardsPath + "/sign", "POST " + rewardsPath + "/redeem", "POST " + rewardsPath + "/pay/order", "POST " + rewardsPath + "/pay/query"} {
		mux.HandleFunc(pattern, s.withAuth(s.withRateLimitedAPIPipeline("mini-points", s.rewards)))
	}
	mux.HandleFunc("GET "+rewardsPath+"/pay/notify", s.paymentPush)
	mux.HandleFunc("POST "+rewardsPath+"/pay/notify", s.paymentPush)
}
func rewardError(w http.ResponseWriter, err error) {
	status, detail := http.StatusServiceUnavailable, "暂时无法处理，请稍后再试"
	switch {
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
	client := s.authService.WeChatPayments()
	var in struct {
		Theme string `json:"theme"`
		Code  string `json:"code"`
		ID    string `json:"outTradeNo"`
	}
	var err error
	if r.Method == "POST" && r.URL.Path != rewardsPath+"/sign" {
		if err = decodeJSONBody(r, &in); err != nil {
			writeRequestBodyError(w, err)
			return
		}
	}
	switch r.URL.Path {
	case rewardsPath + "/sign":
		err = db.Sign(ctx, uid, now)
	case rewardsPath + "/redeem":
		err = db.Redeem(ctx, uid, in.Theme, now)
	case rewardsPath + "/pay/order":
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
	wallet, err := db.Wallet(ctx, uid, now)
	if err != nil {
		rewardError(w, err)
		return
	}
	cash := []string{}
	for id := range client.Products() {
		cash = append(cash, id)
	}
	writeJSON(w, 200, map[string]any{"wallet": wallet, "cashThemes": cash})
}
func (s *Server) paymentPush(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	c, db := s.authService.WeChatPayments(), s.authService.MiniAdmin()
	q := r.URL.Query()
	ts, nonce := q.Get("timestamp"), q.Get("nonce")
	if r.Method == "GET" {
		if !c.VerifyURL(q.Get("signature"), ts, nonce) {
			w.WriteHeader(403)
			return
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
