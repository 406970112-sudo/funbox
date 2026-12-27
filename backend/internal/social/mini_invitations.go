package social

import (
	"context"
	"database/sql"
	"errors"
)

// Invitation cards can be followed by unrelated messages. Find the actual
// card, then re-check its thread and the current signup roster before showing it.
type MiniInvitation struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	From     string `json:"from"`
	StartsAt int64  `json:"startsAt"`
	Full     bool   `json:"full"`
}

func (s *Store) MiniInvitations(ctx context.Context, actor string) ([]MiniInvitation, error) {
	invites := []MiniInvitation{}
	err := s.chatTx(ctx, actor, false, func(c *chatSession) error {
		rows, e := c.tx.QueryContext(ctx, `SELECT state.peer_id,state.group_id,m.id,e.id,e.starts_at,u.display_name
 FROM mini_chat_state state JOIN mini_chat_messages m ON m.thread=state.thread AND m.id>state.cleared
 JOIN meetups e ON e.id=json_extract(m.payload,'$.meetupId')
 JOIN users u ON u.id=m.sender_id
 WHERE state.user_id=?1 AND m.kind='meetup' AND m.sender_id!=?1 AND m.revoked=0 AND e.status='open' AND e.starts_at+86400>unixepoch()
 AND NOT EXISTS(SELECT 1 FROM meetup_members r WHERE r.meetup_id=e.id AND r.user_id=?1)
 AND NOT EXISTS(SELECT 1 FROM mini_chat_flags f WHERE f.message_id=m.id AND f.user_id=?1 AND f.deleted=1)
 AND NOT EXISTS(SELECT 1 FROM mini_invite_dismissals d WHERE d.user_id=?1 AND d.meetup_id=e.id AND d.through_id>=m.id)
 ORDER BY m.id DESC LIMIT 100`, actor)
		if e != nil {
			return e
		}
		defer rows.Close()
		seen := map[string]bool{}
		for rows.Next() {
			var t MiniChatTarget
			var mid int64
			var x MiniInvitation
			if e = rows.Scan(&t.PeerID, &t.GroupID, &mid, &x.ID, &x.StartsAt, &x.From); e != nil {
				return e
			}
			if seen[x.ID] {
				continue
			}
			a, err := c.access(t)
			if unreadableChat(err) {
				continue
			}
			if err != nil {
				return err
			}
			if mid <= a.floor || !a.Writable {
				continue
			}
			event, err := c.meetup(x.ID)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}
			if !event.acceptsInvites {
				continue
			}
			x.Title = event.title
			x.Full = event.full
			seen[x.ID] = true
			invites = append(invites, x)
			if len(invites) == 30 {
				break
			}
		}
		return rows.Err()
	})
	return invites, err
}

func (s *Store) DismissMiniInvitation(ctx context.Context, actor, id string) error {
	if !miniText(id, 128) {
		return ErrMessageInvalid
	}
	_, err := s.db.ExecContext(ctx, `INSERT OR REPLACE INTO mini_invite_dismissals(user_id,meetup_id,through_id)
 SELECT ?1,?2,max(m.id) FROM mini_chat_state st JOIN mini_chat_messages m ON m.thread=st.thread
 WHERE st.user_id=?1 AND m.kind='meetup' AND m.sender_id<>?1 AND m.revoked=0 AND json_extract(m.payload,'$.meetupId')=?2 HAVING count(*)>0`, actor, id)
	return err
}
