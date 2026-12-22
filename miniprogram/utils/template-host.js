const { getAccessToken, clearSession } = require("./auth");
const { createRuntime } = require("./template-runtime");
const { catalog, defaults } = require("./template-contract");

function placementFor(entry, options) {
  const stack = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  const parent = stack[stack.length - 2];
  const previous = parent && (parent._tplPlacement || parent.placement ||
    ["home", "discover", "profile"][parent.data && parent.data.activeTab]);
  if (entry.origins && !entry.embedded) {
    const origin = parent && parent._tplKey;
    if (options.roomId && !options.scene && !options.invite) {
      if (origin === "score.history") return "game-history";
      if (origin === "meetups.detail") return "meetups-" + previous;
      if (options.from === "resume" && parent && parent.data && parent.data.activeTab === 0) return "room-resume";
      if (options.created === "1" && ["score.mahjong", "score.general", "score.poker"].includes(origin)) {
        return catalog[origin].feature;
      }
    }
    return ["score.mahjong", "score.general", "score.poker"].includes(origin) ? "score" : "home";
  }
  if (entry.key === "game.xiangqi" && (options.invite || options.scene)) {
    const link = require("./xiangqi-link").inviteFrom(options.invite || options.scene);
    if (link) return link.from;
  }
  if (entry.key === "game.gomoku" && (options.invite || options.scene)) {
    const link = require("./gomoku-link").inviteFrom(options.invite || options.scene);
    if (link) return link.from;
  }
  if (entry.key === "game.holdem" && (options.invite || options.scene)) {
    const link = require("./holdem-link").inviteFrom(options.invite || options.scene);
    if (link) return link.from;
  }
  if (entry.key === "game.threeCard" && (options.invite || options.scene)) {
    const link = require("./battle-link").inviteFrom(options.invite || options.scene);
    if (link) return link.from;
  }
  const from = options.from || previous;
  return entry.positions.includes(from) ? from : entry.positions[0];
}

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

// Keep lifecycle ordering even when the platform fires onReady during the gate
// check. A rejected deep link must not start a page's API calls or subscriptions.
function withTemplate(key, controller) {
  const entry = catalog[key];
  if (!entry) throw Error("未注册模板 " + key);
  function setRunning(page, running) {
    page._tplRunning = running;
    if (!key.startsWith("game.")) return;
    try {
      wx.setKeepScreenOn?.({ keepScreenOn: running, fail() {} });
    } catch {
      // 常亮不可用时，仍需正常启动游戏或清理对局。
    }
  }
  function pause(page) {
    if (!page._tplRunning) return;
    setRunning(page, false);
    if (controller.onHide) controller.onHide.call(page);
  }
  function ready(page) {
    if (page._tplReadyDue && page._tplRunning && !page._tplReadyCalled) {
      page._tplReadyCalled = true;
      if (controller.onReady) controller.onReady.call(page);
    }
  }
  function login(page) {
    if (entry.permission || !entry.login) return;
    if (controller.redirectToAuth) return controller.redirectToAuth.call(page);
    if (key === "feedback.detail") {
      page.feedbackId = String(page._tplOptions.id || "").trim();
      return controller.redirectToLogin.call(page);
    }
    wx.redirectTo({ url: "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent("/packages/gift-ledger/index") });
  }
  function runtime(page) {
    return createRuntime(page, key, page._tplPlacement, {
      onClear(status, tplMessage) {
        pause(page);
        const inactive = status === "checking" || status === "inactive";
        if (!page._tplDisposed) {
          page.setData({ tplReady: false, tplMessage, ...(!inactive ? { tpl: null } : {}) });
        }
      },
      expired() {
        if (getAccessToken()) clearSession();
        if (entry.login) login(page);
        else page.retryTemplate();
      },
      load(result) {
        page.setData({ tpl: project(result), tplReady: true, tplMessage: "" });
        setRunning(page, true);
        if (!page._tplLoaded) {
          page._tplLoaded = true;
          if (controller.onLoad) controller.onLoad.call(page, page._tplOptions);
        }
        if (controller.onShow) controller.onShow.call(page);
        ready(page);
      },
    });
  }
  const host = {
    ...controller,
    data: { ...controller.data, tplReady: false, tpl: null, tplMessage: entry.embedded ? "" : "正在确认入口…" },
    onLoad(options = {}) {
      this._tplKey = key;
      this._tplOptions = options;
      this._tplPlacement = placementFor(entry, options);
    },
    onShow() {
      this._tplVisible = true;
      if (!this._tplRuntime) this._tplRuntime = runtime(this);
      return this.retryTemplate();
    },
    retryTemplate() {
      if (!this._tplVisible) return;
      if (entry.login && !entry.feature && !getAccessToken()) {
        this._tplRuntime.hide();
        this.setData({ tpl: null, tplMessage: "请先登录" });
        return login(this);
      }
      return this._tplRuntime.show();
    },
    onReady() {
      this._tplReadyDue = true;
      ready(this);
    },
    onHide() {
      if (!this._tplVisible) return;
      this._tplVisible = false;
      if (this._tplRuntime) this._tplRuntime.hide();
    },
    onUnload() {
      this._tplDisposed = true;
      this.onHide();
      if (this._tplLoaded && controller.onUnload) controller.onUnload.call(this);
    },
    handleTemplateTap(event) {
      if (!this._tplRuntime || !this._tplRuntime.live()) return;
      const { ftType, ftAction } = event.currentTarget.dataset;
      const local = defaults[key].blocks.find(b => b.type === ftType);
      const active = this.data.tpl.sections[ftType];
      if (!local || !local.onTap || !active || active.showBlock === false ||
          local.onTap !== ftAction || active.onTap !== ftAction) return;
      return controller[local.onTap].call(this, event);
    },
  };
  for (const name of ["onPageScroll", "onReachBottom", "onShareAppMessage", "onShareTimeline", "onResize"]) {
    if (controller[name]) host[name] = function (...args) {
      if (this._tplRuntime && this._tplRuntime.live()) return controller[name].apply(this, args);
    };
  }
  if (controller.onPullDownRefresh) host.onPullDownRefresh = async function () {
    if (this._tplRuntime) await this._tplRuntime.refresh();
    if (this._tplRuntime && this._tplRuntime.live()) return controller.onPullDownRefresh.call(this);
    wx.stopPullDownRefresh();
  };
  return host;
}
module.exports = { withTemplate };
