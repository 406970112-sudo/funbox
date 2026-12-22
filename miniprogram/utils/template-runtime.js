const { request } = require("./request");
const { getAccessToken } = require("./auth");
const { createTemplatePage } = require("./template-page");
const { returnToTab } = require("./tab-navigation");
const { defaults, validate, catalog, usesSections } = require("./template-contract");
const sha256 = require("../libs/js-sha256/sha256.min");

// Only verified, non-personal layouts. Never read this until the live gate passes.
const cache = new Map();
const messages = {
  checking: "正在确认入口…", hidden: "该入口暂未开放", maintenance: "功能维护中，请稍后再试",
  expired: "请重新登录", failed: "暂时无法确认入口状态", "load-failed": "页面暂时无法加载",
  "navigation-failed": "暂时无法返回首页",
};
const initial = { layout: [], cover: "", templateReady: false, templateMessage: messages.checking };

function decode(key, body, saved) {
  if (!body || body.pageKey !== key || !Number.isSafeInteger(body.revision) || body.revision < 1) throw Error("revision");
  if (body.unchanged && saved && saved.revision === body.revision && body.contract === saved.contract) return saved;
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

function createRuntime(host, key, placement, { reset, load, expired, onClear }) {
  const sections = usesSections(key);
  const entry = catalog[key];
  const base = "/miniprogram/templates/" + key;
  const query = "?placement=" + encodeURIComponent(placement);
  let current, timer, itemsTask, pendingHome;
  const live = () => !!current && current() && (sections ? host.data.tplReady : host.data.templateReady);
  function clear(status) {
    current = null;
    if (itemsTask && itemsTask.abort) itemsTask.abort();
    itemsTask = null;
    // Room links can require a signed-in origin without having a login flow of their own.
    const goHome = !entry.embedded && entry.feature && (status === "hidden" || (status === "login" && !entry.login));
    if (goHome && pendingHome) return;
    pendingHome = null;
    const message = goHome || (entry.embedded && status !== "maintenance") ? "" : messages[status] || "";
    if (sections) onClear(status, message);
    else host.setData({ ...initial, ...reset(), templateMessage: message });
    if (goHome) {
      clearInterval(timer);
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
    if (err.statusCode === 401) return "expired";
    if (err.code === "mini_feature_maintenance") return "maintenance";
    if (err.statusCode === 403 || err.statusCode === 404) return "hidden";
    return "";
  }
  const gate = createTemplatePage({
    pageKey: key, placement, clear,
    fetchTemplate(_, stillCurrent) {
      const saved = cache.get(key);
      const path = base + query + "&contract=" + (sections ? 3 : 2) + (saved ? "&knownRevision=" + saved.revision : "");
      let task;
      const bearerToken = entry.feature || entry.login ? getAccessToken() : "";
      const promise = request({ path, bearerToken, onTask: value => { task = value; } })
        .then(body => {
          if (!stillCurrent()) return;
          const result = decode(key, typeof body === "string" ? JSON.parse(body) : body, saved);
          cache.set(key, result);
          return { ...result, stillCurrent };
        }).catch(err => {
          const status = denial(err);
          if (status && !(err.statusCode === 404 && !entry.feature)) return { status };
          if (entry.feature && err.statusCode && err.statusCode !== 426) throw err;
          // No cached or remote layout on a corrupt/missing response.
          return { spec: defaults[key], cover: "", stillCurrent };
        });
      return { promise, abort() { if (task && task.abort) task.abort(); } };
    },
    render(result) {
      if (result.status) return gate.revoke(result.status);
      current = result.stillCurrent;
      if (sections) return load(result);
      host.setData({ templateReady: true, templateMessage: "", cover: result.cover,
        layout: result.spec.blocks.map((block, i) => ({ ...block, slot: i })) });
      return load();
    },
  });
  return {
    live,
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
    show() {
      clearInterval(timer);
      timer = setInterval(gate.refresh, 30000);
      if (timer && timer.unref) timer.unref();
      return gate.show();
    },
    hide() { clearInterval(timer); gate.hide(); },
    refresh: gate.refresh,
    guestGameLogin: gate.guestGameLogin,
  };
}
module.exports = { createRuntime, initial };
