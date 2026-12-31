package score

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math"
	"math/big"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"my-first-expo-app/backend/internal/atelier"
)

type BattleCommand struct {
	AtelierTheme *atelier.Theme `json:"atelierTheme,omitempty"`
	Atelier      *atelier.Store `json:"-"`
	// JokerRules selects the rules on create. On join it advertises the newest supported
	// version, without changing the room's rules. Omitted means legacy V1.
	JokerGame        bool          `json:"-"`
	JokerRules       int           `json:"jokerRules,omitempty"`
	JokerMove        *JokerMove    `json:"jokerMove,omitempty"`
	FinishOnly       bool          `json:"-"` // Server-side entry restriction, never supplied by a client.
	Placement        string        `json:"-"`
	GuestActor       string        `json:"-"` // Verified guest credential for a signed-in restore.
	Sichuan          bool          `json:"-"`
	SangongGame      bool          `json:"-"`
	Sangong          *SangongRules `json:"sangong,omitempty"`
	Wager            int           `json:"wager,omitempty"`
	Rules            *SichuanRules `json:"rules,omitempty"`
	ActionID         int           `json:"actionId,omitempty"`
	Tiles            []int         `json:"tiles,omitempty"`
	PointsMatch      bool          `json:"pointsMatch,omitempty"`
	PropReplyTo      int64         `json:"propReplyTo,omitempty"`
	PropID           string        `json:"propId,omitempty"`
	ExpectedUsePrice *int          `json:"expectedUsePrice,omitempty"`
	TargetSeat       *int          `json:"targetSeat,omitempty"`
	Action           string        `json:"action"`
	Code             string        `json:"code"`
	Invite           string        `json:"invite"`
	Password         string        `json:"password"`
	Title            string        `json:"title"`
	Name             string        `json:"name"`
	AvatarURL        string        `json:"-"` // Supplied only by the authenticated account.
	Limit            int           `json:"limit"`
	Cap              int           `json:"cap"`
	BetRule          string        `json:"betRule,omitempty"`
	Version          int64         `json:"version"`
	RequestID        string        `json:"requestId"`
	Yes              bool          `json:"yes"`
	Poll             int64         `json:"poll"`
	Target           *int          `json:"target"`
	MemberID         int           `json:"memberId"`
	ChangeID         int64         `json:"changeId,omitempty"`
	Waitlist         bool          `json:"waitlist,omitempty"`
	AutoSeat         bool          `json:"autoSeat,omitempty"`
	HandNo           int           `json:"handNo,omitempty"`
	IDs              []int         `json:"ids,omitempty"`
	Price            float64       `json:"price"`
	Cents            int64         `json:"cents"`

	VoiceEpoch         int64               `json:"voiceEpoch,omitempty"`
	ChatAfter          *int64              `json:"chatAfter,omitempty"`
	ChatTarget         *int                `json:"chatTarget,omitempty"`
	Text               string              `json:"text,omitempty"`
	PhraseID           int                 `json:"phraseId,omitempty"`
	Sticker            int                 `json:"sticker,omitempty"`
	LookupAvatarPreset func(string) string `json:"-"`

	passwordHash []byte
}
type BattleTotal struct {
	BattleSeat
	Count  int     `json:"count"`
	Wins   int     `json:"wins"`
	Net    float64 `json:"net"`
	Bonus  float64 `json:"bonus"`
	Amount int64   `json:"amount"`
}
type BattleStatement struct {
	Reason    string        `json:"reason,omitempty"`
	Cents     int64         `json:"cents"`
	SettledAt int64         `json:"settledAt"`
	Excluded  int           `json:"excluded"`
	Rounded   bool          `json:"rounded"`
	Rows      []BattleTotal `json:"rows"`
	Transfers []Transfer    `json:"transfers"`
}
type BattleState struct {
	Sangong   *SangongRules    `json:"sangong,omitempty"`
	Rules     *SichuanRules    `json:"rules,omitempty"`
	Match     *PointsMatch     `json:"match,omitempty"`
	Title     string           `json:"title"`
	Code      string           `json:"code"`
	Limit     int              `json:"limit"`
	Cap       int              `json:"cap"`
	BetRule   string           `json:"betRule"`
	Version   int64            `json:"version"`
	IdleUntil int64            `json:"idleUntil,omitempty"`
	Members   []BattleSeat     `json:"members"`
	Hand      *BattleHand      `json:"hand,omitempty"`
	Continue  *BattlePoll      `json:"rematch,omitempty"`
	Records   []BattleHand     `json:"records"`
	Final     *BattleStatement `json:"final,omitempty"`
	Closed    bool             `json:"closed,omitempty"`

	// Only when the last seated name differs from the last completed hand.
	DepartedNames map[int]string `json:"departedNames,omitempty"`
}

// Only BattleView may cross the network. Private identities and unsanitized cards
// are persisted together in a single versioned SQLite row.
type battleRoom struct {
	rematchOrigin
	Joker   *jokerDeal   `json:",omitempty"`
	Mahjong *sichuanDeal `json:",omitempty"`
	BattleState
	Exits    matchExits `json:",omitempty"`
	Actors   []string
	Watchers []battleWatcher `json:",omitempty"`

	ConfigLog       []battleConfigUpdate `json:",omitempty"`
	PasswordVersion string               `json:",omitempty"`
	// Queue, next-deal, read-receipt and off-turn look updates preserve the acting price.
	WaitBase     int64 `json:",omitempty"`
	NextID       int
	LobbyVersion int64
	ChatVersion  int64 // Seat removals invalidate message indices independently of ready requests.
	ChatID       string
	Secret       string
	Hash         []byte
	// Absent in rooms saved before the direction change. Switch only on a new deal.
	Counterclockwise bool
	// Actor keys never leave this persisted record.
	DepartedIDs map[string]int `json:",omitempty"`
	Removed     map[string]BattleRemoval
	Scheduled   []int
}
type BattleRemoval struct {
	BattleSeat
	Allowed bool `json:"allowed"`
}
type BattleView struct {
	Joker        *JokerView `json:"joker,omitempty"`
	Table        any        `json:"table,omitempty"`
	Auto         bool       `json:"auto,omitempty"`
	TrusteeAt    int64      `json:"trusteeAt,omitempty"`
	MatchID      int        `json:"matchId,omitempty"`
	MatchPreview bool       `json:"matchPreview,omitempty"`
	HostName     string     `json:"hostName,omitempty"`
	BattleState
	ConfigNotice    *BattleConfigNotice `json:"configNotice,omitempty"`
	WatchCount      int                 `json:"watchCount,omitempty"`
	PasswordVersion string              `json:"passwordVersion,omitempty"`

	Viewer         *BattleSeat     `json:"viewer,omitempty"`
	NextSeats      []BattleSeat    `json:"nextSeats,omitempty"`
	Waiting        []BattleSeat    `json:"waiting,omitempty"`
	WaitBase       int64           `json:"waitBase,omitempty"`
	RemovedMembers []BattleRemoval `json:"removedMembers,omitempty"`
	Scheduled      []int           `json:"scheduled,omitempty"`
	Kicked         bool            `json:"kicked,omitempty"`
	ChatID         string          `json:"chatId,omitempty"`
	ChatEnabled    bool            `json:"chatEnabled,omitempty"`
	Messages       []BattleMessage `json:"messages,omitempty"`
	VoiceEpoch     int64           `json:"voiceEpoch,omitempty"`
	Me             int             `json:"me"`
	Invite         string          `json:"invite,omitempty"`
	Now            int64           `json:"now"`
	Left           bool            `json:"left,omitempty"`
}

func (r *battleRoom) view(i int, now int64) BattleView {
	return r.roomView(i, -1, now)
}

func (h *BattleHand) visibleCards(viewer int) []bool {
	visible := make([]bool, len(h.Players))
	if viewer < 0 || viewer >= len(h.Players) {
		return visible
	}
	visible[viewer] = h.Turn < 0 || h.Players[viewer].Seen
	if h.Turn >= 0 {
		return visible
	}

	// A unanimous vote and the capped-round limit both reveal the remaining hands.
	if active := h.active(); len(active) > 1 {
		for _, seat := range active {
			visible[seat] = true
		}
	}
	// Both duel participants see each other's cards. Only the duel
	// immediately followed by the pot award is public to the table.
	for k, e := range h.Events {
		if e.Kind != "duel" || e.Seat < 0 || e.Seat >= len(visible) || e.Target < 0 || e.Target >= len(visible) {
			continue
		}
		finalDuel := k+1 < len(h.Events) && h.Events[k+1].Kind == "pot"
		if finalDuel || e.Seat == viewer || e.Target == viewer {
			visible[e.Seat], visible[e.Target] = true, true
		}
	}
	return visible
}

func (r *battleRoom) exitView(id int, now int64) BattleView {
	m := r.Exits.view(r.Match, id)
	state := BattleState{
		Code: r.Code, Title: r.Title, Version: r.Version, Match: m, Rules: r.Rules, Sangong: r.Sangong,
		Cap: r.Cap, BetRule: r.BetRule, Limit: r.Limit,
		Records: r.Records[:min(len(r.Records), m.Players[id].ExitHand)],
	}
	return BattleView{BattleState: state, Me: -1, MatchID: id, Now: now}
}

func (r *battleRoom) roomView(i, watcher int, now int64) BattleView {
	if (i < 0 && watcher < 0) || r.Closed || (watcher >= 0 && r.Final != nil) {
		return BattleView{BattleState: BattleState{Code: r.Code, Version: r.Version}, Left: true, Now: now}
	}
	v := BattleView{BattleState: r.BattleState, Me: i, Now: now, WaitBase: r.WaitBase, Joker: r.jokerView(i)}
	if r.Match != nil && i >= 0 {
		v.MatchID = r.Members[i].ID
		if r.Match.exited(v.MatchID) {
			return r.exitView(v.MatchID, now)
		}
		v.Match = r.Match.visible(v.MatchID)
		if r.Match.Done {
			v.Hand = nil
			return v
		}
	}
	if watcher >= 0 {
		profile := r.Watchers[watcher].BattleSeat
		v.Viewer = &profile
	}
	for _, w := range r.Watchers {
		if w.NextSeat {
			v.NextSeats = append(v.NextSeats, w.BattleSeat)
		} else if w.Queued {
			v.Waiting = append(v.Waiting, w.BattleSeat)
		}
	}
	if i == 0 && r.Final == nil {
		v.WatchCount = len(r.Watchers)
		v.PasswordVersion = r.PasswordVersion
		v.Invite = r.Secret
		v.Scheduled = r.Scheduled
		for actor, member := range r.Removed {
			if member.Allowed && r.watcher(actor) >= 0 {
				continue
			}
			v.RemovedMembers = append(v.RemovedMembers, member)
		}
		slices.SortFunc(v.RemovedMembers, func(a, b BattleRemoval) int { return a.ID - b.ID })
	}
	v.ConfigNotice = r.configNotice(i, watcher)
	if i >= 0 && r.Final == nil {
		v.ChatEnabled = true
		v.ChatID = r.ChatID
		v.VoiceEpoch = max(r.LobbyVersion, r.ChatVersion)
	}
	if r.Joker != nil {
		if r.Hand != nil {
			v.Invite = ""
			if r.Joker.Players[i].Phase == "left" {
				v.ChatEnabled = false
				v.ChatID = ""
				v.VoiceEpoch = 0
			}
		}
		return v
	}
	if r.Rules != nil {
		if r.Mahjong != nil && i >= 0 && i < 4 && r.Hand != nil {
			v.Table = r.Mahjong.Hand.view(i)
			v.Auto = r.Mahjong.Auto[i]
			for j, enabled := range r.Mahjong.Auto {
				if enabled {
					if actions, _ := r.Mahjong.Hand.legal(j); len(actions) > 0 {
						v.TrusteeAt = r.Mahjong.NextAuto
						break
					}
				}
			}
		}
		return v
	}
	if r.Hand != nil {
		h := *r.Hand
		if r.Sangong != nil {
			h.Players = slices.Clone(h.Players)
			// A private peek is local to this seat. It must not mark the
			// hand seen, reveal the rank, emit an event or advance a version.
			dealt := h.Sangong.canReveal(now)
			for j := range h.Players {
				if !h.Players[j].Seen && !(dealt && i == j) {
					h.Players[j].Cards = nil
				}
			}
			v.Hand = &h
			return v
		}
		if i < 0 {
			h.Choosing = false
			h.Vote = nil
		}
		visible := h.visibleCards(i)
		h.Players = slices.Clone(h.Players)
		for j := range h.Players {
			p := &h.Players[j]
			if visible[j] {
				p.Kind = battleKinds[battleRank(p.Cards)[0]]
			} else {
				p.Cards = nil
				p.Kind = ""
			}
		}
		v.Hand = &h
	}
	return v
}

func validBattleName(name string, limit int) bool {
	return name != "" && utf8.RuneCountInString(name) <= limit && strings.IndexFunc(name, unicode.IsControl) < 0
}

var battlePassword = regexp.MustCompile("^[0-9]{4,6}$")
var battleCode = regexp.MustCompile("^[0-9]{6}$")

const battleNameLimit = 32 // Match the account display name limit.

func (r *battleRoom) drawAvatar(preferred string) (string, error) {
	available := slices.Clone(battleAvatarPresets)
	for _, seat := range r.Members {
		if seat.AvatarURL != "" {
			continue
		}
		used := seat.AvatarPreset
		if !slices.Contains(battleAvatarPresets, used) {
			// Match the client's fallback for older rooms and retired presets.
			used = battleAvatarPresets[seat.Avatar]
		}
		available = slices.DeleteFunc(available, func(id string) bool { return id == used })
	}
	// Prefer a different image from other visitors where possible.
	free := slices.DeleteFunc(slices.Clone(available), func(id string) bool {
		return slices.ContainsFunc(r.Watchers, func(w battleWatcher) bool { return w.AvatarURL == "" && w.AvatarPreset == id })
	})
	if len(free) > 0 {
		available = free
	}
	if slices.Contains(available, preferred) {
		return preferred, nil
	}
	return pickBattleAvatar(available)
}

func pickBattleAvatar(available []string) (string, error) {
	pick, err := rand.Int(rand.Reader, big.NewInt(int64(len(available))))
	if err != nil {
		return "", err
	}
	return available[pick.Int64()], nil
}

func (r *battleRoom) add(actor, name, avatarURL string) error {
	if r.Hand != nil {
		return ErrInvalidState
	}
	seat, err := r.newSeat(actor, name, avatarURL)
	if err != nil {
		return err
	}
	r.seat(actor, seat)
	return nil
}

func (r *battleRoom) newSeat(actor, name, avatarURL string) (BattleSeat, error) {
	former, returning := r.Removed[actor]
	if returning {
		if !former.Allowed {
			return BattleSeat{}, ErrRejoinApproval
		}
		name = former.Name
	}
	if r.Final != nil || r.Closed {
		return BattleSeat{}, ErrInvalidState
	}
	if r.openSeats() <= 0 {
		return BattleSeat{}, ErrRoomFull
	}
	if !validBattleName(name, battleNameLimit) {
		return BattleSeat{}, ErrInvalidInput
	}
	if slices.ContainsFunc(r.Members, func(m BattleSeat) bool { return m.Name == name }) {
		return BattleSeat{}, ErrNicknameConflict
	}
	if r.reservedName(actor, name) {
		return BattleSeat{}, ErrNicknameConflict
	}
	seat := BattleSeat{ID: r.NextID + 1, Name: name, Ready: len(r.Members) == 0, AvatarURL: avatarURL}
	if avatarURL == "" {
		preset, err := r.drawAvatar(former.AvatarPreset)
		if err != nil {
			return BattleSeat{}, err
		}
		seat.AvatarPreset = preset
	}
	if returning {
		seat.ID = former.ID
	} else if id, ok := r.DepartedIDs[actor]; ok {
		seat.ID = id
	} else {
		r.NextID = seat.ID
	}
	return seat, nil
}

// BattleSummary rounds only after adding up the entire room. Split fractional
// cents in initial seating order, keeping the statement balanced to the cent.
func BattleSummary(records []BattleHand, cents, now int64) (*BattleStatement, error) {
	if cents < 1 || cents > 1000000 || len(records) == 0 {
		return nil, ErrInvalidInput
	}
	s := &BattleStatement{Cents: cents, SettledAt: now}
	pos := map[int]int{}
	for _, h := range records {
		for _, p := range h.Players {
			idx, ok := pos[p.ID]
			if !ok {
				idx = len(s.Rows)
				pos[p.ID] = idx
				s.Rows = append(s.Rows, BattleTotal{})
			}
			row := &s.Rows[idx]
			// Keep the original settlement order, with the player's latest profile.
			row.BattleSeat = p.BattleSeat
			row.Net += p.Net
			row.Bonus += p.Bonus
			row.Count++
			if p.Won {
				row.Wins++
			}
		}
	}
	var sum int64
	var fractions []int
	balances := map[string]int64{}
	var order []string
	for i := range s.Rows {
		p := &s.Rows[i]
		exact := p.Net * float64(cents)
		if math.Abs(exact) > 1<<51 {
			return nil, ErrInvalidInput
		}
		p.Amount = int64(math.Floor(exact))
		if float64(p.Amount) != exact {
			fractions = append(fractions, i)
		}
		sum += p.Amount
	}
	if int64(len(fractions)) != -sum*2 {
		return nil, ErrBalancesNotZero
	}
	s.Rounded = len(fractions) > 0
	for _, i := range fractions[:-sum] {
		s.Rows[i].Amount++
	}
	for _, p := range s.Rows {
		id := strconv.Itoa(p.ID)
		balances[id] = p.Amount
		order = append(order, id)
	}
	var err error
	s.Transfers, err = SettlementTransfers(balances, order)
	slices.SortStableFunc(s.Rows, func(a, b BattleTotal) int {
		if a.Net > b.Net {
			return -1
		}
		if a.Net < b.Net {
			return 1
		}
		return 0
	})
	return s, err
}

func (r *battleRoom) canReplyToRematch(i int, poll int64) bool {
	v := r.Continue
	return r.Hand != nil && r.Hand.Turn < 0 && v != nil && v.ID == poll && v.No < 0 && !slices.Contains(v.Yes, i)
}

func (r *battleRoom) returnToLobby() {
	r.Mahjong = nil
	r.Hand = nil
	r.Continue = nil
	r.LobbyVersion = r.Version + 1
	for j := range r.Members {
		r.Members[j].Ready = j == 0
	}
	// A returning player prepared for the upcoming deal, not the old one.
	for i := 0; i < len(r.Watchers); {
		if r.Watchers[i].NextSeat {
			r.seatWatcher(i)
		} else {
			i++
		}
	}
}

func (r *battleRoom) apply(i int, c BattleCommand, now int64) error {
	if i < 0 {
		return ErrForbidden
	}
	if r.Final != nil || r.Closed {
		return ErrInvalidState
	}
	if r.Match != nil && r.Hand != nil {
		switch c.Action {
		case "rematch", "respond", "cancelRematch", "settle", "leave":
			return r.matchCommand(i, c, now)
		}
	}
	// Another player's acceptance advances the version, but not the invitation.
	rematchExit := c.Action == "leave" && c.Poll != 0
	// A look can cross a bet or turn change only when explicitly bound to this deal.
	sameDealLook := c.Action == "look" && r.Hand != nil && c.HandNo == r.Hand.Number && c.Version > 0 && c.Version <= r.Version
	if !sameDealLook && !rematchExit && c.Action != "respond" && c.Action != "vote" && c.Action != "ready" && c.Version != r.Version &&
		(r.WaitBase == 0 || c.Version < r.WaitBase || c.Version > r.Version) {
		return ErrVersionConflict
	}
	if r.Match != nil && r.Hand != nil {
		switch c.Action {
		case "look", "fold", "call", "compare", "raise", "propose", "vote":
			if p := r.Match.Players[r.Members[i].ID]; p.Exit != "" || p.Leaving {
				return ErrForbidden
			}
			return r.move(i, c, now)
		default:
			return ErrInvalidState
		}
	}
	if i != 0 && slices.Contains([]string{"start", "return", "rematch", "settle", "close", "configure"}, c.Action) {
		return ErrForbidden
	}
	switch c.Action {
	case "configure":
		return r.configure(c)
	case "remove", "undoRemove", "allowRejoin":
		return r.manageMember(i, c)
	case "rename":
		if r.Hand != nil || !validBattleName(c.Name, battleNameLimit) {
			return ErrInvalidInput
		}
		if r.reservedName(r.Actors[i], c.Name) {
			return ErrNicknameConflict
		}
		for j, m := range r.Members {
			if j != i && m.Name == c.Name {
				return ErrNicknameConflict
			}
		}
		r.Members[i].Name = c.Name
	case "ready", "leave":
		if i == 0 {
			return ErrInvalidState
		}
		if rematchExit {
			if !r.canReplyToRematch(i, c.Poll) {
				return ErrVersionConflict
			}
			// End the poll before changing seat indices. Records retain the original players.
			r.returnToLobby()
		} else if r.Hand != nil {
			return ErrInvalidState
		}
		if c.Action == "ready" {
			// Other seats can ready concurrently, but a stale request from a
			// previous lobby must never opt a player into another hand.
			if c.Version < r.LobbyVersion || c.Version > r.Version {
				return ErrVersionConflict
			}
			r.Members[i].Ready = c.Yes
		} else {
			r.leaveSeat(i)
		}
	case "start":
		if r.Hand != nil || len(r.Members) < 3 || slices.ContainsFunc(r.Members, func(p BattleSeat) bool { return !p.Ready }) {
			return ErrInvalidState
		}
		return r.deal(now)
	case "return", "rematch", "respond":
		if r.Hand == nil || r.Hand.Turn >= 0 {
			return ErrInvalidState
		}
		switch c.Action {
		case "return":
			r.returnToLobby()
		case "rematch":
			if r.Continue != nil && r.Continue.No < 0 {
				return ErrInvalidState
			}
			return r.inviteWaiting(c.IDs, now)
		case "respond":
			if !r.canReplyToRematch(i, c.Poll) {
				return ErrVersionConflict
			}
			v := r.Continue
			if !c.Yes {
				v.No = i
				v.Invited, v.Accepted = nil, nil
				return nil
			}
			v.Yes = append(v.Yes, i)
			return r.tryRematch(now)
		}
	case "close":
		if len(r.Records) != 0 {
			return ErrInvalidState
		}
		r.Closed = true
		r.Secret = ""
		r.Hand = nil
	case "settle":
		return r.settle(c.Cents, now, "manual")
	default:
		return r.move(i, c, now)
	}
	return nil
}

func (r *battleRoom) settle(cents, now int64, reason string) error {
	final, err := BattleSummary(r.Records, cents, now)
	if err != nil {
		return err
	}
	// A player may rename or rejoin without playing another hand.
	for i := range final.Rows {
		row := &final.Rows[i]
		if j := slices.IndexFunc(r.Members, func(m BattleSeat) bool { return m.ID == row.ID }); j >= 0 {
			row.BattleSeat = r.Members[j]
		} else if name, ok := r.DepartedNames[row.ID]; ok {
			row.Name = name
		}
	}
	if r.Hand != nil && r.Hand.Turn >= 0 {
		final.Excluded = r.Hand.Number
	}
	r.applyRemovals()
	if r.Match != nil {
		slices.SortStableFunc(final.Rows, func(a, b BattleTotal) int {
			return r.Match.stack(b.ID) - r.Match.stack(a.ID)
		})
		final.Cents = 0
		final.Transfers = nil
		for i := range final.Rows {
			final.Rows[i].Amount = 0
		}
	}
	if r.Rules != nil {
		final.Cents = 0
		final.Transfers = nil
		for i := range final.Rows {
			final.Rows[i].Amount = 0
		}
		// An automatic match settlement clears the table in the same
		// transaction. Preserve just the public reveal of the last hand,
		// within the records already bounded by each player's exit hand.
		if d := r.Mahjong; d != nil && d.Hand.Done && d.Hand.Number == len(r.Records) {
			result := d.Hand.view(-1).(SichuanHandView)
			r.Records[len(r.Records)-1].Result = &result
		}
		r.Mahjong = nil
	}
	final.Reason = reason
	r.Final = final
	r.Hand = nil
	r.Continue = nil
	r.Secret = ""
	return nil
}

func newBattle(c BattleCommand, actor string) (*battleRoom, error) {
	if !validBattleConfig(c) || !battlePassword.MatchString(c.Password) {
		return nil, ErrInvalidInput
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	var invitation [16]byte
	if _, err = rand.Read(invitation[:]); err != nil {
		return nil, err
	}
	// New clients explicitly send their selection. Older clients only know double bets.
	if c.BetRule == "" {
		c.BetRule = betClassic
	}
	r := &battleRoom{ChatID: uuid.NewString(), BattleState: BattleState{Title: c.Title, Limit: c.Limit, Cap: c.Cap, BetRule: c.BetRule, Records: []BattleHand{}}, Hash: hash, Secret: base64.RawURLEncoding.EncodeToString(invitation[:])}
	if c.Sichuan {
		r.Rules = c.Rules
	}
	if c.SangongGame {
		r.Sangong = c.Sangong
	}
	if c.JokerGame {
		r.Joker = &jokerDeal{Rules: c.JokerRules}
	}
	if c.PointsMatch {
		r.Match = newPointsMatch()
	}
	return r, r.add(actor, c.Name, c.AvatarURL)
}

const battleLifetime = 7 * 24 * time.Hour

// Battle processes timeouts and commands under the same transaction. An old
// command cannot consume the next player's turn, even after a server restart.
func (s *Service) Battle(ctx context.Context, actor string, c BattleCommand) (BattleView, []string, error) {
	var empty BattleView
	if actor == "" || c.Action == "" || len(c.RequestID) > 96 || c.Action != "sync" && c.RequestID == "" {
		return empty, nil, ErrInvalidInput
	}
	if c.AtelierTheme != nil && (c.Action != "start" || c.Sichuan || c.JokerGame || c.SangongGame || c.Atelier == nil || !strings.HasPrefix(actor, "u:")) {
		return empty, nil, atelier.ErrInvalid
	}
	if c.JokerMove != nil && (!c.JokerGame || c.Action != "move") {
		return empty, nil, ErrInvalidInput
	}
	if c.JokerRules != 0 && (!c.JokerGame || c.JokerRules != jokerTourRules || c.Action != "create" && c.Action != "join") {
		return empty, nil, ErrInvalidInput
	}
	if c.JokerGame {
		if c.Sichuan || c.SangongGame || c.Sangong != nil || c.Rules != nil || c.Cents != 0 || c.Price != 0 || c.Wager != 0 || c.BetRule != "" || c.Cap != 0 {
			return empty, nil, ErrInvalidInput
		}
		switch c.Action {
		case "create", "join", "sync", "start", "ready", "move", "leave", "remove", "allowRejoin", "close", "rename":
		default:
			return empty, nil, ErrInvalidInput
		}
		c.Waitlist, c.AutoSeat = false, false
	} else if c.SangongGame {
		if c.Sichuan || c.Rules != nil || c.ActionID != 0 || len(c.Tiles) != 0 || c.BetRule != "" {
			return empty, nil, ErrInvalidInput
		}
		if c.Action == "create" {
			if c.Limit == 0 {
				c.Limit = 6
			}
			if c.Cap == 0 {
				c.Cap = 20
			}
			if c.Sangong == nil {
				c.Sangong = &SangongRules{Bank: "nine"}
			}
		}
		if c.Sangong != nil {
			// Normalization must not mutate the caller's reusable settings.
			rules := c.Sangong.snapshot()
			if c.Action == "create" && c.PointsMatch {
				rules.Timed = true
			}
			c.Sangong = &rules
		}
		c.Waitlist, c.AutoSeat = false, false
	} else if c.Sangong != nil || c.Wager != 0 {
		return empty, nil, ErrInvalidInput
	} else if c.Sichuan {
		if (c.Action == "create" || c.Action == "configure") && (c.Rules == nil || !c.Rules.valid()) {
			return empty, nil, ErrInvalidInput
		}
		c.Limit, c.Cap, c.BetRule = 4, 10, betClassic
		c.Waitlist, c.AutoSeat = false, false
	} else if c.Rules != nil || c.ActionID != 0 || len(c.Tiles) > 0 {
		return empty, nil, ErrInvalidInput
	}
	c.Name = strings.TrimSpace(c.Name)
	c.Title = strings.TrimSpace(c.Title)
	// Hashing a password must not occupy the single score database connection
	// while players at other tables are acting against a deadline.
	var fresh *battleRoom
	if c.Action == "configure" && c.Password != "" {
		var err error
		c.passwordHash, err = s.prepareBattlePassword(ctx, actor, c)
		if err != nil {
			return empty, nil, err
		}
	}
	if c.Action == "create" && c.PointsMatch && !strings.HasPrefix(actor, "u:") {
		return empty, nil, ErrUnauthorized
	}
	if c.Action == "create" {
		var err error
		fresh, err = newBattle(c, actor)
		if err != nil {
			return empty, nil, err
		}
	}
	tx, err := s.store.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, nil, err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	var r battleRoom
	replay := false
	if c.Action != "sync" {
		var action, code string
		err = tx.QueryRowContext(ctx, "SELECT action,code FROM battle_receipts WHERE actor=? AND request_id=?", actor, c.RequestID).Scan(&action, &code)
		if err == nil {
			if action != c.Action || c.Code != "" && code != c.Code {
				return empty, nil, ErrActionIDReused
			}
			c.Code = code
			replay = true
		} else if !errors.Is(err, sql.ErrNoRows) {
			return empty, nil, err
		}
	}
	creating := c.Action == "create" && !replay
	if creating {
		r = *fresh
		// A restart may leave unswept games past the retention cutoff.
		if err = expireBattleRooms(ctx, tx, now); err != nil {
			return empty, nil, err
		}
		if _, err = tx.ExecContext(ctx, "DELETE FROM battle_receipts WHERE code IN (SELECT code FROM battle_rooms WHERE expires_at<=?)", now); err != nil {
			return empty, nil, err
		}
		if _, err = tx.ExecContext(ctx, "DELETE FROM battle_rooms WHERE expires_at<=?", now); err != nil {
			return empty, nil, err
		}
		r.Code, err = nextBattleCode(ctx, tx)
		if err != nil {
			return empty, nil, err
		}
	} else {
		var raw []byte
		var deadline sql.NullInt64
		// An invitation can restore a visitor's own seat without joining as a new player.
		if (c.Action == "join" || c.Action == "sync") && c.Invite != "" && !replay {
			err = tx.QueryRowContext(ctx, "SELECT state,idle_until_ms FROM battle_rooms WHERE invitation=? AND expires_at>?", c.Invite, now).Scan(&raw, &deadline)
		} else {
			if !battleCode.MatchString(c.Code) {
				return empty, nil, ErrInvalidInput
			}
			err = tx.QueryRowContext(ctx, `SELECT state,idle_until_ms FROM battle_rooms WHERE code=? AND expires_at>?
				AND (invitation IS NOT NULL OR idle_until_ms IS NULL)`, c.Code, now).Scan(&raw, &deadline)
		}
		if errors.Is(err, sql.ErrNoRows) {
			return empty, nil, ErrRoomNotFound
		}
		if err != nil {
			return empty, nil, err
		}
		if err = json.Unmarshal(raw, &r); err != nil {
			return empty, nil, err
		}
		if (r.Rules != nil) != c.Sichuan || (r.Sangong != nil) != c.SangongGame || (r.Joker != nil) != c.JokerGame {
			return empty, nil, ErrRoomNotFound
		}
		if r.BetRule == "" {
			r.BetRule = betClassic
		}
		r.IdleUntil = deadline.Int64
		expired := deadline.Valid && deadline.Int64 <= now
		// Already settled (or idle before login): read the guest statement
		// with the original proof, without changing ownership or game history.
		if (expired || r.Final != nil) && r.Match == nil && c.Action == "sync" && c.Invite == "" &&
			c.canClaimGuest(actor) && !r.hasActor(actor) {
			actor = c.GuestActor
		}
		if expired {
			// Finalize before rejecting a late command. Only a seated player's
			// code-based sync may read the statement through this expired room.
			if err = r.closeIdle(ctx, tx); err != nil {
				return empty, nil, err
			}
			if err = tx.Commit(); err != nil {
				return empty, nil, err
			}
			if c.Action != "sync" || c.Invite != "" || r.Final == nil {
				return empty, nil, ErrRoomNotFound
			}
			i := slices.Index(r.Actors, actor)
			if id := r.DepartedIDs[actor]; r.Match.exited(id) {
				return r.exitView(id, now), nil, nil
			}
			if i < 0 {
				return empty, nil, ErrForbidden
			}
			return r.view(i, now), nil, nil
		}
	}
	claimed := !replay && c.canClaimGuest(actor) && r.claimGuest(actor, c.GuestActor)
	i, watcher := slices.Index(r.Actors, actor), r.watcher(actor)
	if id := r.DepartedIDs[actor]; r.Match.exited(id) && (c.Action == "sync" || replay) {
		return r.exitView(id, now), nil, nil
	}
	if c.FinishOnly {
		// No previews, spectators or automatic seats. An unstarted table may
		// still release its players' points by leaving or closing. A private
		// Sangong table without a timer can also close a stalled first hand.
		canCloseHand := r.Sangong != nil && r.Match == nil
		if i < 0 || (r.Hand == nil && len(r.Records) == 0 && !(r.Joker != nil && r.Final != nil) && c.Action != "leave" && c.Action != "close") ||
			(c.Action == "close" && r.Hand != nil && !canCloseHand) {
			return empty, nil, ErrForbidden
		}
		c.AutoSeat = false
	}
	if i < 0 && c.Action == "sync" && c.Invite != "" && r.Match != nil && len(r.Members) > 0 {
		if r.Hand != nil || r.Closed || r.Final != nil {
			return empty, nil, ErrMatchStarted
		}
		return BattleView{BattleState: BattleState{Title: r.Title, Limit: r.Limit}, Me: -1, MatchPreview: true, HostName: r.Members[0].Name}, nil, nil
	}
	if i < 0 && watcher < 0 && (c.Action != "join" || replay) {
		if _, kicked := r.Removed[actor]; kicked && c.Action == "sync" && c.Invite == "" {
			v := r.view(-1, now)
			v.Kicked = true
			return v, nil, nil
		}
		if replay && (c.Action == "leave" || c.SangongGame && c.Action == "respond" && !c.Yes) {
			return r.view(i, now), nil, nil
		}
		return empty, nil, ErrForbidden
	}
	var formerSeats []string
	if r.Match != nil || r.Continue.expired(now) || len(r.Scheduled) > 0 || c.Action == "remove" {
		formerSeats = slices.Clone(r.Actors)
	}
	beforeHands := len(r.Records)
	changed, err := r.advanceDeadlines(ctx, tx, now)
	if err != nil {
		return empty, nil, err
	}
	if changed {
		r.WaitBase = 0
		r.Version++
	}
	// Expiry can remove the caller or shift a retained seat. Never run a late
	// command as the new occupant of the caller's old position.
	removed := false
	if changed {
		wasSeated := i >= 0
		i, watcher = slices.Index(r.Actors, actor), r.watcher(actor)
		removed = wasSeated && i < 0
	}
	versionBeforeCommand := r.Version
	waitOnly, offTurnLook := false, false
	var commandErr error
	// A fresh join may itself trigger the rematch timeout. It still has to
	// pass normal admission checks. Never replay a late move on a new seat.
	rejoining := c.Action == "join" && r.DepartedIDs[actor] != 0 && r.Match == nil
	if claimed && rejoining {
		c.Name = r.guestName(actor, c.Name)
	}
	if (!removed || rejoining) && !replay && c.Action != "sync" {
		if c.Action == "join" {
			if r.Closed || r.Final != nil {
				return empty, nil, ErrRoomNotFound
			}
			// Fresh lobby joins still require a valid invite or password.
			if i < 0 && (watcher < 0 || r.Hand == nil) {
				if c.Invite == "" && (!battlePassword.MatchString(c.Password) || bcrypt.CompareHashAndPassword(r.Hash, []byte(c.Password)) != nil) {
					return empty, nil, ErrPasswordInvalid
				}
				// Reject an incompatible new seat before reserving any match points.
				// Existing seats can still reconnect and retrieve their own replay.
				if r.Joker != nil && r.Joker.Rules > c.JokerRules {
					return empty, nil, ErrInvalidState
				}
				if r.Match != nil {
					if r.Hand != nil {
						return empty, nil, ErrMatchStarted
					}
					if !c.PointsMatch {
						return BattleView{BattleState: BattleState{Title: r.Title, Limit: r.Limit}, Me: -1, MatchPreview: true, HostName: r.Members[0].Name}, nil, nil
					}
					if !strings.HasPrefix(actor, "u:") {
						return empty, nil, ErrUnauthorized
					}
				} else if c.PointsMatch {
					return empty, nil, ErrInvalidState
				}
				waitOnly = r.Hand != nil
				if waitOnly && (c.Sichuan || c.SangongGame || c.JokerGame) {
					return empty, nil, ErrRoomFull
				}
				if waitOnly {
					commandErr = r.watch(actor, c)
				} else if watcher >= 0 {
					if r.openSeats() <= 0 {
						return empty, nil, ErrRoomFull
					}
					r.seatWatcher(watcher)
				} else {
					commandErr = r.add(actor, c.Name, c.AvatarURL)
				}
				if commandErr != nil {
					return empty, nil, commandErr
				}
				changed = true
				r.Version++
			}
		} else {
			if c.Action == "configRead" {
				waitOnly = !c.Yes
				commandErr = r.readConfig(i, watcher, c)
			} else if watcher >= 0 {
				waitOnly = c.Action == "queue" || c.Action == "unqueue" || c.Action == "readyNext"
				commandErr = r.watchCommand(watcher, c, now)
			} else if !creating && c.JokerGame {
				commandErr = r.applyJoker(i, c, now)
			} else if !creating && c.SangongGame {
				commandErr = r.applySangong(i, c, now)
			} else if !creating && c.Sichuan {
				commandErr = r.applySichuan(i, c, now)
			} else if !creating {
				// A look by the acting player changes their price. Invalidate older
				// commands from their other devices, even though the turn stays put.
				offTurnLook = c.Action == "look" && r.Hand != nil && i != r.Hand.Turn
				commandErr = r.apply(i, c, now)
			}
			if commandErr == nil {
				if c.Action == "rematch" {
					r.recordRematchOrigin(ctx, c.Placement)
				}
				changed = true
				r.Version++
			}
		}
		if commandErr == nil {
			if c.AtelierTheme != nil {
				if i != 0 || r.Match != nil || len(r.Records) != 0 || r.Hand == nil {
					return empty, nil, atelier.ErrForbidden
				}
				if err = c.Atelier.StartTheme(ctx, tx, strings.TrimPrefix(actor, "u:"), r.ChatID, c.RequestID, *c.AtelierTheme, now); err != nil {
					return empty, nil, err
				}
			}
			if _, err = tx.ExecContext(ctx, "INSERT INTO battle_receipts(actor,request_id,action,code) VALUES(?,?,?,?)", actor, c.RequestID, c.Action, r.Code); err != nil {
				return empty, nil, err
			}
		}
	}
	if c.AutoSeat && !replay && i < 0 && (c.Action == "join" || c.Action == "sync") && r.autoSeat(r.watcher(actor)) {
		waitOnly = r.Hand != nil
		changed = true
		if r.Version == versionBeforeCommand {
			r.Version++
		}
	}
	playerActivity := r.Version != versionBeforeCommand && c.Action != "sync" && (!waitOnly || c.Action == "readyNext")
	if r.Version != versionBeforeCommand {
		if !waitOnly && !offTurnLook {
			r.WaitBase = 0
		} else if r.WaitBase == 0 {
			r.WaitBase = versionBeforeCommand
		}
	}
	i = slices.Index(r.Actors, actor)
	if i >= 0 && !r.Closed && r.Final == nil && !r.Match.exited(r.Members[i].ID) && c.LookupAvatarPreset != nil {
		profileChanged, err := r.refreshAvatars(ctx, tx, i, c)
		if err != nil {
			return empty, nil, err
		}
		if profileChanged && !changed {
			r.WaitBase = 0
			changed = true
			r.Version++
		}
	}
	var recipients []string
	if claimed {
		// Preserve retries after a lost response without deleting the guest's
		// original receipts or overwriting an existing account request.
		if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO battle_receipts(actor,request_id,action,code)
			SELECT ?,request_id,action,code FROM battle_receipts WHERE code=? AND actor=?`, actor, r.Code, c.GuestActor); err != nil {
			return empty, nil, err
		}
	}
	if changed {
		// Automatic folds, sync and replay do not count as player activity.
		if r.Final != nil || r.Closed {
			r.IdleUntil = 0
		} else if playerActivity {
			r.IdleUntil = now + roomIdleTimeout.Milliseconds()
		}
		recipients = slices.Clone(r.Actors)
		for _, w := range r.Watchers {
			recipients = append(recipients, w.Actor)
		}
	}
	// A private ownership change alone must not invalidate a pending move,
	// notify the table, or extend the turn or idle deadline.
	if changed || claimed {
		if err = r.persist(ctx, tx, now); err != nil {
			return empty, nil, err
		}
		for _, hand := range r.Records[beforeHands:] {
			if err = r.recordTask(ctx, tx, hand); err != nil {
				return empty, nil, err
			}
		}
		for _, previous := range formerSeats {
			if !slices.Contains(r.Actors, previous) {
				recipients = append(recipients, previous)
			}
		}
	}
	view := r.roomView(i, r.watcher(actor), now)
	if id := r.DepartedIDs[actor]; r.Match.exited(id) {
		view = r.exitView(id, now)
	}
	if view.Left {
		_, view.Kicked = r.Removed[actor]
	}
	if view.ChatEnabled && c.ChatAfter != nil && (c.Action == "sync" || c.Action == "join") {
		after := *c.ChatAfter
		// A client that missed the return to the lobby still has the previous
		// table's cursor. Message IDs start over at the new table.
		if c.Action == "sync" && c.Version > 0 && c.Version < view.VoiceEpoch {
			after = 0
		}
		view.Messages, err = battleMessages(ctx, tx, r.Code, view.VoiceEpoch, after)
	}
	if err != nil {
		return empty, nil, err
	}
	if err = tx.Commit(); err != nil {
		return empty, nil, err
	}
	return view, recipients, commandErr
}

// Only changed rooms are persisted. Final statements are immutable, so
// the transition to Final writes the account results exactly once.
func (r *battleRoom) persist(ctx context.Context, tx *sql.Tx, now int64) error {
	if err := r.saveMatch(ctx, tx, now); err != nil {
		return err
	}
	if r.Final != nil || r.Closed {
		r.Watchers = nil
	}
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	var matchPollDue any
	if r.Match != nil && r.Continue != nil {
		matchPollDue = r.Continue.Deadline
	} else if h := r.Hand; r.Sangong != nil && h != nil && h.Turn >= 0 && h.Deadline > 0 {
		// Reuse the indexed deadline sweep so a whole table going offline
		// cannot stall a committed deal until room expiry.
		matchPollDue = h.Deadline
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO battle_rooms(code,invitation,state,expires_at,idle_until_ms,match_poll_ms) VALUES(?,NULLIF(?,''),?,?,NULLIF(?,0),?)
    ON CONFLICT(code) DO UPDATE SET state=excluded.state,invitation=excluded.invitation,expires_at=excluded.expires_at, idle_until_ms=excluded.idle_until_ms,match_poll_ms=excluded.match_poll_ms`, r.Code, r.Secret, raw, now+battleLifetime.Milliseconds(), r.IdleUntil, matchPollDue)
	if err != nil {
		return err
	}
	// Joining and getting ready preserve seat indices and the current conversation.
	if r.Hand == nil || r.Closed || r.Final != nil {
		if _, err = tx.ExecContext(ctx, "DELETE FROM battle_chat WHERE code=? AND (epoch<>? OR ?)",
			r.Code, max(r.LobbyVersion, r.ChatVersion), r.Closed || r.Final != nil); err != nil {
			return err
		}
	}
	if r.Final != nil {
		if r.Joker != nil {
			return r.saveJokerHistory(ctx, tx)
		}
		return r.saveHistory(ctx, tx)
	}
	return nil
}

func (s *Service) BattleCode(ctx context.Context, invitation, env string) (InviteCodeResult, error) {
	generator, ok := s.inviteCodeGenerator.(interface {
		GenerateBattle(context.Context, string, string) ([]byte, string, int, error)
	})
	if !ok || invitation == "" {
		return InviteCodeResult{}, ErrInviteCodeUnavailable
	}
	image, media, width, err := generator.GenerateBattle(ctx, invitation, env)
	if err != nil || len(image) == 0 {
		return InviteCodeResult{}, ErrInviteCodeUnavailable
	}
	return InviteCodeResult{InviteScene: invitation, ImageBase64: base64.StdEncoding.EncodeToString(image), MediaType: media, Width: width}, nil
}

// The shared code entry must never match two games. All allocators check
// occupancy inside the same transaction that creates the room.
func sharedRoomCodeUsed(ctx context.Context, tx *sql.Tx, code string) (bool, error) {
	var used bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM battle_rooms WHERE code=?)
		OR EXISTS(SELECT 1 FROM gomoku_rooms WHERE code=?)
		OR EXISTS(SELECT 1 FROM holdem_rooms WHERE code=?)
		OR EXISTS(SELECT 1 FROM score_rooms WHERE code=? AND status IN ('waiting','active'))`, code, code, code, code).Scan(&used)
	return used, err
}

func nextBattleCode(ctx context.Context, tx *sql.Tx) (string, error) {
	for tries := 0; tries < 20; tries++ {
		n, err := rand.Int(rand.Reader, big.NewInt(900000))
		if err != nil {
			return "", err
		}
		code := strconv.Itoa(100000 + int(n.Int64()))
		used, err := sharedRoomCodeUsed(ctx, tx, code)
		if err != nil {
			return "", err
		}
		if !used {
			return code, nil
		}
	}
	return "", ErrInvalidState
}
