const { getAccessToken } = require("./auth");
const { request } = require("./request");
const pages = require("./template-catalog");

// Only revision numbers travel before the decision. The layout is owned by the runtime.
const revisions = new Map();
const routes = new Map(pages.filter(p => !p.embedded).map(p => ["/" + p.route, p]));
let pending;

function placementFor(entry, options, source) {
  const stack = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  const parent = source || stack[stack.length - 2];
  const previous = parent && (parent._tplPlacement || parent.placement ||
    ["home", "discover", "profile"][parent.data && parent.data.activeTab]);
  if (entry.origins && !entry.embedded) {
    const origin = parent && parent._tplKey;
    if (options.roomId && !options.scene && !options.invite) {
      if (origin === "score.history") return "game-history";
      if (origin === "meetups.detail") return "meetups-" + previous;
      if (options.from === "resume" && parent && parent.data && parent.data.activeTab === 0) return "room-resume";
      if (options.created === "1" && ["score.mahjong", "score.general", "score.poker"].includes(origin)) {
        return pages.find(page => page.key === origin).feature;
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
  if (entry.feature && !entry.embedded && options.from !== undefined && !entry.positions.includes(options.from)) return "";
  const from = options.from || previous;
  return entry.positions.includes(from) ? from : entry.positions[0];
}

function versionQuery(key, placement) {
  const { usesSections } = require("./template-contract");
  const revision = revisions.get(key);
  return "?placement=" + encodeURIComponent(placement) + "&contract=" + (usesSections(key) ? 3 : 2) +
    (revision ? "&knownRevision=" + revision : "");
}

function requestEntry(entry, placement, token) {
  const combined = !entry.embedded && (entry.feature || entry.permission);
  const sequence = combined && entry.feature ? require("./feature-entries").beginPageFeatures() : 0;
  const base = combined ? "/miniprogram/page-entry/" : "/miniprogram/templates/";
  let task;
  const promise = request({
    path: base + entry.key + versionQuery(entry.key, placement),
    bearerToken: entry.feature || entry.login ? token : "", onTask: value => { task = value; },
  }).then(data => ({ data, sequence }), error => ({ error }));
  return { promise, abort() { task?.abort?.(); } };
}

function cancelPending() {
  if (!pending) return;
  const old = pending;
  pending = null;
  clearTimeout(old.timer);
  old.task.abort();
}

// This is a handoff for a single navigation, never a time-based access grant.
function takeEntry(entry, placement, token) {
  // An embedded panel must never consume or cancel its host's next navigation.
  if (entry.embedded) return requestEntry(entry, placement, token);
  const item = pending;
  if (item && item.key === entry.key && item.placement === placement && item.token === token) {
    const stack = typeof getCurrentPages === "function" ? getCurrentPages() : [];
    if (stack[stack.length - 2] === item.source && Date.now() - item.started < 3000) {
      clearTimeout(item.timer);
      pending = null;
      return item.task;
    }
  }
  cancelPending();
  return requestEntry(entry, placement, token);
}

function navigateTo(platform, options) {
  cancelPending();
  const [path, query = ""] = options.url.split("?");
  const entry = routes.get(path);
  const stack = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  const source = stack[stack.length - 1];
  if (!source || !entry) return platform.navigateTo(options);
  const params = Object.create(null);
  for (const part of query.split("&")) {
    const [name, value = ""] = part.split("=");
    if (!["from","roomId","created","invite","scene"].includes(name)) continue;
    try { params[name] = decodeURIComponent(value); } catch { return platform.navigateTo(options); }
  }
  // The list has its own origin convention for old links.
  const placement = entry.key === "meetups.list" ? params.from || "discover" : placementFor(entry, params, source);
  if (!entry.positions.includes(placement) && !Object.prototype.hasOwnProperty.call(entry.origins || {}, placement)) {
    return platform.navigateTo(options);
  }
  const token = getAccessToken();
  if (entry.login && !entry.feature && !token) return platform.navigateTo(options);
  const item = { source, key: entry.key, placement, token, started: Date.now(), task: requestEntry(entry, placement, token) };
  pending = item;
  const discard = () => { if (pending === item) cancelPending(); };
  item.timer = setTimeout(discard, 3000);
  item.timer?.unref?.();
  try {
    return platform.navigateTo({ ...options, fail(error) { discard(); options.fail?.(error); } });
  } catch (error) {
    discard();
    throw error;
  }
}

module.exports = { placementFor, navigateTo, takeEntry, cancelPending,
  rememberRevision(key, revision) { revisions.set(key, revision); },
};
