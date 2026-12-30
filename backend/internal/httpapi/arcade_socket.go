package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gorilla/websocket"
	"my-first-expo-app/backend/internal/miniadmin"
)

func arcadeSecret() (string, error) {
	var key [24]byte
	_, err := rand.Read(key[:])
	return base64.RawURLEncoding.EncodeToString(key[:]), err
}

func arcadeError(message string) any {
	return map[string]string{"type": "error", "message": message}
}

// Each socket has a single writer. Slow consumers cannot block either the hub
// or the other player, and reconnecting always gets a fresh queue.
type arcadePeer struct {
	out  chan any
	stop chan any
}

func (p *arcadePeer) finish(last any) {
	select {
	case p.stop <- last:
	default:
	}
}

func (p *arcadePeer) send(msg any) {
	select {
	case p.out <- msg:
	default:
		p.finish(arcadeError("网络拥堵，请重新连接"))
	}
}

func (p *arcadePeer) write(conn *websocket.Conn) {
	defer conn.Close()
	tick := time.NewTicker(20 * time.Second)
	defer tick.Stop()
	for {
		select {
		case last := <-p.stop:
			if last != nil {
				conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
				_ = conn.WriteJSON(last)
			}
			return
		case msg := <-p.out:
			conn.SetWriteDeadline(time.Now().Add(4 * time.Second))
			if conn.WriteJSON(msg) != nil {
				return
			}
		case <-tick.C:
			if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(4*time.Second)) != nil {
				return
			}
		}
	}
}

// Players may join the same room from different versions. Read all policies
// outside the hub lock and use each seat's runtime, including while reconnecting.
type arcadePolicies map[string]miniadmin.Feature

func (s *Server) arcadePolicies(ctx context.Context, feature string) (arcadePolicies, error) {
	versions := miniadmin.FeatureVersions()
	policies := make(arcadePolicies, len(versions))
	for _, v := range versions {
		f, err := s.authService.MiniAdmin().GetFeature(miniadmin.WithFeatureVersion(ctx, v), feature)
		if err != nil {
			return nil, err
		}
		policies[v] = f
	}
	return policies, nil
}

func (s *Server) arcadeUpgrader() websocket.Upgrader {
	return websocket.Upgrader{HandshakeTimeout: 5 * time.Second, CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" || s.originAllowed(origin) {
			return true
		}
		u, err := url.Parse(origin)
		return err == nil && (u.Scheme == "https" || u.Scheme == "http") && strings.EqualFold(u.Host, r.Host)
	}}
}
