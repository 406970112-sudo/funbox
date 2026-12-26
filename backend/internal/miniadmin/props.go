package miniadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strings"
	"time"
)

type Prop struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	Unlock  int    `json:"unlockPrice"`
	Use     int    `json:"usePrice"`
	Sort    int    `json:"sortOrder"`
	Updated int64  `json:"updatedAt"`
	Group   string `json:"groupName,omitempty"`
	Number  int    `json:"number,omitempty"`
}
type PropLimits struct {
	Cooldown int `json:"cooldownMs"`
	Burst    int `json:"burstLimit"`
	Window   int `json:"burstWindowSec"`
}
type PropConfig struct {
	Revision int          `json:"revision"`
	Settings PropLimits   `json:"settings"`
	Items    []Prop       `json:"items"`
	Changes  []PropChange `json:"changes,omitempty"`
}
type PropChange struct {
	Operator string          `json:"operatorId"`
	At       int64           `json:"at"`
	Before   json.RawMessage `json:"before"`
	After    json.RawMessage `json:"after"`
}
type PropCatalog struct {
	Props   []Prop     `json:"props"`
	Limits  PropLimits `json:"limits"`
	Owned   []string   `json:"ownedProps"`
	Balance int        `json:"balance"`
}

// Number is a stable admin search key, independent of the editable display order.
var propSeeds = []Prop{
	{ID: "tomato", Name: "砸番茄", Use: 1, Sort: 1, Number: 1},
	{ID: "cappuccino", Name: "倒卡布奇诺", Unlock: 10, Use: 2, Sort: 2, Number: 2},
	{ID: "rose", Name: "献玫瑰", Use: 1, Sort: 3, Number: 3},
	{ID: "egg", Name: "扔鸡蛋", Use: 1, Sort: 4, Number: 4},
	{ID: "splash", Name: "泼冷水", Unlock: 10, Use: 2, Sort: 5, Number: 5},
	{ID: "bomb", Name: "小炸弹", Unlock: 20, Use: 3, Sort: 6, Number: 6},
	{ID: "cheers", Name: "干杯碰杯", Use: 1, Sort: 7, Number: 7},
	{ID: "chicken", Name: "抓小鸡", Unlock: 10, Use: 2, Sort: 8, Number: 8},
	{ID: "slipper", Name: "飞拖鞋", Group: "搞怪", Unlock: 0, Use: 1, Sort: 9, Number: 9},
	{ID: "pan", Name: "平底锅", Group: "搞怪", Unlock: 10, Use: 2, Sort: 10, Number: 10},
	{ID: "glove", Name: "弹簧拳套", Group: "搞怪", Unlock: 10, Use: 2, Sort: 11, Number: 11},
	{ID: "award", Name: "影帝奖杯", Group: "牌桌", Unlock: 10, Use: 2, Sort: 12, Number: 12},
	{ID: "tissue", Name: "递纸巾", Group: "牌桌", Unlock: 0, Use: 1, Sort: 13, Number: 13},
	{ID: "abacus", Name: "送算盘", Group: "牌桌", Unlock: 0, Use: 1, Sort: 14, Number: 14},
	{ID: "storm", Name: "雷劈", Group: "搞怪", Unlock: 20, Use: 3, Sort: 15, Number: 15},
	{ID: "koi", Name: "送锦鲤", Group: "友好", Unlock: 0, Use: 2, Sort: 16, Number: 16},
	{ID: "shield", Name: "盾牌", Group: "搞怪", Unlock: 0, Use: 1, Sort: 17, Number: 17},
	{ID: "crown", Name: "戴皇冠", Group: "友好", Unlock: 20, Use: 3, Sort: 18, Number: 18},
	{ID: "umbrella", Name: "雨伞", Group: "搞怪", Unlock: 0, Use: 1, Sort: 19, Number: 19},
	{ID: "ice", Name: "冰封", Group: "搞怪", Unlock: 10, Use: 2, Sort: 20, Number: 20},
	{ID: "poop", Name: "臭便便", Group: "搞怪", Unlock: 0, Use: 1, Sort: 21, Number: 21},
	{ID: "sock", Name: "臭袜子", Group: "搞怪", Unlock: 0, Use: 1, Sort: 22, Number: 22},
	{ID: "swat", Name: "苍蝇拍", Group: "搞怪", Unlock: 0, Use: 1, Sort: 23, Number: 23},
	{ID: "crackers", Name: "放鞭炮", Group: "搞怪", Unlock: 0, Use: 2, Sort: 24, Number: 24},
	{ID: "fish", Name: "咸鱼拍脸", Group: "搞怪", Unlock: 0, Use: 2, Sort: 25, Number: 25},
	{ID: "turtle", Name: "送乌龟", Group: "牌桌", Unlock: 0, Use: 1, Sort: 26, Number: 26},
	{ID: "alarm", Name: "闹钟", Group: "牌桌", Unlock: 0, Use: 1, Sort: 27, Number: 27},
	{ID: "cage", Name: "送鸡笼", Group: "牌桌", Unlock: 0, Use: 1, Sort: 28, Number: 28},
	{ID: "ox", Name: "你真牛", Group: "牌桌", Unlock: 0, Use: 1, Sort: 29, Number: 29},
	{ID: "mirror", Name: "照妖镜", Group: "牌桌", Unlock: 0, Use: 2, Sort: 30, Number: 30},
	{ID: "luck", Name: "吸欧气", Group: "牌桌", Unlock: 10, Use: 2, Sort: 31, Number: 31},
	{ID: "ace", Name: "赌神降临", Group: "牌桌", Unlock: 20, Use: 3, Sort: 32, Number: 32},
	{ID: "milk", Name: "喝口奶", Group: "牌桌", Unlock: 0, Use: 1, Sort: 33, Number: 33},
	{ID: "lemon", Name: "柠檬精", Group: "牌桌", Unlock: 0, Use: 1, Sort: 34, Number: 34},
	{ID: "clap", Name: "鼓掌", Group: "友好", Unlock: 0, Use: 0, Sort: 35, Number: 35},
	{ID: "fireworks", Name: "放烟花", Group: "友好", Unlock: 0, Use: 2, Sort: 36, Number: 36},
	{ID: "fortune", Name: "送福气", Group: "友好", Unlock: 0, Use: 1, Sort: 37, Number: 37},
	{ID: "boba", Name: "请喝奶茶", Group: "友好", Unlock: 0, Use: 1, Sort: 38, Number: 38},
	{ID: "leg", Name: "加鸡腿", Group: "友好", Unlock: 0, Use: 1, Sort: 39, Number: 39},
	{ID: "handshake", Name: "握个手", Group: "友好", Unlock: 0, Use: 0, Sort: 40, Number: 40},
	{ID: "hug", Name: "抱抱", Group: "友好", Unlock: 0, Use: 1, Sort: 41, Number: 41},
	{ID: "bow", Name: "甘拜下风", Group: "友好", Unlock: 0, Use: 0, Sort: 42, Number: 42},
	{ID: "fan", Name: "诸葛扇", Group: "棋局", Unlock: 0, Use: 1, Sort: 43, Number: 43},
	{ID: "seal", Name: "妙手盖章", Group: "棋局", Unlock: 0, Use: 1, Sort: 44, Number: 44},
	{ID: "scroll", Name: "下战书", Group: "棋局", Unlock: 0, Use: 1, Sort: 45, Number: 45},
	{ID: "salute", Name: "抱拳", Group: "棋局", Unlock: 0, Use: 0, Sort: 46, Number: 46},
	{ID: "candle", Name: "点蜡烛", Group: "棋局", Unlock: 0, Use: 1, Sort: 47, Number: 47},
	{ID: "horse", Name: "送木马", Group: "棋局", Unlock: 0, Use: 1, Sort: 48, Number: 48},
	{ID: "gongfu", Name: "功夫茶", Group: "棋局", Unlock: 0, Use: 1, Sort: 49, Number: 49},
	{ID: "director", Name: "导演板", Group: "牌桌", Use: 0, Sort: 50, Number: 50},
	{ID: "wash", Name: "搓衣板", Group: "牌桌", Use: 1, Sort: 51, Number: 51},
	{ID: "buoy", Name: "救生圈", Group: "牌桌", Use: 1, Sort: 52, Number: 52},
	{ID: "extinguisher", Name: "灭火器", Group: "牌桌", Use: 1, Sort: 53, Number: 53},
	{ID: "magnet", Name: "吸金磁铁", Group: "牌桌", Use: 2, Sort: 54, Number: 54},
	{ID: "shades", Name: "墨镜", Group: "牌桌", Use: 1, Sort: 55, Number: 55},
	{ID: "counter", Name: "验钞机", Group: "牌桌", Use: 2, Sort: 56, Number: 56},
	{ID: "bowl", Name: "讨饭碗", Group: "牌桌", Use: 1, Sort: 57, Number: 57},
	{ID: "rod", Name: "钓鱼竿", Group: "牌桌", Use: 1, Sort: 58, Number: 58},
	{ID: "bricks", Name: "搬砖", Group: "牌桌", Use: 1, Sort: 59, Number: 59},
	{ID: "clothes", Name: "收衣服", Group: "麻将", Use: 1, Sort: 60, Number: 60},
	{ID: "wind", Name: "电风扇", Group: "麻将", Use: 1, Sort: 61, Number: 61},
	{ID: "chili", Name: "送辣椒", Group: "麻将", Use: 1, Sort: 62, Number: 62},
	{ID: "hotpot", Name: "请吃火锅", Group: "麻将", Use: 2, Sort: 63, Number: 63},
	{ID: "pig", Name: "戴猪鼻", Group: "麻将", Use: 1, Sort: 64, Number: 64},
	{ID: "match", Name: "点火柴", Group: "麻将", Use: 1, Sort: 65, Number: 65},
	{ID: "flower", Name: "送盆栽", Group: "麻将", Use: 1, Sort: 66, Number: 66},
	{ID: "mat", Name: "送凉席", Group: "麻将", Use: 1, Sort: 67, Number: 67},
	{ID: "basin", Name: "洗手盆", Group: "麻将", Use: 1, Sort: 68, Number: 68},
	{ID: "apprentice", Name: "拜师帖", Group: "棋局", Use: 1, Sort: 69, Number: 69},
	{ID: "wall", Name: "砌堵墙", Group: "棋局", Use: 1, Sort: 70, Number: 70},
	{ID: "ladder", Name: "送梯子", Group: "棋局", Use: 1, Sort: 71, Number: 71},
	{ID: "shoe", Name: "马蹄铁", Group: "棋局", Use: 1, Sort: 72, Number: 72},
	{ID: "guard", Name: "护驾", Group: "棋局", Use: 1, Sort: 73, Number: 73},
	{ID: "bulb", Name: "开窍灯", Group: "棋局", Use: 0, Sort: 74, Number: 74},
	{ID: "book", Name: "送棋谱", Group: "棋局", Use: 1, Sort: 75, Number: 75},
	{ID: "tap", Name: "叩指礼", Group: "友好", Use: 0, Sort: 76, Number: 76},
}

var propGroupName = regexp.MustCompile(`^[a-zA-Z0-9一-龥]{1,6}$`)
var (
	ErrPropInvalid  = errors.New("prop_invalid")
	ErrPropConfig   = errors.New("prop_config_invalid")
	ErrPropConflict = errors.New("prop_config_changed")
	ErrPropDisabled = errors.New("prop_disabled")
	ErrPropPrice    = errors.New("prop_price_changed")
	ErrPropOwned    = errors.New("prop_owned")
	ErrPropLocked   = errors.New("prop_locked")
	ErrPropLogin    = errors.New("prop_login_required")
	ErrPropReused   = errors.New("prop_request_reused")
)

func migrateProps(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`CREATE TABLE IF NOT EXISTS mini_prop_configs(
 prop_id TEXT PRIMARY KEY,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 unlock_price INTEGER NOT NULL CHECK(unlock_price BETWEEN 0 AND 100000),
 use_price INTEGER NOT NULL CHECK(use_price BETWEEN 0 AND 10000), sort_order INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mini_prop_groups(
 prop_id TEXT PRIMARY KEY REFERENCES mini_prop_configs(prop_id) ON DELETE CASCADE,
 group_name TEXT NOT NULL CHECK(length(group_name) BETWEEN 1 AND 6));
 CREATE TABLE IF NOT EXISTS mini_prop_settings(singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 cooldown_ms INTEGER NOT NULL CHECK(cooldown_ms BETWEEN 500 AND 10000),
 burst_limit INTEGER NOT NULL CHECK(burst_limit BETWEEN 1 AND 10),
 burst_window_sec INTEGER NOT NULL CHECK(burst_window_sec BETWEEN 3 AND 60),
 revision INTEGER NOT NULL,updated_by TEXT NOT NULL,updated_at INTEGER NOT NULL);
 INSERT OR IGNORE INTO mini_prop_settings VALUES(1,800,3,5,1,'',unixepoch()*1000);
 CREATE TABLE IF NOT EXISTS mini_prop_config_changes(id INTEGER PRIMARY KEY,operator_id TEXT NOT NULL,
 previous_snapshot TEXT NOT NULL,next_snapshot TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mini_prop_ownership(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 prop_id TEXT NOT NULL REFERENCES mini_prop_configs(prop_id), created INTEGER NOT NULL, PRIMARY KEY(user_id,prop_id));
 CREATE TABLE IF NOT EXISTS mini_prop_transactions(id INTEGER PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 prop_id TEXT NOT NULL REFERENCES mini_prop_configs(prop_id), kind TEXT NOT NULL,request_id TEXT NOT NULL,room_ref TEXT NOT NULL,
 delta INTEGER NOT NULL CHECK((kind IN ('unlock','use') AND delta<0) OR (kind='refund' AND delta>0)),
 created INTEGER NOT NULL,after_point_id INTEGER NOT NULL,after_topup_id INTEGER NOT NULL,after_guide INTEGER NOT NULL,after_task_id INTEGER NOT NULL,
 UNIQUE(user_id,kind,request_id));
 CREATE INDEX IF NOT EXISTS mini_prop_tx_user ON mini_prop_transactions(user_id,id DESC);
 CREATE TABLE IF NOT EXISTS mini_match_prop_uses(
 id INTEGER PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 match_id TEXT NOT NULL,prop_id TEXT NOT NULL REFERENCES mini_prop_configs(prop_id),
 request_id TEXT NOT NULL,room_ref TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>0),
 created INTEGER NOT NULL,UNIQUE(user_id,request_id));`)
	if err != nil {
		return err
	}
	// Preserve the operator's order, even if it has gaps beyond the seed
	// numbers. At the sort limit readProps keeps equal keys in seed order.
	var last int
	if err := tx.QueryRow("SELECT COALESCE(MAX(sort_order),0) FROM mini_prop_configs").Scan(&last); err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	for _, p := range propSeeds {
		order := min(100000, max(p.Sort, last+1))
		res, err := tx.Exec("INSERT OR IGNORE INTO mini_prop_configs VALUES(?,1,?,?,?,?)", p.ID, p.Unlock, p.Use, order, now)
		if err != nil {
			return err
		}
		if added, err := res.RowsAffected(); err != nil {
			return err
		} else if added > 0 {
			last = order
		}
	}
	return tx.Commit()
}
func ownedProps(ctx context.Context, tx *sql.Tx, uid string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, "SELECT prop_id FROM mini_prop_ownership WHERE user_id=? ORDER BY created DESC", uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
func readProps(ctx context.Context, tx *sql.Tx) (cfg PropConfig, err error) {
	l := &cfg.Settings
	err = tx.QueryRowContext(ctx, "SELECT revision,cooldown_ms,burst_limit,burst_window_sec FROM mini_prop_settings").Scan(&cfg.Revision, &l.Cooldown, &l.Burst, &l.Window)
	if err != nil {
		return
	}
	rows, err := tx.QueryContext(ctx, `SELECT c.prop_id,enabled,unlock_price,use_price,sort_order,updated_at,COALESCE(g.group_name,'')
 FROM mini_prop_configs c LEFT JOIN mini_prop_groups g ON c.prop_id=g.prop_id`)
	if err != nil {
		return
	}
	defer rows.Close()
	byID := make(map[string]Prop, len(propSeeds))
	for rows.Next() {
		var p Prop
		if err = rows.Scan(&p.ID, &p.Enabled, &p.Unlock, &p.Use, &p.Sort, &p.Updated, &p.Group); err != nil {
			return
		}
		byID[p.ID] = p
	}
	if err = rows.Err(); err != nil {
		return
	}
	for _, seed := range propSeeds {
		p, ok := byID[seed.ID]
		if !ok {
			return cfg, sql.ErrNoRows
		}
		p.Name, p.Number = seed.Name, seed.Number
		if p.Group == "" {
			p.Group = seed.Group
		}
		if p.Group == "" {
			p.Group = "经典互动"
		}
		cfg.Items = append(cfg.Items, p)
	}
	sort.SliceStable(cfg.Items, func(i, j int) bool { return cfg.Items[i].Sort < cfg.Items[j].Sort })
	return
}
func (s *Store) PropCatalog(ctx context.Context, uid string) (c PropCatalog, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	cfg, err := readProps(ctx, tx)
	if err != nil {
		return
	}
	c.Props = []Prop{}
	c.Limits = cfg.Settings
	for _, p := range cfg.Items {
		if p.Enabled {
			p.Group, p.Number = "", 0
			c.Props = append(c.Props, p)
		}
	}
	c.Owned, err = ownedProps(ctx, tx, uid)
	if err == nil && uid != "" {
		var w Wallet
		w, err = summary(ctx, tx, uid, time.Now())
		c.Balance = w.Balance - w.Held
	}
	return
}
func (s *Store) PropConfig(ctx context.Context) (cfg PropConfig, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	cfg, err = readProps(ctx, tx)
	if err != nil {
		return
	}
	rows, err := tx.QueryContext(ctx, "SELECT operator_id,created_at,previous_snapshot,next_snapshot FROM mini_prop_config_changes ORDER BY id DESC LIMIT 10")
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var change PropChange
		var a, b string
		if err = rows.Scan(&change.Operator, &change.At, &a, &b); err != nil {
			return
		}
		change.Before = json.RawMessage(a)
		change.After = json.RawMessage(b)
		cfg.Changes = append(cfg.Changes, change)
	}
	return cfg, rows.Err()
}
func (s *Store) UpdateProps(ctx context.Context, op string, in PropConfig) error {
	l := in.Settings
	// An editor opened before the upgrade may submit the complete original
	// catalog. Only accept that exact set, never an arbitrary partial list.
	const previousCount = 49
	legacy := len(in.Items) == previousCount
	if (!legacy && len(in.Items) != len(propSeeds)) || l.Cooldown < 500 || l.Cooldown > 10000 || l.Burst < 1 || l.Burst > 10 || l.Window < 3 || l.Window > 60 {
		return ErrPropConfig
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	old, err := readProps(ctx, tx)
	if err != nil {
		return err
	}
	if old.Revision != in.Revision {
		return ErrPropConflict
	}
	now := time.Now().UnixMilli()
	res, err := tx.ExecContext(ctx, `UPDATE mini_prop_settings SET revision=revision+1,updated_by=?,updated_at=?,cooldown_ms=?,burst_limit=?,burst_window_sec=? WHERE revision=?`, op, now, l.Cooldown, l.Burst, l.Window, in.Revision)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrPropConflict
	}
	remaining := make(map[string]Prop, len(old.Items))
	for _, p := range old.Items {
		remaining[p.ID] = p
	}
	for _, p := range in.Items {
		prev, ok := remaining[p.ID]
		if !ok || (legacy && prev.Number > previousCount) || p.Unlock < 0 || p.Unlock > 100000 || p.Use < 0 || p.Use > 10000 || p.Sort < 0 || p.Sort > 100000 {
			return ErrPropConfig
		}
		delete(remaining, p.ID)
		// A missing group on older clients preserves the current assignment.
		if p.Group != "" && p.Group != prev.Group {
			if !propGroupName.MatchString(p.Group) || p.Group == "全部分组" || p.Group == "不修改" {
				return ErrPropConfig
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO mini_prop_groups(prop_id,group_name) VALUES(?,?)
 ON CONFLICT(prop_id) DO UPDATE SET group_name=excluded.group_name`, p.ID, p.Group); err != nil {
				return err
			}
		}
		res, err = tx.ExecContext(ctx, "UPDATE mini_prop_configs SET enabled=?,unlock_price=?,use_price=?,sort_order=?,updated_at=? WHERE prop_id=?", p.Enabled, p.Unlock, p.Use, p.Sort, now, p.ID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrPropConfig
		}
	}
	next, err := readProps(ctx, tx)
	if err != nil {
		return err
	}
	a, _ := json.Marshal(old)
	b, _ := json.Marshal(next)
	if _, err = tx.ExecContext(ctx, "INSERT INTO mini_prop_config_changes(operator_id,previous_snapshot,next_snapshot,created_at) VALUES(?,?,?,?)", op, string(a), string(b), now); err != nil {
		return err
	}
	return tx.Commit()
}

type PropOrder struct {
	ID       string
	Request  string
	Room     string
	Expected *int
}

func propEntry(ctx context.Context, tx *sql.Tx, uid string, o PropOrder, kind string, delta int) error {
	// Preserve the order of all five sources even when timestamps coincide.
	_, err := tx.ExecContext(ctx, `INSERT INTO mini_prop_transactions(user_id,prop_id,kind,request_id,room_ref,delta,created,after_point_id,after_topup_id,after_guide,after_task_id)
 SELECT ?,?,?,?,?,?,?, COALESCE(MAX(point_id),0),COALESCE(MAX(topup_id),0),COALESCE(MAX(guide_order),0),COALESCE(MAX(task_id),0)
 FROM mini_points_ledger WHERE user_id=?`, uid, o.ID, kind, o.Request, o.Room, delta, time.Now().Unix(), uid)
	return err
}

func (s *Store) UnlockProp(ctx context.Context, uid string, o PropOrder) error {
	_, err := s.buyProp(ctx, uid, o, "unlock")
	return err
}
func (s *Store) UseProp(ctx context.Context, uid string, o PropOrder) (int, error) {
	return s.buyProp(ctx, uid, o, "use")
}

func (s *Store) buyProp(ctx context.Context, uid string, o PropOrder, kind string) (int, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	price, err := chargeProp(ctx, tx, uid, o, kind)
	if err != nil {
		return 0, err
	}
	return price, tx.Commit()
}

// Both stores normally point at the same SQLite file. When they do, use
// the event's transaction so a crash cannot separate delivery and payment.
// A separate wallet store commits independently and requires compensation.
func (s *Store) ChargeForEvent(ctx context.Context, tx *sql.Tx, uid string, o PropOrder) (int, bool, error) {
	const query = "SELECT file FROM pragma_database_list WHERE name='main'"
	var wallet, game string
	if err := s.db.QueryRowContext(ctx, query).Scan(&wallet); err != nil {
		return 0, false, err
	}
	if err := tx.QueryRowContext(ctx, query).Scan(&game); err != nil {
		return 0, false, err
	}
	if wallet != "" && game == wallet {
		price, err := chargeProp(ctx, tx, uid, o, "use")
		return price, false, err
	}
	price, err := s.UseProp(ctx, uid, o)
	return price, err == nil && price > 0, err
}
func propPrice(ctx context.Context, tx *sql.Tx, uid string, o PropOrder, kind string) (int, error) {
	var err error

	if strings.TrimSpace(o.Request) == "" || len(o.Request) > 96 || o.Expected == nil || *o.Expected < 0 {
		return 0, ErrPropInvalid
	}
	var id, room string
	var delta int
	err = tx.QueryRowContext(ctx, "SELECT prop_id,room_ref,delta FROM mini_prop_transactions WHERE user_id=? AND kind=? AND request_id=?", uid, kind, o.Request).Scan(&id, &room, &delta)
	if err == nil {
		if id != o.ID || room != o.Room || delta != -*o.Expected {
			return 0, ErrPropReused
		}
		if kind == "unlock" {
			return 0, nil
		}
		// Only score receipts may acknowledge a replay. Never spend an old debit again.
		return 0, ErrPropReused
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	if kind == "use" {
		var pending bool
		err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM mini_match_prop_uses WHERE user_id=? AND request_id=?)", uid, o.Request).Scan(&pending)
		if err != nil {
			return 0, err
		}
		if pending {
			return 0, ErrPropReused
		}
	}
	var enabled, owned bool
	var unlock, use int
	err = tx.QueryRowContext(ctx, `SELECT enabled,unlock_price,use_price,EXISTS(SELECT 1 FROM mini_prop_ownership WHERE user_id=? AND prop_id=?) FROM mini_prop_configs WHERE prop_id=?`, uid, o.ID, o.ID).Scan(&enabled, &unlock, &use, &owned)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrPropInvalid
	}
	if err != nil {
		return 0, err
	}
	if !enabled {
		return 0, ErrPropDisabled
	}
	if uid == "" && (kind == "unlock" || unlock+use > 0) {
		return 0, ErrPropLogin
	}
	price := use
	if kind == "unlock" {
		price = unlock
	}
	if *o.Expected != price {
		return 0, ErrPropPrice
	}
	if kind == "unlock" && (owned || unlock == 0) {
		return 0, ErrPropOwned
	}
	if kind == "use" && unlock > 0 && !owned {
		return 0, ErrPropLocked
	}
	return price, nil
}

func chargeProp(ctx context.Context, tx *sql.Tx, uid string, o PropOrder, kind string) (int, error) {
	price, err := propPrice(ctx, tx, uid, o, kind)
	if err != nil || price == 0 {
		return price, err
	}
	w, err := summary(ctx, tx, uid, time.Now())
	if err != nil {
		return 0, err
	}
	if w.Balance-w.Held < price {
		return 0, ErrInsufficient
	}
	if kind == "unlock" {
		if _, err = tx.ExecContext(ctx, "INSERT INTO mini_prop_ownership VALUES(?,?,?)", uid, o.ID, time.Now().Unix()); err != nil {
			return 0, err
		}
	}
	if err = propEntry(ctx, tx, uid, o, kind, -price); err != nil {
		return 0, err
	}
	return price, nil
}

// ReserveMatchProp records the actual price in the same transaction as the
// message and stack debit. A player may spend winnings that have not yet
// reached their wallet. Keep these debits with the hold until settlement.
func ReserveMatchProp(ctx context.Context, tx *sql.Tx, uid, key string, o PropOrder, available int, at int64) (string, error) {
	price, err := propPrice(ctx, tx, uid, o, "use")
	if err != nil || price == 0 {
		return "", err
	}
	if price > available {
		return "", ErrInsufficient
	}
	var name string
	for _, seed := range propSeeds {
		if seed.ID == o.ID {
			name = seed.Name
			break
		}
	}
	if name == "" {
		return "", ErrPropInvalid
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mini_match_prop_uses(user_id,match_id,prop_id,request_id,room_ref,price,created)
		VALUES(?,?,?,?,?,?,?)`, uid, key, o.ID, o.Request, o.Room, price, at)
	return name, err
}

// SettleMatchProps posts the frozen charges after the game result, without
// repricing them or charging an unlocked wallet. The caller verifies the sum.
func SettleMatchProps(ctx context.Context, tx *sql.Tx, uid, key string) (int, error) {
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COALESCE(SUM(price),0) FROM mini_match_prop_uses WHERE user_id=? AND match_id=?", uid, key).Scan(&total); err != nil || total == 0 {
		return total, err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO mini_prop_transactions(user_id,prop_id,kind,request_id,room_ref,delta,created,after_point_id,after_topup_id,after_guide,after_task_id)
		SELECT u.user_id,u.prop_id,'use',u.request_id,u.room_ref,-u.price,u.created,a.pt,a.topup,a.guide,a.task
		FROM mini_match_prop_uses u CROSS JOIN
		 (SELECT COALESCE(MAX(point_id),0) pt,COALESCE(MAX(topup_id),0) topup,COALESCE(MAX(guide_order),0) guide,
		 COALESCE(MAX(task_id),0) task FROM mini_points_ledger WHERE user_id=?1) a
		WHERE u.user_id=?1 AND u.match_id=?2 ORDER BY u.id`, uid, key)
	if err != nil {
		return 0, err
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM mini_match_prop_uses WHERE user_id=? AND match_id=?", uid, key)
	return total, err
}

func (s *Store) RefundPropUse(ctx context.Context, uid, req string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	o := PropOrder{Request: req}
	var amount int
	err = tx.QueryRowContext(ctx, `SELECT prop_id,room_ref,-delta FROM mini_prop_transactions WHERE user_id=? AND kind='use' AND request_id=? AND NOT EXISTS(SELECT 1 FROM mini_prop_transactions WHERE user_id=? AND kind='refund' AND request_id=?)`, uid, req, uid, req).Scan(&o.ID, &o.Room, &amount)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err = propEntry(ctx, tx, uid, o, "refund", amount); err != nil {
		return err
	}
	return tx.Commit()
}
