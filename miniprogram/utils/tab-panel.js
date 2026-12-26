const { onFeatureSnapshot } = require("./feature-entries");

// A panel is visible only when both its tab and its parent page are visible.
// A tab switch pauses business work but keeps the page's entry subscriptions.
function syncVisibility(panel) {
  const visible = panel._attached && !panel._pageHidden && panel.data.active;
  if (visible === panel._visible) return;
  panel._visible = visible;
  // Preview panels only observe confirmed permissions. Never start tab business
  // lifecycles, even when the page is restored from the background.
  if (panel.data.themePreview) {
    if (visible) {
      panel.renderThemePreview();
      panel._stopPreview = onFeatureSnapshot(() => panel.renderThemePreview());
    } else {
      panel._stopPreview?.();
      panel._stopPreview = null;
    }
    return;
  }
  if (visible) panel.onShow();
  else panel.onHide({ tabSwitch: panel._attached && !panel._pageHidden });
}

function hidePage(panel) {
  if (panel._pageHidden) return;
  panel._pageHidden = true;
  if (panel._visible) syncVisibility(panel);
  else if (!panel.data.themePreview) panel.onPageHidden?.();
}

module.exports = {
  options: { styleIsolation: "apply-shared" },
  properties: {
    active: { type: Boolean, observer() { if (this._attached) syncVisibility(this); } },
    themePreview: Boolean,
    themeClass: String,
    roleTheme: { type: Object, value: null },
    luluTheme: { type: Object, value: null },
    festivalId: String,
    festivalStyle: String,
    festivalMotion: String,
    themeSummaryLabel: String,
  },
  lifetimes: {
    attached() {
      this._attached = true;
      this._visible = false;
      if (!this.data.themePreview) this.onLoad();
      syncVisibility(this);
    },
    detached() {
      this._attached = false;
      hidePage(this);
      if (!this.data.themePreview) this.onUnload?.();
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
