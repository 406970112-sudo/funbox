const { navigateTo } = require("./page-entry");
const {
  bindScoreParticipantAccount,
  cancelScoreRoom,
  reverseScoreGiftBatch,
  getScoreErrorMessage,
  getScoreRoom,
  issueScoreInviteCode,
  issueScoreInviteToken,
  joinScoreRoom,
  manageRemoval,
  previewScoreInvite,
  previewScoreInviteScene,
  settleScoreRoom,
  startScoreRoom,
} = require("./score-api");
const { clearSession, getAccessToken, getStoredUser } = require("./auth");
const haptics = require("./haptics");
const { dismissSheet, finishSheetClose } = require("./sheet-motion");
const { shouldCelebrate } = require("./ui-motion");
const { giftMethods, tableDraft } = require("./score-gifts");
const {
  clearHostRoomPassword,
  clearRecentScoreRoom,
  clearScoreSession,
  credentialForRoom,
  getHostRoomPassword,
  getScoreSession,
  markScoreRemoved,
  saveScoreSession,
  saveRecentScoreRoom,
} = require("./score-session");
const { buildInviteContent, buildScoreShare, preloadScoreCover } = require("./invite");
const { formatCNY, formatScore, parseYuanToCents } = require("./score-format");
const { connectScoreRealtime } = require("./score-realtime");
const { drawScoreQRCode, formatRoomCode, writeQrImageFile, removeQrImageFile } = require("./score-qr");
const { controls, readViewPreference, visibleHistory, MAHJONG_VIEW_STORAGE_KEY } = require("./score-controls");
const { calculateDraft, draftFields, boardRows, readDraft, writeDraft } = require("./score-editor");
const { giftHistory: deriveGiftHistory, canCancelRoom, settlementView, rematchRoute } = require("./score-ux");
const { motionPage, motionData } = require("./mahjong-motion");
const { deriveGeneralScoreMotion } = require("./general-score-motion");
const { handoverView, handoverData, createHandoverPage } = require("./mahjong-handover-host");
const { computeLeaderId, buildMahjongTableSeats, attachTugBars, rankedSettlementRows } = require("./score-visuals");
const { memberMethods, scoreRoster } = require("./room-members");

// Legacy waiting-room invites remain unchanged. V2 poker can also invite
// between hands, after the current frozen hand has finished and cleared.
function canInviteRoom(room) {
  return !!room && (room.status === "waiting" || (
    room.status === "active" && room.gameType === "zhajinhua" &&
    room.zhaJinHuaSettings && room.zhaJinHuaSettings.rulesVersion === 2 &&
    !room.currentZhaJinHuaHand
  ));
}

const REALTIME_ERRORS = {
  domain: "实时连接域名未获微信许可，请联系管理员检查小程序域名配置。",
  unauthorized: "房间身份已失效，请退出后重新进入房间。",
  forbidden: "实时连接被服务端拒绝，请更新小程序后重试。",
  tls: "无法建立安全连接，请检查手机时间或切换网络后重试。",
  timeout: "实时连接超时，请检查网络后重试。",
  network: "实时连接暂不可用，正在自动重连。",
};

function showModal(options) {
  return new Promise((resolve) => {
    wx.showModal({ ...options, success: resolve, fail: () => resolve({ confirm: false }) });
  });
}

function decodeOption(value) {
  const text = String(value == null ? "" : value);
  if (!text) return "";
  try {
    return decodeURIComponent(text);
  } catch (error) {
    return text;
  }
}

function getQrLargeSize() {
  let width = 375;
  let height = 667;
  try {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    width = info.windowWidth || width;
    height = info.windowHeight || height;
  } catch (error) {
    // Keep conservative defaults when window information is unavailable.
  }
  return Math.max(220, Math.min(360, Math.floor(width - 64), Math.floor(height * 0.58)));
}

module.exports = {
  ...memberMethods,
  ...motionPage,
  ...giftMethods,
  ...controls,
  ...createHandoverPage({ showModal, writeQrImageFile, removeQrImageFile }),
  data: {
    ...motionData,
    ...handoverData,
    isGeneral: false,
    generalScoreMotion: null,
    loading: true,
    busy: false,
    offline: false,
    networkSyncing: false,
    networkRecoveryError: "",
    settlementError: "",
    settlementCopyError: "",
    personalSettlementTitle: "",
    personalSettlementRows: [],
    settlementCopyText: "",
    errorMessage: "",
    actionError: "",
    canRetryLoad: false,
    feedback: "",
    giftReceipt: null,
    giftPending: false,
    giftChecking: false,
    canSettleNow: false,
    settleConfettiTrigger: 0,
    roomId: "",
    inviteToken: "",
    inviteScene: "",
    previewRoom: null,
    joinNeeded: false,
    joinNickname: "",
    joining: false,
    room: null,
    self: null,
    isHost: false,
    isLoggedIn: false,
    showAccountBinding: false,
    accountBound: false,
    bindingAccount: false,
    hostRoomPassword: "",
    formattedRoomCode: "",
    roomPasswordCopied: false,
    activePlayers: 0,
    canStart: false,
    startLabel: "至少 2 人才能开始",
    participants: [],
    vacantSeats: [],
    recipients: [],
    giftTotal: 0,
    giftPreview: "",
    giftError: "",
    giftRosterReview: "",
    canCancelRoom: false,
    canSubmitGifts: false,
    giftHistory: [],
    realtimeStatus: "connecting",
    realtimeError: "",
    syncWarning: "",
    qrSize: 78,
    qrLargeSize: 320,
    qrImageSrc: "",
    qrCodeLoading: false,
    qrCodeFailed: false,
    qrExpanded: false,
    settlementOpen: false,
    settlementDraftNotice: "",
    settlementRateInput: "",
    settlementRateValid: false,
    settlementRateError: "",
    settlementRows: [],
    settlementTransfers: [],
    hasSettlementTransfers: false,
    posterSheetOpen: false,
    scoreViewMode: "list",
    panel: "", expandedId: "", boardRows: [], compactBoard: false,
    quickSteps:[1,2,5,10], giftCount:0, scoreKeyboard:0,
    windNames:["东","南","西","北"], restoreDraft:null,
    historyMatches:[], filterId:"", historyLimit:20, seatPick:-1, seatOver:-1,
    mahjongTableSeats: [],
    tableSelectedRecipientId: "",
    giveTotalBumping: false,
    overtakeBanner: null,
    toastText: "",
    toastTone: "success",
    toastNonce: 0,
  },

  onLoad(options) {
    this.pageActive = true;
    this.pageVisible = true;
    this.startNetworkWatch();
    this.pageOptions = options || {};
    this.loadAccessToken = getAccessToken();
    if (options.scene) {
      this.prepareInviteScene(decodeOption(options.scene));
      return;
    }
    if (options.invite) {
      this.prepareInvite(decodeOption(options.invite));
      return;
    }
    if (!options.roomId) {
      this.setData({ loading: false, errorMessage: "缺少牌局信息。" });
      return;
    }
    this.justJoined = options.joined === "1";
    const roomId = decodeURIComponent(options.roomId);
    const credential = options.identity === "account" && this.loadAccessToken
      ? { kind: "account", token: this.loadAccessToken }
      : credentialForRoom(roomId, this.loadAccessToken);
    if (!credential) {
      this.setData({ loading: false, errorMessage: "尚未加入该牌局，请返回后重新加入。" });
      return;
    }
    this.credential = credential;
    this.setData({ roomId });
    this.loadRoom();
  },

  onShow() {
    this.pageVisible = true;
    this.startNetworkWatch();
    this.initMahjongMotion();
    this.setData({ isLoggedIn: Boolean(getAccessToken()) });
    if (this.credential && this.data.room) {
      this.startRealtime();
      this.startPolling();
      this.refreshRoom();
    }
  },

  onHide() {
    this.pageVisible = false;
    this._seatDrag = null;
    this.resetKeyboard();
    finishSheetClose(this);
    this.networkGeneration = (this.networkGeneration || 0) + 1;
    this.stopNetworkWatch();
    if (this.data.room) this.setData({ networkSyncing: true });
    this.networkStateChanged();
    this.stopRealtime();
    this.motionResuming = true;
    this.clearMahjongMotion();
    this.clearGiftReceipt();
    if (this.data.giftPending) this.needsGiftCheck = true;
    this.clearHandoverReceipt();
    this.stopQuickHold();
    if (this._overtakeTimer) clearTimeout(this._overtakeTimer);
    this._overtakeTimer = null;
    if (this._giftBumpTimer) clearTimeout(this._giftBumpTimer);
    this._giftBumpTimer = null;
    if (this._codeCopiedTimer) clearTimeout(this._codeCopiedTimer);
    this._codeCopiedTimer = null;
    if (this._pwdCopiedTimer) clearTimeout(this._pwdCopiedTimer);
    this._pwdCopiedTimer = null;
    this.setData({overtakeBanner: null, giveTotalBumping: false, roomPasswordCopied: false});
    if (this.data.isGeneral) this.clearGeneralScoreMotion();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  },

  onUnload() {
    this.pageActive = false;
    this.onHide();
    if (this.qrRenderTimer) clearTimeout(this.qrRenderTimer);
    removeQrImageFile(this.data.qrImageSrc);
    clearTimeout(this.handoverExpiryTimer);
    this.clearMahjongHandoverCode();
  },

  onPullDownRefresh() {
    const reload = this.data.room ? this.refreshRoom() : this.retryOpenRoom();
    Promise.resolve(reload).finally(() => wx.stopPullDownRefresh());
  },

  retryOpenRoom() {
    if (this.data.loading || this.data.joining) return;
    if (this.credential && this.data.roomId) return this.loadRoom();
    if (this.data.inviteScene) return this.prepareInviteScene(this.data.inviteScene);
    if (this.data.inviteToken) return this.prepareInvite(this.data.inviteToken);
  },

  async prepareInvite(inviteToken) {
    this.setData({ inviteToken, inviteScene: "", loading: true, errorMessage: "", canRetryLoad: false });
    return this.prepareInvitePreview(() => previewScoreInvite(inviteToken));
  },

  async prepareInviteScene(inviteScene) {
    this.setData({ inviteToken: "", inviteScene, loading: true, errorMessage: "", canRetryLoad: false });
    return this.prepareInvitePreview(() => previewScoreInviteScene(inviteScene));
  },

  async prepareInvitePreview(loadPreview) {
    try {
      const preview = await loadPreview();
      if (this.routePoker && this.routePoker(preview.room, true)) return;
      this.setRoomTheme(preview.room);
      const accountToken = getAccessToken();
      const savedSession = getScoreSession(preview.room.id);
      if (savedSession && savedSession.roomId === preview.room.id) {
        this.credential = credentialForRoom(preview.room.id, accountToken);
        this.setData({ roomId: preview.room.id, previewRoom: preview.room, joinNeeded: false });
        await this.loadRoom();
        return;
      }
      if (preview.selfParticipantId && accountToken) {
        this.credential = { kind: "account", token: accountToken };
        this.setData({ roomId: preview.room.id, previewRoom: preview.room });
        await this.loadRoom();
        return;
      }
      const user = getStoredUser();
      this.setData({
        loading: false,
        previewRoom: preview.room,
        joinNeeded: true,
        joinNickname: user && user.displayName ? user.displayName : "",
      });
    } catch (error) {
      this.setData({ loading: false, errorMessage: getScoreErrorMessage(error), canRetryLoad: Boolean(error.isNetworkError) });
    }
  },

  handleJoinField(event) {
    this.setData({ [event.currentTarget.dataset.field]: event.detail.value, errorMessage: "" });
  },

  async joinFromInvite() {
    if (this.data.joining || this.writesPaused() || !this.data.previewRoom) return;
    const displayName = this.data.joinNickname.trim();
    if (!displayName) {
      this.setData({ errorMessage: "请输入牌局内显示的昵称。" });
      return;
    }
    this.setData({ joining: true, errorMessage: "" });
    try {
      const inviteCredential = this.data.inviteScene
        ? { inviteScene: this.data.inviteScene }
        : { inviteToken: this.data.inviteToken };
      const result = await joinScoreRoom({
        ...inviteCredential,
        displayName,
      }, { roomId: this.data.previewRoom.id });
      saveScoreSession({
        roomId: result.room.id,
        guestToken: result.guestToken,
        participantId: result.actor.participantId,
      });
      this.credential = { kind: "guest", token: result.guestToken };
      this.setData({
        roomId: result.room.id,
        joinNeeded: false,
        previewRoom: null,
      });
      this.justJoined = true;
      await this.applyRoom(result.room);
    } catch (error) {
      this.setData({ errorMessage: getScoreErrorMessage(error) });
    } finally {
      this.setData({ joining: false });
    }
  },

  showClosedRoom(message) {
    const { roomId } = this.data;
    this.networkGeneration = (this.networkGeneration || 0) + 1;
    clearRecentScoreRoom(roomId);
    clearHostRoomPassword(roomId);
    this.stopRealtime();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.credential = null;
    this.setData({
      room: null, loading: false, canRetryLoad: false, errorMessage: message,
      inviteToken: "", qrExpanded: false, sheet: "", panel: "", settlementOpen: false,
      memberList: null, memberChoice: null, posterSheetOpen: false, handoverSheet: "", canManageMahjongHandover: false,
    });
  },

  async loadRoom(options) {
    if (!this.credential || !this.data.roomId || this.pageActive === false || this.pageVisible === false) return false;
    const generation = this.networkGeneration || 0;
    const motionBaseline = this.realtimeMotionBaseline;
    const current = () => generation === (this.networkGeneration || 0) && this.pageActive !== false && this.pageVisible !== false;
    const quiet = options && options.quiet;
    if (!quiet) this.setData({ loading: true, errorMessage: "", canRetryLoad: false });
    try {
      const room = await getScoreRoom(this.credential, this.data.roomId);
      if (!current()) return false;
      if (this.data.room && this.data.room.id === room.id && Number(room.version) < Number(this.data.room.version)) {
        if (this.data.networkSyncing) this.setData({ networkRecoveryError: "同步未完成，请重试同步最新记录。" });
        return false;
      }
      if (room.status === "cancelled" && room.idleUntil) {
        this.showClosedRoom("全员连续 10 分钟无操作，房间已自动关闭。");
        return false;
      }
      await this.applyRoom(room);
      if (!current()) return false;
      // A poll started before reconnect cannot establish its motion baseline.
      if (motionBaseline && this.realtimeMotionBaseline === motionBaseline && this.data.room?.id === room.id) {
        this.realtimeMotionBaseline = null;
      }
      this.setData({ syncWarning: "" });
      if (!this.data.offline) {
        this.setData({ networkSyncing: false, networkRecoveryError: "" });
        this.networkStateChanged();
        if (this.needsGiftCheck) await this.checkPendingGift();
        if (!current()) return false;
        this.maybeBindParticipantAccount();
        if (this.data.isHost && canInviteRoom(this.data.room)) {
          this.ensureInviteToken();
          this.ensureInviteCode({ automatic: true });
        }
      }
      return true;
    } catch (error) {
      if (!current()) return false;
      if (this.data.networkSyncing) this.setData({ networkRecoveryError: "同步失败，操作仍已暂停，请重试同步。" });
      if (quiet && this.data.room && error.isNetworkError) {
        this.setData({ syncWarning: "网络暂不稳定，正在重试同步，当前显示上次记录。" });
        return false;
      }
      if (error?.scoreCode === "score_member_removed") {
        const { room, roomId, previewRoom } = this.data;
        markScoreRemoved(roomId, this.credential, room?.code || previewRoom?.code);
        const message = "房主已将你移出房间。原有分数和记录保留，再次加入需经房主同意。";
        // The first invite opened after an offline removal can still have a
        // cached seat. Keep the invite so an approved player can rejoin here.
        if (!room && previewRoom && (this.data.inviteToken || this.data.inviteScene)) {
          clearRecentScoreRoom(roomId);
          this.credential = null;
          this.setData({ loading: false, joinNeeded: true, joinNickname: getStoredUser()?.displayName || "",
            errorMessage: "你已被移出房间。房主允许回房后，可在此重新加入。" });
          return false;
        }
        this.showClosedRoom(message);
        wx.showModal({ title: "你已被移出房间", content: message, showCancel: false, confirmText: "我知道了",
          success: () => { if (this.pageActive !== false && !this.credential) this.goHome(); } });
        return false;
      }
      if (error?.statusCode === 401 && this.credential?.kind === "guest") {
        clearScoreSession(this.data.roomId);
        if (this.data.room) {
          const deadline = this.data.room.idleUntil;
          this.showClosedRoom(deadline && Date.now() >= deadline
            ? "全员连续 10 分钟无操作，房间已自动关闭。"
            : "房间已关闭或身份已失效，请返回首页。");
          return false;
        }
      }
      this.setData({ errorMessage: getScoreErrorMessage(error), canRetryLoad: Boolean(error.isNetworkError) });
      if (!quiet) this.setData({ loading: false });
      return false;
    }
  },

  startNetworkWatch() {
    if (this.networkHandler || this.pageActive === false || this.pageVisible === false) return;
    const epoch = this.networkWatchEpoch = (this.networkWatchEpoch || 0) + 1;
    let receivedEvent = false;
    const current = () => this.networkWatchEpoch === epoch && this.pageActive !== false && this.pageVisible !== false;
    this.networkHandler = result => {
      if (!current()) return;
      receivedEvent = true;
      this.handleNetwork(result);
    };
    if (wx.onNetworkStatusChange) wx.onNetworkStatusChange(this.networkHandler);
    if (wx.getNetworkType) wx.getNetworkType({ success: result => {
      if (current() && !receivedEvent) this.handleNetwork({ isConnected: result.networkType !== "none" });
    } });
  },

  stopNetworkWatch() {
    this.networkWatchEpoch = (this.networkWatchEpoch || 0) + 1;
    if (this.networkHandler && wx.offNetworkStatusChange) wx.offNetworkStatusChange(this.networkHandler);
    this.networkHandler = null;
  },

  networkStateChanged() {
    if (this.updatePoker) this.updatePoker();
    if (this.data.handoverSheet === "seat" && !this.writesPaused()) this.syncMahjongHandoverSheet();
  },

  async handleNetwork(result) {
    if (this.pageActive === false || this.pageVisible === false) return false;
    if (!result.isConnected) {
      this.networkGeneration = (this.networkGeneration || 0) + 1;
      this.setData({ offline: true, networkSyncing: true, networkRecoveryError: "" });
      if (this.data.isGeneral) this.clearGeneralScoreMotion();
      if (this.data.giftPending) this.needsGiftCheck = true;
      this.networkStateChanged();
      return false;
    }
    const recovering = this.data.offline || this.data.networkSyncing;
    if (!recovering) return true;
    if (this.data.offline) this.networkGeneration = (this.networkGeneration || 0) + 1;
    this.setData({ offline: false, networkSyncing: true, networkRecoveryError: "" });
    this.networkStateChanged();
    if (!this.credential && !this.data.room) {
      // An unjoined invitation has no prior seat snapshot to reconcile.
      this.setData({ networkSyncing: false });
      return true;
    }
    return this.refreshRoom();
  },

  writesPaused() {
    return this.data.offline || this.data.networkSyncing || this.pageActive === false || this.pageVisible === false ||
      this._tplRuntime?.entryBlocked?.() === true;
  },

  retryNetworkSync() {
    if (!this.data.offline) return this.refreshRoom();
  },

  refreshRoom() {
    if (!this.credential || !this.data.roomId) return Promise.resolve(false);
    if (this.refreshPromise) {
      this.refreshQueued = true;
      return this.refreshPromise;
    }
    this.refreshQueued = false;
    this.refreshPromise = this.loadRoom({ quiet: true }).finally(() => {
      this.refreshPromise = null;
      if (this.refreshQueued) {
        this.refreshQueued = false;
        this.refreshRoom();
      }
    });
    return this.refreshPromise;
  },

  async changeRoomMember(action, id) {
    const { room, isHost, memberList, lookState } = this.data;
    if (!room || !isHost || memberList?.version !== room.version || this.writesPaused() || lookState) return false;
    this.setData({ busy: true });
    this.updatePoker?.();
    try {
      const updated = await manageRemoval(this.credential, room, id, action);
      if (this.pageActive === false || this.data.room?.id !== room.id) return false;
      await this.applyRoom(updated);
      return true;
    } catch (error) {
      if (error.snapshot) await this.applyRoom(error.snapshot);
      else await this.refreshRoom();
      this.setData({ memberChoice: null, memberError: getScoreErrorMessage(error) });
      return false;
    } finally {
      this.setData({ busy: false });
      this.updatePoker?.();
    }
  },

  async applyRoom(room) {
    if (this.routePoker && this.routePoker(room, false)) return false;
    if (this.data.room && this.data.room.id === room.id && Number(room.version) < Number(this.data.room.version)) {
      return false;
    }
    saveRecentScoreRoom(room, this.credential);
    const previousRoom = this.data.room;
    if (previousRoom?.id !== room.id) preloadScoreCover(room.gameType);
    this.setRoomTheme(room);
    const isGeneral = room.gameType === "generic";
    const participantMap = {};
    room.participants.forEach((participant) => {
      participantMap[participant.id] = participant;
    });
    const selfID = this.currentParticipantId(room);
    const self = participantMap[selfID] || null;
    const isHost = Boolean(self && self.role === "host" && self.status !== "left");
    const isLoggedIn = Boolean(getAccessToken());
    const accountBound = Boolean(self && self.userId);
    const showAccountBinding = Boolean(this.credential && this.credential.kind === "guest" && self && self.status === "active");
    let hostRoomPassword = isHost ? getHostRoomPassword(room.id) : "";
    if (isHost && (room.status === "settled" || room.status === "cancelled")) {
      clearHostRoomPassword(room.id);
      hostRoomPassword = "";
    }
    const activeParticipants = room.participants.filter((participant) => participant.status === "active");
    const activePlayers = activeParticipants.length;
    const seatMarks = ["東", "南", "西", "北"];
    const joinOrder = (left, right) => String(left.joinedAt).localeCompare(String(right.joinedAt));
    const seatOrder = Object.fromEntries(activeParticipants.slice().sort(joinOrder).map((person, index) => [
      person.id, (room.gameType === "mahjong" && Number(person.mahjongSeat)) || index + 1,
    ]));
    const participants = activeParticipants.slice()
      .sort((left, right) => right.totalPoints - left.totalPoints || String(left.joinedAt).localeCompare(String(right.joinedAt)))
      .map((participant, index) => ({
        ...participant,
        rank: index + 1,
        rankClass: index < 3 ? `rank-${index + 1}` : "",
        seatOrder: seatOrder[participant.id],
        seatMark: isGeneral ? (Array.from((participant.displayName || "").trim())[0] || "友")
          : seatMarks[seatOrder[participant.id] - 1] || String(seatOrder[participant.id]),
        scoreText: formatScore(participant.totalPoints),
        isSelf: participant.id === selfID,
      }));
    const vacantSeats = Array.from({ length: isGeneral ? 0 : Math.max(0, room.maxPlayers - activePlayers) }, (_, index) => ({
      key: `vacant-${index}`,
      mark: seatMarks[activePlayers + index] || "＋",
    }));
    const restored = !previousRoom && room.gameType !== "zhajinhua" ? this.restorePendingGift(room, selfID) : null;
    if (this.giftOperation && (room.status !== "active" || self?.status === "left")) {
      this.releaseGift(this.giftOperation);
      this.setData({ busy: false });
    }
    const previousDrafts = new Map(this.data.recipients.map(person => [person.id, person.pointsInput]));
    const recipients = room.status === "active" && self?.status !== "left"
      ? participants.filter((participant) => participant.id !== selfID)
        .sort((left, right) => room.gameType === "mahjong" && (left.mahjongSeat || right.mahjongSeat)
          ? left.seatOrder - right.seatOrder : joinOrder(left, right) || String(left.id).localeCompare(String(right.id)))
        .map((participant) => ({
        ...participant,
        pointsInput: restored?.get(participant.id) || previousDrafts.get(participant.id) || "",
      }))
      : [];
    const restoreDraft = readDraft(this, room, selfID, recipients, this.data.giftPending);
    const currentIds = new Set(recipients.map(person => person.id));
    const removed = this.data.recipients.filter(person => !currentIds.has(person.id));
    if (removed.length) this.resetGiftEdits();
    const handover = handoverView(room, self, participants, isHost);
    let giftRosterReview = self?.status === "left" ? "" : this.data.giftRosterReview;
    if (room.gameType === "mahjong" && room.status === "active" && previousRoom?.id === room.id && !handover.departedSeat) {
      const previousRecipients = this.data.recipients;
      if (removed.length && previousRecipients.some(person => String(person.pointsInput || "").trim())) {
        const removedDrafts = removed.filter(person => String(person.pointsInput || "").trim()).map(person => person.displayName);
        giftRosterReview = removedDrafts.length
          ? `牌友已更换，给 ${removedDrafts.join("、")} 的草稿已清除。请核对本次给分。`
          : "牌友已更换，已有草稿仍按原对象保留。请核对本次给分。";
      }
    }
    const settlementRows = room.settlement
      ? rankedSettlementRows(room.gameType, room.settlement.balances).map((balance) => ({
        ...balance,
        name: participantMap[balance.participantId]?.displayName || "玩家",
        scoreText: formatScore(balance.totalPoints),
        amountText: formatCNY(balance.amountCents),
      }))
      : room.participants.filter(p => room.gameType !== "mahjong" || p.status !== "left").map((participant) => ({
        participantId: participant.id,
        name: participant.displayName,
        totalPoints: participant.totalPoints,
        amountCents: participant.amountCents,
        scoreText: formatScore(participant.totalPoints),
        amountText: "",
      }));
    const settlementTransfers = room.settlement
      ? room.settlement.transfers.map((transfer, index) => ({
        ...transfer,
        key: `${transfer.fromParticipantId}-${transfer.toParticipantId}-${index}`,
        fromName: participantMap[transfer.fromParticipantId]?.displayName || "玩家",
        toName: participantMap[transfer.toParticipantId]?.displayName || "玩家",
        amountText: formatCNY(transfer.amountCents),
      }))
      : [];
    const giftHistory = deriveGiftHistory(room.giftBatches || [], participantMap, isHost && room.status === "active");
    const draft = calculateDraft(recipients);
    const expandedId = recipients.some(p => p.id === this.data.expandedId) ? this.data.expandedId : "";
    const freeze = isGeneral && !!(expandedId || draft.count);
    if (!previousRoom) {
      let compactBoard = false;
      try { compactBoard = wx.getStorageSync("funboxCompactBoardV1") === true; } catch (_) {}
      this.setData({scoreViewMode:isGeneral ? "list" : readViewPreference(), compactBoard});
    }
    const alreadySeen = new Set((previousRoom?.mahjongHandovers || []).map(item => item.id));
    const handoverReceipt = previousRoom?.id === room.id && previousRoom.status === "active" && room.status === "active" &&
      Number(room.version) > Number(previousRoom.version) && !this.motionResuming && !this.realtimeMotionBaseline && !this.writesPaused()
      ? handover.handoverHistory?.find(item => !alreadySeen.has(item.id)) : null;

    const enhancedParticipants = attachTugBars(participants);
    const mahjongTableSeats = room.gameType === "mahjong" ? tableDraft(buildMahjongTableSeats(enhancedParticipants, selfID), recipients) : [];
    const currentSelectedRecipientId = recipients.some((r) => r.id === this.data.tableSelectedRecipientId)
      ? this.data.tableSelectedRecipientId
      : (recipients[0] ? recipients[0].id : "");

    const prevLeader = previousRoom && previousRoom.id === room.id && previousRoom.status === "active"
      ? computeLeaderId(this.data.participants)
      : null;
    const nextLeader = room.status === "active" ? computeLeaderId(enhancedParticipants) : null;
    const liveChange = previousRoom?.id === room.id && previousRoom?.status === "active" &&
      Number(room.version) === Number(previousRoom.version) + 1 && !this.motionResuming &&
      !this.realtimeMotionBaseline && !this.writesPaused();
    const settledNow = liveChange && room.status === "settled";
    // The sender already gets a receipt, including when a push beats the POST.
    const announceLeader = liveChange && room.status === "active" &&
      !this.giftOperation && !this.data.giftReceipt && !this.data.busy &&
      prevLeader && nextLeader && prevLeader.id !== nextLeader.id;

    this.setData({
      loading: false,
      errorMessage: this.data.canRetryLoad ? "" : this.data.errorMessage,
      canRetryLoad: false,
      room,
      ...handover,
      self,
      isHost,
      isLoggedIn,
      showAccountBinding,
      accountBound,
      hostRoomPassword,
      formattedRoomCode: formatRoomCode(room.code),
      activePlayers,
      canStart: activePlayers >= 2,
      startLabel: activePlayers >= 2 ? (isGeneral ? "开始记分" : "开始牌局") : "至少 2 人才能开始",
      ...(isGeneral ? this.prepareGeneralScoreMotion(previousRoom, room, enhancedParticipants) : {}),
      participants: enhancedParticipants,
      memberList: isHost && ["waiting", "active"].includes(room.status) ? scoreRoster(room, participants) : null,
      ...((!isHost || !["waiting", "active"].includes(room.status)) && this.data.sheet === "roomMembers"
        ? { sheet: "", memberChoice: null } : {}),
      waitingPlayers: room.status === "waiting" ? participants.slice().sort((a,b) => a.seatOrder - b.seatOrder) : [],
      boardRows: isGeneral ? boardRows(enhancedParticipants,recipients,this.data.boardRows,freeze) : [],
      editingBoard:freeze, expandedId, restoreDraft,
      quickSteps:room.quickSteps?.length === 4 ? room.quickSteps : [1,2,5,10],
      historyMatches:this.data.panel === "history" ? visibleHistory(giftHistory,this.data.filterId) : [],
      ...((room.status !== "active" && room.status !== "waiting" && this.data.panel !== "history") || (room.status !== "waiting" && this.data.panel === "seats") ? {panel:""} : {}),
      mahjongTableSeats,
      tableSelectedRecipientId: currentSelectedRecipientId,
      vacantSeats,
      recipients,
      giftHistory,
      ...settlementView(room, self && self.id),
      canCancelRoom: !handover.handoverHistory?.length && canCancelRoom(room, isHost),
      canSettleNow: Boolean(isHost && (giftHistory.length || handover.handoverHistory?.length)),
      settlementRows,
      settlementTransfers,
      hasSettlementTransfers: settlementTransfers.length > 0,
      ...draftFields(draft),
      giftRosterReview,
      giftError: this.data.giftError || draft.error,
      canSubmitGifts: draft.valid && !giftRosterReview && !this.data.giftPending,
      realtimeStatus: this.data.realtimeStatus,
      qrExpanded: canInviteRoom(room) ? this.data.qrExpanded : false,
      settlementOpen: room.status === "active" && isHost ? this.data.settlementOpen : false,
      ...(settledNow && shouldCelebrate() ? { settleConfettiTrigger: Date.now() } : {}),
    });
    if (removed.length && room.status === "active") writeDraft(this,recipients);
    if (this.data.scoreKeyboard && (!recipients.length || (isGeneral && !expandedId))) this.resetKeyboard();
    if (this.data.giftReceipt?.batchId && !giftHistory.some(item => item.id === this.data.giftReceipt.batchId && !item.reversed)) this.clearGiftReceipt();
    if (announceLeader && room.gameType === "mahjong") {
      if (shouldCelebrate()) this.showOvertakeBanner(nextLeader.name, nextLeader.pts, "mahjong");
      else this.showRoomToast(nextLeader.name + " 登顶雀神 +" + nextLeader.pts + " 分");
    } else if (announceLeader && room.gameType === "generic" && nextLeader.pts >= 10) {
      if (shouldCelebrate()) this.showOvertakeBanner(nextLeader.name, nextLeader.pts, "generic");
      else this.showRoomToast(nextLeader.name + " 跃居榜首 +" + nextLeader.pts + " 分");
    }
    if (settledNow) {
      if (room.gameType !== "mahjong" && !this.data.reducedMotion) this.playSettlementMotion();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    }
    this.updateMahjongMotion(previousRoom, room, participants);
    if (room.gameType === "mahjong") this.syncMahjongHandoverSheet();
    if (handoverReceipt) this.showHandoverReceipt(handoverReceipt);
    if (this.justJoined && room.gameType === "mahjong") {
      this.justJoined = false;
      this.showMahjongNotice("加入成功，已为你入座", { motionScene: this.data.reducedMotion ? "" : "joined" }, 650);
    }
    if (isHost && room.status === "active" && this.data.settlementOpen) {
      this.updateSettlementPreview(this.data.settlementRateInput);
    }
    this.lastRoomSyncAt = Date.now();
    if (this.needsGiftCheck && !this.writesPaused()) await this.checkPendingGift();
    this.maybeBindParticipantAccount();
    this.startRealtime();
    this.startPolling();
    if (isHost && canInviteRoom(room) && !this.writesPaused()) {
      await this.ensureInviteToken();
      this.ensureInviteCode({ automatic: true });
    }
    return true;
  },

  currentParticipantId(room) {
    const session = getScoreSession(room.id);
    return room.selfParticipantId || (session && session.roomId === room.id && this.credential && this.credential.kind === "guest" && this.credential.token === session.guestToken ? session.participantId : "");
  },

  openAccountLogin() {
    if (this.data.bindingAccount) return;
    this.accountBindingPaused = false;
    navigateTo(wx, { url: "/pages/auth/index" });
  },

  setRoomTheme(room) {
    if ((room.gameType === "mahjong" || room.gameType === "generic") && !this.motionInitialized) {
      this.motionInitialized = true;
      this.initMahjongMotion();
    }
    const isGeneral = room.gameType === "generic";
    this.setData({ isGeneral, settlementRateText: formatCNY(room.centsPerPoint) });
    if (wx.setNavigationBarTitle && room.gameType !== "zhajinhua" &&
        this.pageVisible !== false && (!this._tplRuntime || this._tplRuntime.live())) {
      wx.setNavigationBarTitle({ title: isGeneral ? "通用记分" : "麻将牌局" });
    }
  },

  prepareGeneralScoreMotion(previous, room, participants) {
    const visible = this.pageVisible !== false && this.pageActive !== false;
    const paused = this.data.reducedMotion || this.data.offline || this.data.networkSyncing ||
      this.motionResuming || this.realtimeMotionBaseline || !visible;
    if (visible && !this.data.offline) this.motionResuming = false;
    if (!paused && previous?.id === room.id && previous.version === room.version) return {};

    // A burst of updates should settle on the latest scores without stacking animations.
    const wasPlaying = this.generalScoreMotionTimer != null;
    if (wasPlaying) clearTimeout(this.generalScoreMotionTimer);
    this.generalScoreMotionTimer = null;
    const generalScoreMotion = paused || wasPlaying ? null
      : deriveGeneralScoreMotion(previous, room, this.data.participants, participants);
    if (generalScoreMotion) {
      this.generalScoreMotionTimer = setTimeout(() => this.clearGeneralScoreMotion(), 720);
    }
    return { generalScoreMotion };
  },

  clearGeneralScoreMotion() {
    if (this.generalScoreMotionTimer != null) clearTimeout(this.generalScoreMotionTimer);
    this.generalScoreMotionTimer = null;
    if (this.data.generalScoreMotion) this.setData({ generalScoreMotion: null });
  },

  maybeBindParticipantAccount() {
    if (this.accountBindingPaused || this.writesPaused()) return;
    if (!this.credential || this.credential.kind !== "guest" || !this.data.room) return;
    if (!this.data.showAccountBinding || this.data.accountBound || this.data.bindingAccount) return;
    if (!getAccessToken()) return;
    this.bindParticipantAccount();
  },

  async bindParticipantAccount() {
    if (this.writesPaused() || !this.credential || this.credential.kind !== "guest" || !this.data.room || this.data.bindingAccount) return;
    if (!getAccessToken()) {
      this.openAccountLogin();
      return;
    }
    this.accountBindingPaused = false;
    this.setData({ bindingAccount: true, errorMessage: "" });
    try {
      const room = await bindScoreParticipantAccount(this.data.room.id, this.credential.token);
      await this.applyRoom(room);
    } catch (error) {
      if (error && error.statusCode === 401) {
        clearSession();
        this.setData({ isLoggedIn: false });
      } else {
        this.accountBindingPaused = true;
      }
      this.setData({ errorMessage: getScoreErrorMessage(error) });
    } finally {
      this.setData({ bindingAccount: false });
    }
  },

  async ensureInviteToken() {
    if (this.writesPaused() || !this.credential || !this.data.isHost || !canInviteRoom(this.data.room) || this.data.inviteToken || this.inviteTokenPending) return;
    this.inviteTokenPending = true;
    try {
      const inviteToken = this.data.inviteToken || await issueScoreInviteToken(this.credential, this.data.room.id);
      this.setData({ inviteToken }, () => this.renderInviteCode(
        this.data.qrExpanded ? "roomQrLarge" : "roomQr",
        this.data.qrExpanded ? this.data.qrLargeSize : this.data.qrSize
      ));
    } catch (error) {
      if (this.data.isHost) this.setData({ feedback: getScoreErrorMessage(error) });
    } finally {
      this.inviteTokenPending = false;
    }
  },

  async ensureInviteCode(options) {
    if (this.writesPaused() || !this.credential || !this.data.isHost || !this.data.room || !canInviteRoom(this.data.room)) return;
    if (this.data.qrImageSrc || this.data.qrCodeLoading || (options && options.automatic && this.data.qrCodeFailed) || !this.data.room.id) return;
    this.setData({ qrCodeLoading: true, qrCodeFailed: false });
    try {
      const result = await issueScoreInviteCode(this.credential, this.data.room.id);
      if (!result || !result.imageBase64) throw new Error("缺少微信邀请码图片。");
      const filePath = await writeQrImageFile(result.imageBase64, this.data.room.id, result.mediaType);
      if (this.pageActive === false || !this.data.room || !canInviteRoom(this.data.room)) {
        removeQrImageFile(filePath);
        if (this.pageActive !== false) this.setData({ qrCodeLoading: false });
        return;
      }
      const previousFile = this.data.qrImageSrc;
      this.setData({ qrImageSrc: filePath, qrCodeLoading: false, feedback: "" });
      removeQrImageFile(previousFile);
      if (this.qrRenderTimer) clearTimeout(this.qrRenderTimer);
    } catch (error) {
      if (this.pageActive === false) return;
      this.setData({
        qrCodeLoading: false,
        qrCodeFailed: true,
        feedback: "微信邀请码暂不可用，已切换备用二维码；也可转发邀请或使用房间码加入。",
      });
      this.renderInviteCode(this.data.qrExpanded ? "roomQrLarge" : "roomQr", this.data.qrExpanded ? this.data.qrLargeSize : this.data.qrSize);
    }
  },

  renderInviteCode(canvasId, size) {
    if (!this.data.inviteToken || this.data.qrImageSrc || !this.data.qrCodeFailed || this.data.qrCodeLoading) return;
    const targetExpanded = canvasId === "roomQrLarge";
    if (this.qrRenderTimer) clearTimeout(this.qrRenderTimer);
    this.qrRenderTimer = setTimeout(() => {
      if (!this.data.inviteToken || this.data.qrImageSrc || !this.data.qrCodeFailed || this.data.qrCodeLoading || this.data.qrExpanded !== targetExpanded) return;
      try {
        drawScoreQRCode(this, canvasId, buildInviteContent(this.data.inviteToken), size);
      } catch (error) {
        this.setData({ feedback: "二维码生成失败，请使用房间码加入。" });
      }
    }, 60);
  },

  toggleQrExpanded() {
    if (!this.data.inviteToken && !this.data.qrImageSrc) return;
    const qrExpanded = !this.data.qrExpanded;
    const patch = { qrExpanded };
    if (qrExpanded) patch.qrLargeSize = getQrLargeSize();
    this.setData(patch, () => {
      if (this.data.qrImageSrc) return;
      this.renderInviteCode(
        qrExpanded ? "roomQrLarge" : "roomQr",
        qrExpanded ? this.data.qrLargeSize : this.data.qrSize
      );
    });
  },

  closeQrExpanded() {
    if (!this.data.qrExpanded) return;
    this.setData({ qrExpanded: false }, () => {
      if (!this.data.qrImageSrc) this.renderInviteCode("roomQr", this.data.qrSize);
    });
  },

  showRoomToast(text, tone = "success") {
    this.setData({ toastText: text, toastTone: tone, toastNonce: (this.data.toastNonce || 0) + 1 });
  },

  showOvertakeBanner(name, pts, gameType = "generic") {
    if (this._overtakeTimer) clearTimeout(this._overtakeTimer);
    if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    const isMahjong = gameType === "mahjong";
    this.setData({
      overtakeBanner: { name, pts, isMahjong },
      settleConfettiTrigger: Date.now(),
    });
    this._overtakeTimer = setTimeout(() => {
      this._overtakeTimer = null;
      if (this.pageActive !== false) this.setData({ overtakeBanner: null });
    }, isMahjong ? 2400 : 2100);
  },

  switchScoreViewMode(event) {
    const mode = event.currentTarget.dataset.mode === "table" ? "table" : "list";
    if (mode === this.data.scoreViewMode) return;
    this.stopQuickHold();
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ scoreViewMode: mode });
    try { wx.setStorageSync(MAHJONG_VIEW_STORAGE_KEY, mode); } catch (_) {}
  },

  selectTableSeat(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.busy || this.data.giftPending || !id || id === this.data.tableSelectedRecipientId ||
        !this.data.recipients.some(person => person.id === id)) return;
    this.stopQuickHold();
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ tableSelectedRecipientId: id });
  },

  triggerGiftBump() {
    if (this.data.reducedMotion) return;
    if (this._giftBumpTimer) clearTimeout(this._giftBumpTimer);
    this.setData({ giveTotalBumping: true });
    this._giftBumpTimer = setTimeout(() => {
      this._giftBumpTimer = null;
      if (this.pageActive !== false) this.setData({ giveTotalBumping: false });
    }, 260);
  },

  copyRoomCode() {
    if (!this.data.room?.code) return;
    wx.setClipboardData({
      data: this.data.room.code,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        if (this.data.room?.gameType === "mahjong") {
          this.showMahjongNotice("房间码已复制", { roomCodeCopied: true }, 1000);
          return;
        }
        if (this._codeCopiedTimer) clearTimeout(this._codeCopiedTimer);
        this.setData({ roomCodeCopied: true });
        this.showRoomToast("房间码已复制", "success");
        this._codeCopiedTimer = setTimeout(() => {
          this._codeCopiedTimer = null;
          if (this.pageActive !== false) this.setData({ roomCodeCopied: false });
        }, 1200);
      },
    });
  },

  copyRoomPassword() {
    const password = this.data.hostRoomPassword;
    if (!password) return;
    wx.setClipboardData({
      data: password,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        if (this._pwdCopiedTimer) clearTimeout(this._pwdCopiedTimer);
        this.setData({ roomPasswordCopied: true });
        this.showRoomToast("房间密码已复制", "success");
        this._pwdCopiedTimer = setTimeout(() => {
          this._pwdCopiedTimer = null;
          if (this.pageActive !== false) this.setData({ roomPasswordCopied: false });
        }, 1200);
      },
    });
  },

  async confirmRoomAction(title, content, operation) {
    if (this.data.busy || this.writesPaused() || !this.data.room) return;
    const reviewed = this.data.room;
    this.setData({ busy: true, errorMessage: "", actionError: "" });
    try {
      const result = await showModal({ title, content, confirmText: "确认", confirmColor: "#2d5bff", cancelText: "再想想" });
      if (!result.confirm) return;
      if (this.writesPaused()) { this.setData({ actionError: "网络中断或尚未完成同步，请稍后重试。" }); return; }
      if (!this.data.room || this.data.room.id !== reviewed.id || this.data.room.version !== reviewed.version) {
        this.setData({ errorMessage: "房间状态已变化，请重新核对后操作。", actionError: "房间状态已变化，请重新核对后操作。" });
        return;
      }
      await operation(reviewed);
    } catch (error) {
      if (error && error.snapshot) await this.applyRoom(error.snapshot);
      this.setData({ errorMessage: getScoreErrorMessage(error), actionError: getScoreErrorMessage(error) });
    } finally { this.setData({ busy: false }); }
  },

  async startRoom() {
    if (this.data.busy || this.writesPaused() || !this.data.isHost || !this.data.canStart || !this.data.room || this.data.room.status !== "waiting") return;
    const start = async room => { await this.applyRoom(await startScoreRoom(this.credential, room)); this.setData({ feedback: "牌局已开始，可以给分了。" }); };
    if (this.data.room.gameType === "mahjong" && this.data.activePlayers < 4) {
      return this.confirmRoomAction(`以当前 ${this.data.activePlayers} 人开始？`, "本局成员将在开局后固定。四人开局可在牌局中交接座位。", start);
    }
    this.setData({ busy: true, errorMessage: "", feedback: "" });
    try { await start(this.data.room); } catch (error) { await this.handleMutationError(error, "actionError"); }
    finally { this.setData({ busy: false }); }
  },

  async reverseGift(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.busy || this.data.giftPending || this.writesPaused() || !this.data.isHost || !this.data.room || this.data.room.status !== "active" || !this.data.giftHistory.some(item => item.id === id && item.canReverse)) return;
    const batch = this.data.giftHistory.find(entry => entry.id === id);
    const details = (batch.items || []).map(x => x.text).join("，");
    this.clearGiftReceipt();
    return this.confirmRoomAction(batch.number ? "撤销第 " + batch.number + " 笔？" : "撤销这笔给分？", (details ? details + "。": "") + "会新增一笔反向记录，原记录保留。", async room => {
      await this.applyRoom(await reverseScoreGiftBatch(this.credential, room, id));
      this.setData({ feedback: "给分已撤销。" });
    });
  },

  async cancelRoom() {
    if (this.data.busy || this.data.giftPending || this.writesPaused() || this.data.handoverHistory.length || !canCancelRoom(this.data.room, this.data.isHost)) return;
    const active = this.data.room.status === "active";
    return this.confirmRoomAction(active ? "结束空房间？" : "取消房间？", "仅无记分记录的房间可取消，操作后不能恢复。", async room => {
      await this.applyRoom(await cancelScoreRoom(this.credential, room));
      this.setData({ feedback: "房间已取消。" });
    });
  },

  handleHeaderSettlementTap() {
    if (this.data.busy || this.data.giftPending || !this.data.isHost || !this.data.room || this.data.room.status !== "active") return;
    if (!this.data.canSettleNow) {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.showRoomToast("暂无记分记录，记分后即可结算", "info");
      return;
    }
    this.openSettlement();
  },

  openSettlement() {
    if (this.data.busy || this.data.giftPending || !this.data.isHost || !this.data.room || this.data.room.status !== "active") return;
    const hasDraft = this.data.restoreDraft || this.data.recipients.some(person => String(person.pointsInput || "").trim());
    const draftNotice = this.data.giftPreview && this.data.giftTotal
      ? `待给的 ${this.data.giftTotal} 分尚未提交，不计入结算。`
      : "未提交的给分不计入结算。";
    this.setData({
      panel:"", settlementOpen: true,
      settlementDraftNotice: hasDraft ? draftNotice : "",
      settlementRateInput: "1",
      settlementRateError: "",
      settlementError: "",
      errorMessage: "",
    }, () => this.updateSettlementPreview("1"));
  },

  closeSettlement(event) {
    if (!this.data.busy) dismissSheet(this, event, "settlementOpen", { settlementOpen: false });
  },

  handleSettlementRateInput(event) {
    this.updateSettlementPreview(event.detail.value);
  },

  updateSettlementPreview(value) {
    const rateInput = String(value == null ? "" : value);
    const centsPerPoint = parseYuanToCents(rateInput);
    const settlementRows = this.data.settlementRows.map((row) => ({
      ...row,
      amountText: centsPerPoint ? formatCNY((Number(row.totalPoints) || 0) * centsPerPoint) : "—",
    }));
    this.setData({
      settlementRateInput: rateInput,
      settlementRateValid: Boolean(centsPerPoint),
      settlementRateError: centsPerPoint ? "" : "请输入大于 0、最多两位小数的换算比例。",
      settlementRows,
    });
  },

  async confirmSettlement() {
    if (this.data.busy || this.data.giftPending || this.writesPaused() || !this.data.settlementOpen || !this.data.isHost || !this.data.room || this.data.room.status !== "active") return;
    const centsPerPoint = parseYuanToCents(this.data.settlementRateInput);
    if (!centsPerPoint) {
      this.setData({ settlementRateValid: false, settlementRateError: "请输入大于 0、最多两位小数的换算比例。" });
      return;
    }
    const reviewed = this.data.room;
    this.setData({ busy: true, settlementError: "", errorMessage: "", feedback: "" });
    try {
      const result = await showModal({
        title: "确认结算？",
        content: `${this.data.settlementDraftNotice}将按 ${formatCNY(centsPerPoint)} / 分结算。结算后房间会立即结束，分数和换算比例都不能再修改。`,
        confirmText: "确认结算", confirmColor: "#b4472f", cancelText: "再看看",
      });
      if (!result.confirm) return;
      if (this.writesPaused()) { this.setData({ settlementError: "网络中断或尚未完成同步，请稍后重试。" }); return; }
      if (!this.data.room || this.data.room.id !== reviewed.id || this.data.room.version !== reviewed.version) {
        this.setData({ settlementError: "房间状态已变化，请核对后重新结算。" }); return;
      }
      const room = await settleScoreRoom(this.credential, reviewed, centsPerPoint);
      await this.applyRoom(room);
      this.setData({ settlementOpen: false, feedback: this.data.isGeneral ? "本次记分已结算。" : "牌局已结算。" });
    } catch (error) {
      await this.handleMutationError(error, "settlementError");
    } finally { this.setData({ busy: false }); }
  },

  async handleMutationError(error, field) {
    if (error && error.snapshot) await this.applyRoom(error.snapshot);
    this.setData({ busy: false, errorMessage: getScoreErrorMessage(error), ...(field ? { [field]: getScoreErrorMessage(error) } : {}) });
  },

  copySettlement() {
    if (!this.data.room || this.data.room.status !== "settled") return;
    this.setData({ settlementCopyError: "" });
    const view = settlementView(this.data.room, this.data.self && this.data.self.id);
    wx.setClipboardData({ data: view.settlementCopyText, fail: () => {
      if (this.pageActive !== false) this.setData({ settlementCopyError: "复制战绩失败，请重试。" });
    } });
  },

  openSettlementPoster() {
    if (!this.data.room || this.data.room.status !== "settled") return;
    if (haptics && haptics.tapMedium) haptics.tapMedium();
    this.setData({ posterSheetOpen: true });
  },

  closeSettlementPoster() {
    this.setData({ posterSheetOpen: false });
  },

  rematch() {
    const url = rematchRoute(this.data.room, this.data.self);
    if (url) navigateTo(wx, { url });
  },

  startRealtime() {
    if (this.pageActive === false || this.pageVisible === false) return;
    if (!this.credential || !this.data.room) return;
    if (this.realtimeClose && this.realtimeRoomID === this.data.room.id) return;
    this.stopRealtime();
    this.realtimeRoomID = this.data.room.id;
    const epoch = this.realtimeEpoch;
    const current = () => epoch === this.realtimeEpoch && this.pageActive !== false && this.pageVisible !== false;
    this.realtimeClose = connectScoreRealtime({
      credential: this.credential,
      roomId: this.data.room.id,
      onInvalidate: (version) => {
        if (!current() || !this.data.room || version <= this.data.room.version) return;
        this.refreshRoom();
      },
      onStatus: (status, reason) => {
        if (!current()) return;
        const reconnected = status === "online" && this.hadRealtimeConnection && this.data.realtimeStatus !== "online";
        if (status === "online") this.hadRealtimeConnection = true;
        if (reconnected) {
          this.realtimeMotionBaseline = {};
          if (this.data.isGeneral) {
            this.clearGeneralScoreMotion();
          } else if (this.clearPokerMotion) {
            this.clearPokerMotion();
          } else {
            this.clearMahjongMotion();
          }
        }
        this.setData({
          realtimeStatus: status,
          realtimeError: status === "online" ? "" : (REALTIME_ERRORS[reason] || this.data.realtimeError),
        });
        if (status === "online" && this.data.room) this.refreshRoom();
      },
    });
  },

  async retryRealtime() {
    if (this.data.offline || this.data.realtimeStatus === "online") return;
    const result = await showModal({
      title: "实时同步暂不可用",
      content: `${this.data.realtimeError || REALTIME_ERRORS.network} 分数仍会定时刷新。`,
      confirmText: "重新连接",
      cancelText: "稍后重试",
    });
    if (!result.confirm || this.pageActive === false || this.pageVisible === false) return;
    this.stopRealtime();
    this.startRealtime();
    this.refreshRoom();
  },

  stopRealtime() {
    this.realtimeEpoch = (this.realtimeEpoch || 0) + 1;
    if (this.realtimeClose) this.realtimeClose();
    this.realtimeClose = null;
    this.realtimeRoomID = "";
  },

  startPolling() {
    if (this.pageActive === false || this.pageVisible === false) return;
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      if (this.data.room && this.data.room.status !== "settled" && this.data.room.status !== "cancelled") {
        const lastSync = this.lastRoomSyncAt || 0;
        if (this.data.realtimeStatus !== "online" || Date.now() - lastSync >= 15000) {
          this.refreshRoom();
        }
      }
    }, 3000);
  },

  goHome() {
    wx.reLaunch({ url: "/pages/index/index" });
  },

  noop() {},

  onShareAppMessage(event) {
    const { room, inviteToken, isGeneral, handoverPending: pending, handoverCodePath } = this.data;
    if (event?.target?.dataset?.handoverShare && room && pending?.status === "open" && !pending.expired && handoverCodePath) {
      return buildScoreShare("mahjong", {
        roomName: room.name,
        handover: { wind: pending.wind, path: handoverCodePath },
      });
    }
    return buildScoreShare(room?.gameType || (isGeneral ? "generic" : "mahjong"), {
      roomName: room?.name,
      inviteToken: canInviteRoom(room) ? inviteToken : "",
    });
  },
};
