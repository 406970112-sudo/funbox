package score

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"

	"golang.org/x/crypto/bcrypt"
)

// A notice is public to its recipients. No password, actor key, invite, or
// authentication material belongs in either side of the comparison.
type BattleConfig struct {
	Sangong *SangongRules `json:"sangong,omitempty"`
	Title   string        `json:"title"`
	Limit   int           `json:"limit"`
	Cap     int           `json:"cap"`
	BetRule string        `json:"betRule"`
}

type BattleConfigChange struct {
	ID              int64        `json:"id"`
	Host            string       `json:"host"`
	NextHand        int          `json:"nextHand"`
	Before          BattleConfig `json:"before"`
	After           BattleConfig `json:"after"`
	PasswordChanged bool         `json:"passwordChanged,omitempty"`
}

type BattleConfigReader struct {
	ID     int    `json:"id"`
	Name   string `json:"name"`
	Viewer bool   `json:"viewer,omitempty"`
	Read   bool   `json:"read"`
}

type battleConfigUpdate struct {
	BattleConfigChange
	Recipients []BattleConfigReader
}

type BattleConfigNotice struct {
	BattleConfigChange
	Unread  int                  `json:"unread,omitempty"`
	Readers []BattleConfigReader `json:"readers,omitempty"` // Host only.
}

func validBattleConfig(c BattleCommand) bool {
	if c.JokerGame {
		return validBattleName(c.Title, 32) && c.Limit >= 2 && c.Limit <= 4
	}
	if c.SangongGame {
		return validBattleName(c.Title, 12) && c.Limit >= 3 && c.Limit <= 8 && c.Cap >= 1 && c.Cap <= 9999 &&
			c.Sangong != nil && c.Sangong.valid()
	}
	return validBattleName(c.Title, 12) && c.Limit >= 3 && c.Limit <= 8 && c.Cap >= 2 && c.Cap <= 999 &&
		(c.BetRule == "" || c.BetRule == betClassic || c.BetRule == betTiered)
}

// Keep both bcrypt operations outside the write transaction. The command still
// has to pass the room's host, phase and version checks inside that transaction.
func (s *Service) prepareBattlePassword(ctx context.Context, actor string, c BattleCommand) ([]byte, error) {
	if !battlePassword.MatchString(c.Password) || !battleCode.MatchString(c.Code) || !validBattleConfig(c) {
		return nil, ErrInvalidInput
	}
	var raw []byte
	err := s.store.db.QueryRowContext(ctx, "SELECT state FROM battle_rooms WHERE code=?", c.Code).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrRoomNotFound
	}
	if err != nil {
		return nil, err
	}
	var current struct {
		Actors []string
		Hash   []byte
	}
	if err := json.Unmarshal(raw, &current); err != nil {
		return nil, err
	}
	if len(current.Actors) == 0 || current.Actors[0] != actor {
		return nil, ErrForbidden
	}
	if bcrypt.CompareHashAndPassword(current.Hash, []byte(c.Password)) == nil {
		return nil, nil
	}
	return bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
}

func (r *battleRoom) configure(c BattleCommand) error {
	if r.Hand != nil || r.Continue != nil {
		return ErrInvalidState
	}
	if !validBattleConfig(c) || c.Limit < len(r.Members) {
		return ErrInvalidInput
	}
	before := BattleConfig{Title: r.Title, Limit: r.Limit, Cap: r.Cap, BetRule: r.BetRule, Sangong: r.Sangong}
	after := BattleConfig{Title: c.Title, Limit: c.Limit, Cap: c.Cap, BetRule: c.BetRule, Sangong: c.Sangong}
	if r.Sangong != nil && r.Sangong.equal(*c.Sangong) {
		after.Sangong = before.Sangong
	}
	if after.BetRule == "" {
		after.BetRule = before.BetRule
	}
	if before == after && c.passwordHash == nil {
		return ErrInvalidInput
	}
	change := battleConfigUpdate{BattleConfigChange: BattleConfigChange{
		ID: r.Version + 1, Host: r.Members[0].Name, NextHand: len(r.Records) + 1,
		Before: before, After: after, PasswordChanged: c.passwordHash != nil,
	}}
	// Snapshot the audience at save time. Seat indices can change in the lobby.
	active := make(map[int]bool)
	for _, m := range r.Members[1:] {
		change.Recipients = append(change.Recipients, BattleConfigReader{ID: m.ID, Name: m.Name})
		active[m.ID] = true
	}
	for _, w := range r.Watchers {
		change.Recipients = append(change.Recipients, BattleConfigReader{ID: w.ID, Name: w.Name, Viewer: true})
		active[w.ID] = true
	}
	// Keep earlier outstanding notices when multiple socket updates coalesce.
	r.ConfigLog = slices.DeleteFunc(r.ConfigLog, func(entry battleConfigUpdate) bool {
		return !slices.ContainsFunc(entry.Recipients, func(p BattleConfigReader) bool { return active[p.ID] && !p.Read })
	})
	r.ConfigLog = append(r.ConfigLog, change)
	if change.PasswordChanged {
		r.Hash = c.passwordHash
		// Only the host sees this opaque revision. It identifies the save even
		// if sync wins the race with its response or a later save is replayed.
		r.PasswordVersion = c.RequestID
	}
	if before.Cap != after.Cap || before.BetRule != after.BetRule || before.Sangong != after.Sangong {
		// Advance the ready barrier too: a delayed tap on the old rules cannot
		// opt a seat into a hand played with different prices.
		r.returnToLobby()
	}
	r.Title, r.Limit, r.Cap = after.Title, after.Limit, after.Cap
	r.BetRule = after.BetRule
	r.Sangong = after.Sangong
	r.clearFullQueue()
	return nil
}

func (r *battleRoom) configMemberID(i, watcher int) int {
	if watcher >= 0 {
		return r.Watchers[watcher].ID
	}
	return r.Members[i].ID
}

// Only return the first pending change (or the most recent one for review).
// New arrivals should never receive notices addressed to a former occupant.
func (r *battleRoom) configNotice(i, watcher int) *BattleConfigNotice {
	if len(r.ConfigLog) == 0 || r.Final != nil {
		return nil
	}
	last := r.ConfigLog[len(r.ConfigLog)-1]
	review := r.Hand == nil && last.NextHand == len(r.Records)+1
	if i == 0 {
		if !review {
			return nil
		}
		return &BattleConfigNotice{BattleConfigChange: last.BattleConfigChange, Readers: last.Recipients}
	}
	id := r.configMemberID(i, watcher)
	var notice *BattleConfigNotice
	for _, entry := range r.ConfigLog {
		for _, p := range entry.Recipients {
			if p.ID != id {
				continue
			}
			if !p.Read {
				if notice == nil {
					notice = &BattleConfigNotice{BattleConfigChange: entry.BattleConfigChange}
				}
				notice.Unread++
			} else if review && notice == nil && entry.ID == last.ID {
				notice = &BattleConfigNotice{BattleConfigChange: entry.BattleConfigChange}
			}
			break
		}
	}
	return notice
}

func (r *battleRoom) readConfig(i, watcher int, c BattleCommand) error {
	if r.Closed || r.Final != nil {
		return ErrInvalidState
	}
	if i == 0 || (watcher >= 0 && c.Yes) {
		return ErrForbidden
	}
	notice := r.configNotice(i, watcher)
	if notice == nil || notice.Unread == 0 || notice.ID != c.ChangeID {
		return ErrVersionConflict
	}
	// Reading is independent of the other seats. Ready is atomic with the
	// last acknowledgement, and only applies to the original lobby.
	if c.Yes {
		if r.Hand != nil || notice.Unread != 1 || c.Version < r.LobbyVersion || c.Version > r.Version {
			return ErrVersionConflict
		}
		r.Members[i].Ready = true
	}
	id := r.configMemberID(i, watcher)
	for _, entry := range r.ConfigLog {
		if entry.ID == c.ChangeID {
			for j := range entry.Recipients {
				if entry.Recipients[j].ID == id {
					entry.Recipients[j].Read = true
					return nil
				}
			}
		}
	}
	return ErrForbidden
}
