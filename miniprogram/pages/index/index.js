const { shareCover } = require("../../utils/online-assets");
const { ROOT: meetupRoot, watchNextMeetup } = require("../../utils/meetup-entry");
const { request } = require("../../utils/request");
const { getAccessToken, getStoredUser } = require("../../utils/auth");
const { getRecentScoreRoom, saveRecentScoreRoom, clearRecentScoreRoom, getScoreSession } = require("../../utils/score-session");
const { getScoreRoom, getScoreErrorMessage } = require("../../utils/score-api");
const { extractInviteScene, extractInviteToken } = require("../../utils/invite");
const { manualJoinData, manualJoinMethods } = require("../../utils/manual-join");
const { reduceMotionEnabled, motionClass } = require("../../utils/ui-motion");
const { discoverPath, getCachedHolidayCard, watchHolidayCard, recordRecentTool } = require("../../utils/discover-entries");
const { getFeatureEntriesSnapshot, watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
const { bindPageTheme, getInitialPageThemeData } = require("../../utils/theme");
const haptics = require("../../utils/haptics");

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

function buildInitialHomeData() {
  const theme = safeCall(getInitialPageThemeData, { themeClass: "", isWinter: false, snowMotion: "full" });
  const entriesSnapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("home"), null)
    : null;
  const readyEntries = entriesSnapshot && entriesSnapshot.entryState === "ready";
  const token = safeCall(getAccessToken, "");
  const user = safeCall(getStoredUser, null);
  const displayName = user && user.displayName ? user.displayName : "";
  return {
    ...manualJoinData,
    homeEntry: true,
    motionClass: safeCall(motionClass, ""),
    themeClass: theme.themeClass || "",
    isWinter: Boolean(theme.isWinter),
    snowMotion: theme.snowMotion || "full",
    snowPaused: false,
    entryState: readyEntries ? "ready" : "loading",
    recentRoom: safeCall(getRecentScoreRoom, null),
    resumeBusy: false,
    resumeState: "checking",
    resumeError: "",
    checking: false,
    backendStatus: "idle",
    statusLabel: "检测中",
    backendMessage: "正在连接牌局服务…",
    isLoggedIn: Boolean(token),
    userName: displayName || "游客",
    nickname: displayName || "",
    reduceMotion: Boolean(safeCall(reduceMotionEnabled, false)),
    nextMeetup: null,
    holidayCard: safeCall(getCachedHolidayCard, null),
    discoverSlide: 0,
    featureEntries: readyEntries ? entriesSnapshot.entries : {},
    scanning: false,
    scanError: "",
    websiteUrl: "https://xwhub.cn",
    copyingWebsite: false,
    showWebsiteDialog: false,
  };
}

Page({
  ...manualJoinMethods,
  data: buildInitialHomeData(),

  onLoad() {
    if (typeof wx !== "undefined" && typeof wx.showShareMenu === "function") {
      wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
    }
    patchData(this, buildInitialHomeData());
    this.ensureThemeBinding();
  },

  ensureThemeBinding() {
    if (!this._themeBinding && typeof bindPageTheme === "function") {
      this._themeBinding = bindPageTheme(this, { tabIndex: 0, persistent: true });
    }
  },

  onShow() {
    this._websiteHidden = false;
    this.entryVisible = true;
    this._resumeGeneration = (this._resumeGeneration || 0) + 1;
    this._resumeLookup = null;
    this._resumeNavigating = false;
    this.syncManualJoinOwner?.();
    const recentRoom = typeof getRecentScoreRoom === "function" ? getRecentScoreRoom() : null;
    const user = typeof getStoredUser === "function" ? getStoredUser() : null;
    const displayName = user && user.displayName ? user.displayName : "";
    patchData(this, {
      recentRoom,
      nextMeetup: null,
      resumeError: "",
      resumeBusy: false,
      resumeState: "checking",
      scanError: "",
      joinSucceeded: false,
      isLoggedIn: Boolean(typeof getAccessToken === "function" ? getAccessToken() : false),
      userName: displayName || "游客",
      nickname: this.data.nickname || displayName,
      reduceMotion: typeof reduceMotionEnabled === "function" ? reduceMotionEnabled() : false,
      motionClass: typeof motionClass === "function" ? motionClass() : "",
      snowPaused: false,
    });
    this.stopHolidayCard();
    this._stopHolidayCard = typeof watchHolidayCard === "function" ? watchHolidayCard(this) : null;
    if (this._themeBinding) {
      this._themeBinding.show();
    } else {
      this.ensureThemeBinding();
    }
    if (this._joinReturn || this.data.manualJoinOpen) this.restoreManualJoin();
    this.retryEntries();
    return this.validateRecentRoom();
  },

  retryEntries() {
    if (this._stopFeatureEntries) this._stopFeatureEntries();
    this._stopFeatureEntries = typeof watchFeatureEntries === "function"
      ? watchFeatureEntries("home", (featureEntries, source, entryState = "ready") => {
        patchData(this, { featureEntries, entryState });
        if (this._stopMeetups) this._stopMeetups();
        this._stopMeetups = null;
        if (entryState === "ready" && featureEntries.meetups === "visible" && this.data.isLoggedIn) {
          this._stopMeetups = watchNextMeetup(nextMeetup => patchData(this, { nextMeetup }));
        } else if (this.data.nextMeetup) {
          this.setData({ nextMeetup: null });
        }
        if (entryState === "ready" && this.data.manualJoinOpen) this.updateJoinPolicy(featureEntries.roomJoin);
      })
      : null;
  },

  onHide() {
    this._websiteHidden = true;
    if (this._stopMeetups) this._stopMeetups();
    this._stopMeetups = null;
    this._resumeLookup = null;
    this._resumeGeneration = (this._resumeGeneration || 0) + 1;
    this.stopHolidayCard();
    if (this._themeBinding) this._themeBinding.hide();
    if (this.data.isWinter && !this.data.snowPaused) this.setData({ snowPaused: true });
    if (this._stopFeatureEntries) this._stopFeatureEntries();
    this._stopFeatureEntries = null;
    this.closeWebsiteDialog();
    this.entryVisible = false;
    if (this.data.manualJoinOpen || this.data.manualClosing) this.suspendManualJoin();
  },

  onUnload() {
    this._entryUnloaded = true;
    this.onHide();
    if (this._themeBinding) {
      this._themeBinding.stop();
      this._themeBinding = null;
    }
  },

  stopHolidayCard() {
    if (this._stopHolidayCard) this._stopHolidayCard();
    this._stopHolidayCard = null;
  },

  resumeRoom() {
    if (!this.canOpenFeature("roomResume")) return;
    return this.validateRecentRoom(true);
  },

  canOpenFeature(key) {
    const status = this.data.featureEntries[key];
    return !status || canOpenFeatureEntry(status);
  },

  validateRecentRoom(navigate = false) {
    const recent = getRecentScoreRoom();
    if (!recent || this._websiteHidden || this._resumeNavigating) return;
    const session = recent.credentialKind === "guest" ? getScoreSession() : null;
    const accountToken = getAccessToken();
    const accountUser = getStoredUser();
    const accountId = accountUser && accountUser.id;
    const credential = recent.credentialKind === "account" ? { kind: "account", token: accountToken } : session && { kind: "guest", token: session.guestToken };
    if (!credential || !credential.token) return;
    const generation = this._resumeGeneration;
    const snapshot = JSON.stringify(recent);
    const identityCurrent = () => {
      const user = getStoredUser();
      const activeSession = credential.kind === "guest" ? getScoreSession() : null;
      const identityMatches = getAccessToken() === accountToken && (user && user.id) === accountId && (credential.kind === "guest"
        ? activeSession && activeSession.roomId === recent.roomId && activeSession.guestToken === credential.token && activeSession.sessionId === recent.guestSessionId
        : accountId === recent.userId);
      return !this._websiteHidden && this._resumeGeneration === generation && identityMatches;
    };
    const current = () => identityCurrent() && JSON.stringify(getRecentScoreRoom()) === snapshot;
    // A tap can promote the visible background lookup to one navigation intent.
    const pending = this._resumeLookup;
    if (pending && pending.current()) {
      if (navigate) { pending.navigate = true; this.setData({ resumeBusy: true }); }
      return pending.promise;
    }
    const lookup = { current, navigate };
    this._resumeLookup = lookup;
    this.setData({ resumeBusy: navigate, resumeState: "checking", resumeError: "" });
    lookup.promise = (async () => {
      try {
        const room = await getScoreRoom(credential, recent.roomId);
        if (!current()) return;
        if (room.status !== "active" && room.status !== "waiting") {
          clearRecentScoreRoom(recent.roomId);
          this._joinReturn = null;
          this.setData({ recentRoom: null, joinedRoomName: "", resumeError: "牌局已结束。" });
          return;
        }
        saveRecentScoreRoom(room, credential);
        this.setData({ recentRoom: getRecentScoreRoom(), resumeState: "ready" });
        if (lookup.navigate) {
          this._resumeNavigating = true;
          const savedSnapshot = JSON.stringify(getRecentScoreRoom());
          const route = room.gameType === "zhajinhua" ? "poker-room" : "room";
          wx.navigateTo({ url: `/pages/score/${route}/index?roomId=${encodeURIComponent(room.id)}${credential.kind === "account" ? "&identity=account" : ""}`,
            fail: () => {
              if (identityCurrent() && JSON.stringify(getRecentScoreRoom()) === savedSnapshot) {
                this._resumeNavigating = false;
                this.setData({ resumeError: "打开牌局失败，请重试" });
              }
            } });
        }
      } catch (error) {
        if (!current()) return;
        if (error.statusCode === 401 || error.statusCode === 403 || error.statusCode === 404) {
          clearRecentScoreRoom(recent.roomId);
          this._joinReturn = null;
          this.setData({ recentRoom: null, joinedRoomName: "" });
        }
        this.setData({ resumeState: "retry", resumeError: getScoreErrorMessage(error) });
      } finally {
        if (this._resumeLookup === lookup) {
          this._resumeLookup = null;
          if (identityCurrent()) this.setData({ resumeBusy: false });
        }
      }
    })();
    return lookup.promise;
  },

  scanToJoin() {
    if (this.data.scanning || this.data.manualJoinOpen || !this.canOpenFeature("roomJoin")) return;
    this.setData({ scanning: true, scanError: "" });
    wx.scanCode({
      scanType: ["qrCode", "wxCode"],
      success: (result) => {
        if (!this.canOpenFeature("roomJoin")) return;
        const scannedValue = result.path || result.result || "";
        const inviteScene = extractInviteScene(scannedValue);
        if (inviteScene) {
          wx.navigateTo({ url: `/pages/score/room/index?scene=${encodeURIComponent(inviteScene)}` });
          return;
        }
        const inviteToken = extractInviteToken(scannedValue);
        if (!inviteToken) {
          this.setData({ scanError: "未识别到有效的牌局邀请码。" });
          return;
        }
        wx.navigateTo({ url: `/pages/score/room/index?invite=${encodeURIComponent(inviteToken)}` });
      },
      fail: (error) => {
        if (/cancel/i.test((error && error.errMsg) || "")) return;
        this.setData({ scanError: "无法打开扫码，请检查相机权限，或点击「输码加入」。" });
      },
      complete: () => this.setData({ scanning: false }),
    });
  },

  copyWebsite() {
    if (this.data.copyingWebsite || this.data.showWebsiteDialog || !this.canOpenFeature("website")) return;
    this.setData({ copyingWebsite: true });
    wx.setClipboardData({
      data: this.data.websiteUrl,
      success: () => {
        wx.hideToast();
        this.setData({ copyingWebsite: false });
        if (this._websiteHidden) return;
        wx.hideTabBar({ animation: false });
        if (typeof this.getTabBar === "function" && this.getTabBar()?.syncState) {
          this.getTabBar().syncState({ hidden: true });
        }
        this.setData({ showWebsiteDialog: true });
      },
      fail: () => {
        this.setData({ copyingWebsite: false });
        if (!this._websiteHidden) {
          wx.showToast({ title: "复制失败，请重试", icon: "none" });
        }
      },
    });
  },

  closeWebsiteDialog() {
    if (!this.data.showWebsiteDialog) return;
    this.setData({ showWebsiteDialog: false });
    wx.showTabBar({ animation: false });
    if (typeof this.getTabBar === "function" && this.getTabBar()?.syncState) {
      this.getTabBar().syncState({ hidden: false });
    }
  },

  noop() {},

  async checkBackend() {
    if (this.data.checking) return;
    this.setData({
      checking: true,
      backendStatus: "checking",
      statusLabel: "检测中",
      backendMessage: "正在连接牌局服务…",
    });
    try {
      const result = await request({ path: "/system/ping" });
      this.setData({
        checking: false,
        backendStatus: "online",
        statusLabel: "在线",
        backendMessage: result.message || "pong",
      });
    } catch (error) {
      this.setData({
        checking: false,
        backendStatus: "offline",
        statusLabel: "离线",
        backendMessage: error.message || "牌局服务连接失败",
      });
    }
  },

  openMeetups(event) {
    if (!this.canOpenFeature("meetups")) return;
    recordRecentTool("meetups");
    const create = event.currentTarget.dataset.create;
    const next = this.data.nextMeetup;
    let url = discoverPath("meetups");
    if (create) {
      url = meetupRoot + "/create/index";
      if (!getAccessToken()) url = "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(url);
    } else if (next) {
      url = meetupRoot + "/detail/index?id=" + encodeURIComponent(next.id);
    }
    wx.navigateTo({ url });
  },

  openNotebook() {
    if (!this.canOpenFeature("notebook")) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    if (recordRecentTool) recordRecentTool("notebook");
    wx.navigateTo({ url: discoverPath("notebook", Boolean(getAccessToken())) });
  },

  openMemes() {
    if (!this.canOpenFeature("memes")) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    if (recordRecentTool) recordRecentTool("memes");
    wx.navigateTo({ url: discoverPath("memes") });
  },

  openDiscover() {
    if (haptics && haptics.tapLight) haptics.tapLight();
    const url = discoverPath("all");
    if (wx.switchTab) wx.switchTab({ url });
    else wx.navigateTo({ url });
  },

  openHolidays() {
    if (!this.canOpenFeature("holidays")) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    if (recordRecentTool) recordRecentTool("holidays");
    wx.navigateTo({ url: discoverPath("holidays") });
  },

  onDiscoverSlideChange(event) { this.setDiscoverSlide(event.detail.current); },

  selectDiscoverSlide(event) { this.setDiscoverSlide(Number(event.currentTarget.dataset.index)); },

  setDiscoverSlide(index) {
    if ((index === 0 || index === 1) && index !== this.data.discoverSlide) {
      this.setData({ discoverSlide: index });
    }
  },

  openPoker() {
    if (this.canOpenFeature("poker")) {
      if (haptics && haptics.tapLight) haptics.tapLight();
      wx.navigateTo({ url: "/pages/score/poker/index" });
    }
  },

  openGeneral() {
    if (this.canOpenFeature("general")) {
      if (haptics && haptics.tapLight) haptics.tapLight();
      wx.navigateTo({ url: "/pages/score/general/index" });
    }
  },

  openMahjong() {
    if (this.canOpenFeature("mahjong")) {
      if (haptics && haptics.tapLight) haptics.tapLight();
      wx.navigateTo({ url: "/pages/score/mahjong/index" });
    }
  },

  showComingSoon(event) {
    wx.showToast({ title: `${event.currentTarget.dataset.scene}敬请期待`, icon: "none" });
  },

  openProfile() {
    wx.switchTab({ url: "/pages/profile/index" });
  },

  onShareAppMessage() {
    return {
      title: "你的功能盒 · 相聚记分，日常顺手的小工具箱",
      path: "/pages/index/index",
      imageUrl: shareCover("home"),
    };
  },

  onShareTimeline() {
    return {
      title: "你的功能盒 · 相聚记分，日常顺手的小工具箱",
      query: "",
      imageUrl: shareCover("home"),
    };
  },
});
