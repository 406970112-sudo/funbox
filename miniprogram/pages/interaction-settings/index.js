const { navigateTo } = require("../../utils/page-entry");
const { withTemplate } = require("../../utils/template-host");
const { getInteractionPreferences, setInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const { getThemeState, watchTheme, applyNavigationBarTheme } = require("../../utils/theme");
const { themeCard } = require("../../utils/theme-card");
const haptics = require("../../utils/haptics");

const levels = [
  { id: "full", name: "完整", hint: "保留全部动画和主题特效。" },
  { id: "light", name: "轻量", hint: "减少主题特效，只保留短过渡。" },
  { id: "off", name: "关闭", hint: "直接显示结果，保留文字和长按确认。" },
];

Page(withTemplate("account.preferences", {
  data: {
    levels,
    selected: 0,
    prefs: { motion: "full" },
    sampleDone: false,
    currentTheme: null,
    themeValue: "",
    themeState: getThemeState(),
    themeClass: "",
    isWinter: false,
    options: [
      { id: "haptics", name: "操作震动", hint: "点选、提交成功及牌局倒计时的触感反馈" },
      { id: "turnReminder", name: "回合震动提醒", hint: "轮到你或临近超时，不受操作震动影响" },
    ],
  },

  onShow() {
    this.applyPrefs(getInteractionPreferences());
    if (this._stopTheme) this._stopTheme();
    let initialized = false;
    this._stopTheme = watchTheme((state) => {
      this.applyThemeState(state, { animateNav: initialized });
      initialized = true;
    });
  },

  onHide() {
    this.cancelReplay();
    if (this._stopTheme) this._stopTheme();
    this._stopTheme = null;
  },

  onUnload() {
    this.onHide();
  },

  applyThemeState(state, options = {}) {
    const { animateNav = false } = options;
    const currentTheme = themeCard(state.trialId || state.userChoice);
    const themeValue = currentTheme.id === "auto"
      ? currentTheme.title + " · " + themeCard(state.effectiveTheme).title
      : currentTheme.title + (state.trialId ? "（试用中）" : "");
    this.setData({
      themeState: state,
      currentTheme,
      themeValue,
      themeClass: state.themeClass,
      isWinter: state.isWinter,
    });
    applyNavigationBarTheme(state.effectiveTheme, { animate: animateNav && this.data.prefs.motion !== "off" });
  },

  applyPrefs(prefs) {
    this.cancelReplay();
    this.setData({
      prefs,
      motionClass: motionClass(prefs),
      selected: levels.findIndex(level => level.id === prefs.motion),
      sampleDone: false,
    });
  },

  openThemeSettings() {
    navigateTo(wx, { url: "/pages/theme-settings/index" });
  },

  selectLevel(event) {
    const motion = event.currentTarget.dataset.id;
    if (motion === this.data.prefs.motion) return;
    this.applyPrefs(setInteractionPreferences({ motion }));
    haptics.tapLight();
  },

  toggleOption(event) {
    const key = event.currentTarget.dataset.id;
    if (key === "celebration") {
      if (this.data.prefs.motion !== "full") return;
    } else if (!this.data.options.some(item => item.id === key)) return;
    const prefs = setInteractionPreferences({ [key]: event.detail.value });
    this.applyPrefs(prefs);
    if (key === "haptics" && prefs.haptics) haptics.tapLight();
  },

  cancelReplay() {
    clearTimeout(this._replayTimer);
    this._replayTimer = null;
  },

  preview() {
    if (this._replayTimer) return;
    const complete = () => {
      this._replayTimer = null;
      this.setData({ sampleDone: true });
      haptics.notifySuccess();
    };
    if (!this.data.sampleDone) return complete();
    this.setData({ sampleDone: false });
    this._replayTimer = setTimeout(complete, this.data.prefs.motion === "off" ? 160 : 200);
  },
}));
