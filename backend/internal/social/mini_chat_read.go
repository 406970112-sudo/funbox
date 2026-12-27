package social

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

type chatAccess struct {
	MiniThread
	thread                         string
	floor, joined, read, otherRead int64
	manual                         bool
}

func (c *chatSession) access(t MiniChatTarget) (chatAccess, error) {
	a := chatAccess{MiniThread: MiniThread{MiniChatTarget: t}, thread: chatThread(c.actor, t)}
	if (t.PeerID == "") == (t.GroupID == "") || t.PeerID == c.actor || strings.ContainsAny(t.PeerID, ":\x00") || len(t.PeerID)+len(t.GroupID) > 128 {
		return a, ErrMessageInvalid
	}
	err := c.row("SELECT last_read,cleared,pinned,muted,unread FROM mini_chat_state WHERE user_id=? AND thread=?", c.actor, a.thread).Scan(&a.read, &a.floor, &a.Pinned, &a.Muted, &a.manual)
	known := err == nil
	if !known && !errors.Is(err, sql.ErrNoRows) {
		return a, err
	}
	if t.GroupID != "" {
		g, e := c.group(MiniGroupCommand{GroupID: t.GroupID})
		if e != nil {
			return a, e
		}
		if !chatActive(g.Role) {
			return a, ErrForbidden
		}
		a.Group = &g
		a.Writable = !g.Archived
		a.UpdatedAt = g.createdAt
		if err = c.row("SELECT joined_after FROM mini_chat_members WHERE group_id=? AND user_id=?", g.ID, c.actor).Scan(&a.joined); err != nil {
			return a, err
		}
		a.floor = max(a.floor, a.joined)
	} else {
		ok, e := miniAreFriends(c.ctx, c.tx, c.actor, t.PeerID)
		if e != nil {
			return a, e
		}
		if !ok {
			if !known {
				return a, ErrForbidden
			}
			blocked, e := miniBlocked(c.ctx, c.tx, c.actor, t.PeerID)
			if e != nil {
				return a, e
			}
			if blocked {
				return a, ErrForbidden
			}
		}
		a.Writable = ok
		p, e := c.person(t.PeerID)
		if e != nil {
			return a, e
		}
		a.Peer = &p
		if err = c.row("SELECT coalesce(max(last_read),0) FROM mini_chat_state WHERE user_id=? AND thread=?", t.PeerID, a.thread).Scan(&a.otherRead); err != nil {
			return a, err
		}
	}
	return a, nil
}

func (c *chatSession) message(a chatAccess, id int64, archive bool) (MiniChatMessage, error) {
	var m MiniChatMessage
	floor := a.floor
	if archive && a.Group != nil {
		floor = a.joined
	}
	var raw string
	err := c.row(`SELECT m.id,m.payload,m.sender_id,m.created_at,m.revoked,m.featured,m.closed FROM mini_chat_messages m
 WHERE m.id=? AND m.thread=? AND m.id>? AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=? AND f.deleted=1)`, id, a.thread, floor, c.actor).
		Scan(&m.ID, &raw, &m.SenderID, &m.CreatedAt, &m.Revoked, &m.Featured, &m.Closed)
	if err != nil {
		return m, err
	}
	if !m.Revoked {
		if err = json.Unmarshal([]byte(raw), &m.MiniChatInput); err != nil {
			return m, err
		}
	} else {
		m.Kind = "revoked"
	}
	if id <= a.floor && !m.Featured && m.Kind != "image" && m.Kind != "file" && m.Kind != "poll" && m.Kind != "chain" {
		return m, ErrNotFound
	}
	m.MiniChatTarget = a.MiniChatTarget
	if m.Sender, err = c.person(m.SenderID); err != nil {
		return m, err
	}
	m.Read = m.SenderID != c.actor && id <= a.read || m.SenderID == c.actor && id <= a.otherRead
	if m.Kind == "poll" || m.Kind == "chain" {
		m.Votes = map[string][]int{}
		m.Entries = map[string]string{}
		rows, e := c.tx.QueryContext(c.ctx, "SELECT user_id,response FROM mini_chat_flags WHERE message_id=? AND response<>'' ORDER BY rowid", id)
		if e != nil {
			return m, e
		}
		defer rows.Close()
		for rows.Next() {
			var uid, answer string
			if e = rows.Scan(&uid, &answer); e != nil {
				return m, e
			}
			if m.Kind == "poll" {
				var choices []int
				if e = json.Unmarshal([]byte(answer), &choices); e != nil {
					return m, e
				}
				m.Votes[uid] = choices
			} else {
				m.Entries[uid] = answer
			}
		}
		if e = rows.Err(); e != nil {
			return m, e
		}
	}
	return m, nil
}

func (c *chatSession) summary(a *chatAccess, preview bool) error {
	var id int64
	if err := c.row(`SELECT
 (SELECT coalesce(max(m.id),0) FROM mini_chat_messages m WHERE m.thread=?1 AND m.id>?2
  AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=?3 AND f.deleted=1)),
 (SELECT count(*) FROM mini_chat_messages m WHERE m.thread=?1 AND m.id>?4 AND m.sender_id<>?3 AND m.revoked=0
  AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=?3 AND f.deleted=1))`, a.thread, a.floor, c.actor, max(a.floor, a.read)).Scan(&id, &a.Unread); err != nil {
		return err
	}
	if a.manual && a.Unread == 0 {
		a.Unread = 1
	}
	if id > 0 && preview {
		m, e := c.message(*a, id, false)
		if e != nil {
			return e
		}
		a.Last = &m
		a.UpdatedAt = m.CreatedAt
	}
	return nil
}

func (s *Store) MiniChatHistory(ctx context.Context, actor string, t MiniChatTarget, before int64, limit int, query, kind string) (out MiniHistory, err error) {
	out.Messages = []MiniChatMessage{}
	if limit <= 0 {
		limit = 50
	}
	limit = min(100, limit)
	if len(query) > 500 || before < 0 {
		return out, ErrMessageInvalid
	}
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		a, e := c.access(t)
		if e != nil {
			return e
		}
		if e = c.summary(&a, true); e != nil {
			return e
		}
		out.Thread = a.MiniThread
		where := ""
		floor := a.floor
		if kind != "" && a.Group != nil {
			floor = a.joined
		}
		switch kind {
		case "":
		case "featured":
			where = " AND m.featured=1 AND m.revoked=0"
		case "files":
			where = " AND m.kind IN ('image','file','photo') AND m.revoked=0"
		case "activity":
			where = " AND m.kind IN ('poll','chain') AND m.revoked=0"
		default:
			return ErrMessageInvalid
		}
		rows, e := c.tx.QueryContext(ctx, `SELECT m.id FROM mini_chat_messages m WHERE m.thread=? AND m.id>? AND (?=0 OR m.id<?)
   AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=? AND f.deleted=1)
   AND (?='' OR (m.revoked=0 AND instr(lower(coalesce(json_extract(m.payload,'$.text'),'')||coalesce(json_extract(m.payload,'$.caption'),'')||coalesce(json_extract(m.payload,'$.filename'),'')),lower(?))>0))`+where+" ORDER BY m.id DESC LIMIT ?", a.thread, floor, before, before, actor, query, query, limit+1)
		if e != nil {
			return e
		}
		defer rows.Close()
		var ids []int64
		for rows.Next() {
			var id int64
			if e = rows.Scan(&id); e != nil {
				return e
			}
			ids = append(ids, id)
		}
		if e = rows.Err(); e != nil {
			return e
		}
		if len(ids) > limit {
			out.HasMore = true
			ids = ids[:limit]
		}
		slices.Reverse(ids)
		for _, id := range ids {
			m, e := c.message(a, id, kind != "")
			if e != nil {
				return e
			}
			out.Messages = append(out.Messages, m)
		}
		return nil
	})
	return
}

func unreadableChat(err error) bool {
	return errors.Is(err, sql.ErrNoRows) || errors.Is(err, ErrNotFound) || errors.Is(err, ErrForbidden)
}

func (s *Store) MiniChatThreads(ctx context.Context, actor string) (out MiniThreads, err error) {
	out.Threads = []MiniThread{}
	out.Invitations = []MiniChatGroup{}
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		rows, e := c.tx.QueryContext(ctx, `SELECT peer_id,group_id,0,hidden FROM mini_chat_state WHERE user_id=? AND (hidden=0 OR group_id<>'')
 UNION ALL SELECT '',group_id,1,0 FROM mini_chat_members WHERE user_id=? AND role='invited'`, actor, actor)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var t MiniChatTarget
			var invite, hidden bool
			if e = rows.Scan(&t.PeerID, &t.GroupID, &invite, &hidden); e != nil {
				return e
			}
			if invite {
				g, ge := c.group(MiniGroupCommand{GroupID: t.GroupID})
				if unreadableChat(ge) {
					continue
				}
				if ge != nil {
					return ge
				}
				if g.Role != "invited" || g.Ended || g.Archived {
					continue
				}
				var inviter string
				if ge = c.row("SELECT inviter FROM mini_chat_members WHERE user_id=? AND group_id=?", c.actor, t.GroupID).Scan(&inviter); ge != nil {
					return ge
				}
				blocked, ge := miniBlocked(c.ctx, c.tx, actor, inviter)
				if ge == nil && !blocked && inviter != g.OwnerID {
					blocked, ge = miniBlocked(c.ctx, c.tx, actor, g.OwnerID)
				}
				if ge != nil {
					return ge
				}
				if blocked {
					continue
				}
				out.Invitations = append(out.Invitations, g)
				out.Unread++
				continue
			}
			a, ae := c.access(t)
			if unreadableChat(ae) {
				continue
			}
			if ae != nil {
				return ae
			}
			// A hidden conversation is still a group membership.
			if a.Group != nil {
				out.GroupCount++
			}
			if hidden {
				continue
			}
			if ae = c.summary(&a, true); ae != nil {
				return ae
			}
			if !a.Muted {
				out.Unread += a.Unread
			}
			out.Threads = append(out.Threads, a.MiniThread)
		}
		return rows.Err()
	})
	slices.SortStableFunc(out.Threads, func(a, b MiniThread) int {
		if a.Pinned != b.Pinned {
			if a.Pinned {
				return -1
			}
			return 1
		}
		return cmp.Compare(b.UpdatedAt, a.UpdatedAt)
	})
	return
}

func (s *Store) CanReadMiniMedia(ctx context.Context, actor, mediaID string) (ok bool, err error) {
	if !miniText(mediaID, 128) {
		return false, nil
	}
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		if e := c.row("SELECT EXISTS (SELECT 1 FROM mini_chat_media WHERE owner_id=? AND id=?)", actor, mediaID).Scan(&ok); e != nil || ok {
			return e
		}
		rows, e := c.tx.QueryContext(ctx, `SELECT s.peer_id,s.group_id,max(m.id),max(CASE WHEN m.featured=1 OR m.kind IN ('file','image') THEN m.id ELSE 0 END) FROM mini_chat_messages m JOIN mini_chat_state s ON m.thread=s.thread
  WHERE m.media_id=? AND m.media_id<>'' AND m.revoked=0 AND s.user_id=? AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=s.user_id AND f.deleted=1) GROUP BY m.thread`, mediaID, actor)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var t MiniChatTarget
			var id, retained int64
			if e = rows.Scan(&t.PeerID, &t.GroupID, &id, &retained); e != nil {
				return e
			}
			a, ae := c.access(t)
			if unreadableChat(ae) {
				continue
			}
			if ae != nil {
				return ae
			}
			if id > a.floor || a.Group != nil && retained > a.joined {
				ok = true
				return nil
			}
		}
		return rows.Err()
	})
	return
}

// List groups independently of the local conversation list. Hiding a thread
// never removes a member or changes their group permissions.
func (s *Store) MiniChatGroups(ctx context.Context, actor string) (out []MiniChatGroup, err error) {
	out = []MiniChatGroup{}
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		rows, e := c.tx.QueryContext(ctx, "SELECT group_id FROM mini_chat_members WHERE user_id=? AND role IN ('admin','member','owner') ORDER BY rowid DESC", actor)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if e = rows.Scan(&id); e != nil {
				return e
			}
			g, e := c.group(MiniGroupCommand{GroupID: id})
			if unreadableChat(e) {
				continue
			}
			if e != nil {
				return e
			}
			if chatActive(g.Role) {
				out = append(out, g)
			}
		}
		return rows.Err()
	})
	return
}

func (s *Store) SearchMiniChat(ctx context.Context, actor, query string) (out []MiniThread, err error) {
	out = []MiniThread{}
	query = strings.TrimSpace(query)
	if !miniText(query, 100) {
		return out, ErrMessageInvalid
	}
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		rows, e := c.tx.QueryContext(ctx, `SELECT s.peer_id,s.group_id,max(m.id) latest
  FROM mini_chat_state s JOIN mini_chat_messages m ON m.thread=s.thread AND m.id>s.cleared
  WHERE s.user_id=? AND m.revoked=0 AND NOT EXISTS (SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=s.user_id AND f.deleted=1)
  AND instr(lower(coalesce(json_extract(m.payload,'$.text'),'')||coalesce(json_extract(m.payload,'$.caption'),'')||coalesce(json_extract(m.payload,'$.filename'),'')),lower(?))>0
  GROUP BY s.thread ORDER BY latest DESC`, actor, query)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var t MiniChatTarget
			var id int64
			if e = rows.Scan(&t.PeerID, &t.GroupID, &id); e != nil {
				return e
			}
			a, ae := c.access(t)
			if unreadableChat(ae) {
				continue
			}
			if ae != nil {
				return ae
			}
			if id <= a.floor {
				continue
			}
			m, me := c.message(a, id, false)
			if me != nil {
				return me
			}
			if e = c.summary(&a, false); e != nil {
				return e
			}
			a.Last = &m
			a.UpdatedAt = m.CreatedAt
			out = append(out, a.MiniThread)
			if len(out) >= 20 {
				break
			}
		}
		return rows.Err()
	})
	return
}

// The profile badge must not hydrate chat history or group rosters. A social
// database can be opened before the score service has installed its tables.
func (s *Store) MiniUnread(ctx context.Context, actor string) (count int, err error) {
	err = s.chatTx(ctx, actor, false, func(c *chatSession) error {
		var scores bool
		if e := c.row("SELECT count(*)=3 FROM sqlite_master WHERE type='table' AND name IN ('meetups','score_rooms','meetup_members')").Scan(&scores); e != nil {
			return e
		}
		eligibility := "g.meetup_id IS NULL"
		if scores {
			eligibility = `g.meetup_id IS NULL OR g.permanent=1 OR EXISTS(
    SELECT 1 FROM meetup_members mm JOIN meetups e ON e.id=mm.meetup_id LEFT JOIN score_rooms r ON r.id=e.room_id
    WHERE mm.id=gm.roster_id AND mm.meetup_id=g.meetup_id AND mm.user_id=gm.user_id
    AND (gm.role<>'invited' OR (e.status IN ('open','started') AND (r.status IN ('waiting','active') OR (e.room_id IS NULL AND e.starts_at+86400>unixepoch()))))
   )`
		}
		return c.row(`WITH memberships AS (
   SELECT gm.*,g.archived,g.owner_id FROM mini_chat_members gm JOIN mini_chat_groups g ON g.id=gm.group_id
   WHERE gm.user_id=?1 AND g.closed=0 AND (`+eligibility+`)
  ),counts AS (
   SELECT s.thread,max(s.unread,count(m.id)) n FROM mini_chat_state s
   LEFT JOIN memberships g ON g.group_id=s.group_id AND g.role IN ('admin','owner','member')
   LEFT JOIN mini_chat_messages m ON m.thread=s.thread AND m.id>max(s.last_read,s.cleared,coalesce(g.joined_after,0))
    AND m.sender_id<>s.user_id AND m.revoked=0 AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=s.user_id AND f.deleted=1)
   WHERE s.user_id=?1 AND s.hidden=0 AND s.muted=0
    AND (g.group_id IS NOT NULL OR (s.peer_id<>'' AND NOT EXISTS(SELECT 1 FROM mini_friend_links l WHERE l.blocked=1 AND
      ((l.owner_id=?1 AND l.peer_id=s.peer_id) OR (l.peer_id=?1 AND l.owner_id=s.peer_id)))))
   GROUP BY s.thread
  ) SELECT coalesce((SELECT sum(n) FROM counts),0)+(SELECT count(*) FROM memberships g
    WHERE g.role='invited' AND g.archived=0 AND NOT EXISTS(SELECT 1 FROM mini_friend_links l WHERE l.blocked=1 AND
      ((l.owner_id=?1 AND l.peer_id IN (g.inviter,g.owner_id)) OR (l.peer_id=?1 AND l.owner_id IN (g.inviter,g.owner_id)))))`, actor).Scan(&count)
	})
	return
}
