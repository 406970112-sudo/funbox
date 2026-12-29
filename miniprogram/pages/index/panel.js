const { navigateTo } = require("../../utils/page-entry");
const tabPanel = require("../../utils/tab-panel");
const { offerUpdate } = require("../../utils/app-update");
const { ROOT: meetupRoot, watchNextMeetup } = require("../../utils/meetup-entry");
const { request } = require("../../utils/request");
const { getAccessToken, getStoredUser } = require("../../utils/auth");
const {
  battleFinished, hasBattleStatement, getRecentScoreRoom, saveRecentScoreRoom, saveRecentBattleRoom,
  clearRecentScoreRoom, getScoreSession,
} = require("../../utils/score-session");
const { getScoreRoom, getScoreErrorMessage } = require("../../utils/score-api");
const { manualJoinData, manualJoinMethods } = require("../../utils/manual-join");
const { getInteractionPreferences, reduceMotionEnabled, motionClass } = require("../../utils/ui-motion");
const {
  discoverPath,
  watchHolidayCard,
  recordRecentTool,
  getHomePinnedTools,
  saveHomePinnedTools,
  resetHomePinnedTools,
  resolveHomePinnedCards,
  HOME_PINNABLE_IDS, resolveHomeToolStatus, serverIds, makeEditor, updateEditor,
} = require("../../utils/discover-entries");
const { watchFeatureEntries, canOpenFeatureEntry, getFeatureEntriesSnapshot } = require("../../utils/feature-entries");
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
  const featureEntries = {};
  const discoverEntries = {};
  return {
    ...manualJoinData,
    homeEntry: true,
    motionClass: "",
    entryState: "loading",
    recentRoom: null,
    resumeBusy: false,
    resumeState: "checking",
    resumeError: "",
    checking: false,
    backendStatus: "idle",
    statusLabel: "检测中",
    backendMessage: "正在连接牌局服务…",
    isLoggedIn: false,
    userName: "游客",
    nickname: "",
    reduceMotion: false,
    nextMeetup: null,
    holidayCard: null,
    discoverSlide: 0,
    featureEntries,
    discoverEntries,
    pinnedIds: [],
    homePinnedCards: [],
    canCustomizeHome: false,
    customToolsOpen: false,
    defaultIds: [],
    layoutEditor: null,
    websiteUrl: "https://xwhub.cn",
    copyingWebsite: false,
    showWebsiteDialog: false,
    showGuideReceipt: false,
    showShareRules: false,
  };
}

Component({
  ...tabPanel,
  data: buildInitialHomeData(),

  observers: {
    "recentRoom, joining, manualJoinOpen, manualClosing, resumeBusy, customToolsOpen, showWebsiteDialog, showGuideReceipt, showShareRules"() {
      if (!this.data?.themePreview) offerUpdate();
    },
    "active, manualJoinOpen, manualClosing, featureEntries.roomJoin, showWebsiteDialog, customToolsOpen, showGuideReceipt, showShareRules"(
      active, open, closing, entry, website, tools, receipt, rules
    ) {
      if (this.data?.themePreview) return;
      const hidden = active && (website || tools || receipt || rules || ((open || closing) && entry === "visible"));
      this.getTabBar?.()?.syncState({ hidden: Boolean(hidden) });
    },
  },

  methods: {
    openThemeSettings() {
      if (!this.data.themePreview) navigateTo(wx, { url: "/pages/theme-settings/index" });
    },

    ...manualJoinMethods,

    renderThemePreview() {
      const home = getFeatureEntriesSnapshot("home");
      const token = getAccessToken();
      const prefs = getInteractionPreferences();
      patchData(this, {
        isLoggedIn: Boolean(token),
        userName: (token && getStoredUser()?.displayName) || "游客",
        reduceMotion: prefs.motion !== "full",
        motionClass: motionClass(prefs),
        featureEntries: home.entries,
        discoverEntries: getFeatureEntriesSnapshot("discover").entries,
        entryState: home.entryState,
        pinnedIds: getHomePinnedTools(),
        defaultIds: serverIds(home.layout),
      });
      this.syncPinnedCards();
    },

    onLoad() {
      patchData(this, buildInitialHomeData());
    },

    onShareRulesChange({ detail }) {
      this.setData({ showShareRules: detail.visible });
    },

    onGuideReceiptChange({ detail }) {
      this.setData({ showGuideReceipt: detail.visible });
    },

    syncHomeUser(token) {
      const user = token && safeCall(getStoredUser, null);
      this.syncManualJoinOwner?.(token, user);
      const displayName = user?.displayName || "";
      patchData(this, {
        isLoggedIn: Boolean(token),
        userName: displayName || "游客",
        nickname: this.data.nickname || displayName,
      });
    },

    onShow() {
      this._websiteHidden = false;
      this.entryVisible = true;
      this._resumeGeneration = (this._resumeGeneration || 0) + 1;
      this._resumeLookup = null;
      this._resumeNavigating = false;
      const token = safeCall(getAccessToken, "");
      const returning = this._stopFeatureEntries && this._entryToken === token && this.data.entryState !== "failed";
      this.syncHomeUser(token);
      if (!returning) {
        const prefs = safeCall(getInteractionPreferences, null);
        patchData(this, {
          recentRoom: null, nextMeetup: null, resumeError: "", resumeState: "checking",
          pinnedIds: safeCall(getHomePinnedTools, []),
          reduceMotion: prefs ? prefs.motion !== "full" : safeCall(reduceMotionEnabled, false),
          motionClass: typeof motionClass === "function" ? motionClass(prefs || undefined) : "",
        });
      }
      patchData(this, { resumeBusy: false, joinSucceeded: false });
      if (this._joinReturn || this.data.manualJoinOpen) this.restoreManualJoin();
      if (returning) {
        this.syncCardDetails(this.data.homePinnedCards);
        this.syncHomeActivity(true);
      } else this.retryEntries();
      return this._resumeLookup?.promise;
    },

    syncPinnedCards() {
      const { featureEntries, discoverEntries, pinnedIds, defaultIds, entryState, layoutEditor } = this.data;
      if (entryState !== "ready") {
        patchData(this, { homePinnedCards: [], canCustomizeHome: false, customToolsOpen: false, layoutEditor: null });
        this.syncCardDetails([]);
        return;
      }
      const resolve = ids => resolveHomePinnedCards(ids, featureEntries, discoverEntries);
      const personal = resolve(pinnedIds);
      const homePinnedCards = personal.length ? personal : resolve(defaultIds);
      const allowed = HOME_PINNABLE_IDS.filter(id => resolveHomeToolStatus(id, featureEntries, discoverEntries) !== "hidden");
      const patch = { homePinnedCards, canCustomizeHome: allowed.length > 1 || !!pinnedIds.length || !homePinnedCards.length };
      if (layoutEditor && !sameValue(allowed, layoutEditor.allowed)) {
        patch.layoutEditor = makeEditor(resolve(layoutEditor.ids).map(item => item.id), allowed);
      }
      patchData(this, patch);
      this.syncCardDetails(homePinnedCards);
    },

    retryEntries() {
      this.stopFeatureEntries();
      if (typeof watchFeatureEntries !== "function") return;
      this._entryToken = safeCall(getAccessToken, "");
      this._stopFeatureEntries = [
        watchFeatureEntries("home", (featureEntries, source, entryState = "ready", layout) => {
          const token = safeCall(getAccessToken, "");
          if (token !== this._entryToken) {
            this._entryToken = token;
            this.syncHomeUser(token);
          }
          const ready = entryState === "ready";
          patchData(this, { featureEntries, entryState, defaultIds: ready ? serverIds(layout) : [] });
          this.syncPinnedCards();
          this.syncHomeActivity();
        }, { tab: true }),
        watchFeatureEntries("discover", discoverEntries => {
          patchData(this, { discoverEntries });
          this.syncPinnedCards();
        }, { tab: true }),
      ];
    },

    // Watch only cards that are actually displayed, including after a local edit.
    syncCardDetails(cards) {
      if (this.data.themePreview) return;
      const shown = id => cards.some(item => item.id === id && item.status === "visible");
      if (!shown("holidays")) {
        this.stopHolidayCard();
        patchData(this, { holidayCard: null });
      } else if (this.entryVisible && !this._stopHolidayCard && typeof watchHolidayCard === "function") {
        this._stopHolidayCard = watchHolidayCard(this);
      }
      if (!this.data.isLoggedIn || !shown("meetups")) {
        this._stopMeetups?.();
        this._stopMeetups = null;
        patchData(this, { nextMeetup: null });
      } else if (this.entryVisible && !this._stopMeetups) {
        this._stopMeetups = watchNextMeetup(nextMeetup => patchData(this, { nextMeetup }));
      }
    },

    syncHomeActivity(returning = false) {
      const { featureEntries, entryState, recentRoom } = this.data;
      const ready = entryState === "ready";
      if (!ready || !this.canResumeRoom(recentRoom, featureEntries)) {
        patchData(this, { recentRoom: null, resumeError: "", resumeBusy: false });
      }
      if (!this.entryVisible) return;
      if (ready && (this.data.manualJoinOpen || this._joinReturn)) this.updateJoinPolicy(featureEntries.roomJoin);
      if (featureEntries.website !== "visible") this.closeWebsiteDialog();
      const room = ready && featureEntries.roomResume === "visible" ? getRecentScoreRoom() : null;
      if (!this.canResumeRoom(room, featureEntries)) {
        if (this._resumeTimer) clearTimeout(this._resumeTimer);
        this._resumeLookup = null;
        this._resumeGeneration++;
        patchData(this, { recentRoom: null, resumeError: "", resumeBusy: false });
      } else if (returning || this.data.recentRoom?.roomId !== room.roomId) {
        this.validateRecentRoom(false, room);
      }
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

    onHide({ tabSwitch = false } = {}) {
      this._websiteHidden = true;
      if (this._resumeTimer) clearTimeout(this._resumeTimer);
      if (this._stopMeetups) this._stopMeetups();
      this._stopMeetups = null;
      this._resumeLookup = null;
      this._resumeGeneration = (this._resumeGeneration || 0) + 1;
      this.stopHolidayCard();
      this.closeWebsiteDialog();
      patchData(this, { customToolsOpen: false, layoutEditor: null });
      this.entryVisible = false;
      if (this.data.manualJoinOpen || this.data.manualClosing) this.suspendManualJoin();
      if (!tabSwitch) this.onPageHidden();
    },

    onPageHidden() {
      this.stopFeatureEntries();
      patchData(this, {
        featureEntries: {}, discoverEntries: {}, entryState: "loading", homePinnedCards: [], canCustomizeHome: false,
        nextMeetup: null, recentRoom: null, resumeError: "",
      });
    },

    onUnload() {
      this._entryUnloaded = true;
    },

    stopHolidayCard() {
      if (this._stopHolidayCard) this._stopHolidayCard();
      this._stopHolidayCard = null;
    },

    canResumeRoom(recent, entries = this.data.featureEntries) {
      return !!recent && entries.roomResume === "visible" &&
        (recent.credentialKind !== "battle" || entries[recent.gameType] === "visible");
    },

    resumeRoom() {
      if (!this.canOpenFeature("roomResume")) return;
      const room = this.data.recentRoom;
      if (room?.credentialKind === "battle" && !this.canOpenFeature(room.gameType)) return;
      return this.validateRecentRoom(true);
    },

    canOpenFeature(key) {
      return canOpenFeatureEntry(this.data.featureEntries[key]);
    },

    validateRecentRoom(navigate = false, recent = getRecentScoreRoom()) {
      if (!this.canResumeRoom(recent) || this._websiteHidden || this._resumeNavigating) return;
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
        return !this._websiteHidden && this._resumeGeneration === generation && this.canResumeRoom(recent) && identityMatches;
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
      const keepReady = !navigate && this.data.resumeState === "ready" && sameValue(this.data.recentRoom, recent);
      patchData(this, { recentRoom: recent, resumeBusy: navigate, resumeState: keepReady ? "ready" : "checking", resumeError: "" });
      const discard = (message, keepSeat = false) => {
        // Removing the home placement may still allow resuming from Discover.
        clearRecentScoreRoom(recent.roomId, { keepSeat });
        const next = getRecentScoreRoom();
        const fallback = this.canResumeRoom(next) && next.roomId !== recent.roomId ? next : null;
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
          if (battle ? battleFinished(room) : room.status !== "active" && room.status !== "waiting") {
            // Remove the active-room card, but keep the last statement accessible to guests.
            if (battle && ["threeCard", "sichuan", "sangong", "joker"].includes(recent.gameType) && hasBattleStatement(room) &&
                wx.getStorageSync(battle.storage)?.code === room.code) {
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
              ? require("../../utils/battle-links").resumePath(recent.gameType, room)
              : `/pages/score/${route}/index?roomId=${encodeURIComponent(room.id)}${credential.kind === "account" ? "&identity=account" : ""}&from=resume`;
            navigateTo(wx, { url,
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
            return discard(message, ["gomoku", "xiangqi", "junqi", "holdem", "sichuan", "sangong", "joker"].includes(recent.gameType) && error.code === "mini_feature_restricted");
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

    copyWebsite() {
      if (this.data.copyingWebsite || this.data.showWebsiteDialog || !this.canOpenFeature("website")) return;
      this.setData({ copyingWebsite: true });
      wx.setClipboardData({
        data: this.data.websiteUrl,
        success: () => {
          wx.hideToast();
          this.setData({ copyingWebsite: false });
          if (this._websiteHidden || this.data.featureEntries.website !== "visible") return;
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

    openHomeCard(event) {
      const { id } = event.currentTarget.dataset;
      const item = this.data.homePinnedCards.find(card => card.id === id);
      if (!item) return;
      if (item.battle) return this.openBattleGame(id);
      if (id === "meetups") return this.openMeetups(event);
      if (id === "website") return this.copyWebsite();
      if (id === "giftLedger") return this.openGiftLedger();
      if (id === "holidays") return this.openHolidays();
      if (id === "party") return this.openParty();
      if (id === "notebook") return this.openNotebook();
      if (id === "memes") return this.openMemes();
      if (["fishing", "paws", "panda", "listening"].includes(id) && this.canOpenFeature(id)) {
        recordRecentTool(id);
        navigateTo(wx, { url: discoverPath(id) + "?from=home" });
      }
    },

    openBattleGame(id) {
      if (!this.canOpenFeature(id)) return;
      recordRecentTool(id);
      navigateTo(wx, { url: discoverPath(id) + "?from=home" });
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
      navigateTo(wx, { url });
    },

    openNotebook() {
      if (!this.canOpenFeature("notebook")) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("notebook");
      navigateTo(wx, { url: discoverPath("notebook", Boolean(getAccessToken())) });
    },

    openMemes() {
      if (!this.canOpenFeature("memes")) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("memes");
      navigateTo(wx, { url: discoverPath("memes") });
    },

    openGiftLedger() {
      const status = this.data.discoverEntries && this.data.discoverEntries.giftLedger;
      if (!canOpenFeatureEntry(status)) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("giftLedger");
      navigateTo(wx, { url: discoverPath("giftLedger", Boolean(getAccessToken())) });
    },

    openParty() {
      const status = this.data.discoverEntries && this.data.discoverEntries.party;
      if (status && !canOpenFeatureEntry(status)) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("party");
      navigateTo(wx, { url: discoverPath("party") });
    },

    openCustomTools() {
      if (!this.data.canCustomizeHome || this.data.entryState !== "ready") return;
      haptics.tapLight?.();
      const { homePinnedCards, featureEntries, discoverEntries } = this.data;
      const allowed = HOME_PINNABLE_IDS.filter(id => resolveHomeToolStatus(id, featureEntries, discoverEntries) !== "hidden");
      this.setData({
        customToolsOpen: true,
        layoutEditor: makeEditor(homePinnedCards.map(item => item.id), allowed),
      });
    },

    closeCustomTools() {
      if (this.data.customToolsOpen) this.setData({ customToolsOpen: false, layoutEditor: null });
    },

    changeLayout({ currentTarget }) {
      if (!this.data.layoutEditor) return;
      const { action, value } = currentTarget.dataset;
      this.setData({ layoutEditor: updateEditor(this.data.layoutEditor, action, value) });
    },

    resetCustomTools() {
      const { defaultIds, featureEntries, discoverEntries, layoutEditor } = this.data;
      if (!layoutEditor) return;
      const defaults = resolveHomePinnedCards(defaultIds, featureEntries, discoverEntries);
      const draft = makeEditor(defaults.map(item => item.id), layoutEditor.allowed);
      this.setData({ layoutEditor: { ...draft, restore: true } });
      wx.showToast({ title: "点完成后恢复默认布局", icon: "none" });
    },

    saveCustomTools() {
      const { layoutEditor, defaultIds, featureEntries, discoverEntries } = this.data;
      if (!layoutEditor || this.data.entryState !== "ready") return;
      const defaults = resolveHomePinnedCards(defaultIds, featureEntries, discoverEntries).map(item => item.id);
      const inherit = layoutEditor.restore || sameValue(layoutEditor.ids, defaults);
      const pinnedIds = inherit ? resetHomePinnedTools() : saveHomePinnedTools(layoutEditor.ids);
      if (!pinnedIds) return wx.showToast({ title: "保存失败，请重试", icon: "none" });
      this.setData({ customToolsOpen: false, layoutEditor: null, pinnedIds });
      this.syncPinnedCards();
      wx.showToast({ title: inherit ? "已恢复默认布局" : "已保存个人布局", icon: "none" });
    },

    openDiscover() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.triggerEvent("selecttab", { index: 1 });
    },

    openHolidays() {
      if (!this.canOpenFeature("holidays")) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (recordRecentTool) recordRecentTool("holidays");
      navigateTo(wx, { url: discoverPath("holidays") });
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
        navigateTo(wx, { url: "/pages/score/poker/index" });
      }
    },

    openGeneral() {
      if (this.canOpenFeature("general")) {
        if (haptics && haptics.tapLight) haptics.tapLight();
        navigateTo(wx, { url: "/pages/score/general/index" });
      }
    },

    openMahjong() {
      if (this.canOpenFeature("mahjong")) {
        if (haptics && haptics.tapLight) haptics.tapLight();
        navigateTo(wx, { url: "/pages/score/mahjong/index" });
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
