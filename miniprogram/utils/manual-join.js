const { getAccessToken, getStoredUser } = require("./auth");
const { canOpenFeatureEntry } = require("./feature-entries");
const { joinScoreRoom, getScoreErrorMessage } = require("./score-api");
const { getScoreSession, saveScoreSession, saveRecentScoreRoom } = require("./score-session");

const manualJoinData = {
  roomCode: "", joinPassword: "", nickname: "",
  joining: false, joinSucceeded: false, joinedRoomName: "",
  manualJoinOpen: false, manualClosing: false, manualKeyboardHeight: 0,
  focusedJoinField: "", joinErrorField: "", errorMessage: "",
};

function joinStatus(page) {
  return page.data.homeEntry ? page.data.featureEntries.roomJoin : page.data.roomJoinEntry;
}

function errorField(error) {
  const code = error?.scoreCode || error?.code || "";
  if (/password/.test(code)) return "joinPassword";
  if (/not_found|room_code/.test(code)) return "roomCode";
  if (/nickname/.test(code)) return "nickname";
  return "";
}

// A late result is a completed join, never an instruction to repeat the write.
const manualJoinMethods = {
  syncManualJoinOwner() {
    const token = getAccessToken();
    const user = token && getStoredUser();
    const owner = user?.id ? "user:" + user.id : token ? "session:" + token : "";
    if (!this._joinIdentity) this._joinIdentity = { owner };
    if (this._joinIdentity.owner === owner) return true;
    // A different account (or an explicit logout) cannot inherit the sheet or a late response.
    this._joinIdentity = { owner };
    this._joinReturn = null;
    if (!this._entryUnloaded) {
      this.suspendManualJoin();
      this.setData({ ...manualJoinData, nickname: user?.displayName || "" });
    }
    return false;
  },

  suspendManualJoin() {
    if (this.data.joining) this._joinInterrupted = true;
    clearTimeout(this._closingTimer);
    clearTimeout(this._successTimer);
    if (this._finishSuccess) this._finishSuccess();
    if (this.data.manualClosing || this.data.manualJoinOpen) {
      this.setData({ manualClosing: false, manualKeyboardHeight: 0, focusedJoinField: "" });
    }
  },

  restoreManualJoin() {
    if (this._joinReturn && !this.joinSessionCurrent()) {
      this._joinReturn = null;
      this.setData({ joinedRoomName: "" });
    }
    if (this.data.manualJoinOpen && !this.data.joining && this.data.joinErrorField) {
      this.setData({ focusedJoinField: this.data.joinErrorField });
    }
  },

  updateJoinPolicy(status) {
    if (status !== "visible" && !this.data.joining) {
      if (this.data.manualJoinOpen) this.closeManualJoin();
      if (this.data.mode === "join") this.setData({ mode: "create" });
    }
  },

  openManualJoin() {
    this.syncManualJoinOwner();
    if (this.data.scanning || this.data.joining || !canOpenFeatureEntry(joinStatus(this))) return;
    clearTimeout(this._closingTimer);
    this.setData({
      manualJoinOpen: true, manualClosing: false, manualKeyboardHeight: 0,
      focusedJoinField: "", joinSucceeded: false, joinErrorField: "", errorMessage: "",
      ...(this.data.homeEntry ? { scanError: "" } : {}),
    });
  },

  closeManualJoin(event) {
    if (this.data.joining || this.data.manualClosing) return;
    const animate = !!event && this.data.manualJoinOpen && !this.data.motionClass;
    this.setData({
      manualJoinOpen: false, manualClosing: animate, manualKeyboardHeight: 0,
      focusedJoinField: "", joinErrorField: "", errorMessage: "",
    });
    if (wx.hideKeyboard) wx.hideKeyboard();
    if (animate) this._closingTimer = setTimeout(() => this.setData({ manualClosing: false }), 250);
  },

  handleManualKeyboard(event) {
    if (this.data.manualJoinOpen) this.setData({ manualKeyboardHeight: Math.max(0, Number(event.detail.height) || 0) });
  },

  focusJoinField(event) {
    this.setData({ focusedJoinField: event.currentTarget.dataset.field });
  },

  blurJoinField(event) {
    if (this.data.focusedJoinField === event.currentTarget.dataset.field) this.setData({ focusedJoinField: "" });
  },

  handleJoinField(event) {
    if (this.data.joining) return;
    const field = event.currentTarget.dataset.field;
    const value = event.detail.value;
    const complete = field === "roomCode" && this.data.roomCode.length < 6 && /^\d{6}$/.test(value);
    this.setData({
      [field]: value, joinErrorField: "", errorMessage: "",
      ...(complete ? { focusedJoinField: "joinPassword" } : {}),
    });
  },

  nextJoinField(event) {
    if (this.data.joining) return;
    if (event.currentTarget.dataset.field === "roomCode") {
      if (!/^\d{6}$/.test(this.data.roomCode)) return this.joinError("roomCode", "请输入 6 位数字房间码。");
      this.setData({ focusedJoinField: "joinPassword" });
    } else {
      if (!/^\d{4,6}$/.test(this.data.joinPassword)) return this.joinError("joinPassword", "请输入 4～6 位数字房间密码。");
      this.setData({ focusedJoinField: "nickname" });
    }
  },

  joinError(field, message) {
    this.setData({
      errorMessage: message, joinErrorField: field,
      focusedJoinField: this.entryVisible === false ? "" : field,
      joinSucceeded: false, joining: false,
    });
  },

  async joinByCode() {
    if (!this.syncManualJoinOwner() || this.data.joining || this.data.manualClosing || !canOpenFeatureEntry(joinStatus(this))) return;
    const code = this.data.roomCode.trim();
    const displayName = this.data.nickname.trim();
    if (!/^\d{6}$/.test(code)) return this.joinError("roomCode", "请输入 6 位数字房间码。");
    if (!/^\d{4,6}$/.test(this.data.joinPassword)) return this.joinError("joinPassword", "请输入 4～6 位数字房间密码。");
    if (!displayName) return this.joinError("nickname", "请输入房间内显示的昵称。");
    this._joinInterrupted = false;
    this.setData({ joining: true, joinSucceeded: false, focusedJoinField: "", joinErrorField: "", errorMessage: "" });
    const identity = this._joinIdentity;
    const current = () => this._joinIdentity === identity && this.syncManualJoinOwner();
    const priorSessionId = getScoreSession()?.sessionId;
    try {
      const { room, guestToken, actor } = await joinScoreRoom({ code, password: this.data.joinPassword, displayName }, {
        // The API explicitly retried this same join as a guest after an expired session.
        onGuestFallback() { identity.owner = ""; },
      });
      if (!current()) return;
      if (getScoreSession()?.sessionId !== priorSessionId) {
        if (!this._entryUnloaded) this.joinError("", "当前身份已变化，请确认后再加入。");
        return;
      }
      saveScoreSession({ roomId: room.id, guestToken, participantId: actor.participantId });
      saveRecentScoreRoom(room, { kind: "guest", token: guestToken });
      if (this._entryUnloaded) return;
      const game = room.gameType || this.data.gameType;
      const page = game === "zhajinhua" ? "poker-room" : "room";
      const suffix = game === "zhajinhua" || game === "generic" ? "" : "&joined=1";
      this._joinReturn = {
        sessionId: getScoreSession()?.sessionId, name: room.name || "好友房间",
        url: `/pages/score/${page}/index?roomId=${encodeURIComponent(room.id)}${suffix}`,
      };
      this.setData({ joinSucceeded: true });
      if (!this._joinInterrupted && !this.data.motionClass && !this.data.reducedMotion && !this.data.reduceMotion) {
        await new Promise(resolve => {
          this._finishSuccess = resolve;
          this._successTimer = setTimeout(resolve, 180);
        });
        this._finishSuccess = null;
      }
      if (this._entryUnloaded || !current()) return;
      this.setData({
        joining: false, manualJoinOpen: false, manualKeyboardHeight: 0, roomCode: "", joinPassword: "",
        joinedRoomName: this._joinInterrupted ? this._joinReturn?.name || "" : "",
      });
      if (!this._joinInterrupted && this.entryVisible !== false) {
        if (wx.hideKeyboard) wx.hideKeyboard();
        this.returnToJoinedRoom();
      }
    } catch (error) {
      if (!this._entryUnloaded && current()) {
        this.joinError(errorField(error), getScoreErrorMessage(error));
        if (this.data.entryState === "ready") this.updateJoinPolicy(joinStatus(this));
      }
    }
  },

  joinSessionCurrent() {
    return this._joinReturn && getScoreSession()?.sessionId === this._joinReturn.sessionId;
  },

  returnToJoinedRoom() {
    if (!this.syncManualJoinOwner() || this._openingJoinedRoom || !this.joinSessionCurrent()) return;
    const target = this._joinReturn;
    this._openingJoinedRoom = true;
    wx.navigateTo({
      url: target.url,
      success: () => {
        if (this._entryUnloaded || this._joinReturn !== target) return;
        this._joinReturn = null;
        this.setData({ joinedRoomName: "" });
      },
      fail: () => {
        if (!this._entryUnloaded && this._joinReturn === target) this.setData({ joinedRoomName: target.name });
      },
      complete: () => { this._openingJoinedRoom = false; },
    });
  },
};

module.exports = { manualJoinData, manualJoinMethods };
