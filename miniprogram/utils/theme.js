const { request } = require("./request");
const { getInteractionPreferences } = require("./ui-motion");
const { ACCESS_TOKEN_STORAGE_KEY } = require("../config/index");
const { FESTIVALS, getFestival } = require("./festivals");
const { ROLE_THEMES, NARUTO_THEMES, SEA_THEMES, JUJUTSU_THEMES, getRoleTheme } = require("./role-themes");
const { LULU_THEMES, getLuluTheme } = require("./lulu-themes");
const { normalizedThemeItems } = require("./theme-catalog");

const USER_THEME_KEY = "funboxThemePreferenceV1";
const SERVER_THEME_KEY = "funboxServerDefaultThemeV1";

const USER_CHOICES = ["auto", "default", "winter"];
const NARUTO_CHOICES = NARUTO_THEMES.map(item => item.id);
const SEA_CHOICES = SEA_THEMES.map(item => item.id);
const LULU_CHOICES = LULU_THEMES.map(item => item.id);
const JUJUTSU_CHOICES = JUJUTSU_THEMES.map(item => item.id);
const FREE_PERSONAL_CHOICES = [...NARUTO_CHOICES, ...SEA_CHOICES, ...LULU_CHOICES, ...JUJUTSU_CHOICES];
const allRoles = [...JUJUTSU_THEMES, ...ROLE_THEMES, ...NARUTO_THEMES, ...SEA_THEMES];
const THEMES = ["default", "winter", "new-year", ...FESTIVALS.map(item => item.id)];
const ADMIN_CHOICES = ["auto", ...THEMES, ...ROLE_THEMES.map(item => item.id)];
const THEME_LABELS = {
  default: "默认晴日",
  winter: "冬日初雪",
  "new-year": "喜羊迎春",
};
for (const item of FESTIVALS) THEME_LABELS[item.id] = item.title + " · " + item.name;
for (const item of allRoles) THEME_LABELS[item.id] = item.name + " · " + item.sub;
for (const item of LULU_THEMES) THEME_LABELS[item.id] = item.name;
const CHOICE_LABELS = {
  auto: "跟随系统",
  ...THEME_LABELS,
};
const THEME_CHOICE_META = {
  auto: { sub: "自动同步", ariaLabel: "跟随系统默认主题" },
  default: { sub: "清爽经典", ariaLabel: "切换为默认晴日主题" },
  "new-year": { sub: "新年烟花", ariaLabel: "切换为喜羊迎春新年主题" },
  winter: { sub: "冰蓝飘雪", ariaLabel: "切换为冬日初雪主题" },
};

function buildThemeChoices(ids) {
  return ids.map(id => {
    const luluTheme = getLuluTheme(id);
    if (luluTheme) return {
      id, name: luluTheme.name, sub: luluTheme.sub, src: luluTheme.cover, background: luluTheme.base,
      luluTheme, icon: luluTheme.icon, ariaLabel: "切换为" + luluTheme.name + "主题",
    };
    const role = getRoleTheme(id);
    if (role) return {
      id, name: role.name, sub: role.sub, src: role.src, background: role.base,
      ...(role.naruto ? { naruto: true, category: role.category, profile: role.profile } : {}),
      isRole: true, sea: !!role.sea, jujutsu: !!role.jujutsu, heading: role.heading, icon: role.icon, ariaLabel: "切换为" + THEME_LABELS[id],
    };
    const festival = getFestival(id);
    return festival ? {
      id, name: festival.title, sub: festival.name, src: festival.src,
      background: `linear-gradient(150deg, ${festival.colors[0]}, ${festival.colors[8]})`,
      ariaLabel: `切换为${festival.title}${festival.name}主题`,
    } : { id, name: CHOICE_LABELS[id], ...THEME_CHOICE_META[id] };
  });
}

const NAV_BAR_COLORS = {
  "new-year": { frontColor: "#ffffff", backgroundColor: "#c62219", bottom: "#fff7ec" },
  default: { frontColor: "#000000", backgroundColor: "#f5f7fa" },
  winter: { frontColor: "#000000", backgroundColor: "#d7e7fb" },
};

for (const { id, colors, light } of FESTIVALS) {
  NAV_BAR_COLORS[id] = { frontColor: light ? "#000000" : "#ffffff", backgroundColor: colors[0], bottom: colors[5] };
}

for (const role of allRoles) {
  NAV_BAR_COLORS[role.id] = {
    frontColor: role.light ? "#000000" : "#ffffff",
    backgroundColor: role.base, bottom: role.base,
  };
}

for (const { id, light, base, paper } of LULU_THEMES) {
  NAV_BAR_COLORS[id] = { frontColor: light ? "#000000" : "#ffffff", backgroundColor: base, bottom: paper };
}

let serverCache;
let sessionToken = "";
let adminId = "";
let ownerId = "";
let owned = [];
let catalogRevision = 0;
let listings = new Map();
let trial;
const TRIAL_MS = 60 * 1000;

// Only the display changes. The saved choice (including "auto") and grants
// remain authoritative when the timer ends or the process restarts.
function clearTrial() {
  if (trial) clearTimeout(trial.timer);
  trial = null;
}

function checkThemeTrial() {
  if (!trial) return;
  const sameSession = trial.token === currentToken();
  const remaining = trial.until - Date.now();
  if (sameSession && remaining > 0) {
    clearTimeout(trial.timer);
    trial.timer = setTimeout(checkThemeTrial, remaining);
    return;
  }
  clearTrial();
  notifyListeners();
  if (sameSession && wx.showToast) wx.showToast({ title: "试用结束，已恢复原主题", icon: "none" });
}

function endThemeTrial() {
  if (!trial) return false;
  const active = trial.token === currentToken() && trial.until > Date.now();
  clearTrial();
  notifyListeners();
  if (active && wx.showToast) wx.showToast({ title: "已恢复原主题", icon: "none" });
  return active;
}

// Only visible pages tick. The trial itself still expires independently while hidden.
function watchTrialSeconds(until, callback) {
  let timer;
  function tick() {
    const remaining = Math.max(0, until - Date.now());
    if (remaining) timer = setTimeout(tick, remaining % 1000 || 1000);
    callback(Math.ceil(remaining / 1000));
  }
  tick();
  return () => {
    if (timer != null) clearTimeout(timer);
  };
}

function startThemeTrial(id) {
  const token = currentToken();
  if (sessionToken !== token) resetThemeAccess();
  if (!ADMIN_CHOICES.includes(id) || getThemeChoices().includes(id) || listings.get(id)?.enabled === false) return false;
  if (trial && trial.id === id && trial.until > Date.now()) return false;
  clearTrial();
  trial = { id, token, until: Date.now() + TRIAL_MS };
  checkThemeTrial();
  notifyListeners();
  return true;
}

function clearAccess() {
  adminId = "";
  ownerId = "";
  owned = [];
}
function accessKey() {
  return [catalogRevision, adminId, ownerId, ...owned].join("|");
}

function getThemeListing(id) {
  return listings.get(id);
}

// The store, appearance picker and admin publication can arrive in either
// order. Never let an older response reinstate a stale offer or trial.
function syncThemeCatalog(catalog, notify = true) {
  if (!Number.isInteger(catalog?.revision) || catalog.revision <= catalogRevision || !Array.isArray(catalog.items)) return;
  listings = new Map(normalizedThemeItems(catalog).map(item => [item.id, item]));
  catalogRevision = catalog.revision;
  if (trial && listings.get(trial.id)?.enabled === false) clearTrial();
  if (notify) notifyListeners();
}

function currentToken() {
  try {
    return wx.getStorageSync(ACCESS_TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

// The grant only lives in memory and belongs to the token that requested it.
// A device-shared or legacy preference cannot confer administrator privileges.
function canChooseFestivals() {
  return Boolean(adminId && sessionToken && currentToken() === sessionToken);
}

function getOwnedThemeIds() {
  return ownerId && sessionToken && sessionToken === currentToken() ? owned.slice() : [];
}

function getThemeChoices() {
  if (canChooseFestivals()) return [...ADMIN_CHOICES, ...FREE_PERSONAL_CHOICES];
  return [...USER_CHOICES, ...FREE_PERSONAL_CHOICES, ...getOwnedThemeIds()];
}

function preferenceKey() {
  const id = adminId || ownerId;
  return id && sessionToken && sessionToken === currentToken() ? USER_THEME_KEY + ":" + id : USER_THEME_KEY;
}

let inflightRefresh;
let lastRefreshedAt = 0;
const listeners = new Set();
const THEME_REFRESH_TTL_MS = 30 * 1000;

function normalizeTheme(value) {
  return THEMES.includes(value) ? value : "default";
}

// Local themes can style the native bar, but never become server defaults.
function navigationTheme(value) {
  return getRoleTheme(value) || getLuluTheme(value) ? value : normalizeTheme(value);
}

function normalizeUserChoice(value) {
  return getThemeChoices().includes(value) ? value : "auto";
}

function normalizeServerTheme(input) {
  if (!input || typeof input !== "object") {
    return { defaultTheme: "default", revision: 0 };
  }
  const revision = Number.isInteger(input.revision) && input.revision >= 0 ? input.revision : 0;
  return {
    defaultTheme: normalizeTheme(input.defaultTheme),
    revision,
  };
}

function getUserThemeChoice() {
  if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return "auto";
  try {
    const key = preferenceKey();
    const saved = wx.getStorageSync(key);
    return normalizeUserChoice(saved || (key !== USER_THEME_KEY && wx.getStorageSync(USER_THEME_KEY)));
  } catch {
    return "auto";
  }
}

function setUserThemeChoice(choice) {
  const current = getUserThemeChoice();
  if (!getThemeChoices().includes(choice)) return current;
  const next = choice;
  if (typeof wx === "undefined" || typeof wx.setStorageSync !== "function") {
    return current;
  }
  try {
    wx.setStorageSync(preferenceKey(), next);
    clearTrial();
    notifyListeners();
    return next;
  } catch {
    if (typeof wx.showToast === "function") {
      wx.showToast({ title: "主题偏好未保存，请稍后重试", icon: "none" });
    }
    return current;
  }
}

function getServerTheme() {
  if (serverCache) return serverCache;
  if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") {
    return { defaultTheme: "default", revision: 0 };
  }
  try {
    serverCache = normalizeServerTheme(wx.getStorageSync(SERVER_THEME_KEY));
  } catch {
    serverCache = { defaultTheme: "default", revision: 0 };
  }
  return serverCache;
}

function setServerThemeCache(theme) {
  const next = normalizeServerTheme(theme);
  const prev = serverCache;
  serverCache = next;
  if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
    try {
      wx.setStorageSync(SERVER_THEME_KEY, next);
    } catch {
      // Keep in-memory cache when storage is unavailable.
    }
  }
  if (!prev || prev.defaultTheme !== next.defaultTheme || prev.revision !== next.revision) {
    notifyListeners();
  }
  return next;
}

// Called immediately when login credentials change, including a 401 handled
// in a panel that stays mounted while switching tabs.
function resetThemeAccess() {
  const hadGrant = Boolean(adminId || ownerId || trial);
  clearTrial();
  clearAccess();
  sessionToken = currentToken();
  inflightRefresh = null;
  lastRefreshedAt = 0;
  if (hadGrant) notifyListeners();
}

function refreshServerTheme(options = {}) {
  const { minIntervalMs = 0 } = options;
  if (typeof wx === "undefined" || typeof wx.request !== "function") {
    return Promise.resolve(getServerTheme());
  }
  const token = currentToken();
  if (sessionToken !== token) resetThemeAccess();
  if (inflightRefresh) return inflightRefresh;
  if (minIntervalMs > 0 && lastRefreshedAt > 0 && (Date.now() - lastRefreshedAt) < minIntervalMs) {
    return Promise.resolve(getServerTheme());
  }
  const path = "/miniprogram/theme";
  const active = () => inflightRefresh === pending && token === currentToken();
  let authenticated = Boolean(token);
  const pending = request({ path, bearerToken: token })
    .catch(error => {
      if (!token || error.statusCode !== 401 || !active()) throw error;
      // An expired login must not prevent the public default from loading.
      if (adminId || ownerId || trial) {
        clearTrial();
        clearAccess();
        notifyListeners();
      }
      authenticated = false;
      return request({ path });
    })
    .then(payload => {
      if (!active()) return getServerTheme();
      const response = typeof payload === "string" ? JSON.parse(payload) : payload;
      const incoming = response && response.theme ? response.theme : response;
      const previous = accessKey();
      const valid = incoming && THEMES.includes(incoming.defaultTheme);
      adminId = authenticated && valid && typeof response.festivalAdminId === "string"
        ? response.festivalAdminId : "";
      ownerId = authenticated && valid && typeof response.themeUserId === "string" ? response.themeUserId : "";
      owned = ownerId && Array.isArray(response.ownedThemeIds)
        ? ADMIN_CHOICES.filter(id => !USER_CHOICES.includes(id) && response.ownedThemeIds.includes(id)) : [];
      const before = getServerTheme();
      if (valid) {
        syncThemeCatalog(response.themeCatalog, false);
        lastRefreshedAt = Date.now();
        if (incoming.revision >= before.revision || !before.revision) setServerThemeCache(incoming);
      }
      const after = getServerTheme();
      if (previous !== accessKey() && before.defaultTheme === after.defaultTheme && before.revision === after.revision) {
        notifyListeners();
      }
      return after;
    })
    .catch(() => {
      if (active() && (adminId || ownerId)) {
        clearAccess();
        lastRefreshedAt = 0;
        notifyListeners();
      }
      return getServerTheme();
    })
    .finally(() => {
      if (inflightRefresh === pending) inflightRefresh = null;
    });
  inflightRefresh = pending;
  return pending;
}

function resolveTheme(userChoice = getUserThemeChoice(), serverTheme = getServerTheme()) {
  return describeTheme(normalizeUserChoice(userChoice), serverTheme);
}

// Build a local visual snapshot without granting access or starting a trial.
function getThemePreview(id) {
  const available = ADMIN_CHOICES.includes(id) || FREE_PERSONAL_CHOICES.includes(id);
  return describeTheme(available ? id : "auto", getServerTheme());
}

function describeTheme(normalizedChoice, serverTheme, activeTrial) {
  const trialId = activeTrial?.id || "";
  const normalizedServer = normalizeServerTheme(serverTheme);
  const serverDefault = normalizedServer.defaultTheme;
  const effectiveTheme = trialId || (normalizedChoice === "auto" ? serverDefault : normalizedChoice);
  const isWinter = effectiveTheme === "winter";
  const roleTheme = getRoleTheme(effectiveTheme) || null;
  const luluTheme = getLuluTheme(effectiveTheme) || null;
  const festival = getFestival(effectiveTheme);
  const themeLabel = THEME_LABELS[effectiveTheme];
  const serverLabel = THEME_LABELS[serverDefault];
  const summaryLabel = normalizedChoice === "auto"
    ? `跟随系统（${serverLabel}）`
    : THEME_LABELS[normalizedChoice];

  return {
    userChoice: normalizedChoice,
    trialId,
    trialUntil: activeTrial?.until || 0,
    canChooseFestivals: canChooseFestivals(),
    roleTheme,
    luluTheme,
    accentColor: luluTheme ? luluTheme.accent : roleTheme ? roleTheme.accent : festival ? festival.colors[2] : effectiveTheme === "new-year" ? "#cc3025" : "#2d5bff",
    festivalId: festival ? festival.id : "",
    festivalStyle: festival ? festival.style : "",
    serverDefault,
    serverRevision: normalizedServer.revision,
    effectiveTheme,
    isWinter,
    themeClass: effectiveTheme === "default" ? "" : `theme-${effectiveTheme}`,
    themeLabel,
    serverLabel,
    choiceLabel: CHOICE_LABELS[normalizedChoice],
    summaryLabel: trialId ? themeLabel + "（试用中）" : summaryLabel,
  };
}

function getThemeState() {
  const activeTrial = trial && trial.token === currentToken() && trial.until > Date.now() ? trial : null;
  return describeTheme(getUserThemeChoice(), getServerTheme(), activeTrial);
}

function notifyListeners() {
  const state = getThemeState();
  for (const listener of Array.from(listeners)) {
    try {
      listener(state);
    } catch {
      // Isolate listener errors so one page cannot block others.
    }
  }
}

function watchTheme(listener, options = {}) {
  const { refresh = true, minIntervalMs = 0 } = options;
  let active = true;
  const wrapped = (state) => {
    if (active) listener(state);
  };
  listeners.add(wrapped);
  wrapped(getThemeState());
  if (refresh) {
    refreshServerTheme({ minIntervalMs });
  }
  return () => {
    active = false;
    listeners.delete(wrapped);
  };
}

function applyNavigationBarTheme(effectiveTheme = getThemeState().effectiveTheme, options = {}) {
  if (typeof wx === "undefined") return;
  const { animate = false } = options;
  const theme = navigationTheme(effectiveTheme);
  const colors = NAV_BAR_COLORS[theme] || NAV_BAR_COLORS.default;
  if (typeof wx.setNavigationBarColor === "function") {
    try {
      const payload = {
        frontColor: colors.frontColor,
        backgroundColor: colors.backgroundColor,
      };
      if (animate) {
        payload.animation = { duration: 220, timingFunc: "easeInOut" };
      }
      wx.setNavigationBarColor(payload);
    } catch {
      // Ignore in runtimes that restrict navigation bar styling.
    }
  }
  if (typeof wx.setBackgroundColor === "function") {
    try {
      wx.setBackgroundColor({
        backgroundColor: colors.backgroundColor,
        backgroundColorTop: colors.backgroundColor,
        backgroundColorBottom: colors.bottom || (theme === "winter" ? "#dfebfa" : "#f5f7fa"),
      });
    } catch {
      // Ignore unsupported runtime environments.
    }
  }
}

function syncPageTabBar(page, selectedIndex, state = getThemeState()) {
  if (!page || typeof page.getTabBar !== "function") return;
  const tabBar = page.getTabBar();
  if (!tabBar) return;
  const patch = {
    isWinter: state.isWinter,
    themeClass: state.themeClass,
  };
  if (typeof selectedIndex === "number") patch.selected = selectedIndex;
  if (typeof tabBar.syncState === "function") {
    tabBar.syncState(patch);
  } else if (typeof tabBar.setData === "function") {
    tabBar.setData(patch);
  }
}

function getInitialPageThemeData() {
  const state = getThemeState();
  const prefs = getInteractionPreferences();
  return {
    themeClass: state.themeClass,
    accentColor: state.accentColor,
    roleTheme: state.roleTheme,
    luluTheme: state.luluTheme,
    festivalId: state.festivalId,
    festivalStyle: state.festivalStyle,
    isWinter: state.isWinter,
    themeLabel: state.themeLabel,
    themeSummaryLabel: state.summaryLabel,
    snowMotion: prefs.motion,
  };
}

function applyThemeToPageData(page, state, prefs = getInteractionPreferences()) {
  if (!page || typeof page.setData !== "function") return;
  const next = {
    themeClass: state.themeClass,
    accentColor: state.accentColor,
    roleTheme: state.roleTheme,
    luluTheme: state.luluTheme,
    festivalId: state.festivalId,
    festivalStyle: state.festivalStyle,
    isWinter: state.isWinter,
    themeLabel: state.themeLabel,
    themeSummaryLabel: state.summaryLabel,
    snowMotion: prefs.motion,
  };
  const current = page.data || {};
  const patch = {};
  for (const [key, value] of Object.entries(next)) {
    if (current[key] !== value) patch[key] = value;
  }
  if (Object.keys(patch).length) page.setData(patch);
}

function syncPageNavTheme(page, effectiveTheme, options = {}) {
  const theme = navigationTheme(effectiveTheme);
  if (page && page._appliedNavTheme === theme) return false;
  applyNavigationBarTheme(theme, options);
  if (page) page._appliedNavTheme = theme;
  return true;
}

function bindPageTheme(page, options = {}) {
  const { tabIndex, syncNav = true, refresh = true, onChange, persistent = false } = options;
  let initialized = false;
  if (page) page._themeVisible = true;
  const stop = watchTheme((state) => {
    const prefs = getInteractionPreferences();
    applyThemeToPageData(page, state, prefs);
    const isVisible = !page || page._themeVisible !== false;
    if (syncNav && isVisible) {
      syncPageNavTheme(page, state.effectiveTheme, { animate: initialized });
    }
    initialized = true;
    if (typeof tabIndex === "number") syncPageTabBar(page, tabIndex, state);
    if (typeof onChange === "function") onChange(state);
  }, { refresh, minIntervalMs: persistent ? THEME_REFRESH_TTL_MS : 0 });

  if (!persistent) return stop;

  return {
    show() {
      if (page) page._themeVisible = true;
      const state = getThemeState();
      applyThemeToPageData(page, state, getInteractionPreferences());
      if (syncNav) syncPageNavTheme(page, state.effectiveTheme, { animate: false });
      if (typeof tabIndex === "number") syncPageTabBar(page, tabIndex, state);
      if (typeof onChange === "function") onChange(state);
      if (refresh) refreshServerTheme({ minIntervalMs: THEME_REFRESH_TTL_MS });
    },
    hide() {
      if (page) page._themeVisible = false;
    },
    stop() {
      if (page) page._themeVisible = false;
      stop();
    },
  };
}

function resetThemeMemoryForTest() {
  clearTrial();
  clearAccess();
  listings = new Map();
  catalogRevision = 0;
  sessionToken = "";
  serverCache = undefined;
  inflightRefresh = null;
  lastRefreshedAt = 0;
  listeners.clear();
}

module.exports = {
  USER_THEME_KEY,
  SERVER_THEME_KEY,
  THEMES,
  USER_CHOICES,
  NARUTO_CHOICES,
  SEA_CHOICES,
  LULU_CHOICES,
  JUJUTSU_CHOICES,
  FREE_PERSONAL_CHOICES,
  getOwnedThemeIds,
  getThemeListing,
  syncThemeCatalog,
  getThemeChoices,
  buildThemeChoices,
  THEME_LABELS,
  CHOICE_LABELS,
  getUserThemeChoice,
  startThemeTrial,
  endThemeTrial,
  watchTrialSeconds,
  checkThemeTrial,
  setUserThemeChoice,
  getServerTheme,
  setServerThemeCache,
  refreshServerTheme,
  normalizeTheme,
  resolveTheme,
  getThemePreview,
  getThemeState,
  getInitialPageThemeData,
  watchTheme,
  applyNavigationBarTheme,
  syncPageNavTheme,
  syncPageTabBar,
  bindPageTheme,
  resetThemeAccess,
  resetThemeMemoryForTest,
};
