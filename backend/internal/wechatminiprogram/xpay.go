package wechatminiprogram

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"my-first-expo-app/backend/internal/miniadmin"
)

type PaymentConfig struct {
	OfferID, AppKey, Token, EncodingAESKey, Products string
}
type PayData struct {
	SignData  string `json:"signData"`
	Mode      string `json:"mode"`
	PaySig    string `json:"paySig"`
	Signature string `json:"signature"`
}

var ErrPayUnavailable = errors.New("微信支付暂不可用")

func (c *Client) Ready() bool {
	if c == nil {
		return false
	}
	p := c.cfg.Payment
	return p.OfferID != "" && p.AppKey != "" && p.pushKey() != nil
}

// Only products explicitly published in the official console may be sold.
func (c *Client) Products() map[string]string {
	if !c.Ready() {
		return nil
	}
	var m map[string]string
	if json.Unmarshal([]byte(c.cfg.Payment.Products), &m) != nil {
		return nil
	}
	seen := map[string]bool{}
	for theme, id := range m {
		_, fen := miniadmin.ThemePrice(theme)
		if fen == 0 || strings.TrimSpace(id) == "" || seen[id] {
			return nil
		}
		seen[id] = true
	}
	return m
}
func mac(key, body string) string {
	h := hmac.New(sha256.New, []byte(key))
	h.Write([]byte(body))
	return hex.EncodeToString(h.Sum(nil))
}
func paySig(key, path, body string) string { return mac(key, path+"&"+body) }
func (c *Client) NewPayment(ctx context.Context, db *miniadmin.Store, uid, theme, code string) (string, PayData, error) {
	product := c.Products()[theme]
	_, fen := miniadmin.ThemePrice(theme)
	if product == "" || fen == 0 {
		return "", PayData{}, ErrPayUnavailable
	}
	identity, err := c.exchangeCode(ctx, code)
	if err != nil || identity.sessionKey == "" {
		return "", PayData{}, ErrPayUnavailable
	}
	id := strings.ReplaceAll(uuid.NewString(), "-", "")
	order := miniadmin.ThemeOrder{ID: id, User: uid, Theme: theme, OpenID: identity.OpenID, Product: product, Fen: fen}
	raw, err := json.Marshal(map[string]any{"offerId": c.cfg.Payment.OfferID, "buyQuantity": 1, "env": 0, "currencyType": "CNY", "productId": product, "goodsPrice": fen, "outTradeNo": id, "attach": theme})
	if err != nil {
		return "", PayData{}, err
	}
	if err = db.CreateThemeOrder(ctx, c.cfg.AppID, order, c.now()); err != nil {
		return "", PayData{}, err
	}
	body := string(raw)
	return id, PayData{Mode: "short_series_goods", SignData: body, PaySig: paySig(c.cfg.Payment.AppKey, "requestVirtualPayment", body), Signature: mac(identity.sessionKey, body)}, nil
}

type queryResponse struct {
	Code  int `json:"errcode"`
	Order struct {
		ID     string `json:"order_id"`
		WXID   string `json:"wx_order_id"`
		Status int    `json:"status"`
		Fee    int    `json:"order_fee"`
		Paid   int    `json:"paid_fee"`
		Type   int    `json:"order_type"`
		Env    int    `json:"env_type"`
	} `json:"order"`
}

func (c *Client) xpay(ctx context.Context, path string, body map[string]any) (queryResponse, error) {
	var result queryResponse
	raw, err := json.Marshal(body)
	if err != nil {
		return result, err
	}
	for retry := 0; retry < 2; retry++ {
		token, err := c.getAccessToken(ctx, retry == 1)
		if err != nil {
			return result, ErrPayUnavailable
		}
		query := url.Values{"access_token": {token}, "pay_sig": {paySig(c.cfg.Payment.AppKey, path, string(raw))}}
		data, _, status, err := c.postJSON(ctx, path+"?"+query.Encode(), json.RawMessage(raw))
		if err != nil || status != 200 {
			return result, ErrPayUnavailable
		}
		if len(data) == 0 && path == "/xpay/notify_provide_goods" {
			return result, nil
		}
		result = queryResponse{}
		if json.Unmarshal(data, &result) != nil {
			return result, ErrPayUnavailable
		}
		if result.Code == 0 {
			return result, nil
		}
		if !isAccessTokenError(result.Code) {
			break
		}
	}
	return result, ErrPayUnavailable
}
func (c *Client) CheckOrder(ctx context.Context, db *miniadmin.Store, o miniadmin.ThemeOrder) error {
	if !c.Ready() {
		return ErrPayUnavailable
	}
	if o.State == "pending" {
		r, err := c.xpay(ctx, "/xpay/query_order", map[string]any{"openid": o.OpenID, "env": 0, "order_id": o.ID})
		if err != nil {
			return err
		}
		a := r.Order
		if a.ID != o.ID || a.Type != 0 || a.Env == 2 {
			return miniadmin.ErrPayment
		}
		if a.Status != 2 && a.Status != 4 {
			return db.Checked(ctx, o.ID, a.Status == 6)
		}
		if a.Paid != o.Fen || a.Fee != o.Fen {
			return miniadmin.ErrPayment
		}
		if err = db.Deliver(ctx, o.ID, a.WXID, o.OpenID, o.Product, a.Paid, a.Status == 2); err != nil {
			return err
		}
		if a.Status == 4 {
			return nil
		}
	} else if o.State != "ack_pending" {
		return nil
	}
	if _, err := c.xpay(ctx, "/xpay/notify_provide_goods", map[string]any{"env": 0, "order_id": o.ID}); err != nil {
		return err
	}
	return db.Acknowledge(ctx, o.ID)
}
func (c *Client) Reconcile(ctx context.Context, db *miniadmin.Store) {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		client, _, loadErr := c.PaymentSnapshot(ctx, db)
		if loadErr != nil {
			log.Print("xpay: settings unavailable")
		}
		if client.Ready() {
			orders, err := db.PendingOrders(ctx, c.now())
			if err != nil {
				log.Print("xpay: pending orders unavailable")
			}
			for _, o := range orders {
				if ctx.Err() != nil {
					return
				}
				if err := client.CheckOrder(ctx, db, o); err != nil {
					_ = db.Checked(ctx, o.ID, false)
					log.Printf("xpay: retry order %s on next reconciliation", o.ID)
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
