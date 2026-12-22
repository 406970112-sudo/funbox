const tabPanel = require("../../utils/tab-panel");
const { offerUpdate } = require("../../utils/app-update");
const { ROOT: meetupRoot, watchNextMeetup } = require("../../utils/meetup-entry");
const { request } = require("../../utils/request");
const { getAccessToken, getStoredUser } = require("../../utils/auth");
const { getRecentScoreRoom, saveRecentScoreRoom, saveRecentBattleRoom, clearRecentScoreRoom, getScoreSession } = require("../../utils/score-session");
const { getScoreRoom, getScoreErrorMessage } = require("../../utils/score-api");
const { extractInviteScene, extractInviteToken } = require("../../utils/invite");
const { manualJoinData, manualJoinMethods } = require("../../utils/manual-join");
const { reduceMotionEnabled, motionClass } = require("../../utils/ui-motion");
const {
  discoverPath,
  getCachedHolidayCard,
  watchHolidayCard,
  recordRecentTool,
  getHomePinnedTools,
  saveHomePinnedTools,
  resetHomePinnedTools,
  resolveHomePinnedCards,
  getHomeCustomizeState,
} = require("../../utils/discover-entries");
const { getFeatureEntriesSnapshot, watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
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
  const entriesSnapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("home"), null)
    : null;
  const discoverSnapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("discover"), null)
    : null;
  const readyEntries = entriesSnapshot && entriesSnapshot.entryState === "ready";
  const featureEntries = readyEntries ? entriesSnapshot.entries : {};
  const discoverEntries = discoverSnapshot && discoverSnapshot.entryState === "ready" ? discoverSnapshot.entries : {};
  const pinnedIds = safeCall(getHomePinnedTools, ["notebook", "memes"]);
  const homePinnedCards = readyEntries && typeof resolveHomePinnedCards === "function"
    ? resolveHomePinnedCards(pinnedIds, featureEntries, discoverEntries)
    : [];
  const customState = typeof getHomeCustomizeState === "function"
    ? getHomeCustomizeState(pinnedIds, featureEntries, discoverEntries)
    : { pinned: [], available: [], allowedCount: 0 };
  const token = safeCall(getAccessToken, "");
  const user = safeCall(getStoredUser, null);
  const displayName = user && user.displayName ? user.displayName : "";
  return {
    ...manualJoinData,
    homeEntry: true,
    motionClass: safeCall(motionClass, ""),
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
    featureEntries,
    discoverEntries,
    pinnedIds,
    homePinnedCards,
    canCustomizeHome: customState.allowedCount > 1,
    customToolsOpen: false,
    customDraftIds: pinnedIds,
    customPinnedList: customState.pinned,
    customAvailableList: customState.available,
    scanning: false,
    scanError: "",
    websiteUrl: "https://xwhub.cn",
    copyingWebsite: false,
    showWebsiteDialog: false,
    showGuideReceipt: false,
  };
}

Component({
  ...tabPanel,
  data: buildInitialHomeData(),

  observers: {
    "recentRoom, scanning, joining, manualJoinOpen, manualClosing, resumeBusy, customToolsOpen, showWebsiteDialog, showGuideReceipt"() {
      offerUpdate();
    },
    "active, manualJoinOpen, manualClosing, featureEntries.roomJoin, showWebsiteDialog, customToolsOpen, showGuideReceipt"(
      active, open, closing, entry, website, tools, receipt
    ) {
      const hidden = active && (website || tools || receipt || ((open || closing) && entry === "visible"));
      this.getTabBar?.()?.syncState({ hidden: Boolean(hidden) });
    },
  },

  methods: {
    ...manualJoinMethods,

    onLoad() {
      patchData(this, buildInitialHomeData());
    },

    onGuideReceiptChange({ detail }) {
      this.setData({ showGuideReceipt: detail.visible });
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
      });
      this.stopHolidayCard();
      this._stopHolidayCard = typeof watchHolidayCard === "function" ? watchHolidayCard(this) : null;
      if (this._joinReturn || this.data.manualJoinOpen) this.restoreManualJoin();
      this.retryEntries();
      return this.validateRecentRoom();
    },

    syncPinnedCards(pinnedIds = this.data.pinnedIds, homeEntries = this.data.featureEntries, discoverEntries = this.data.discoverEntries) {
      const ids = Array.isArray(pinnedIds) && pinnedIds.length ? pinnedIds : safeCall(getHomePinnedTools, ["notebook", "memes"]);
      const homePinnedCards = typeof resolveHomePinnedCards === "function"
        ? resolveHomePinnedCards(ids, homeEntries || {}, discoverEntries || {})
        : [];
      const customState = typeof getHomeCustomizeState === "function"
        ? getHomeCustomizeState(this.data.customToolsOpen ? this.data.customDraftIds : ids, homeEntries || {}, discoverEntries || {})
        : { pinned: [], available: [], allowedCount: 0 };
      patchData(this, {
        pinnedIds: ids,
        homePinnedCards,
        canCustomizeHome: customState.allowedCount > 1,
        customPinnedList: customState.pinned,
        customAvailableList: customState.available,
      });
    },

    retryEntries() {
      this.stopFeatureEntries();
      if (typeof watchFeatureEntries !== "function") return;
      this._stopFeatureEntries = [
        watchFeatureEntries("home", (featureEntries, source, entryState = "ready") => {
          patchData(this, { featureEntries, entryState });
          const currentIds = safeCall(getHomePinnedTools, this.data.pinnedIds);
          this.syncPinnedCards(currentIds, featureEntries, this.data.discoverEntries);
          if (this._stopMeetups) this._stopMeetups();
          this._stopMeetups = null;
          if (entryState === "ready" && featureEntries.meetups === "visible" && this.data.isLoggedIn) {
            this._stopMeetups = watchNextMeetup(nextMeetup => patchData(this, { nextMeetup }));
          } else if (this.data.nextMeetup) {
            this.setData({ nextMeetup: null });
          }
          if (entryState === "ready" && this.data.manualJoinOpen) this.updateJoinPolicy(featureEntries.roomJoin);
        }),
        watchFeatureEntries("discover", discoverEntries => {
          patchData(this, { discoverEntries });
          this.syncPinnedCards(this.data.pinnedIds, this.data.featureEntries, discoverEntries);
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

    onHide() {
      this._websiteHidden = true;
      if (this._resumeTimer) clearTimeout(this._resumeTimer);
      if (this._stopMeetups) this._stopMeetups();
      this._stopMeetups = null;
      this._resumeLookup = null;
      this._resumeGeneration = (this._resumeGeneration || 0) + 1;
      this.stopHolidayCard();
      this.stopFeatureEntries();
      this.closeWebsiteDialog();
      if (this.data.customToolsOpen) this.setData({ customToolsOpen: false });
      this.entryVisible = false;
      if (this.data.manualJoinOpen || this.data.manualClosing) this.suspendManualJoin();
    },

    onUnload() {
      this._entryUnloaded = true;
    },

    stopHolidayCard() {
      if (this._stopHolidayCard) this._stopHolidayCard();
      this._stopHolidayCard = null;
    },

    resumeRoom() {
      if (!this.canOpenFeature("roomResume") || (this.data.recentRoom?.gameType === "threeCard" && !this.canOpenFeature("threeCard"))) return;
      if (this.data.recentRoom?.gameType === "holdem" && !this.canOpenFeature("holdem")) return;
      if (this.data.recentRoom?.gameType === "gomoku" && !this.canOpenFeature("gomoku")) return;
      if (this.data.recentRoom?.gameType === "xiangqi" && !this.canOpenFeature("xiangqi")) return;
      return this.validateRecentRoom(true);
    },

    canOpenFeature(key) {
      const status = this.data.featureEntries[key];
      return !status || canOpenFeatureEntry(status);
    },

    validateRecentRoom(navigate = false) {
      const recent = getRecentScoreRoom();
      if (!recent || this._websiteHidden || this._resumeNavigating) return;
      const battle = recent.credentialKind === "battle" ? require("../../utils/battle-api").session("home", recent.gameType) : null;
      const session = recent.credentialKind === "guest" ? getScoreSession(recent.roomId) : null;
      const accountToken = getAccessToken();
      const accountUser = getStoredUser();
      const accountId = accountUser && accountUser.id;
      const credential = recent.credentialKind === "account" ? { kind: "account", token: accountToken } : session && { kind: "guest", token: session.guestToken };
      if (!battle && !credential?.token) return;
      const generation = this._resumeGeneration;
      const snapshot = JSON.stringify(recent);
      const identityCurrent = () => {
        const user = getStoredUser();
        const activeSession = session && getScoreSession(recent.roomId);
        const identityMatches = getAccessToken() === accountToken && (user && user.id) === accountId && (battle ? battle.current() : session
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
      if (this._resumeTimer) clearTimeout(this._resumeTimer);
      const lookup = { current, navigate };
      this._resumeLookup = lookup;
      this.setData({ resumeBusy: navigate, resumeState: "checking", resumeError: "" });
      const discard = (message, keepSeat = false) => {
        // Removing the home placement may still allow resuming from Discover.
        clearRecentScoreRoom(recent.roomId, { keepSeat });
        const next = getRecentScoreRoom();
        const fallback = next && next.roomId !== recent.roomId ? next : null;
        this._joinReturn = null;
        this.setData({ recentRoom: fallback, joinedRoomName: "", resumeError: lookup.navigate ? message : "" });
        // A tap belongs to the room the user saw, never the older fallback.
        if (fallback) return this.validateRecentRoom();
      };
      lookup.promise = (async () => {
        try {
          const room = battle
            ? await battle.send({ action: "sync", code: recent.roomId, ...(recent.tableId ? { roomId: recent.tableId } : {}) })
            : await getScoreRoom(credential, recent.roomId);
          if (!current()) return;
          if (battle ? room.left || room.closed || room.final || room.phase === "result" : room.status !== "active" && room.status !== "waiting") {
            // Remove the active-room card, but keep the last statement accessible to guests.
            if (battle && recent.gameType === "threeCard" && room.final && wx.getStorageSync(battle.storage)?.code === room.code) {
              wx.setStorageSync(battle.storage, { code: room.code, final: true, tracked: true });
            }
            return discard("牌局已结束。");
          }
          if (battle) saveRecentBattleRoom(room, recent.gameType);
          else saveRecentScoreRoom(room, credential);
          const saved = getRecentScoreRoom();
          this.setData({ recentRoom: saved, resumeState: "ready" });
          const savedSnapshot = JSON.stringify(saved);
          if (room.idleUntil) {
            // Revalidate at the server deadline in case another player extended it.
            const delay = Math.max(3000, Math.min(600000, room.idleUntil - (room.now || Date.now())));
            this._resumeTimer = setTimeout(() => {
              if (identityCurrent() && JSON.stringify(getRecentScoreRoom()) === savedSnapshot) this.validateRecentRoom();
            }, delay);
          }
          if (lookup.navigate) {
            this._resumeNavigating = true;
            const route = room.gameType === "zhajinhua" ? "poker-room" : "room";
            const url = battle
              ? recent.gameType === "holdem" ? require("../../utils/holdem-link").resumePath(room.code, room.roomId)
              : (recent.gameType === "xiangqi" ? require("../../utils/xiangqi-link") : recent.gameType === "gomoku" ? require("../../utils/gomoku-link") : require("../../utils/battle-link")).resumePath(room.code)
              : `/pages/score/${route}/index?roomId=${encodeURIComponent(room.id)}${credential.kind === "account" ? "&identity=account" : ""}&from=resume`;
            wx.navigateTo({ url,
              fail: () => {
                if (identityCurrent() && JSON.stringify(getRecentScoreRoom()) === savedSnapshot) {
                  this._resumeNavigating = false;
                  this.setData({ resumeError: "打开牌局失败，请重试" });
                }
              } });
          }
        } catch (error) {
          if (!current()) return;
          const message = battle ? require("../../utils/battle-api").errorText(error) : getScoreErrorMessage(error);
          if (error.statusCode === 401 || error.statusCode === 403 || error.statusCode === 404) {
            return discard(message, ["gomoku", "xiangqi", "holdem"].includes(recent.gameType) && error.code === "mini_feature_restricted");
          }
          this.setData({ resumeState: "retry", resumeError: message });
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
          const holdemLinks = require("../../utils/holdem-link");
          const holdem = holdemLinks.inviteFrom(scannedValue);
          if (holdem) return wx.navigateTo({ url: holdemLinks.invitePath(holdem.invite, holdem.from) });
          const xiangqiLinks = require("../../utils/xiangqi-link");
          const xiangqi = xiangqiLinks.inviteFrom(scannedValue);
          if (xiangqi) return wx.navigateTo({ url: xiangqiLinks.invitePath(xiangqi.invite, xiangqi.from) });
          const chess = require("../../utils/gomoku-link");
          const gomoku = chess.inviteFrom(scannedValue);
          if (gomoku) return wx.navigateTo({ url: chess.invitePath(gomoku.invite, gomoku.from) });
          const links = require("../../utils/battle-link");
          const battle = links.inviteFrom(scannedValue);
          if (battle) return wx.navigateTo({ url: links.invitePath(battle.invite, battle.from) });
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

    openZombie() {
      if (!this.data.featureEntries.zombie || !this.canOpenFeature("zombie")) return;
      recordRecentTool("zombie");
      wx.navigateTo({ url: discoverPath("zombie") + "?from=home" });
    },

    openBattle() {
      if (!this.canOpenFeature("threeCard")) return;
      recordRecentTool("threeCard");
      wx.navigateTo({ url: discoverPath("threeCard") + "?from=home" });
    },
    openHoldem() {
      if (!this.canOpenFeature("holdem")) return;
      recordRecentTool("holdem");
      wx.navigateTo({ url: discoverPath("holdem") + "?from=home" });
    },

    openMeetups(event) {
      if (!this.canOpenFeature("meetups")) return;
      recordRecentTool("meetups");
      const create = event.currentTarget.dataset.create;
      const next = this.data.nextMeetup;
      let url = discoverPath("meetups") + "?from=home";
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

    openGiftLedger() {
      const status = this.data.discoverEntries && this.data.discoverEntries.giftLedger;
      if (status && !canOpenFeatureEntry(status)) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("giftLedger");
      wx.navigateTo({ url: discoverPath("giftLedger", Boolean(getAccessToken())) });
    },

    openParty() {
      const status = this.data.discoverEntries && this.data.discoverEntries.party;
      if (status && !canOpenFeatureEntry(status)) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("party");
      wx.navigateTo({ url: discoverPath("party") });
    },

    openCustomTools() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      const ids = Array.isArray(this.data.pinnedIds) && this.data.pinnedIds.length
        ? [...this.data.pinnedIds]
        : safeCall(getHomePinnedTools, ["notebook", "memes"]);
      const customState = typeof getHomeCustomizeState === "function"
        ? getHomeCustomizeState(ids, this.data.featureEntries || {}, this.data.discoverEntries || {})
        : { pinned: [], available: [] };
      this.setData({
        customToolsOpen: true,
        customDraftIds: customState.pinned.map(item => item.id),
        customPinnedList: customState.pinned,
        customAvailableList: customState.available,
      });
    },

    closeCustomTools() {
      if (!this.data.customToolsOpen) return;
      this.setData({ customToolsOpen: false });
    },

    applyCustomDraft(nextIds) {
      const customState = typeof getHomeCustomizeState === "function"
        ? getHomeCustomizeState(nextIds, this.data.featureEntries || {}, this.data.discoverEntries || {})
        : { pinned: [], available: [] };
      this.setData({
        customDraftIds: customState.pinned.map(item => item.id),
        customPinnedList: customState.pinned,
        customAvailableList: customState.available,
      });
    },

    movePinnedTool(event) {
      const index = Number(event.currentTarget.dataset.index);
      const delta = Number(event.currentTarget.dataset.delta);
      const list = [...(this.data.customDraftIds || [])];
      const target = index + delta;
      if (target < 0 || target >= list.length) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      [list[index], list[target]] = [list[target], list[index]];
      this.applyCustomDraft(list);
    },

    removePinnedTool(event) {
      const id = event.currentTarget.dataset.id;
      const list = (this.data.customDraftIds || []).filter(item => item !== id);
      if (!list.length) {
        wx.showToast({ title: "至少保留 1 个常用工具", icon: "none" });
        return;
      }
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.applyCustomDraft(list);
    },

    addPinnedTool(event) {
      const id = event.currentTarget.dataset.id;
      const list = [...(this.data.customDraftIds || [])];
      if (list.includes(id)) return;
      if (list.length >= 4) {
        wx.showToast({ title: "最多固定 4 个常用工具", icon: "none" });
        return;
      }
      if (haptics && haptics.tapLight) haptics.tapLight();
      list.push(id);
      this.applyCustomDraft(list);
    },

    resetCustomTools() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      const defaults = typeof resetHomePinnedTools === "function" ? resetHomePinnedTools() : ["notebook", "memes"];
      this.applyCustomDraft(defaults);
    },

    saveCustomTools() {
      const saved = typeof saveHomePinnedTools === "function"
        ? saveHomePinnedTools(this.data.customDraftIds)
        : (this.data.customDraftIds || ["notebook", "memes"]);
      this.setData({ customToolsOpen: false });
      this.syncPinnedCards(saved, this.data.featureEntries, this.data.discoverEntries);
      wx.showToast({ title: "首页常用工具已更新", icon: "none" });
    },

    openDiscover() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.triggerEvent("selecttab", { index: 1 });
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
      this.triggerEvent("selecttab", { index: 2 });
    },
  },
});
