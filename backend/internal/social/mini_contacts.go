package social

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode/utf8"
)

type miniQuery interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

func miniContactSchema() []string {
	return []string{
		`CREATE TABLE IF NOT EXISTS mini_invite_dismissals (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, meetup_id TEXT NOT NULL, through_id INTEGER NOT NULL, PRIMARY KEY(user_id,meetup_id))`,
		`CREATE TABLE IF NOT EXISTS mini_friend_profiles (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 code TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT '',
 status_expires_at INTEGER NOT NULL DEFAULT 0, status_favorites INTEGER NOT NULL DEFAULT 0,
 searchable INTEGER NOT NULL DEFAULT 1, requests INTEGER NOT NULL DEFAULT 1, auto_accept INTEGER NOT NULL DEFAULT 0,
 show_status INTEGER NOT NULL DEFAULT 1, show_mutual INTEGER NOT NULL DEFAULT 1,
 allow_card INTEGER NOT NULL DEFAULT 1, allow_coplayer INTEGER NOT NULL DEFAULT 1, muted INTEGER NOT NULL DEFAULT 0
 )`,
		`CREATE TABLE IF NOT EXISTS mini_friend_links (
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 blocked INTEGER NOT NULL DEFAULT 0, alias TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL DEFAULT '', favorite INTEGER NOT NULL DEFAULT 0, hide_status INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY (owner_id,peer_id), CHECK(owner_id <> peer_id)
 )`,
		`CREATE TABLE IF NOT EXISTS mini_friend_notes (
 request_id TEXT PRIMARY KEY REFERENCES friend_requests(id) ON DELETE CASCADE,
 greeting TEXT NOT NULL
 )`,
		`CREATE TABLE IF NOT EXISTS mini_chat_media (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL
 )`,
		`CREATE INDEX IF NOT EXISTS mini_media_created ON mini_chat_media(created_at)`,
		`CREATE INDEX IF NOT EXISTS mini_media_owner_time ON mini_chat_media(owner_id,created_at)`,
	}
}

type MiniPerson struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Avatar string `json:"avatar"`
	Code   string `json:"code,omitempty"`
	Status string `json:"status,omitempty"`
}
type MiniContact struct {
	MiniPerson
	Alias      string       `json:"alias,omitempty"`
	Category   string       `json:"category,omitempty"`
	Favorite   bool         `json:"favorite,omitempty"`
	HideStatus bool         `json:"hideStatus,omitempty"`
	Relation   string       `json:"relation"`
	RequestID  string       `json:"requestId,omitempty"`
	Greeting   string       `json:"greeting,omitempty"`
	Since      int64        `json:"since,omitempty"`
	Mutual     []MiniPerson `json:"mutual,omitempty"`
}
type MiniPreferences struct {
	AutoAccept      bool   `json:"autoAccept"`
	StatusFavorites bool   `json:"statusFavorites"`
	PublishStatus   bool   `json:"publishStatus,omitempty"`
	Searchable      bool   `json:"searchable"`
	Requests        bool   `json:"requests"`
	ShowStatus      bool   `json:"showStatus"`
	ShowMutual      bool   `json:"showMutual"`
	AllowCard       bool   `json:"allowCard"`
	AllowCoplayer   bool   `json:"allowCoplayer"`
	Muted           bool   `json:"muted"`
	Status          string `json:"status"`
}
type MiniContacts struct {
	Me       MiniPerson      `json:"me"`
	Friends  []MiniContact   `json:"friends"`
	Incoming []MiniContact   `json:"incoming"`
	Outgoing []MiniContact   `json:"outgoing"`
	Blocked  []MiniContact   `json:"blocked"`
	Settings MiniPreferences `json:"settings"`
}
type MiniContactAction struct {
	Action      string           `json:"action"`
	NewCategory string           `json:"newCategory"`
	PeerID      string           `json:"peerId"`
	RequestID   string           `json:"requestId"`
	Greeting    string           `json:"greeting"`
	Alias       string           `json:"alias"`
	Category    string           `json:"category"`
	Favorite    bool             `json:"favorite"`
	HideStatus  bool             `json:"hideStatus"`
	Settings    *MiniPreferences `json:"settings"`
}

const miniIdentity = `u.id, u.display_name, CASE WHEN u.avatar_file='' THEN '' ELSE '/avatars/'||u.avatar_file END`

func miniPerson(ctx context.Context, q miniQuery, id string) (MiniPerson, error) {
	var p MiniPerson
	err := q.QueryRowContext(ctx, `SELECT `+miniIdentity+` FROM users u WHERE u.id=?`, id).Scan(&p.ID, &p.Name, &p.Avatar)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return p, err
}
func miniBlocked(ctx context.Context, q miniQuery, a, b string) (bool, error) {
	var yes bool
	err := q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM mini_friend_links WHERE blocked=1 AND ((owner_id=? AND peer_id=?) OR (owner_id=? AND peer_id=?)))`, a, b, b, a).Scan(&yes)
	return yes, err
}
func miniAreFriends(ctx context.Context, q miniQuery, a, b string) (bool, error) {
	one, two := orderedUsers(a, b)
	var yes bool
	err := q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM friendships WHERE user_one_id=? AND user_two_id=?)`, one, two).Scan(&yes)
	if err != nil || !yes {
		return false, err
	}
	blocked, err := miniBlocked(ctx, q, a, b)
	return !blocked, err
}
func (s *Store) miniPreferences(ctx context.Context, id string, me *MiniPerson) (MiniPreferences, error) {
	// Allocate a public contact number only on first use. Never expose a login name, mobile or WeChat identity.
	var cfg MiniPreferences
	for i := 0; i < 12; i++ {
		err := s.db.QueryRowContext(ctx, `SELECT code,CASE WHEN status_expires_at>?2 THEN status ELSE '' END,
 searchable,requests,show_status,show_mutual,allow_card,allow_coplayer,muted,status_favorites,auto_accept
 FROM mini_friend_profiles WHERE user_id=?1`, id, time.Now().UnixMilli()).Scan(&me.Code, &cfg.Status, &cfg.Searchable, &cfg.Requests, &cfg.ShowStatus, &cfg.ShowMutual, &cfg.AllowCard, &cfg.AllowCoplayer, &cfg.Muted, &cfg.StatusFavorites, &cfg.AutoAccept)
		if err == nil {
			me.Status = cfg.Status
			return cfg, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return cfg, err
		}
		if _, err = s.db.ExecContext(ctx, `INSERT OR IGNORE INTO mini_friend_profiles(user_id,code) VALUES(?,CAST(100000+abs(random()%900000) AS TEXT))`, id); err != nil {
			return cfg, err
		}
	}
	return cfg, ErrMessageInvalid
}

// Reading the badge does not allocate a public contact number.
func (s *Store) MiniMuted(ctx context.Context, id string) (bool, error) {
	var muted bool
	err := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM mini_friend_profiles WHERE user_id=? AND muted=1)", id).Scan(&muted)
	return muted, err
}

func (s *Store) MiniContactList(ctx context.Context, id string) (MiniContacts, error) {
	c := MiniContacts{Friends: []MiniContact{}, Incoming: []MiniContact{}, Outgoing: []MiniContact{}, Blocked: []MiniContact{}}
	var err error
	if c.Me, err = miniPerson(ctx, s.db, id); err != nil {
		return c, err
	}
	if c.Settings, err = s.miniPreferences(ctx, id, &c.Me); err != nil {
		return c, err
	}
	rows, err := s.db.QueryContext(ctx, `WITH contacts(peer,relation,since,rid) AS (
 SELECT CASE WHEN f.user_one_id=?1 THEN f.user_two_id ELSE f.user_one_id END,'friend',f.created_at,'' FROM friendships f WHERE f.user_one_id=?1 OR f.user_two_id=?1
 UNION ALL SELECT peer_id,'blocked',0,'' FROM mini_friend_links WHERE owner_id=?1 AND blocked=1
 UNION ALL SELECT CASE WHEN r.sender_id=?1 THEN r.recipient_id ELSE r.sender_id END,CASE WHEN r.sender_id=?1 THEN 'outgoing' ELSE 'incoming' END,r.updated_at,r.id FROM friend_requests r WHERE (sender_id=?1 OR recipient_id=?1) AND status='pending')
 SELECT `+miniIdentity+`,c.relation,c.since,c.rid,coalesce(n.greeting,''),coalesce(l.alias,''),coalesce(l.category,''),coalesce(l.favorite,0),coalesce(l.hide_status,0),
 CASE WHEN c.relation='friend' AND p.show_status=1 AND p.status_expires_at>?2
 AND (p.status_favorites=0 OR reverse.favorite=1) AND coalesce(reverse.hide_status,0)=0 THEN p.status ELSE '' END
 FROM contacts c JOIN users u ON u.id=c.peer LEFT JOIN mini_friend_profiles p ON p.user_id=c.peer
 LEFT JOIN mini_friend_notes n ON c.rid=n.request_id LEFT JOIN mini_friend_links l ON l.owner_id=?1 AND l.peer_id=c.peer
 LEFT JOIN mini_friend_links reverse ON reverse.owner_id=c.peer AND reverse.peer_id=?1
 ORDER BY l.favorite DESC,c.since DESC,u.id`, id, time.Now().UnixMilli())
	if err != nil {
		return c, err
	}
	defer rows.Close()
	for rows.Next() {
		var item MiniContact
		if err := rows.Scan(&item.ID, &item.Name, &item.Avatar, &item.Relation, &item.Since, &item.RequestID, &item.Greeting, &item.Alias, &item.Category, &item.Favorite, &item.HideStatus, &item.Status); err != nil {
			return c, err
		}
		switch item.Relation {
		case "friend":
			c.Friends = append(c.Friends, item)
		case "blocked":
			c.Blocked = append(c.Blocked, item)
		case "outgoing":
			c.Outgoing = append(c.Outgoing, item)
		case "incoming":
			c.Incoming = append(c.Incoming, item)
		}
	}
	return c, rows.Err()
}

func (s *Store) MiniLookup(ctx context.Context, viewer, id, code string) (MiniContact, error) {
	var item MiniContact
	if code != "" {
		if len(code) != 6 || strings.Trim(code, "0123456789") != "" {
			return item, ErrNotFound
		}
		err := s.db.QueryRowContext(ctx, `SELECT user_id FROM mini_friend_profiles WHERE code=? AND searchable=1`, code).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return item, ErrNotFound
		}
		if err != nil {
			return item, err
		}
	}
	if id == "" {
		return item, ErrNotFound
	}
	p, err := miniPerson(ctx, s.db, id)
	if err != nil {
		return item, err
	}
	item.MiniPerson = p
	if viewer == id {
		item.Relation = "self"
		_, err = s.miniPreferences(ctx, id, &item.MiniPerson)
		return item, err
	}
	one, two := orderedUsers(viewer, id)
	var mutual bool
	err = s.db.QueryRowContext(ctx, `SELECT
 CASE WHEN a.blocked=1 THEN 'blocked' WHEN b.blocked=1 THEN 'hidden'
 WHEN f.created_at IS NOT NULL THEN 'friend'
 WHEN r.sender_id=?1 THEN 'outgoing' WHEN r.recipient_id=?1 THEN 'incoming'
 WHEN p.requests=0 THEN 'closed' ELSE 'stranger' END,
 coalesce(a.alias,''),coalesce(a.category,''),coalesce(a.favorite,0),coalesce(a.hide_status,0),coalesce(f.created_at,0),
 CASE WHEN p.show_status=1 AND p.status_expires_at>?5 AND (p.status_favorites=0 OR b.favorite=1)
 AND coalesce(b.hide_status,0)=0 AND f.created_at IS NOT NULL THEN p.status ELSE '' END,
 coalesce(r.id,''),coalesce(n.greeting,''),coalesce(p.show_mutual,1)
 FROM users u LEFT JOIN mini_friend_profiles p ON p.user_id=?2
 LEFT JOIN friendships f ON f.user_one_id=?3 AND f.user_two_id=?4
 LEFT JOIN mini_friend_links a ON a.owner_id=?1 AND a.peer_id=?2
 LEFT JOIN mini_friend_links b ON b.owner_id=?2 AND b.peer_id=?1
 LEFT JOIN friend_requests r ON ((r.sender_id=?1 AND r.recipient_id=?2) OR (r.sender_id=?2 AND r.recipient_id=?1)) AND r.status='pending'
 LEFT JOIN mini_friend_notes n ON n.request_id=r.id WHERE u.id=?2`, viewer, id, one, two, time.Now().UnixMilli()).Scan(&item.Relation, &item.Alias, &item.Category, &item.Favorite, &item.HideStatus, &item.Since, &item.Status, &item.RequestID, &item.Greeting, &mutual)
	if err != nil {
		return item, err
	}
	if item.Relation == "hidden" || code != "" && item.Relation == "blocked" {
		return MiniContact{}, ErrNotFound
	}
	if item.Relation != "friend" || !mutual {
		return item, nil
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+miniIdentity+` FROM users u
 JOIN friendships x ON x.user_one_id=min(u.id,?1) AND x.user_two_id=max(u.id,?1)
 JOIN friendships y ON y.user_one_id=min(u.id,?2) AND y.user_two_id=max(u.id,?2)
 LEFT JOIN mini_friend_profiles p ON p.user_id=u.id WHERE coalesce(p.show_mutual,1)=1 ORDER BY u.display_name LIMIT 50`, viewer, id)
	if err != nil {
		return item, err
	}
	defer rows.Close()
	for rows.Next() {
		var f MiniPerson
		if err = rows.Scan(&f.ID, &f.Name, &f.Avatar); err != nil {
			return item, err
		}
		item.Mutual = append(item.Mutual, f)
	}
	return item, rows.Err()
}
func (s *Store) MiniContactCounts(ctx context.Context, id string) (friends, pending int, err error) {
	err = s.db.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM friendships WHERE user_one_id=?1 OR user_two_id=?1),(SELECT count(*) FROM friend_requests WHERE recipient_id=?1 AND status='pending')`, id).Scan(&friends, &pending)
	return
}

func (s *Store) ChangeMiniContact(ctx context.Context, id string, in MiniContactAction) error {
	peer := strings.TrimSpace(in.PeerID)
	if in.Action == "settings" {
		p := in.Settings
		if p == nil || utf8.RuneCountInString(p.Status) > 32 {
			return ErrMessageInvalid
		}
		if _, err := s.miniPreferences(ctx, id, &MiniPerson{}); err != nil {
			return err
		}
		// A separate publish flag keeps an unrelated settings change from
		// resurrecting an expired or newer status on another device.
		status := strings.TrimSpace(p.Status)
		var expiresAt int64
		if p.PublishStatus && status != "" {
			expiresAt = time.Now().Add(24 * time.Hour).UnixMilli()
		}
		_, err := s.db.ExecContext(ctx, `UPDATE mini_friend_profiles SET
 status=CASE WHEN ?1 THEN ?2 ELSE status END,
 status_expires_at=CASE WHEN ?1 THEN ?3 ELSE status_expires_at END,
 searchable=?4,requests=?5,show_status=?6,show_mutual=?7,allow_card=?8,
 allow_coplayer=?9,muted=?10,status_favorites=?11,auto_accept=?12 WHERE user_id=?13`,
			p.PublishStatus, status, expiresAt, p.Searchable, p.Requests, p.ShowStatus, p.ShowMutual,
			p.AllowCard, p.AllowCoplayer, p.Muted, p.StatusFavorites, p.AutoAccept && p.Requests, id)
		return err
	}
	if in.Action == "category" {
		old, next := strings.TrimSpace(in.Category), strings.TrimSpace(in.NewCategory)
		if old == "" || utf8.RuneCountInString(next) > 12 {
			return ErrMessageInvalid
		}
		result, err := s.db.ExecContext(ctx, "UPDATE mini_friend_links SET category=? WHERE owner_id=? AND category=? AND blocked=0", next, id, old)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n == 0 {
			return ErrNotFound
		}
		return nil
	}
	if in.Action == "accept" || in.Action == "reject" {
		_, _, err := s.RespondToFriendRequest(ctx, in.RequestID, id, in.Action == "accept")
		return err
	}
	if in.Action == "cancel" {
		r, err := s.db.ExecContext(ctx, `DELETE FROM friend_requests WHERE sender_id=? AND id=? AND status='pending'`, id, in.RequestID)
		if err != nil {
			return err
		}
		if n, _ := r.RowsAffected(); n != 1 {
			return ErrNotFound
		}
		return nil
	}
	if peer == "" || peer == id {
		return ErrSelfRequest
	}
	if in.Action == "request" {
		greeting := strings.TrimSpace(in.Greeting)
		if utf8.RuneCountInString(greeting) > 80 {
			return ErrMessageInvalid
		}
		_, err := s.createFriendRequest(ctx, id, peer, greeting, true)
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := miniPerson(ctx, tx, peer); err != nil {
		return err
	}
	switch in.Action {
	case "edit", "delete":
		if ok, err := miniAreFriends(ctx, tx, id, peer); err != nil {
			return err
		} else if !ok {
			return ErrForbidden
		}
	case "block", "unblock":
	default:
		return ErrMessageInvalid
	}
	switch in.Action {
	case "edit":
		if utf8.RuneCountInString(in.Alias) > 24 || utf8.RuneCountInString(in.Category) > 12 {
			return ErrMessageInvalid
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO mini_friend_links(owner_id,peer_id,alias,category,favorite,hide_status) VALUES(?,?,?,?,?,?) ON CONFLICT(owner_id,peer_id) DO UPDATE SET alias=excluded.alias,category=excluded.category,favorite=excluded.favorite,hide_status=excluded.hide_status`, id, peer, strings.TrimSpace(in.Alias), strings.TrimSpace(in.Category), in.Favorite, in.HideStatus)
	case "block", "delete":
		one, two := orderedUsers(id, peer)
		if _, err = tx.ExecContext(ctx, `DELETE FROM friendships WHERE user_one_id=? AND user_two_id=?`, one, two); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM friend_requests WHERE (sender_id=?1 AND recipient_id=?2) OR (sender_id=?2 AND recipient_id=?1)`, id, peer); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM mini_friend_links WHERE blocked=0 AND ((owner_id=?1 AND peer_id=?2) OR (owner_id=?2 AND peer_id=?1))`, id, peer); err != nil {
			return err
		}
		if in.Action == "block" {
			_, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO mini_friend_links(owner_id,peer_id,blocked) VALUES(?,?,1)`, id, peer)
		}
	case "unblock":
		_, err = tx.ExecContext(ctx, `DELETE FROM mini_friend_links WHERE owner_id=? AND peer_id=? AND blocked=1`, id, peer)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

// Keep temporary uploads bounded even when a client abandons the composer.
func (s *Store) SaveMiniMedia(ctx context.Context, id, owner, kind, mime string, data []byte) error {
	if err := s.pruneMiniChatMedia(ctx); err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	result, err := s.db.ExecContext(ctx, `INSERT INTO mini_chat_media(id,owner_id,kind,mime,data,created_at)
 SELECT ?,?,?,?,?,? WHERE (SELECT coalesce(sum(length(data)),0) FROM mini_chat_media WHERE owner_id=? AND created_at>?) + ? <= 52428800`, id, owner, kind, mime, data, now, owner, now-86400000, len(data))
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n != 1 {
		return ErrForbidden
	}
	return nil
}
func (s *Store) ReadMiniMedia(ctx context.Context, id, viewer string) (string, []byte, error) {
	if ok, err := s.CanReadMiniMedia(ctx, viewer, id); err != nil {
		return "", nil, err
	} else if !ok {
		return "", nil, ErrForbidden
	}
	var mime string
	var data []byte
	err := s.db.QueryRowContext(ctx, `SELECT mime,data FROM mini_chat_media WHERE id=?`, id).Scan(&mime, &data)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return mime, data, err
}

// A route parameter is a public seat/registration ID. Resolve it only for an
// authenticated participant who actually attended the same session.
func (s *Store) MiniCoplayer(ctx context.Context, actor, meetup, room, member string) (string, error) {
	if member == "" || (meetup == "") == (room == "") {
		return "", ErrMessageInvalid
	}
	var peer string
	var err error
	if meetup != "" {
		err = s.db.QueryRowContext(ctx, `SELECT b.user_id FROM meetups m JOIN meetup_members a ON a.meetup_id=m.id
 JOIN meetup_members b ON b.meetup_id=m.id LEFT JOIN mini_friend_profiles p ON p.user_id=b.user_id
 WHERE coalesce(p.allow_coplayer,1)=1 AND m.id=? AND m.status IN ('started','ended') AND a.present=1 AND b.present=1 AND a.user_id=? AND b.id=?`, meetup, actor, member).Scan(&peer)
	} else {
		err = s.db.QueryRowContext(ctx, `SELECT b.user_id FROM score_rooms r JOIN score_participants a ON a.room_id=r.id
 JOIN score_participants b ON b.room_id=r.id LEFT JOIN score_zjh_seats za ON za.participant_id=a.id LEFT JOIN score_zjh_seats zb ON zb.participant_id=b.id
 LEFT JOIN mini_friend_profiles p ON p.user_id=b.user_id
 WHERE coalesce(p.allow_coplayer,1)=1 AND r.id=? AND r.status IN ('active','settled') AND a.user_id=? AND b.id=? AND b.user_id IS NOT NULL AND a.status='active' AND b.status='active'
 AND coalesce(za.seat_status,'seated')='seated' AND coalesce(zb.seat_status,'seated')='seated'`, room, actor, member).Scan(&peer)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if peer == "" || peer == actor {
		return "", ErrNotFound
	}
	if blocked, err := miniBlocked(ctx, s.db, actor, peer); err != nil {
		return "", err
	} else if blocked {
		return "", ErrNotFound
	}
	return peer, nil
}

type SharedRoom struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	GameType   string `json:"gameType"`
	FinishedAt int64  `json:"finishedAt"`
}

func (s *Store) MiniSharedRooms(ctx context.Context, actor, peer string) ([]SharedRoom, error) {
	if ok, err := miniAreFriends(ctx, s.db, actor, peer); err != nil {
		return nil, err
	} else if !ok {
		return nil, ErrForbidden
	}
	rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT r.id,r.name,r.game_type,r.settled_at FROM score_rooms r
 JOIN score_participants a ON a.room_id=r.id JOIN score_participants b ON b.room_id=r.id
 WHERE a.user_id=? AND b.user_id=? AND a.status='active' AND b.status='active' AND r.status='settled' AND r.settled_at IS NOT NULL
 ORDER BY r.settled_at DESC LIMIT 20`, actor, peer)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []SharedRoom{}
	for rows.Next() {
		var item SharedRoom
		if err = rows.Scan(&item.ID, &item.Title, &item.GameType, &item.FinishedAt); err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	return list, rows.Err()
}
