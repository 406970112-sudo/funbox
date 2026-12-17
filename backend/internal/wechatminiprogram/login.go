package wechatminiprogram

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
)

// sessionKey never leaves the WeChat client package.
type Identity struct {
	AppID, OpenID, UnionID string
	sessionKey             string
}

func (c *Client) Code2Session(ctx context.Context, code string) (Identity, error) {
	identity, err := c.exchangeCode(ctx, code)
	identity.sessionKey = ""
	return identity, err
}

func (c *Client) exchangeCode(ctx context.Context, code string) (Identity, error) {
	code = strings.TrimSpace(code)
	if code == "" || len(code) > 512 {
		return Identity{}, errors.New("invalid wechat login code")
	}
	query := url.Values{"appid": {c.cfg.AppID}, "secret": {c.cfg.AppSecret}, "js_code": {code}, "grant_type": {"authorization_code"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.cfg.BaseURL+"/sns/jscode2session?"+query.Encode(), nil)
	if err != nil {
		return Identity{}, errors.New("create wechat login request failed")
	}
	// Never propagate transport errors: their URL can contain AppSecret and code.
	resp, err := c.httpClient.Do(req)
	if err != nil {
		if !errors.Is(err, context.Canceled) {
			var networkError net.Error
			log.Printf("wechat code exchange failed: reason=transport_error timeout=%t", errors.As(err, &networkError) && networkError.Timeout())
		}
		return Identity{}, errors.New("wechat login request failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		log.Printf("wechat code exchange failed: reason=upstream_http_error status=%d", resp.StatusCode)
		return Identity{}, errors.New("wechat login service unavailable")
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, defaultResponseLimit+1))
	if err != nil || len(body) > defaultResponseLimit {
		log.Print("wechat code exchange failed: reason=read_response")
		return Identity{}, errors.New("read wechat login response failed")
	}
	var result struct {
		SessionKey string `json:"session_key"`
		OpenID     string `json:"openid"`
		UnionID    string `json:"unionid"`
		ErrCode    int    `json:"errcode"`
	}
	if json.Unmarshal(body, &result) != nil {
		log.Print("wechat code exchange failed: reason=invalid_response")
		return Identity{}, errors.New("invalid wechat login response")
	}
	if result.ErrCode != 0 {
		return Identity{}, &APIError{Code: result.ErrCode, Message: "wechat login exchange rejected"}
	}
	if strings.TrimSpace(result.OpenID) == "" {
		log.Print("wechat code exchange failed: reason=missing_identity")
		return Identity{}, errors.New("wechat login identity missing")
	}
	return Identity{AppID: c.cfg.AppID, OpenID: result.OpenID, UnionID: result.UnionID, sessionKey: result.SessionKey}, nil
}
