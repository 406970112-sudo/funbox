const { withTemplate } = require("../../utils/template-host");
const { getInteractionPreferences, setInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const { USER_CHOICES, getThemeChoices, buildThemeChoices, getThemeState, setUserThemeChoice, watchTheme, applyNavigationBarTheme } = require("../../utils/theme");
const haptics = require("../../utils/haptics");

const levels = [
  { id: "full", name: "完整", hint: "显示分数变化、卡片切换、主题特效和游戏动画。" },
  { id: "light", name: "轻量", hint: "减少节日特效和飘雪，保留轻触和短过渡。" },
  { id: "off", name: "关闭", hint: "关闭主题特效和页面动画，保留文字提示、主题配色与长按确认。" },
];

function buildThemeHint(state) {
  if (state.userChoice === "auto") {
    return `跟随系统默认（当前${state.serverLabel}），官方更新后自动同步。`;
  }
  return `已固定为「${state.themeLabel}」，不会受系统默认主题切换影响。`;
}

Page(withTemplate("account.preferences", {
  data: {
    levels,
    selected: 0,
    prefs: { motion: "full" },
    sampleDone: false,
    confetti: 0,
    themeChoices: buildThemeChoices(USER_CHOICES),
    themeSelected: 0,
    themeState: getThemeState(),
    themeClass: "",
    isWinter: false,
    themeHint: "",
    options: [
      { id: "haptics", name: "操作震动", hint: "点选、提交成功时提供触感反馈" },
      { id: "turnReminder", name: "游戏轮次提醒", hint: "炸金花轮到我时单独震动一次" },
      { id: "celebration", name: "庆祝特效", hint: "完整动效下，在结算和完成清单时展示彩纸" },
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
    if (this._stopTheme) this._stopTheme();
    this._stopTheme = null;
  },

  onUnload() {
    this.onHide();
  },

  applyThemeState(state, options = {}) {
    const { animateNav = false } = options;
    const choices = getThemeChoices();
    this.setData({
      themeState: state,
      themeSelected: Math.max(0, choices.indexOf(state.userChoice)),
      ...(choices.length !== this.data.themeChoices.length ? { themeChoices: buildThemeChoices(choices) } : {}),
      themeClass: state.themeClass,
      isWinter: state.isWinter,
      themeHint: buildThemeHint(state),
    });
    applyNavigationBarTheme(state.effectiveTheme, { animate: animateNav });
  },

  applyPrefs(prefs) {
    this.setData({
      prefs,
      motionClass: motionClass(prefs),
      selected: levels.findIndex(level => level.id === prefs.motion),
      sampleDone: false,
      confetti: 0,
    });
  },

  selectTheme(event) {
    const choice = event.currentTarget.dataset.id;
    if (!getThemeChoices().includes(choice) || choice === this.data.themeState.userChoice) return;
    if (setUserThemeChoice(choice) !== choice) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
  },

  selectLevel(event) {
    const motion = event.currentTarget.dataset.id;
    if (motion === this.data.prefs.motion) return;
    this.applyPrefs(setInteractionPreferences({ motion }));
    haptics.tapLight();
  },

  toggleOption(event) {
    const key = event.currentTarget.dataset.id;
    if (!this.data.options.some(item => item.id === key)) return;
    const prefs = setInteractionPreferences({ [key]: event.detail.value });
    this.applyPrefs(prefs);
    if (key === "haptics" && prefs.haptics) haptics.tapLight();
  },

  preview() {
    const sampleDone = !this.data.sampleDone;
    this.setData({ sampleDone, confetti: sampleDone ? this.data.confetti + 1 : this.data.confetti });
    if (sampleDone) haptics.notifySuccess();
    else haptics.tapLight();
  },
}));
