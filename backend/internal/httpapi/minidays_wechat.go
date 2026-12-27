package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"

	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/minidays"
	"my-first-expo-app/backend/internal/wechatminiprogram"
)

type daysLeftTemplate struct {
	sub    minidays.Subscription
	fields map[string]string
}

type daysSubscriptionStatus struct {
	Available  bool   `json:"available"`
	TemplateID string `json:"templateId"`
	Mode       string `json:"mode"`
	Remaining  int    `json:"remaining"`
}

var (
	daysTemplateID    = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)
	daysTemplateField = regexp.MustCompile(`^(thing|date|time|number)[0-9]{1,3}$`)
)

func newDaysLeftTemplate(appID string, cfg config.DaysLeftTemplate) *daysLeftTemplate {
	if cfg.Mode == "" {
		cfg.Mode = "once"
	}
	if appID == "" || !daysTemplateID.MatchString(cfg.ID) || (cfg.Mode != "once" && cfg.Mode != "longterm") {
		return nil
	}
	t := &daysLeftTemplate{
		sub:    minidays.Subscription{AppID: appID, TemplateID: cfg.ID, Mode: cfg.Mode},
		fields: map[string]string{},
	}
	hasTitle, hasDate := false, false
	for _, item := range strings.Split(cfg.Fields, ",") {
		key, value, _ := strings.Cut(item, "=")
		key, value = strings.TrimSpace(key), strings.TrimSpace(value)
		if !daysTemplateField.MatchString(key) || t.fields[key] != "" {
			return nil
		}
		switch {
		case value == "title" && strings.HasPrefix(key, "thing"):
			hasTitle = true
		case value == "date" && strings.HasPrefix(key, "date"),
			value == "eventAt" && (strings.HasPrefix(key, "time") || strings.HasPrefix(key, "date")):
			hasDate = true
		case value == "remindAt" && (strings.HasPrefix(key, "time") || strings.HasPrefix(key, "date")),
			value == "days" && strings.HasPrefix(key, "number"),
			value == "summary" && strings.HasPrefix(key, "thing"):
			// Optional fields.
		default:
			return nil
		}
		t.fields[key] = value
	}
	if !hasTitle || !hasDate {
		return nil
	}
	return t
}

func (t *daysLeftTemplate) render(n minidays.Notice) map[string]string {
	title := []rune(strings.Join(strings.FieldsFunc(n.Title, func(r rune) bool {
		return unicode.IsControl(r) || unicode.IsSpace(r)
	}), " "))
	date, _ := time.Parse(time.DateOnly, n.Date)
	dayStr, clock, _ := strings.Cut(n.At, " ")
	day, _ := time.Parse(time.DateOnly, dayStr)
	days := int(date.Sub(day) / (24 * time.Hour))
	summary := "就在今天"
	if days > 0 {
		summary = fmt.Sprintf("还有%d天", days)
	}
	values := map[string]string{
		"title": string(title[:min(20, len(title))]), "date": n.Date, "eventAt": n.Date + " " + clock,
		"remindAt": n.At, "summary": summary, "days": fmt.Sprint(days),
	}
	fields := make(map[string]string, len(t.fields))
	for key, source := range t.fields {
		fields[key] = values[source]
	}
	return fields
}

func registerDaysLeftWechat(mux *http.ServeMux, s *Server) {
	wx := s.cfg.WeChatMiniProgram
	if wx.DaysLeft.ID != "" {
		if s.authService.WeChatClient() != nil {
			s.daysTemplate = newDaysLeftTemplate(wx.AppID, wx.DaysLeft)
		}
		if s.daysTemplate == nil {
			log.Print("days-left: WeChat subscription disabled, check client and template settings")
		}
	}
	mux.HandleFunc("POST /api/v1/miniprogram/days-left/subscription", s.withAuth(s.withAPIPipeline(s.handleDaysLeftSubscription)))
}

func (s *Server) daysLeftSubscription(ctx context.Context, userID string) (any, error) {
	status := daysSubscriptionStatus{Mode: "once"}
	t := s.daysTemplate
	if t == nil || s.miniDays == nil {
		return status, nil
	}
	remaining, bound, err := s.miniDays.SubscriptionStatus(ctx, userID, t.sub)
	if err == nil && bound {
		status = daysSubscriptionStatus{Available: true, TemplateID: t.sub.TemplateID, Mode: t.sub.Mode, Remaining: remaining}
	}
	return status, err
}

func (s *Server) handleDaysLeftSubscription(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !s.allowMiniDays(w, r) {
		return
	}
	t := s.daysTemplate
	if t == nil || s.miniDays == nil {
		writeJSON(w, 503, map[string]string{"error": "subscription_unavailable"})
		return
	}
	var input struct {
		TemplateID string `json:"templateId"`
		RequestID  string `json:"requestId"`
		Accepted   *bool  `json:"accepted"`
	}
	if err := decodeJSONBody(r, &input); err != nil {
		writeRequestBodyError(w, err)
		return
	}
	if input.Accepted == nil || input.TemplateID != t.sub.TemplateID {
		writeJSON(w, 400, map[string]string{"error": "subscription_invalid"})
		return
	}
	account, _ := authenticatedUserFromContext(r.Context())
	err := s.miniDays.RegisterSubscription(r.Context(), account.ID, t.sub, input.RequestID, *input.Accepted)
	if errors.Is(err, minidays.ErrInvalid) {
		writeJSON(w, 400, map[string]string{"error": "subscription_invalid"})
		return
	}
	if err == nil {
		if status, err := s.daysLeftSubscription(r.Context(), account.ID); err == nil {
			writeJSON(w, 200, status)
			return
		}
	}
	writeJSON(w, 500, map[string]string{"error": "subscription_failed"})
}

// The scheduler retries only errors returned by this function. A notification
// with an ambiguous delivery outcome must not be sent again.
func (s *Server) sendDaysLeftNotice(ctx context.Context, userID string, n minidays.Notice) error {
	t := s.daysTemplate
	if t == nil {
		return nil
	}
	admin := s.authService.MiniAdmin()
	if admin == nil {
		return nil
	}
	feature, err := admin.GetFeature(ctx, "days-left")
	if err != nil || !feature.Enabled || feature.Maintenance {
		return err
	}
	page := "packages/days-left/index?id=" + url.QueryEscape(n.RecordID)
	if !slices.Contains(feature.VisiblePlacements, "discover") {
		if !slices.Contains(feature.VisiblePlacements, "recent") {
			return nil
		}
		page += "&from=recent"
	}
	reservation, err := s.miniDays.ReserveSubscription(ctx, userID, t.sub)
	if err != nil || reservation.OpenID == "" {
		return err
	}
	err = s.authService.WeChatClient().SendSubscription(ctx, reservation.OpenID, t.sub.TemplateID, page, t.render(n))
	if err == nil {
		return nil
	}
	if errors.Is(err, wechatminiprogram.ErrSubscriptionUnknown) {
		log.Printf("days-left: %v", err)
		return nil
	}
	revoked := errors.Is(err, wechatminiprogram.ErrSubscriptionRevoked)
	// A token request can outlive the worker's context. Give the refund its
	// own short deadline so a known rejection doesn't consume a one-time grant.
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if releaseErr := s.miniDays.RejectSubscription(cleanup, reservation, revoked); releaseErr != nil {
		log.Print("days-left: failed to update WeChat subscription balance")
	}
	if errors.Is(err, wechatminiprogram.ErrSubscriptionUnavailable) {
		return err
	}
	if !revoked {
		log.Printf("days-left: %v", err)
	}
	return nil
}
