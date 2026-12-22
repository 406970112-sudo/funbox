const tabPanel = require("../../utils/tab-panel");
const { clearSession, getAccessToken, getCurrentUser, getStoredUser } = require("../../utils/auth");
const { profileAvatar, handleAvatarError, initialOf } = require("../../utils/profile-avatar");
const { getInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const { request } = require("../../utils/request");
const { getFeatureEntriesSnapshot, watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
const { discoverPath, recordRecentTool } = require("../../utils/discover-entries");

const MOTION_LABELS = { full: "完整", light: "轻量", off: "已关闭" };

function safeCall(fn, fallback) {
  if (typeof fn !== "function") return fallback;
  try {
    const value = fn();
    return value === undefined ? fallback : value;
  } catch (error) {
    return fallback;
  }
}

function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function patchData(page, next) {
  const current = page.data || {};
  const diff = {};
  let changed = false;
  for (const key of Object.keys(next)) {
    if (!sameValue(current[key], next[key])) {
      diff[key] = next[key];
      changed = true;
    }
  }
  if (changed) page.setData(diff);
}

function maskPhone(value) {
  const text = String(value || "").trim();
  if (/^1\d{10}$/.test(text)) return `${text.slice(0, 3)}****${text.slice(-4)}`;
  return text;
}

function formatRegisteredAt(value) {
  if (!value) return "注册时间未知";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "注册时间未知";
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月加入`;
}

function currentVersion() {
  const info = safeCall(() => wx.getAccountInfoSync().miniProgram, null);
  if (!info) return "暂不可用";
  if (info.envVersion === "develop") return "开发版";
  if (info.envVersion === "trial") return "体验版";
  const version = String(info.version || "").trim();
  if (!version) return "暂不可用";
  return /^v/i.test(version) ? version : "v" + version;
}

function syncAppAuthState() {
  try {
    getApp().syncAuthState();
  } catch (error) {
    // The profile still works when rendered outside a complete app runtime.
  }
}

function buildUserPatch(user) {
  const displayName = (user && user.displayName) || "功能盒用户";
  return {
    isLoggedIn: true,
    displayName,
    initial: initialOf(displayName),
    ...profileAvatar(user),
    maskedUsername: maskPhone(user && user.username),
    registeredAt: formatRegisteredAt(user && user.createdAt),
  };
}

function computeRecordLayout(isLoggedIn, featureEntries = {}, discoverEntries = {}) {
  const showHistory = Boolean(isLoggedIn && featureEntries.gameHistory && featureEntries.gameHistory !== "hidden");
  const showMemes = Boolean(featureEntries.memes && featureEntries.memes !== "hidden");
  const showMeetups = Boolean(discoverEntries.meetups && discoverEntries.meetups !== "hidden");
  const showGiftLedger = Boolean(discoverEntries.giftLedger && discoverEntries.giftLedger !== "hidden");
  const showNotebook = Boolean(featureEntries.notebook && featureEntries.notebook !== "hidden");
  const total = (showHistory ? 1 : 0) + (showMemes ? 1 : 0) + (showMeetups ? 1 : 0) + (showGiftLedger ? 1 : 0) + (showNotebook ? 1 : 0);
  return {
    hasRecordEntries: total > 0,
    notebookWide: showNotebook && total % 2 === 1,
  };
}

function buildInitialProfileData() {
  const prefs = safeCall(getInteractionPreferences, { motion: "full" });
  const snapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("profile"), null)
    : null;
  const discoverSnapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("discover"), null)
    : null;
  const ready = snapshot && snapshot.entryState === "ready";
  const featureEntries = ready ? snapshot.entries : {};
  const discoverEntries = discoverSnapshot && discoverSnapshot.entryState === "ready" ? discoverSnapshot.entries : {};
  const token = safeCall(getAccessToken, "");
  const cachedUser = token ? safeCall(getStoredUser, null) : null;
  const userState = cachedUser
    ? buildUserPatch(cachedUser)
    : {
      isLoggedIn: false,
      displayName: "游客",
      initial: "游",
      ...profileAvatar(null),
      maskedUsername: "",
      registeredAt: "",
    };
  return {
    ...userState,
    versionLabel: currentVersion(),
    userError: "",
    reduceMotion: prefs.motion !== "full",
    motionClass: typeof motionClass === "function" ? motionClass(prefs) : "",
    motionLabel: MOTION_LABELS[prefs.motion] || "完整",
    featureEntries,
    discoverEntries,
    ...computeRecordLayout(userState.isLoggedIn, featureEntries, discoverEntries),
    entryState: ready ? "ready" : "loading",
    showWorkbench: false,
    refreshing: false,
  };
}

Component({
  ...tabPanel,
  data: buildInitialProfileData(),

  methods: {
    onLoad() {
      patchData(this, buildInitialProfileData());
    },

    onShow() {
      const prefs = getInteractionPreferences();
      patchData(this, {
        reduceMotion: prefs.motion !== "full",
        motionClass: motionClass(prefs),
        motionLabel: MOTION_LABELS[prefs.motion],
      });
      this.retryEntries();
      this.loadProfile();
      this.loadPoints();
    },

    onPullDownRefresh() {
      if (this.data.refreshing) return;
      this.setData({ refreshing: true });
      this.retryEntries();
      const refresh = this.loadProfile();
      this.loadPoints();
      this._refresh = refresh;
      refresh.finally(() => {
        if (this._refresh !== refresh) return;
        this._refresh = null;
        this.setData({ refreshing: false });
      });
    },

    onHide() {
      this.loadGeneration = (this.loadGeneration || 0) + 1;
      this.stopFeatureEntries();
      this._refresh = null;
      if (this.data.refreshing) this.setData({ refreshing: false });
    },

    retryEntries() {
      this.stopFeatureEntries();
      this._stopFeatureEntries = [
        watchFeatureEntries("profile", (featureEntries, source, entryState = "ready") => {
          patchData(this, {
            featureEntries,
            entryState,
            ...computeRecordLayout(this.data.isLoggedIn, featureEntries, this.data.discoverEntries),
          });
        }),
        watchFeatureEntries("discover", discoverEntries => {
          patchData(this, {
            discoverEntries,
            ...computeRecordLayout(this.data.isLoggedIn, this.data.featureEntries, discoverEntries),
          });
        }),
      ];
    },

    stopFeatureEntries() {
      if (Array.isArray(this._stopFeatureEntries)) {
        for (const stop of this._stopFeatureEntries) stop?.();
      } else if (typeof this._stopFeatureEntries === "function") {
        this._stopFeatureEntries();
      }
      this._stopFeatureEntries = null;
    },

    resetLoggedOut() {
      this.pointsToken = "";
      patchData(this, { pointsInfo: null });
      this.workbenchToken = "";
      patchData(this, {
        isLoggedIn: false,
        userError: "",
        displayName: "游客",
        initial: "游",
        ...profileAvatar(null),
        maskedUsername: "",
        registeredAt: "",
        showWorkbench: false,
        ...computeRecordLayout(false, this.data.featureEntries, this.data.discoverEntries),
      });
    },

    applyUser(user) {
      patchData(this, {
        ...buildUserPatch(user),
        ...computeRecordLayout(true, this.data.featureEntries, this.data.discoverEntries),
      });
    },

    loadPoints() {
      const token = getAccessToken();
      if (!token) return;
      const generation = this.loadGeneration;
      if (this.pointsToken !== token) patchData(this, { pointsInfo: null });
      this.pointsToken = token;
      request({ path: "/miniprogram/points", bearerToken: token }).then(({ wallet }) => {
        if (generation === this.loadGeneration && token === getAccessToken() && wallet) {
          const { balance, signed, reward } = wallet;
          patchData(this, { pointsInfo: { balance, signed, reward } });
        }
      }).catch(() => {
        if (generation === this.loadGeneration) patchData(this, { pointsInfo: null });
      });
    },

    async loadProfile() {
      const generation = (this.loadGeneration || 0) + 1;
      this.loadGeneration = generation;
      const token = getAccessToken();
      if (!token) {
        this.resetLoggedOut();
        return;
      }

      if (this.workbenchToken !== token) {
        this.workbenchToken = token;
        if (this.data.showWorkbench) this.setData({ showWorkbench: false });
      }
      const cachedUser = getStoredUser();
      if (cachedUser) this.applyUser(cachedUser);
      if (this.data.userError) this.setData({ userError: "" });
      const workbenchAccess = this.loadWorkbenchAccess(token, generation);
      try {
        const user = await getCurrentUser();
        if (generation !== this.loadGeneration || token !== getAccessToken()) return;
        if (!user) throw new Error("未获取到个人信息。");
        this.applyUser(user);
        syncAppAuthState();
      } catch (error) {
        if (generation !== this.loadGeneration || token !== getAccessToken()) return;
        if (error && error.statusCode === 401) {
          clearSession();
          this.resetLoggedOut();
          this.retryEntries();
          syncAppAuthState();
          return;
        }
        this.setData({ userError: error.message || "个人信息刷新失败，请稍后重试。" });
      }
      await workbenchAccess;
    },

    async loadWorkbenchAccess(token, generation) {
      const isCurrent = () => generation === this.loadGeneration && token === getAccessToken();
      try {
        const session = await request({ path: "/mini-admin/session", bearerToken: token });
        const showWorkbench = Boolean(session && (
          session.owner === true || (Array.isArray(session.permissions) && session.permissions.length)
        ));
        if (isCurrent() && this.data.showWorkbench !== showWorkbench) this.setData({ showWorkbench });
      } catch (error) {
        if (isCurrent() && this.data.showWorkbench && (error.statusCode === 401 || error.statusCode === 403)) {
          this.setData({ showWorkbench: false });
        }
      }
    },

    retryLoad() {
      this.loadProfile();
      this.loadPoints();
    },

    handleAvatarError,

    openHistory() {
      if (!canOpenFeatureEntry(this.data.featureEntries.gameHistory)) return;
      if (!getAccessToken()) {
        wx.navigateTo({
          url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/pages/game-history/index")}`,
        });
        return;
      }
      wx.navigateTo({ url: "/pages/game-history/index" });
    },

    openPoints() {
      const page = "/packages/points/index";
      wx.navigateTo({ url: getAccessToken() ? page : "/pages/auth/index?returnTo=" + encodeURIComponent(page) });
    },

    openAuth() {
      wx.navigateTo({ url: "/pages/auth/index" });
    },

    openInteractions() {
      wx.navigateTo({ url: "/pages/interaction-settings/index" });
    },

    openMemeFavorites() {
      if (!canOpenFeatureEntry(this.data.featureEntries.memes)) return;
      wx.navigateTo({ url: "/packages/meme/library/index?tab=favorites" });
    },

    openMeetups() {
      if (!canOpenFeatureEntry(this.data.discoverEntries.meetups)) return;
      if (typeof recordRecentTool === "function") recordRecentTool("meetups");
      wx.navigateTo({ url: discoverPath("meetups", Boolean(getAccessToken())) });
    },

    openGiftLedger() {
      if (!canOpenFeatureEntry(this.data.discoverEntries.giftLedger)) return;
      if (typeof recordRecentTool === "function") recordRecentTool("giftLedger");
      wx.navigateTo({ url: discoverPath("giftLedger", Boolean(getAccessToken())) });
    },

    openNotebook() {
      if (!canOpenFeatureEntry(this.data.featureEntries.notebook)) return;
      if (!getAccessToken()) {
        wx.navigateTo({
          url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/packages/notebook/index/index")}`,
        });
        return;
      }
      wx.navigateTo({ url: "/packages/notebook/index/index" });
    },

    openLegal(event) {
      const type = event.currentTarget.dataset.type === "privacy" ? "privacy" : "terms";
      wx.navigateTo({ url: `/pages/legal/index?type=${type}` });
    },

    openSettings() {
      if (!getAccessToken()) {
        this.openAuth();
        return;
      }
      wx.navigateTo({ url: "/pages/profile-settings/index" });
    },

    openWorkbench() {
      if (!this.data.showWorkbench || this.workbenchToken !== getAccessToken()) return;
      wx.navigateTo({ url: "/packages/admin/workbench/index" });
    },

    openFeedback() {
      if (!canOpenFeatureEntry(this.data.featureEntries.feedback)) return;
      if (!getAccessToken()) {
        wx.navigateTo({
          url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/pages/feedback/index")}`,
        });
        return;
      }
      wx.navigateTo({ url: "/pages/feedback/index" });
    },
  },
});
