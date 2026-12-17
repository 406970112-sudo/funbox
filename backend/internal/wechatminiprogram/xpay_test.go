package wechatminiprogram

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha1"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"
	"my-first-expo-app/backend/internal/miniadmin"
)

func TestWeChatPublishedExamples(t *testing.T) {
	// WeChat virtual-payment signature examples and message-push URL verification.
	body := `{"openid": "xxx", "user_ip": "127.0.0.1", "env": 0}`
	if paySig("12345", "/xpay/query_user_balance", body) != "c37809f27c6d7fd1837ad2500a04512b66b34fd793a39a385fade56dca89a4b5" {
		t.Fatal("paySig")
	}
	if mac("9hAb/NEYUlkaMBEsmFgzig==", body) != "089d9e8dc5d308977360c4b79ec600a93d736802802a807d634192328032f6c7" {
		t.Fatal("signature")
	}
	if !pushSignature("f464b24fc39322e44b38aa78f5edd27bd1441696", "AAAAA", "1714036504", "1514711492") {
		t.Fatal("push")
	}
}
func encryptedEvent(p PaymentConfig, appid, event string) (string, []byte) {
	key := p.pushKey()
	block, _ := aes.NewCipher(key)
	data := make([]byte, 20)
	binary.BigEndian.PutUint32(data[16:], uint32(len(event)))
	data = append(data, []byte(event+appid)...)
	n := 32 - len(data)%32
	data = append(data, bytes.Repeat([]byte{byte(n)}, n)...)
	cipher.NewCBCEncrypter(block, key[:16]).CryptBlocks(data, data)
	encrypted := base64.StdEncoding.EncodeToString(data)
	parts := []string{p.Token, "123", "456", encrypted}
	sort.Strings(parts)
	return fmt.Sprintf("%x", sha1.Sum([]byte(strings.Join(parts, "")))), []byte("<xml><Encrypt><![CDATA[" + encrypted + "]]></Encrypt></xml>")
}
func TestVirtualPayLifecycle(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('u');
 CREATE TABLE wechat_identities(appid TEXT,openid TEXT,user_id TEXT);
 INSERT INTO wechat_identities VALUES('app','open','u');`)
	if err != nil {
		t.Fatal(err)
	}
	store, err := miniadmin.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	cfg := PaymentConfig{"offer", "key", "token", base64.RawStdEncoding.EncodeToString(make([]byte, 32)), `{"qixi":"p1","children":"p2"}`}
	ack := make(chan bool, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/sns/jscode2session" {
			io.WriteString(w, `{"openid":"open","session_key":"session"}`)
			return
		}
		if r.URL.Path == "/cgi-bin/stable_token" {
			io.WriteString(w, `{"access_token":"token","expires_in":7200}`)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		if r.URL.Query().Get("access_token") != "token" || r.URL.Query().Get("pay_sig") != paySig("key", r.URL.Path, string(raw)) {
			t.Error("invalid outbound signature")
		}
		if r.URL.Path == "/xpay/notify_provide_goods" {
			ack <- true
			io.WriteString(w, `{"errcode":0}`)
			return
		}
		var in map[string]any
		json.Unmarshal(raw, &in)
		if r.URL.Path != "/xpay/query_order" || in["env"] != float64(0) || in["openid"] != "open" {
			t.Error("bad query")
		}
		fmt.Fprintf(w, `{"errcode":0,"order":{"status":2,"order_fee":10,"paid_fee":10,"order_id":"%s","wx_order_id":"wx2","env_type":1}}`, in["order_id"])
	}))
	defer srv.Close()
	c, err := NewClient(Config{AppID: "app", AppSecret: "test", Payment: cfg, Page: "page", BaseURL: srv.URL})
	if err != nil {
		t.Fatal(err)
	}
	create := func(uid, id string) error { _, _, err := c.NewPayment(ctx, store, uid, id, "test-code"); return err }
	if create("other", "qixi") != miniadmin.ErrBinding || create("u", "role-tanjiro") == nil {
		t.Fatal("accepted wrong account or role")
	}
	id, pay, err := c.NewPayment(ctx, store, "u", "qixi", "test-code")
	if err != nil || len(id) != 32 || pay.Mode != "short_series_goods" || pay.Signature != mac("session", pay.SignData) || pay.PaySig != paySig("key", "requestVirtualPayment", pay.SignData) {
		t.Fatal(err)
	}
	var params map[string]any
	if json.Unmarshal([]byte(pay.SignData), &params) != nil || params["goodsPrice"] != float64(10) || params["outTradeNo"] != id || params["productId"] != "p1" || params["env"] != float64(0) {
		t.Fatal(params)
	}
	if create("u", "qixi") != miniadmin.ErrPending {
		t.Fatal("duplicate pending order")
	}
	if _, err = store.ThemeOrder(ctx, "other", id); err != sql.ErrNoRows {
		t.Fatal("cross-account order")
	}
	if err = store.Deliver(ctx, id, "wx1", "open", "p2", 10, false); err == nil {
		t.Fatal("wrong product accepted")
	}
	if err = store.Deliver(ctx, id, "wx1", "open", "p1", 1, false); err == nil {
		t.Fatal("wrong price accepted")
	}
	event := fmt.Sprintf(`<xml><Event>xpay_goods_deliver_notify</Event><OpenId>open</OpenId><OutTradeNo>%s</OutTradeNo><WeChatPayInfo><MchOrderNo>wx1</MchOrderNo></WeChatPayInfo><GoodsInfo><Quantity>1</Quantity><ActualPrice>10</ActualPrice><OrigPrice>10</OrigPrice><ProductId>p1</ProductId></GoodsInfo></xml>`, id)
	push := func(sig string, body []byte) error { return c.ProcessPush(ctx, store, sig, "123", "456", body) }
	demoSig, demoBody := encryptedEvent(cfg, "app", "<xml><Event>debug_demo</Event></xml>")
	if push(demoSig, demoBody) != nil || push("invalid", demoBody) == nil {
		t.Fatal("debug messages must be authenticated")
	}

	if push("invalid", []byte(event)) == nil || push(encryptedEvent(cfg, "other", event)) == nil {
		t.Fatal("accepted unsigned or misdirected notification")
	}
	sig, body := encryptedEvent(cfg, "app", event)
	if push("invalid", body) == nil {
		t.Fatal("accepted bad signature")
	}
	for i := 0; i < 2; i++ {
		if err = push(sig, body); err != nil {
			t.Fatal(err)
		}
	}
	if create("u", "qixi") != miniadmin.ErrOwned {
		t.Fatal("charged twice")
	}
	id2, _, err := c.NewPayment(ctx, store, "u", "children", "code2")
	if err != nil || id2 == id {
		t.Fatal(err)
	}
	if err = store.Deliver(ctx, id2, "wx1", "open", "p2", 10, false); err == nil {
		t.Fatal("reused platform order")
	}
	orders, err := store.PendingOrders(ctx, time.Now())
	if err != nil || len(orders) != 1 {
		t.Fatal(err, orders)
	}
	if err = c.CheckOrder(ctx, store, orders[0]); err != nil || len(ack) != 1 {
		t.Fatal("query failed", err)
	}
	w, err := store.Wallet(ctx, "u", time.Now())
	if err != nil || len(w.Owned) != 2 || w.Balance != 0 {
		t.Fatal(w, err)
	}
	refund := fmt.Sprintf(`<xml><Event>xpay_refund_notify</Event><RetCode>0</RetCode><MchOrderId>%s</MchOrderId><WxOrderId>wx1</WxOrderId><WxRefundId>refund1</WxRefundId><OpenId>open</OpenId><RefundFee>10</RefundFee></xml>`, id)
	for i := 0; i < 2; i++ {
		if err = push(encryptedEvent(cfg, "app", refund)); err != nil {
			t.Fatal(err)
		}
	}
	if err = push(sig, body); err != nil {
		t.Fatal(err)
	}
	ids, err := store.Owned(ctx, "u")
	if err != nil || len(ids) != 1 || ids[0] != "children" {
		t.Fatal(ids, err)
	}
}
