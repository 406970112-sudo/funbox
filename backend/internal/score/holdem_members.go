package score

import (
	"context"
	"database/sql"
	"slices"
)

// Member IDs live for the lifetime of the room. Only the seat and watcher
// lists grant live access. Release of a seat never erases the member ledger.
type holdemMember struct {
	HoldemTotal
	Actor           string
	PreviousGuest   string `json:",omitempty"` // Only for retries of this member's earlier commands.
	GuestVersion    int64  `json:",omitempty"`
	JoinedAtVersion int64
	MediaRevision   int64
	ReadyVersion    int64
	QueueVersion    int64
	Removed         bool
	Allowed         bool
	Full            bool
}

type holdemRoom struct {
	RematchFrom string       `json:",omitempty"`
	Match       *PointsMatch `json:"match,omitempty"`
	Exits       matchExits   `json:",omitempty"`
	ID          string
	Code        string
	Title       string
	Limit       int
	Rules       HoldemRules
	Phase       string
	Version     int64
	PlayVersion int64
	LobbyID     int64
	Epoch       int64
	CreatedAt   int64
	IdleUntil   int64
	Invite      string `json:"-"`
	Hash        []byte `json:"-"`

	People          map[int]*holdemMember
	Seats           []int
	Watchers        []int
	Queue           []int
	Leaving         []int
	Scheduled       []int
	SettleAfterHand bool

	Completed int
	Deal      *holdemDeal
	Last      *HoldemHand
	Poll      *HoldemPoll
	Final     *HoldemStatement
}

func (r *holdemRoom) id(actor string) int {
	for id, m := range r.People {
		if m.Actor == actor {
			return id
		}
	}
	return 0
}

func (r *holdemRoom) targets(media bool) []string {
	var actors []string
	for _, id := range r.Seats {
		if !media || (!slices.Contains(r.Leaving, id) && !r.Match.exited(id)) {
			actors = append(actors, r.People[id].Actor)
		}
	}
	if !media {
		for _, id := range r.Watchers {
			actors = append(actors, r.People[id].Actor)
		}
	}
	return actors
}

func (r *holdemRoom) profiles(ids []int) []BattleSeat {
	var seats []BattleSeat
	for _, id := range ids {
		seats = append(seats, r.People[id].BattleSeat)
	}
	return seats
}

func (r *holdemRoom) checkName(id int, name string) error {
	if !validBattleName(name, battleNameLimit) {
		return ErrInvalidInput
	}
	for _, ids := range [][]int{r.Seats, r.Watchers} {
		for _, other := range ids {
			if other != id && r.People[other].Name == name {
				return ErrNicknameConflict
			}
		}
	}
	return nil
}

func removeHoldemID(ids []int, id int) []int {
	return slices.DeleteFunc(ids, func(v int) bool { return v == id })
}

func (r *holdemRoom) addSeat(id int) {
	m := r.People[id]
	m.Ready = len(r.Seats) == 0 || r.Phase == "rematch"
	m.JoinedAtVersion = r.Version + 1
	if m.FirstSeat == 0 {
		m.FirstSeat = 1
		for other, p := range r.People {
			if other != id && p.FirstSeat >= m.FirstSeat {
				m.FirstSeat = p.FirstSeat + 1
			}
		}
	}
	m.Avatar = 0
	for slices.ContainsFunc(r.Seats, func(other int) bool { return r.People[other].Avatar == m.Avatar }) {
		m.Avatar++
	}
	r.Seats = append(r.Seats, id)
	r.Watchers = removeHoldemID(r.Watchers, id)
	r.Queue = removeHoldemID(r.Queue, id)
	// Appending in the lobby leaves every existing message seat intact.
	if r.Epoch == 0 || r.Phase != "waiting" {
		r.Epoch++
	}
	if len(r.Seats) == r.Limit {
		for _, w := range r.Watchers {
			r.People[w].Full = true
		}
		r.Watchers, r.Queue = nil, nil
	}
}

func (r *holdemRoom) join(actor string, c HoldemCommand, preset string, authenticated bool, now int64) error {
	if r.terminal() {
		return ErrRoomNotFound
	}
	id := r.id(actor)
	m := r.People[id]
	if m != nil && m.Removed && !m.Allowed {
		return ErrRejoinApproval
	}
	if slices.Contains(r.Seats, id) || (r.Phase != "waiting" && slices.Contains(r.Watchers, id)) {
		// Restore only. No timer extension and no implicit waitlist vote.
		if c.AvatarURL != "" && m.AvatarURL != c.AvatarURL {
			m.AvatarURL, m.AvatarPreset = c.AvatarURL, preset
			r.Version++
		}
		return nil
	}
	if !authenticated {
		return ErrPasswordInvalid
	}
	if len(r.Seats) >= r.Limit {
		return ErrRoomFull
	}
	if r.Phase != "waiting" && !c.Waitlist {
		return ErrInvalidState
	}
	if err := r.checkName(id, c.Name); err != nil {
		return err
	}
	if c.AvatarURL == "" {
		pool := battleRoom{BattleState: BattleState{Members: r.profiles(r.Seats)}}
		if m != nil {
			preset = m.AvatarPreset
		}
		var err error
		if preset, err = pool.drawAvatar(preset); err != nil {
			return err
		}
	}
	if m == nil {
		id = len(r.People) + 1
		m = &holdemMember{Actor: actor}
		r.People[id] = m
	}
	m.Removed, m.Allowed, m.Full = false, false, false
	m.BattleSeat = BattleSeat{ID: id, Name: c.Name, AvatarURL: c.AvatarURL, AvatarPreset: preset}
	m.JoinedAtVersion = r.Version + 1
	if r.Phase == "waiting" {
		r.addSeat(id)
		r.touch(now)
	} else {
		r.Watchers = append(r.Watchers, id)
	}
	r.Version++
	return nil
}

func (r *holdemRoom) drop(id int, removed bool) {
	m := r.People[id]
	m.Removed, m.Allowed = removed, false
	r.Seats = removeHoldemID(r.Seats, id)
	r.Queue = removeHoldemID(r.Queue, id)
	r.Watchers = removeHoldemID(r.Watchers, id)
}

func (r *holdemRoom) lobby() {
	r.Epoch++
	if r.Phase == "waiting" {
		return
	}
	r.LobbyID = r.Version + 1
	r.Phase, r.Poll = "waiting", nil
	for i, id := range r.Seats {
		r.People[id].Ready = i == 0
	}
}

func (r *holdemRoom) manage(c HoldemCommand) error {
	id := c.MemberID
	m := r.People[id]
	if m == nil || id == r.Seats[0] {
		return ErrInvalidInput
	}
	if c.Action == "allowRejoin" {
		if !m.Removed || m.Allowed {
			return ErrInvalidState
		}
		m.Allowed = true
		return nil
	}
	if !slices.Contains(r.Seats, id) {
		return ErrParticipantMissing
	}
	if r.Phase == "playing" {
		if c.HandNo != r.Deal.Number {
			return ErrVersionConflict
		}
		scheduled := slices.Contains(r.Scheduled, id)
		if c.Action == "remove" && !scheduled {
			r.Scheduled = append(r.Scheduled, id)
			return nil
		}
		if c.Action == "undoRemove" && scheduled {
			r.Scheduled = removeHoldemID(r.Scheduled, id)
			return nil
		}
		return ErrInvalidState
	}
	if c.Action != "remove" || r.Phase == "rematch" {
		return ErrInvalidState
	}
	r.drop(id, true)
	r.lobby()
	return nil
}

// Reuse account avatar resolution on a copy of today's seats. A profile
// change updates the room roster, never frozen hand records or turn IDs.
func (r *holdemRoom) refreshHoldemAvatars(ctx context.Context, tx *sql.Tx, actor string, c BattleCommand) (bool, error) {
	i := slices.Index(r.Seats, r.id(actor))
	if i < 0 {
		return false, nil
	}
	roster := battleRoom{BattleState: BattleState{Members: r.profiles(r.Seats)}}
	for _, id := range r.Seats {
		roster.Actors = append(roster.Actors, r.People[id].Actor)
	}
	changed, err := roster.refreshAvatars(ctx, tx, i, c)
	if err != nil || !changed {
		return false, err
	}
	for j, id := range r.Seats {
		r.People[id].BattleSeat = roster.Members[j]
	}
	return true, nil
}
