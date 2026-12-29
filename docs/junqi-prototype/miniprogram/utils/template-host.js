const { catalog, defaults, validate } = require("./template-contract");

function project({ spec, cover, revision = 0 }) {
  const sections = {};
  const layout = spec.blocks.map((block, index) => {
    const slot = block.type === "notice" ? "notice-" + index : block.type;
    const skin = (block.density === "compact" ? " ft-compact" : "") +
      (block.tone === "accent" ? " ft-accent" : "");
    const region = { ...block, slot, skin };
    if (block.type !== "notice") sections[slot] = region;
    return region;
  });
  return { layout, sections, cover, revision };
}

// 独立样稿只读内置模板，入口状态来自本机的入口管理演示。
function withTemplate(key, controller) {
  const entry = catalog[key];
  if (!entry) throw Error("未注册模板 " + key);
  const { spec } = validate(key, defaults[key]);
  return {
    ...controller,
    data: { ...controller.data, tplReady: false, tpl: project({ spec, revision: 1 }) },
    onLoad(options = {}) {
      this.placement = options.placement || "discover";
      this.options = options;
    },
    onShow() {
      if (!this.data.tplReady) return this.retryTemplate();
      wx.setKeepScreenOn({ keepScreenOn: true });
      controller.onShow.call(this);
    },
    retryTemplate() {
      const message = this.entryError(this.placement);
      if (message) return this.setData({ tplMessage: message });
      this.setData({ tplReady: true });
      controller.onLoad.call(this, this.options);
      this.onShow();
    },
    onHide() {
      wx.setKeepScreenOn({ keepScreenOn: false });
      if (this.data.tplReady) controller.onHide.call(this);
    },
    onUnload() {
      if (this.data.tplReady) controller.onUnload.call(this);
    },
  };
}

module.exports = { withTemplate };
