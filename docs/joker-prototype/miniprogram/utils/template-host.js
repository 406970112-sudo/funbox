// Standalone preview. Project the local V1 blocks with the real contract instead of requesting a release.
const { defaults, catalog, validate } = require('./template-contract');
const { gate } = require('./access');
function withTemplate(key, controller) {
  const entry = catalog[key];
  if (!entry) throw Error('未注册模板 ' + key);
  const { spec } = validate(key, defaults[key]);
  const sections = {};
  const layout = spec.blocks.map((block, index) => {
    const slot = block.type === 'notice' ? 'notice-' + index : block.type;
    const skin = (block.density === 'compact' ? ' ft-compact' : '') + (block.tone === 'accent' ? ' ft-accent' : '');
    const region = { ...block, slot, skin };
    if (block.type !== 'notice') sections[slot] = region;
    return region;
  });
  return {
    ...controller,
    data:{...controller.data, tplReady:false, tplMessage:'正在确认入口…', tpl:null},
    onLoad(options = {}) { this._options = options; },
    onShow() { this.retryTemplate(); },
    retryTemplate() {
      const p = this._options.placement;
      const message = gate(entry.positions.includes(p) ? p : 'share');
      if (message) return this.setData({ tplReady:false, tpl:null, tplMessage:message });
      this.setData({tplReady:true, tpl:{layout,sections,revision:1}, tplMessage:''});
      if (!this._loaded) {
        this._loaded = true;
        controller.onLoad.call(this, this._options);
      }
      controller.onShow.call(this);
    },
    onHide() { if (this._loaded) controller.onHide.call(this); },
    onUnload() { if (this._loaded) controller.onUnload.call(this); },
    handleTemplateTap(event) {
      const {ftType, ftAction} = event.currentTarget.dataset;
      const active = sections[ftType];
      if (this.data.tplReady && active && active.onTap === ftAction) controller[ftAction].call(this,event);
    }
  };
}
module.exports = {withTemplate};
