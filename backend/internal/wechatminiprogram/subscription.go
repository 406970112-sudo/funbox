package wechatminiprogram

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
)

var (
	ErrSubscriptionUnavailable = errors.New("wechat subscription temporarily unavailable")
	ErrSubscriptionRevoked     = errors.New("wechat subscription refused or exhausted")
	ErrSubscriptionUnknown     = errors.New("wechat subscription delivery unconfirmed")
)

// SendSubscription reuses the mini-program's stable access token. Never return
// transport errors, which may contain the token, or messages containing user data.
func (c *Client) SendSubscription(ctx context.Context, openID, templateID, page string, fields map[string]string) error {
	state := "formal"
	switch c.cfg.EnvVersion {
	case "trial":
		state = "trial"
	case "develop":
		state = "developer"
	}
	data := make(map[string]map[string]string, len(fields))
	for name, value := range fields {
		data[name] = map[string]string{"value": value}
	}
	payload := map[string]any{
		"touser": openID, "template_id": templateID, "page": page,
		"miniprogram_state": state, "lang": "zh_CN", "data": data,
	}
	for attempt := 0; attempt < 2; attempt++ {
		token, err := c.getAccessToken(ctx, attempt > 0)
		if err != nil {
			return ErrSubscriptionUnavailable
		}
		body, _, status, err := c.postJSON(ctx, "/cgi-bin/message/subscribe/send?access_token="+url.QueryEscape(token), payload)
		var reply struct {
			Code *int `json:"errcode"`
		}
		if err != nil || status < http.StatusOK || status >= http.StatusMultipleChoices ||
			json.Unmarshal(body, &reply) != nil || reply.Code == nil {
			// A request timeout does not tell us whether WeChat accepted it.
			return ErrSubscriptionUnknown
		}
		code := *reply.Code
		if isAccessTokenError(code) {
			continue
		}
		switch code {
		case 0:
			return nil
		case -1:
			return ErrSubscriptionUnavailable
		case 43101, 40003: // Subscription refused/exhausted, or no valid recipient.
			return ErrSubscriptionRevoked
		default:
			return &APIError{Code: code, Message: "subscription rejected"}
		}
	}
	return ErrSubscriptionUnavailable
}
