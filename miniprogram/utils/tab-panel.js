// A panel is visible only when both its tab and its parent page are visible.
// A tab switch pauses business work but keeps the page's entry subscriptions.
function syncVisibility(panel) {
  const visible = panel._attached && !panel._pageHidden && panel.data.active;
  if (visible === panel._visible) return;
  panel._visible = visible;
  if (visible) panel.onShow();
  else panel.onHide({ tabSwitch: panel._attached && !panel._pageHidden });
}

function hidePage(panel) {
  if (panel._pageHidden) return;
  panel._pageHidden = true;
  if (panel._visible) syncVisibility(panel);
  else panel.onPageHidden?.();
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
      hidePage(this);
      this.onUnload?.();
    },
  },
  pageLifetimes: {
    show() {
      this._pageHidden = false;
      syncVisibility(this);
    },
    hide() {
      hidePage(this);
    },
  },
};
