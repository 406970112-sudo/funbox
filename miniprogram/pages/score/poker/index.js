const { withTemplate } = require("../../../utils/template-host");
const base=require('../../../utils/score-entry-base');
const {createPokerInput}=require('../../../utils/poker-state');
const haptics=require('../../../utils/haptics');

const RULE_PRESETS = {
  casual: { rate: '1.00', antePoints: '1', maxBetPoints: '10', compareThreshold: '3', baoziBonusPoints: '10', shunjinBonusPoints: '5' },
  friends: { rate: '2.00', antePoints: '1', maxBetPoints: '20', compareThreshold: '3', baoziBonusPoints: '20', shunjinBonusPoints: '10' },
  high: { rate: '5.00', antePoints: '2', maxBetPoints: '20', compareThreshold: '3', baoziBonusPoints: '30', shunjinBonusPoints: '15' },
};

Page(withTemplate("score.poker", {
  ...base,
  data: {
    ...base.data,
    activePreset: 'casual',
    rate: '1.00',
    antePoints: '1',
    maxBetPoints: '10',
    compareThreshold: '3',
    baoziBonusPoints: '10',
    shunjinBonusPoints: '5',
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
