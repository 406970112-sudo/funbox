const { navigateTo } = require("./page-entry");
const { createScoreRoom, getScoreErrorMessage } = require("./score-api");
const { clearScoreSession, saveHostRoomPassword, saveScoreSession, saveRecentScoreRoom } = require("./score-session");
const { getAccessToken, getStoredUser } = require("./auth");
const { extractInviteScene, extractInviteToken } = require("./invite");
const { manualJoinData, manualJoinMethods } = require("./manual-join");
const { getInteractionPreferences, motionClass } = require("./ui-motion");
const { watchFeatureEntries, canOpenFeatureEntry } = require("./feature-entries");
const { profileAvatar } = require("./profile-avatar");
const { roomCreateMethods } = require("./room-create");

module.exports = {
  ...manualJoinMethods,
  ...roomCreateMethods,
  data: {
    ...manualJoinData,
    motionClass: "",
    entryState: "loading",
    mode: "create",
    roomJoinEntry: "hidden",
    isLoggedIn: false,
    userName: "游客",
    roomName: "老友局",
    hostNickname: "",
    authNickname: "",
    roomPassword: "666666",
    editingField: "",
    creating: false,
    reducedMotion: false,
    scanning: false,
  },

  onLoad(options = {}) {
    this.entryVisible = true;
    const prefill = {};
    for (const [key, limit] of [["roomName", 40], ["hostNickname", 48]]) {
      if (typeof options[key] !== "string") continue;
      let value = options[key];
      try { value = decodeURIComponent(value); } catch (error) { /* Keep malformed literal input editable. */ }
      value = value.trim().slice(0, limit);
      if (value) prefill[key] = value;
    }
    this.syncAuth(prefill);
    this._initialAuth = true;
  },

  onShow() {
    this.entryVisible = true;
    const prefs = getInteractionPreferences();
    const motion = { reducedMotion: prefs.motion !== "full", motionClass: motionClass(prefs) };
    if (!this._initialAuth) this.syncAuth(motion);
    else if (this.data.motionClass !== motion.motionClass) this.setData(motion);
    this._initialAuth = false;
    this.restoreManualJoin();
    this.retryEntries(true);
  },

  retryEntries(useConfirmed = false) {
    if (this.stopEntryPolicy) this.stopEntryPolicy();
    this.stopEntryPolicy = watchFeatureEntries("score", ({ roomJoin }, source, entryState) => {
      if (this.data.roomJoinEntry !== roomJoin || this.data.entryState !== entryState) {
        this.setData({ roomJoinEntry: roomJoin, entryState });
      }
      if (entryState === "ready") this.updateJoinPolicy(roomJoin);
    }, { useConfirmed: useConfirmed === true });
  },

  onHide() {
    if (this.data.editingField) this.setData({ editingField: "", roomEditor: null });
    if (this.stopEntryPolicy) this.stopEntryPolicy();
    this.stopEntryPolicy = null;
    this.entryVisible = false;
    if (this.data.roomJoinEntry !== "hidden") this.setData({ roomJoinEntry: "hidden", entryState: "loading" });
    this.suspendManualJoin();
  },

  onUnload() {
    this._entryUnloaded = true;
    this.onHide();
  },

  syncAuth(patch = {}) {
    const token = getAccessToken();
    const user = token && getStoredUser();
    this.syncManualJoinOwner(token, user);
    const isLoggedIn = Boolean(token);
    const wasLoggedIn = this.data.isLoggedIn;
    const authNickname = user && user.displayName ? user.displayName : "";
    let hostNickname = this.data.hostNickname;
    if (isLoggedIn && (!wasLoggedIn || !hostNickname || hostNickname === this.data.authNickname)) {
      hostNickname = authNickname;
    } else if (!isLoggedIn && wasLoggedIn && hostNickname === this.data.authNickname) {
      hostNickname = "";
    }
    this.setData({
      ...profileAvatar(isLoggedIn && user),
      isLoggedIn,
      userName: user && user.displayName ? user.displayName : "游客",
      nickname: this.data.nickname || (user && user.displayName ? user.displayName : ""),
      authNickname,
      hostNickname,
      ...patch,
    });
  },

  switchMode(event) {
    if (this.data.joining || this.data.creating) return;
    const mode = event.currentTarget.dataset.mode;
    if (mode === "join" && !canOpenFeatureEntry(this.data.roomJoinEntry)) return;
    const haptics = require("./haptics");
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.closeManualJoin();
    this.setData({ mode, editingField: "", roomEditor: null, errorMessage: "" });
  },

  noop() {},

  goBack() {
    wx.navigateBack();
  },

  handleField(event) {
    if (this.data.creating) return;
    if (this.data.manualJoinOpen) return this.handleJoinField(event);
    this.setCreateField(event.currentTarget.dataset.field, event.detail.value);
  },

  setCreateField(field, value) {
    this.setData({ [field]: value, errorMessage: "", joinErrorField: "" });
  },

  openAuth() {
    navigateTo(wx, { url: "/pages/auth/index" });
  },

  async createRoom() {
    if (this.data.creating) return;
    const roomName = this.data.roomName.trim();
    const hostNickname = this.data.hostNickname.trim();
    const password = this.data.roomPassword;
    if (!roomName) return this.setData({ errorMessage: "请输入房间名。" });
    if (!hostNickname) return this.setData({ errorMessage: "请输入房主昵称。" });
    if (!/^\d{4,6}$/.test(password)) return this.setData({ errorMessage: "房间密码需为 4～6 位数字。" });

    this.setData({ creating: true, editingField: "", roomEditor: null, errorMessage: "" });
    try {
      const token = getAccessToken();
      const result = await createScoreRoom(token, this.buildCreateInput ? this.buildCreateInput() : {
        name: roomName,
        maxPlayers: 4,
        password,
        scene: "generic",
        gameType: "mahjong",
        displayName: hostNickname,
      });
      if (token !== getAccessToken()) return;
      saveHostRoomPassword(result.room.id, password);
      if (result.guestToken) {
        saveScoreSession({
          roomId: result.room.id,
          guestToken: result.guestToken,
          participantId: result.actor && result.actor.participantId,
        });
      } else {
        clearScoreSession(result.room.id);
      }
      saveRecentScoreRoom(result.room, result.guestToken
        ? { kind: "guest", token: result.guestToken }
        : { kind: "account", token });
      navigateTo(wx, { url: `/pages/score/room/index?roomId=${encodeURIComponent(result.room.id)}&created=1` });
    } catch (error) {
      this.setData({ errorMessage: getScoreErrorMessage(error) });
    } finally {
      this.setData({ creating: false });
    }
  },

  scanToJoin() {
    if (this.data.scanning || this.data.manualJoinOpen || !canOpenFeatureEntry(this.data.roomJoinEntry)) return;
    this.setData({ scanning: true, errorMessage: "" });
    wx.scanCode({
      scanType: ["qrCode", "wxCode"],
      success: (result) => {
        if (!canOpenFeatureEntry(this.data.roomJoinEntry)) return;
        const scannedValue = result.path || result.result || "";
        const xiangqiLinks = require("./xiangqi-link");
        const xiangqi = xiangqiLinks.inviteFrom(scannedValue);
        if (xiangqi) return navigateTo(wx, { url: xiangqiLinks.invitePath(xiangqi.invite, xiangqi.from) });
        const chess = require("./gomoku-link");
        const gomoku = chess.inviteFrom(scannedValue);
        if (gomoku) return navigateTo(wx, { url: chess.invitePath(gomoku.invite, gomoku.from) });
        const links = require("./battle-link");
        const battle = links.inviteFrom(scannedValue);
        if (battle) return navigateTo(wx, { url: links.invitePath(battle.invite, battle.from) });
        const inviteScene = extractInviteScene(scannedValue);
        if (inviteScene) {
          navigateTo(wx, { url: `/pages/score/room/index?scene=${encodeURIComponent(inviteScene)}` });
          return;
        }
        const inviteToken = extractInviteToken(scannedValue);
        if (!inviteToken) {
          this.setData({ errorMessage: this.data.gameType === "generic" ? "未识别到有效的房间邀请。" : "未识别到有效的牌局邀请。" });
          return;
        }
        navigateTo(wx, { url: `/pages/score/room/index?invite=${encodeURIComponent(inviteToken)}` });
      },
      fail: (error) => {
        if (/cancel/i.test(error.errMsg || "")) return;
        this.setData({ errorMessage: "无法打开扫码，请检查相机权限后重试，也可以输入房间码加入。" });
      },
      complete: () => this.setData({ scanning: false }),
    });
  },
};
