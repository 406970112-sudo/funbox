const { TOOL_CATALOG } = require("../../../utils/discover-entries");
const pages = require("../../../utils/template-catalog");
const { AUDIENCE_LABELS, PLACEMENT_LABELS } = require("../utils/admin");
const { readPreference } = require("../utils/feature-version");
const { featureView } = require("../utils/feature");

const categories = [
  { id: "games", name: "好友对战" }, { id: "score", name: "记分房间" },
  { id: "tools", name: "实用工具" }, { id: "other", name: "其他" },
];
const groups = [{ id: "", name: "全部" }, { id: "recent", name: "最近变更" }, ...categories];

// Reuse the same online artwork as the user-facing battle entries.
const entries = {
  zombie: { group: "games", icon: "zombie/entry.png", terms: "jsdzz jiangshidazuozhan" },
  gomoku: { group: "games", icon: "points/gomoku.png", terms: "wzqdz wuziqiduizhan" },
  xiangqi: { group: "games", icon: "points/xiangqi.png", terms: "zgxq xq zhongguoxiangqi" },
  junqi: { group: "games", icon: "", terms: "jq jqdz junqiduizhan luzhanqi" },
  "three-card": { group: "games", label: "炸金花对战", icon: "points/battle-cards.png", terms: "zjhdz zhajinhuaduizhan" },
  holdem: { group: "games", label: "德州扑克对战", icon: "points/holdem.png", terms: "德扑 dp dzpkdz dezhoupukeduizhan" },
  sichuan: { group: "games", label: "四川麻将对战", icon: "sichuan/entry.png", terms: "scmj sichuanmajiangduizhan" },
  sangong: { group: "games", label: "比三公对战", icon: "three-card/pot.png", terms: "三公 333 bsg sangong bisangongduizhan" },
  joker: { group: "games", icon: "three-card/joker-entry.png", terms: "小丑牌 同牌挑战 三幕巡演 xcp joker xiaochoupai" },
  mahjong: { group: "score", label: "麻将记分", icon: "illustrations/tabletop-atlas.png", terms: "mjjf majiangjifen" },
  poker: { group: "score", label: "炸金花记分", icon: "icons/poker-score.png", terms: "炸金花计分 zjhjf zhajinhuajifen" },
  general: { group: "score", label: "通用记分", icon: "illustrations/general-score.png", terms: "tyjf tongyongjifen" },
  "room-join": { group: "score", icon: "icons/scan-clay.png", terms: "扫码加入 输入房间码 输码加入 进房 jrfj jiarufangjian" },
  "room-resume": { group: "score", icon: "illustrations/tabletop-atlas.png", terms: "回桌 回到牌桌 回到棋局 继续对局 jxpj jixupaiju" },
  "game-history": { group: "score", icon: "illustrations/history-entry.png", terms: "牌局历史 zjzj zuijinzhanji" },
  meetups: { group: "tools", icon: "illustrations/meetup-entry.png", terms: "好友组队 hyzj hyzd haoyouzuju" },
  notebook: { group: "tools", icon: "illustrations/notebook-entry.png", terms: "bjb bijiben" },
  fishing: { group: "tools", icon: "fishing/entry.png", terms: "yxdy youxiandiaoyu diaoyu" },
  paws: { group: "tools", icon: "paws/entry.png", terms: "mmxl miaomiaoxialou xialou" },
  panda: { group: "tools", icon: "panda/entry.png", terms: "zhuzi piaochong" },
  hotstreet: { group: "tools", icon: "hotstreet/entry.png", terms: "redoujiequ rdjq gedou hengping jieji 对战 街机 格斗" },
  listening: { group: "tools", icon: "illustrations/listening-entry.png", terms: "tingshu" },
  memes: { group: "tools", icon: "illustrations/meme-entry.png", terms: "bqb biaoqingbao" },
  "days-left": { group: "tools", icon: "", terms: "hyjt haiyoujitian 农历生日 纪念日 倒计时 到期提醒" },
  "gift-ledger": { group: "tools", icon: "illustrations/gift-ledger-entry.png", terms: "rqb renqingbu" },
  holidays: { group: "tools", icon: "illustrations/holiday-entry.png", terms: "jjrdjs jiejiaridaojishi" },
  party: { group: "tools", icon: "illustrations/party-entry.png", terms: "摇骰子 抽签定庄 jhjdq juhuijuedingqi" },
  feedback: { group: "other", icon: "illustrations/feedback-entry.png", terms: "意见建议 客服 gnfk gongnengfankui" },
  "points-atelier": { group: "other", icon: "points/gift.png", terms: "积分商城 个人装扮 头像框 衣橱 好友赠礼 jfqyg gxzb" },
  "points-room": { group: "games", icon: "points/battle-cards.png", terms: "牌桌主题 全桌礼物 房间主题 fjzt" },
  "points-extras": { group: "tools", icon: "points/bags.png", terms: "游戏皮肤 工具权益 体验卡 yxzb" },
  "points-stats": { group: "other", icon: "points/coin.png", terms: "积分消耗 统计 jfyy" },
  "add-guide": { group: "other", icon: "add-guide/entry.png", terms: "收藏 添加 500积分 积分 tjxcx wdxcx tianjia wodexiaochengxu" },
  "share-rewards": { group: "other", icon: "share-rewards/cover.png", terms: "邀请好友 分享奖励 积分规则 2100 fxljf fenxianglingjifen" },
  "rewarded-ad": { group: "other", icon: "points/coin.png", terms: "广告位 激励视频 流量主 积分任务 积分中心 adunit guanggao kggljf" },
  website: { group: "other", icon: "brand/funbox-logo.png", terms: "官网 网站 funbox gdwybgn gengduowangyebangongneng" },
};
const order = new Map(Object.keys(entries).map((id, index) => [id, index]));
const states = { shown: "已展示", maintenance: "维护中", unset: "未展示", closed: "已关闭" };
const emptyFilter = { state: "", location: "", mode: "visible", audience: "" };
const filterOptions = [
  { key: "state", title: "入口状态", values: states },
  { key: "location", title: "入口位置", values: PLACEMENT_LABELS },
  { key: "audience", title: "开放对象", values: AUDIENCE_LABELS },
].map(({ key, title, values }) => ({
  key, title, choices: Object.entries({ "": "不限", ...values }).map(([id, label]) => ({ id, label })),
}));

function entryView(feature) {
  const view = featureView(feature);
  const info = Object.prototype.hasOwnProperty.call(entries, feature.id) ? entries[feature.id] : {};
  const icon = info.icon ?? "brand/funbox-logo.png";
  const state = !view.enabled ? "closed" : view.maintenance ? "maintenance" : view.visibleCount ? "shown" : "unset";
  return {
    ...view, label: info.label || view.name, group: info.group || "other", icon,
    state, statusLabel: states[state], badge: view.audience === "signed_in" ? "需登录" : view.audienceLabel,
    meta: view.enabled ? view.visibleLabel : "已隐藏所有位置",
  };
}

function prepare(features) {
  const rank = id => order.has(id) ? order.get(id) : order.size;
  return features.map(entryView).sort((a, b) => rank(a.id) - rank(b.id));
}

function normalize(value) {
  return value.toLowerCase().replace(/[\s·_.-]/g, "");
}

function match(item, term) {
  const includes = value => normalize(value).includes(term);
  if (includes(item.label) || includes(item.name)) return { rank: 0 };
  if (includes(item.id)) return { rank: 1, meta: "ID · " + item.id };
  const page = pages.find(p => p.feature === item.id && includes(p.title));
  if (page) return { rank: 2, meta: "关联页面 · " + page.title };
  const tool = TOOL_CATALOG.find(t => normalize(t.id) === normalize(item.id));
  const words = (entries[item.id]?.terms || "").split(" ").concat(tool?.keywords || []);
  const alias = words.find(includes);
  if (alias) return { rank: 3, meta: /[a-z]/i.test(alias) ? item.meta : "相关词 · " + alias };
  if (categories.some(g => g.id === item.group && includes(g.name))) return { rank: 4 };
}

function searchEntries(features, query) {
  if (!query) return features;
  const hits = [];
  const term = normalize(query) || query;
  for (const item of features) {
    const hit = match(item, term);
    if (!hit) continue;
    const start = item.label.toLowerCase().indexOf(query.toLowerCase());
    const parts = start < 0 ? null : [item.label.slice(0, start), item.label.slice(start, start + query.length),
      item.label.slice(start + query.length)];
    hits.push({ ...item, ...hit, parts });
  }
  const direct = hits.some(hit => hit.rank === 0);
  return hits.filter(hit => !direct || hit.rank !== 2).sort((a, b) => a.rank - b.rank);
}

function select(items, group, { state, location, mode, audience }) {
  const recent = group === "recent";
  const selected = items.filter(t => (recent ? t.lastChangeId > 0 : !group || t.group === group)
    && (!state || t.state === state) && (!audience || t.audience === audience)
    && (!location || (mode === "supported" ? t.placements.includes(location)
      : t.enabled && t.visiblePlacements.includes(location))));
  return recent ? selected.sort((a, b) => b.lastChangeId - a.lastChangeId) : selected;
}

function filteredView({ features, search, group }, filter) {
  const query = search.trim();
  const matches = searchEntries(features, query);
  const category = query ? "" : group;
  const items = select(matches, category, filter);
  const tags = [];
  if (filter.state) tags.push({ key: "state", label: states[filter.state] });
  if (filter.location) tags.push({ key: "location", label: (filter.mode === "supported" ? "可配 · " : "展示 · ") + PLACEMENT_LABELS[filter.location] });
  if (filter.audience) tags.push({ key: "audience", label: AUDIENCE_LABELS[filter.audience] });

  // Suggest a wider scope explicitly. Never change a filter behind the user's back.
  const count = items.length;
  let action = { count, label: count ? "查看 " + count + " 个入口" : "暂无匹配入口" };
  if (!count) {
    const across = category && select(matches, "", filter).length;
    const supported = filter.location && filter.mode !== "supported"
      && select(matches, category, { ...filter, mode: "supported" }).length;
    if (across) {
      const label = category === "recent" && !tags.length ? "查看全部入口" : "跨分类查看 " + across + " 个入口";
      action = { count: across, widen: "group", label };
    } else if (supported) action = { count: supported, widen: "mode", label: "查看可配置的 " + supported + " 个入口" };
  }
  const recovery = action.widen ? action.label : tags.length && matches.length ? "清除筛选条件" : "";
  return { items, tags, searching: !!query, action, recovery };
}

const defaultPins = ["mahjong", "meetups", "notebook", "memes"];
const pinKey = userId => "funbox.admin.entry-pins.v1." + userId;
function readPins(userId, features, version = "release") {
  const ids = userId && readPreference(pinKey(userId), version);
  return [...new Set(Array.isArray(ids) ? ids : defaultPins)].filter(id => features.some(t => t.id === id)).slice(0, 4);
}

function pinGroups(features, draft) {
  return categories.map(({ id, name }) => ({
    id, name, items: features.filter(t => t.group === id).map(t => ({
      id: t.id, label: t.label, icon: t.icon, group: t.group, position: draft.indexOf(t.id) + 1,
    })),
  })).filter(group => group.items.length);
}

module.exports = { groups, prepare, entryView, filterOptions, emptyFilter, filteredView, pinKey, readPins, pinGroups };
