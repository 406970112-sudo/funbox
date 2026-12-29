const { request } = require("./request");
const { getAccessToken } = require("./auth");
const { createTemplatePage, allowedAdmin } = require("./template-page");
const { takeEntry, rememberRevision } = require("./page-entry");
const { acceptPageFeatures, onFeatureSnapshot, validateConfirmedEntry, audienceDenied } = require("./feature-entries");
const entryEvents = require("./entry-events");
const titles = require("./template-titles");
const { returnToTab } = require("./tab-navigation");
const { defaults, validate, catalog, usesSections } = require("./template-contract");
const sha256 = require("../libs/js-sha256/sha256.min");

// Only verified, non-personal layouts. Never read this until the live gate passes.
const cache = new Map();
const messages = {
  checking: "正在确认入口…", hidden: "该入口暂未开放", maintenance: "功能维护中，请稍后再试",
  expired: "请重新登录", failed: "暂时无法确认入口状态", "load-failed": "页面暂时无法加载",
  "account-changed": "账号已切换，请重新打开",
  "navigation-failed": "暂时无法返回首页",
};
const initial = { layout: [], cover: "", templateReady: false, templateMessage: messages.checking };

function decode(key, body, saved) {
  if (!body || body.pageKey !== key || !Number.isSafeInteger(body.revision) || body.revision < 1) throw Error("revision");
  if (body.unchanged === true) {
    if (!saved || saved.revision !== body.revision || body.contract !== saved.contract) throw Error("missing revision");
    return saved;
  }
  const valid = validate(key, body.spec, !!body.cover);
  if (body.contract !== valid.contract || JSON.stringify(body.actions) !== JSON.stringify(valid.actions)) throw Error("contract");
  let cover = "";
  if (body.cover) {
    const { data, digest } = body.cover;
    if (typeof data !== "string" || data.length > 350000 || !/^data:image\/(jpeg|png|webp);base64,/.test(data) ||
        digest !== sha256(new Uint8Array(wx.base64ToArrayBuffer(data.split(",")[1])))) throw Error("cover");
    cover = data;
  }
  return { spec: valid.spec, contract: valid.contract, revision: body.revision, cover };
}

function createRuntime(host, key, placement, { reset, load, expired, onClear, sessionState, resume }) {
  const sections = usesSections(key);
  const entry = catalog[key];
  const base = "/miniprogram/templates/" + key;
  const query = "?placement=" + encodeURIComponent(placement);
  const combined = !entry.embedded && (entry.feature || entry.permission);
  let current, itemsTask, pendingHome, unsubscribe, stopSnapshot, visible, activeTitle, owner, linking;
  function title(value) {
    if (!titles[key] || value === activeTitle || !visible) return;
    activeTitle = value;
    wx.setNavigationBarTitle?.({ title: value, fail() {} });
  }
  const admitted = () => !!visible && !!current && current() && (sections ? host.data.tplReady : host.data.templateReady);
  const live = () => !linking && admitted();
  const session = () => live() && owner === getAccessToken() && sessionState?.();
  let blocked;
  function clear(status) {
    blocked = null;
    current = null;
    linking = null;
    if (activeTitle) title("你的功能盒");
    host._entrySession = null;
    if (itemsTask && itemsTask.abort) itemsTask.abort();
    itemsTask = null;
    // Room links can require a signed-in origin without having a login flow of their own.
    const goHome = !entry.embedded && (status === "account-changed" ||
      (entry.feature && (status === "hidden" || (status === "login" && !entry.login))));
    if (goHome && pendingHome) return;
    pendingHome = null;
    const message = goHome || (entry.embedded && status !== "maintenance") ? "" : messages[status] || "";
    if (sections) onClear(status, message);
    else host.setData({ ...initial, ...reset(), templateMessage: message });
    if (goHome) {
      const fail = () => {
        if (pendingHome === fail) gate.revoke("navigation-failed");
      };
      pendingHome = fail;
      returnToTab("/pages/index/index", undefined, fail);
    } else if (!entry.embedded && expired && (status === "login" || (status === "expired" && getAccessToken()))) {
      expired();
    }
  }
  function denial(err) {
    if (err.statusCode === 401) return err.code === "login_required" ? "login" : "expired";
    if (err.code === "mini_feature_maintenance") return "maintenance";
    if (err.code === "mini_feature_restricted" || err.statusCode === 403 || err.statusCode === 404) return "hidden";
    return "";
  }
  const gate = createTemplatePage({
    pageKey: key, placement, clear,
    defer(status) {
      const state = session();
      if (!state || !["failed", "hidden", "maintenance"].includes(status)) return false;
      if (state === "waiting" && status !== "failed") return false;
      if (audienceDenied(owner, gate.entry.id)) return false;
      // The existing seat can finish and settle. Never grant another round
      // or carry the exception to a new page, account or first admission.
      blocked = status;
      return true;
    },
    openEntry: combined ? (gateEntry, token) => {
      const task = takeEntry(entry, placement, token);
      return {
        ...task,
        decision({ data, error, sequence }) {
          if (error) return { status: denial(error) || "failed" };
          const body = typeof data === "string" ? JSON.parse(data) : data;
          if (body?.access !== "visible" || body.pageKey !== key) return { status: "failed" };
          if (gateEntry.id) {
            if (!acceptPageFeatures(token, body, sequence, gateEntry)) {
              const status = validateConfirmedEntry(token, gateEntry);
              return { status: status === "visible" ? "failed" : status };
            }
          } else if (!body.session || !allowedAdmin(gateEntry, body.session)) {
            return { status: "hidden" };
          }
          return { status: "visible", body };
        },
      };
    } : null,
    fetchTemplate(_, stillCurrent, body) {
      function verify(data) {
        if (!stillCurrent()) return;
        const result = decode(key, typeof data === "string" ? JSON.parse(data) : data, cache.get(key));
        cache.set(key, result);
        rememberRevision(key, result.revision);
        return { ...result, stillCurrent };
      }
      if (combined) {
        const verified = verify(body);
        if (entry.permission && verified) host._entrySession = body.session;
        return verified;
      }
      // Direct pages and embedded panels retain their independent authorization.
      const task = takeEntry(entry, placement, getAccessToken());
      const promise = task.promise.then(({ data, error }) => {
        if (error) throw error;
        return verify(data);
      }).catch(err => {
        const status = denial(err);
        if (status && !(err.statusCode === 404 && !entry.feature)) return { status };
        if (entry.feature) throw err;
        return { spec: defaults[key], cover: "", stillCurrent };
      });
      return { promise, abort: task.abort };
    },
    render(result) {
      if (result.status) return gate.revoke(result.status);
      owner = getAccessToken();
      current = result.stillCurrent;
      title(titles[key]);
      if (sections) return load(result);
      host.setData({ templateReady: true, templateMessage: "", cover: result.cover,
        layout: result.spec.blocks.map((block, i) => ({ ...block, slot: i })) });
      return load();
    },
  });
  function refresh({ reconnected = false } = {}) {
    if (!visible || pendingHome || entryEvents.isOffline()) return;
    if (reconnected) {
      // An unfinished admission must start over with the new connection.
      if (!live()) return open();
      if (session()) blocked = "rechecking";
    }
    if (linking) return linking;
    return gate.refresh();
  }
  function guestGameLogin() {
    if (linking) return linking;
    const check = gate.guestGameLogin();
    if (!check) return;
    const task = check.then(async () => {
      if (linking !== task) return;
      if (!admitted()) { linking = null; return; }
      let resumeSeat;
      if (host.api?.canResumeGuest?.()) {
        resumeSeat = await host.api.claimSeat(host).catch(() => null);
        if (linking !== task || !admitted()) return;
        // The table may have advanced, or the account may have its own seat.
        // Reload through the normal full restore, including on a lost response.
        if (!resumeSeat) return gate.show();
      }
      linking = null;
      owner = getAccessToken();
      blocked = null;
      title(titles[key]);
      resumeSeat?.();
      host.setData({ tplLinking: false });
    });
    linking = task;
    return task;
  }
  function open() {
    if (combined && owner && owner !== getAccessToken()) {
      // Board games partition local practice by account. Admin
      // controllers can also start clean, after dropping every saved field.
      if (!entry.permission && !["game.gomoku", "game.xiangqi", "game.junqi"].includes(key)) return gate.revoke("account-changed");
      gate.revoke("reset");
      owner = undefined;
    }
    if ((entry.feature || entry.permission) && entryEvents.isOffline()) return gate.revoke("failed");
    return gate.show();
  }
  return {
    live,
    entryBlocked: () => !!blocked,
    canStartGame() {
      if (!live()) return false;
      if (!blocked) return true;
      const title = blocked === "rechecking" ? "正在同步，请稍候" : messages[blocked] + "，暂不能开新局";
      wx.showToast?.({ title, icon: "none" });
      return false;
    },
    finishGameSession() {
      if (blocked && blocked !== "rechecking" && live() && session() !== "playing") gate.revoke(blocked);
    },
    async items(extra = "") {
      if (!live()) return;
      const atStart = current;
      try {
        const result = await request({ path: base + "/items" + query + extra, bearerToken: getAccessToken(),
          onTask: task => { itemsTask = task; } });
        if (atStart === current && live()) return typeof result === "string" ? JSON.parse(result) : result;
      } catch (err) {
        if (atStart !== current || !live()) return;
        const status = denial(err);
        if (!status) throw err;
        gate.revoke(status);
      }
    },
    show(error) {
      const returning = !visible;
      visible = true;
      if (entry.feature || entry.permission) {
        if (!unsubscribe) unsubscribe = entryEvents.listen((id, disconnected, accountChanged) => {
          const affected = Array.isArray(id) ? id.includes(gate.entry?.id) : !id || id === gate.entry?.id;
          if (!visible || pendingHome || (!affected && current)) return;
          if (accountChanged && combined) {
            // A second account change invalidates the first restore, even if
            // its seat check is still pending and owner is still the guest.
            if (linking) return gate.revoke("account-changed");
            if (current && owner === "" && getAccessToken() && require("./battle-links").byPage.has(key)) {
              title("你的功能盒");
              host.setData({ tplLinking: true });
              return guestGameLogin;
            }
            // An expired session already has a page-specific login/return flow.
            if (!current && !getAccessToken()) return;
            if (owner) return gate.revoke("account-changed");
          }
          if (!accountChanged && session()) {
            blocked = disconnected ? "failed" : "rechecking";
            if (!disconnected) return refresh;
            return;
          }
          gate.revoke(disconnected ? "failed" : "rechecking");
          if (!disconnected) return () => { if (visible && !pendingHome) open(); };
        }, refresh);
        if (!stopSnapshot && gate.entry?.id) stopSnapshot = onFeatureSnapshot((token, source, error) => {
          if (!visible || !current || !current()) return;
          // The invalidation removed the old policy locally. Wait for the
          // server's decision before treating a missing entry as a closure.
          if (source === "invalidated" && session()) return;
          if (source === "failed" && !error?.isNetworkError && session() === "waiting") {
            return gate.revoke(denial(error || {}) || "load-failed");
          }
          const status = source === "expired" ? "expired" : validateConfirmedEntry(token, gate.entry);
          if (status !== "visible") gate.revoke(status);
          else blocked = null;
        });
      }
      const state = session();
      if (state && error?.statusCode !== 401 && error?.code !== "unauthorized") {
        if (returning) {
          blocked = entryEvents.isOffline() ? "failed" : "rechecking";
          resume();
        } else if (error?.code === "mini_feature_restricted" || error?.code === "mini_feature_maintenance") {
          if (state === "waiting") return gate.revoke(denial(error));
          blocked = denial(error);
          wx.showToast?.({ title: messages[blocked], icon: "none" });
        }
        return refresh();
      }
      return open();
    },
    hide() {
      unsubscribe?.();
      stopSnapshot?.();
      unsubscribe = stopSnapshot = null;
      gate.hide(!host._tplDisposed && !!session());
      visible = false;
    },
    refresh,
    guestGameLogin,
  };
}
module.exports = { createRuntime, initial };
