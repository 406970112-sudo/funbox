// A panel is visible only when both its tab and its parent page are visible.
// Keep the instance mounted while releasing subscriptions and pending work.
function syncVisibility(panel) {
  const visible = panel._attached && !panel._pageHidden && panel.data.active;
  if (visible === panel._visible) return;
  panel._visible = visible;
  if (visible) panel.onShow();
  else panel.onHide();
}

module.exports = {
  options: { styleIsolation: "apply-shared" },
  properties: {
    active: { type: Boolean, observer() { if (this._attached) syncVisibility(this); } },
    themeClass: String,
    roleTheme: { type: Object, value: null },
    festivalId: String,
    festivalStyle: String,
    festivalMotion: String,
    themeSummaryLabel: String,
  },
  lifetimes: {
    attached() {
      this._attached = true;
      this._visible = false;
      this.onLoad();
      syncVisibility(this);
    },
    detached() {
      this._attached = false;
      syncVisibility(this);
      this.onUnload?.();
    },
  },
  pageLifetimes: {
    show() {
      this._pageHidden = false;
      syncVisibility(this);
    },
    hide() {
      this._pageHidden = true;
      syncVisibility(this);
    },
  },
};
