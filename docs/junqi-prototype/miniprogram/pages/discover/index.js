const access = require("./access");
const themes = require("./themes");
const haptics = require("../../utils/haptics");
const { motionClass } = require("../../utils/ui-motion");

const list = ["home", "discover", "profile"].map((key, i) => ({
  pagePath: key, text: ["首页", "发现", "我的"][i],
  iconPath: "icons/tab-" + key + ".png", selectedIconPath: "icons/tab-" + key + "-active.png",
}));
const cards = [
  ["fishing", "悠闲钓鱼", "垂钓与收集", "fishing/entry.png", "钓", "fun"],
  ["paws", "喵喵下楼", "挑战一百层", "paws/entry.png", "喵", "fun"],
  ["panda", "熊猫咚咚", "撞飞瓢虫", "panda/entry.png", "熊", "fun"],
  ["zombie", "僵尸大作战", "单人或组队", "zombie/entry.png", "战", "fun"],
  ["gomoku", "五子棋对战", "人机或联机", "points/gomoku.png", "五", "fun"],
  ["xiangqi", "中国象棋", "人机或联机", "points/xiangqi.png", "象", "fun"],
  ["junqi", "军棋对战", "人机或联机", "", "军", "fun", "军旗 陆战棋 暗棋 明棋 翻棋 排兵布阵 好友对战 人机练习 junqi"],
  ["listening", "听书", "小说与评书", "illustrations/listening-entry.png", "听", "fun"],
  ["party", "聚会决定器", "摇骰与抽签", "illustrations/party-entry.png", "聚", "life"],
  ["meetup", "好友组局", "邀约与报名", "illustrations/meetup-entry.png", "约", "life"],
  ["notebook", "笔记本", "灵感与清单", "illustrations/notebook-entry.png", "记", "notes"],
  ["gift-ledger", "人情簿", "收礼与回礼", "illustrations/gift-ledger-entry.png", "礼", "notes"],
].map(([id, title, desc, icon, mark, group, keywords = ""]) => ({
  id, title, desc, icon, mark, group, words: [title, id, desc, keywords].join(" "),
}));
const groups = ["all", "life", "notes", "fun"];
const categories = ["全部工具", "生活查询", "记录工具", "趣味娱乐"];
const cardsById = {};
cards.forEach(item => { cardsById[item.id] = item; });
const identities = ["游客", "已登录用户", "VIP", "SVIP"];
const toast = title => wx.showToast({ title, icon: "none" });

function homeCards(status, slot) {
  const items = ["junqi", "gomoku", "xiangqi", "fishing"];
  // 隐藏一个卡位时保留中间双列和下方横卡。
  if (status === "hidden" || !items[slot]) slot = 0;
  items[0] = items[slot];
  items[slot] = "junqi";
  return items.map((id, i) => ({
    ...cardsById[id], wide: i === 0 || i === 3, slot: i,
    maintenance: id === "junqi" && status === "maintenance",
  })).filter(item => item.id !== "junqi" || status !== "hidden");
}

Page({
  data: {
    list, selected: 1, categories, category: 3, searchQuery: "", searchFocused: false,
    searchHints: ["军棋", "军旗", "翻棋", "人机"], sections: [],
    identities, themeLabels: themes.labels, ...themes.themeData(0),
    positions: ["上方", "中左", "中右", "下方"], placements: access.placements,
    placementLabels: ["首页", "发现", "最近使用"],
    audiences: ["所有人", "已登录用户", "VIP 与 SVIP", "仅 SVIP"],
    draft: access.defaults, panel: "", mounted: false, scrollTop: 0, pinned: false,
  },

  onLoad(options = {}) {
    this.launch = !options.panel && access.status() === "visible";
    this.setData({ panel: options.panel || "", mounted: !this.launch });
  },

  onShow() {
    this.navigating = false;
    if (!this.launch && !this.data.mounted) this.setData({ mounted: true });
    this.refresh();
  },

  onReady() {
    // 先开大厅，原生返回后再加载发现页插画，避免首屏争用下载队列。
    if (this.launch) {
      this.launch = false;
      this.enter("discover");
    }
  },
  onScroll(e) {
    this.top = e.detail.scrollTop;
    const pinned = this.top > (this.data.hasRecent && this.data.recent !== "hidden" ? 160 : 92);
    if (pinned !== this.data.pinned) this.setData({ pinned });
  },

  refresh() {
    const entry = access.config();
    const home = access.status("home");
    const theme = themes.themeData(access.read("theme", 0));
    this.setData({
      ...theme, identity: access.read("identity", 1), entry, draft: { ...entry },
      motionClass: motionClass(), hasRecent: !!access.read("visited", false),
      resume: !!access.read("practice", false) && home === "visible",
      recent: access.status("recent"), discover: access.status("discover"),
      homeCards: homeCards(home, entry.position),
    });
    this.filter(this.data.searchQuery, this.data.category);
    this.syncBar();
  },

  syncBar() {
    const { selected, panel, tint, light } = this.data;
    wx.setNavigationBarTitle({ title: panel === "settings" ? "入口管理" : panel === "workbench" ?
      "管理工作台" : selected === 0 ? "你的功能盒" : list[selected].text });
    wx.setNavigationBarColor({
      backgroundColor: panel ? "#f5f7fa" : tint,
      frontColor: panel || light ? "#000000" : "#ffffff",
    });
  },

  filter(searchQuery, category) {
    const query = searchQuery.trim().toLowerCase();
    const visible = cards.filter(c => c.id !== "junqi" || this.data.discover !== "hidden");
    const sections = query ? [{ title: "搜索结果", items: visible.filter(c => c.words.includes(query)) }] :
      (category ? [category] : [1, 2, 3]).map(i => ({
        title: categories[i], items: visible.filter(c => c.group === groups[i]),
      }));
    this.setData({ category, searchQuery: query ? searchQuery : "", sections });
  },
  onSearchInput(e) { this.filter(e.detail.value, this.data.category); },
  onSearchFocus() { this.setData({ searchFocused: true }); },
  onSearchBlur() { this.setData({ searchFocused: false }); },
  applySearchHint(e) {
    this.filter(e.currentTarget.dataset.hint, this.data.category);
    wx.hideKeyboard();
  },
  clearSearch() {
    this.filter("", this.data.category);
    this.setData({ searchFocused: true });
  },
  cancelSearch() {
    this.filter("", this.data.category);
    this.setData({ searchFocused: false });
    wx.hideKeyboard();
  },
  selectCategory(e) {
    this.filter("", +e.currentTarget.dataset.index);
    haptics.tapLight();
  },
  switchTab(e) {
    const selected = +e.currentTarget.dataset.index;
    if (selected === this.data.selected) return;
    haptics.tapLight();
    this.setData({ selected, searchFocused: false, scrollTop: this.top || 0 }, () => {
      this.setData({ scrollTop: 0 });
    });
    this.syncBar();
  },

  openCard(e) {
    const { id, placement, resume, history } = e.currentTarget.dataset;
    if (id && id !== "junqi") return toast("样稿仅开放军棋对战");
    this.enter(placement, resume ? "&resume=1" : history ? "&history=1" : "");
  },
  enter(placement, query = "") {
    if (this.navigating) return;
    const status = access.status(placement);
    if (status !== "visible") {
      this.setData({ mounted: true });
      return toast(status === "maintenance" ? "军棋维护中，请稍后再试" : "暂未开放此入口");
    }
    this.navigating = true;
    wx.navigateTo({
      url: "/packages/junqi/table/index?placement=" + placement + query,
      success: () => { access.write("visited", true); },
      fail: () => {
        this.navigating = false;
        this.setData({ mounted: true });
        toast("未能进入棋局，请重试");
      },
    });
  },
  openPanel(e) {
    wx.navigateTo({ url: "/pages/discover/index?panel=" + e.currentTarget.dataset.panel });
  },
  changeTheme(e) {
    if (access.write("theme", +e.detail.value)) this.refresh();
  },
  changeIdentity(e) {
    if (access.write("identity", +e.detail.value)) this.refresh();
  },
  editEntry(e) {
    const { key, value } = e.currentTarget.dataset;
    const draft = { ...this.data.draft };
    if (typeof e.detail?.value === "boolean") draft[key] = e.detail.value;
    else draft[key] = value == null ? !draft[key] : +value;
    this.setData({ draft });
  },
  resetEntry() { this.setData({ draft: { ...access.defaults } }); },
  saveEntry() {
    if (access.write("entry", this.data.draft)) {
      haptics.notifySuccess();
      wx.navigateBack();
    }
  },
});
