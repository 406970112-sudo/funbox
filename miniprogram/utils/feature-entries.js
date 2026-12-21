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
  for (const feature of features) {
    if (!feature || !Object.prototype.hasOwnProperty.call(PLACEMENTS, feature.id) ||
        typeof feature.enabled !== "boolean" || typeof feature.maintenance !== "boolean" ||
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

function refreshPolicies(token) {
  if (typeof wx === "undefined" || typeof wx.request !== "function") return Promise.resolve("failed");
  if (pending && pending.token === token) return pending.result;
  const active = { token };
  pending = active;
  active.result = request({ path: "/miniprogram/features", bearerToken: token }).then(payload => {
    if (pending !== active || currentToken() !== token) return "failed";
    const response = typeof payload === "string" ? JSON.parse(payload) : payload;
    const next = normalizePolicies(response && response.features);
    if (!Object.keys(next).length) throw new Error("Invalid feature settings");
    policies = next;
    confirmedToken = token;
    confirmedRole = ROLES.includes(response.viewerRole) ? response.viewerRole : undefined;
    if (ROLES.includes(response.viewerRole)) viewer = { token, role: response.viewerRole };
    try {
      wx.setStorageSync(STORAGE_KEY, Object.values(policies));
    } catch (error) {
      // In-memory updates still work when storage is unavailable.
    }
    return "live";
  }).catch(error => {
    if (pending === active && currentToken() === token) {
      confirmedToken = undefined;
      if (error.statusCode === 401) {
        viewer = { token, role: "" };
        return "expired";
      }
    }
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
  const token = currentToken();
  const confirmed = confirmedToken === token;
  const snapshot = getPolicies();
  return {
    entries: computeEntries(placement, snapshot, currentRole(token), confirmed),
    entryState: confirmed ? "ready" : "loading",
  };
}

function watchFeatureEntries(placement, update) {
  return watchPolicies((snapshot, role, source) => {
    const confirmed = confirmedToken === currentToken();
    const entries = computeEntries(placement, snapshot, role, confirmed);
    // Identical hidden entries can mean loading, an empty policy or a failed refresh.
    update(entries, source, source === "failed" ? "failed" : confirmed ? "ready" : "loading");
  });
}

// Template pages must wait for a fresh server decision. A cached role, an old
// "ready" snapshot or the legacy shared-link access rule cannot authorize a load.
async function resolveTemplateEntry(id, placement, requiresLogin) {
  const token = currentToken();
  const source = await refreshPolicies(token);
  if (source === "expired") return "expired";
  if (source !== "live" || token !== currentToken() || confirmedToken !== token ||
      confirmedRole === undefined || Boolean(token) !== Boolean(confirmedRole)) return "failed";
  // A closed private link must not send a guest through sign-in first.
  if (requiresLogin && !confirmedRole) {
    const policy = policies[id];
    if (!policy || !policy.enabled || !policy.visiblePlacements.includes(placement)) return "hidden";
    return policy.maintenance ? "maintenance" : "login";
  }
  const entries = computeEntries(placement, policies, confirmedRole, true);
  if (!Object.prototype.hasOwnProperty.call(PLACEMENTS, id)) return "hidden";
  return entries[id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] || "hidden";
}

function canOpenFeatureEntry(status) {
  if (status === "maintenance") {
    wx.showToast({ title: "该功能维护中，请稍后再试", icon: "none" });
  }
  return status !== "hidden" && status !== "maintenance";
}

module.exports = { getFeatureEntriesSnapshot, watchFeatureEntries, watchFeatureAccess, canOpenFeatureEntry, resolveTemplateEntry };
