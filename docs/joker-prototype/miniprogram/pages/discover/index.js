const access = require("../../utils/access");
const list = require("../../utils/tab-list");
const { motionClass } = require("../../utils/ui-motion");
const { FESTIVALS, getFestival } = require("../../utils/festivals");
const { ROLE_THEMES, SEA_THEMES, JUJUTSU_THEMES, NARUTO_THEMES, getRoleTheme } = require("../../utils/role-themes");
const { LULU_THEMES, getLuluTheme } = require("../../utils/lulu-themes");

const themes = [
  { id: "auto", name: "跟随系统（默认晴日）" },
  { id: "default", name: "默认晴日" },
  { id: "winter", name: "冬日初雪" },
  { id: "new-year", name: "喜羊迎春" },
  ...FESTIVALS.map(({ id, name, title }) => ({ id, name: title + " · " + name })),
  ...LULU_THEMES.map(({ id, name }) => ({ id, name })),
  ...[...JUJUTSU_THEMES, ...ROLE_THEMES, ...NARUTO_THEMES, ...SEA_THEMES].map(({ id, name, sub }) => ({ id, name: name + " · " + sub })),
];

const joker = { id: "joker", title: "小丑牌", desc: "单人或同牌赛", lines: ["单人闯关", "好友同牌"], tags: "小丑 扑克 纸牌 闯关 巡演 构筑 好友 joker" };
const neighbors = [
  { id: "holdem", title: "德州扑克", desc: "2～6 人联机", lines: ["2～6 人", "好友联机"], tags: "好友 扑克", icon: "points/holdem.png" },
  { id: "threeCard", title: "炸金花", desc: "3～8 人联机", lines: ["3～8 人", "好友联机"], tags: "好友 扑克", icon: "points/battle-cards.png" },
  { id: "sichuan", title: "四川麻将", desc: "4 人血战到底", lines: ["4 人联机", "血战到底"], tags: "好友 麻将" },
  { id: "sangong", title: "比三公", desc: "3～8 人联机", lines: ["3～8 人", "333 最大"], tags: "好友 扑克" },
  { id: "gomoku", title: "五子棋对战", desc: "人机或联机", tags: "好友 棋", icon: "points/gomoku.png", board: true },
  { id: "xiangqi", title: "中国象棋", desc: "人机或联机", tags: "好友 棋", icon: "points/xiangqi.png", board: true },
];
const placements = [{ id: "home", name: "首页" }, { id: "discover", name: "发现" }, { id: "recent", name: "最近使用" }];
const THEME = "jokerPreviewTheme";
const SLOT = "jokerPreviewHomeSlot";
const RECENT = "jokerPreviewVisited";
const toast = title => wx.showToast({ title, icon: "none" });

function read(key) {
  try { return wx.getStorageSync(key); } catch (_) { return null; }
}
function save(key, value) {
  try { wx.setStorageSync(key, value); } catch (_) { toast("未能保存到本机"); }
}

// 只对入口套用项目中的主题色，牌桌继续沿用棋牌分包的固定配色。
function appearance(choice) {
  const themeIndex = Math.max(0, themes.findIndex(t => t.id === choice));
  const selected = themes[themeIndex];
  const id = selected.id === "auto" ? "default" : selected.id;
  const festival = getFestival(id);
  const role = getRoleTheme(id);
  const lulu = getLuluTheme(id);
  const theme = role || lulu || festival;
  const dark = theme ? !theme.light : id === "new-year";
  const top = theme ? theme.base || theme.colors[0] : id === "new-year" ? "#c62219" : id === "winter" ? "#d7e7fb" : "#f5f7fa";
  wx.setNavigationBarColor({ frontColor: dark ? "#ffffff" : "#000000", backgroundColor: top });
  return {
    themeIndex, themeName: selected.name, themeClass: "theme-" + id,
    roleTheme: role || null, roleStyle: role ? role.style : "",
    festivalStyle: festival ? festival.style : "", isLulu: !!lulu, isWinter: id === "winter",
    brand: theme ? theme.title || theme.name : "",
  };
}

function entries(flags, slot, visited, query, category) {
  const card = { ...joker, maintenance: flags.maintenance };
  const allowed = place => flags.enabled && flags.guests && flags[place];
  const games = allowed("discover") ? [card, ...neighbors] : neighbors;
  const lookup = query.trim().toLowerCase();
  const results = lookup ? games.filter(g => (g.title + " " + g.desc + " " + g.tags + " 棋牌 游戏 娱乐").includes(lookup))
    : category === 0 || category === 3 ? games : [];
  const recent = visited && allowed("recent") ? [card, ...neighbors.slice(0, 3)] : neighbors.slice(0, 4);
  const home = neighbors.slice(0, 4);
  if (allowed("home")) home.splice(slot, 0, card);
  return { flags, results, recent, home: home.slice(0, 4), slot, query, category };
}

Page({
  data: {
    list, selected: 1, category: 3, categories: ["全部工具", "生活查询", "记录工具", "趣味娱乐"],
    themes, placements, positions: ["上方", "中左", "中右", "下方"], hints: ["小丑牌", "扑克", "麻将", "对战"],
    query: "", focused: false, sheet: "", flags: {}, draft: {}, slot: 0,
  },
  onLoad(options = {}) {
    this.autoEnter = options.stay !== "1";
    this.visited = !!read(RECENT);
    const slot = Number(read(SLOT));
    this.setData({ ...appearance(options.theme || read(THEME)), slot: [1, 2, 3].includes(slot) ? slot : 0 });
  },
  onReady() {
    if (this.autoEnter && !access.gate("discover")) this.enter("discover");
  },
  onShow() {
    this.opening = false;
    this.setData({ motionClass: motionClass(), ...this.cards() });
  },
  onUnload() { clearTimeout(this.blurDelay); },
  cards(query = this.data.query, category = this.data.category, slot = this.data.slot) {
    return entries(access.settings(), slot, this.visited, query, category);
  },
  enter(place) {
    if (this.opening) return;
    const message = access.gate(place);
    if (message) return toast(message);
    this.opening = true;
    wx.navigateTo({
      url: "/packages/joker/index?placement=" + place,
      success: () => {
        this.visited = true;
        save(RECENT, true);
      },
      fail: () => {
        this.opening = false;
        this.setData({ retryPlace: place });
      },
    });
  },
  retry() {
    const place = this.data.retryPlace;
    this.setData({ retryPlace: "" });
    this.enter(place);
  },
  openTool(e) {
    const { id, place } = e.currentTarget.dataset;
    if (id === "joker") return this.enter(place);
    toast("本次样稿仅开放小丑牌");
  },
  switchTab(e) {
    this.setData({ selected: Number(e.currentTarget.dataset.index), focused: false });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  selectCategory(e) {
    this.setData(this.cards("", Number(e.currentTarget.dataset.index)));
  },
  focus() {
    clearTimeout(this.blurDelay);
    this.setData({ focused: true });
  },
  blur() {
    this.blurDelay = setTimeout(() => this.setData({ focused: false }), 160);
  },
  search(e) {
    this.setData(this.cards(e.detail.value));
  },
  clearSearch(e) {
    clearTimeout(this.blurDelay);
    this.setData({ ...this.cards(e.currentTarget.dataset.hint || ""), focused: !!e.currentTarget.dataset.focus });
  },
  customize(e) {
    const slot = Number(e.detail.value);
    save(SLOT, slot);
    this.setData(this.cards(this.data.query, this.data.category, slot));
  },
  theme(e) {
    const id = themes[Number(e.detail.value)].id;
    this.setData(appearance(id));
    save(THEME, id);
  },
  workbench() { this.setData({ sheet: "workbench" }); },
  manage() { this.setData({ sheet: "access", draft: access.settings() }); },
  close() { this.setData({ sheet: "" }); },
  noop() {},
  toggle(e) {
    const { id } = e.currentTarget.dataset;
    const draft = { ...this.data.draft };
    if (id === "guests") draft.guests = !e.detail.value;
    else if (id === "enabled" || id === "maintenance") draft[id] = e.detail.value;
    else if (placements.some(p => p.id === id)) draft[id] = !draft[id];
    this.setData({ draft });
  },
  apply() {
    try { access.save(this.data.draft); }
    catch (_) { return toast("保存失败，请重试"); }
    this.setData({ ...this.cards(), sheet: "", retryPlace: "" });
    toast("已保存到本机");
  },
});
