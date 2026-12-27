package social

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

func chatFingerprint(v any) string {
	b, _ := json.Marshal(v)
	return fmt.Sprintf("%x", sha256.Sum256(b))
}

type chatMeetup struct {
	host, title, status  string
	acceptsInvites, full bool
	members              map[string]string
}

func (c *chatSession) meetup(id string) (chatMeetup, error) {
	var m chatMeetup
	var raw, room string
	var start int64
	err := c.row(`SELECT m.host_id,m.details,m.status,m.starts_at,coalesce(r.status,'') FROM meetups m LEFT JOIN score_rooms r ON r.id=m.room_id WHERE m.id=?`, id).Scan(&m.host, &raw, &m.status, &start, &room)
	if err != nil {
		return m, err
	}
	var d struct {
		Title    string
		Capacity int
		Waitlist bool
	}
	if json.Unmarshal([]byte(raw), &d) != nil || d.Capacity < 2 || d.Capacity > 50 {
		return m, ErrMessageInvalid
	}
	m.title = d.Title
	if m.status != "cancelled" && (room == "settled" || room == "cancelled" || room == "" && c.now >= 1000*(start+86400)) {
		m.status = "ended"
	}
	// A withdrawn registration cannot be reused after re-enrolling. Match the
	// original registration id and the score service's FIFO capacity cut-off.
	rows, err := c.tx.QueryContext(c.ctx, "SELECT user_id,id FROM meetup_members WHERE meetup_id=? ORDER BY seq LIMIT ?", id, d.Capacity)
	if err != nil {
		return m, err
	}
	defer rows.Close()
	m.members = map[string]string{}
	for rows.Next() {
		var uid, rid string
		if err = rows.Scan(&uid, &rid); err != nil {
			return m, err
		}
		m.members[uid] = rid
	}
	m.full = len(m.members) >= d.Capacity
	m.acceptsInvites = m.status == "open" && (d.Waitlist || len(m.members) < d.Capacity)
	return m, rows.Err()
}

func (c *chatSession) group(q MiniGroupCommand) (MiniChatGroup, error) {
	g := MiniChatGroup{Role: "none", Members: []MiniGroupMember{}, Pending: []MiniPerson{}, Invited: []MiniPerson{}, Removed: []MiniPerson{}}
	col, key := "id", q.GroupID
	if key == "" && q.MeetupID != "" {
		col, key = "meetup_id", q.MeetupID
	}
	if key == "" && q.Token != "" {
		col, key = "token", q.Token
	}
	if !miniText(key, 128) {
		return g, ErrMessageInvalid
	}
	err := c.row(`SELECT id,name,owner_id,coalesce(meetup_id,''),notice,archived,closed,permanent,only_admin,approval,qr,token,expires_at,created_at FROM mini_chat_groups WHERE closed=0 AND `+col+"=?", key).
		Scan(&g.ID, &g.Name, &g.OwnerID, &g.MeetupID, &g.Notice, &g.Archived, &g.Closed, &g.Permanent, &g.OnlyAdminInvite, &g.Approval, &g.QrEnabled, &g.Token, &g.ExpiresAt, &g.createdAt)
	if err != nil {
		return g, err
	}
	if q.MeetupID != "" && g.MeetupID != q.MeetupID {
		return g, ErrNotFound
	}
	if q.Token != "" && (q.Token != g.Token || !g.QrEnabled || c.now >= g.ExpiresAt || g.Archived) {
		return g, ErrNotFound
	}
	if g.MeetupID != "" && !g.Permanent {
		m, e := c.meetup(g.MeetupID)
		if e != nil {
			return g, e
		}
		g.roster = m.members
		g.Ended = m.status == "ended" || m.status == "cancelled"
		if m.status == "cancelled" {
			g.Cancelled = true
			g.Archived = true
		}
	}
	var rid string
	err = c.row("SELECT role,roster_id FROM mini_chat_members WHERE group_id=? AND user_id=?", g.ID, c.actor).Scan(&g.Role, &rid)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return g, err
	}
	if g.Role == "left" || g.roster != nil && g.Role != "removed" && g.roster[c.actor] != rid {
		g.Role = "none"
	}
	if g.Role == "removed" {
		return g, ErrForbidden
	}
	if g.Role == "none" && q.Token == "" && g.roster[c.actor] == "" {
		return g, ErrForbidden
	}
	if g.roster != nil && g.roster[c.actor] == "" {
		return g, ErrForbidden
	}
	if !chatActive(g.Role) {
		g.Notice = ""
		g.Token = ""
		countSQL := "SELECT count(*) FROM mini_chat_members m WHERE m.group_id=? AND m.role IN ('owner','admin','member')"
		if g.roster != nil {
			countSQL += " AND EXISTS(SELECT 1 FROM meetup_members reg WHERE reg.id=m.roster_id AND reg.user_id=m.user_id)"
		}
		if err = c.row(countSQL, g.ID).Scan(&g.MemberCount); err != nil {
			return g, err
		}
		return g, nil
	}
	if (!chatAdmin(g.Role) && g.OnlyAdminInvite) || !g.QrEnabled || g.Archived {
		g.Token = ""
	}
	rows, err := c.tx.QueryContext(c.ctx, `SELECT `+miniIdentity+`,m.role,m.nickname,m.roster_id FROM mini_chat_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? AND m.role<>'left' ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,m.rowid`, g.ID)
	if err != nil {
		return g, err
	}
	defer rows.Close()
	for rows.Next() {
		var p MiniPerson
		var r, n, reg string
		if err = rows.Scan(&p.ID, &p.Name, &p.Avatar, &r, &n, &reg); err != nil {
			return g, err
		}
		if !chatActive(r) && !chatAdmin(g.Role) {
			continue
		}
		if g.roster != nil && r != "removed" && (reg == "" || g.roster[p.ID] != reg) {
			continue
		}
		c.people[p.ID] = p
		switch r {
		case "owner", "admin", "member":
			g.Members = append(g.Members, MiniGroupMember{p, r, n})
		case "pending":
			g.Pending = append(g.Pending, p)
		case "removed":
			g.Removed = append(g.Removed, p)
		case "invited":
			g.Invited = append(g.Invited, p)
		}
	}
	g.MemberCount = len(g.Members)
	return g, rows.Err()
}

func (c *chatSession) member(g MiniChatGroup, uid, role string) error {
	if chatActive(role) && g.MemberCount >= 100 {
		return ErrMiniChatConflict
	}
	if err := c.exec(`INSERT INTO mini_chat_members(group_id,user_id,role,joined_after,roster_id,inviter) VALUES(?,?,?,(SELECT coalesce(max(id),0) FROM mini_chat_messages),?,?)
 ON CONFLICT(group_id,user_id) DO UPDATE SET role=excluded.role,joined_after=excluded.joined_after,roster_id=excluded.roster_id,inviter=excluded.inviter,nickname=''`, g.ID, uid, role, g.roster[uid], c.actor); err != nil {
		return err
	}
	if role == "left" || role == "removed" {
		if err := c.exec("UPDATE mini_chat_members SET role='left' WHERE group_id=? AND role='invited' AND inviter=?", g.ID, uid); err != nil {
			return err
		}
	}
	if err := c.exec("DELETE FROM mini_chat_state WHERE user_id=? AND thread=?", uid, "g:"+g.ID); err != nil {
		return err
	}
	if chatActive(role) {
		return c.ensureState(uid, MiniChatTarget{GroupID: g.ID})
	}
	return nil
}

func (c *chatSession) invite(g MiniChatGroup, ids []string) error {
	if len(ids) == 0 || len(ids) > 99 {
		return ErrMessageInvalid
	}
	if g.OnlyAdminInvite && !chatAdmin(g.Role) {
		return ErrForbidden
	}
	n := 0
	if err := c.row("SELECT count(*) FROM mini_chat_members WHERE group_id=? AND role IN ('owner','admin','member','invited')", g.ID).Scan(&n); err != nil {
		return err
	}
	for _, id := range ids {
		if id == c.actor {
			return ErrMessageInvalid
		}
		if g.roster != nil {
			if g.roster[id] == "" || g.Ended {
				return ErrForbidden
			}
			blocked, err := miniBlocked(c.ctx, c.tx, c.actor, id)
			if err != nil {
				return err
			}
			if blocked {
				continue
			}
		} else {
			friend, err := miniAreFriends(c.ctx, c.tx, c.actor, id)
			if err != nil {
				return err
			}
			if !friend {
				return ErrForbidden
			}
		}
		var r, rid string
		err := c.row("SELECT role,roster_id FROM mini_chat_members WHERE group_id=? AND user_id=?", g.ID, id).Scan(&r, &rid)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if r == "removed" {
			return ErrForbidden
		}
		if g.roster == nil || g.roster[id] == rid {
			if chatActive(r) || r == "invited" || r == "pending" {
				continue
			}
			n++
		}
		if n > 100 {
			return ErrMiniChatConflict
		}
		if err = c.member(g, id, "invited"); err != nil {
			return err
		}
	}
	return nil
}

func (c *chatSession) createGroup(in MiniGroupCommand) (MiniChatGroup, error) {
	g := MiniChatGroup{Role: "owner", ID: uuid.NewString(), OwnerID: c.actor, Name: strings.TrimSpace(in.Name), MeetupID: in.MeetupID}
	if len(in.ClientID) > 128 {
		return g, ErrMessageInvalid
	}
	if in.ClientID != "" {
		var old, fp string
		err := c.row("SELECT id,fingerprint FROM mini_chat_groups WHERE creator_id=? AND client_id=?", c.actor, in.ClientID).Scan(&old, &fp)
		if err == nil {
			if fp != chatFingerprint(in) {
				return g, ErrMiniChatConflict
			}
			return c.group(MiniGroupCommand{GroupID: old})
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return g, err
		}
	}
	ids := in.MemberIDs
	if g.MeetupID != "" {
		m, err := c.meetup(g.MeetupID)
		if err != nil {
			return g, err
		}
		if m.host != c.actor || m.members[c.actor] == "" || m.status != "open" && m.status != "started" {
			return g, ErrForbidden
		}
		if g.Name == "" {
			g.Name = m.title
		}
		g.roster = m.members
		if existing, e := c.group(MiniGroupCommand{MeetupID: g.MeetupID}); e == nil {
			return existing, nil
		} else if !errors.Is(e, sql.ErrNoRows) {
			return g, e
		}
		if len(ids) == 0 {
			for uid := range m.members {
				if uid != c.actor {
					ids = append(ids, uid)
				}
			}
		}
	} else if len(ids) == 0 {
		return g, ErrMessageInvalid
	}
	if g.Name == "" {
		g.Name = "好友群聊"
	}
	if in.Notice != nil {
		g.Notice = *in.Notice
	}
	if !miniText(g.Name, 32) || len([]rune(g.Notice)) > 500 {
		return g, ErrMessageInvalid
	}
	err := c.exec(`INSERT INTO mini_chat_groups(id,owner_id,creator_id,client_id,fingerprint,name,meetup_id,token,expires_at,created_at,notice,approval,only_admin,qr)
 VALUES(?,?,?,NULLIF(?,''),?,?,NULLIF(?,''),?,?,?,?,coalesce(?,0),coalesce(?,0),coalesce(?,1))`, g.ID, c.actor, c.actor, in.ClientID, chatFingerprint(in), g.Name, g.MeetupID, uuid.NewString(), c.now+int64(7*24*time.Hour/time.Millisecond), c.now, g.Notice, in.Approval, in.OnlyAdminInvite, in.QrEnabled)
	if err != nil {
		return g, err
	}
	if err = c.member(g, c.actor, "owner"); err != nil {
		return g, err
	}
	if len(ids) > 0 {
		if err = c.invite(g, ids); err != nil {
			return g, err
		}
	}
	return c.group(MiniGroupCommand{GroupID: g.ID})
}

func (s *Store) MiniGroup(ctx context.Context, actor string, in MiniGroupCommand) (out MiniChatGroup, err error) {
	err = s.chatTx(ctx, actor, in.Action != "", func(c *chatSession) error {
		if in.Action == "create" {
			out, err = c.createGroup(in)
			return err
		}
		g, e := c.group(in)
		if e != nil {
			return e
		}
		if in.Action == "" {
			out = g
			return nil
		}
		if e = c.changeGroup(g, in); e != nil {
			return e
		}
		switch in.Action {
		case "leave", "decline", "dissolve":
			return nil
		}
		out, e = c.group(MiniGroupCommand{GroupID: g.ID})
		return e
	})
	return
}

func (c *chatSession) changeGroup(g MiniChatGroup, in MiniGroupCommand) error {
	owner, admin, active := g.Role == "owner", chatAdmin(g.Role), chatActive(g.Role)
	if g.Archived && in.Action != "leave" && in.Action != "dissolve" && in.Action != "decline" && in.Action != "transfer" && in.Action != "permanent" && in.Action != "archive" {
		return ErrForbidden
	}
	switch in.Action {
	case "join":
		if active {
			return nil
		}
		if g.Ended || g.Archived {
			return ErrForbidden
		}
		var inviter string
		if g.Role == "invited" {
			if err := c.row("SELECT inviter FROM mini_chat_members WHERE group_id=? AND user_id=?", g.ID, c.actor).Scan(&inviter); err != nil {
				return err
			}
		}
		for _, id := range []string{g.OwnerID, inviter} {
			if id == "" {
				continue
			}
			blocked, err := miniBlocked(c.ctx, c.tx, c.actor, id)
			if err != nil {
				return err
			}
			if blocked {
				return ErrForbidden
			}
		}
		if g.Role == "pending" {
			return nil
		}
		if g.Role != "invited" && g.roster == nil && in.Token == "" {
			return ErrForbidden
		}
		preApproved := false
		if inviter != "" && g.roster == nil {
			var sponsor string
			if err := c.row("SELECT role FROM mini_chat_members WHERE group_id=? AND user_id=?", g.ID, inviter).Scan(&sponsor); err != nil {
				return err
			}
			preApproved = chatAdmin(sponsor)
			if !chatActive(sponsor) || g.OnlyAdminInvite && !preApproved {
				return ErrForbidden
			}
		}
		if g.Approval && !preApproved && g.roster == nil {
			return c.member(g, c.actor, "pending")
		}
		return c.member(g, c.actor, "member")
	case "decline":
		if g.Role != "pending" && g.Role != "invited" {
			return ErrForbidden
		}
		return c.member(g, c.actor, "left")
	}
	if !active {
		return ErrForbidden
	}
	if in.Action == "leave" {
		if owner {
			return ErrMiniChatConflict
		}
		return c.member(g, c.actor, "left")
	}
	if in.Action == "nickname" {
		if len([]rune(in.Text)) > 24 {
			return ErrMessageInvalid
		}
		return c.exec("UPDATE mini_chat_members SET nickname=? WHERE group_id=? AND user_id=?", strings.TrimSpace(in.Text), g.ID, c.actor)
	}
	if in.Action == "invite" {
		return c.invite(g, in.MemberIDs)
	}
	if !admin {
		return ErrForbidden
	}
	var role string
	if in.PeerID != "" {
		if in.PeerID == c.actor {
			return ErrForbidden
		}
		if err := c.row("SELECT role FROM mini_chat_members WHERE group_id=? AND user_id=?", g.ID, in.PeerID).Scan(&role); err != nil {
			return err
		}
	}
	switch in.Action {
	case "approve", "reject", "cancelInvite", "unban", "remove":
		next := "left"
		switch in.Action {
		case "approve", "reject":
			if role != "pending" {
				return ErrMiniChatConflict
			}
			if in.Action == "approve" {
				blocked, err := miniBlocked(c.ctx, c.tx, g.OwnerID, in.PeerID)
				if err != nil {
					return err
				}
				if blocked {
					return ErrForbidden
				}
				next = "member"
			}
		case "cancelInvite":
			if role != "invited" {
				return ErrMiniChatConflict
			}
		case "unban":
			if role != "removed" {
				return ErrMiniChatConflict
			}
		case "remove":
			if role != "member" && !(owner && role == "admin") {
				return ErrForbidden
			}
			next = "removed"
		}
		return c.member(g, in.PeerID, next)
	case "update":
		if !owner && (in.Approval != nil || in.OnlyAdminInvite != nil || in.QrEnabled != nil) {
			return ErrForbidden
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			name = g.Name
		}
		notice := g.Notice
		if in.Notice != nil {
			notice = *in.Notice
		}
		if !miniText(name, 32) || len([]rune(notice)) > 500 {
			return ErrMessageInvalid
		}
		if in.QrEnabled != nil && !*in.QrEnabled || in.OnlyAdminInvite != nil && *in.OnlyAdminInvite && !g.OnlyAdminInvite {
			if err := c.exec("UPDATE mini_chat_groups SET token=?,expires_at=? WHERE id=?", uuid.NewString(), c.now+604800000, g.ID); err != nil {
				return err
			}
		}
		return c.exec("UPDATE mini_chat_groups SET name=?,notice=?,approval=coalesce(?,approval),only_admin=coalesce(?,only_admin),qr=coalesce(?,qr) WHERE id=?", name, notice, in.Approval, in.OnlyAdminInvite, in.QrEnabled, g.ID)
	case "reset":
		if in.Days == 0 {
			in.Days = 7
		}
		if in.Days != 1 && in.Days != 3 && in.Days != 7 {
			return ErrMessageInvalid
		}
		return c.exec("UPDATE mini_chat_groups SET token=?,expires_at=? WHERE id=?", uuid.NewString(), c.now+int64(in.Days)*86400000, g.ID)
	}
	if !owner {
		return ErrForbidden
	}
	switch in.Action {
	case "admin":
		if role != "member" && role != "admin" {
			return ErrForbidden
		}
		next := "member"
		if in.Enabled {
			next = "admin"
		}
		return c.exec("UPDATE mini_chat_members SET role=? WHERE group_id=? AND user_id=?", next, g.ID, in.PeerID)
	case "transfer":
		if !chatActive(role) || g.roster != nil {
			return ErrForbidden
		}
		if err := c.exec("UPDATE mini_chat_groups SET owner_id=?,token=?,expires_at=? WHERE id=?", in.PeerID, uuid.NewString(), c.now+604800000, g.ID); err != nil {
			return err
		}
		return c.exec("UPDATE mini_chat_members SET role=CASE WHEN user_id=? THEN 'owner' ELSE 'member' END WHERE group_id=? AND user_id IN (?,?)", in.PeerID, g.ID, c.actor, in.PeerID)
	case "archive":
		if g.Cancelled {
			return ErrForbidden
		}
		return c.exec("UPDATE mini_chat_groups SET archived=? WHERE id=?", in.Enabled, g.ID)
	case "permanent":
		if g.roster == nil || !g.Ended || g.Archived {
			return ErrForbidden
		}
		if err := c.exec(`DELETE FROM mini_chat_members WHERE group_id=? AND (role IN ('invited','pending') OR role IN ('member','admin') AND NOT EXISTS (SELECT 1 FROM meetup_members m WHERE m.id=mini_chat_members.roster_id AND m.meetup_id=?))`, g.ID, g.MeetupID); err != nil {
			return err
		}
		return c.exec("UPDATE mini_chat_groups SET permanent=1,token=? WHERE id=?", uuid.NewString(), g.ID)
	case "dissolve":
		return c.exec("UPDATE mini_chat_groups SET closed=1 WHERE id=?", g.ID)
	}
	return ErrMessageInvalid
}
