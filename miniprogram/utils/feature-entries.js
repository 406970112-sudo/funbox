const { getAccessToken, getStoredUser } = require("./auth");
const { request } = require("./request");

const STORAGE_KEY = "funbox.feature-entries.v1";
const DISCOVER_PLACEMENTS = ["home", "discover", "recent"];
const PERSONAL_DISCOVER_PLACEMENTS = [...DISCOVER_PLACEMENTS, "profile"];
const PLACEMENTS = {
  mahjong: ["home"],
  poker: ["home"],
  holdem: DISCOVER_PLACEMENTS,
  "three-card": DISCOVER_PLACEMENTS,
  zombie: DISCOVER_PLACEMENTS,
  gomoku: DISCOVER_PLACEMENTS,
  xiangqi: DISCOVER_PLACEMENTS,
  general: ["home"],
  "room-join": ["home", "score"],
  "room-resume": ["home"],
  website: ["home"],
  "add-guide": ["home", "points"],
  "share-rewards": ["home"],
  "game-history": ["profile"],
  feedback: ["profile"],
  "gift-ledger": ["discover", "recent"],
  notebook: PERSONAL_DISCOVER_PLACEMENTS,
  memes: PERSONAL_DISCOVER_PLACEMENTS,
  holidays: DISCOVER_PLACEMENTS,
  meetups: DISCOVER_PLACEMENTS,
};
const AUDIENCES = ["all", "signed_in", "vip", "svip"];
const ROLES = ["", "normal", "vip", "svip", "admin"];

let policies;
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
    policies = normalizePolicies(wx.getStorageSync(STORAGE_KEY));
  } catch (error) {
    policies = {};
  }
  return policies;
}

// Feature lists come from both /features and the combined template response.
// Only a response started in the current generation can change the snapshot.
function publishSnapshot(token, sequence, source) {
  for (const callback of [...snapshotListeners]) {
    if (sequence !== applied || sequence <= invalidThrough) return;
    callback(token, source);
  }
  for (const watch of watchers) {
    if (sequence !== applied || sequence <= invalidThrough) return;
    if (watch.token === token && sequence >= watch.since) notify(watch, source);
  }
}

function failSnapshot(token, sequence, source = "failed") {
  if (sequence <= invalidThrough || sequence <= applied || token !== currentToken()) return;
  applied = sequence;
  confirmedToken = confirmedRole = undefined;
  publishSnapshot(token, sequence, source);
}

function acceptPageFeatures(token, payload, sequence = beginPageFeatures(), entry) {
  if (sequence <= invalidThrough || token !== currentToken()) return false;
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
    confirmedToken = token;
    confirmedRole = role;
    viewer = { token, role };
    if (changed) {
      try {
        if (wx.setStorage) wx.setStorage({ key: STORAGE_KEY, data: Object.values(next) });
        else wx.setStorageSync(STORAGE_KEY, Object.values(next));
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
    failSnapshot(token, active.sequence);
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
  };
}

function notify(watch, source) {
  const live = source === "live" && watch.token === confirmedToken;
  watch.confirmed = live;
  const entries = computeEntries(watch.placement, policies, confirmedRole, live);
  const state = live ? "ready" : source === "failed" || source === "expired" ? "failed" : "loading";
  const key = state + JSON.stringify(entries);
  if (watch.last === key) return;
  watch.last = key;
  watch.update(entries, source, state);
}

function watchFeatureEntries(placement, update, { useConfirmed = false } = {}) {
  const token = currentToken();
  const watch = { placement, update, token, since: 0 };
  watchers.add(watch);
  // Only child controls mounting immediately after a live page authorization
  // may use that result. A newly shown tab always starts with hidden entries.
  if (useConfirmed && token === confirmedToken) {
    notify(watch, "live");
  } else {
    notify(watch, policies && Object.keys(policies).length ? "cached" : "defaults");
    refreshPolicies(token, true);
    watch.since = pending.sequence;
  }
  return () => {
    watchers.delete(watch);
    if (!watchers.size && pending?.forCards) pending = null;
  };
}

function hasActiveEntryWatchers() {
  return watchers.size > 0;
}

function refreshActiveEntries() {
  if (!watchers.size) return;
  const token = currentToken();
  for (const watch of watchers) {
    if (watch.token === token) continue;
    watch.token = token;
    notify(watch, "defaults");
  }
  return refreshPolicies(token, true);
}

function invalidateFeatureEntries(featureId, refresh = true) {
  invalidThrough = issued;
  pending = null;
  const token = currentToken();
  const partial = featureId && Object.prototype.hasOwnProperty.call(PLACEMENTS, featureId) && confirmedToken === token;
  if (partial) {
    delete policies[featureId];
  } else {
    confirmedToken = confirmedRole = undefined;
  }
  // Recompute cross-links (for example, the history link inside a game)
  // before waiting for the replacement snapshot.
  for (const callback of [...snapshotListeners]) callback(token);
  for (const watch of watchers) {
    const keepOthers = partial && watch.confirmed && watch.token === token;
    watch.token = token;
    watch.since = issued + 1;
    notify(watch, keepOthers ? "live" : "defaults");
  }
  if (refresh) return refreshActiveEntries();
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
  beginPageFeatures, acceptPageFeatures, hasActiveEntryWatchers, refreshActiveEntries, invalidateFeatureEntries,
  onFeatureSnapshot, validateConfirmedEntry,
};
