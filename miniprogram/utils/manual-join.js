const { navigateTo } = require("./page-entry");
const { getAccessToken, getStoredUser } = require("./auth");
const { canOpenFeatureEntry } = require("./feature-entries");
const { joinScoreRoom, getScoreErrorMessage } = require("./score-api");
const { getScoreSession, saveScoreSession, saveRecentScoreRoom, getRecentScoreRoom, saveRecentBattleRoom } = require("./score-session");

const manualJoinData = {
  roomCode: "", joinPassword: "", nickname: "",
  joining: false, joinSucceeded: false, joinedRoomName: "", joinedGame: "",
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
  syncManualJoinOwner(token = getAccessToken(), user = token && getStoredUser()) {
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
    if (status !== "visible" && this.data.joining) this._joinInterrupted = true;
    const game = this._joinReturn?.game;
    if (this._joinReturn && (status !== "visible" || (game && this.data.featureEntries[game] !== "visible"))) {
      this._joinReturn = null;
      this.setData({ joinedRoomName: "", joinedGame: "" });
    }
    if (status !== "visible" && !this.data.joining) {
      if (this.data.manualJoinOpen) this.closeManualJoin();
      if (this.data.mode === "join") this.setData({ mode: "create" });
    }
  },

  openManualJoin() {
    this.syncManualJoinOwner();
    if (this.entryVisible === false || this.data.scanning || this.data.joining || !canOpenFeatureEntry(joinStatus(this))) return;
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
    if (this.entryVisible === false || !this.syncManualJoinOwner() || this.data.joining || this.data.manualClosing || !canOpenFeatureEntry(joinStatus(this))) return;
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
    const password = this.data.joinPassword;
    let battle, game;
    try {
      let joined;
      try {
        joined = await joinScoreRoom({ code, password, displayName }, {
          // The API explicitly retried this same join as a guest after an expired session.
          onGuestFallback() { identity.owner = ""; },
        });
      } catch (error) {
        // Only a definite miss can be tried at another table. Never repeat a
        // timed-out write or bypass a rejected password or entry policy.
        if (!this.data.homeEntry || error.statusCode !== 404 || error.scoreCode !== "score_not_found" ||
            !current() || this.entryVisible === false || joinStatus(this) !== "visible") throw error;
        const { session, requestId } = require("./battle-api");
        const entries = this.data.featureEntries;
        const games = [];
        if (entries.threeCard === "visible") games.push("threeCard");
        if (entries.holdem === "visible") games.push("holdem");
        if (entries.gomoku === "visible") games.push("gomoku");
        if (entries.xiangqi === "visible") games.push("xiangqi");
        if (!games.length) throw error;
        for (const id of games) {
          if (this.entryVisible === false || joinStatus(this) !== "visible" || this.data.featureEntries[id] !== "visible") throw error;
          game = id;
          battle = session("home", id);
          try {
            joined = await battle.send({ action: "join", code, password, name: displayName, requestId: requestId() });
            break;
          } catch (miss) {
            if (miss.statusCode !== 404 || miss.code !== "score_not_found" || !current() || id === games[games.length - 1]) throw miss;
          }
        }
      }
      if (!current()) return;
      if (getScoreSession()?.sessionId !== priorSessionId || (battle && !battle.current())) {
        if (!this._entryUnloaded) this.joinError("", "当前身份已变化，请确认后再加入。");
        return;
      }
      if (battle) {
        saveRecentBattleRoom(joined, game);
        this._joinReturn = {
          roomId: joined.code, game, name: joined.title || (game === "holdem" ? "德州扑克 · 好友对战" : game === "xiangqi" ? "中国象棋" : game === "gomoku" ? "五子棋对战" : "炸金花 · 好友对战"),
          url: game === "holdem" ? require("./holdem-link").resumePath(joined.code, joined.roomId)
            : (game === "xiangqi" ? require("./xiangqi-link") : game === "gomoku" ? require("./gomoku-link") : require("./battle-link")).resumePath(joined.code),
        };
      } else {
        const { room, guestToken, actor } = joined;
        saveScoreSession({ roomId: room.id, guestToken, participantId: actor.participantId });
        saveRecentScoreRoom(room, { kind: "guest", token: guestToken });
        const game = room.gameType || this.data.gameType;
        const page = game === "zhajinhua" ? "poker-room" : "room";
        const suffix = game === "zhajinhua" || game === "generic" ? "" : "&joined=1";
        this._joinReturn = {
          roomId: room.id, sessionId: getScoreSession()?.sessionId, name: room.name || "好友房间",
          url: `/pages/score/${page}/index?roomId=${encodeURIComponent(room.id)}${suffix}`,
        };
      }
      if (this._entryUnloaded) return;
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
        joinedGame: this._joinReturn?.game || "",
        joinedRoomName: this._joinInterrupted ? this._joinReturn?.name || "" : "",
      });
      if (this.data.entryState === "ready") this.updateJoinPolicy(joinStatus(this));
      if (!this._joinInterrupted && this.entryVisible !== false) {
        if (wx.hideKeyboard) wx.hideKeyboard();
        this.returnToJoinedRoom();
      }
    } catch (error) {
      if (!this._entryUnloaded && current()) {
        this.joinError(errorField(error), battle ? require("./battle-api").errorText(error) : getScoreErrorMessage(error));
        if (this.data.entryState === "ready") this.updateJoinPolicy(joinStatus(this));
      }
    }
  },

  joinSessionCurrent() {
    const target = this._joinReturn;
    if (!target) return false;
    if (this.data.homeEntry && getRecentScoreRoom()?.roomId !== target.roomId) return false;
    return !target.sessionId || getScoreSession()?.sessionId === target.sessionId;
  },

  returnToJoinedRoom() {
    if (this.entryVisible === false || !this.syncManualJoinOwner() || this._openingJoinedRoom || !this.joinSessionCurrent()) return;
    const target = this._joinReturn;
    if (!canOpenFeatureEntry(joinStatus(this)) || (target.game && !canOpenFeatureEntry(this.data.featureEntries[target.game]))) return;
    this._openingJoinedRoom = true;
    navigateTo(wx, {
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
