package score

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrUnauthorized          = errors.New("score authentication required")
	ErrForbidden             = errors.New("score action forbidden")
	ErrInviteInvalid         = errors.New("score invite token is invalid")
	ErrInvalidInput          = errors.New("invalid score input")
	ErrRoomFull              = errors.New("score room is full")
	ErrNicknameConflict      = errors.New("score nickname is already in use")
	ErrInvalidState          = errors.New("score room is in an invalid state")
	ErrVersionConflict       = errors.New("score room version conflict")
	ErrActionIDReused        = errors.New("score client action id was reused")
	ErrRoundNotFound         = errors.New("score round not found")
	ErrGiftBatchNotFound     = errors.New("score gift batch not found")
	ErrParticipantMissing    = errors.New("score participant not found")
	ErrNotYourTurn           = errors.New("not the current player's turn")
	ErrForceOpenLocked       = errors.New("force open is not available yet")
	ErrInvalidZJHHand        = errors.New("zha jin hua hand not found")
	ErrPasswordRequired      = errors.New("score room password is required")
	ErrPasswordInvalid       = errors.New("score room password is invalid")
	ErrCapExceeded           = errors.New("score gift cap exceeded")
	ErrLocationInvalid       = errors.New("score location is invalid")
	ErrInviteCodeUnavailable = errors.New("score invite code unavailable")
	ErrAccountAlreadyBound   = errors.New("score account is already bound in this room")
)

type Actor struct {
	tokenVersion  int
	ParticipantID string          `json:"participantId"`
	UserID        string          `json:"userId,omitempty"`
	RoomID        string          `json:"roomId"`
	Role          ParticipantRole `json:"role"`
}

type CommandMeta struct {
	ClientActionID      string `json:"clientActionId"`
	ExpectedRoomVersion int64  `json:"expectedRoomVersion"`
}

type CreateRoomInput struct {
	ZhaJinHuaSettings  *ZhaJinHuaSettings `json:"zhaJinHuaSettings,omitempty"`
	Name               string             `json:"name"`
	DisplayName        string             `json:"displayName,omitempty"`
	MaxPlayers         int                `json:"maxPlayers"`
	CentsPerPoint      int64              `json:"centsPerPoint"`
	Scene              ScoreScene         `json:"scene,omitempty"`
	GameType           GameType           `json:"gameType,omitempty"`
	Password           string             `json:"password,omitempty"`
	CapPoints          int64              `json:"capPoints,omitempty"`
	Latitude           *float64           `json:"latitude,omitempty"`
	Longitude          *float64           `json:"longitude,omitempty"`
	ForceOpenThreshold int                `json:"forceOpenThreshold,omitempty"`
}

type CreateRoomResult struct {
	Room        RoomSnapshot `json:"room"`
	Actor       Actor        `json:"actor"`
	InviteToken string       `json:"inviteToken"`
	GuestToken  string       `json:"guestToken,omitempty"`
}

type JoinRoomInput struct {
	PreviousToken string `json:"-"`
	Code          string `json:"code,omitempty"`
	InviteToken   string `json:"inviteToken,omitempty"`
	InviteScene   string `json:"inviteScene,omitempty"`
	DisplayName   string `json:"displayName"`
	Password      string `json:"password,omitempty"`
	UserID        string `json:"-"`
}

type HistoryOptions struct {
	Scope  string     `json:"scope,omitempty"`
	Status RoomStatus `json:"status,omitempty"`
	Limit  int        `json:"limit,omitempty"`
	Offset int        `json:"offset,omitempty"`
	From   *time.Time `json:"from,omitempty"`
}

type JoinRoomResult struct {
	Room       RoomSnapshot `json:"room"`
	Actor      Actor        `json:"actor"`
	GuestToken string       `json:"guestToken"`
}

type InvitePreviewInput struct {
	InviteToken string `json:"inviteToken"`
	InviteScene string `json:"inviteScene,omitempty"`
}

type InvitePreviewResult struct {
	Room              RoomSnapshot `json:"room"`
	SelfParticipantID string       `json:"selfParticipantId,omitempty"`
}

type InviteCodeResult struct {
	InviteScene string `json:"inviteScene"`
	ImageBase64 string `json:"imageBase64"`
	MediaType   string `json:"mediaType"`
	Width       int    `json:"width"`
}

type MiniProgramCodeGenerator interface {
	Generate(ctx context.Context, scene string) ([]byte, string, int, error)
}

type ServiceOptions struct {
	MiniProgramCodeGenerator MiniProgramCodeGenerator
}

type NearbyRoomsInput struct {
	Latitude     float64  `json:"latitude"`
	Longitude    float64  `json:"longitude"`
	RadiusMeters int      `json:"radiusMeters"`
	GameType     GameType `json:"gameType,omitempty"`
	Limit        int      `json:"limit,omitempty"`
}

type NearbyRoomSummary struct {
	ID               string   `json:"id"`
	Code             string   `json:"code"`
	Name             string   `json:"name"`
	HostDisplayName  string   `json:"hostDisplayName"`
	GameType         GameType `json:"gameType"`
	ActivePlayers    int      `json:"activePlayers"`
	MaxPlayers       int      `json:"maxPlayers"`
	CentsPerPoint    int64    `json:"centsPerPoint"`
	CapPoints        int64    `json:"capPoints"`
	RequiresPassword bool     `json:"requiresPassword"`
	DistanceMeters   int      `json:"distanceMeters"`
}

type NearbyRoomsResult struct {
	Rooms []NearbyRoomSummary `json:"rooms"`
}

type StartRoundInput struct {
	ReversesRoundID string `json:"reversesRoundId,omitempty"`
}

type GiftAllocationInput struct {
	ToParticipantID string `json:"toParticipantId"`
	Points          int64  `json:"points"`
}

type SubmitGiftsInput struct {
	FromParticipantID string                `json:"fromParticipantId,omitempty"`
	Allocations       []GiftAllocationInput `json:"allocations"`
}

type SettleRoomInput struct {
	CentsPerPoint     int64 `json:"centsPerPoint,omitempty"`
	UseSettlementRate bool  `json:"useSettlementRate,omitempty"`
}

type UpdateZhaJinHuaSettingsInput struct {
	Settings           *ZhaJinHuaSettings `json:"settings,omitempty"`
	ForceOpenThreshold int                `json:"forceOpenThreshold"`
}

type ZhaJinHuaActionInput struct {
	Outcome             string              `json:"outcome,omitempty"`
	ActionType          ZhaJinHuaActionType `json:"actionType"`
	Points              int64               `json:"points,omitempty"`
	TargetParticipantID string              `json:"targetParticipantId,omitempty"`
	WinnerParticipantID string              `json:"winnerParticipantId,omitempty"`
}

type VersionConflictError struct {
	Latest RoomSnapshot
}

func (e *VersionConflictError) Error() string { return ErrVersionConflict.Error() }
func (e *VersionConflictError) Unwrap() error { return ErrVersionConflict }

type Service struct {
	store               *Store
	signingKey          []byte
	guestTTL            time.Duration
	inviteCodeGenerator MiniProgramCodeGenerator
	now                 func() time.Time
}

type tokenClaims struct {
	Type          string `json:"typ"`
	RoomID        string `json:"roomId"`
	Code          string `json:"code,omitempty"`
	ParticipantID string `json:"participantId,omitempty"`
	TokenVersion  int    `json:"tokenVersion,omitempty"`
	jwt.RegisteredClaims
}

func NewService(store *Store, signingKey []byte, guestTTL time.Duration) *Service {
	return NewServiceWithOptions(store, signingKey, guestTTL, ServiceOptions{})
}

func NewServiceWithOptions(store *Store, signingKey []byte, guestTTL time.Duration, options ServiceOptions) *Service {
	if guestTTL <= 0 {
		guestTTL = 7 * 24 * time.Hour
	}
	return &Service{
		store:               store,
		signingKey:          append([]byte(nil), signingKey...),
		guestTTL:            guestTTL,
		inviteCodeGenerator: options.MiniProgramCodeGenerator,
		now:                 time.Now,
	}
}

func (s *Service) CreateRoom(ctx context.Context, hostUserID, displayName string, input CreateRoomInput) (CreateRoomResult, error) {
	hostUserID = strings.TrimSpace(hostUserID)
	displayName = strings.TrimSpace(displayName)
	input.Name = strings.TrimSpace(input.Name)
	input.Scene = ScoreScene(strings.TrimSpace(string(input.Scene)))
	input.GameType = GameType(strings.TrimSpace(string(input.GameType)))
	if input.CentsPerPoint == 0 {
		input.CentsPerPoint = 100
	}
	if displayName == "" || len([]rune(displayName)) > 48 || input.Name == "" || len([]rune(input.Name)) > 40 {
		return CreateRoomResult{}, fmt.Errorf("room or display name: %w", ErrInvalidInput)
	}
	if input.GameType == "" {
		if input.Scene == SceneZhaJinHua {
			input.GameType = GameTypeZhaJinHua
		} else {
			input.GameType = GameTypeGeneric
		}
	}
	switch input.GameType {
	case GameTypeMahjong:
		input.Scene = SceneGeneric
		input.ForceOpenThreshold = 0
		if input.MaxPlayers == 0 {
			input.MaxPlayers = 4
		}
		if input.CapPoints == 0 {
			input.CapPoints = 10
		}
		if input.Password == "" {
			return CreateRoomResult{}, ErrPasswordRequired
		}
	case GameTypeZhaJinHua:
		input.Scene = SceneZhaJinHua
	case GameTypeGeneric:
		if input.Scene == "" {
			input.Scene = SceneGeneric
		}
		if input.Scene != SceneGeneric {
			return CreateRoomResult{}, fmt.Errorf("room game type and scene: %w", ErrInvalidInput)
		}
	default:
		return CreateRoomResult{}, fmt.Errorf("room game type: %w", ErrInvalidInput)
	}
	maxPlayersLimit := 8
	if input.ZhaJinHuaSettings != nil {
		if input.GameType != GameTypeZhaJinHua {
			return CreateRoomResult{}, ErrInvalidInput
		}
		settings := *input.ZhaJinHuaSettings
		settings.MaxPlayers = input.MaxPlayers
		if err := validateV2Settings(settings); err != nil {
			return CreateRoomResult{}, err
		}
		settings.clearLegacyThresholds()
		input.ZhaJinHuaSettings = &settings
		// These legacy SQLite columns require positive values. V2 has no
		// opening threshold and publishes a rate only after settlement.
		input.ForceOpenThreshold = 2
		input.CentsPerPoint = 100
		maxPlayersLimit = 12
	}
	flexiblePlayers := input.MaxPlayers == 0 && (input.GameType == GameTypeGeneric || (input.GameType == GameTypeZhaJinHua && input.ZhaJinHuaSettings != nil))
	if (!flexiblePlayers && (input.MaxPlayers < 2 || input.MaxPlayers > maxPlayersLimit)) || input.CentsPerPoint < 1 || input.CentsPerPoint > 1_000_000 {
		return CreateRoomResult{}, fmt.Errorf("room settings: %w", ErrInvalidInput)
	}
	if input.CapPoints < 0 || input.CapPoints > 2_147_483_647 {
		return CreateRoomResult{}, fmt.Errorf("room cap: %w", ErrInvalidInput)
	}
	if input.Password != "" && !validRoomPassword(input.Password) {
		return CreateRoomResult{}, fmt.Errorf("room password: %w", ErrInvalidInput)
	}
	if (input.Latitude == nil) != (input.Longitude == nil) {
		return CreateRoomResult{}, ErrLocationInvalid
	}
	if input.Latitude != nil && (!validLatitude(*input.Latitude) || !validLongitude(*input.Longitude)) {
		return CreateRoomResult{}, ErrLocationInvalid
	}
	switch input.Scene {
	case SceneGeneric:
		input.ForceOpenThreshold = 0
	case SceneZhaJinHua:
		if input.ForceOpenThreshold == 0 {
			input.ForceOpenThreshold = 2
		}
		if input.ForceOpenThreshold < 2 || (input.MaxPlayers > 0 && input.ForceOpenThreshold > input.MaxPlayers) {
			return CreateRoomResult{}, fmt.Errorf("zha jin hua settings: %w", ErrInvalidInput)
		}
	default:
		return CreateRoomResult{}, fmt.Errorf("room scene: %w", ErrInvalidInput)
	}

	passwordHash := ""
	if input.Password != "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
		if err != nil {
			return CreateRoomResult{}, fmt.Errorf("hash room password: %w", err)
		}
		passwordHash = string(hash)
	}

	for attempt := 0; attempt < 12; attempt++ {
		result, retry, err := s.createRoomWithCode(ctx, hostUserID, displayName, input, passwordHash)
		if !retry {
			return result, err
		}
	}
	return CreateRoomResult{}, fmt.Errorf("generate unique room code: %w", ErrInvalidState)
}

// insertRoom is shared by regular creation and the atomic meetup check-in.
func (s *Service) insertRoom(ctx context.Context, tx *sql.Tx, roomID, participantID, code, hostUserID, displayName string, input CreateRoomInput, passwordHash string, now time.Time) (bool, error) {
	if used, err := sharedRoomCodeUsed(ctx, tx, code); err != nil || used {
		return used, err
	}
	// Keep legacy SQLite's 2..8 CHECK intact; the flag carries flexible capacity.
	storedMaxPlayers := min(input.MaxPlayers, 8)
	flexiblePlayers := input.MaxPlayers == 0 && (input.GameType == GameTypeGeneric || (input.GameType == GameTypeZhaJinHua && input.ZhaJinHuaSettings != nil))
	if flexiblePlayers {
		storedMaxPlayers = 8
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO score_rooms (
			id, code, host_user_id, name, mode, status, max_players, unlimited_players,
			cents_per_point, cap_points, game_type, password_hash, latitude, longitude,
			version, event_sequence, created_at, expires_at, idle_until_ms
		) VALUES (?, ?, ?, ?, 'generic', 'waiting', ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
	`, roomID, code, hostUserID, input.Name, storedMaxPlayers, flexiblePlayers, input.CentsPerPoint,
		input.CapPoints, input.GameType, passwordHash, input.Latitude, input.Longitude,
		now.Unix(), now.Add(s.guestTTL).Unix(), now.Add(roomIdleTimeout).UnixMilli())
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return true, nil
		}
		return false, fmt.Errorf("insert score room: %w", err)
	}
	var participantUserID any
	if hostUserID != "" {
		participantUserID = hostUserID
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO score_participants (
			id, room_id, user_id, display_name, normalized_name, role, status,
			token_version, joined_at, last_seen_at
		) VALUES (?, ?, ?, ?, ?, 'host', 'active', 1, ?, ?)
	`, participantID, roomID, participantUserID, displayName, normalizeDisplayName(displayName), now.Unix(), now.Unix())
	if err != nil {
		return false, fmt.Errorf("insert score host: %w", err)
	}
	legacyForceOpenFee := int64(0)
	if input.Scene == SceneZhaJinHua {
		legacyForceOpenFee = 1
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO score_room_game_configs (
			room_id, scene, force_open_threshold, force_open_fee_points, updated_at
		) VALUES (?, ?, ?, ?, ?)
	`, roomID, input.Scene, min(input.ForceOpenThreshold, 8), legacyForceOpenFee, now.Unix())
	if err != nil {
		return false, fmt.Errorf("insert score room game config: %w", err)
	}
	if input.ZhaJinHuaSettings != nil {
		if err := saveV2Settings(ctx, tx, roomID, *input.ZhaJinHuaSettings); err != nil {
			return false, err
		}
	}
	return false, nil
}

func (s *Service) createRoomWithCode(ctx context.Context, hostUserID, displayName string, input CreateRoomInput, passwordHash string) (CreateRoomResult, bool, error) {
	code, err := randomRoomCode()
	if err != nil {
		return CreateRoomResult{}, false, err
	}
	now := s.now().UTC()
	roomID := uuid.NewString()
	participantID := uuid.NewString()
	tx, err := s.beginRoomTx(ctx, nil)
	if err != nil {
		return CreateRoomResult{}, false, fmt.Errorf("begin create score room: %w", err)
	}
	defer tx.Rollback()
	retry, err := s.insertRoom(ctx, tx, roomID, participantID, code, hostUserID, displayName, input, passwordHash, now)
	if retry || err != nil {
		return CreateRoomResult{}, retry, err
	}
	room, err := s.loadRoomSnapshot(ctx, tx, roomID)
	if err != nil {
		return CreateRoomResult{}, false, err
	}
	if err := tx.Commit(); err != nil {
		return CreateRoomResult{}, false, fmt.Errorf("commit score room: %w", err)
	}
	actor := Actor{ParticipantID: participantID, UserID: hostUserID, RoomID: roomID, Role: ParticipantHost, tokenVersion: 1}
	inviteToken, err := s.signToken(tokenClaims{Type: "score_invite", RoomID: roomID, Code: code}, s.guestTTL)
	if err != nil {
		return CreateRoomResult{}, false, err
	}
	room.SelfParticipantID = participantID
	room.InviteToken = inviteToken
	result := CreateRoomResult{Room: room, Actor: actor, InviteToken: inviteToken}
	if hostUserID == "" {
		result.GuestToken, err = s.signToken(tokenClaims{
			Type: "score_guest", RoomID: roomID, ParticipantID: participantID, TokenVersion: 1,
		}, s.guestTTL)
		if err != nil {
			return CreateRoomResult{}, false, err
		}
	}
	return result, false, nil
}

func (s *Service) JoinRoom(ctx context.Context, input JoinRoomInput) (JoinRoomResult, error) {
	displayName := strings.TrimSpace(input.DisplayName)
	userID := strings.TrimSpace(input.UserID)
	if displayName == "" || len([]rune(displayName)) > 48 {
		return JoinRoomResult{}, fmt.Errorf("display name: %w", ErrInvalidInput)
	}
	code := strings.TrimSpace(input.Code)
	inviteToken := strings.TrimSpace(input.InviteToken)
	inviteScene := strings.TrimSpace(input.InviteScene)
	var invitedRoomID string
	usedInviteCredential := inviteToken != "" || inviteScene != ""
	if usedInviteCredential {
		resolvedID, resolvedCode, err := s.resolveInviteCredential(ctx, inviteToken, inviteScene)
		if err != nil {
			return JoinRoomResult{}, err
		}
		code, invitedRoomID = resolvedCode, resolvedID
	}
	if len(code) != 6 {
		return JoinRoomResult{}, fmt.Errorf("room code: %w", ErrInvalidInput)
	}

	now := s.now().UTC()
	tx, err := s.beginRoomTx(ctx, nil)
	if err != nil {
		return JoinRoomResult{}, fmt.Errorf("begin join score room: %w", err)
	}
	defer tx.Rollback()
	var roomID, status, passwordHash string
	var maxPlayers, activePlayers int
	err = tx.QueryRowContext(ctx, `
		SELECT r.id, r.status, r.max_players, r.password_hash,
			(SELECT COUNT(*) FROM score_participants p WHERE p.room_id = r.id AND p.status = 'active')
		FROM score_rooms r WHERE r.code = ? AND r.status IN ('waiting', 'active')
	`, code).Scan(&roomID, &status, &maxPlayers, &passwordHash, &activePlayers)
	if errors.Is(err, sql.ErrNoRows) {
		return JoinRoomResult{}, ErrRoomNotFound
	}
	if err != nil {
		return JoinRoomResult{}, fmt.Errorf("find score room: %w", err)
	}
	// A six-digit code can be reused after closure. An old invitation must
	// never bypass the password of a newer room with the same code.
	if invitedRoomID != "" && invitedRoomID != roomID {
		return JoinRoomResult{}, ErrInviteInvalid
	}
	joinRoom, err := s.loadRoomSnapshot(ctx, tx, roomID)
	if err != nil {
		return JoinRoomResult{}, err
	}
	v2 := joinRoom.ZhaJinHuaSettings.RulesVersion == 2
	maxPlayers = joinRoom.MaxPlayers
	if v2 {
		activePlayers = len(seatedV2(joinRoom.Participants))
	}
	if passwordHash != "" && !usedInviteCredential {
		if input.Password == "" {
			return JoinRoomResult{}, ErrPasswordRequired
		}
		if bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(input.Password)) != nil {
			return JoinRoomResult{}, ErrPasswordInvalid
		}
	}
	if result, found, err := s.rejoinRemoved(ctx, tx, joinRoom, userID, input.PreviousToken, activePlayers); found {
		if err != nil {
			return JoinRoomResult{}, err
		}
		return result, tx.Commit()
	}
	if status != string(RoomWaiting) && !v2 {
		return JoinRoomResult{}, fmt.Errorf("joining started room: %w", ErrInvalidState)
	}
	if userID != "" {
		var existingID, existingRole, existingStatus string
		var tokenVersion int
		err := tx.QueryRowContext(ctx, `
			SELECT id, role, status, token_version FROM score_participants
			WHERE room_id = ? AND user_id = ?
		`, roomID, userID).Scan(&existingID, &existingRole, &existingStatus, &tokenVersion)
		if err == nil {
			if existingStatus != string(ParticipantActive) || existingRole != string(ParticipantGuest) {
				return JoinRoomResult{}, ErrInvalidState
			}
			room, err := s.loadRoomSnapshot(ctx, tx, roomID)
			if err != nil {
				return JoinRoomResult{}, err
			}
			if err := tx.Commit(); err != nil {
				return JoinRoomResult{}, fmt.Errorf("commit score room rejoin: %w", err)
			}
			guestToken, err := s.IssueGuestToken(ctx, existingID)
			if err != nil {
				return JoinRoomResult{}, err
			}
			room.SelfParticipantID = existingID
			actor := Actor{ParticipantID: existingID, UserID: userID, RoomID: roomID, Role: ParticipantGuest, tokenVersion: tokenVersion}
			return JoinRoomResult{Room: room, Actor: actor, GuestToken: guestToken}, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return JoinRoomResult{}, fmt.Errorf("find existing score participant: %w", err)
		}
	}
	if maxPlayers > 0 && activePlayers >= maxPlayers && !v2 {
		return JoinRoomResult{}, ErrRoomFull
	}
	participantID := uuid.NewString()
	var participantUserID any
	if userID != "" {
		participantUserID = userID
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO score_participants (
			id, room_id, user_id, display_name, normalized_name, role, status,
			token_version, joined_at, last_seen_at
		) VALUES (?, ?, ?, ?, ?, 'guest', 'active', 1, ?, ?)
	`, participantID, roomID, participantUserID, displayName, normalizeDisplayName(displayName), now.Unix(), now.Unix())
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return JoinRoomResult{}, ErrNicknameConflict
		}
		return JoinRoomResult{}, fmt.Errorf("insert score guest: %w", err)
	}
	if v2 && (status == string(RoomActive) || (maxPlayers > 0 && activePlayers >= maxPlayers)) {
		if _, err := tx.ExecContext(ctx, `INSERT INTO score_zjh_seats(participant_id,seat_status) VALUES (?, 'pending')`, participantID); err != nil {
			return JoinRoomResult{}, err
		}
	}
	if _, err := bumpRoomAndAppendEvent(ctx, tx, roomID, participantID, "participant.joined", map[string]any{"participantId": participantID}, now); err != nil {
		return JoinRoomResult{}, err
	}
	room, err := s.loadRoomSnapshot(ctx, tx, roomID)
	if err != nil {
		return JoinRoomResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return JoinRoomResult{}, fmt.Errorf("commit score room join: %w", err)
	}
	actor := Actor{ParticipantID: participantID, UserID: userID, RoomID: roomID, Role: ParticipantGuest, tokenVersion: 1}
	guestToken, err := s.signToken(tokenClaims{
		Type: "score_guest", RoomID: roomID, ParticipantID: participantID, TokenVersion: 1,
	}, s.guestTTL)
	if err != nil {
		return JoinRoomResult{}, err
	}
	room.SelfParticipantID = participantID
	return JoinRoomResult{Room: room, Actor: actor, GuestToken: guestToken}, nil
}

func (s *Service) PreviewInvite(ctx context.Context, userID string, input InvitePreviewInput) (InvitePreviewResult, error) {
	token := strings.TrimSpace(input.InviteToken)
	scene := strings.TrimSpace(input.InviteScene)
	roomID, code, err := s.resolveInviteCredential(ctx, token, scene)
	if err != nil {
		return InvitePreviewResult{}, err
	}
	room, err := s.readRoomSnapshot(ctx, roomID)
	if err != nil {
		return InvitePreviewResult{}, err
	}
	if room.Code != code || room.Status == RoomCancelled || (room.ZhaJinHuaSettings.RulesVersion == 2 && room.Status != RoomWaiting && room.Status != RoomActive) {
		return InvitePreviewResult{}, ErrInviteInvalid
	}
	result := InvitePreviewResult{Room: room}
	if userID != "" {
		var participantID string
		err := s.store.db.QueryRowContext(ctx, `
			SELECT id FROM score_participants
			WHERE room_id = ? AND user_id = ? AND status = 'active'
		`, roomID, userID).Scan(&participantID)
		if err == nil {
			result.SelfParticipantID = participantID
			room.SelfParticipantID = participantID
			result.Room = room
			return result, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return InvitePreviewResult{}, err
		}
	}
	if room.MaxPlayers > 0 && room.ZhaJinHuaSettings.RulesVersion != 2 && len(activeParticipants(room.Participants)) >= room.MaxPlayers {
		return InvitePreviewResult{}, ErrRoomFull
	}
	// An invite can outlive a removal. A preview must not be a way back
	// into the private ledger or reveal the host's moderation decisions.
	for _, participant := range room.Participants {
		if participant.Status == ParticipantRemoved || participant.Removal != "" {
			result.Room = RoomSnapshot{ID: room.ID, Code: room.Code, Name: room.Name, Scene: room.Scene,
				GameType: room.GameType, Status: room.Status, MaxPlayers: room.MaxPlayers, RequiresPassword: room.RequiresPassword}
			break
		}
	}
	return result, nil
}

func (s *Service) resolveInviteCredential(ctx context.Context, inviteToken, inviteScene string) (string, string, error) {
	if inviteToken != "" && inviteScene != "" {
		return "", "", fmt.Errorf("invite credential: %w", ErrInvalidInput)
	}
	if inviteToken != "" {
		claims, err := s.parseToken(inviteToken, "score_invite")
		if err != nil {
			return "", "", ErrInviteInvalid
		}
		return claims.RoomID, claims.Code, nil
	}
	if inviteScene == "" || len([]rune(inviteScene)) > 32 {
		return "", "", fmt.Errorf("invite credential: %w", ErrInvalidInput)
	}
	var roomID, code string
	err := s.store.db.QueryRowContext(ctx, `
		SELECT id, code FROM score_rooms
		WHERE external_invite_code = ? AND (`+scoreInviteOpenPredicate+` OR
		    (status='active' AND EXISTS (SELECT 1 FROM score_participants p WHERE p.room_id=score_rooms.id AND p.status='removed')))
	`, inviteScene).Scan(&roomID, &code)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", ErrInviteInvalid
	}
	if err != nil {
		return "", "", fmt.Errorf("resolve score invite scene: %w", err)
	}
	return roomID, code, nil
}

func (s *Service) ListNearbyRooms(ctx context.Context, input NearbyRoomsInput) (NearbyRoomsResult, error) {
	if err := s.closeIdleScoreRooms(ctx); err != nil {
		return NearbyRoomsResult{}, err
	}
	if !validLatitude(input.Latitude) || !validLongitude(input.Longitude) {
		return NearbyRoomsResult{}, ErrLocationInvalid
	}
	if input.GameType == "" {
		input.GameType = GameTypeMahjong
	}
	if input.GameType != GameTypeMahjong && input.GameType != GameTypeGeneric {
		return NearbyRoomsResult{}, fmt.Errorf("nearby game type: %w", ErrInvalidInput)
	}
	if input.RadiusMeters == 0 {
		input.RadiusMeters = 3000
	}
	if input.RadiusMeters < 100 || input.RadiusMeters > 20_000 {
		return NearbyRoomsResult{}, fmt.Errorf("nearby radius: %w", ErrInvalidInput)
	}
	if input.Limit == 0 {
		input.Limit = 20
	}
	if input.Limit < 1 || input.Limit > 50 {
		return NearbyRoomsResult{}, fmt.Errorf("nearby limit: %w", ErrInvalidInput)
	}

	latitudeDelta := float64(input.RadiusMeters) / 111_320
	longitudeScale := math.Cos(input.Latitude * math.Pi / 180)
	if math.Abs(longitudeScale) < 0.0001 {
		longitudeScale = 0.0001
	}
	longitudeDelta := float64(input.RadiusMeters) / (111_320 * math.Abs(longitudeScale))
	rows, err := s.store.db.QueryContext(ctx, `
		SELECT r.id, r.code, r.name, r.game_type, CASE WHEN r.unlimited_players = 1 THEN 0 ELSE r.max_players END, r.cents_per_point,
			r.cap_points, CASE WHEN r.password_hash <> '' THEN 1 ELSE 0 END,
			r.latitude, r.longitude, h.display_name,
			(SELECT COUNT(*) FROM score_participants p
			 WHERE p.room_id = r.id AND p.status = 'active')
		FROM score_rooms r
		JOIN score_participants h
			ON h.room_id = r.id AND h.role = 'host' AND h.status = 'active'
		WHERE r.status = 'waiting' AND r.game_type = ?
			AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL
			AND r.latitude BETWEEN ? AND ? AND r.longitude BETWEEN ? AND ?
		ORDER BY r.created_at DESC
		LIMIT 100
	`, input.GameType,
		input.Latitude-latitudeDelta, input.Latitude+latitudeDelta,
		input.Longitude-longitudeDelta, input.Longitude+longitudeDelta,
	)
	if err != nil {
		return NearbyRoomsResult{}, fmt.Errorf("query nearby score rooms: %w", err)
	}
	defer rows.Close()

	rooms := make([]NearbyRoomSummary, 0)
	for rows.Next() {
		var room NearbyRoomSummary
		var latitude, longitude float64
		var requiresPassword int
		if err := rows.Scan(
			&room.ID, &room.Code, &room.Name, &room.GameType, &room.MaxPlayers,
			&room.CentsPerPoint, &room.CapPoints, &requiresPassword,
			&latitude, &longitude, &room.HostDisplayName, &room.ActivePlayers,
		); err != nil {
			return NearbyRoomsResult{}, fmt.Errorf("scan nearby score room: %w", err)
		}
		if room.MaxPlayers > 0 && room.ActivePlayers >= room.MaxPlayers {
			continue
		}
		distance := haversineMeters(input.Latitude, input.Longitude, latitude, longitude)
		if distance > float64(input.RadiusMeters) {
			continue
		}
		room.RequiresPassword = requiresPassword == 1
		room.DistanceMeters = int(math.Round(distance))
		rooms = append(rooms, room)
	}
	if err := rows.Err(); err != nil {
		return NearbyRoomsResult{}, fmt.Errorf("iterate nearby score rooms: %w", err)
	}
	sort.Slice(rooms, func(i, j int) bool {
		if rooms[i].DistanceMeters != rooms[j].DistanceMeters {
			return rooms[i].DistanceMeters < rooms[j].DistanceMeters
		}
		return rooms[i].Code < rooms[j].Code
	})
	if len(rooms) > input.Limit {
		rooms = rooms[:input.Limit]
	}
	return NearbyRoomsResult{Rooms: rooms}, nil
}

func (s *Service) StartRoom(ctx context.Context, actor Actor, meta CommandMeta) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "room.start", nil, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		return s.activateRoom(ctx, tx, room)
	})
}

func (s *Service) activateRoom(ctx context.Context, tx *sql.Tx, room RoomSnapshot) error {
	if room.ZhaJinHuaSettings.RulesVersion == 2 && len(seatedV2(room.Participants)) < 2 {
		return ErrInvalidState
	}
	if room.Status != RoomWaiting || len(activeParticipants(room.Participants)) < 2 {
		return ErrInvalidState
	}
	if room.GameType == GameTypeMahjong && len(room.SeatOrder) > 0 {
		if len(room.SeatOrder) > 4 {
			return ErrInvalidState
		}
		for i, id := range room.SeatOrder {
			if _, err := tx.ExecContext(ctx, "INSERT INTO score_mahjong_seats(participant_id, seat) VALUES (?,?)", id, i+1); err != nil {
				return err
			}
		}
	} else if room.GameType == GameTypeMahjong && len(activeParticipants(room.Participants)) == 4 {
		if err := seedMahjongSeats(ctx, tx, room.ID); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `UPDATE score_rooms SET status = 'active', started_at = ? WHERE id = ?`, s.now().UTC().Unix(), room.ID)
	return err
}

func (s *Service) StartRound(ctx context.Context, actor Actor, meta CommandMeta, input StartRoundInput) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "round.start", input, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.GameType == GameTypeMahjong || room.Scene != SceneGeneric || room.Status != RoomActive || room.CurrentRound != nil || room.CurrentZhaJinHuaHand != nil {
			return ErrInvalidState
		}
		now := s.now().UTC().Unix()
		var number int
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(number), 0) + 1 FROM score_rounds WHERE room_id = ?`, room.ID).Scan(&number); err != nil {
			return fmt.Errorf("find next score round: %w", err)
		}
		roundID := uuid.NewString()
		kind := RoundNormal
		status := RoundCollecting
		roster := participantIDs(activeParticipants(room.Participants))
		if len(roster) < 2 {
			return ErrInvalidState
		}
		if input.ReversesRoundID != "" {
			kind = RoundReversal
			status = RoundReview
			var sourceRosterJSON string
			if err := tx.QueryRowContext(ctx, `
				SELECT roster_json FROM score_rounds
				WHERE id = ? AND room_id = ? AND status = 'confirmed'
			`, input.ReversesRoundID, room.ID).Scan(&sourceRosterJSON); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return ErrRoundNotFound
				}
				return err
			}
			if err := json.Unmarshal([]byte(sourceRosterJSON), &roster); err != nil {
				return err
			}
			active := make(map[string]bool)
			for _, participant := range activeParticipants(room.Participants) {
				active[participant.ID] = true
			}
			for _, participantID := range roster {
				if !active[participantID] {
					return ErrInvalidState
				}
			}
		}
		rosterJSON, _ := json.Marshal(roster)
		_, err := tx.ExecContext(ctx, `
			INSERT INTO score_rounds (
				id, room_id, number, kind, reverses_round_id, status,
				roster_json, created_by, created_at
			) VALUES (?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?)
		`, roundID, room.ID, number, kind, input.ReversesRoundID, status, string(rosterJSON), actor.ParticipantID, now)
		if err != nil {
			return fmt.Errorf("insert score round: %w", err)
		}
		if kind == RoundReversal {
			_, err = tx.ExecContext(ctx, `
				INSERT INTO score_entries (
					round_id, participant_id, delta_points, revision, submitted_at, updated_at
				)
				SELECT ?, participant_id, -delta_points, 1, ?, ?
				FROM score_entries WHERE round_id = ?
			`, roundID, now, now, input.ReversesRoundID)
			if err != nil {
				return fmt.Errorf("insert reversal score entries: %w", err)
			}
		}
		return nil
	})
}

func (s *Service) UpdateZhaJinHuaSettings(ctx context.Context, actor Actor, meta CommandMeta, input UpdateZhaJinHuaSettingsInput) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "zjh.settings.update", input, func(tx *sql.Tx, room RoomSnapshot) error {
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			return s.updateV2Settings(ctx, tx, room, actor, input)
		}
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.Scene != SceneZhaJinHua || room.CurrentZhaJinHuaHand != nil || room.CurrentRound != nil {
			return ErrInvalidState
		}
		if input.ForceOpenThreshold < 2 || input.ForceOpenThreshold > room.MaxPlayers {
			return fmt.Errorf("zha jin hua settings: %w", ErrInvalidInput)
		}
		_, err := tx.ExecContext(ctx, `
			UPDATE score_room_game_configs
			SET force_open_threshold = ?, updated_at = ?
			WHERE room_id = ? AND scene = 'zhajinhua'
		`, input.ForceOpenThreshold, s.now().UTC().Unix(), room.ID)
		if err != nil {
			return fmt.Errorf("update zha jin hua settings: %w", err)
		}
		return nil
	})
}

func (s *Service) StartZhaJinHuaHand(ctx context.Context, actor Actor, meta CommandMeta) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "zjh.hand.start", nil, func(tx *sql.Tx, room RoomSnapshot) error {
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			return s.startV2Hand(ctx, tx, room, actor)
		}
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.Scene != SceneZhaJinHua || room.Status != RoomActive ||
			room.CurrentRound != nil || room.CurrentZhaJinHuaHand != nil {
			return ErrInvalidState
		}
		players := activeParticipants(room.Participants)
		if len(players) < 2 {
			return ErrInvalidState
		}
		var number int
		if err := tx.QueryRowContext(ctx, `
			SELECT COALESCE(MAX(number), 0) + 1 FROM score_zjh_hands WHERE room_id = ?
		`, room.ID).Scan(&number); err != nil {
			return fmt.Errorf("find next zha jin hua hand: %w", err)
		}
		handID := uuid.NewString()
		now := s.now().UTC().Unix()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO score_zjh_hands (
				id, room_id, number, status, pot_points, current_turn_participant_id,
				force_open_threshold, force_open_fee_points, created_by, created_at
			) VALUES (?, ?, ?, 'active', 0, ?, ?, ?, ?, ?)
		`, handID, room.ID, number, players[0].ID, room.ZhaJinHuaSettings.ForceOpenThreshold,
			1, actor.ParticipantID, now); err != nil {
			return fmt.Errorf("insert zha jin hua hand: %w", err)
		}
		for index, participant := range players {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO score_zjh_hand_players (
					hand_id, participant_id, position, status, contribution_points, is_winner
				) VALUES (?, ?, ?, 'active', 0, 0)
			`, handID, participant.ID, index+1); err != nil {
				return fmt.Errorf("insert zha jin hua hand player: %w", err)
			}
		}
		return nil
	})
}

func (s *Service) SubmitZhaJinHuaAction(ctx context.Context, actor Actor, meta CommandMeta, handID string, input ZhaJinHuaActionInput) (RoomSnapshot, error) {
	payload := struct {
		HandID string `json:"handId"`
		ZhaJinHuaActionInput
	}{HandID: handID, ZhaJinHuaActionInput: input}
	// Multiple players can answer the same proposal from the same snapshot.
	// Check the version against that vote inside the transaction, so a
	// concurrent approval cannot invalidate a veto or move it to a later poll.
	isVote := input.ActionType == ZhaJinHuaActionShowdownVote
	version := meta.ExpectedRoomVersion
	if isVote {
		meta.ExpectedRoomVersion = 0
	}
	return s.mutate(ctx, actor, meta, "zjh.action", payload, func(tx *sql.Tx, room RoomSnapshot) error {
		if isVote {
			h := room.CurrentZhaJinHuaHand
			if version != room.Version && (version > room.Version || h == nil || h.ShowdownVote == nil || version < h.ShowdownVote.Version) {
				room.SelfParticipantID = actor.ParticipantID
				return &VersionConflictError{Latest: room}
			}
		}
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			return s.actionV2(ctx, tx, room, actor, handID, input)
		}
		if room.Scene != SceneZhaJinHua || room.Status != RoomActive || room.CurrentZhaJinHuaHand == nil ||
			room.CurrentZhaJinHuaHand.ID != handID {
			return ErrInvalidZJHHand
		}
		hand := room.CurrentZhaJinHuaHand
		if hand.CurrentTurnParticipantID != actor.ParticipantID {
			return ErrNotYourTurn
		}
		actorPlayer := findZhaJinHuaPlayer(hand.Players, actor.ParticipantID)
		if actorPlayer == nil || actorPlayer.Status != ZhaJinHuaPlayerActive {
			return ErrForbidden
		}
		now := s.now().UTC().Unix()
		var targetParticipantID, winnerParticipantID string
		var actionPoints int64
		switch input.ActionType {
		case ZhaJinHuaActionRaise:
			if input.Points <= 0 || input.Points > 2_147_483_647 || hand.PotPoints > 2_147_483_647-input.Points {
				return fmt.Errorf("raise points: %w", ErrInvalidInput)
			}
			actionPoints = input.Points
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_zjh_hand_players
				SET contribution_points = contribution_points + ?
				WHERE hand_id = ? AND participant_id = ?
			`, input.Points, handID, actor.ParticipantID); err != nil {
				return fmt.Errorf("raise zha jin hua contribution: %w", err)
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_zjh_hands SET pot_points = pot_points + ? WHERE id = ?
			`, input.Points, handID); err != nil {
				return fmt.Errorf("raise zha jin hua pot: %w", err)
			}
		case ZhaJinHuaActionFold:
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_zjh_hand_players SET status = 'folded'
				WHERE hand_id = ? AND participant_id = ?
			`, handID, actor.ParticipantID); err != nil {
				return fmt.Errorf("fold zha jin hua player: %w", err)
			}
		case ZhaJinHuaActionForceOpen:
			targetParticipantID = strings.TrimSpace(input.TargetParticipantID)
			winnerParticipantID = strings.TrimSpace(input.WinnerParticipantID)
			targetPlayer := findZhaJinHuaPlayer(hand.Players, targetParticipantID)
			activeCount := activeZhaJinHuaPlayerCount(hand.Players)
			if activeCount > hand.ForceOpenThreshold {
				return ErrForceOpenLocked
			}
			if targetParticipantID == "" || targetParticipantID == actor.ParticipantID ||
				targetPlayer == nil || targetPlayer.Status != ZhaJinHuaPlayerActive {
				return fmt.Errorf("force open target: %w", ErrInvalidInput)
			}
			if winnerParticipantID != actor.ParticipantID && winnerParticipantID != targetParticipantID {
				return fmt.Errorf("force open winner: %w", ErrInvalidInput)
			}
			currentBetPoints, err := currentZhaJinHuaBet(ctx, tx, handID)
			if err != nil {
				return err
			}
			if currentBetPoints <= 0 {
				return ErrForceOpenLocked
			}
			if hand.PotPoints > 2_147_483_647-currentBetPoints {
				return fmt.Errorf("force open fee: %w", ErrInvalidInput)
			}
			actionPoints = currentBetPoints
			loserParticipantID := targetParticipantID
			if winnerParticipantID == targetParticipantID {
				loserParticipantID = actor.ParticipantID
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_zjh_hand_players
				SET contribution_points = contribution_points + ?
				WHERE hand_id = ? AND participant_id = ?
			`, currentBetPoints, handID, actor.ParticipantID); err != nil {
				return fmt.Errorf("charge zha jin hua force open fee: %w", err)
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_zjh_hand_players SET status = 'folded'
				WHERE hand_id = ? AND participant_id = ?
			`, handID, loserParticipantID); err != nil {
				return fmt.Errorf("fold zha jin hua force open loser: %w", err)
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_zjh_hands
				SET pot_points = pot_points + ?, force_open_fee_points = ?
				WHERE id = ?
			`, currentBetPoints, currentBetPoints, handID); err != nil {
				return fmt.Errorf("add zha jin hua force open fee: %w", err)
			}
		default:
			return fmt.Errorf("zha jin hua action: %w", ErrInvalidInput)
		}

		var sequence int
		if err := tx.QueryRowContext(ctx, `
			SELECT COALESCE(MAX(sequence), 0) + 1 FROM score_zjh_actions WHERE hand_id = ?
		`, handID).Scan(&sequence); err != nil {
			return fmt.Errorf("find zha jin hua action sequence: %w", err)
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO score_zjh_actions (
				hand_id, sequence, action_type, actor_participant_id,
				target_participant_id, winner_participant_id, points, created_at
			) VALUES (?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), ?, ?)
		`, handID, sequence, input.ActionType, actor.ParticipantID,
			targetParticipantID, winnerParticipantID, actionPoints, now); err != nil {
			return fmt.Errorf("insert zha jin hua action: %w", err)
		}

		var remaining int
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM score_zjh_hand_players WHERE hand_id = ? AND status = 'active'
		`, handID).Scan(&remaining); err != nil {
			return fmt.Errorf("count active zha jin hua players: %w", err)
		}
		if remaining == 1 {
			var winnerID string
			var potPoints int64
			if err := tx.QueryRowContext(ctx, `
				SELECT p.participant_id, h.pot_points
				FROM score_zjh_hand_players p
				JOIN score_zjh_hands h ON h.id = p.hand_id
				WHERE p.hand_id = ? AND p.status = 'active'
			`, handID).Scan(&winnerID, &potPoints); err != nil {
				return fmt.Errorf("load zha jin hua winner: %w", err)
			}
			return finishZhaJinHuaHand(ctx, tx, handID, winnerID, potPoints, now)
		}
		nextParticipantID, err := nextZhaJinHuaParticipant(ctx, tx, handID, actor.ParticipantID)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE score_zjh_hands SET current_turn_participant_id = ? WHERE id = ?
		`, nextParticipantID, handID); err != nil {
			return fmt.Errorf("advance zha jin hua turn: %w", err)
		}
		return nil
	})
}

func (s *Service) CancelZhaJinHuaHand(ctx context.Context, actor Actor, meta CommandMeta, handID string) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "zjh.hand.cancel", map[string]string{"handId": handID}, func(tx *sql.Tx, room RoomSnapshot) error {
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			return s.cancelV2(ctx, tx, room, actor, handID)
		}
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.Scene != SceneZhaJinHua || room.CurrentZhaJinHuaHand == nil || room.CurrentZhaJinHuaHand.ID != handID {
			return ErrInvalidZJHHand
		}
		_, err := tx.ExecContext(ctx, `
			UPDATE score_zjh_hands
			SET status = 'cancelled', current_turn_participant_id = NULL, cancelled_at = ?
			WHERE id = ?
		`, s.now().UTC().Unix(), handID)
		return err
	})
}

func (s *Service) SubmitEntry(ctx context.Context, actor Actor, meta CommandMeta, roundID string, deltaPoints int64) (RoomSnapshot, error) {
	payload := struct {
		RoundID     string `json:"roundId"`
		DeltaPoints int64  `json:"deltaPoints"`
	}{roundID, deltaPoints}
	return s.mutate(ctx, actor, meta, "entry.submit", payload, func(tx *sql.Tx, room RoomSnapshot) error {
		if deltaPoints < -2_147_483_648 || deltaPoints > 2_147_483_647 {
			return ErrInvalidInput
		}
		if room.Scene != SceneGeneric || room.Status != RoomActive || room.CurrentRound == nil || room.CurrentRound.ID != roundID || room.CurrentRound.Kind != RoundNormal {
			return ErrInvalidState
		}
		if !containsString(room.CurrentRound.Roster, actor.ParticipantID) {
			return ErrForbidden
		}
		now := s.now().UTC().Unix()
		_, err := tx.ExecContext(ctx, `
			INSERT INTO score_entries (
				round_id, participant_id, delta_points, revision, submitted_at, updated_at
			) VALUES (?, ?, ?, 1, ?, ?)
			ON CONFLICT(round_id, participant_id) DO UPDATE SET
				delta_points = excluded.delta_points,
				revision = score_entries.revision + 1,
				updated_at = excluded.updated_at
		`, roundID, actor.ParticipantID, deltaPoints, now, now)
		if err != nil {
			return fmt.Errorf("submit score entry: %w", err)
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM score_confirmations WHERE round_id = ?`, roundID); err != nil {
			return fmt.Errorf("clear score confirmations: %w", err)
		}
		return recomputeRoundStatus(ctx, tx, roundID, len(room.CurrentRound.Roster))
	})
}

func (s *Service) SubmitGifts(ctx context.Context, actor Actor, meta CommandMeta, input SubmitGiftsInput) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "gifts.submit", input, func(tx *sql.Tx, room RoomSnapshot) error {
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			return ErrInvalidState
		}
		if room.Scene != SceneGeneric || room.Status != RoomActive || room.CurrentRound != nil {
			return ErrInvalidState
		}
		active := make(map[string]bool, len(room.Participants))
		for _, participant := range room.Participants {
			if participant.Status == ParticipantActive {
				active[participant.ID] = true
			}
		}
		if !active[actor.ParticipantID] {
			return ErrForbidden
		}
		if len(input.Allocations) == 0 || len(input.Allocations) > len(active)-1 {
			return fmt.Errorf("gift allocations: %w", ErrInvalidInput)
		}
		from := actor.ParticipantID
		if input.FromParticipantID != "" {
			return ErrForbidden
		}
		seen := map[string]bool{}
		var totalPoints int64
		allocations := make([]GiftAllocationInput, len(input.Allocations))
		for index, allocation := range input.Allocations {
			to := strings.TrimSpace(allocation.ToParticipantID)
			if from == to || !active[to] || seen[to] || allocation.Points <= 0 ||
				allocation.Points > 2147483647 || totalPoints > 2147483647-allocation.Points {
				return fmt.Errorf("gift allocation: %w", ErrInvalidInput)
			}
			seen[to] = true
			totalPoints += allocation.Points
			allocations[index] = GiftAllocationInput{ToParticipantID: to, Points: allocation.Points}
		}
		var number int
		if err := tx.QueryRowContext(ctx, `
			SELECT COALESCE(MAX(number), 0) + 1 FROM score_gift_batches WHERE room_id = ?
		`, room.ID).Scan(&number); err != nil {
			return fmt.Errorf("find next score gift batch: %w", err)
		}
		batchID := uuid.NewString()
		now := s.now().UTC().Unix()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO score_gift_batches (
				id, room_id, number, kind, reverses_batch_id, created_by, created_at
			) VALUES (?, ?, ?, 'normal', NULL, ?, ?)
		`, batchID, room.ID, number, actor.ParticipantID, now); err != nil {
			return fmt.Errorf("insert score gift batch: %w", err)
		}
		for _, allocation := range allocations {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO score_point_gifts (batch_id, from_participant_id, to_participant_id, points)
				VALUES (?, ?, ?, ?)
			`, batchID, from, allocation.ToParticipantID, allocation.Points); err != nil {
				return fmt.Errorf("insert score gift: %w", err)
			}
		}
		return nil
	})
}

func (s *Service) ReverseGiftBatch(ctx context.Context, actor Actor, meta CommandMeta, batchID string) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "gifts.reverse", map[string]string{"batchId": batchID}, func(tx *sql.Tx, room RoomSnapshot) error {
		if room.ZhaJinHuaSettings.RulesVersion == 2 {
			return ErrInvalidState
		}
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.Scene != SceneGeneric || room.Status != RoomActive || room.CurrentRound != nil {
			return ErrInvalidState
		}
		batchID = strings.TrimSpace(batchID)
		var kind string
		if err := tx.QueryRowContext(ctx, `
			SELECT kind FROM score_gift_batches WHERE id = ? AND room_id = ?
		`, batchID, room.ID).Scan(&kind); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrGiftBatchNotFound
			}
			return err
		}
		if kind != string(RoundNormal) {
			return ErrInvalidState
		}
		var reversed int
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM score_gift_batches WHERE reverses_batch_id = ?
		`, batchID).Scan(&reversed); err != nil {
			return err
		}
		if reversed > 0 {
			return ErrInvalidState
		}
		rows, err := tx.QueryContext(ctx, `
			SELECT from_participant_id, to_participant_id, points
			FROM score_point_gifts WHERE batch_id = ? ORDER BY from_participant_id, to_participant_id
		`, batchID)
		if err != nil {
			return fmt.Errorf("load score gifts for reversal: %w", err)
		}
		gifts := make([]GiftItem, 0)
		for rows.Next() {
			var gift GiftItem
			if err := rows.Scan(&gift.FromParticipantID, &gift.ToParticipantID, &gift.Points); err != nil {
				_ = rows.Close()
				return err
			}
			gifts = append(gifts, gift)
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return err
		}
		if err := rows.Close(); err != nil {
			return err
		}
		if len(gifts) == 0 {
			return ErrGiftBatchNotFound
		}
		var number int
		if err := tx.QueryRowContext(ctx, `
			SELECT COALESCE(MAX(number), 0) + 1 FROM score_gift_batches WHERE room_id = ?
		`, room.ID).Scan(&number); err != nil {
			return fmt.Errorf("find next score gift reversal: %w", err)
		}
		newBatchID := uuid.NewString()
		now := s.now().UTC().Unix()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO score_gift_batches (
				id, room_id, number, kind, reverses_batch_id, created_by, created_at
			) VALUES (?, ?, ?, 'reversal', ?, ?, ?)
		`, newBatchID, room.ID, number, batchID, actor.ParticipantID, now); err != nil {
			return fmt.Errorf("insert score gift reversal batch: %w", err)
		}
		for _, gift := range gifts {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO score_point_gifts (batch_id, from_participant_id, to_participant_id, points)
				VALUES (?, ?, ?, ?)
			`, newBatchID, gift.ToParticipantID, gift.FromParticipantID, gift.Points); err != nil {
				return fmt.Errorf("insert reversed score gift: %w", err)
			}
		}
		return nil
	})
}

func (s *Service) ConfirmRound(ctx context.Context, actor Actor, meta CommandMeta, roundID string) (RoomSnapshot, error) {
	payload := map[string]string{"roundId": roundID}
	return s.mutate(ctx, actor, meta, "round.confirm", payload, func(tx *sql.Tx, room RoomSnapshot) error {
		if room.Scene != SceneGeneric || room.Status != RoomActive || room.CurrentRound == nil || room.CurrentRound.ID != roundID || room.CurrentRound.Status != RoundReview {
			return ErrInvalidState
		}
		if !containsString(room.CurrentRound.Roster, actor.ParticipantID) {
			return ErrForbidden
		}
		var revision int
		if err := tx.QueryRowContext(ctx, `
			SELECT revision FROM score_entries WHERE round_id = ? AND participant_id = ?
		`, roundID, actor.ParticipantID).Scan(&revision); err != nil {
			return ErrInvalidState
		}
		now := s.now().UTC().Unix()
		_, err := tx.ExecContext(ctx, `
			INSERT INTO score_confirmations (round_id, participant_id, entry_revision, confirmed_at)
			VALUES (?, ?, ?, ?)
			ON CONFLICT(round_id, participant_id) DO UPDATE SET
				entry_revision = excluded.entry_revision,
				confirmed_at = excluded.confirmed_at
		`, roundID, actor.ParticipantID, revision, now)
		if err != nil {
			return fmt.Errorf("confirm score round: %w", err)
		}
		var confirmations int
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*)
			FROM score_confirmations c
			JOIN score_entries e
				ON e.round_id = c.round_id AND e.participant_id = c.participant_id
			WHERE c.round_id = ? AND c.entry_revision = e.revision
		`, roundID).Scan(&confirmations); err != nil {
			return err
		}
		if confirmations == len(room.CurrentRound.Roster) {
			if _, err := tx.ExecContext(ctx, `
				UPDATE score_rounds SET status = 'confirmed', confirmed_at = ? WHERE id = ?
			`, now, roundID); err != nil {
				return fmt.Errorf("complete score round: %w", err)
			}
		}
		return nil
	})
}

func (s *Service) CancelRound(ctx context.Context, actor Actor, meta CommandMeta, roundID string) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "round.cancel", map[string]string{"roundId": roundID}, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.Scene != SceneGeneric || room.Status != RoomActive || room.CurrentRound == nil || room.CurrentRound.ID != roundID {
			return ErrInvalidState
		}
		_, err := tx.ExecContext(ctx, `UPDATE score_rounds SET status = 'cancelled', cancelled_at = ? WHERE id = ?`, s.now().UTC().Unix(), roundID)
		return err
	})
}

func (s *Service) CancelRoom(ctx context.Context, actor Actor, meta CommandMeta) (RoomSnapshot, error) {
	return s.mutate(ctx, actor, meta, "room.cancel", nil, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		canCancelActive := room.Status == RoomActive && (room.GameType == GameTypeMahjong || room.GameType == GameTypeGeneric)
		if (room.Status != RoomWaiting && !canCancelActive) || len(room.GiftBatches) != 0 ||
			len(room.Rounds) != 0 || room.CurrentRound != nil ||
			len(room.ZhaJinHuaHands) != 0 || room.CurrentZhaJinHuaHand != nil || len(room.MahjongHandovers) != 0 {
			return ErrInvalidState
		}
		// Snapshots omit cancelled rounds; persisted history still prevents deleting the room.
		var hasHistory bool
		if err := tx.QueryRowContext(ctx, `SELECT
			EXISTS(SELECT 1 FROM score_gift_batches WHERE room_id = ?) OR
			EXISTS(SELECT 1 FROM score_rounds WHERE room_id = ?) OR
			EXISTS(SELECT 1 FROM score_zjh_hands WHERE room_id = ?)`, room.ID, room.ID, room.ID).Scan(&hasHistory); err != nil {
			return err
		}
		if hasHistory {
			return ErrInvalidState
		}
		if room.GameType == GameTypeMahjong {
			if err := s.clearMahjongRoomInvitations(ctx, tx, room.ID); err != nil {
				return err
			}
		}
		_, err := tx.ExecContext(ctx, `UPDATE score_rooms SET status = 'cancelled', cancelled_at = ? WHERE id = ?`, s.now().UTC().Unix(), room.ID)
		return err
	})
}

func (s *Service) RemoveParticipant(ctx context.Context, actor Actor, meta CommandMeta, participantID string) (RoomSnapshot, error) {
	return s.ManageRemoval(ctx, actor, meta, participantID, "remove")
}

func (s *Service) SettleRoom(ctx context.Context, actor Actor, meta CommandMeta, input SettleRoomInput) (RoomSnapshot, error) {
	payload := struct {
		CentsPerPoint     int64 `json:"centsPerPoint"`
		UseSettlementRate bool  `json:"useSettlementRate"`
	}{CentsPerPoint: input.CentsPerPoint, UseSettlementRate: input.UseSettlementRate}
	return s.mutate(ctx, actor, meta, "room.settle", payload, func(tx *sql.Tx, room RoomSnapshot) error {
		if actor.Role != ParticipantHost {
			return ErrForbidden
		}
		if room.Status != RoomActive || room.CurrentRound != nil || room.CurrentZhaJinHuaHand != nil ||
			(room.ZhaJinHuaSettings.RulesVersion != 2 && len(room.Rounds) == 0 && len(room.GiftBatches) == 0 && len(room.ZhaJinHuaHands) == 0 && len(room.MahjongHandovers) == 0) {
			return ErrInvalidState
		}
		centsPerPoint := input.CentsPerPoint
		if centsPerPoint == 0 && room.ZhaJinHuaSettings.RulesVersion != 2 {
			centsPerPoint = room.CentsPerPoint
		}
		if room.GameType == GameTypeMahjong && !input.UseSettlementRate {
			centsPerPoint = room.CentsPerPoint
		}
		if centsPerPoint < 1 || centsPerPoint > 1_000_000 {
			return fmt.Errorf("settlement rate: %w", ErrInvalidInput)
		}
		balances := make(map[string]int64, len(room.Participants))
		order := make([]string, 0, len(room.Participants))
		settlementBalances := make([]SettlementBalance, 0, len(room.Participants))
		for _, participant := range room.Participants {
			if len(room.MahjongHandovers) != 0 && participant.Status == ParticipantLeft {
				continue
			}
			if room.ZhaJinHuaSettings.RulesVersion == 2 {
				limit := maxExactV2Integer / centsPerPoint
				if participant.TotalPoints > limit || participant.TotalPoints < -limit {
					return ErrInvalidInput
				}
			}
			amount := participant.TotalPoints * centsPerPoint
			balances[participant.ID] = amount
			order = append(order, participant.ID)
			settlementBalances = append(settlementBalances, SettlementBalance{
				ParticipantID: participant.ID,
				TotalPoints:   participant.TotalPoints,
				AmountCents:   amount,
			})
		}
		transfers, err := SettlementTransfers(balances, order)
		if err != nil {
			return err
		}
		balancesJSON, _ := json.Marshal(settlementBalances)
		transfersJSON, _ := json.Marshal(transfers)
		now := s.now().UTC().Unix()
		_, err = tx.ExecContext(ctx, `
			INSERT INTO score_settlements (
				room_id, room_version, balances_json, transfers_json, created_at
			) VALUES (?, ?, ?, ?, ?)
		`, room.ID, room.Version+1, string(balancesJSON), string(transfersJSON), now)
		if err != nil {
			return fmt.Errorf("store score settlement: %w", err)
		}
		if room.GameType == GameTypeMahjong {
			if err := s.clearMahjongRoomInvitations(ctx, tx, room.ID); err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE score_rooms SET status = 'settled', cents_per_point = ?, settled_at = ? WHERE id = ?
		`, centsPerPoint, now, room.ID)
		return err
	})
}

func (s *Service) loadRoomSnapshot(ctx context.Context, q queryer, roomID string) (RoomSnapshot, error) {
	room, err := s.store.loadRoomSnapshot(ctx, q, roomID)
	if room.ZhaJinHuaSettings.RulesVersion == 2 && room.CurrentZhaJinHuaHand == nil && (room.Status == RoomWaiting || room.Status == RoomActive) {
		room.NextZhaJinHuaOpening = nextV2Opening(room)
	}
	if h := room.CurrentZhaJinHuaHand; h != nil && h.ShowdownVote != nil && !s.now().Before(h.ShowdownVote.ExpiresAt) {
		// Resume the same turn on reads and writes, including after a restart.
		h.Phase = "betting"
		h.ShowdownVote = nil
	}
	if h := room.MahjongHandover; h != nil && (room.Status != RoomActive || !s.now().Before(h.ExpiresAt)) {
		room.MahjongHandover = nil
	}
	return room, err
}

func (s *Service) readRoomSnapshot(ctx context.Context, roomID string) (RoomSnapshot, error) {
	tx, err := s.beginRoomTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return RoomSnapshot{}, err
	}
	defer tx.Rollback()
	return s.loadRoomSnapshot(ctx, tx, roomID)
}

func (s *Service) GetRoom(ctx context.Context, actor Actor) (RoomSnapshot, error) {
	room, _, err := s.GetRoomWithGiftReceipt(ctx, actor, "")
	return room, err
}

// GetRoomWithGiftReceipt reads the snapshot and optional command receipt in
// the same transaction. A missing receipt is not proof a request won't commit.
func (s *Service) GetRoomWithGiftReceipt(ctx context.Context, actor Actor, giftActionID string) (RoomSnapshot, string, error) {
	tx, err := s.beginRoomTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return RoomSnapshot{}, "", err
	}
	defer tx.Rollback()
	if err := s.validateActor(ctx, tx, actor, false); err != nil {
		return RoomSnapshot{}, "", err
	}
	room, err := s.loadRoomSnapshot(ctx, tx, actor.RoomID)
	if err != nil {
		return RoomSnapshot{}, "", err
	}
	room.SelfParticipantID = actor.ParticipantID
	var batchID string
	if giftActionID != "" {
		// A successful gift creates exactly one batch. Receipts contain the
		// immutable post-command snapshot with the newest batch first.
		err = tx.QueryRowContext(ctx, `
			SELECT json_extract(result_json, '$.giftBatches[0].id')
			FROM score_command_receipts
			WHERE actor_participant_id = ? AND client_action_id = ? AND command_type = 'gifts.submit'
		`, actor.ParticipantID, giftActionID).Scan(&batchID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return RoomSnapshot{}, "", fmt.Errorf("check gift receipt: %w", err)
		}
	}
	return room, batchID, nil
}

func (s *Service) ListHistory(ctx context.Context, userID string, options HistoryOptions) ([]RoomSnapshot, error) {
	if err := s.closeIdleScoreRooms(ctx); err != nil {
		return nil, err
	}
	query, args, options, err := historyFilter(userID, options)
	if err != nil {
		return nil, err
	}
	query = `SELECT r.id FROM score_rooms r WHERE ` + query
	if options.Scope == "participated" {
		query += ` ORDER BY COALESCE(r.settled_at, r.started_at, r.created_at) DESC, r.created_at DESC`
	} else {
		query += ` ORDER BY r.created_at DESC`
	}
	if options.Limit > 0 {
		query += ` LIMIT ? OFFSET ?`
		args = append(args, options.Limit, options.Offset)
	}

	rows, err := s.store.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	roomIDs := make([]string, 0)
	for rows.Next() {
		var roomID string
		if err := rows.Scan(&roomID); err != nil {
			_ = rows.Close()
			return nil, err
		}
		roomIDs = append(roomIDs, roomID)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	history := make([]RoomSnapshot, 0, len(roomIDs))
	for _, roomID := range roomIDs {
		room, err := s.readRoomSnapshot(ctx, roomID)
		if err != nil {
			return nil, err
		}
		for _, participant := range room.Participants {
			if participant.UserID == userID {
				room.SelfParticipantID = participant.ID
				break
			}
		}
		history = append(history, room)
	}
	return history, nil
}

func (s *Service) CountHistory(ctx context.Context, userID string, options HistoryOptions) (int, error) {
	if err := s.closeIdleScoreRooms(ctx); err != nil {
		return 0, err
	}
	filter, args, _, err := historyFilter(userID, options)
	if err != nil {
		return 0, err
	}
	var total int
	if err := s.store.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM score_rooms r WHERE `+filter, args...).Scan(&total); err != nil {
		return 0, err
	}
	return total, nil
}

func historyFilter(userID string, options HistoryOptions) (string, []any, HistoryOptions, error) {
	userID = strings.TrimSpace(userID)
	if userID == "" {
		return "", nil, options, ErrUnauthorized
	}
	options.Scope = strings.TrimSpace(options.Scope)
	if options.Scope == "" {
		options.Scope = "host"
	}
	if options.Scope != "host" && options.Scope != "participated" {
		return "", nil, options, fmt.Errorf("history scope: %w", ErrInvalidInput)
	}
	if options.Status != "" {
		switch options.Status {
		case RoomWaiting, RoomActive, RoomSettled, RoomCancelled:
		default:
			return "", nil, options, fmt.Errorf("history status: %w", ErrInvalidInput)
		}
	}
	if options.Limit < 0 || options.Limit > 50 || options.Offset < 0 {
		return "", nil, options, fmt.Errorf("history pagination: %w", ErrInvalidInput)
	}

	filter := `r.host_user_id = ?`
	if options.Scope == "participated" {
		filter = `EXISTS (
			SELECT 1 FROM score_participants p
			WHERE p.room_id = r.id AND p.user_id = ?
				AND (p.status <> 'removed' OR r.status IN ('settled', 'cancelled'))
		)`
	}
	args := []any{userID}
	if options.Status != "" {
		filter += ` AND r.status = ?`
		args = append(args, string(options.Status))
	}
	if options.From != nil {
		filter += ` AND COALESCE(r.settled_at, r.started_at, r.created_at) >= ?`
		args = append(args, options.From.UTC().Unix())
	}
	return filter, args, options, nil
}

func (s *Service) ActorForUser(ctx context.Context, roomID, userID string) (Actor, error) {
	var actor Actor
	var role, status string
	err := s.store.db.QueryRowContext(ctx, `
		SELECT p.id, p.room_id, p.user_id, p.role, p.token_version, p.status
		FROM score_participants p
		LEFT JOIN score_mahjong_seats ms ON ms.participant_id = p.id
		WHERE p.room_id = ? AND p.user_id = ?
			AND (p.status IN ('active','removed') OR (p.status = 'left' AND ms.left_at_points IS NOT NULL))
	`, roomID, userID).Scan(&actor.ParticipantID, &actor.RoomID, &actor.UserID, &role, &actor.tokenVersion, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return Actor{}, ErrUnauthorized
	}
	if err != nil {
		return Actor{}, err
	}
	if status == string(ParticipantRemoved) {
		return Actor{}, ErrParticipantRemoved
	}
	actor.Role = ParticipantRole(role)
	return actor, nil
}

func (s *Service) IssueInviteToken(ctx context.Context, actor Actor) (string, error) {
	if err := s.closeIdleScoreRooms(ctx); err != nil {
		return "", err
	}
	if actor.Role != ParticipantHost {
		return "", ErrForbidden
	}
	if err := s.validateActor(ctx, s.store.db, actor, false); err != nil {
		return "", err
	}
	var code string
	if err := s.store.db.QueryRowContext(ctx, `SELECT code FROM score_rooms WHERE id = ? AND `+scoreInviteOpenPredicate, actor.RoomID).Scan(&code); err != nil {
		return "", ErrInvalidState
	}
	return s.signToken(tokenClaims{Type: "score_invite", RoomID: actor.RoomID, Code: code}, s.guestTTL)
}

func (s *Service) IssueInviteCode(ctx context.Context, actor Actor) (InviteCodeResult, error) {
	if err := s.closeIdleScoreRooms(ctx); err != nil {
		return InviteCodeResult{}, err
	}
	if actor.Role != ParticipantHost {
		return InviteCodeResult{}, ErrForbidden
	}
	if err := s.validateActor(ctx, s.store.db, actor, false); err != nil {
		return InviteCodeResult{}, err
	}
	if s.inviteCodeGenerator == nil {
		return InviteCodeResult{}, ErrInviteCodeUnavailable
	}
	scene, err := s.ensureExternalInviteCode(ctx, actor.RoomID)
	if err != nil {
		return InviteCodeResult{}, err
	}
	image, mediaType, width, err := s.inviteCodeGenerator.Generate(ctx, scene)
	if err != nil {
		return InviteCodeResult{}, fmt.Errorf("%w: %v", ErrInviteCodeUnavailable, err)
	}
	return InviteCodeResult{
		InviteScene: scene,
		ImageBase64: base64.StdEncoding.EncodeToString(image),
		MediaType:   mediaType,
		Width:       width,
	}, nil
}

func (s *Service) ensureExternalInviteCode(ctx context.Context, roomID string) (string, error) {
	var existing sql.NullString
	err := s.store.db.QueryRowContext(ctx, `
		SELECT external_invite_code FROM score_rooms
		WHERE id = ? AND `+scoreInviteOpenPredicate+`
	`, roomID).Scan(&existing)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrInvalidState
	}
	if err != nil {
		return "", fmt.Errorf("load score external invite code: %w", err)
	}
	if existing.Valid && strings.TrimSpace(existing.String) != "" {
		return existing.String, nil
	}

	for attempt := 0; attempt < 5; attempt++ {
		scene, err := randomInviteScene()
		if err != nil {
			return "", err
		}
		result, err := s.store.db.ExecContext(ctx, `
			UPDATE score_rooms SET external_invite_code = ?
			WHERE id = ? AND `+scoreInviteOpenPredicate+`
				AND (external_invite_code IS NULL OR external_invite_code = '')
		`, scene, roomID)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				continue
			}
			return "", fmt.Errorf("store score external invite code: %w", err)
		}
		affected, err := result.RowsAffected()
		if err != nil {
			return "", fmt.Errorf("inspect score external invite update: %w", err)
		}
		if affected > 0 {
			return scene, nil
		}
		err = s.store.db.QueryRowContext(ctx, `
			SELECT external_invite_code FROM score_rooms
			WHERE id = ? AND `+scoreInviteOpenPredicate+`
		`, roomID).Scan(&existing)
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrInvalidState
		}
		if err != nil {
			return "", fmt.Errorf("reload score external invite code: %w", err)
		}
		if existing.Valid && strings.TrimSpace(existing.String) != "" {
			return existing.String, nil
		}
	}
	return "", fmt.Errorf("%w: could not allocate invite scene", ErrInviteCodeUnavailable)
}

func randomInviteScene() (string, error) {
	var buffer [16]byte
	if _, err := rand.Read(buffer[:]); err != nil {
		return "", fmt.Errorf("generate score invite scene: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buffer[:]), nil
}

func (s *Service) IssueGuestToken(ctx context.Context, participantID string) (string, error) {
	var roomID, role, status string
	var tokenVersion int
	err := s.store.db.QueryRowContext(ctx, `
		SELECT room_id, role, status, token_version FROM score_participants WHERE id = ?
	`, participantID).Scan(&roomID, &role, &status, &tokenVersion)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrParticipantMissing
	}
	if err != nil {
		return "", err
	}
	if role != string(ParticipantGuest) || status != string(ParticipantActive) {
		return "", ErrForbidden
	}
	return s.signToken(tokenClaims{
		Type: "score_guest", RoomID: roomID, ParticipantID: participantID, TokenVersion: tokenVersion,
	}, s.guestTTL)
}

func (s *Service) AuthenticateGuestToken(ctx context.Context, rawToken string) (Actor, error) {
	claims, err := s.parseToken(rawToken, "score_guest")
	if err != nil {
		return Actor{}, err
	}
	var roomID, role, participantStatus, roomStatus string
	var userID sql.NullString
	var tokenVersion int
	var settledAt, leftAtPoints sql.NullInt64
	err = s.store.db.QueryRowContext(ctx, `
		SELECT p.room_id, p.user_id, p.role, p.status, p.token_version, r.status, r.settled_at, ms.left_at_points
		FROM score_participants p
		JOIN score_rooms r ON r.id = p.room_id
		LEFT JOIN score_mahjong_seats ms ON ms.participant_id = p.id
		WHERE p.id = ? AND p.room_id = ?
	`, claims.ParticipantID, claims.RoomID).Scan(
		&roomID, &userID, &role, &participantStatus, &tokenVersion, &roomStatus, &settledAt, &leftAtPoints,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return Actor{}, ErrUnauthorized
	}
	if err != nil {
		return Actor{}, err
	}
	if participantStatus == string(ParticipantRemoved) && tokenVersion == claims.TokenVersion+1 {
		return Actor{}, ErrParticipantRemoved
	}
	if (role != string(ParticipantHost) && role != string(ParticipantGuest)) ||
		!validMahjongReader(participantStatus, leftAtPoints) || tokenVersion != claims.TokenVersion {
		return Actor{}, ErrUnauthorized
	}
	if !allowsGuestRoomAccess(RoomStatus(roomStatus), nullableUnixTime(settledAt), s.now()) {
		return Actor{}, ErrUnauthorized
	}
	return Actor{ParticipantID: claims.ParticipantID, UserID: userID.String, RoomID: roomID, Role: ParticipantRole(role), tokenVersion: tokenVersion}, nil
}

func allowsGuestRoomAccess(status RoomStatus, settledAt *time.Time, now time.Time) bool {
	switch status {
	case RoomCancelled:
		return false
	case RoomSettled:
		return settledAt != nil && !now.After(settledAt.Add(24*time.Hour))
	default:
		return true
	}
}

func (s *Service) BindParticipantAccount(ctx context.Context, accountID, roomID, participantToken string) (RoomSnapshot, error) {
	accountID = strings.TrimSpace(accountID)
	roomID = strings.TrimSpace(roomID)
	participantToken = strings.TrimSpace(participantToken)
	if accountID == "" || roomID == "" || participantToken == "" {
		return RoomSnapshot{}, ErrUnauthorized
	}

	actor, err := s.AuthenticateGuestToken(ctx, participantToken)
	if err != nil {
		return RoomSnapshot{}, err
	}
	if actor.RoomID != roomID {
		return RoomSnapshot{}, ErrUnauthorized
	}

	tx, err := s.beginRoomTx(ctx, nil)
	if err != nil {
		return RoomSnapshot{}, fmt.Errorf("begin score account binding: %w", err)
	}
	defer tx.Rollback()
	if _, err := s.validateActorState(ctx, tx, actor, true); err != nil {
		return RoomSnapshot{}, err
	}

	var participantRoomID, participantStatus, participantRole, roomStatus string
	var boundUserID sql.NullString
	err = tx.QueryRowContext(ctx, `
		SELECT p.room_id, p.user_id, p.status, p.role, r.status
		FROM score_participants p
		JOIN score_rooms r ON r.id = p.room_id
		WHERE p.id = ? AND p.room_id = ?
	`, actor.ParticipantID, roomID).Scan(
		&participantRoomID, &boundUserID, &participantStatus, &participantRole, &roomStatus,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return RoomSnapshot{}, ErrUnauthorized
	}
	if err != nil {
		return RoomSnapshot{}, fmt.Errorf("load participant for account binding: %w", err)
	}
	if participantRoomID != roomID || participantStatus != string(ParticipantActive) {
		return RoomSnapshot{}, ErrUnauthorized
	}
	if roomStatus == string(RoomCancelled) {
		return RoomSnapshot{}, ErrInvalidState
	}
	boundAccountID := strings.TrimSpace(boundUserID.String)
	if boundAccountID != "" {
		if boundAccountID != accountID {
			return RoomSnapshot{}, ErrAccountAlreadyBound
		}
		room, err := s.loadRoomSnapshot(ctx, tx, roomID)
		if err != nil {
			return RoomSnapshot{}, err
		}
		room.SelfParticipantID = actor.ParticipantID
		if err := tx.Commit(); err != nil {
			return RoomSnapshot{}, fmt.Errorf("commit score account binding: %w", err)
		}
		return room, nil
	}

	var existingParticipantID string
	err = tx.QueryRowContext(ctx, `
		SELECT id FROM score_participants
		WHERE room_id = ? AND user_id = ? AND id <> ?
	`, roomID, accountID, actor.ParticipantID).Scan(&existingParticipantID)
	if err == nil {
		return RoomSnapshot{}, ErrAccountAlreadyBound
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return RoomSnapshot{}, fmt.Errorf("find account participant for binding: %w", err)
	}

	result, err := tx.ExecContext(ctx, `
		UPDATE score_participants SET user_id = ?
		WHERE id = ? AND (user_id IS NULL OR TRIM(user_id) = '')
	`, accountID, actor.ParticipantID)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return RoomSnapshot{}, ErrAccountAlreadyBound
		}
		return RoomSnapshot{}, fmt.Errorf("bind participant account: %w", err)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return RoomSnapshot{}, fmt.Errorf("check participant account binding: %w", err)
	}
	if changed != 1 {
		return RoomSnapshot{}, ErrAccountAlreadyBound
	}
	if participantRole == string(ParticipantHost) {
		if _, err := tx.ExecContext(ctx, `UPDATE score_rooms SET host_user_id = ? WHERE id = ?`, accountID, roomID); err != nil {
			return RoomSnapshot{}, fmt.Errorf("bind score room host account: %w", err)
		}
	}

	room, err := s.loadRoomSnapshot(ctx, tx, roomID)
	if err != nil {
		return RoomSnapshot{}, err
	}
	room.SelfParticipantID = actor.ParticipantID
	if err := tx.Commit(); err != nil {
		return RoomSnapshot{}, fmt.Errorf("commit score account binding: %w", err)
	}
	return room, nil
}

func (s *Service) mutate(
	ctx context.Context,
	actor Actor,
	meta CommandMeta,
	commandType string,
	payload any,
	apply func(*sql.Tx, RoomSnapshot) error,
) (RoomSnapshot, error) {
	if actor.ParticipantID == "" || actor.RoomID == "" {
		return RoomSnapshot{}, ErrUnauthorized
	}
	if strings.TrimSpace(meta.ClientActionID) == "" {
		meta.ClientActionID = uuid.NewString()
	}
	requestHash, err := hashCommand(commandType, payload)
	if err != nil {
		return RoomSnapshot{}, err
	}
	tx, err := s.beginRoomTx(ctx, nil)
	if err != nil {
		return RoomSnapshot{}, fmt.Errorf("begin score command: %w", err)
	}
	defer tx.Rollback()
	status, err := s.validateActorState(ctx, tx, actor, true)
	if err != nil {
		return RoomSnapshot{}, err
	}

	var savedHash, savedJSON string
	err = tx.QueryRowContext(ctx, `
		SELECT request_hash, result_json FROM score_command_receipts
		WHERE actor_participant_id = ? AND client_action_id = ?
	`, actor.ParticipantID, meta.ClientActionID).Scan(&savedHash, &savedJSON)
	if err == nil {
		if savedHash != requestHash {
			return RoomSnapshot{}, ErrActionIDReused
		}
		var room RoomSnapshot
		if err := json.Unmarshal([]byte(savedJSON), &room); err != nil {
			return RoomSnapshot{}, fmt.Errorf("decode score command receipt: %w", err)
		}
		if status == RoomCancelled && room.Status != RoomCancelled {
			return RoomSnapshot{}, ErrInvalidState
		}
		return room, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return RoomSnapshot{}, fmt.Errorf("load score command receipt: %w", err)
	}
	if status == RoomSettled || status == RoomCancelled {
		return RoomSnapshot{}, ErrInvalidState
	}
	room, err := s.loadRoomSnapshot(ctx, tx, actor.RoomID)
	if err != nil {
		return RoomSnapshot{}, err
	}
	if meta.ExpectedRoomVersion > 0 && meta.ExpectedRoomVersion != room.Version {
		room.SelfParticipantID = actor.ParticipantID
		return RoomSnapshot{}, &VersionConflictError{Latest: room}
	}
	if err := apply(tx, room); err != nil {
		return RoomSnapshot{}, err
	}
	now := s.now().UTC()
	if _, err := bumpRoomAndAppendEvent(ctx, tx, room.ID, actor.ParticipantID, commandType, payload, now); err != nil {
		return RoomSnapshot{}, err
	}
	result, err := s.loadRoomSnapshot(ctx, tx, room.ID)
	if err != nil {
		return RoomSnapshot{}, err
	}
	if h := result.MahjongHandover; h != nil && h.Status == "reconfirm" {
		if _, err := tx.ExecContext(ctx, `UPDATE score_mahjong_handovers SET status = 'reconfirm' WHERE id = ? AND status = 'accepted'`, h.ID); err != nil {
			return RoomSnapshot{}, err
		}
	}
	result.SelfParticipantID = actor.ParticipantID
	resultJSON, err := json.Marshal(result)
	if err != nil {
		return RoomSnapshot{}, err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO score_command_receipts (
			actor_participant_id, client_action_id, command_type, request_hash,
			result_room_version, result_json, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?)
	`, actor.ParticipantID, meta.ClientActionID, commandType, requestHash, result.Version, string(resultJSON), now.Unix())
	if err != nil {
		return RoomSnapshot{}, fmt.Errorf("store score command receipt: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return RoomSnapshot{}, fmt.Errorf("commit score command: %w", err)
	}
	return result, nil
}

func (s *Service) validateActor(ctx context.Context, q queryer, actor Actor, write bool) error {
	roomStatus, err := s.validateActorState(ctx, q, actor, write)
	if err != nil {
		return err
	}
	if write && (roomStatus == RoomSettled || roomStatus == RoomCancelled) {
		return ErrInvalidState
	}
	return nil
}

func (s *Service) validateActorState(ctx context.Context, q queryer, actor Actor, write bool) (RoomStatus, error) {
	var roomID, role, participantStatus string
	var roomStatus RoomStatus
	var userID sql.NullString
	var leftAtPoints sql.NullInt64
	var tokenVersion int
	err := q.QueryRowContext(ctx, `
		SELECT p.room_id, p.user_id, p.role, p.status, r.status, p.token_version, ms.left_at_points
		FROM score_participants p
		JOIN score_rooms r ON r.id = p.room_id
		LEFT JOIN score_mahjong_seats ms ON ms.participant_id = p.id
		WHERE p.id = ?
	`, actor.ParticipantID).Scan(&roomID, &userID, &role, &participantStatus, &roomStatus, &tokenVersion, &leftAtPoints)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrUnauthorized
	}
	if err != nil {
		return "", err
	}
	if roomID != actor.RoomID || role != string(actor.Role) || !validMahjongReader(participantStatus, leftAtPoints) ||
		(userID.String != "" && actor.UserID != userID.String) || (actor.tokenVersion != 0 && actor.tokenVersion != tokenVersion) {
		return "", ErrUnauthorized
	}
	if write && participantStatus != string(ParticipantActive) {
		return "", ErrForbidden
	}
	return roomStatus, nil
}

func validMahjongReader(status string, leftAtPoints sql.NullInt64) bool {
	return status == string(ParticipantActive) || (status == string(ParticipantLeft) && leftAtPoints.Valid)
}

func findZhaJinHuaPlayer(players []ZhaJinHuaPlayer, participantID string) *ZhaJinHuaPlayer {
	for index := range players {
		if players[index].ParticipantID == participantID {
			return &players[index]
		}
	}
	return nil
}

func activeZhaJinHuaPlayerCount(players []ZhaJinHuaPlayer) int {
	count := 0
	for _, player := range players {
		if player.Status == ZhaJinHuaPlayerActive {
			count++
		}
	}
	return count
}

func currentZhaJinHuaBet(ctx context.Context, q queryer, handID string) (int64, error) {
	var points int64
	err := q.QueryRowContext(ctx, `
		SELECT COALESCE((
			SELECT points FROM score_zjh_actions
			WHERE hand_id = ? AND action_type = 'raise'
			ORDER BY sequence DESC LIMIT 1
		), 0)
	`, handID).Scan(&points)
	if err != nil {
		return 0, fmt.Errorf("load current zha jin hua bet: %w", err)
	}
	return points, nil
}

func nextZhaJinHuaParticipant(ctx context.Context, tx *sql.Tx, handID, actorParticipantID string) (string, error) {
	var actorPosition int
	if err := tx.QueryRowContext(ctx, `
		SELECT position FROM score_zjh_hand_players
		WHERE hand_id = ? AND participant_id = ?
	`, handID, actorParticipantID).Scan(&actorPosition); err != nil {
		return "", fmt.Errorf("load zha jin hua actor position: %w", err)
	}
	var nextParticipantID string
	if err := tx.QueryRowContext(ctx, `
		SELECT participant_id
		FROM score_zjh_hand_players
		WHERE hand_id = ? AND status = 'active'
		ORDER BY CASE WHEN position > ? THEN 0 ELSE 1 END, position
		LIMIT 1
	`, handID, actorPosition).Scan(&nextParticipantID); err != nil {
		return "", fmt.Errorf("find next zha jin hua player: %w", err)
	}
	return nextParticipantID, nil
}

func finishZhaJinHuaHand(ctx context.Context, tx *sql.Tx, handID, winnerParticipantID string, potPoints, now int64) error {
	rows, err := tx.QueryContext(ctx, `
		SELECT participant_id, contribution_points
		FROM score_zjh_hand_players WHERE hand_id = ?
	`, handID)
	if err != nil {
		return fmt.Errorf("load zha jin hua contributions: %w", err)
	}
	type contribution struct {
		participantID string
		points        int64
	}
	contributions := make([]contribution, 0)
	for rows.Next() {
		var item contribution
		if err := rows.Scan(&item.participantID, &item.points); err != nil {
			_ = rows.Close()
			return fmt.Errorf("scan zha jin hua contribution: %w", err)
		}
		contributions = append(contributions, item)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return fmt.Errorf("iterate zha jin hua contributions: %w", err)
	}
	if err := rows.Close(); err != nil {
		return fmt.Errorf("close zha jin hua contributions: %w", err)
	}
	for _, item := range contributions {
		delta := -item.points
		if item.participantID == winnerParticipantID {
			delta += potPoints
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO score_zjh_ledger (hand_id, participant_id, delta_points)
			VALUES (?, ?, ?)
		`, handID, item.participantID, delta); err != nil {
			return fmt.Errorf("insert zha jin hua ledger: %w", err)
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE score_zjh_hand_players SET is_winner = CASE WHEN participant_id = ? THEN 1 ELSE 0 END
		WHERE hand_id = ?
	`, winnerParticipantID, handID); err != nil {
		return fmt.Errorf("mark zha jin hua winner: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE score_zjh_hands
		SET status = 'finished', current_turn_participant_id = NULL,
			winner_participant_id = ?, finished_at = ?
		WHERE id = ?
	`, winnerParticipantID, now, handID); err != nil {
		return fmt.Errorf("finish zha jin hua hand: %w", err)
	}
	return nil
}

func recomputeRoundStatus(ctx context.Context, tx *sql.Tx, roundID string, rosterCount int) error {
	var submitted int
	var total int64
	if err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*), COALESCE(SUM(delta_points), 0) FROM score_entries WHERE round_id = ?
	`, roundID).Scan(&submitted, &total); err != nil {
		return fmt.Errorf("recompute score round: %w", err)
	}
	status := RoundCollecting
	if submitted == rosterCount && total == 0 {
		status = RoundReview
	}
	_, err := tx.ExecContext(ctx, `UPDATE score_rounds SET status = ? WHERE id = ?`, status, roundID)
	return err
}

func bumpRoomAndAppendEvent(ctx context.Context, tx *sql.Tx, roomID, actorID, eventType string, payload any, now time.Time) (int64, error) {
	result, err := tx.ExecContext(ctx, `
		UPDATE score_rooms
		SET version = version + 1, event_sequence = event_sequence + 1,
			idle_until_ms = CASE WHEN status IN ('waiting','active') THEN ?
				WHEN ? = 'room.idle' THEN idle_until_ms END
		WHERE id = ?
	`, now.Add(roomIdleTimeout).UnixMilli(), eventType, roomID)
	if err != nil {
		return 0, fmt.Errorf("advance score room version: %w", err)
	}
	changed, _ := result.RowsAffected()
	if changed != 1 {
		return 0, ErrRoomNotFound
	}
	var sequence int64
	if err := tx.QueryRowContext(ctx, `SELECT event_sequence FROM score_rooms WHERE id = ?`, roomID).Scan(&sequence); err != nil {
		return 0, err
	}
	payloadJSON, err := json.Marshal(payload)
	if err != nil {
		return 0, err
	}
	if actorID == "" {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO score_room_events (room_id, sequence, event_type, payload_json, actor_participant_id, created_at)
			VALUES (?, ?, ?, ?, NULL, ?)
		`, roomID, sequence, eventType, string(payloadJSON), now.Unix())
	} else {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO score_room_events (room_id, sequence, event_type, payload_json, actor_participant_id, created_at)
			VALUES (?, ?, ?, ?, ?, ?)
		`, roomID, sequence, eventType, string(payloadJSON), actorID, now.Unix())
	}
	if err != nil {
		return 0, fmt.Errorf("append score room event: %w", err)
	}
	return sequence, nil
}

func validRoomPassword(value string) bool {
	if len(value) < 4 || len(value) > 6 {
		return false
	}
	for _, char := range value {
		if char < '0' || char > '9' {
			return false
		}
	}
	return true
}

func validLatitude(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0) && value >= -90 && value <= 90
}

func validLongitude(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0) && value >= -180 && value <= 180
}

func haversineMeters(lat1, lon1, lat2, lon2 float64) float64 {
	const earthRadiusMeters = 6_371_000.0
	lat1Radians := lat1 * math.Pi / 180
	lat2Radians := lat2 * math.Pi / 180
	deltaLat := (lat2 - lat1) * math.Pi / 180
	deltaLon := (lon2 - lon1) * math.Pi / 180
	a := math.Sin(deltaLat/2)*math.Sin(deltaLat/2) +
		math.Cos(lat1Radians)*math.Cos(lat2Radians)*math.Sin(deltaLon/2)*math.Sin(deltaLon/2)
	return earthRadiusMeters * 2 * math.Atan2(math.Sqrt(a), math.Sqrt(1-a))
}

func (s *Service) signToken(claims tokenClaims, ttl time.Duration) (string, error) {
	if len(s.signingKey) < 16 {
		return "", fmt.Errorf("score signing key is too short: %w", ErrInvalidInput)
	}
	now := s.now().UTC()
	claims.RegisteredClaims = jwt.RegisteredClaims{
		Issuer:    "funbox-score",
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(s.signingKey)
	if err != nil {
		return "", fmt.Errorf("sign score token: %w", err)
	}
	return signed, nil
}

func (s *Service) parseToken(rawToken, expectedType string) (tokenClaims, error) {
	claims := tokenClaims{}
	token, err := jwt.ParseWithClaims(
		strings.TrimSpace(rawToken),
		&claims,
		func(token *jwt.Token) (any, error) { return s.signingKey, nil },
		jwt.WithIssuer("funbox-score"),
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithTimeFunc(s.now),
	)
	if err != nil || !token.Valid || claims.Type != expectedType {
		return tokenClaims{}, ErrUnauthorized
	}
	return claims, nil
}

func hashCommand(commandType string, payload any) (string, error) {
	encoded, err := json.Marshal(struct {
		CommandType string `json:"commandType"`
		Payload     any    `json:"payload"`
	}{commandType, payload})
	if err != nil {
		return "", fmt.Errorf("encode score command: %w", err)
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:]), nil
}

func randomRoomCode() (string, error) {
	var buffer [8]byte
	if _, err := rand.Read(buffer[:]); err != nil {
		return "", fmt.Errorf("generate score room code: %w", err)
	}
	return fmt.Sprintf("%06d", binary.BigEndian.Uint64(buffer[:])%1_000_000), nil
}

func normalizeDisplayName(value string) string {
	return strings.ToLower(strings.TrimSpace(value))
}

func activeParticipants(participants []Participant) []Participant {
	active := make([]Participant, 0, len(participants))
	for _, participant := range participants {
		if participant.Status == ParticipantActive {
			active = append(active, participant)
		}
	}
	return active
}

func participantIDs(participants []Participant) []string {
	ids := make([]string, 0, len(participants))
	for _, participant := range participants {
		ids = append(ids, participant.ID)
	}
	return ids
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}
