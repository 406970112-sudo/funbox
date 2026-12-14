const { getInteractionPreferences, setInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const { USER_CHOICES, CHOICE_LABELS, getThemeState, setUserThemeChoice, watchTheme, applyNavigationBarTheme } = require("../../utils/theme");
const haptics = require("../../utils/haptics");

const levels = [
  { id: "full", name: "完整", hint: "显示分数变化、卡片切换、飘雪和游戏动画。" },
  { id: "light", name: "轻量", hint: "省略长动画，保留轻柔少雪、轻触和短过渡。" },
  { id: "off", name: "关闭", hint: "关闭飘雪和页面动画，保留文字提示、主题配色与长按确认。" },
];

const themeChoices = USER_CHOICES.map(id => ({ id, name: CHOICE_LABELS[id] }));

function buildThemeHint(state) {
  if (state.userChoice === "auto") {
    return `当前跟随后台默认主题（${state.serverLabel}），管理后台调整后会自动同步。`;
  }
  return `已手动固定为「${state.themeLabel}」，不会受后台默认主题切换影响。`;
}

Page({
  data: {
    levels,
    selected: 0,
    prefs: { motion: "full" },
    sampleDone: false,
    confetti: 0,
    themeChoices,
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
    this._stopTheme = watchTheme((state) => {
      this.applyThemeState(state);
    });
  },

  onHide() {
    if (this._stopTheme) this._stopTheme();
    this._stopTheme = null;
  },

  onUnload() {
    this.onHide();
  },

  applyThemeState(state) {
    const themeSelected = Math.max(0, USER_CHOICES.indexOf(state.userChoice));
    this.setData({
      themeState: state,
      themeSelected,
      themeClass: state.themeClass,
      isWinter: state.isWinter,
      themeHint: buildThemeHint(state),
    });
    applyNavigationBarTheme(state.effectiveTheme);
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
    if (!USER_CHOICES.includes(choice) || choice === this.data.themeState.userChoice) return;
    setUserThemeChoice(choice);
    this.applyThemeState(getThemeState());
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
});
