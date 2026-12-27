package social

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode/utf8"
)

var ErrMiniChatConflict = errors.New("chat state changed")

func miniChatSchema() []string {
	return []string{
		`CREATE INDEX IF NOT EXISTS idx_mini_media_age ON mini_chat_media(created_at)`,
		`CREATE TABLE IF NOT EXISTS mini_chat_groups(
id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,creator_id TEXT NOT NULL,
client_id TEXT, fingerprint TEXT NOT NULL, name TEXT NOT NULL,notice TEXT NOT NULL DEFAULT '',meetup_id TEXT,
token TEXT UNIQUE NOT NULL, expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL,
only_admin INTEGER NOT NULL DEFAULT 0, approval INTEGER NOT NULL DEFAULT 0,qr INTEGER NOT NULL DEFAULT 1,
archived INTEGER NOT NULL DEFAULT 0,closed INTEGER NOT NULL DEFAULT 0, permanent INTEGER NOT NULL DEFAULT 0,
UNIQUE(creator_id,client_id))`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_mini_chat_meet ON mini_chat_groups(meetup_id) WHERE closed=0`,
		`CREATE TABLE IF NOT EXISTS mini_chat_members(
group_id TEXT NOT NULL REFERENCES mini_chat_groups(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
role TEXT NOT NULL,nickname TEXT NOT NULL DEFAULT '',joined_after INTEGER NOT NULL,roster_id TEXT NOT NULL DEFAULT '',inviter TEXT NOT NULL DEFAULT '',
PRIMARY KEY(group_id,user_id))`,
		`CREATE INDEX IF NOT EXISTS idx_mini_chat_member ON mini_chat_members(user_id,role)`,
		`CREATE TABLE IF NOT EXISTS mini_chat_messages(
id INTEGER PRIMARY KEY AUTOINCREMENT,thread TEXT NOT NULL,sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,client_id TEXT NOT NULL,
fingerprint TEXT NOT NULL, kind TEXT NOT NULL,payload TEXT NOT NULL, media_id TEXT NOT NULL,created_at INTEGER NOT NULL,
revoked INTEGER NOT NULL DEFAULT 0,featured INTEGER NOT NULL DEFAULT 0,closed INTEGER NOT NULL DEFAULT 0,
UNIQUE(sender_id,client_id))`,
		`CREATE INDEX IF NOT EXISTS idx_mini_chat_history ON mini_chat_messages(thread,id)`,
		`CREATE INDEX IF NOT EXISTS idx_mini_chat_files ON mini_chat_messages(media_id) WHERE media_id<>''`,
		`CREATE TABLE IF NOT EXISTS mini_chat_state(
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,thread TEXT NOT NULL,peer_id TEXT NOT NULL, group_id TEXT NOT NULL,
last_read INTEGER NOT NULL DEFAULT 0,cleared INTEGER NOT NULL DEFAULT 0,hidden INTEGER NOT NULL DEFAULT 0,
pinned INTEGER NOT NULL DEFAULT 0,muted INTEGER NOT NULL DEFAULT 0,unread INTEGER NOT NULL DEFAULT 0,
PRIMARY KEY(user_id,thread))`,
		`CREATE TABLE IF NOT EXISTS mini_chat_flags(
message_id INTEGER NOT NULL REFERENCES mini_chat_messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
deleted INTEGER NOT NULL DEFAULT 0,response TEXT NOT NULL DEFAULT '',PRIMARY KEY(message_id,user_id))`,
	}
}

type MiniGroupCommand struct {
	Action          string   `json:"action"`
	GroupID         string   `json:"groupId"`
	MeetupID        string   `json:"meetupId"`
	Name            string   `json:"name"`
	Notice          *string  `json:"notice"`
	MemberIDs       []string `json:"memberIds"`
	PeerID          string   `json:"peerId"`
	Enabled         bool     `json:"enabled"`
	Token           string   `json:"token"`
	Approval        *bool    `json:"approval"`
	OnlyAdminInvite *bool    `json:"onlyAdminInvite"`
	QrEnabled       *bool    `json:"qrEnabled"`
	Days            int      `json:"days"`
	ClientID        string   `json:"clientId"`
	Text            string   `json:"text"`
}

type MiniChatTarget struct {
	PeerID  string `json:"peerId,omitempty"`
	GroupID string `json:"groupId,omitempty"`
}

type MiniChatInput struct {
	MiniChatTarget
	ClientID     string   `json:"clientId"`
	Kind         string   `json:"kind"`
	Text         string   `json:"text"`
	ReplyID      int64    `json:"replyId,omitempty"`
	Mentions     []string `json:"mentions,omitempty"`
	Sticker      string   `json:"sticker,omitempty"`
	Caption      string   `json:"caption,omitempty"`
	CaptionStyle string   `json:"captionStyle,omitempty"`
	CaptionSize  int      `json:"captionSize,omitempty"`
	MediaID      string   `json:"mediaId,omitempty"`
	Duration     int      `json:"duration,omitempty"`
	Filename     string   `json:"filename,omitempty"`
	Size         int64    `json:"size,omitempty"`
	MeetupID     string   `json:"meetupId,omitempty"`
	RoomID       string   `json:"roomId,omitempty"`
	ContactID    string   `json:"contactId,omitempty"`
	MemeID       string   `json:"memeId,omitempty"`
	Game         string   `json:"game,omitempty"`
	Invite       string   `json:"invite,omitempty"`
	From         string   `json:"from,omitempty"`
	Options      []string `json:"options,omitempty"`
	Multiple     bool     `json:"multiple,omitempty"`
}

type MiniChatAction struct {
	MiniChatTarget
	Action     string  `json:"action"`
	MessageID  int64   `json:"messageId"`
	Enabled    bool    `json:"enabled"`
	Choices    []int   `json:"choices"`
	Text       string  `json:"text"`
	MessageIDs []int64 `json:"messageIds"`
	ToPeerID   string  `json:"toPeerId"`
	ToGroupID  string  `json:"toGroupId"`
	ClientID   string  `json:"clientId"`
}

type MiniChatMessage struct {
	MiniChatInput
	ID        int64             `json:"id"`
	SenderID  string            `json:"senderId"`
	Sender    MiniPerson        `json:"sender"`
	CreatedAt int64             `json:"createdAt"`
	Revoked   bool              `json:"revoked"`
	Read      bool              `json:"read"`
	Featured  bool              `json:"featured"`
	Closed    bool              `json:"closed"`
	Votes     map[string][]int  `json:"votes"`
	Entries   map[string]string `json:"entries"`
}

type MiniGroupMember struct {
	MiniPerson
	Role     string `json:"role"`
	Nickname string `json:"nickname"`
}

type MiniChatGroup struct {
	createdAt       int64
	roster          map[string]string
	Cancelled       bool              `json:"cancelled"`
	Ended           bool              `json:"ended"`
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	OwnerID         string            `json:"ownerId"`
	MeetupID        string            `json:"meetupId"`
	Notice          string            `json:"notice"`
	Archived        bool              `json:"archived"`
	Closed          bool              `json:"closed"`
	Permanent       bool              `json:"permanent"`
	OnlyAdminInvite bool              `json:"onlyAdminInvite"`
	Approval        bool              `json:"approval"`
	QrEnabled       bool              `json:"qrEnabled"`
	Token           string            `json:"token"`
	ExpiresAt       int64             `json:"expiresAt"`
	Role            string            `json:"role"`
	MemberCount     int               `json:"memberCount"`
	Members         []MiniGroupMember `json:"members"`
	Pending         []MiniPerson      `json:"pending"`
	Invited         []MiniPerson      `json:"invited"`
	Removed         []MiniPerson      `json:"removed"`
}

type MiniThread struct {
	MiniChatTarget
	Peer      *MiniPerson      `json:"peer,omitempty"`
	Group     *MiniChatGroup   `json:"group,omitempty"`
	Unread    int              `json:"unread"`
	Pinned    bool             `json:"pinned"`
	Muted     bool             `json:"muted"`
	Last      *MiniChatMessage `json:"last,omitempty"`
	UpdatedAt int64            `json:"updatedAt"`
	Writable  bool             `json:"writable"`
}

type MiniThreads struct {
	GroupCount  int             `json:"groupCount"`
	Threads     []MiniThread    `json:"threads"`
	Unread      int             `json:"unread"`
	Invitations []MiniChatGroup `json:"invitations"`
}

type MiniHistory struct {
	Messages []MiniChatMessage `json:"messages"`
	HasMore  bool              `json:"hasMore"`
	Thread   MiniThread        `json:"thread"`
}

type chatSession struct {
	ctx    context.Context
	tx     *sql.Tx
	actor  string
	now    int64
	people map[string]MiniPerson
}

func (s *Store) chatTx(ctx context.Context, actor string, write bool, run func(*chatSession) error) error {
	if actor == "" {
		return ErrForbidden
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if write {
		// Acquire the SQLite write lock before checking invitations, membership or read cursors.
		if _, err = tx.ExecContext(ctx, "UPDATE mini_chat_state SET pinned=pinned WHERE 0"); err != nil {
			return err
		}
	}
	c := &chatSession{ctx, tx, actor, time.Now().UnixMilli(), map[string]MiniPerson{}}
	if err = run(c); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	return tx.Commit()
}

func (c *chatSession) exec(query string, args ...any) error {
	_, e := c.tx.ExecContext(c.ctx, query, args...)
	return e
}

func (c *chatSession) row(query string, args ...any) *sql.Row {
	return c.tx.QueryRowContext(c.ctx, query, args...)
}

func (c *chatSession) person(id string) (MiniPerson, error) {
	if p, ok := c.people[id]; ok {
		return p, nil
	}
	p, e := miniPerson(c.ctx, c.tx, id)
	if e == nil {
		c.people[id] = p
	}
	return p, e
}

func miniText(s string, n int) bool {
	return strings.TrimSpace(s) != "" && utf8.ValidString(s) && utf8.RuneCountInString(s) <= n && !strings.ContainsRune(s, 0)
}

func chatActive(r string) bool { return r == "admin" || r == "owner" || r == "member" }

func chatAdmin(r string) bool { return r == "admin" || r == "owner" }

func chatThread(actor string, t MiniChatTarget) string {
	if t.GroupID != "" {
		return "g:" + t.GroupID
	}
	a, b := actor, t.PeerID
	if a > b {
		a, b = b, a
	}
	return "p:" + a + ":" + b
}

func (c *chatSession) ensureState(actor string, t MiniChatTarget) error {
	return c.exec("INSERT OR IGNORE INTO mini_chat_state(user_id,thread,peer_id,group_id) VALUES(?,?,?,?)", actor, chatThread(actor, t), t.PeerID, t.GroupID)
}
