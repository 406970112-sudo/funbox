package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
)

var ErrMeetupNotFound = errors.New("meetup not found")

type MeetupInput struct {
	Title    string    `json:"title"`
	Kind     string    `json:"kind"`
	StartsAt time.Time `json:"startsAt"`
	Place    string    `json:"place"`
	Capacity int       `json:"capacity"`
	Waitlist bool      `json:"waitlist"`
	Note     string    `json:"note"`
}

type MeetupMember struct {
	ID      string `json:"id"`
	UserID  string `json:"-"`
	Name    string `json:"name"`
	Avatar  string `json:"avatar"`
	Present bool   `json:"present"`
}

type Meetup struct {
	MeetupInput
	ID      string         `json:"id"`
	Status  string         `json:"status"`
	Members []MeetupMember `json:"members"`
	Queue   []MeetupMember `json:"queue"`
	SelfID  string         `json:"selfId,omitempty"`
	RoomID  string         `json:"roomId,omitempty"`
}

func (in MeetupInput) ScoreFeature() string {
	switch in.Kind {
	case "mahjong":
		return "mahjong"
	case "sport", "board":
		return "general"
	default:
		return ""
	}
}

func (s *Service) CreateMeetup(ctx context.Context, actor MeetupMember, requestID string, in MeetupInput) (Meetup, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.Place = strings.TrimSpace(in.Place)
	in.Note = strings.TrimSpace(in.Note)
	switch in.Kind {
	case "mahjong", "sport", "meal", "board", "other":
	default:
		return Meetup{}, ErrInvalidInput
	}
	if requestID == "" || len(requestID) > 100 || actor.UserID == "" ||
		in.Title == "" || in.Place == "" || len([]rune(in.Title)) > 20 ||
		len([]rune(in.Place)) > 60 || len([]rune(in.Note)) > 200 ||
		in.Capacity < 2 || in.Capacity > 50 || (in.Kind == "mahjong" && in.Capacity > 4) ||
		in.StartsAt.IsZero() || in.StartsAt.After(s.now().AddDate(5, 0, 0)) {
		return Meetup{}, ErrInvalidInput
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return Meetup{}, err
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return Meetup{}, err
	}
	defer tx.Rollback()
	id := uuid.NewString()
	res, err := tx.ExecContext(ctx, `INSERT INTO meetups(id,host_id,request_id,details,starts_at) VALUES(?,?,?,?,?) ON CONFLICT(host_id,request_id) DO NOTHING`, id, actor.UserID, requestID, string(raw), in.StartsAt.Unix())
	if err != nil {
		return Meetup{}, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return Meetup{}, err
	}
	if n == 0 {
		var saved string
		if err = tx.QueryRowContext(ctx, "SELECT id,details FROM meetups WHERE host_id=? AND request_id=?", actor.UserID, requestID).Scan(&id, &saved); err != nil {
			return Meetup{}, err
		}
		if saved != string(raw) {
			return Meetup{}, ErrActionIDReused
		}
	} else {
		if !in.StartsAt.After(s.now()) {
			return Meetup{}, ErrInvalidInput
		}
		if err = addMeetupMember(ctx, tx, id, actor); err != nil {
			return Meetup{}, err
		}
	}
	return s.commitMeetup(ctx, tx, id, actor.UserID)
}

func addMeetupMember(ctx context.Context, tx *sql.Tx, id string, actor MeetupMember) error {
	name := strings.TrimSpace(actor.Name)
	if name == "" {
		name = "好友"
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO meetup_members(id,meetup_id,user_id,name,avatar) VALUES(?,?,?,?,?)`, uuid.NewString(), id, actor.UserID, name, actor.Avatar)
	return err
}

func (s *Service) commitMeetup(ctx context.Context, tx *sql.Tx, id, viewer string) (Meetup, error) {
	m, err := s.readMeetup(ctx, tx, id, viewer)
	if err != nil {
		return Meetup{}, err
	}
	if err = tx.Commit(); err != nil {
		return Meetup{}, err
	}
	return m, nil
}

func (s *Service) GetMeetup(ctx context.Context, id, viewer string) (Meetup, error) {
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return Meetup{}, err
	}
	defer tx.Rollback()
	return s.readMeetup(ctx, tx, id, viewer)
}

// The invitation is an unguessable link. Expose membership IDs, never account
// IDs or the score room of someone who was not checked in.
func (s *Service) readMeetup(ctx context.Context, q queryer, id, viewer string) (Meetup, error) {
	m := Meetup{ID: id, Members: []MeetupMember{}, Queue: []MeetupMember{}}
	var raw, roomID, roomStatus string
	err := q.QueryRowContext(ctx, `SELECT m.details,m.status,coalesce(m.room_id,''),coalesce(r.status,'')
 FROM meetups m LEFT JOIN score_rooms r ON r.id=m.room_id WHERE m.id=?`, id).Scan(&raw, &m.Status, &roomID, &roomStatus)
	if errors.Is(err, sql.ErrNoRows) {
		return Meetup{}, ErrMeetupNotFound
	}
	if err != nil {
		return Meetup{}, err
	}
	if err = json.Unmarshal([]byte(raw), &m.MeetupInput); err != nil {
		return Meetup{}, err
	}
	if roomStatus == "settled" || roomStatus == "cancelled" || (roomID == "" && m.Status != "cancelled" && !s.now().Before(m.StartsAt.Add(24*time.Hour))) {
		m.Status = "ended"
	}
	rows, err := q.QueryContext(ctx, `SELECT id,user_id,name,avatar,present FROM meetup_members WHERE meetup_id=? ORDER BY seq`, id)
	if err != nil {
		return Meetup{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var p MeetupMember
		if err = rows.Scan(&p.ID, &p.UserID, &p.Name, &p.Avatar, &p.Present); err != nil {
			return Meetup{}, err
		}
		if p.UserID == viewer {
			m.SelfID = p.ID
			if p.Present && roomStatus != "cancelled" {
				m.RoomID = roomID
			}
		}
		// FIFO makes the next person move up in the same transaction as a withdrawal.
		if len(m.Members) < m.Capacity {
			m.Members = append(m.Members, p)
		} else {
			m.Queue = append(m.Queue, p)
		}
	}
	if err = rows.Err(); err != nil {
		return Meetup{}, err
	}
	if len(m.Members) == 0 {
		return Meetup{}, ErrInvalidState
	}
	return m, nil
}

func (s *Service) ListMeetups(ctx context.Context, viewer string, nextOnly bool) ([]Meetup, error) {
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// List only the viewer's own events. Fetch IDs before reading each roster
	// because the score store uses one SQLite connection.
	query := `SELECT m.id FROM meetup_members p JOIN meetups m ON p.meetup_id=m.id
 LEFT JOIN score_rooms r ON r.id=m.room_id WHERE p.user_id=? `
	current := `(m.status='open' OR (m.status='started' AND (m.room_id IS NULL OR r.status='active'))) AND m.starts_at>?`
	if nextOnly {
		query += " AND " + current + " ORDER BY m.starts_at,m.id LIMIT 1"
	} else {
		query += " ORDER BY CASE WHEN " + current + " THEN m.starts_at END ASC NULLS LAST, m.starts_at DESC,m.id"
	}
	rows, err := tx.QueryContext(ctx, query, viewer, s.now().Add(-24*time.Hour).Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	out := make([]Meetup, 0, len(ids))
	for _, id := range ids {
		m, err := s.readMeetup(ctx, tx, id, viewer)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, nil
}

type MeetupCommand struct {
	Action   string   `json:"action"`
	Roster   []string `json:"roster,omitempty"`
	Present  []string `json:"present,omitempty"`
	MemberID string   `json:"memberId,omitempty"`
}

func (s *Service) ChangeMeetup(ctx context.Context, id string, actor MeetupMember, cmd MeetupCommand) (Meetup, error) {
	if actor.UserID == "" {
		return Meetup{}, ErrUnauthorized
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return Meetup{}, err
	}
	defer tx.Rollback()
	// Reserve the write lock before looking at availability, including across processes.
	if _, err = tx.ExecContext(ctx, "UPDATE meetups SET status=status WHERE id=?", id); err != nil {
		return Meetup{}, err
	}
	m, err := s.readMeetup(ctx, tx, id, actor.UserID)
	if err != nil {
		return Meetup{}, err
	}
	host := m.Members[0].UserID == actor.UserID
	switch cmd.Action {
	case "join", "wait":
		if m.Status != "open" {
			return Meetup{}, ErrInvalidState
		}
		if m.SelfID != "" {
			return m, nil
		}
		full := len(m.Members) == m.Capacity
		if full && !m.Waitlist {
			return Meetup{}, ErrRoomFull
		}
		if full != (cmd.Action == "wait") {
			return Meetup{}, ErrVersionConflict
		}
		err = addMeetupMember(ctx, tx, id, actor)
	case "leave":
		if host {
			return Meetup{}, ErrForbidden
		}
		if m.Status != "open" {
			return Meetup{}, ErrInvalidState
		}
		if m.SelfID == "" {
			return m, nil
		}
		if cmd.MemberID != m.SelfID {
			return Meetup{}, ErrVersionConflict
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM meetup_members WHERE id=?", m.SelfID)
	case "start", "cancel", "finish":
		if !host {
			return Meetup{}, ErrForbidden
		}
		switch cmd.Action {
		case "start":
			if m.Status == "started" {
				return m, nil
			}
			if m.Status != "open" {
				return Meetup{}, ErrInvalidState
			}
			if cmd.Roster != nil {
				actual := make([]string, len(m.Members))
				for i, p := range m.Members {
					actual[i] = p.ID
				}
				if !slices.Equal(cmd.Roster, actual) {
					return Meetup{}, ErrVersionConflict
				}
			}
			err = s.startMeetup(ctx, tx, m, cmd.Present)
		case "cancel":
			if m.Status != "open" {
				return Meetup{}, ErrInvalidState
			}
			_, err = tx.ExecContext(ctx, "UPDATE meetups SET status='cancelled' WHERE id=?", id)
		case "finish":
			if m.Status != "started" || m.ScoreFeature() != "" {
				return Meetup{}, ErrInvalidState
			}
			_, err = tx.ExecContext(ctx, "UPDATE meetups SET status='ended' WHERE id=?", id)
		}
	default:
		return Meetup{}, ErrInvalidInput
	}
	if err != nil {
		return Meetup{}, err
	}
	return s.commitMeetup(ctx, tx, id, actor.UserID)
}

func (s *Service) startMeetup(ctx context.Context, tx *sql.Tx, m Meetup, ids []string) error {
	selected := map[string]bool{}
	for _, id := range ids {
		selected[id] = true
	}
	if len(ids) < 2 || len(ids) != len(selected) || !selected[m.SelfID] {
		return ErrInvalidInput
	}
	var people []MeetupMember
	for _, p := range m.Members {
		if selected[p.ID] {
			people = append(people, p)
		}
	}
	if len(people) != len(ids) {
		return ErrVersionConflict
	}
	var roomID any
	if m.ScoreFeature() != "" {
		id, err := s.meetupRoom(ctx, tx, m, people)
		if err != nil {
			return err
		}
		roomID = id
	}
	for _, p := range people {
		if _, err := tx.ExecContext(ctx, "UPDATE meetup_members SET present=1 WHERE id=?", p.ID); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, "UPDATE meetups SET status='started',room_id=? WHERE id=?", roomID, m.ID)
	return err
}

func (s *Service) meetupRoom(ctx context.Context, tx *sql.Tx, m Meetup, people []MeetupMember) (string, error) {
	now := s.now().UTC()
	roomID := uuid.NewString()
	input := CreateRoomInput{Name: m.Title, Scene: SceneGeneric, GameType: GameTypeGeneric, CentsPerPoint: 100}
	if m.Kind == "mahjong" {
		input.GameType = GameTypeMahjong
		input.MaxPlayers = 4
		input.CapPoints = 10
	}
	used := map[string]bool{}
	for i, p := range people {
		base := []rune(p.Name)
		name := string(base[:min(len(base), 48)])
		for n := 2; used[normalizeDisplayName(name)]; n++ {
			name = fmt.Sprintf("%s·%d", string(base[:min(len(base), 44)]), n)
		}
		used[normalizeDisplayName(name)] = true
		if i == 0 {
			for attempts := 0; ; attempts++ {
				if attempts >= 12 {
					return "", ErrInvalidState
				}
				code, err := randomRoomCode()
				if err != nil {
					return "", err
				}
				// This room becomes active before commit. No code/password join window.
				retry, err := s.insertRoom(ctx, tx, roomID, uuid.NewString(), code, p.UserID, name, input, "", now)
				if err != nil {
					return "", err
				}
				if !retry {
					break
				}
			}
			continue
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO score_participants
 (id,room_id,user_id,display_name,normalized_name,role,status,token_version,joined_at,last_seen_at)
 VALUES(?,?,?,?,?,'guest','active',1,?,?)`, uuid.NewString(), roomID, p.UserID, name, normalizeDisplayName(name), now.Unix(), now.Unix())
		if err != nil {
			return "", err
		}
	}
	room, err := s.loadRoomSnapshot(ctx, tx, roomID)
	if err != nil {
		return "", err
	}
	return roomID, s.activateRoom(ctx, tx, room)
}
