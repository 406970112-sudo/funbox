package wechatminiprogram

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"my-first-expo-app/backend/internal/miniadmin"
)

// Presets match the 18 developer-console products. They are never enabled by default.
type HolidayProduct struct {
	Theme  string `json:"theme"`
	Name   string `json:"name"`
	ID     string `json:"id"`
	Active bool   `json:"active"`
	Listed bool   `json:"listed"`
	Price  int    `json:"price"`
}

var holidayNames = [][2]string{
	{"new-year", "春节"}, {"new-years-day", "元旦"}, {"valentine", "情人节"}, {"lantern", "元宵节"},
	{"womens-day", "妇女节"}, {"arbor", "植树节"}, {"qingming", "清明节"}, {"labour", "劳动节"},
	{"mothers-day", "母亲节"}, {"children", "儿童节"}, {"dragon-boat", "端午节"}, {"qixi", "七夕节"},
	{"teachers-day", "教师节"}, {"mid-autumn", "中秋节"}, {"national-day", "国庆节"}, {"double-ninth", "重阳节"},
	{"halloween", "万圣节"}, {"christmas", "圣诞节"},
}

type PaymentStatus struct {
	AppID      string           `json:"appId"`
	OfferID    string           `json:"offerId"`
	Revision   int              `json:"revision"`
	Configured bool             `json:"configured"`
	VerifiedAt int64            `json:"verifiedAt"`
	UpdatedAt  int64            `json:"updatedAt"`
	Products   []HolidayProduct `json:"products"`
}
type PaymentUpdate struct {
	Revision         int       `json:"revision"`
	OfferID          string    `json:"offerId"`
	AppKey           string    `json:"appKey"`
	Token            string    `json:"token"`
	EncodingAESKey   string    `json:"encodingAESKey"`
	Enabled          *[]string `json:"enabled"`
	ConfirmPublished bool      `json:"confirmPublished"`
}

var (
	ErrInvalidSetting = errors.New("请核对 OfferID、现网 AppKey、Token 和 43 位 EncodingAESKey")
	ErrUnverified     = errors.New("请先保存凭据、完成微信地址验证，再确认所选道具已在微信发布")
	ErrInvalidGoods   = errors.New("仅支持当前节日道具，请重新选择")
	offerPattern      = regexp.MustCompile(`^[0-9]{1,20}$`)
	tokenPattern      = regexp.MustCompile(`^[A-Za-z0-9]{3,32}$`)
)

func (c *Client) storage(rev int) (cipher.AEAD, []byte, error) {
	block, err := aes.NewCipher(c.cfg.PaymentStorageKey)
	if err != nil {
		return nil, nil, ErrPayUnavailable
	}
	aead, err := cipher.NewGCM(block)
	return aead, []byte(fmt.Sprintf("funbox/xpay/v1/%s/%d", c.cfg.AppID, rev)), err
}

// Use a consistent configuration for the entire operation, sharing the access-token cache.
// A saved record takes precedence over legacy environment variables even when sales are off.
func (c *Client) PaymentSnapshot(ctx context.Context, db *miniadmin.Store) (*Client, miniadmin.PaymentRecord, error) {
	if c == nil || db == nil {
		return nil, miniadmin.PaymentRecord{}, ErrPayUnavailable
	}
	r, err := db.PaymentRecord(ctx)
	if err != nil {
		return nil, r, err
	}
	if r.Revision == 0 {
		return c, r, nil
	}
	aead, aad, err := c.storage(r.Revision)
	if err != nil || len(r.Sealed) < aead.NonceSize() {
		return nil, r, ErrPayUnavailable
	}
	n := aead.NonceSize()
	raw, err := aead.Open(nil, r.Sealed[:n], r.Sealed[n:], aad)
	var payment PaymentConfig
	if err != nil || json.Unmarshal(raw, &payment) != nil {
		return nil, r, ErrPayUnavailable
	}
	cfg := c.cfg
	cfg.Payment = payment
	return &Client{cfg: cfg, httpClient: c.httpClient, now: c.now, tokenSource: c}, r, nil
}

func (c *Client) PaymentStatus(ctx context.Context, db *miniadmin.Store) (PaymentStatus, error) {
	client, record, err := c.PaymentSnapshot(ctx, db)
	if err != nil || len(client.cfg.PaymentStorageKey) != 32 {
		return PaymentStatus{}, ErrPayUnavailable
	}
	status := PaymentStatus{AppID: c.cfg.AppID, OfferID: client.cfg.Payment.OfferID, Revision: record.Revision, Configured: client.Ready(), VerifiedAt: record.VerifiedAt, UpdatedAt: record.UpdatedAt}
	if status.OfferID == "" && c.cfg.AppID == "wx1c056466c78d8934" {
		status.OfferID = "1450774799"
	}
	catalog, err := db.ThemeCatalog(ctx)
	if err != nil {
		return PaymentStatus{}, err
	}
	active := client.Products()
	for _, pair := range holidayNames {
		id := active[pair[0]]
		on := id != ""
		if !on {
			id = "fb_" + strings.ReplaceAll(pair[0], "-", "_")
		}
		price, listingErr := catalog.ListedPrice(pair[0])
		status.Products = append(status.Products, HolidayProduct{
			Theme: pair[0], Name: pair[1], ID: id, Active: on, Listed: listingErr == nil, Price: price,
		})
	}
	return status, nil
}

func (c *Client) SavePayment(ctx context.Context, db *miniadmin.Store, uid string, in PaymentUpdate) error {
	client, r, err := c.PaymentSnapshot(ctx, db)
	if err != nil {
		return err
	}
	if in.Revision != r.Revision {
		return miniadmin.ErrPaymentConflict
	}
	if in.Enabled == nil {
		return ErrInvalidGoods
	}
	old := client.cfg.Payment
	p := old
	p.OfferID = strings.TrimSpace(in.OfferID)
	if in.AppKey != "" {
		p.AppKey = strings.TrimSpace(in.AppKey)
	}
	if in.Token != "" {
		p.Token = strings.TrimSpace(in.Token)
	}
	if in.EncodingAESKey != "" {
		p.EncodingAESKey = strings.TrimSpace(in.EncodingAESKey)
	}
	if !offerPattern.MatchString(p.OfferID) || !tokenPattern.MatchString(p.Token) || len(p.EncodingAESKey) != 43 || p.pushKey() == nil ||
		len(p.AppKey) < 8 || len(p.AppKey) > 256 || strings.ContainsAny(p.AppKey, " \r\n\t") || p.AppKey == p.Token || p.AppKey == p.EncodingAESKey || p.AppKey == c.cfg.AppSecret {
		return ErrInvalidSetting
	}
	if c.cfg.AppID == "wx1c056466c78d8934" && p.OfferID != "1450774799" {
		return ErrInvalidSetting
	}
	changed := p != old
	reset := old.Token != p.Token || old.EncodingAESKey != p.EncodingAESKey
	existing := client.Products()
	selected := map[string]string{}
	for _, theme := range *in.Enabled {
		_, fen := miniadmin.ThemePrice(theme)
		if fen != 10 || selected[theme] != "" || !slices.ContainsFunc(holidayNames, func(holiday [2]string) bool { return holiday[0] == theme }) {
			return ErrInvalidGoods
		}
		id := existing[theme]
		if id == "" {
			id = "fb_" + strings.ReplaceAll(theme, "-", "_")
		}
		selected[theme] = id
	}
	if len(selected) > 0 && (changed || r.VerifiedAt == 0 || !in.ConfirmPublished) {
		return ErrUnverified
	}
	ids, _ := json.Marshal(selected)
	p.Products = string(ids)
	raw, err := json.Marshal(p)
	if err != nil {
		return err
	}
	aead, aad, err := c.storage(r.Revision + 1)
	if err != nil {
		return err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return err
	}
	sealed := aead.Seal(nonce, nonce, raw, aad)
	return db.SavePaymentRecord(ctx, uid, r.Revision, sealed, changed, reset, len(selected))
}
