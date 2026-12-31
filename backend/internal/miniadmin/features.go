package miniadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/roles"
)

var (
	ErrFeatureNotFound = errors.New("mini-program feature not found")
	ErrFeatureInvalid  = errors.New("invalid mini-program feature settings")
	ErrFeatureChanged  = errors.New("mini-program feature settings changed")
)

type FeatureSettings struct {
	RewardedAd        *RewardedAdSettings `json:"rewardedAd,omitempty"`
	Enabled           bool                `json:"enabled"`
	VisiblePlacements []string            `json:"visiblePlacements"`
	Audience          string              `json:"audience"`
	Maintenance       bool                `json:"maintenance"`
}

const RewardedAdID = "rewarded-ad"

type RewardedAdSettings struct {
	AdUnitID        string `json:"adUnitId"`
	Reward          int    `json:"reward"`
	DailyLimit      int    `json:"dailyLimit"`
	CooldownSeconds int    `json:"cooldownSeconds"`
}

var adUnitPattern = regexp.MustCompile(`^adunit-[a-zA-Z0-9_-]{1,100}$`)

func (a RewardedAdSettings) valid(enabled bool) bool {
	return (adUnitPattern.MatchString(a.AdUnitID) || (!enabled && a.AdUnitID == "")) &&
		a.Reward >= 1 && a.Reward <= 10000 && a.DailyLimit >= 1 && a.DailyLimit <= 100 &&
		a.CooldownSeconds >= 0 && a.CooldownSeconds <= 86400
}

type Feature struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Placements   []string `json:"placements"`
	Revision     int      `json:"revision"`
	LastChangeID int64    `json:"lastChangeId,omitempty"`
	FeatureSettings
}

var featureCatalog = []struct {
	id         string
	name       string
	placements []string
}{
	{"mahjong", "麻将计分", []string{"home"}},
	{"poker", "炸金花", []string{"home"}},
	{"zombie", "僵尸大作战", []string{"home", "discover", "recent"}},
	{"fishing", "悠闲钓鱼", []string{"home", "discover", "recent"}},
	{"paws", "喵喵下楼", []string{"home", "discover", "recent"}},
	{"panda", "熊猫咚咚", []string{"home", "discover", "recent"}},
	{"hotstreet", "热斗街区", []string{"home", "discover", "recent"}},
	{"gomoku", "五子棋对战", []string{"home", "discover", "recent"}},
	{"xiangqi", "中国象棋", []string{"home", "discover", "recent"}},
	{"junqi", "军棋对战", []string{"home", "discover", "recent"}},
	{"listening", "听书", []string{"home", "discover", "recent"}},
	{"holdem", "德州扑克 · 好友对战", []string{"home", "discover", "recent"}},
	{"sichuan", "四川麻将 · 好友对战", []string{"home", "discover", "recent"}},
	{"sangong", "比三公 · 好友对战", []string{"home", "discover", "recent"}},
	{"joker", "小丑牌", []string{"home", "discover", "recent"}},
	{"three-card", "炸金花 · 好友对战", []string{"home", "discover", "recent"}},
	{"general", "通用计分", []string{"home"}},
	{"room-join", "加入房间", []string{"home", "score"}},
	{"room-resume", "继续牌局", []string{"home"}},
	{"days-left", "还有几天", []string{"discover", "recent"}},
	{"gift-ledger", "人情簿", []string{"discover", "recent"}},
	{"notebook", "笔记本", []string{"home", "discover", "profile", "recent"}},
	{"memes", "表情包", []string{"home", "discover", "profile", "recent"}},
	{"meetups", "好友组局", []string{"home", "discover", "recent"}},
	{"holidays", "节假日倒计时", []string{"home", "discover", "recent"}},
	{"party", "聚会决定器", []string{"home", "discover", "recent"}},
	{"game-history", "最近战绩", []string{"profile"}},
	{"feedback", "功能反馈", []string{"profile"}},
	{"points-atelier", "积分权益馆 · 个性装扮", []string{"points", "profile", "three-card", "workbench"}},
	{"points-room", "房间主题与全桌礼物", []string{"points", "three-card"}},
	{"points-extras", "游戏装扮与工具权益", []string{"points"}},
	{"points-stats", "积分运营统计", []string{"workbench"}},
	{"add-guide", "「我的小程序」添加引导", []string{"home", "points"}},
	{ShareRewardsID, "分享领积分", []string{"home"}},
	{RewardedAdID, "看广告领积分", []string{"points"}},
	{"website", "更多网页版功能", []string{"home"}},
}

func (s *Store) ListFeatures(ctx context.Context) ([]Feature, error) {
	return s.listFeatures(ctx, `SELECT feature_id, settings, revision, 0 FROM mini_feature_settings WHERE version = ?`)
}

func (s *Store) ListAdminFeatures(ctx context.Context) ([]Feature, error) {
	// Change IDs order publications across entries, even within the same millisecond.
	return s.listFeatures(ctx, `SELECT s.feature_id, s.settings, s.revision,
		(SELECT COALESCE(MAX(id), 0) FROM mini_feature_changes WHERE version = s.version AND feature_id = s.feature_id)
		FROM mini_feature_settings s WHERE s.version = ?`)
}

func (s *Store) listFeatures(ctx context.Context, query string) ([]Feature, error) {
	features := make([]Feature, 0, len(featureCatalog))
	positions := make(map[string]int, len(featureCatalog))
	for _, definition := range featureCatalog {
		positions[definition.id] = len(features)
		feature, _ := defaultFeature(definition.id)
		features = append(features, feature)
	}
	rows, err := s.db.QueryContext(ctx, query, FeatureVersion(ctx))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, settings string
		var revision int
		var lastChangeID int64
		if err := rows.Scan(&id, &settings, &revision, &lastChangeID); err != nil {
			return nil, err
		}
		position, ok := positions[id]
		if ok {
			features[position].LastChangeID = lastChangeID
			if err := applySettings(&features[position], settings, revision); err != nil {
				return nil, err
			}
		}
	}
	return features, rows.Err()
}

func (s *Store) GetFeature(ctx context.Context, id string) (Feature, error) {
	return getFeature(ctx, s.db, id)
}

// A previously issued invitation can deal a new hand on timeout without
// another HTTP request. Recheck its originating entry in the room transaction.
func RematchAllowed(ctx context.Context, tx *sql.Tx, id, placement string) (bool, error) {
	if placement == "" {
		// Older tables have no originating placement. Respect any published
		// global switch, keeping standalone score databases operational.
		var managed bool
		err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='mini_feature_settings')").Scan(&managed)
		if err != nil || !managed {
			return !managed, err
		}
	}
	f, err := getFeature(ctx, tx, id)
	if placement == "" {
		return f.Revision == 0 || (f.Enabled && !f.Maintenance && len(f.VisiblePlacements) > 0), err
	}
	return f.Enabled && !f.Maintenance && slices.Contains(f.VisiblePlacements, placement), err
}

func (s *Store) UpdateFeature(ctx context.Context, id, operatorID string, revision int, settings FeatureSettings) (Feature, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Feature{}, err
	}
	defer tx.Rollback()
	current, err := getFeature(ctx, tx, id)
	if err != nil {
		return Feature{}, err
	}
	if revision != current.Revision {
		return Feature{}, ErrFeatureChanged
	}
	updated, err := saveFeature(ctx, tx, current, operatorID, settings)
	if err != nil {
		return Feature{}, err
	}
	return updated, tx.Commit()
}

func saveFeature(ctx context.Context, tx *sql.Tx, current Feature, operatorID string, settings FeatureSettings) (Feature, error) {
	id := current.ID
	if id == RewardedAdID {
		if current.RewardedAd == nil {
			return Feature{}, ErrFeatureInvalid
		}
		// Older editors only send the four common fields. Never erase the ad settings.
		if settings.RewardedAd == nil {
			settings.RewardedAd = current.RewardedAd
		}
		ad := *settings.RewardedAd
		ad.AdUnitID = strings.TrimSpace(ad.AdUnitID)
		if !ad.valid(settings.Enabled) {
			return Feature{}, ErrFeatureInvalid
		}
		settings.RewardedAd = &ad
	} else if settings.RewardedAd != nil {
		return Feature{}, ErrFeatureInvalid
	}
	if !validSettings(id, current.Placements, settings) {
		return Feature{}, ErrFeatureInvalid
	}
	if current.Enabled == settings.Enabled && current.Audience == settings.Audience &&
		(id != RewardedAdID || *current.RewardedAd == *settings.RewardedAd) &&
		current.Maintenance == settings.Maintenance && slices.Equal(current.VisiblePlacements, settings.VisiblePlacements) {
		err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(id), 0) FROM mini_feature_changes WHERE version = ? AND feature_id = ?`, FeatureVersion(ctx), id).
			Scan(&current.LastChangeID)
		return current, err
	}

	previous, _ := json.Marshal(current.FeatureSettings)
	next, _ := json.Marshal(settings)
	current.Revision++
	_, err := tx.ExecContext(ctx, `INSERT INTO mini_feature_settings(version, feature_id, settings, revision)
		VALUES (?, ?, ?, ?) ON CONFLICT(version, feature_id) DO UPDATE SET settings = excluded.settings, revision = excluded.revision`,
		FeatureVersion(ctx), id, string(next), current.Revision)
	if err != nil {
		return Feature{}, err
	}
	err = tx.QueryRowContext(ctx, `INSERT INTO mini_feature_changes
		(version, feature_id, operator_id, previous_settings, settings, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
		FeatureVersion(ctx), id, operatorID, string(previous), string(next), time.Now().UnixMilli()).Scan(&current.LastChangeID)
	if err != nil {
		return Feature{}, err
	}
	current.FeatureSettings = settings
	return current, nil
}

func (f Feature) Allows(role roles.Role) bool {
	switch f.Audience {
	case "all":
		return true
	case "signed_in":
		return roles.IsValid(role)
	case "vip":
		return role == roles.VIP || role == roles.SVIP
	case "svip":
		return role == roles.SVIP
	default:
		return false
	}
}

func defaultFeature(id string) (Feature, error) {
	for _, definition := range featureCatalog {
		if definition.id == id {
			f := Feature{
				ID: id, Name: definition.name, Placements: slices.Clone(definition.placements),
				FeatureSettings: FeatureSettings{
					Enabled:           id != "website" && id != "holdem" && id != "sichuan" && id != "sangong" && id != "junqi" && id != "joker" && id != "add-guide" && id != "hotstreet",
					Audience:          "all",
					VisiblePlacements: slices.Clone(definition.placements),
				},
			}
			if id == RewardedAdID {
				f.Enabled = false
				f.Audience = "mini_admin"
				f.RewardedAd = &RewardedAdSettings{Reward: 50, DailyLimit: 3, CooldownSeconds: 60}
			}
			return f, nil
		}
	}
	return Feature{}, ErrFeatureNotFound
}

func getFeature(ctx context.Context, db rowQueryer, id string) (Feature, error) {
	feature, err := defaultFeature(id)
	if err != nil {
		return Feature{}, err
	}
	var settings string
	var revision int
	err = db.QueryRowContext(ctx, `SELECT settings, revision FROM mini_feature_settings WHERE version = ? AND feature_id = ?`, FeatureVersion(ctx), id).
		Scan(&settings, &revision)
	if errors.Is(err, sql.ErrNoRows) {
		return feature, nil
	}
	if err != nil {
		return Feature{}, err
	}
	if err := applySettings(&feature, settings, revision); err != nil {
		return Feature{}, err
	}
	return feature, nil
}

func applySettings(feature *Feature, settings string, revision int) error {
	feature.Revision = revision
	return json.Unmarshal([]byte(settings), &feature.FeatureSettings)
}

func validSettings(id string, placements []string, settings FeatureSettings) bool {
	switch settings.Audience {
	case "all", "signed_in", "vip", "svip":
	case "mini_admin":
		if id != RewardedAdID {
			return false
		}
	default:
		return false
	}
	if settings.VisiblePlacements == nil {
		return false
	}
	seen := make(map[string]bool)
	for _, placement := range settings.VisiblePlacements {
		if seen[placement] || !slices.Contains(placements, placement) {
			return false
		}
		seen[placement] = true
	}
	return true
}
