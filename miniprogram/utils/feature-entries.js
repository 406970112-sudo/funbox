const { getAccessToken, getStoredUser } = require("./auth");
const { request } = require("./request");
const { featureVersion, featureStorageKey } = require("./feature-version");

const STORAGE_KEY = "funbox.feature-entries.v1";
const DISCOVER_PLACEMENTS = ["home", "discover", "recent"];
const PERSONAL_DISCOVER_PLACEMENTS = [...DISCOVER_PLACEMENTS, "profile"];
const PLACEMENTS = {
  mahjong: ["home"],
  poker: ["home"],
  holdem: DISCOVER_PLACEMENTS,
  sichuan: DISCOVER_PLACEMENTS,
  sangong: DISCOVER_PLACEMENTS,
  joker: DISCOVER_PLACEMENTS,
  "three-card": DISCOVER_PLACEMENTS,
  zombie: DISCOVER_PLACEMENTS,
  fishing: DISCOVER_PLACEMENTS,
  paws: DISCOVER_PLACEMENTS,
  panda: DISCOVER_PLACEMENTS,
  hotstreet: DISCOVER_PLACEMENTS,
  gomoku: DISCOVER_PLACEMENTS,
  xiangqi: DISCOVER_PLACEMENTS,
  junqi: DISCOVER_PLACEMENTS,
  listening: DISCOVER_PLACEMENTS,
  general: ["home"],
  "room-join": ["home", "score"],
  "room-resume": ["home"],
  website: ["home"],
  "points-atelier": ["points", "profile", "three-card", "workbench"],
  "points-room": ["points", "three-card"],
  "points-extras": ["points"],
  "points-stats": ["workbench"],
  "add-guide": ["home", "points"],
  "share-rewards": ["home"],
  "game-history": ["profile"],
  feedback: ["profile"],
  "days-left": ["discover", "recent"],
  "gift-ledger": ["discover", "recent"],
  notebook: PERSONAL_DISCOVER_PLACEMENTS,
  memes: PERSONAL_DISCOVER_PLACEMENTS,
  holidays: DISCOVER_PLACEMENTS,
  party: DISCOVER_PLACEMENTS,
  meetups: DISCOVER_PLACEMENTS,
};
const AUDIENCES = ["all", "signed_in", "vip", "svip"];
const ROLES = ["", "normal", "vip", "svip", "admin"];

let policies;
let homeLayout;
let viewer;
let pending;
let confirmedToken;
let confirmedRole;
let issued = 0;
let applied = 0;
let invalidThrough = 0;
const watchers = new Set();
const snapshotListeners = new Set();

function beginPageFeatures() {
  return ++issued;
}

function onFeatureSnapshot(callback) {
  snapshotListeners.add(callback);
  return () => snapshotListeners.delete(callback);
}

function currentToken() {
  return typeof wx !== "undefined" && typeof wx.getStorageSync === "function" ? getAccessToken() : "";
}

function currentRole(token) {
  if (!token) return "";
  if (viewer && viewer.token === token) return viewer.role;
  const account = getStoredUser();
  return (account && account.role) || "normal";
}

function normalizePolicies(features) {
  const valid = {};
  if (!Array.isArray(features)) return valid;
  const seen = new Set();
  for (const feature of features) {
    if (typeof feature?.id !== "string" || !Object.prototype.hasOwnProperty.call(PLACEMENTS, feature.id)) continue;
    // Conflicting records cannot grant access, irrespective of response order.
    if (seen.has(feature.id)) {
      delete valid[feature.id];
      continue;
    }
    seen.add(feature.id);
    if (typeof feature.enabled !== "boolean" || typeof feature.maintenance !== "boolean" ||
        !AUDIENCES.includes(feature.audience) || !Array.isArray(feature.visiblePlacements)) continue;
    valid[feature.id] = {
      id: feature.id,
      enabled: feature.enabled,
      maintenance: feature.maintenance,
      audience: feature.audience,
      visiblePlacements: PLACEMENTS[feature.id].filter(placement => feature.visiblePlacements.includes(placement)),
    };
  }
  return valid;
}

function getPolicies() {
  if (policies) return policies;
  if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return {};
  try {
    policies = normalizePolicies(wx.getStorageSync(featureStorageKey(STORAGE_KEY)));
  } catch (error) {
    policies = {};
  }
  return policies;
}

// Feature lists come from both /features and the combined template response.
// Only a response started in the current generation can change the snapshot.
function publishSnapshot(token, sequence, source, error) {
  for (const callback of [...snapshotListeners]) {
    if (sequence !== applied || sequence <= invalidThrough) return;
    callback(token, source, error);
  }
  for (const watch of watchers) {
    if (sequence !== applied || sequence <= invalidThrough) return;
    if (watch.token === token && sequence >= watch.since) notify(watch, source);
  }
}

function failSnapshot(token, sequence, source = "failed", error) {
  if (sequence <= invalidThrough || sequence <= applied || token !== currentToken()) return;
  applied = sequence;
  confirmedToken = confirmedRole = undefined;
  publishSnapshot(token, sequence, source, error);
}

function acceptPageFeatures(token, payload, sequence = beginPageFeatures(), entry) {
  if (sequence <= invalidThrough || token !== currentToken()) return false;
  // 未升级的服务端只会返回原有正式版配置。
  const version = payload?.configVersion === undefined ? "release" : payload.configVersion;
  if (version !== featureVersion()) {
    failSnapshot(token, sequence);
    return false;
  }
  if (sequence > applied) {
    const next = normalizePolicies(payload && payload.features);
    const role = payload && payload.viewerRole;
    if (!Object.keys(next).length || !ROLES.includes(role) || Boolean(role) !== Boolean(token)) {
      failSnapshot(token, sequence);
      return false;
    }
    const changed = JSON.stringify(next) !== JSON.stringify(policies);
    applied = sequence;
    policies = next;
    homeLayout = payload.homeLayout;
    confirmedToken = token;
    confirmedRole = role;
    viewer = { token, role };
    if (changed) {
      try {
        const key = featureStorageKey(STORAGE_KEY, version);
        if (wx.setStorage) wx.setStorage({ key, data: Object.values(next) });
        else wx.setStorageSync(key, Object.values(next));
      } catch {
        // In-memory updates still work when storage is unavailable.
      }
    }
    publishSnapshot(token, sequence, "live");
  }
  return confirmedToken === token && (!entry?.id || validateConfirmedEntry(token, entry) === "visible");
}

function refreshPolicies(token, forCards = false) {
  if (pending && pending.token === token && pending.sequence > applied) {
    if (!forCards) pending.forCards = false;
    return pending.result;
  }
  const active = { token, sequence: beginPageFeatures(), forCards };
  pending = active;
  active.result = request({ path: "/miniprogram/features", bearerToken: token }).then(payload => {
    if (pending !== active) return "failed";
    const response = typeof payload === "string" ? JSON.parse(payload) : payload;
    return acceptPageFeatures(token, response, active.sequence) ? "live" : "failed";
  }).catch(error => {
    if (pending !== active || token !== currentToken()) return "failed";
    if (active.sequence < applied) return confirmedToken === token ? "live" : "failed";
    if (error.statusCode === 401) {
      viewer = { token, role: "" };
      failSnapshot(token, active.sequence, "expired");
      return "expired";
    }
    failSnapshot(token, active.sequence, "failed", error);
    return "failed";
  }).finally(() => {
    if (pending === active) pending = null;
  });
  return active.result;
}

function watchPolicies(update) {
  const token = currentToken();
  let active = true;
  const snapshot = getPolicies();
  update(snapshot, currentRole(token), Object.keys(snapshot).length ? "cached" : "defaults");
  refreshPolicies(token).then(source => {
    if (active && currentToken() === token) update(getPolicies(), currentRole(token), source === "expired" ? "failed" : source);
  });
  return () => { active = false; };
}

function allowsAudience(audience, role) {
  switch (audience) {
    case "signed_in": return Boolean(role) && ROLES.includes(role);
    case "vip": return role === "vip" || role === "svip";
    case "svip": return role === "svip";
    default: return true;
  }
}

function watchFeatureAccess(id, update) {
  return watchPolicies((snapshot, role, source) => {
    const policy = snapshot[id];
    const status = !policy || allowsAudience(policy.audience, role) ? "available" : "restricted";
    update(policy && policy.enabled && policy.maintenance ? "maintenance" : status, source);
  });
}

function computeEntries(placement, snapshot, role, confirmed) {
  const entries = {};
  for (const [id, supported] of Object.entries(PLACEMENTS)) {
    if (!supported.includes(placement)) continue;
    const key = id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const policy = confirmed && snapshot[id];
    if (!policy || !policy.enabled || !policy.visiblePlacements.includes(placement) || !allowsAudience(policy.audience, role)) {
      entries[key] = "hidden";
    } else {
      entries[key] = policy.maintenance ? "maintenance" : "visible";
    }
  }
  return entries;
}

function getFeatureEntriesSnapshot(placement) {
  const confirmed = confirmedToken === currentToken();
  return {
    entries: computeEntries(placement, policies, confirmedRole, confirmed),
    entryState: confirmed ? "ready" : "loading",
    ...(confirmed && placement === "home" && homeLayout ? { layout: homeLayout } : {}),
  };
}

function notify(watch, source) {
  const live = source === "live" && watch.token === confirmedToken;
  watch.confirmed = live;
  const entries = computeEntries(watch.placement, policies, confirmedRole, live);
  const state = live ? "ready" : source === "failed" || source === "expired" ? "failed" : "loading";
  const layout = live && watch.placement === "home" ? homeLayout : undefined;
  const key = JSON.stringify([state, entries, layout]);
  if (watch.last === key) return;
  watch.last = key;
  watch.update(entries, source, state, layout);
}

function watchFeatureEntries(placement, update, { useConfirmed = false, tab = false } = {}) {
  const token = currentToken();
  // Only a tab that has stayed subscribed since a live check can vouch for a
  // sibling. Leaving the root page releases every tab, including hidden ones.
  const shareTab = tab && [...watchers].some(w => w.tab && w.confirmed && w.token === token);
  const watch = { placement, update, token, tab, since: 0 };
  watchers.add(watch);
  if ((useConfirmed || shareTab) && token === confirmedToken) {
    notify(watch, "live");
  } else if (tab && require("./entry-events").isOffline()) {
    notify(watch, "failed");
  } else {
    notify(watch, policies && Object.keys(policies).length ? "cached" : "defaults");
    refreshPolicies(token, true);
    watch.since = pending.sequence;
  }
  return () => {
    watchers.delete(watch);
    // Embedded templates can share the root's check. Do not carry it through
    // a page hide even when it was also requested by a template.
    if (!watchers.size && (watch.tab || pending?.forCards)) pending = null;
  };
}

function hasActiveEntryWatchers() {
  return watchers.size > 0;
}

function discardPendingChecks({ keepNavigation = false } = {}) {
  if (!keepNavigation) invalidThrough = issued;
  pending = null;
}

function refreshActiveEntries({ layoutChanged = false } = {}) {
  if (!watchers.size) return;
  const token = currentToken();
  // A layout push can overtake a request started before the edit. Preserve
  // that request for access checks and fetch the new order once it finishes.
  if (layoutChanged && pending?.token === token && pending.sequence > applied) {
    return pending.result.then(() => refreshActiveEntries());
  }
  for (const watch of watchers) {
    if (watch.token === token) continue;
    watch.token = token;
    watch.last = undefined;
    notify(watch, "defaults");
  }
  return refreshPolicies(token, true);
}

function invalidateFeatureEntries(featureId, refresh = true) {
  discardPendingChecks();
  const token = currentToken();
  const ids = Array.isArray(featureId) ? featureId : [featureId];
  const partial = ids.length && ids.every(id => Object.prototype.hasOwnProperty.call(PLACEMENTS, id) || id === "rewarded-ad")
    && confirmedToken === token;
  if (partial) {
    for (const id of ids) delete policies[id];
  } else {
    confirmedToken = confirmedRole = undefined;
  }
  // Recompute cross-links (for example, the history link inside a game)
  // before waiting for the replacement snapshot.
  for (const callback of [...snapshotListeners]) callback(token, "invalidated");
  for (const watch of watchers) {
    const keepOthers = partial && watch.confirmed && watch.token === token;
    if (watch.token !== token) watch.last = undefined;
    watch.token = token;
    watch.since = issued + 1;
    notify(watch, keepOthers ? "live" : "defaults");
  }
  if (refresh) return refreshActiveEntries();
}

// Only an explicit audience denial can revoke a running game. A missing
// snapshot during a reconnect says nothing about the player's role.
function audienceDenied(token, id) {
  const policy = confirmedToken === token && policies?.[id];
  return !!policy && !allowsAudience(policy.audience, confirmedRole);
}

function validateConfirmedEntry(token, { id, placement, requiresLogin }) {
  if (token !== currentToken() || confirmedToken !== token) return "failed";
  const policy = policies[id];
  if (!policy || !policy.enabled || !policy.visiblePlacements.includes(placement)) return "hidden";
  // A closed private link must not send a guest through sign-in first.
  if (requiresLogin && !confirmedRole) return policy.maintenance ? "maintenance" : "login";
  if (!allowsAudience(policy.audience, confirmedRole)) return "hidden";
  return policy.maintenance ? "maintenance" : "visible";
}

async function resolveTemplateEntry(id, placement, requiresLogin) {
  const token = currentToken();
  const source = await refreshPolicies(token);
  if (source !== "live") return source;
  return validateConfirmedEntry(token, { id, placement, requiresLogin });
}

function canOpenFeatureEntry(status) {
  if (status === "maintenance") {
    wx.showToast({ title: "该功能维护中，请稍后再试", icon: "none" });
  }
  return status === "visible";
}

module.exports = {
  getFeatureEntriesSnapshot, watchFeatureEntries, watchFeatureAccess, canOpenFeatureEntry, resolveTemplateEntry,
  beginPageFeatures, acceptPageFeatures, hasActiveEntryWatchers, refreshActiveEntries, invalidateFeatureEntries, discardPendingChecks,
  onFeatureSnapshot, validateConfirmedEntry, audienceDenied,
};
