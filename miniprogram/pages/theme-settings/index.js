const { withTemplate } = require("../../utils/template-host");
const { navigateTo } = require("../../utils/page-entry");
const { watchFeatureEntries } = require("../../utils/feature-entries");
const { TAB_LIST, returnToTab } = require("../../utils/tab-navigation");
const {
  USER_CHOICES, NARUTO_CHOICES, SEA_CHOICES, LULU_CHOICES, JUJUTSU_CHOICES, FREE_PERSONAL_CHOICES,
  getThemeChoices, getThemeListing, getOwnedThemeIds, setUserThemeChoice, watchTheme,
  watchTrialSeconds, endThemeTrial, getThemePreview, applyNavigationBarTheme,
} = require("../../utils/theme");
const { themeCard } = require("../../utils/theme-card");
const { tryOnHome, openThemeDetail } = require("../../utils/theme-store");
const { getInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const haptics = require("../../utils/haptics");
const { ROLE_THEMES } = require("../../utils/role-themes");

const series = [
  { id: "classic", name: "经典", ids: USER_CHOICES },
  { id: "naruto", name: "火影忍者", ids: NARUTO_CHOICES },
  { id: "lulu", name: "噜噜和噜妹", ids: LULU_CHOICES },
  { id: "sea", name: "海绵宝宝", ids: SEA_CHOICES },
  { id: "jujutsu", name: "咒术回战", ids: JUJUTSU_CHOICES },
  { id: "roles", name: "鬼灭之刃", ids: ROLE_THEMES.map(item => item.id) },
  { id: "traditional", name: "传统节日", ids: [
    "mid-autumn", "dragon-boat", "qixi", "lantern", "new-year", "qingming", "double-ninth",
  ] },
  { id: "festive", name: "缤纷节日", ids: [
    "christmas", "children", "halloween", "new-years-day", "valentine", "womens-day",
    "arbor", "labour", "mothers-day", "teachers-day", "national-day",
  ] },
];

const seaCredits = [
  { title: "角色原图（Wikimedia Commons）", url: "https://commons.wikimedia.org/wiki/File:SpongeBob_SquarePants_character_montage.png" },
  { title: "署名许可（CC BY 3.0）", url: "https://creativecommons.org/licenses/by/3.0/" },
];

function actionsFor(card, applied, trialId) {
  const unlock = { action: "unlock", label: card.price ? card.price + " 积分解锁" : "免费领取" };
  if (card.locked) {
    if (card.id === trialId) return [{ action: "end", label: "结束试用" }, unlock];
    return [unlock, { action: "trial", label: "免费试用 1 分钟" }];
  }
  if (card.id === applied && !trialId) return [{ action: "home", label: "查看首页" }];
  return [{ action: "apply", label: card.id === "auto" ? "跟随系统" : "使用主题" }];
}

function selection(card, applied, trialId) {
  return {
    preview: card,
    charging: false,
    actions: actionsFor(card, applied, trialId),
    sample: USER_CHOICES.includes(card.id) || card.luluTheme ? getThemePreview(card.id) : null,
  };
}

Page(withTemplate("account.theme", {
  data: {
    series,
    tabs: [...series, { id: "owned", name: "已拥有" }],
    activeSeries: "",
    seaCredits,
    creditsOpen: false,
    cards: [],
    preview: null,
    applied: "",
    trialId: "",
    trialSeconds: 0,
    scrollTarget: "",
    fullPreview: false,
    selected: 0,
    list: TAB_LIST,
  },

  // A separate instance of the same gated page keeps native back navigation
  // and the gallery's position without committing a temporary preference.
  onLoad(options = {}) {
    this._previewId = options.preview;
  },

  onShow() {
    const prefs = getInteractionPreferences();
    if (this._previewId) {
      const state = getThemePreview(this._previewId);
      const title = themeCard(state.userChoice).title;
      this.setData({
        fullPreview: true, ...state, roleStyle: state.roleTheme?.style || "", isLulu: !!state.luluTheme,
        motion: prefs.motion, summaryLabel: title + "（预览）",
      });
      wx.hideShareMenu?.();
      wx.setNavigationBarTitle({ title: "预览 · " + title });
      applyNavigationBarTheme(state.effectiveTheme);
      this.watchPreviewEntries();
      return;
    }
    this._stopTheme?.();
    this.setData({ motionClass: motionClass(prefs), motion: prefs.motion });
    this._stopTheme = watchTheme(state => {
      const { applied, preview, activeSeries, trialId, saved } = this.data;
      const current = state.trialId || state.userChoice;
      const expiredWhileBrowsing = trialId && !state.trialId && saved === state.userChoice && preview?.id !== trialId;
      const keep = preview && (current === applied || expiredWhileBrowsing);
      const id = keep ? preview.id : current;
      const allowed = getThemeChoices();
      const visible = series.map(group => ({
        ...group, ids: group.ids.filter(key => allowed.includes(key) || getThemeListing(key)?.enabled !== false),
      })).filter(group => group.ids.length);
      const currentGroup = this.groupFor(activeSeries, visible);
      const group = currentGroup?.ids.includes(id) ? currentGroup :
        visible.find(g => g.ids.includes(id)) || currentGroup || visible[0];
      const label = current === "auto" ? "跟随系统（" + themeCard(state.serverDefault).title + "）" : themeCard(current).title;
      this.setData({
        series: visible, tabs: [...visible, { id: "owned", name: "已拥有" }],
        applied: current, currentLabel: label, serverLabel: state.serverLabel,
        trialId: state.trialId, saved: state.userChoice,
      });
      this.showSeries(group, id, !keep || activeSeries !== group.id);
      this._stopClock?.();
      this._stopClock = watchTrialSeconds(state.trialUntil, trialSeconds => {
        if (trialSeconds !== this.data.trialSeconds) this.setData({ trialSeconds });
      });
    });
    this.watchPreviewEntries();
  },

  // A cold link can arrive before the tabs have confirmed the visible cards.
  watchPreviewEntries() {
    this._stopEntries?.();
    this._stopEntries = watchFeatureEntries("home", (_, source, status) => {
      this.setData({ previewFailed: status === "failed" });
    }, { useConfirmed: true });
  },

  onHide() {
    const { preview, luluTheme, roleTheme } = this.data;
    if (preview?.luluTheme || luluTheme || preview?.naruto || roleTheme?.naruto ||
        preview?.jujutsu || roleTheme?.jujutsu) this.setData({ motion: "off", charging: false });
    this._stopTheme?.();
    this._stopTheme = null;
    this._stopClock?.();
    this._stopClock = null;
    this._stopEntries?.();
    this._stopEntries = null;
  },

  onUnload() {
    this.onHide();
  },

  groupFor(id, groups = this.data.series) {
    if (id === "owned") return { id, ids: [...getOwnedThemeIds(), ...FREE_PERSONAL_CHOICES, ...USER_CHOICES] };
    return groups.find(group => group.id === id);
  },

  showSeries(group, id, locate = true) {
    const allowed = getThemeChoices();
    const owned = getOwnedThemeIds();
    const { applied, trialId, saved } = this.data;
    let previousSolo;
    const cards = group.ids.map(key => {
      const card = themeCard(key);
      card.price = getThemeListing(key)?.price ?? card.price;
      let heading = group.id === "roles" && card.heading ? card.heading.split(" · ").pop() : "";
      if (group.id === "lulu" && card.luluTheme.solo !== previousSolo) {
        previousSolo = card.luluTheme.solo;
        heading = previousSolo ? "单人" : "双人";
      }
      const tag = key === trialId ? "试用中" : key === saved ? (trialId ? "原主题" : "使用中") :
        group.id !== "owned" && (card.jujutsu || card.naruto || card.sea || owned.includes(key)) ? "已拥有" : "";
      return {
        ...card, locked: !allowed.includes(key), tag, heading,
      };
    });
    const card = cards.find(item => item.id === id) || cards[0];
    this.setData({
      activeSeries: group.id, cards, ...selection(card, applied, trialId),
      creditsOpen: group.id === "sea" && this.data.creditsOpen,
      scrollTarget: locate ? (cards.indexOf(card) < 3 ? "start-" + group.id : "choice-" + card.id) : "",
    });
  },

  selectSeries(event) {
    const { id } = event.currentTarget.dataset;
    const group = this.groupFor(id);
    if (!group || this.data.activeSeries === id) return;
    this.showSeries(group, this.data.applied);
  },

  toggleSeaCredits() {
    const open = !this.data.creditsOpen;
    this.setData({ creditsOpen: open, scrollTarget: open ? "sea-credits" : "" });
  },

  copySeaLink(event) {
    const item = seaCredits[event.currentTarget.dataset.index];
    if (item) wx.setClipboardData({
      data: item.url,
      fail: () => wx.showToast({ title: "请长按链接复制", icon: "none" }),
    });
  },

  previewTheme(event) {
    const { id } = event.currentTarget.dataset;
    const { cards, applied, trialId } = this.data;
    const card = cards.find(item => item.id === id);
    if (card) this.setData({ ...selection(card, applied, trialId), scrollTarget: "" });
  },

  locateCurrent() {
    const { applied } = this.data;
    this.showSeries(this.data.series.find(group => group.ids.includes(applied)) || this.data.series[0], applied);
  },

  switchTab(event) {
    const selected = Number(event.currentTarget.dataset.index);
    if (this.data.fullPreview && TAB_LIST[selected]) this.setData({ selected });
  },

  ignoreTap() {},

  chargeSpell() {
    const { preview, motion } = this.data;
    if (preview?.jujutsu && motion === "full") this.setData({ charging: true });
  },

  releaseSpell() {
    if (this.data.charging) this.setData({ charging: false });
  },

  applyTheme(event) {
    const { id, action = "apply" } = event.currentTarget.dataset;
    const { preview, applied, trialId, actions } = this.data;
    if (!this._stopTheme || !preview || preview.id !== id) return;
    if (action === "preview") {
      return navigateTo(wx, { url: "/pages/theme-settings/index?preview=" + encodeURIComponent(id) });
    }
    if (!actions.some(item => item.action === action)) return;
    if (action === "home") return returnToTab("/pages/index/index");
    if (action === "end") return endThemeTrial();
    if (action === "unlock") return openThemeDetail(id);
    if (action === "trial") return tryOnHome(id);
    if (!getThemeChoices().includes(id) || (id === applied && !trialId)) return;
    if (setUserThemeChoice(id) === id && !this.data.trialId) {
      haptics.tapLight();
      wx.showToast?.({ title: id === "auto" ? "已跟随系统" : "已使用" + preview.title, icon: "success" });
    }
  },
}));
