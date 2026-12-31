const { getAccessToken, clearSession } = require("./auth");
const { createRuntime } = require("./template-runtime");
const { catalog, defaults } = require("./template-contract");
const { withPlacement } = require("./template-share");
const outfits = require("./atelier-skins");
const { placementFor } = require("./page-entry");

// A waiting room can stay mounted during a check. Only an ongoing game
// (including its settlement) can survive a confirmed closure.
function sessionState(page, key) {
  if (key === "score.room" || key === "score.pokerRoom") {
    if (page.credential && page.data.room?.id && page.data.room.status === "waiting") return "waiting";
    return;
  }
  if (!key.startsWith("game.") || (page.api?.current && !page.api.current())) return;
  const { mode, phase, scene } = page.data;
  if (key === "game.joker") {
    // Single-player and room games both stay active between acts and through settlement.
    if (mode === "table" || mode === "shop" || mode === "final") return "playing";
    if (mode === "room" && page.data.room?.waiting) return "waiting";
    return;
  }
  if (key === "game.zombie") {
    if (scene === "play" || scene === "result") return "playing";
    if (scene === "party" && page.room) return "waiting";
    return;
  }
  if (key === "game.fishing" && page.data.fishingActive === true) return "playing";
  if (key === "game.paws" && page.data.pawsActive === true) return "playing";
  if (key === "game.panda" && page.data.pandaActive === true) return "playing";
  if (key === "game.hotstreet") {
    if (page.data.hotstreetActive === true) return "playing";
    if (page.room && page.data.friends) return "waiting";
    return;
  }
  if (key === "game.gomoku" || key === "game.xiangqi" || key === "game.junqi") {
    if (phase === "playing" || phase === "result" || (key === "game.junqi" && phase === "deploy")) return "playing";
    if (phase === "waiting" && page.game?.code) return "waiting";
    return;
  }
  if (!["game.threeCard", "game.holdem", "game.sichuan", "game.sangong"].includes(key)) return;
  const room = page.room;
  if (room?.viewer) return;
  // Points matches detach the room before revealing the results. A table
  // waiting for a replacement after a hand can still have scores to settle.
  if (mode === "matchResult" || mode === "table" || (mode === "final" && room) ||
      (mode === "lobby" && (room?.completed > 0 || room?.records?.length > 0))) return "playing";
  if (mode === "lobby" && room?.code) return "waiting";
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
  const game = key.startsWith("game.");
  if (!entry) throw Error("未注册模板 " + key);
  function setRunning(page, running) {
    page._tplRunning = running;
    if (!game) return;
    try {
      wx.setKeepScreenOn?.({ keepScreenOn: running, fail() {} });
    } catch {
      // 常亮不可用时，仍需正常启动游戏或清理对局。
    }
  }
  function pause(page) {
    if (!page._tplRunning) return;
    setRunning(page, false);
    outfits.hide(page);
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
    const destination = withPlacement("/packages/gift-ledger/index", page._tplPlacement);
    wx.redirectTo({ url: "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(destination) });
  }
  function runtime(page) {
    return createRuntime(page, key, page._tplPlacement, {
      sessionState: () => sessionState(page, key),
      resume() {
        setRunning(page, true);
        controller.onShow?.call(page);
        outfits.show(page, key);
        ready(page);
      },
      onClear(status, tplMessage) {
        const inactive = status === "checking" || status === "inactive";
        const patch = {};
        if (page.data.tplReady) patch.tplReady = false;
        if (page.data.tplLinking) patch.tplLinking = false;
        if (page.data.tplMessage !== tplMessage) patch.tplMessage = tplMessage;
        if (!inactive && status !== "rechecking" && page.data.tpl) patch.tpl = null;
        if (!page._tplDisposed && Object.keys(patch).length) page.setData(patch);
        if (!inactive && page._tplLoaded) controller.onAccessRevoked?.call(page, status);
        pause(page);
      },
      expired() {
        if (getAccessToken()) clearSession();
        if (entry.login) login(page);
        else page.retryTemplate();
      },
      load(result) {
        // A confirmed unchanged layout need not cross the view bridge a second time.
        const same = result.revision && page.data.tpl?.revision === result.revision;
        const patch = { tplReady: true, tplMessage: "" };
        if (!same) patch.tpl = project(result);
        page.setData(patch);
        setRunning(page, true);
        if (!page._tplLoaded) {
          page._tplLoaded = true;
          if (controller.onLoad) controller.onLoad.call(page, page._tplOptions);
        }
        if (controller.onShow) controller.onShow.call(page);
        outfits.show(page, key);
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
    retryTemplate(error) {
      if (!this._tplVisible) return;
      if (entry.login && !entry.feature && !getAccessToken()) {
        this._tplRuntime.hide();
        this.setData({ tpl: null, tplMessage: "请先登录" });
        return login(this);
      }
      return this._tplRuntime.show(error);
    },
    onReady() {
      this._tplReadyDue = true;
      ready(this);
    },
    onHide() {
      if (!this._tplVisible) return;
      this._tplVisible = false;
      if (this._tplRuntime) this._tplRuntime.hide();
      pause(this);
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
  if (game) {
    host.canStartGame = function () { return this._tplRuntime.canStartGame(); };
    host.finishGameSession = function () { this._tplRuntime.finishGameSession(); };
  }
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
