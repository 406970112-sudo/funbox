const { bindPageTheme } = require("../../../utils/theme");
const { motionClass } = require("../../../utils/ui-motion");
const { matchLedger } = require("../shared/match-result");
const { session, requestId, errorText } = require("../../../utils/battle-api");
const { connectScoreRealtime } = require("../../../utils/score-realtime");
const {
  saveRecentBattleRoom,
  clearRecentScoreRoom,
  saveHostRoomPassword,
  getHostRoomPassword,
} = require("../../../utils/score-session");
const { getStoredUser } = require("../../../utils/auth");
const { profileAvatar, initialOf } = require("../../../utils/profile-avatar");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { lobbyInvite, needsOpenEntry } = require("../shared/table-tools");
const { watchTableArt } = require("../table/art");
const { TableVoice } = require("../table/voice");
const { roomView, decision, lastDeal } = require("./view");
const { inviteFrom } = require("../../../utils/sichuan-link");
const toast = (title) => wx.showToast({ title, icon: "none" });
const gate = (e) => ["mini_feature_restricted", "mini_feature_maintenance", "unauthorized"].includes(e.code);
const password = () => String(Math.floor(Math.random() * 900000 + 100000));
const turnProgress = (left) => Math.min(100, Math.round((left * 100) / 30));
const initial = {
  mode: "entry",
  table: null,
  hand: null,
  match: null,
  matchMine: null,
  matchIntent: null,
  final: null,
  self: null,
  members: [],
  rounds: [],
  totals: [],
  seats: [],
  rack: [],
  vote: null,
  summary: "",
  sheet: "",
  moreOpen: false,
  matchLeft: {},
  matchLedgerOpen: false,
  matchRules: false,
  matchStanding: null,
  matchLedger: null,
  posterOpen: false,
  lastDeal: false,
  inviteStep: "",
  memberList: null,
  host: false,
  code: "",
  qrImage: "",
  qrLocal: false,
  qrFailed: false,
  password: "",
  resumeCode: "",
  error: "",
  online: false,
  voicePanel: false,
  chatReady: false,
  busy: false,
  auto: false,
  failedAvatars: {},
  propPreview: [],
};

const connection = {
  onLoad(options) {
    this.seq = 0;
    this.initialDraft = { ...this.data.draft };
    this.chat = new TableVoice(this);
    this.link = inviteFrom(options.invite || options.scene);
    this.restore = !this.link && /^\d{6}$/.test(options.resume) ? options.resume : "";
    if ((options.scene || options.invite) && !this.link) toast("邀请无效，请重新扫码");
    this.setupAudio();
    this.setData({
      "draft.password": password(),
      voiceAvailable: !!(wx.createWebAudioContext && wx.connectSocket),
    });
    this.resizeDesk();
  },
  onShow() {
    if (this.active) return;
    this.active = true;
    this.unbind = bindPageTheme(this);
    const api = session(this._tplPlacement, "sichuan");
    if (this.api && (!this.api.current() || api.token !== this.api.token)) {
      // Only the guest who opened this confirmation may continue after login.
      // The invitation/password stays in matchFields until explicit confirmation.
      const guestLogin = !this.api.token && !!api.token && this.data.mode === "entry";
      const matchIntent = guestLogin && this.matchFields ? this.data.matchIntent : null;
      if (!matchIntent) this.matchFields = null;
      if (!guestLogin) this.link = null;
      if (this.room && this.api.canResumeGuest?.()) this.restore = this.room.code;
      this.chat.leave();
      this.releaseCode();
      this.room = this.pending = null;
      this.setData({
        ...initial,
        ...this.resetTableChat(),
        matchIntent,
        matchBalance: null,
        matchHeld: 0,
        editingField: "",
        roomEditor: null,
        inviteName: "",
        retryInvite: false,
        draft: matchIntent ? this.data.draft : { ...this.initialDraft, password: password() },
      });
    }
    this.api = api;
    api.voicePath = "/miniprogram/sichuan/voice";
    recordRecentTool("sichuan");
    this.unbindArt = watchTableArt(this, {}, [
      "chip",
      "tools",
      "icons",
      "dealer",
      "champion",
      "chat",
      "chatShock",
      "chatFaces",
      "chatBluff",
    ]);
    const saved = wx.getStorageSync(api.storage) || {};
    this.setData({
      motionClass: motionClass(),
      signedIn: !!api.token,
      ...profileAvatar(api.token && getStoredUser()),
      accountName: api.username || "游客",
      accountInitial: initialOf(api.username || "游"),
      "draft.name": this.data.draft.name || api.username,
      resumeCode: this.restore || saved.code || "",
      resumeFinal: !this.restore && !!saved.final,
      busy: false,
    });
    this.clock = setInterval(() => this.tick(), 300);
    const reconnect = this.room && !this.data.lastDeal && this.data.mode !== "final";
    if (reconnect) {
      this.music.start(this.room.code);
      this.subscribe();
    }
    if (this.pending) return this.send(this.pending.action, this.pending);
    if (this.link && !["name", "retry"].includes(this.data.inviteStep)) return this.beginInvite();
    if (this.restore) {
      this.restore = "";
      return this.resume();
    }
    if (reconnect) this.sync();
    if (!this.room && this.data.matchMode && !this.data.matchIntent) this.loadMatchBalance();
  },
  onHide() {
    if (!this.active) return;
    if (this.gesture) this.cancelTile();
    this.active = false;
    this.music.stop(true);
    this.lobbySound.stop();
    this.seq++;
    this.resuming = true;
    this.stopMatchGuide();
    this.hideProps();
    this.pauseTableChat();
    this.chat.pause();
    this.fx()?.stop();
    this.disconnect();
    this.unbind?.();
    this.unbindArt?.();
    clearInterval(this.clock);
    clearTimeout(this.revealTimer);
    clearTimeout(this.drawTimer);
    this.syncing = this.dirty = false;
    this.setData({ online: false, busy: false, voicePanel: false, moreOpen: false });
  },
  onUnload() {
    this.onHide();
    this.releaseCode();
    this.chat.leave();
    this.resetTableChat();
  },
  live(seq = this.seq) {
    return this.active && seq === this.seq && this._tplRuntime.live() && this.api.current();
  },
  disconnect() {
    this.stopSocket?.();
    this.stopSocket = null;
    this.socketOnline = false;
  },
  subscribe() {
    this.disconnect();
    const code = this.room.code,
      seq = this.seq;
    this.stopSocket = connectScoreRealtime({
      roomId: code,
      eventType: "battle.updated",
      issueTicket: async () => (await this.api.send({ action: "ticket", code })).ticket,
      onInvalidate: (version, sequence = 0) => {
        if (
          this.live(seq) &&
          this.room?.code === code &&
          (version > this.room.version || sequence > this.data.chatLast)
        )
          this.sync();
      },
      onStatus: (status) => {
        if (!this.live(seq)) return;
        this.socketOnline = status === "online";
        this.setData({ online: this.socketOnline });
        if (status === "online") this.sync();
      },
    });
  },
  tick() {
    if (!this.room || this.data.lastDeal || this.data.mode === "final" || !this.live()) return;
    this.tickProps?.();
    const now = Date.now(),
      deadline = (this.room.rematch || this.room.table)?.deadline;
    if (this.data.mode === "table" && !this.data.chatPulse.myTurn) this.chat.guideTick();
    const left = deadline ? Math.max(0, Math.ceil((deadline - now - this.offset) / 1000)) : 0;
    if (left !== this.data.left) {
      this.setData({ left, progress: turnProgress(left) });
      if (left === 5 && this.room.table?.actions.length && !this.room.auto) this.play("tick");
    }
    const trustee = this.room.trusteeAt;
    const ms =
      deadline && !left
        ? 800
        : trustee && now + this.offset >= trustee
          ? 850
          : this.data.online
            ? 4800
            : 1500;
    if (!this.syncing && !this.data.busy && now - (this.lastSync || 0) >= ms) this.sync();
  },
  async sync() {
    if (!this.room || this.data.lastDeal || !this.live() || this.data.mode === "final") return;
    if (this.syncing || this.data.busy) {
      this.dirty = true;
      return;
    }
    const seq = this.seq,
      code = this.room.code;
    this.syncing = true;
    this.lastSync = Date.now();
    try {
      const data = await this.api.send({
        action: "sync",
        code,
        version: this.resuming ? 0 : this.room.version,
        chatAfter: this.resuming ? 0 : this.data.chatLast,
      });
      if (this.live(seq) && code === this.room?.code) {
        if (this.socketOnline && !this.data.online) this.setData({ online: true });
        this.receive(data);
      }
    } catch (e) {
      if (!this.live(seq)) return;
      if (gate(e)) return this.retryTemplate(e);
      if (["score_not_found", "score_action_forbidden"].includes(e.code)) this.roomEnded();
      else this.setData({ online: false });
    } finally {
      if (this.live(seq)) {
        this.syncing = false;
        this.flushSync();
      }
    }
  },
  flushSync() {
    if (this.dirty && !this.syncing && !this.data.busy) {
      this.dirty = false;
      this.sync();
    }
  },
  async send(action, fields = {}) {
    if (!this.live() || this.data.busy) return false;
    if (needsOpenEntry(action, fields) && !this.canStartGame()) return false;
    const seq = this.seq,
      r = this.room;
    const command = {
      action,
      code: r?.code || "",
      version: r?.version || 0,
      requestId: requestId(),
      ...(r?.hand ? { handNo: r.hand.number } : {}),
      ...(r?.rematch ? { poll: r.rematch.id } : {}),
      ...(["join", "sync"].includes(action) ? { chatAfter: 0 } : {}),
      ...fields,
    };
    const replayable = ["create", "join", "configure", "leave", "settle"].includes(action);
    if (replayable) {
      if (
        this.pending &&
        Object.keys(command).every(
          (k) => k === "requestId" || JSON.stringify(command[k]) === JSON.stringify(this.pending[k]),
        )
      )
        command.requestId = this.pending.requestId;
      this.pending = command;
    }
    this.setData({ busy: true, error: "" });
    try {
      const data = await this.api.send(command);
      if (!this.live(seq)) return false;
      this.pending = null;
      if (data.matchPreview) {
        this.previewMatch(data, command);
        return false;
      }
      if (data.left) {
        this.roomEnded(data, action);
        return true;
      }
      if (command.password && ["configure", "create"].includes(action))
        saveHostRoomPassword(data.code, command.password, data.passwordVersion);
      this.link = null;
      this.receive(data, command);
      return true;
    } catch (e) {
      if (!this.live(seq)) return false;
      if (!e.isNetworkError && !(e.statusCode >= 500)) this.pending = null;
      if (gate(e)) return this.retryTemplate(e);
      if (this.matchError(e, command)) return false;
      if (command.invite && action === "sync" && e.code === "score_action_forbidden") {
        this.setData({ inviteStep: "name", inviteName: this.data.draft.name });
        return false;
      }
      if (
        !r &&
        action === "sync" &&
        !command.invite &&
        ["score_not_found", "score_action_forbidden"].includes(e.code)
      )
        this.resetRoom();
      if (r && action === "leave" && e.code === "score_action_forbidden") {
        this.resetRoom(true);
        return true;
      }
      const message = errorText(e);
      if (command.invite) {
        // Opening the points confirmation clears link; retry needs the same invitation.
        if (!this.link) this.link = { invite: command.invite, from: this._tplPlacement };
        const editName = ["score_nickname_conflict", "score_invalid_input"].includes(e.code);
        this.setData({
          inviteStep: editName ? "name" : "retry",
          inviteName: command.name || this.data.draft.name,
          retryInvite: !editName,
        });
      }
      this.setData({ error: message });
      toast(message);
      if (r) this.dirty = true;
      return false;
    } finally {
      if (this.live(seq)) {
        this.setData({ busy: false });
        this.flushSync();
      }
    }
  },
  receive(data, cmd) {
    const old = this.room;
    if (old && data.version < old.version) return;
    if (data.left) {
      this.roomEnded(data);
      return;
    }
    this.offset = data.now - Date.now();
    if (!data.members && !data.match) {
      if (!old) return;
      const patch = {};
      this.chat.observe(old, data.voiceCount || 0);
      if (data.messages?.length) {
        this.observeTableChat(old, data.messages, patch);
        this.setData(patch);
      }
      return;
    }
    const r = data,
      t = r.table,
      prev = old?.table;
    this.room = r;
    const patch = roomView(r);
    patch.progress = turnProgress(patch.left);
    const reveal = patch.mode === "final" ? lastDeal(r, prev) : null;
    if (r.match) {
      patch.matchMode = true;
      this.matchFields = null;
      const mine = patch.matchMine;
      patch.matchLeft = mine
        ? { [r.matchId]: mine.balance + Math.min(0, t && !t.done ? t.net[r.me] : 0) }
        : {};
      patch.matchLedgerOpen = !!(
        mine &&
        this.data.matchLedgerOpen &&
        !t?.actions?.length &&
        !r.rematch &&
        !patch.final
      );
      patch.matchLedger = patch.matchLedgerOpen ? matchLedger(mine, patch.matchLeft) : null;
    }
    const newDeal = t && (!prev || t.number !== prev.number);
    const changed = newDeal || prev?.actionId !== t?.actionId || t?.actions?.join() !== prev?.actions?.join();
    const newPoll = !!r.rematch && r.rematch.id !== old?.rematch?.id;
    const entering = !old || this.data.mode !== patch.mode;
    if (entering && this.data.mode === "lobby") this.lobbySound.stop();
    if (entering || newPoll || cmd || !!r.rematch !== !!old?.rematch) {
      Object.assign(patch, {
        sheet: "",
        moreOpen: false,
        matchRules: false,
        inviteStep: "",
        error: "",
        matchIntent: null,
        voicePanel: false,
      });
    }
    if (changed && this.data.sheet === "skip") patch.sheet = "";
    // 牌河随牌局实时刷新，进入结算、下一局或轮到自己操作时让出牌桌。
    if ((newDeal || (t?.done && !prev?.done)) && ["river", "ledger"].includes(this.data.sheet)) patch.sheet = "";
    if (newPoll || (changed && t?.actions.length && !r.auto)) {
      if (["history", "scores", "more", "rules", "meld", "settings", "river", "ledger"].includes(this.data.sheet)) patch.sheet = "";
      patch.voicePanel = false;
      patch.chatRecipient = null;
      this.chat.dismissGuide();
      this.dismissChatQuickDock();
      if (this.data.chatOpen && (newPoll || this.data.chatAutoClose)) this.dismissTableChat();
    }
    if (t) {
      if (changed || r.auto) this.pick = [];
      Object.assign(patch, decision(r, this.pick || []));
      if (
        t.done &&
        (!prev?.done ||
          newPoll ||
          !!r.rematch !== !!old?.rematch ||
          cmd?.action === "respond" ||
          this.resuming)
      ) {
        patch.summary = r.rematch ? "vote" : "scores";
      } else if (!t.done) patch.summary = "";
      r.pulse = {
        myTurn: patch.vote ? patch.vote.ask : !!t.actions.length && !r.auto,
        statusText: patch.vote ? (patch.vote.ask ? "等待你确认续局" : "等待其他玩家回应") : patch.head,
        ended: t.done,
        lobby: false,
        unit: "局",
        vote: !!r.rematch,
      };
    } else if (patch.mode === "lobby") {
      if (old?.rematch && r.members.length < 4) toast("牌友离开，已返回房间等待补位");
      if (old?.rules && JSON.stringify(old.rules) !== JSON.stringify(r.rules) && !patch.host)
        toast("房主更新了玩法，请重新准备");
      r.pulse = {
        lobby: true,
        statusText:
          patch.readyCount +
          "/4 已准备 · " +
          (patch.count < 4 ? "还差 " + (4 - patch.count) + " 人" : patch.canStart ? "可以开局" : "等待准备"),
      };
    }
    if (patch.mode === "final") {
      this.hideProps();
      this.music.stop();
      this.pending = null;
      this.disconnect();
      this.chat.leave();
      this.releaseCode();
      Object.assign(patch, this.resetTableChat(), {
        confetti: patch.final.mine?.rank === 1 ? Date.now() : 0,
      });
      if (reveal) {
        const view = roomView(reveal);
        const { table, seats, me, mine, last, log, hand } = view;
        Object.assign(patch, { table, seats, me, mine, last, log, hand }, decision(reveal, []), {
          summary: "scores",
          lastDeal: true,
          mode: "table",
          confetti: 0,
          voiceAvailable: false,
        });
      }
      clearRecentScoreRoom(r.code);
    } else {
      if (entering) this.music.start(r.code);
      patch.password = patch.host ? getHostRoomPassword(r.code, r.passwordVersion) : "";
      this.chat.observe(r, r.voiceCount || 0);
      this.observeTableChat(r, r.messages, patch, this.resuming);
      saveRecentBattleRoom(r, "sichuan");
    }
    if (lobbyInvite(old) !== lobbyInvite(r)) {
      this.releaseCode();
      Object.assign(patch, { qrImage: "", qrLocal: false, qrFailed: false });
      if (this.data.sheet === "qr") patch.sheet = "";
    }
    wx.setStorageSync(this.api.storage, { code: r.code, final: !!patch.final });
    const silent = this.resuming || (!old && cmd?.action === "sync");
    this.resuming = false;
    this.setData(patch, () => {
      if (this.room !== r || !this.live()) return;
      if (!patch.final && (entering || old?.members?.length !== r.members.length)) this.updateProps();
      if (lobbyInvite(r) && !this.data.qrImage) {
        // Seat changes must not replace a scannable fallback with a loading label.
        if (!this.data.qrLocal || (silent && this.data.sheet !== "qr")) this.loadInviteCode();
        else if (silent || patch.sheet === "") this.drawLocalCode();
      }
      if (t || reveal) this.animateTurn(t || reveal.table, prev, newDeal, silent);
    });
    if (!old && !patch.final) this.subscribe();
  },
  roomEnded(data = {}, action = this.pending?.action) {
    if (!data.kicked && (action === "leave" || action === "close")) return this.resetRoom(true);
    const timeout = this.data.vote?.ask;
    this.resetRoom();
    if (data.kicked) {
      wx.showModal({
        title: "你已被房主移出房间",
        content: "已完成的战绩会保留。如需再次加入，请联系房主允许回房。",
        showCancel: false,
      });
    } else toast(timeout ? "续局超时，已退出房间" : "房间已关闭或已离开");
  },
  resetRoom(home = false) {
    const code = this.room?.code || this.data.resumeCode;
    this.seq++;
    this.music.stop();
    this.lobbySound.stop();
    clearTimeout(this.drawTimer);
    this.disconnect();
    this.chat.leave();
    this.releaseCode();
    this.hideProps();
    this.pending = this.link = this.room = this.matchFields = null;
    this.dirty = this.syncing = false;
    this.pick = [];
    this.resuming = false;
    if (code) clearRecentScoreRoom(code);
    wx.removeStorageSync(this.api.storage);
    this.setData({
      ...initial,
      ...this.resetTableChat(),
      voiceAvailable: !!(wx.createWebAudioContext && wx.connectSocket),
      tab: "create",
      "draft.password": password(),
      "draft.joinPassword": "",
    });
    if (home) this.goHome();
    else this.finishGameSession();
  },
};
module.exports = { connection, initial };
