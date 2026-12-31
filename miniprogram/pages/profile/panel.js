const { navigateTo } = require("../../utils/page-entry");
const tabPanel = require("../../utils/tab-panel");
const { clearSession, getAccessToken, getCurrentUser, getStoredUser } = require("../../utils/auth");
const { profileAvatar, handleAvatarError, initialOf } = require("../../utils/profile-avatar");
const { getInteractionPreferences, motionClass } = require("../../utils/ui-motion");
const { request } = require("../../utils/request");
const { watchFeatureEntries, canOpenFeatureEntry, refreshActiveEntries, getFeatureEntriesSnapshot } = require("../../utils/feature-entries");
const { discoverPath, recordRecentTool } = require("../../utils/discover-entries");
const { LIMIT, recordOwner, readPinned, savePinned, recordLayout } = require("./records");

const MOTION_LABELS = { full: "完整", light: "轻量", off: "已关闭" };
const PERSONAL_REFRESH_MS = 15000;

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
    recordOwner: recordOwner(user),
  };
}

function patchRecords(page, patch) {
  const next = { ...page.data, ...patch };
  if (next.recordOwner !== page.data.recordOwner) {
    next.pinnedIds = readPinned(next.recordOwner);
    next.profileSheet = "";
    next.draftIds = [];
  }
  const layout = recordLayout(next);
  if (!layout.hasRecordEntries && next.profileSheet !== "about") next.profileSheet = "";
  patchData(page, { ...patch, pinnedIds: next.pinnedIds, profileSheet: next.profileSheet, ...layout });
}

function buildInitialProfileData() {
  const prefs = safeCall(getInteractionPreferences, { motion: "full" });
  const featureEntries = {};
  const discoverEntries = {};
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
      recordOwner: "guest",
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
    pinnedIds: readPinned(userState.recordOwner),
    recordLimit: LIMIT,
    hasRecordEntries: false,
    recordEntries: [],
    quickRecords: [],
    draftIds: [],
    profileSheet: "",
    entryState: "loading",
    showWorkbench: false,
    refreshing: false,
  };
}

Component({
  ...tabPanel,
  data: buildInitialProfileData(),
  observers: {
    "active, profileSheet"(active, sheet) {
      if (this.data?.themePreview) return;
      this.getTabBar?.()?.syncState({ hidden: Boolean(active && sheet) });
    },
  },

  methods: {
    renderThemePreview() {
      const { entries, entryState } = getFeatureEntriesSnapshot("profile");
      patchRecords(this, {
        ...buildInitialProfileData(),
        featureEntries: entries,
        discoverEntries: getFeatureEntriesSnapshot("discover").entries,
        entryState,
      });
    },

    onLoad() {
      patchData(this, buildInitialProfileData());
    },

    onShow() {
      const token = getAccessToken();
      if (!this._stopFeatureEntries || this._entryToken !== token || this.data.entryState === "failed") {
        const prefs = getInteractionPreferences();
        patchData(this, {
          reduceMotion: prefs.motion !== "full",
          motionClass: motionClass(prefs),
          motionLabel: MOTION_LABELS[prefs.motion],
        });
        this.retryEntries();
      }
      // Only personal reads (including in-flight reads) survive a quick tab switch.
      // Workbench grants are checked independently on every activation.
      if (token && token === this.pointsToken && token === this.workbenchToken && Date.now() < this._personalUntil) {
        this.loadWorkbenchAccess(token);
        return;
      }
      this.retryLoad();
    },

    onPullDownRefresh() {
      if (this.data.themePreview || this.data.refreshing) return;
      this.setData({ refreshing: true });
      if (this._stopFeatureEntries) refreshActiveEntries();
      else this.retryEntries();
      const refresh = this.retryLoad();
      this._refresh = refresh;
      refresh.finally(() => {
        if (this._refresh !== refresh) return;
        this._refresh = null;
        this.setData({ refreshing: false });
      });
    },

    onHide({ tabSwitch = false } = {}) {
      this._workbenchRead = null;
      this._refresh = null;
      this.closeSheet();
      patchData(this, { refreshing: false, showWorkbench: false });
      if (!tabSwitch) this.onPageHidden();
    },

    onPageHidden() {
      this.wearCheck = null;
      this._personalUntil = 0;
      this.loadGeneration = (this.loadGeneration || 0) + 1;
      this.stopFeatureEntries();
      patchRecords(this, {
        featureEntries: {}, discoverEntries: {}, entryState: "loading", wear: {},
        profileSheet: "", draftIds: [],
      });
    },

    retryEntries() {
      this.stopFeatureEntries();
      this._entryToken = getAccessToken();
      this._stopFeatureEntries = [
        watchFeatureEntries("profile", (featureEntries, source, entryState = "ready") => {
          const token = getAccessToken();
          if (token !== this._entryToken) {
            this._entryToken = token;
            this.loadGeneration = (this.loadGeneration || 0) + 1;
            this.resetLoggedOut();
            if (token && this._visible) this.retryLoad();
          }
          patchRecords(this, { featureEntries, entryState });
          const check = this.wearCheck = {};
          if (token && featureEntries.pointsAtelier === "visible") {
            require("../../utils/atelier").state().then(({ equipped }) => {
              if (this.wearCheck === check && getAccessToken() === token) patchData(this, { wear: equipped || {} });
            }).catch(() => {
              if (this.wearCheck === check) patchData(this, { wear: {} });
            });
          } else patchData(this, { wear: {} });
        }, { tab: true }),
        watchFeatureEntries("discover", discoverEntries => {
          patchRecords(this, { discoverEntries });
        }, { tab: true }),
      ];
    },

    stopFeatureEntries() {
      if (Array.isArray(this._stopFeatureEntries)) {
        for (const stop of this._stopFeatureEntries) stop?.();
      } else if (typeof this._stopFeatureEntries === "function") {
        this._stopFeatureEntries();
      }
      this._stopFeatureEntries = null;
      this._entryToken = null;
    },

    resetLoggedOut() {
      this.wearCheck = null;
      patchData(this, { wear: {} });
      this._personalUntil = 0;
      this._workbenchRead = null;
      this.pointsToken = "";
      patchData(this, { pointsInfo: null });
      this.workbenchToken = "";
      patchRecords(this, {
        isLoggedIn: false,
        userError: "",
        displayName: "游客",
        initial: "游",
        ...profileAvatar(null),
        maskedUsername: "",
        recordOwner: "guest",
        showWorkbench: false,
      });
    },

    expireSession() {
      clearSession();
      this.resetLoggedOut();
      if (this._visible !== false && this._entryToken !== "") this.retryEntries();
      syncAppAuthState();
    },

    applyUser(user) {
      patchRecords(this, buildUserPatch(user));
    },

    loadPoints() {
      const token = getAccessToken();
      if (!token) return;
      const generation = this.loadGeneration;
      if (this.pointsToken !== token) patchData(this, { pointsInfo: null });
      this.pointsToken = token;
      request({ path: "/miniprogram/points", bearerToken: token }).then(({ wallet }) => {
        if (generation !== this.loadGeneration || token !== getAccessToken()) return;
        if (!wallet) {
          this._personalUntil = 0;
          return;
        }
        const { balance, signed, reward } = wallet;
        patchData(this, { pointsInfo: { balance, signed, reward } });
      }).catch(error => {
        if (generation !== this.loadGeneration || token !== getAccessToken()) return;
        if (error?.statusCode === 401) return this.expireSession();
        this._personalUntil = 0;
        patchData(this, { pointsInfo: null });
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

      const cachedUser = getStoredUser();
      if (!cachedUser && this.workbenchToken !== token) this.resetLoggedOut();
      this._personalUntil = Date.now() + PERSONAL_REFRESH_MS;
      if (cachedUser) this.applyUser(cachedUser);
      if (this.data.userError) this.setData({ userError: "" });
      const workbenchAccess = this.loadWorkbenchAccess(token);
      try {
        const user = await getCurrentUser();
        if (generation !== this.loadGeneration || token !== getAccessToken()) return;
        if (!user) throw new Error("未获取到个人信息。");
        this.applyUser(user);
        syncAppAuthState();
      } catch (error) {
        if (generation !== this.loadGeneration || token !== getAccessToken()) return;
        if (error?.statusCode === 401) return this.expireSession();
        this._personalUntil = 0;
        this.setData({ userError: error.message || "个人信息刷新失败，请稍后重试。" });
      }
      await workbenchAccess;
    },

    async loadWorkbenchAccess(token) {
      const read = this._workbenchRead = {};
      this.workbenchToken = token;
      if (this.data.showWorkbench) this.setData({ showWorkbench: false });
      const isCurrent = () => read === this._workbenchRead && token === getAccessToken();
      try {
        const session = await request({ path: "/mini-admin/session", bearerToken: token });
        const showWorkbench = Boolean(session && (
          session.owner === true || (Array.isArray(session.permissions) && session.permissions.length)
        ));
        if (isCurrent() && this.data.showWorkbench !== showWorkbench) this.setData({ showWorkbench });
      } catch (error) {
        if (isCurrent() && error?.statusCode === 401) this.expireSession();
      }
    },

    retryLoad() {
      const refresh = this.loadProfile();
      this.loadPoints();
      return refresh;
    },

    handleAvatarError,

    noop() {},

    openAbout() {
      this.setData({ profileSheet: "about" });
    },

    openRecords() {
      if (!this.data.hasRecordEntries) return;
      patchRecords(this, { profileSheet: "all", draftIds: [] });
    },

    closeSheet() {
      if (this.data.profileSheet) patchRecords(this, { profileSheet: "", draftIds: [] });
    },

    editRecords() {
      if (this.data.profileSheet !== "all") return;
      patchRecords(this, { profileSheet: "edit", draftIds: this.data.quickRecords.map(item => item.id) });
    },

    tapRecord(event) {
      const { id } = event.currentTarget.dataset;
      const { recordEntries, profileSheet, draftIds } = this.data;
      if (!recordEntries.some(item => item.id === id)) return;
      if (profileSheet === "edit") {
        if (draftIds.includes(id)) {
          patchRecords(this, { draftIds: draftIds.filter(key => key !== id) });
        } else if (draftIds.length < LIMIT) {
          patchRecords(this, { draftIds: [...draftIds, id] });
        } else {
          wx.showToast({ title: `已选 ${LIMIT} 项，请先取消一项`, icon: "none" });
        }
        return;
      }
      switch (id) {
        case "gameHistory": return this.openHistory();
        case "memes": return this.openMemeFavorites();
        case "meetups": return this.openMeetups();
        case "giftLedger": return this.openGiftLedger();
        case "notebook": return this.openNotebook();
      }
    },

    saveRecords() {
      const { profileSheet, draftIds } = this.data;
      if (profileSheet !== "edit" || !draftIds.length || draftIds.length > LIMIT) return;
      const owner = safeCall(() => getAccessToken() ? recordOwner(getStoredUser()) : "guest", "");
      if (!owner || owner !== this.data.recordOwner) {
        this.closeSheet();
        wx.showToast({ title: "账号信息已变化，请刷新后重试", icon: "none" });
        return;
      }
      if (!savePinned(owner, draftIds)) {
        wx.showToast({ title: "保存失败，请重试", icon: "none" });
        return;
      }
      patchRecords(this, { pinnedIds: draftIds, draftIds: [], profileSheet: "" });
    },

    openHistory() {
      if (!canOpenFeatureEntry(this.data.featureEntries.gameHistory)) return;
      if (!getAccessToken()) {
        navigateTo(wx, {
          url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/pages/game-history/index")}`,
        });
        return;
      }
      navigateTo(wx, { url: "/pages/game-history/index" });
    },

    openCloset() {
      if (!getAccessToken() || !canOpenFeatureEntry(this.data.featureEntries.pointsAtelier)) return;
      navigateTo(wx, { url: "/packages/atelier/index?from=profile&view=closet" });
    },

    openPoints() {
      const page = "/packages/points/index";
      navigateTo(wx, { url: getAccessToken() ? page : "/pages/auth/index?returnTo=" + encodeURIComponent(page) });
    },

    openAuth() {
      navigateTo(wx, { url: "/pages/auth/index" });
    },

    openThemeSettings() {
      if (this.data.themePreview) return;
      navigateTo(wx, { url: "/pages/theme-settings/index" });
    },

    openInteractions() {
      navigateTo(wx, { url: "/pages/interaction-settings/index" });
    },

    openMemeFavorites() {
      if (!canOpenFeatureEntry(this.data.featureEntries.memes)) return;
      navigateTo(wx, { url: "/packages/meme/library/index?tab=favorites" });
    },

    openMeetups() {
      if (!canOpenFeatureEntry(this.data.discoverEntries.meetups)) return;
      if (typeof recordRecentTool === "function") recordRecentTool("meetups");
      navigateTo(wx, { url: discoverPath("meetups", Boolean(getAccessToken())) });
    },

    openGiftLedger() {
      if (!canOpenFeatureEntry(this.data.discoverEntries.giftLedger)) return;
      if (typeof recordRecentTool === "function") recordRecentTool("giftLedger");
      navigateTo(wx, { url: discoverPath("giftLedger", Boolean(getAccessToken())) });
    },

    openNotebook() {
      if (!canOpenFeatureEntry(this.data.featureEntries.notebook)) return;
      if (!getAccessToken()) {
        navigateTo(wx, {
          url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/packages/notebook/index/index")}`,
        });
        return;
      }
      navigateTo(wx, { url: "/packages/notebook/index/index" });
    },

    openLegal(event) {
      const type = event.currentTarget.dataset.type === "privacy" ? "privacy" : "terms";
      navigateTo(wx, { url: `/pages/legal/index?type=${type}` });
    },

    openSettings() {
      if (!getAccessToken()) {
        this.openAuth();
        return;
      }
      navigateTo(wx, { url: "/pages/profile-settings/index" });
    },

    openWorkbench() {
      if (!this.data.showWorkbench || this.workbenchToken !== getAccessToken()) return;
      navigateTo(wx, { url: "/packages/admin/workbench/index" });
    },

    openFeedback() {
      if (!canOpenFeatureEntry(this.data.featureEntries.feedback)) return;
      if (!getAccessToken()) {
        navigateTo(wx, {
          url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/pages/feedback/index")}`,
        });
        return;
      }
      navigateTo(wx, { url: "/pages/feedback/index" });
    },
  },
});
