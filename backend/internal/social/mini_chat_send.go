package social

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var chatMemeID = regexp.MustCompile("^(online-)?[a-f0-9]{64}$")
var chatGameInvite = regexp.MustCompile("^[-_A-Za-z0-9]{22}$")

// Use the same durable invitation, game type and signed-in actor as the native
// room. The in-memory zombie room is checked in the HTTP layer instead.
func (c *chatSession) validGame(m MiniChatInput, forward bool) error {
	switch m.From {
	case "home", "discover", "recent":
	default:
		return ErrMessageInvalid
	}
	if m.Game == "zombie" {
		if len(m.Invite) != 32 {
			return ErrMessageInvalid
		}
		return nil
	}
	if !chatGameInvite.MatchString(m.Invite) {
		return ErrMessageInvalid
	}
	var raw string
	var e error
	switch m.Game {
	case "gomoku", "xiangqi":
		e = c.row("SELECT CAST(state AS TEXT) FROM gomoku_rooms WHERE invitation=? AND expires_at>?", m.Invite, c.now).Scan(&raw)
	case "holdem":
		e = c.row("SELECT CAST(state AS TEXT) FROM holdem_rooms WHERE invitation=? AND expires_at>?", m.Invite, c.now).Scan(&raw)
	case "threeCard", "sichuan", "sangong":
		e = c.row("SELECT CAST(state AS TEXT) FROM battle_rooms WHERE invitation=? AND expires_at>?", m.Invite, c.now).Scan(&raw)
	default:
		return ErrMessageInvalid
	}
	if e != nil {
		return e
	}
	var room struct {
		Actors                []string
		Seats                 []int
		Phase                 string
		GameType              string
		Closed                bool
		Rules, Sangong, Final json.RawMessage
		People                map[string]struct {
			Actor   string
			Removed bool
		}
	}
	if e = json.Unmarshal([]byte(raw), &room); e != nil {
		return e
	}
	if room.Closed || room.Final != nil && string(room.Final) != "null" {
		return ErrMiniChatConflict
	}
	switch m.Game {
	case "gomoku", "xiangqi":
		if room.GameType == "" {
			room.GameType = "gomoku"
		}
		if room.Phase != "waiting" || len(room.Actors) != 1 {
			return ErrMiniChatConflict
		}
		if m.Game != room.GameType {
			return ErrMessageInvalid
		}
	case "holdem":
		if len(room.Seats) == 0 {
			return ErrMiniChatConflict
		}
		host := room.People[fmt.Sprint(room.Seats[0])]
		if host.Removed || host.Actor == "" {
			return ErrMiniChatConflict
		}
		room.Actors = []string{host.Actor}
	default:
		if (m.Game == "sichuan") != (room.Rules != nil) || (m.Game == "sangong") != (room.Sangong != nil) {
			return ErrMessageInvalid
		}
	}
	if forward {
		return nil
	}
	if len(room.Actors) > 0 && room.Actors[0] == "u:"+c.actor {
		return nil
	}
	return ErrForbidden
}

func (c *chatSession) validate(a chatAccess, m *MiniChatInput, forward bool) error {
	if !a.Writable {
		return ErrForbidden
	}
	if !miniText(m.ClientID, 128) || utf8.RuneCountInString(m.Text) > 2000 || utf8.RuneCountInString(m.Caption) > 100 || len(m.Mentions) > 100 || m.ReplyID < 0 || len(m.Invite) > 4096 {
		return ErrMessageInvalid
	}
	switch m.CaptionStyle {
	case "", "banner", "stroke", "red", "yellow":
	default:
		return ErrMessageInvalid
	}
	if m.CaptionSize != 0 && (m.CaptionSize < 26 || m.CaptionSize > 54) {
		return ErrMessageInvalid
	}
	if m.ReplyID > 0 {
		prev, e := c.message(a, m.ReplyID, false)
		if e != nil {
			return e
		}
		if prev.Revoked {
			return ErrMiniChatConflict
		}
	}
	if m.Filename != "" && m.Kind != "file" || m.From != "" && m.Kind != "game" || m.Caption != "" && m.Kind != "meme" && m.Kind != "sticker" {
		return ErrMessageInvalid
	}
	if len(m.Mentions) > 0 {
		if a.Group == nil || m.Kind != "text" {
			return ErrMessageInvalid
		}
		ids := map[string]bool{"all": chatAdmin(a.Group.Role)}
		for _, p := range a.Group.Members {
			ids[p.ID] = true
		}
		for _, uid := range m.Mentions {
			if !ids[uid] {
				return ErrForbidden
			}
			delete(ids, uid)
		}
	}
	// No client can smuggle somebody else's media identifier through a text
	// message or turn an arbitrary string into a clickable invitation.
	if m.MediaID != "" && m.Kind != "image" && m.Kind != "voice" && m.Kind != "file" ||
		m.ContactID != "" && m.Kind != "contact" || m.MeetupID != "" && m.Kind != "meetup" && m.Kind != "recap" ||
		m.RoomID != "" && m.Kind != "room" || m.Invite != "" && m.Kind != "game" && m.Kind != "room" ||
		m.Game != "" && m.Kind != "game" || m.MemeID != "" && m.Kind != "meme" ||
		m.Sticker != "" && m.Kind != "sticker" || len(m.Options) > 0 && m.Kind != "poll" {
		return ErrMessageInvalid
	}
	switch m.Kind {
	case "text":
		if !miniText(m.Text, 2000) {
			return ErrMessageInvalid
		}
	case "sticker":
		id, e := strconv.Atoi(m.Sticker)
		if e != nil || id < 1 || id > 37 || strconv.Itoa(id) != m.Sticker {
			return ErrMessageInvalid
		}
	case "image", "voice", "file":
		if !miniText(m.MediaID, 128) {
			return ErrMessageInvalid
		}
		var owner, kind string
		if e := c.row("SELECT owner_id,kind,length(data) FROM mini_chat_media WHERE id=?", m.MediaID).Scan(&owner, &kind, &m.Size); e != nil {
			return e
		}
		if owner != c.actor && !forward {
			return ErrForbidden
		}
		if kind == "photo" {
			kind = "image"
		}
		if kind != m.Kind {
			return ErrMessageInvalid
		}
		if m.Kind == "voice" && (m.Duration <= 0 || m.Duration > 60) {
			return ErrMessageInvalid
		}
		if m.Kind == "file" && (!miniText(m.Filename, 160) || strings.ContainsAny(m.Filename, "/\\\r\n")) {
			return ErrMessageInvalid
		}
	case "contact":
		if m.ContactID != c.actor {
			// Recheck the card owner's current setting on each original send
			// and forward, even when the source card predates the restriction.
			var disabled bool
			if err := c.row("SELECT EXISTS(SELECT 1 FROM mini_friend_profiles WHERE user_id=? AND allow_card=0)", m.ContactID).Scan(&disabled); err != nil {
				return err
			}
			if disabled {
				return ErrForbidden
			}
			ok, e := miniAreFriends(c.ctx, c.tx, c.actor, m.ContactID)
			if e != nil {
				return e
			}
			if !ok {
				return ErrForbidden
			}
		}
		if a.PeerID != "" {
			blocked, e := miniBlocked(c.ctx, c.tx, a.PeerID, m.ContactID)
			if e != nil {
				return e
			}
			if blocked {
				return ErrForbidden
			}
		}
		p, e := c.person(m.ContactID)
		if e != nil {
			return e
		}
		m.Text = p.Name
	case "meetup", "recap":
		event, e := c.meetup(m.MeetupID)
		if e != nil {
			return e
		}
		if !forward && event.members[c.actor] == "" {
			return ErrForbidden
		}
		if m.Kind == "meetup" && !event.acceptsInvites || m.Kind == "recap" && event.status != "ended" {
			return ErrMiniChatConflict
		}
		m.Text = event.title
	case "room":
		if !miniText(m.RoomID, 128) || !miniText(m.Invite, 4096) {
			return ErrMessageInvalid
		}
		var member bool
		e := c.row(`SELECT r.name,EXISTS(SELECT 1 FROM score_participants p WHERE p.room_id=r.id AND p.user_id=? AND p.status='active') FROM score_rooms r WHERE r.id=? AND r.status IN ('waiting','active')`, c.actor, m.RoomID).Scan(&m.Text, &member)
		if e != nil {
			return e
		}
		if !member && !forward {
			return ErrForbidden
		}
	case "game":
		return c.validGame(*m, forward)
	case "meme":
		if !chatMemeID.MatchString(m.MemeID) {
			return ErrMessageInvalid
		}
	case "poll", "chain":
		if a.Group == nil || !miniText(m.Text, 120) {
			return ErrMessageInvalid
		}
		if m.Kind == "poll" {
			if len(m.Options) < 2 || len(m.Options) > 20 {
				return ErrMessageInvalid
			}
			seen := map[string]bool{}
			for i, s := range m.Options {
				s = strings.TrimSpace(s)
				if !miniText(s, 60) || seen[s] {
					return ErrMessageInvalid
				}
				m.Options[i] = s
				seen[s] = true
			}
		}
	default:
		return ErrMessageInvalid
	}
	return nil
}

func (c *chatSession) send(a chatAccess, in MiniChatInput, forward bool) (int64, error) {
	var id int64
	var saved, thread string
	fp := chatFingerprint(in)
	e := c.row("SELECT id,thread,fingerprint FROM mini_chat_messages WHERE sender_id=? AND client_id=?", c.actor, in.ClientID).Scan(&id, &thread, &saved)
	if e == nil {
		if fp != saved || thread != a.thread {
			return 0, ErrMiniChatConflict
		}
		return id, nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return 0, e
	}
	if e = c.validate(a, &in, forward); e != nil {
		return 0, e
	}
	raw, e := json.Marshal(in)
	if e != nil {
		return 0, e
	}
	result, e := c.tx.ExecContext(c.ctx, `INSERT INTO mini_chat_messages(thread,sender_id,client_id,fingerprint,kind,payload,media_id,created_at) VALUES(?,?,?,?,?,?,?,?)`, a.thread, c.actor, in.ClientID, fp, in.Kind, string(raw), in.MediaID, c.now)
	if e != nil {
		return 0, e
	}
	id, e = result.LastInsertId()
	if e != nil {
		return 0, e
	}
	if a.PeerID != "" {
		if e = c.ensureState(c.actor, a.MiniChatTarget); e != nil {
			return 0, e
		}
		if e = c.ensureState(a.PeerID, MiniChatTarget{PeerID: c.actor}); e != nil {
			return 0, e
		}
	}
	if e = c.exec("UPDATE mini_chat_state SET hidden=0 WHERE thread=? AND hidden=1", a.thread); e != nil {
		return 0, e
	}
	return id, nil
}

func (s *Store) SendMiniChat(ctx context.Context, actor string, in MiniChatInput) (out MiniChatMessage, err error) {
	err = s.chatTx(ctx, actor, true, func(c *chatSession) error {
		a, e := c.access(in.MiniChatTarget)
		if e != nil {
			return e
		}
		id, e := c.send(a, in, false)
		if e != nil {
			return e
		}
		out, e = c.message(a, id, false)
		return e
	})
	return
}

// A batch has one recipient and one transaction. Retrying a failed recipient
// cannot duplicate previously delivered messages or carry over the reply id.
func (s *Store) ForwardMiniChat(ctx context.Context, actor string, in MiniChatAction) error {
	if !miniText(in.ClientID, 100) || len(in.MessageIDs) == 0 || len(in.MessageIDs) > 30 {
		return ErrMessageInvalid
	}
	return s.chatTx(ctx, actor, true, func(c *chatSession) error {
		src, e := c.access(in.MiniChatTarget)
		if e != nil {
			return e
		}
		target := MiniChatTarget{PeerID: in.ToPeerID, GroupID: in.ToGroupID}
		dst, e := c.access(target)
		if e != nil {
			return e
		}
		seen := map[int64]bool{}
		for i, id := range in.MessageIDs {
			if seen[id] {
				return ErrMessageInvalid
			}
			seen[id] = true
			m, e := c.message(src, id, true)
			if e != nil {
				return e
			}
			if m.Revoked || m.Kind == "poll" || m.Kind == "chain" || m.Kind == "recap" {
				return ErrMiniChatConflict
			}
			v := m.MiniChatInput
			v.MiniChatTarget = target
			v.ClientID = fmt.Sprintf("fwd:%s:%d", in.ClientID, i)
			v.Mentions = nil
			v.ReplyID = 0
			if _, e = c.send(dst, v, true); e != nil {
				return e
			}
		}
		if strings.TrimSpace(in.Text) != "" {
			_, e = c.send(dst, MiniChatInput{MiniChatTarget: target, Kind: "text", Text: in.Text, ClientID: "fwd:" + in.ClientID + ":note"}, false)
		}
		return e
	})
}

func (s *Store) ChangeMiniChat(ctx context.Context, actor string, in MiniChatAction) error {
	return s.chatTx(ctx, actor, true, func(c *chatSession) error {
		a, e := c.access(in.MiniChatTarget)
		if e != nil {
			return e
		}
		if e = c.ensureState(actor, in.MiniChatTarget); e != nil {
			return e
		}
		switch in.Action {
		case "pin", "mute":
			col := "pinned"
			if in.Action == "mute" {
				col = "muted"
			}
			return c.exec("UPDATE mini_chat_state SET "+col+"=? WHERE user_id=? AND thread=?", in.Enabled, actor, a.thread)
		case "read", "clear", "hide":
			var maxID int64
			if e = c.row("SELECT coalesce(max(id),0) FROM mini_chat_messages WHERE thread=?", a.thread).Scan(&maxID); e != nil {
				return e
			}
			if in.Action == "read" && in.MessageID > 0 {
				maxID = min(maxID, in.MessageID)
			}
			return c.exec(`UPDATE mini_chat_state SET last_read=max(last_read,?),unread=0,cleared=CASE WHEN ? THEN ? ELSE cleared END,hidden=CASE WHEN ? THEN 1 ELSE hidden END WHERE user_id=? AND thread=?`, maxID, in.Action == "clear", maxID, in.Action == "hide", actor, a.thread)
		case "unread":
			return c.exec("UPDATE mini_chat_state SET unread=1,hidden=0 WHERE user_id=? AND thread=?", actor, a.thread)
		}
		m, e := c.message(a, in.MessageID, true)
		if e != nil {
			return e
		}
		if in.Action == "delete" {
			return c.exec("INSERT INTO mini_chat_flags(message_id,user_id,deleted) VALUES(?,?,1) ON CONFLICT(message_id,user_id) DO UPDATE SET deleted=1", m.ID, actor)
		}
		if !a.Writable {
			return ErrForbidden
		}
		if in.Action == "revoke" {
			if m.SenderID != actor {
				return ErrForbidden
			}
			if m.Revoked {
				return nil
			}
			if c.now-m.CreatedAt >= 120000 {
				return ErrMiniChatConflict
			}
			if e = c.exec("DELETE FROM mini_chat_flags WHERE message_id=? AND deleted=0", m.ID); e != nil {
				return e
			}
			return c.exec("UPDATE mini_chat_messages SET revoked=1,featured=0,media_id='',payload='{}' WHERE id=?", m.ID)
		}
		if m.Revoked || a.Group == nil {
			return ErrForbidden
		}
		admin := chatAdmin(a.Group.Role)
		if in.Action == "feature" {
			if !admin {
				return ErrForbidden
			}
			return c.exec("UPDATE mini_chat_messages SET featured=? WHERE id=?", in.Enabled, m.ID)
		}
		if m.Kind != "chain" && m.Kind != "poll" {
			return ErrMessageInvalid
		}
		if in.Action == "close" {
			if m.SenderID != actor && !admin {
				return ErrForbidden
			}
			return c.exec("UPDATE mini_chat_messages SET closed=1 WHERE id=?", m.ID)
		}
		if m.Closed {
			return ErrMiniChatConflict
		}
		var answer string
		switch in.Action {
		case "vote":
			if m.Kind != "poll" || !m.Multiple && len(in.Choices) > 1 || len(in.Choices) > len(m.Options) {
				return ErrMessageInvalid
			}
			seen := map[int]bool{}
			for _, i := range in.Choices {
				if i < 0 || i >= len(m.Options) || seen[i] {
					return ErrMessageInvalid
				}
				seen[i] = true
			}
			if len(in.Choices) > 0 {
				raw, _ := json.Marshal(in.Choices)
				answer = string(raw)
			}
		case "chain":
			if m.Kind != "chain" || utf8.RuneCountInString(in.Text) > 200 {
				return ErrMessageInvalid
			}
			answer = strings.TrimSpace(in.Text)
		default:
			return ErrMessageInvalid
		}
		return c.exec(`INSERT INTO mini_chat_flags(message_id,user_id,response) VALUES(?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET response=excluded.response`, m.ID, actor, answer)
	})
}

// Sweep abandoned uploads in small batches. A forwarded copy is an independent
// reference, so recalling or deleting one message never breaks other copies.
func (s *Store) pruneMiniChatMedia(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM mini_chat_media WHERE id IN (
   SELECT u.id FROM mini_chat_media u WHERE u.created_at<?
   AND NOT EXISTS(SELECT 1 FROM mini_chat_messages m WHERE m.media_id<>'' AND m.media_id=u.id)
   ORDER BY u.created_at LIMIT 16)`, time.Now().Add(-24*time.Hour).UnixMilli())
	return err
}

// MiniForwardCards supplies immutable card references for the HTTP layer's
// cross-feature permission checks. ForwardMiniChat rechecks source visibility
// in the write transaction, including revocations during those checks.
func (s *Store) MiniForwardCards(ctx context.Context, actor string, in MiniChatAction) (cards []MiniChatInput, err error) {
	if len(in.MessageIDs) == 0 || len(in.MessageIDs) > 30 {
		return nil, ErrMessageInvalid
	}
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		src, e := c.access(in.MiniChatTarget)
		if e != nil {
			return e
		}
		for _, id := range in.MessageIDs {
			m, e := c.message(src, id, true)
			if e != nil {
				return e
			}
			switch m.Kind {
			case "meetup", "game", "room", "meme":
				cards = append(cards, m.MiniChatInput)
			}
		}
		return nil
	})
	return
}
