const { withTemplate } = require("../../../utils/template-host");
const { defaults } = require("../../../utils/template-contract");
const { getFeatureEntriesSnapshot, watchFeatureEntries } = require("../../../utils/feature-entries");
const { discoverPath } = require("../../../utils/discover-entries");
const { navigateTo } = require("../../../utils/page-entry");
const base=require('../../../utils/score-entry-base');
const {createPokerInput}=require('../../../utils/poker-state');
const haptics=require('../../../utils/haptics');

const RULE_PRESETS = {
  casual: { antePoints: '1', maxBetPoints: '10', baoziBonusPoints: '10', shunjinBonusPoints: '5' },
  friends: { antePoints: '1', maxBetPoints: '20', baoziBonusPoints: '20', shunjinBonusPoints: '10' },
  high: { antePoints: '2', maxBetPoints: '20', baoziBonusPoints: '30', shunjinBonusPoints: '15' },
};
const presetNames = { casual: '轻松局', friends: '好友局', high: '刺激局' };

Page(withTemplate("score.poker", {
  ...base,
  data: {
    ...base.data,
    defaultIntro: defaults["score.poker"].blocks.find(block => block.type === "intro"),
    showBattleEntry: false,
    activePreset: 'casual',
    ...RULE_PRESETS.casual,
    presetNames,
    presets: Object.keys(RULE_PRESETS).map(key => ({ key, label: presetNames[key], ante: RULE_PRESETS[key].antePoints, cap: RULE_PRESETS[key].maxBetPoints })),
  },
  onShow() {
    base.onShow.call(this);
    // 记分和对战是两个独立的首页入口，复用本次页面授权，不额外请求。
    this.stopBattleEntry?.();
    this.stopBattleEntry = watchFeatureEntries("home", ({ threeCard }) => {
      const showBattleEntry = threeCard === "visible";
      if (this.data.showBattleEntry !== showBattleEntry) this.setData({ showBattleEntry });
    }, { useConfirmed: true });
  },
  onHide() {
    this.stopBattleEntry?.();
    this.stopBattleEntry = null;
    if (this.data.showBattleEntry) this.setData({ showBattleEntry: false });
    base.onHide.call(this);
  },
  openBattle() {
    if (!this.entryVisible || !this.data.showBattleEntry || this.data.creating || this.data.joining || this.data.scanning) return;
    if (getFeatureEntriesSnapshot("home").entries.threeCard !== "visible") return;
    navigateTo(wx, { url: discoverPath("threeCard") + "?from=home" });
  },
  setCreateField(field, value) {
    if (!(field in RULE_PRESETS.casual)) return base.setCreateField.call(this, field, value);
    const patch = { [field]: String(value) };
    const activePreset = Object.keys(RULE_PRESETS).find(key =>
      Object.entries(RULE_PRESETS[key]).every(([name, expected]) => (patch[name] ?? this.data[name]) === expected)
    );
    this.setData({ ...patch, activePreset: activePreset || '', errorMessage: '' });
  },
  applyRulePreset(event) {
    if (this.data.creating) return;
    const key = event.currentTarget.dataset.preset;
    const preset = RULE_PRESETS[key];
    if (!preset) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ activePreset: key, ...preset, errorMessage: '' });
  },
  buildCreateInput() { return createPokerInput(this.data); },
}));
