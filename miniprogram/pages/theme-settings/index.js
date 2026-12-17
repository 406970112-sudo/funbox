const { withTemplate } = require("../../utils/template-host");
const { USER_CHOICES, getThemeChoices, setUserThemeChoice, watchTheme } = require("../../utils/theme");
const { themeCard } = require("../../utils/theme-card");
const { supportsPay, tryOnHome, openThemeDetail } = require("../../utils/theme-store");
const { getAccessToken } = require("../../utils/auth");
const { getInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const haptics = require("../../utils/haptics");
const { ROLE_THEMES } = require("../../utils/role-themes");

const series = [
  { id: "classic", name: "经典系列", ids: USER_CHOICES },
  { id: "roles", name: "鬼灭之刃", ids: ROLE_THEMES.map(item => item.id) },
  { id: "traditional", name: "传统节日", ids: [
    "mid-autumn", "dragon-boat", "qixi", "lantern", "new-year", "qingming", "double-ninth",
  ] },
  { id: "festive", name: "缤纷节日", ids: [
    "christmas", "children", "halloween", "new-years-day", "valentine", "womens-day",
    "arbor", "labour", "mothers-day", "teachers-day", "national-day",
  ] },
];

Page(withTemplate("account.theme", {
  data: {
    series,
    activeSeries: "",
    cards: [],
    preview: null,
    applied: "",
    trialId: "",
    serverLabel: "",
    motionClass: "",
    scrollTarget: "",
  },

  onShow() {
    if (this._stopTheme) this._stopTheme();
    const prefs = getInteractionPreferences();
    this.setData({ motionClass: motionClass(prefs), motion: prefs.motion });
    this._stopTheme = watchTheme(state => {
      const { applied, preview } = this.data;
      const current = state.trialId || state.userChoice;
      const selected = preview && applied === current ? preview.id : current;
      this.setData({ applied: current, trialId: state.trialId, serverLabel: state.serverLabel });
      this.showSeries(series.find(group => group.ids.includes(selected)), selected);
    });
  },

  onHide() {
    if (this._stopTheme) this._stopTheme();
    this._stopTheme = null;
  },

  onUnload() {
    this.onHide();
  },

  showSeries(group, id) {
    const allowed = getThemeChoices();
    const cards = group.ids.map(id => ({ ...themeCard(id), locked: !allowed.includes(id) }));
    this.setData({
      activeSeries: group.id,
      cards,
      preview: cards.find(card => card.id === id),
      scrollTarget: group.ids.indexOf(id) < 3 ? "start-" + group.id : "choice-" + id,
    });
  },

  selectSeries(event) {
    const { id } = event.currentTarget.dataset;
    const { series, applied, activeSeries } = this.data;
    const group = series.find(item => item.id === id);
    if (!group || activeSeries === id) return;
    this.showSeries(group, group.ids.includes(applied) ? applied : group.ids[0]);
  },

  previewTheme(event) {
    const { id } = event.currentTarget.dataset;
    const card = this.data.cards.find(item => item.id === id);
    if (card) this.setData({ preview: card });
  },

  applyTheme(event) {
    const { id } = event.currentTarget.dataset;
    const { preview, applied, trialId } = this.data;
    if (!preview || preview.id !== id) return;
    if (!getThemeChoices().includes(id)) {
      if (trialId === id) return openThemeDetail(id);
      const token = getAccessToken();
      wx.showActionSheet({
        itemList: ["免费试用 1 分钟", preview.isRole || !supportsPay() ? "去积分兑换" : "查看购买或兑换方式"],
        success: ({ tapIndex }) => {
          if (!this._stopTheme || token !== getAccessToken() || this.data.preview.id !== id) return;
          if (tapIndex === 0) tryOnHome(id);
          if (tapIndex === 1) openThemeDetail(id);
        },
      });
      return;
    }
    if (id === applied && !trialId) return;
    if (setUserThemeChoice(id) === id) haptics.tapLight();
  },
}));
