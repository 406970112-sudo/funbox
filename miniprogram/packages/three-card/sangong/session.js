const { bindPageTheme } = require("../../../utils/theme");
const { motionClass } = require("../../../utils/ui-motion");
const {
  saveRecentBattleRoom,
  clearRecentScoreRoom,
  saveHostRoomPassword,
  getHostRoomPassword,
} = require("../../../utils/score-session");
const { getStoredUser } = require("../../../utils/auth");
const { profileAvatar, initialOf } = require("../../../utils/profile-avatar");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { inviteFrom } = require("../../../utils/sangong-link");
const { session, requestId, errorText } = require("../table/api");
const { watchTableArt } = require("../table/art");
const { TableVoice } = require("../table/voice");
const { SangongAudio } = require("./audio");
const { emptyMatch } = require("../shared/points-match");
const { lobbyInvite, needsOpenEntry } = require("../shared/table-tools");
const { faceCards, timerFields } = require("./view");
const { initialRates } = require("./multipliers");

const password = () => String(100000 + Math.floor(Math.random() * 900000));
const toast = (title) => wx.showToast({ title, icon: "none" });
const restricted = (e) =>
  ["mini_feature_restricted", "mini_feature_maintenance", "unauthorized"].includes(e.code);
const gone = (e) => ["score_not_found", "score_action_forbidden"].includes(e.code);
const empty = {
  mode: "entry",
  tab: "create",
  error: "",
  sheet: "",
  busy: false,
  online: false,
  members: [],
  players: [],
  others: [],
  rounds: [],
  ranking: [],
  totals: [],
  completed: 0,
  hand: null,
  final: null,
  posterOpen: false,
  memberList: null,
  self: null,
  host: false,
  poll: null,
  exitPoll: 0,
  moreOpen: false,
  detail: null,
  qrLocal: false,
  qrImage: "",
  qrFailed: false,
  inviteStep: "",
  resumeCode: "",
  resumeFinal: false,
  code: "",
  password: "",
  failedAvatars: {},
  voicePanel: false,
  matchIntent: null,
  matchRules: false,
  matchStanding: null,
  editingField: "",
  joinCode: "",
  joinPassword: "",
  joinName: "",
  joinFocus: "",
  joinValid: false,
  joinError: "",
  inviteName: "",
  roomEditor: null,
  propPreview: [],
  stakes: [],
  dealFx: null,
  showcase: null,
  compare: null,
  dealerFlight: "",
  summary: null,
  peek: null,
  privateKind: "",
  needsBet: false,
  canReveal: false,
  dealing: false,
  betInput: "",
  peeked: false,
  peekLoading: false,
  showdown: false,
  legacyHand: false,
  matchShortfall: "",
  matchMode: false,
  matchBalance: null,
  matchHeld: 0,
  ...emptyMatch,
};

const sessionMethods = {
  onLoad(options = {}) {
    this.seq = 0;
    this.chat = new TableVoice(this);
    this.audio = new SangongAudio(this);
    this.link = inviteFrom(options.invite || options.scene);
    this.restore = !this.link && /^\d{6}$/.test(options.resume) ? options.resume : "";
    if ((options.invite || options.scene) && !this.link) toast("邀请无效，请重新扫码");
    this.setData({
      "draft.password": password(),
      audioSettings: this.audio.settings,
      voiceAvailable: !!(wx.createWebAudioContext && wx.connectSocket),
      motion: wx.getStorageSync("funbox.sangong.motion") !== false,
    });
  },
  onShow() {
    if (this.active) return;
    this.active = true;
    const api = session(this._tplPlacement, "sangong");
    if (this.api && (!this.api.current() || this.api.token !== api.token)) this.resetIdentity(api);
    this.api = api;
    api.voicePath = "/miniprogram/sangong/voice";
    this.unbind = bindPageTheme(this);
    this.unbindArt = watchTableArt(this, { chips: "chips" }, [
      "chips",
      "card",
      "felt",
      "pot",
      "chip",
      "tools",
      "icons",
      "dealer",
      "look",
      "champion",
      "chat",
      "chatShock",
      "chatFaces",
      "chatBluff",
    ]);
    recordRecentTool("sangong");
    const saved = wx.getStorageSync(api.storage) || {};
    this.setData({
      signedIn: !!api.token,
      ...profileAvatar(api.token && getStoredUser()),
      accountName: api.username || "游客",
      accountInitial: initialOf(api.username || "游"),
      "draft.name": this.data.draft.name || api.username,
      resumeCode: this.restore || saved.code || "",
      resumeFinal: !!saved.final,
      motionClass: motionClass(),
      busy: false,
    });
    this.clock = setInterval(() => this.tick(), 250);
    if (this.room && !this.room.final) this.subscribe();
    if (this.pending) return this.send(this.pending.action, this.pending);
    if (this.link && this.data.inviteStep !== "name") return this.beginInvite();
    if (this.restore) {
      this.restore = "";
      return this.resume();
    }
    if (this.room && !this.room.final) return this.sync(true);
    if (this.data.matchMode && !this.data.matchIntent && !this.room) this.loadMatchBalance();
  },
  resetIdentity(api) {
    const guestLogin = !this.api.token && !!api.token;
    // 登录只恢复待确认的邀请，不代替玩家确认带入积分或重发游客指令。
    const intent = guestLogin && !this.room ? this.data.matchIntent : null;
    const fields = intent && this.matchFields;
    const link = guestLogin && !this.room && !intent ? this.link : null;
    const points = guestLogin && !this.room && this.data.matchMode;
    if (this.room && this.api.canResumeGuest?.()) this.restore = this.room.code;
    this.resetSession();
    this.link = link;
    this.matchFields = fields;
    this.setData({
      "draft.name": "",
      "draft.password": (intent?.create && fields?.password) || password(),
      tab: intent && !intent.create && !intent.wallet ? "join" : "create",
      matchMode: !!points,
      matchIntent: intent,
      walletMounted: false,
    });
  },
  onResize() {
    this.resizeEffects();
  },
  onHide() {
    if (!this.active) return;
    this.active = false;
    this.seq++;
    this.syncing = this.dirty = this.forceRefresh = false;
    this.resuming = !!this.room;
    this.disconnect();
    this.cancelAnimations();
    this.stopMatchGuide();
    this.hideProps();
    this.pauseTableChat();
    this.chat.pause();
    this.audio.stop(true);
    this.unbind?.();
    this.unbindArt?.();
    clearInterval(this.clock);
    // 牌扇和私牌同时收起，避免切回前台、同步完成前闪出整手牌。
    const cover = this.data.peeked && !this.data.mine?.seen ? { "mine.cards": faceCards(null) } : {};
    this.setData({
      online: false, busy: false, moreOpen: false, voicePanel: false,
      peek: null, peeked: false, peekLoading: false, privateKind: "", ...cover,
    });
  },
  onUnload() {
    this.onHide();
    this.releaseCode();
    this.chat.leave();
    this.resetTableChat();
  },
  live(seq = this.seq) {
    return this.active && this.seq === seq && this._tplRuntime.live() && this.api.current();
  },
  disconnect() {
    this.stopSocket?.();
    this.stopSocket = null;
  },
  subscribe() {
    this.disconnect();
    const seq = this.seq,
      code = this.room.code;
    const current = () => this.live(seq) && this.room?.code === code && !this.room.final;
    this.stopSocket = this.api.watch(
      code,
      (version, chat = 0) => {
        if (current() && (version > this.room.version || chat > this.data.chatLast)) this.sync();
      },
      (status) => {
        if (!current()) return;
        this.setData({ online: status === "online" });
        if (status === "online") this.sync();
      },
    );
  },
  now() {
    return Date.now() + (this.offset || 0);
  },
  tick() {
    const r = this.room;
    if (!r || r.final || !this.live() || this.finishing) return;
    const now = this.now(),
      time = timerFields(r, now);
    if (this.data.left !== time.left) {
      if (r.rematch) time["poll.left"] = time.left;
      if (time.left === 5 && this.data.needsBet) this.audio?.alert("clock");
      this.setData(time);
    }
    if (this.data.dealing && !this.playingDeal && now >= r.hand?.sangong.revealAt) this.finishDeal();
    if (r.hand && !this.data.dealing && !this.data.showcase) {
      if (this.revealIds?.size) this.flushReveals();
      if (!this.data.needsBet && !this.data.canReveal) this.chat.guideTick();
    }
    // 全屏亮牌、语音和积分浮层可能在不更新房间版本时退出。
    if (this.data.propBlocked && !this.data.done) this.updateProps();
    else this.tickProps?.();
    this.tickMatch();
    const due = r.rematch?.deadline || r.hand?.deadline;
    const interval = due && now >= due ? 700 : this.data.online ? 4300 : 1250;
    if (!this.syncing && !this.data.busy && Date.now() - this.lastSync >= interval) this.sync();
  },
  flush() {
    if (this.dirty && !this.syncing && !this.data.busy) {
      this.dirty = false;
      return this.sync(this.forceRefresh);
    }
  },
  async sync(force = false) {
    const r = this.room,
      seq = this.seq;
    if (!r || r.final || !this.live(seq) || this.finishing) return;
    if (this.syncing || this.data.busy) {
      this.dirty = true;
      if (force) this.forceRefresh = true;
      return;
    }
    this.forceRefresh = false;
    this.syncing = true;
    this.lastSync = Date.now();
    try {
      const next = await this.api.send({
        action: "sync",
        code: r.code,
        version: force || this.resuming ? 0 : r.version,
        chatAfter: this.resuming ? 0 : this.data.chatLast,
      });
      if (this.live(seq) && this.room?.code === r.code) this.receive(next);
    } catch (e) {
      if (!this.live(seq)) return;
      if (restricted(e)) return this.retryTemplate(e);
      if (gone(e)) {
        toast(r.rematch ? "续局已结束，你已退出房间" : "房间已关闭或已离开");
        this.clearRoom();
      } else this.setData({ online: false, peekLoading: false });
    } finally {
      if (this.live(seq)) {
        this.syncing = false;
        this.flush();
      }
    }
  },
  async send(action, fields = {}) {
    if (!this.live() || this.data.busy || this.finishing) return false;
    if (needsOpenEntry(action, fields) && !this.canStartGame()) return false;
    const r = this.room,
      seq = this.seq;
    const cmd = {
      action,
      code: r?.code || "",
      version: r?.version || 0,
      requestId: requestId(),
      ...(r?.hand ? { handNo: r.hand.number } : {}),
      ...(r?.rematch ? { poll: r.rematch.id } : {}),
      chatAfter: this.data.chatLast || 0,
      ...fields,
    };
    // Retain the id only for the identical command when a response was lost.
    if (
      this.pending &&
      Object.keys(cmd).length === Object.keys(this.pending).length &&
      Object.keys(cmd).every(
        (k) => k === "requestId" || JSON.stringify(cmd[k]) === JSON.stringify(this.pending[k]),
      )
    ) {
      cmd.requestId = this.pending.requestId;
    }
    this.pending = cmd;
    this.setData({ busy: true, error: "" });
    try {
      const next = await this.api.send(cmd);
      if (!this.live(seq)) return false;
      this.pending = null;
      if (next.matchPreview) {
        this.previewMatch(next, cmd);
        return false;
      }
      if (next.left) {
        this.clearRoom(undefined, action === "leave");
        return true;
      }
      if (cmd.password && ["configure", "create"].includes(action))
        saveHostRoomPassword(next.code, cmd.password, next.passwordVersion);
      this.link = null;
      this.receive(next, cmd);
      return true;
    } catch (e) {
      if (!this.live(seq)) return false;
      if (!e.isNetworkError && !(e.statusCode >= 500)) this.pending = null;
      if (restricted(e)) return this.retryTemplate(e);
      if (action === "reveal" && e.code === "score_version_conflict") {
        this.dirty = this.forceRefresh = true;
        return false;
      }
      if (this.matchError(e, cmd)) return false;
      if (action === "sync" && cmd.invite && e.code === "score_action_forbidden") {
        this.setData({ inviteStep: "name", inviteName: this.data.draft.name });
        return false;
      }
      if (((!r && !cmd.invite && action === "sync") || action === "leave") && gone(e)) this.clearRoom();
      const message = errorText(e);
      const patch = { error: message };
      if (cmd.invite)
        Object.assign(patch, {
          inviteStep: e.code === "score_nickname_conflict" ? "name" : "retry",
          retryInvite: true,
        });
      if (this.data.sheet === "manual") patch.joinError = message;
      this.setData(patch);
      toast(message);
      if (r) this.dirty = true;
      return false;
    } finally {
      if (this.live(seq)) {
        this.setData({ busy: false });
        this.flush();
      }
    }
  },
  remember(r, patch) {
    wx.setStorageSync(this.api.storage, { code: r.code, final: !!r.final, tracked: true });
    saveRecentBattleRoom(r, "sangong");
    patch.password = patch.host ? getHostRoomPassword(r.code, r.passwordVersion) : "";
    if (lobbyInvite(this.room) !== lobbyInvite(r)) {
      this.releaseCode();
      Object.assign(patch, { qrLocal: false, qrImage: "", qrFailed: false });
    }
  },
  resetSession() {
    this.seq++;
    this.disconnect();
    this.cancelAnimations();
    this.stopMatchGuide();
    this.hideProps();
    this.audio.stop();
    this.chat.leave();
    this.releaseCode();
    this.room = this.link = this.pending = this.matchFields = this.editingConfig = null;
    this.matchSettings = this.matchRecords = null;
    this.resuming = this.syncing = this.dirty = this.forceRefresh = false;
    this.setData({ ...empty, ...this.resetTableChat() });
  },
  clearRoom(code = this.room?.code || this.data.resumeCode, home = false) {
    this.resetSession();
    if (code) clearRecentScoreRoom(code);
    wx.removeStorageSync(this.api.storage);
    this.setData(
      this.configPatch({
        ...initialRates,
        limit: 6,
        cap: 20,
        timed: false,
        bank: "nine",
        password: password(),
      }),
    );
    this.finishGameSession();
    if (home) this.goHome();
  },
};
module.exports = { empty, sessionMethods, toast };
