const { withTemplate } = require("../../../utils/template-host");
const base=require('../../../utils/score-entry-base');
const {createPokerInput}=require('../../../utils/poker-state');
const haptics=require('../../../utils/haptics');

const RULE_PRESETS = {
  casual: { rate: '1.00', antePoints: '1', maxBetPoints: '10', compareThreshold: '3', baoziBonusPoints: '10', shunjinBonusPoints: '5' },
  friends: { rate: '2.00', antePoints: '1', maxBetPoints: '20', compareThreshold: '3', baoziBonusPoints: '20', shunjinBonusPoints: '10' },
  high: { rate: '5.00', antePoints: '2', maxBetPoints: '20', compareThreshold: '3', baoziBonusPoints: '30', shunjinBonusPoints: '15' },
};
const presetNames = { casual: '轻松局', friends: '好友局', high: '刺激局' };

Page(withTemplate("score.poker", {
  ...base,
  data: {
    ...base.data,
    activePreset: 'casual',
    ...RULE_PRESETS.casual,
    presetNames,
    presets: Object.keys(RULE_PRESETS).map(key => ({ key, label: presetNames[key], rate: Number(RULE_PRESETS[key].rate) })),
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
