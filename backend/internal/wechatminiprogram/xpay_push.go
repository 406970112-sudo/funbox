package wechatminiprogram

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/xml"
	"sort"
	"strings"

	"my-first-expo-app/backend/internal/miniadmin"
)

func (p PaymentConfig) pushKey() []byte {
	key, err := base64.RawStdEncoding.DecodeString(p.EncodingAESKey)
	if err != nil || len(key) != 32 || p.Token == "" {
		return nil
	}
	return key
}

// SHA-1 here is required by WeChat's inbound message protocol, not the order API.
func pushSignature(signature string, parts ...string) bool {
	for _, part := range parts {
		if part == "" {
			return false
		}
	}
	sort.Strings(parts)
	sum := sha1.Sum([]byte(strings.Join(parts, "")))
	return hmac.Equal([]byte(signature), []byte(hex.EncodeToString(sum[:])))
}
func (c *Client) VerifyURL(sig, ts, nonce string) bool {
	return c != nil && c.cfg.Payment.pushKey() != nil && pushSignature(sig, c.cfg.Payment.Token, ts, nonce)
}
func (c *Client) decryptPush(sig, ts, nonce, encrypted string) []byte {
	p := c.cfg.Payment
	key := p.pushKey()
	if key == nil || !pushSignature(sig, p.Token, ts, nonce, encrypted) {
		return nil
	}
	data, err := base64.StdEncoding.DecodeString(encrypted)
	if err != nil || len(data) == 0 || len(data)%32 != 0 {
		return nil
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil
	}
	cipher.NewCBCDecrypter(block, key[:aes.BlockSize]).CryptBlocks(data, data)
	pad := int(data[len(data)-1])
	if pad < 1 || pad > 32 || len(data)-pad < 20 || !bytes.Equal(data[len(data)-pad:], bytes.Repeat([]byte{byte(pad)}, pad)) {
		return nil
	}
	data = data[:len(data)-pad]
	n := int(binary.BigEndian.Uint32(data[16:20]))
	if n < 1 || n > len(data)-20 || string(data[20+n:]) != c.cfg.AppID {
		return nil
	}
	return data[20 : 20+n]
}

type notification struct {
	Event, OpenId, OutTradeNo, WxOrderId, MchOrderId, WxRefundId string
	Env, RefundFee                                               int
	RetCode                                                      *int
	WeChatPayInfo                                                struct{ MchOrderNo string }
	GoodsInfo                                                    struct {
		ProductId, Attach                string
		Quantity, ActualPrice, OrigPrice int
	}
}

func (c *Client) ProcessPush(ctx context.Context, db *miniadmin.Store, sig, ts, nonce string, body []byte) error {
	var env struct{ Encrypt string }
	if c == nil || xml.Unmarshal(body, &env) != nil {
		return miniadmin.ErrPayment
	}
	raw := c.decryptPush(sig, ts, nonce, env.Encrypt)
	var msg notification
	if xml.Unmarshal(raw, &msg) != nil || msg.Env != 0 {
		return miniadmin.ErrPayment
	}
	switch msg.Event {
	case "debug_demo":
		// The WeChat console can send a signed XML test event without an order.
		return nil
	case "xpay_goods_deliver_notify":
		g := msg.GoodsInfo
		if g.Quantity != 1 || g.ActualPrice != 10 || g.OrigPrice != 10 {
			return miniadmin.ErrPayment
		}
		return db.Deliver(ctx, msg.OutTradeNo, msg.WeChatPayInfo.MchOrderNo, msg.OpenId, g.ProductId, g.ActualPrice, false)
	case "xpay_refund_notify":
		if msg.RetCode == nil {
			return miniadmin.ErrPayment
		}
		if *msg.RetCode != 0 {
			return nil
		}
		return db.Refund(ctx, msg.MchOrderId, msg.WxOrderId, msg.OpenId, msg.WxRefundId, msg.RefundFee)
	default:
		return miniadmin.ErrPayment
	}
}
