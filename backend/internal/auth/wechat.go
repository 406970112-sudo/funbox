package auth

import (
	"context"
	"errors"
	"log"
	"strings"

	"my-first-expo-app/backend/internal/user"
	"my-first-expo-app/backend/internal/wechatminiprogram"
)

var (
	ErrWeChatUnavailable = errors.New("wechat login unavailable")
	ErrWeChatCodeInvalid = errors.New("wechat login code invalid")
	ErrWeChatBusy        = errors.New("wechat login rate limited")
)

func (s *Service) WeChatPayments() *wechatminiprogram.Client {
	return s.WeChatClient()
}

func (s *Service) WeChatClient() *wechatminiprogram.Client {
	if s == nil {
		return nil
	}
	c, _ := s.weChatClient.(*wechatminiprogram.Client)
	return c
}

type WeChatLoginClient interface {
	Code2Session(context.Context, string) (wechatminiprogram.Identity, error)
}
type weChatStore interface {
	FindOrCreateWeChatWithStatus(context.Context, string, string, string) (user.User, bool, error)
	BindWeChat(context.Context, string, string, string, string) (user.User, error)
}

func (s *Service) weChatIdentity(ctx context.Context, code string) (wechatminiprogram.Identity, error) {
	code = strings.TrimSpace(code)
	if code == "" || len(code) > 512 {
		return wechatminiprogram.Identity{}, ErrWeChatCodeInvalid
	}
	if s.weChatClient == nil {
		log.Print("wechat code exchange unavailable: reason=client_disabled")
		return wechatminiprogram.Identity{}, ErrWeChatUnavailable
	}
	identity, err := s.weChatClient.Code2Session(ctx, code)
	if err != nil {
		var apiErr *wechatminiprogram.APIError
		if errors.As(err, &apiErr) {
			switch apiErr.Code {
			case 40029, 40163, 40226:
				return identity, ErrWeChatCodeInvalid
			case 45011:
				return identity, ErrWeChatBusy
			}
			log.Printf("wechat code exchange failed: reason=upstream_api_error code=%d", apiErr.Code)
		}
		return wechatminiprogram.Identity{}, ErrWeChatUnavailable
	}
	if identity.AppID == "" || identity.OpenID == "" {
		return wechatminiprogram.Identity{}, ErrWeChatUnavailable
	}
	return identity, nil
}

func (s *Service) LoginWeChat(ctx context.Context, code string) (Session, error) {
	identity, err := s.weChatIdentity(ctx, code)
	if err != nil {
		return Session{}, err
	}
	store, ok := s.store.(weChatStore)
	if !ok {
		return Session{}, ErrWeChatUnavailable
	}
	account, created, err := store.FindOrCreateWeChatWithStatus(ctx, identity.AppID, identity.OpenID, identity.UnionID)
	if err != nil {
		return Session{}, err
	}
	session, err := s.sessionForUser(account)
	session.Registered = created
	return session, err
}

func (s *Service) BindWeChat(ctx context.Context, userID, code string) (user.User, error) {
	identity, err := s.weChatIdentity(ctx, code)
	if err != nil {
		return user.User{}, err
	}
	store, ok := s.store.(weChatStore)
	if !ok {
		return user.User{}, ErrWeChatUnavailable
	}
	return store.BindWeChat(ctx, userID, identity.AppID, identity.OpenID, identity.UnionID)
}
