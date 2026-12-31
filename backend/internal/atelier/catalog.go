// Package atelier implements the mini-program's non-transferable points benefits.
package atelier

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/pointtasks"
)

const (
	Wardrobe = "points-atelier"
	Extras   = "points-extras"
	Rooms    = "points-room"
	Stats    = "points-stats"
)

const (
	personal   = "personal"
	set        = "set"
	pass       = "pass"
	permanent  = "permanent"
	year       = "year"
	invitation = "invitation"
	poster     = "poster"
	theme      = "theme"
	gift       = "gift"
	friend     = "friend"
)

type Product struct {
	Unavailable     bool   `json:"unavailable"`
	TargetPlacement string `json:"targetPlacement,omitempty"`
	OriginalPrice   int    `json:"originalPrice,omitempty"`
	ID              string `json:"id"`
	Name            string `json:"name"`
	Slot            string `json:"slot"`
	Kind            string `json:"kind"`
	Prices          []int  `json:"prices"`
	Days            []int  `json:"days"`
	SaleUntil       int64  `json:"saleUntil,omitempty"`
	Feature         string `json:"feature"`
	usage           string
}

// A storefront preview never grants access to the game or tool it decorates.
// A friend box can also be sent outside a room, so its table check is per order.
func (p Product) destination() string {
	switch p.usage {
	case invitation:
		return "meetups"
	case theme, gift, poster:
		return "three-card"
	case permanent:
		switch p.Slot {
		case "tool-ledger":
			return "gift-ledger"
		case "tool-notebook":
			return "notebook"
		default:
			return strings.TrimPrefix(p.Slot, "skin-")
		}
	}
	return ""
}

var setParts = []string{"spring", "lucky", "fortune", "dragon"}
var wishes = []string{"", "新年快乐", "好运连连", "友谊长存", "天天开心", "恭喜获胜", "谢谢陪伴"}
var catalog, products = makeCatalog()

func makeCatalog() ([]Product, map[string]Product) {
	var items []Product
	byID := map[string]Product{}
	add := func(p Product) {
		if _, ok := byID[p.ID]; ok || len(p.Prices) != len(p.Days) {
			panic("invalid atelier catalog: " + p.ID)
		}
		items = append(items, p)
		byID[p.ID] = p
	}
	saleUntil := time.Date(2027, 2, 1, 0, 0, 0, 0, pointtasks.Beijing).UnixMilli()
	dress := func(id, name, slot, kind string, prices ...int) {
		p := Product{ID: id, Name: name, Slot: slot, Kind: kind, Prices: prices, Days: []int{7, 30, 0}, Feature: Wardrobe, usage: personal}
		if len(prices) == 1 {
			p.Days = []int{0}
			p.SaleUntil = saleUntil
		}
		if id == "set" {
			p.usage = set
		}
		add(p)
	}
	dress("sakura", "樱花物语", "frame", "动态头像框", 60, 180, 888)
	dress("cloud", "云朵气泡", "bubble", "聊天气泡", 30, 100, 500)
	dress("luna", "月下星河", "entry", "入场动画", 80, 200, 1288)
	dress("aqua", "星海泡泡", "frame", "头像框", 30, 100, 500)
	dress("sky", "海盐微风", "nick", "昵称颜色", 20, 60, 300)
	dress("bunny", "月兔来信", "card", "个人名片", 50, 150, 888)
	dress("bloom", "繁花盛放", "win", "获胜特效", 60, 180, 988)
	dress("sun", "橘子汽水", "frame", "头像框", 30, 100, 500)
	dress("aurora", "极光漫游", "frame", "动态头像框", 60, 180, 888)
	dress("sweet", "莓莓甜心", "bubble", "聊天气泡", 30, 100, 500)
	dress("leaf", "雨后青柠", "nick", "昵称颜色", 20, 60, 300)
	dress("rose", "玫瑰信笺", "card", "个人名片", 50, 150, 888)
	dress("gold", "金色时刻", "win", "获胜特效", 60, 180, 988)
	dress("koi", "锦鲤游园", "frame", "动态头像框", 60, 180, 888)
	dress("jelly", "深海水族馆", "bubble", "聊天气泡", 30, 100, 500)
	dress("flight", "云端航班", "entry", "入场动画", 80, 200, 1288)
	dress("bamboo", "竹林滚滚", "frame", "头像框", 30, 100, 500)
	dress("prism", "霓虹信号", "nick", "昵称颜色", 20, 60, 300)
	dress("postcard", "海岛假日", "card", "个人名片", 50, 150, 888)
	dress("volcano", "火山觉醒", "win", "获胜特效", 60, 180, 988)
	dress("orbit", "行星轨迹", "frame", "动态头像框", 60, 180, 888)
	dress("soda", "橘味冰棍", "bubble", "聊天气泡", 30, 100, 500)
	dress("dive", "潜入珊瑚湾", "entry", "入场动画", 80, 200, 1288)
	dress("nimbus", "云端天使", "frame", "头像框", 30, 100, 500)
	dress("crown", "鎏金印记", "nick", "昵称颜色", 20, 60, 300)
	dress("forest", "蘑菇小屋", "card", "个人名片", 50, 150, 888)
	dress("castle", "糖果派对", "win", "获胜特效", 60, 180, 988)
	dress("phantom", "魔法夜猫", "frame", "动态头像框", 60, 180, 888)
	dress("cocoa", "烤饼干", "bubble", "聊天气泡", 30, 100, 500)
	dress("parade", "雪橇快递", "entry", "入场动画", 80, 200, 1288)
	dress("clock", "时光沙漏", "frame", "头像框", 30, 100, 500)
	dress("stamp", "朱砂落款", "nick", "昵称颜色", 20, 60, 300)
	dress("ice", "北极来客", "card", "个人名片", 50, 150, 888)
	dress("cup", "冠军巡游", "win", "获胜特效", 60, 180, 988)
	dress("clover", "冒险通讯", "bubble", "聊天气泡", 30, 100, 500)
	dress("grotto", "魔法传送门", "entry", "入场动画", 80, 200, 1288)
	dress("skater", "流星滑板", "entry", "入场动画", 80, 200, 1288)
	dress("spring", "花开富贵", "frame", "动态头像框", 188)
	dress("lucky", "招财猫", "bubble", "聊天气泡", 288)
	dress("fortune", "财神驾到", "entry", "入场动画", 588)
	dress("dragon", "金龙环绕", "win", "获胜特效", 888)
	dress("set", "新春套装", "set", "整套装扮", 1688)
	fixed := func(id, name, slot, kind, feature, usage string, price, days int) {
		add(Product{ID: id, Name: name, Slot: slot, Kind: kind, Prices: []int{price}, Days: []int{days}, Feature: feature, usage: usage})
	}
	fixed("skin-paws", "星河旅猫", "skin-paws", "游戏装扮", Extras, permanent, 280, 0)
	fixed("skin-paws-spring", "花信飞行员", "skin-paws", "游戏装扮", Extras, permanent, 220, 0)
	fixed("skin-fishing", "极光渔港", "skin-fishing", "游戏装扮", Extras, permanent, 300, 0)
	fixed("skin-fishing-ocean", "深海收藏馆", "skin-fishing", "游戏装扮", Extras, permanent, 260, 0)
	fixed("skin-panda", "竹林飞侠", "skin-panda", "游戏装扮", Extras, permanent, 180, 0)
	fixed("skin-panda-fete", "烟花游园会", "skin-panda", "游戏装扮", Extras, permanent, 240, 0)
	fixed("skin-zombie", "霓虹先遣队", "skin-zombie", "游戏装扮", Extras, permanent, 480, 0)
	fixed("skin-zombie-fire", "烈焰突围", "skin-zombie", "游戏装扮", Extras, permanent, 420, 0)
	fixed("skin-joker", "午夜剧场", "skin-joker", "游戏装扮", Extras, permanent, 360, 0)
	fixed("skin-joker-ace", "王牌巡演", "skin-joker", "游戏装扮", Extras, permanent, 320, 0)
	fixed("skin-sichuan", "锦绣满堂", "skin-sichuan", "游戏装扮", Extras, permanent, 588, 0)
	fixed("skin-sichuan-ice", "雪境七对", "skin-sichuan", "游戏装扮", Extras, permanent, 480, 0)
	fixed("skin-gomoku", "枫木棋局", "skin-gomoku", "游戏装扮", Extras, permanent, 160, 0)
	fixed("skin-gomoku-bloom", "樱落连珠", "skin-gomoku", "游戏装扮", Extras, permanent, 220, 0)
	fixed("skin-xiangqi", "云间对弈", "skin-xiangqi", "游戏装扮", Extras, permanent, 260, 0)
	fixed("skin-xiangqi-seal", "金印将军", "skin-xiangqi", "游戏装扮", Extras, permanent, 320, 0)
	fixed("skin-junqi", "荣耀军旗", "skin-junqi", "游戏装扮", Extras, permanent, 300, 0)
	fixed("skin-junqi-scan", "雷达夜袭", "skin-junqi", "游戏装扮", Extras, permanent, 380, 0)
	fixed("tool-notebook", "春日手记", "tool-notebook", "工具权益", Extras, permanent, 50, 0)
	fixed("tool-notebook-trip", "旅行手帐", "tool-notebook", "工具权益", Extras, permanent, 80, 0)
	fixed("tool-ledger", "新春礼簿", "tool-ledger", "工具权益", Extras, permanent, 100, 0)
	fixed("tool-ledger-people", "人情往来册", "tool-ledger", "工具权益", Extras, permanent, 120, 0)
	fixed("tool-meetup", "雪日牌约", "", "工具权益", Extras, invitation, 20, 0)
	fixed("tool-meetup-picnic", "草地野餐会", "", "工具权益", Extras, invitation, 30, 0)
	fixed("tool-poster", "专属战报", "", "工具权益", Extras, poster, 20, 0)
	fixed("tool-year", "相聚这一年", "", "工具权益", Extras, year, 100, 0)
	fixed("tool-year-rank", "棋友年鉴", "", "工具权益", Extras, year, 120, 0)
	fixed("pass-week", "高级装扮体验卡", "", "装扮体验卡", Extras, pass, 100, 7)
	fixed("pass-month", "全套装扮体验卡", "", "装扮体验卡", Extras, pass, 500, 30)
	fixed("room-1", "国风茶馆", "", "房间主题", Rooms, theme, 30, 0)
	fixed("room-2", "夏日海滩", "", "房间主题", Rooms, theme, 30, 0)
	fixed("room-3", "赛博朋克", "", "房间主题", Rooms, theme, 50, 0)
	fixed("room-4", "皇家宫殿", "", "房间主题", Rooms, theme, 50, 0)
	fixed("room-5", "新春财神", "", "房间主题", Rooms, theme, 68, 0)
	fixed("room-6", "星空宇宙", "", "房间主题", Rooms, theme, 88, 0)
	fixed("room-7", "锦鲤莲池", "", "房间主题", Rooms, theme, 88, 0)
	fixed("room-8", "深海鲸歌", "", "房间主题", Rooms, theme, 68, 0)
	fixed("room-9", "樱落富士", "", "房间主题", Rooms, theme, 50, 0)
	fixed("room-10", "极光雪境", "", "房间主题", Rooms, theme, 68, 0)
	fixed("room-11", "糖果王国", "", "房间主题", Rooms, theme, 30, 0)
	fixed("room-12", "沙海秘宝", "", "房间主题", Rooms, theme, 88, 0)
	fixed("gift-boba", "请全桌喝奶茶", "", "全桌礼物", Rooms, gift, 10, 0)
	fixed("gift-cheers", "全桌干杯", "", "全桌礼物", Rooms, gift, 20, 0)
	fixed("gift-pot", "豪华火锅局", "", "全桌礼物", Rooms, gift, 30, 0)
	fixed("gift-sky", "全场烟花秀", "", "全桌礼物", Rooms, gift, 50, 0)
	fixed("gift-yacht", "豪华游艇", "", "全桌礼物", Rooms, gift, 88, 0)
	fixed("gift-lion", "新年舞狮", "", "全桌礼物", Rooms, gift, 100, 0)
	fixed("gift-park", "全场嘉年华", "", "全桌礼物", Rooms, gift, 168, 0)
	fixed("gift-roses", "玫瑰花海", "", "全桌礼物", Rooms, gift, 38, 0)
	fixed("gift-koi", "锦鲤跃龙门", "", "全桌礼物", Rooms, gift, 66, 0)
	fixed("gift-cat", "星河喵喵", "", "全桌礼物", Rooms, gift, 128, 0)
	fixed("gift-wishes", "万盏天灯", "", "全桌礼物", Rooms, gift, 188, 0)
	fixed("gift-crown", "王者加冕", "", "全桌礼物", Rooms, gift, 288, 0)
	fixed("gift-friend", "好友礼盒", "", "好友礼物", Rooms, friend, 30, 0)
	return items, byID
}

func (p Product) price(days int) (int, error) {
	i := slices.Index(p.Days, days)
	if i < 0 {
		return 0, ErrInvalid
	}
	return p.Prices[i], nil
}

func (p Product) available(o map[string]Ownership) bool {
	if _, ok := o[p.ID]; ok {
		return true
	}
	if p.usage != personal || p.SaleUntil != 0 {
		return false
	}
	_, month := o["pass-month"]
	_, week := o["pass-week"]
	return month || week && (p.Slot == "frame" || p.Slot == "bubble" || p.Slot == "nick")
}

func (p Product) setPrice(o map[string]Ownership) (int, bool) {
	price, complete := p.Prices[0], true
	for _, id := range setParts {
		if _, ok := o[id]; ok {
			price -= products[id].Prices[0]
		} else {
			complete = false
		}
	}
	return max(0, price), complete
}

func (p Product) themeNumber() int {
	if p.usage != theme {
		return 0
	}
	id, _ := strconv.Atoi(p.ID[len("room-"):])
	return id
}
