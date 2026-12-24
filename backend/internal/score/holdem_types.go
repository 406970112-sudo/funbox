package score

import (
	"bytes"
	"encoding/json"
)

// HoldemCommand shares the authenticated identity, invitation, member and chat
// fields used by Battle. RoomID binds operations to one lifetime of a code.
type HoldemCommand struct {
	BattleCommand
	RoomID       string `json:"roomId"`
	Preview      bool   `json:"preview,omitempty"`
	BigBlind     int    `json:"bigBlind"`
	TurnSeconds  int    `json:"turnSeconds"`
	To           int    `json:"to,omitempty"`
	HandNo       int    `json:"handNo"`
	PlayVersion  int64  `json:"playVersion"`
	TurnID       int64  `json:"turnId"`
	PollID       int64  `json:"pollId"`
	LobbyID      int64  `json:"lobbyId"`
	BeforeHandNo int    `json:"beforeHandNo"`
	Cursor       int    `json:"cursor"`
	PhraseID     int    `json:"phraseId,omitempty"`
	QuickOnly    bool   `json:"-"`
}

// A specified call amount is never accepted, including an explicit zero.
// Preserve strict unknown-field rejection when decoding embedded commands.
func (c *HoldemCommand) UnmarshalJSON(data []byte) error {
	type command HoldemCommand
	var in struct {
		command
		To json.RawMessage `json:"to"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&in); err != nil {
		return err
	}
	if in.To != nil {
		if in.Action != "bet" && in.Action != "raise" {
			return ErrInvalidInput
		}
		if err := json.Unmarshal(in.To, &in.command.To); err != nil || in.command.To <= 0 {
			return ErrInvalidInput
		}
	}
	*c = HoldemCommand(in.command)
	return nil
}

type HoldemRules struct {
	Cap         int `json:"cap"`
	BigBlind    int `json:"bigBlind"`
	TurnSeconds int `json:"turnSeconds"`
}

type HoldemView struct {
	Match            *PointsMatch     `json:"match,omitempty"`
	MatchID          int              `json:"matchId,omitempty"`
	MatchPreview     bool             `json:"matchPreview,omitempty"`
	HostName         string           `json:"hostName,omitempty"`
	Preview          bool             `json:"-"`
	ChatTargets      []string         `json:"-"`
	MediaReset       bool             `json:"-"`
	MediaRemoved     []string         `json:"-"`
	RoomID           string           `json:"roomId"`
	Title            string           `json:"title,omitempty"`
	Code             string           `json:"code"`
	Invite           string           `json:"invite,omitempty"`
	Limit            int              `json:"limit,omitempty"`
	Rules            HoldemRules      `json:"rules"`
	Phase            string           `json:"phase"`
	Version          int64            `json:"version"`
	PlayVersion      int64            `json:"playVersion"`
	LobbyID          int64            `json:"lobbyId"`
	IdleUntil        int64            `json:"idleUntil,omitempty"`
	Now              int64            `json:"now"`
	Me               int              `json:"me"`
	MemberID         int              `json:"memberId,omitempty"`
	Members          []BattleSeat     `json:"members,omitempty"`
	Viewer           *BattleSeat      `json:"viewer,omitempty"`
	Waiting          []BattleSeat     `json:"waiting,omitempty"`
	WatchCount       int              `json:"watchCount,omitempty"`
	RemovedMembers   []BattleRemoval  `json:"removedMembers,omitempty"`
	Scheduled        []int            `json:"scheduled,omitempty"`
	Leaving          []int            `json:"leaving,omitempty"`
	SettleAfterHand  bool             `json:"settleAfterHand,omitempty"`
	Left             bool             `json:"left,omitempty"`
	Kicked           bool             `json:"kicked,omitempty"`
	Full             bool             `json:"full,omitempty"`
	Hand             *HoldemHand      `json:"hand,omitempty"`
	Completed        int              `json:"completed"`
	Rematch          *HoldemPoll      `json:"rematch,omitempty"`
	ChatEnabled      bool             `json:"chatEnabled,omitempty"`
	QuickOnly        bool             `json:"quickOnly,omitempty"`
	Messages         []BattleMessage  `json:"messages,omitempty"`
	VoiceEpoch       int64            `json:"voiceEpoch,omitempty"`
	Records          []HoldemHand     `json:"records,omitempty"`
	Detail           *HoldemHand      `json:"detail,omitempty"`
	Statement        *HoldemStatement `json:"statement,omitempty"`
	Final            *HoldemStatement `json:"final,omitempty"`
	Rooms            []HoldemSummary  `json:"rooms,omitempty"`
	More             bool             `json:"more,omitempty"`
	Replayed         bool             `json:"replayed,omitempty"`
	CommittedVersion int64            `json:"committedVersion,omitempty"`
}

// Poll lists contain stable member IDs. Yes covers the original table,
// Accepted and Declined are the invited waitlist responses.
type HoldemPoll struct {
	ID       int64 `json:"id"`
	Deadline int64 `json:"deadline"`
	Yes      []int `json:"yes"`
	Invited  []int `json:"invited,omitempty"`
	Accepted []int `json:"accepted,omitempty"`
	Declined []int `json:"declined,omitempty"`
}

// Dealer, SmallBlind, BigBlind, Turn, Winners and ShowOrder use zero-based
// seat indices. Cards have a rank from 23456789TJQKA and suit from shdc.
type HoldemHand struct {
	Number        int            `json:"number"`
	Players       []HoldemPlayer `json:"players"`
	Dealer        int            `json:"dealer"`
	SmallBlind    int            `json:"smallBlind"`
	BigBlind      int            `json:"bigBlind"`
	Street        string         `json:"street"`
	Turn          int            `json:"turn"`
	TurnID        int64          `json:"turnId"`
	TurnMemberID  int            `json:"turnMemberId,omitempty"`
	Deadline      int64          `json:"deadline,omitempty"`
	Board         []string       `json:"board"`
	Pot           int            `json:"pot"`
	Highest       int            `json:"highest"`
	LastFullRaise int            `json:"lastFullRaise"`
	Events        []HoldemEvent  `json:"events"`
	Mine          *HoldemPlayer  `json:"mine,omitempty"`
	Legal         *HoldemLegal   `json:"legal,omitempty"`
	Winners       []int          `json:"winners,omitempty"`
	ShowOrder     []int          `json:"showOrder,omitempty"`
	Reason        string         `json:"reason,omitempty"`
	FinishedAt    int64          `json:"finishedAt,omitempty"`
}
type HoldemPlayer struct {
	Stack int `json:"stack,omitempty"`
	BattleSeat
	Hole       []string `json:"hole,omitempty"`
	Kind       string   `json:"kind,omitempty"`
	Best       []string `json:"best,omitempty"`
	Rank       []int    `json:"rank,omitempty"`
	StreetPaid int      `json:"streetPaid"`
	Paid       int      `json:"paid"`
	Folded     bool     `json:"folded"`
	FoldStreet string   `json:"foldStreet,omitempty"`
	Last       string   `json:"last,omitempty"`
	Refund     int      `json:"refund"`
	Award      int      `json:"award"`
	HandNet    int      `json:"handNet"`
	TotalNet   int      `json:"totalNet"`
}
type HoldemEvent struct {
	At        int64  `json:"at"`
	Street    string `json:"street"`
	Kind      string `json:"kind"`
	Seat      int    `json:"seat"`
	MemberID  int    `json:"memberId"`
	To        int    `json:"to"`
	PaidDelta int    `json:"paidDelta"`
	PotAfter  int    `json:"potAfter"`
	Auto      string `json:"auto,omitempty"`
}
type HoldemLegal struct {
	ShortBy    int  `json:"shortBy,omitempty"`
	Fold       bool `json:"fold"`
	Check      bool `json:"check"`
	CallBy     int  `json:"callBy"`
	MinRaiseTo int  `json:"minRaiseTo"`
	MaxRaiseTo int  `json:"maxRaiseTo"`
}
type HoldemTotal struct {
	Balance int `json:"balance,omitempty"`
	BattleSeat
	FirstSeat int  `json:"firstSeat,omitempty"`
	Rank      int  `json:"rank"`
	Count     int  `json:"count"`
	Wins      int  `json:"wins"`
	Splits    int  `json:"splits"`
	TotalNet  int  `json:"totalNet"`
	BestNet   int  `json:"bestNet"`
	Left      bool `json:"left"`
}
type HoldemStatement struct {
	SettlementID string        `json:"settlementId,omitempty"`
	SettledAt    int64         `json:"settledAt,omitempty"`
	Reason       string        `json:"reason,omitempty"`
	Completed    int           `json:"completed"`
	Excluded     int           `json:"excluded,omitempty"`
	Rows         []HoldemTotal `json:"rows"`
}
type HoldemSummary struct {
	RoomID       string `json:"roomId"`
	Title        string `json:"title"`
	Phase        string `json:"phase"`
	SettlementID string `json:"settlementId,omitempty"`
	MemberID     int    `json:"memberId"`
	Count        int    `json:"count"`
	TotalNet     int    `json:"totalNet"`
	UpdatedAt    int64  `json:"updatedAt"`
}

// HoldemUpdate is internal to the notification layer, never a wire payload.
type HoldemUpdate struct {
	MediaReset   bool     `json:"-"`
	MediaRemoved []string `json:"-"`
	RoomID       string
	Version      int64
	Targets      []string `json:"-"`
}
