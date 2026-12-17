const { withTemplate } = require("../../utils/template-host");
const { USER_CHOICES, getThemeChoices, setUserThemeChoice, watchTheme } = require("../../utils/theme");
const { themeCard } = require("../../utils/theme-card");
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
    series: [],
    activeSeries: "",
    cards: [],
    preview: null,
    applied: "",
    serverLabel: "",
    motionClass: "",
    scrollTarget: "",
  },

  onShow() {
    if (this._stopTheme) this._stopTheme();
    const prefs = getInteractionPreferences();
    this.setData({ motionClass: motionClass(prefs), motion: prefs.motion });
    this._stopTheme = watchTheme(state => {
      const allowed = getThemeChoices();
      const available = series.map(group => ({
        ...group, ids: group.ids.filter(id => allowed.includes(id)),
      })).filter(group => group.ids.length);
      const { applied, preview } = this.data;
      // A refreshed system default should not interrupt an in-progress preview.
      const keepPreview = preview && allowed.includes(preview.id) &&
        (applied === state.userChoice || preview.id === state.userChoice);
      this.setData({ series: available, applied: state.userChoice, serverLabel: state.serverLabel });
      if (!keepPreview) {
        const group = available.find(item => item.ids.includes(state.userChoice));
        this.showSeries(group, state.userChoice);
      }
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
    const cards = group.ids.map(themeCard);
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
    if (card && getThemeChoices().includes(id)) this.setData({ preview: card });
  },

  applyTheme(event) {
    const { id } = event.currentTarget.dataset;
    if (!this.data.preview || this.data.preview.id !== id || id === this.data.applied) return;
    if (!getThemeChoices().includes(id)) return;
    if (setUserThemeChoice(id) === id) haptics.tapLight();
  },
}));
