const { request } = require("./request");
const { getInteractionPreferences } = require("./ui-motion");

const USER_THEME_KEY = "funboxThemePreferenceV1";
const SERVER_THEME_KEY = "funboxServerDefaultThemeV1";

const THEMES = ["default", "winter", "new-year"];
const USER_CHOICES = ["auto", ...THEMES];
const THEME_LABELS = {
  default: "默认晴日",
  winter: "冬日初雪",
  "new-year": "喜羊迎春",
};
const CHOICE_LABELS = {
  auto: "跟随系统",
  ...THEME_LABELS,
};
const NAV_BAR_COLORS = {
  "new-year": { frontColor: "#ffffff", backgroundColor: "#c62219", bottom: "#fff7ec" },
  default: { frontColor: "#000000", backgroundColor: "#f5f7fa" },
  winter: { frontColor: "#000000", backgroundColor: "#d7e7fb" },
};

let serverCache;
let inflightRefresh;
let lastRefreshedAt = 0;
const listeners = new Set();
const THEME_REFRESH_TTL_MS = 30 * 1000;

function normalizeTheme(value) {
  return THEMES.includes(value) ? value : "default";
}

function normalizeUserChoice(value) {
  return USER_CHOICES.includes(value) ? value : "auto";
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
    return normalizeUserChoice(wx.getStorageSync(USER_THEME_KEY));
  } catch (error) {
    return "auto";
  }
}

function setUserThemeChoice(choice) {
  const current = getUserThemeChoice();
  const next = normalizeUserChoice(choice);
  if (typeof wx === "undefined" || typeof wx.setStorageSync !== "function") {
    return current;
  }
  try {
    wx.setStorageSync(USER_THEME_KEY, next);
    notifyListeners();
    return next;
  } catch (error) {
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
  } catch (error) {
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
    } catch (error) {
      // Keep in-memory cache when storage is unavailable.
    }
  }
  if (!prev || prev.defaultTheme !== next.defaultTheme || prev.revision !== next.revision) {
    notifyListeners();
  }
  return next;
}

function refreshServerTheme(options = {}) {
  const { minIntervalMs = 0 } = options;
  if (typeof wx === "undefined" || typeof wx.request !== "function") {
    return Promise.resolve(getServerTheme());
  }
  if (inflightRefresh) return inflightRefresh;
  if (minIntervalMs > 0 && lastRefreshedAt > 0 && (Date.now() - lastRefreshedAt) < minIntervalMs) {
    return Promise.resolve(getServerTheme());
  }
  const pending = request({ path: "/miniprogram/theme" })
    .then(payload => {
      const response = typeof payload === "string" ? JSON.parse(payload) : payload;
      const incoming = response && response.theme ? response.theme : response;
      if (incoming && THEMES.includes(incoming.defaultTheme)) {
        lastRefreshedAt = Date.now();
        return setServerThemeCache(incoming);
      }
      return getServerTheme();
    })
    .catch(() => getServerTheme())
    .finally(() => {
      if (inflightRefresh === pending) inflightRefresh = null;
    });
  inflightRefresh = pending;
  return pending;
}

function resolveTheme(userChoice = getUserThemeChoice(), serverTheme = getServerTheme()) {
  const normalizedChoice = normalizeUserChoice(userChoice);
  const normalizedServer = normalizeServerTheme(serverTheme);
  const serverDefault = normalizedServer.defaultTheme;
  const effectiveTheme = normalizedChoice === "auto" ? serverDefault : normalizedChoice;
  const isWinter = effectiveTheme === "winter";
  const themeLabel = THEME_LABELS[effectiveTheme];
  const serverLabel = THEME_LABELS[serverDefault];
  const summaryLabel = normalizedChoice === "auto"
    ? `跟随系统（${serverLabel}）`
    : THEME_LABELS[normalizedChoice];

  return {
    userChoice: normalizedChoice,
    serverDefault,
    serverRevision: normalizedServer.revision,
    effectiveTheme,
    isWinter,
    themeClass: effectiveTheme === "default" ? "" : `theme-${effectiveTheme}`,
    themeLabel,
    serverLabel,
    choiceLabel: CHOICE_LABELS[normalizedChoice],
    summaryLabel,
  };
}

function getThemeState() {
  return resolveTheme(getUserThemeChoice(), getServerTheme());
}

function notifyListeners() {
  const state = getThemeState();
  for (const listener of Array.from(listeners)) {
    try {
      listener(state);
    } catch (error) {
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
  const theme = normalizeTheme(effectiveTheme);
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
    } catch (error) {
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
    } catch (error) {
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
  const theme = normalizeTheme(effectiveTheme);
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
  THEME_LABELS,
  CHOICE_LABELS,
  getUserThemeChoice,
  setUserThemeChoice,
  getServerTheme,
  setServerThemeCache,
  refreshServerTheme,
  normalizeTheme,
  resolveTheme,
  getThemeState,
  getInitialPageThemeData,
  watchTheme,
  applyNavigationBarTheme,
  syncPageNavTheme,
  syncPageTabBar,
  bindPageTheme,
  resetThemeMemoryForTest,
};
