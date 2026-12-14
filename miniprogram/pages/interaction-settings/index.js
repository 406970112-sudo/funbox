const { getInteractionPreferences, setInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const haptics = require("../../utils/haptics");

const levels = [
  { id: "full", name: "完整", hint: "显示分数变化、卡片切换和游戏动画。" },
  { id: "light", name: "轻量", hint: "省略长动画，保留轻触和短过渡。" },
  { id: "off", name: "关闭", hint: "直接展示结果，保留文字提示和长按确认。" },
];

Page({
  data: {
    levels, selected: 0, prefs: {}, sampleDone: false, confetti: 0,
    options: [
      { id: "haptics", name: "操作震动", hint: "点选、提交成功时提供触感反馈" },
      { id: "turnReminder", name: "游戏轮次提醒", hint: "炸金花轮到我时单独震动一次" },
      { id: "celebration", name: "庆祝特效", hint: "完整动效下，在结算和完成清单时展示彩纸" },
    ],
  },
  onShow() {
    this.applyPrefs(getInteractionPreferences());
  },
  applyPrefs(prefs) {
    this.setData({
      prefs, motionClass: motionClass(prefs),
      selected: levels.findIndex(level => level.id === prefs.motion),
      sampleDone: false, confetti: 0,
    });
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
