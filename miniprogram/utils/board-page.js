const { navigateTo } = require("./page-entry");
const { bindPageTheme, getInitialPageThemeData } = require("./theme");
const { dismissSheet, finishSheetClose } = require("./sheet-motion");
const { motionClass } = require("./ui-motion");
const { getFeatureEntriesSnapshot, canOpenFeatureEntry, onFeatureSnapshot } = require("./feature-entries");
const { recordRecentTool } = require("./discover-entries");
const { roomCreateMethods } = require("./room-create");
const { getStoredUser } = require("./auth");
const { profileAvatar, initialOf } = require("./profile-avatar");
const haptics = require("./haptics");
const { session } = require("./battle-api");
const { boardOnline, savedRoom } = require("./board-online");
const { practicePreview } = require("./board-avatars");

const { options: gameOptions, saveProgress, readPractice, restorePractice } = require("./board-practice");
const { createBoardAudio } = require("./board-audio");

const password = () => String(Math.floor(100000 + Math.random() * 900000));
const baseEmpty = {
  editingField: "", roomEditor: null, errorField: "", confirmation: null, closingSheet: "",
  resultNotice: "", retrying: false, flash: "", turnNotice: "", toastText: "", toastNonce: 0,
  phase: "entry", sheet: "", resumeCode: "", code: "", error: "", busy: false, offer: null,
  joinCode: "", joinPassword: "", roomTitle: "", roomPassword: "", players: [], disconnected: false,
  selected: -1, hint: -1, step: 0, count: 0, zoom: false, x: 0, y: 0, stones: {}, last: -1, stroke: "",
  pendingPoint: -1, pendingFrom: -1, analyzing: false, resumePractice: false, notationOpen: false, notationRows: [],
  replaying: false, online: false, ended: false, localQr: false, qrPath: "",
};

function boardPage({ gameId, gameTitle, links, rules, play, chapters, axis = [], cells = [], initial = {} }) {
  const empty = { ...baseEmpty, ...initial };
  const SETTINGS = "funbox." + gameId + ".settings.v1";
  const junqi = gameId === "junqi";
  const chess = gameId === "xiangqi" || junqi;
  return {
    ...roomCreateMethods,
    ...require("./table-props").methods,
    ...boardOnline(gameId, gameTitle, links),
    ...play,
    data: {
      ...getInitialPageThemeData(), ...empty, axis, cells, chess, junqi, gameTitle, chapters,
      pieces: junqi ? "" : gameId + "/pieces.png",
      trophy: (junqi ? "xiangqi" : gameId) + "/cup.png", confirm: true, showCoords: false, celebrateNonce: 0,
      order: false, sound: true,
      draft: {
        mode: junqi ? "ai" : "friend", ...(junqi ? { variant: "dark" } : {}),
        title: junqi ? "好友军棋局" : chess ? "好友象棋局" : "好友棋局", name: "", password: "",
        first: chess ? "host" : "random", seconds: chess && !junqi ? 30 : 0, level: "medium",
      },
      limits: [30, 60, 0],
      levels: [{ id: "easy", label: "轻松" }, { id: "medium", label: "进阶" }, { id: "hard", label: "高手" }],
    },

    onLoad(options) {
      this.epoch = 0;
      const raw = options.invite || options.scene;
      this.link = links.inviteFrom(raw);
      this.openCode = !this.link && /^\d{6}$/.test(options.resume) ? options.resume : "";
      this.invalidInvite = raw && !this.link;
      const prefs = wx.getStorageSync(SETTINGS);
      this.audio = createBoardAudio(gameId);
      this.setData({
        order: prefs?.order === true, sound: prefs?.sound !== false, confirm: junqi ? prefs?.confirm === true : prefs?.confirm !== false,
        ...(junqi ? { effects: prefs?.effects !== false, vibration: prefs?.vibration !== false } : {}),
        showCoords: prefs?.showCoords === true, draft: { ...this.data.draft, ...gameOptions(prefs) },
      });
    },

    live(epoch = this.epoch) {
      return this.active && this.epoch === epoch && this._tplRuntime.live();
    },
    onShow() {
      if (this.active) return;
      this.active = true;
      this.epoch++;
      this.stopHistoryEntry = onFeatureSnapshot(() => {
        const historyEntry = getFeatureEntriesSnapshot("profile").entries.gameHistory;
        if (this.active && historyEntry !== this.data.historyEntry) this.setData({ historyEntry });
      });
      this.unbind = bindPageTheme(this);
      recordRecentTool(gameId);
      const api = session(this._tplPlacement, gameId);
      const restoring = this.api?.canResumeGuest?.();
      const changed = !this.api || restoring || !this.api.current();
      if (this.game?.code && restoring) this.openCode = this.game.code;
      this.api = api;
      if (changed) {
        this.game = null;
        this.guardExit(null);
        this.creation = null;
        this.setData({ ...empty, practiceFace: practicePreview(), draft: { ...this.data.draft, name: api.username, password: password() } });
      }
      this.setData({
        historyEntry: getFeatureEntriesSnapshot("profile").entries.gameHistory,
        resumePractice: !!readPractice(api),
        signedIn: !!api.token, accountName: api.username || (api.token ? "已登录" : "游客"),
        accountInitial: api.token ? initialOf(api.username || "功能盒用户") : "游",
        ...profileAvatar(api.token && getStoredUser()),
        busy: false, motionClass: motionClass(), resumeCode: savedRoom(api),
      });
      if (this.invalidInvite) {
        this.invalidInvite = false;
        this.toast("邀请无效，请向房主重新获取");
      }
      this.ticker = setInterval(() => this.tick(), 300);
      if (this.game?.code) {
        this.layoutBoard(this.data.zoom);
        this.previewQr();
        this.watchRoom();
        this.sync();
      } else if (this.game) {
        if (this.pauseTime && this.game.phase === "playing") this.game.startedAt += Date.now() - this.pauseTime;
        this.layoutBoard(this.data.zoom);
        this.scheduleAI();
      } else if (this.link) {
        this.invite = this.link.invite;
        this.link = null;
        this.setData({ sheet: "invite" });
      } else if (this.openCode) {
        const code = this.openCode;
        this.openCode = "";
        this.command("sync", { code });
      }
      this.pauseTime = 0;
    },
    onHide() {
      this.stopHistoryEntry?.();
      this.hideProps();
      this.resetBoardView?.();
      this.saveLocal();
      this.active = false;
      finishSheetClose(this);
      this.epoch++;
      this.pauseTime = Date.now();
      this.unbind?.();
      this.stopNetwork();
      this.stopReplay();
      clearInterval(this.ticker);
      this.cancelAnalysis();
      clearTimeout(this.effectTimer);
      clearTimeout(this.noticeTimer);
      if (this.data.turnNotice && !this._tplDisposed) this.setData({ turnNotice: "" });
      this.audio?.stop();
      if ((this.data.flash || this.data.slideTo >= 0) && !this._tplDisposed) this.setData({ flash: "", slideTo: -1 });
      if (["qr", "confirm"].includes(this.data.sheet) && !this._tplDisposed) this.setData({ sheet: "", confirmation: null });
    },
    onUnload() { this.hideProps(); this.guardExit(null); this.audio?.destroy(); },

    guardExit(game) {
      const editing = game?.phase === "deploy" && !game.junqi?.ready[game.me === game.black ? 1 : 0];
      const message = editing ? "尚未确认布阵，离开后未保存的调整将丢失。"
        : game?.phase !== "playing" ? "" : !game.code ? "练习进行中，返回后可在大厅继续。"
        : game.seconds ? "离开后计时仍会继续，可在大厅回到棋局。" : "对局进行中，离开后可在大厅回到棋局。";
      if (this.exitMessage === message) return;
      this.exitMessage = message;
      if (message) wx.enableAlertBeforeUnload?.({ message });
      else wx.disableAlertBeforeUnload?.();
    },
    openHistory() {
      if (!canOpenFeatureEntry(this.data.historyEntry)) return;
      navigateTo(wx, { url: "/pages/game-history/index?game=games" });
    },
    saveLocal() {
      try { saveProgress(this.api, this.game, Date.now()); }
      catch { if (!this._tplDisposed) this.toast("练习进度未保存，请检查本机存储空间"); }
    },
    resumeLocal() {
      if (!this.live() || this.game || this.data.busy || !this.api.current()) return;
      const g = restorePractice(this.api, rules, this.data.draft.name, Date.now(), this.data.practiceFace.seed);
      if (!g) {
        this.setData({ resumePractice: false });
        return this.toast("上次练习无法恢复，请重新开局");
      }
      this.showGame(g);
    },

    toast(title) { this.setData({ toastText: title, toastNonce: this.data.toastNonce + 1 }); },
    offerNotice(title) {
      const { windowHeight, windowWidth } = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      if (this.data.sheet || (!this.data.zoom && windowHeight - windowWidth >= (chess ? 500 : 360))) {
        return this.toast(title);
      }
      // Keep the clock and check warning visible when the top margin is too small for a toast.
      clearTimeout(this.noticeTimer);
      this.setData({ turnNotice: title });
      this.noticeTimer = setTimeout(() => {
        if (this.live()) this.setData({ turnNotice: "" });
      }, 2000);
    },
    openAuth() {
      if (!this.data.busy) navigateTo(wx, { url: "/pages/auth/index" });
    },
    switchMode(e) {
      const tab = e.currentTarget.dataset.mode;
      if (this.data.busy || !["create", "join"].includes(tab)) return;
      // The shared room tabs use create/join for the left and right positions.
      const mode = tab === "create" ? "friend" : "ai";
      if (this.data.draft.mode === mode) return;
      haptics.tapLight();
      this.setData({ "draft.mode": mode, editingField: "", roomEditor: null, error: "" });
      this.savePreferences();
    },
    setCreateField(field, value) {
      this.setData({ ["draft." + field]: value, error: "" });
    },
    choose(e) {
      const { field, value } = e.currentTarget.dataset;
      if (this.data.busy || (!["first", "seconds", "level"].includes(field) && !(junqi && field === "variant"))) return;
      const option = gameOptions({ [field]: field === "seconds" ? Number(value) : value });
      if (option[field] === undefined) return;
      this.setCreateField(field, option[field]);
      this.savePreferences();
    },
    edit(e) {
      const field = e.currentTarget.dataset.field;
      if (!this.data.busy && ["draft.name", "joinCode", "joinPassword"].includes(field)) {
        this.setData({ [field]: e.detail.value, error: "", errorField: "" });
      }
    },
    openSheet(e) {
      if (this.data.busy || this.data.closingSheet) return;
      const sheet = e.currentTarget.dataset.sheet;
      const fromSettings = sheet === "rules" && this.data.sheet === "settings";
      this.setData({ sheet, fromSettings, error: "", errorField: "" });
    },
    closeSheet(e) {
      if (this.data.busy || this.data.closingSheet) return;
      if (this.data.sheet === "rules" && this.data.fromSettings) {
        return this.setData({ sheet: "settings", fromSettings: false });
      }
      dismissSheet(this, e, "sheet", { sheet: "", confirmation: null, error: "", errorField: "" }, () => this.previewQr());
    },
    noop() {},
    savePreferences() {
      const { order, sound, confirm, showCoords, draft } = this.data;
      try { wx.setStorageSync(SETTINGS, { order, sound, confirm, showCoords, ...gameOptions(draft),
        ...(junqi ? { effects:this.data.effects, vibration:this.data.vibration } : {}) }); }
      catch { this.toast("偏好未保存，请检查本机存储空间"); }
    },
    setPreference(e) {
      const key = e.currentTarget.dataset.key;
      if (!["order", "sound", "confirm", "showCoords"].includes(key) && !(junqi && ["effects","vibration"].includes(key))) return;
      this.setData({ [key]: !!e.detail.value });
      if (!this.data.sound) this.audio?.stop();
      if (key === "confirm") {
        this.setData({ selected: -1 });
        this.resetSelection?.();
      }
      if (key === "showCoords") this.layoutBoard(this.data.zoom);
      this.savePreferences();
    },
    avatarError(e) {
      const i = e.currentTarget.dataset.index;
      const p = this.data.players[i];
      if (p?.image) this.setData({ ["players[" + i + "].image"]: "" });
    },

    start() {
      if (!this.live() || this.data.busy) return;
      const { mode, title, name, password, seconds, first } = this.data.draft;
      if (mode === "ai") return this.data.resumePractice ? this.showConfirmation("overwrite") : this.startLocal();
      if (mode !== "friend") return;
      if (!title.trim()) return this.setData({ error: "请填写房间名称" });
      if (!name.trim()) return this.setData({ error: "请填写我的昵称" });
      if (!/^\d{4,6}$/.test(password)) return this.setData({ error: "房间密码为 4～6 位数字" });
      return this.command("create", {
        name: name.trim(), title: title.trim(), password, seconds, first,
        ...(junqi ? { variant: this.data.draft.variant } : {}),
      });
    },
    startLocal(previous) {
      if (!this.canStartGame()) return;
      this.setData({ sheet: "", error: "" });
      const form = previous ? { ...this.data.draft, ...gameOptions(previous) } : this.data.draft;
      const game = rules.localGame(form, Date.now(), previous, previous?.phase === "playing");
      game.avatarSeed = previous?.avatarSeed ?? this.data.practiceFace.seed;
      this.showGame(game);
    },
    startRoom() { return this.command("start"); },
    join() {
      if (this.data.busy || this.data.closingSheet) return;
      const { draft, joinCode: code, joinPassword: password, sheet } = this.data;
      const name = draft.name.trim();
      if (sheet === "join") {
        if (!/^\d{6}$/.test(code)) return this.setData({ errorField: "joinCode", error: "请输入 6 位数字房间码" });
        if (!/^\d{4,6}$/.test(password)) return this.setData({ errorField: "joinPassword", error: "请输入 4～6 位数字密码" });
      }
      if (!name) return this.setData({ errorField: "draft.name", error: "请填写我的昵称" });
      if (sheet === "invite" && this.invite) return this.command("join", { invite: this.invite, name });
      if (sheet === "join") return this.command("join", { code, password, name });
    },
    scan() {
      wx.scanCode({
        scanType: ["qrCode", "wxCode"],
        success: res => {
          const link = links.inviteFrom(res.path || res.result);
          if (!link) return this.toast("请扫描" + gameTitle + "房间邀请码");
          navigateTo(wx, { url: links.invitePath(link.invite, link.from) });
        },
        fail: err => { if (!/cancel/.test(err.errMsg)) this.toast("扫码失败，请重试"); },
      });
    },

    confirmAction(e) {
      this.showConfirmation(e.currentTarget.dataset.action);
    },
    showConfirmation(action) {
      const g = this.game;
      if ((!g && action !== "overwrite") || this.data.busy || this.data.closingSheet || this.data.disconnected) return;
      const messages = {
        cancelSetup: ["放弃布阵？", g?.code ? "离开后本局结束，双方将返回大厅。" : "未保存的布阵调整将丢失。", "放弃布阵"],
        resign: ["确认认输？", "认输后，本局由对方获胜。", "确认认输"],
        overwrite: ["开始新练习？", "上次练习还没结束，开始新局会覆盖原进度。", "开始新练习"],
        restart: ["重新开局？", "将覆盖当前进度，保留先手和比分。", "重新开局"],
        leave: g?.phase === "result" ? ["返回大厅？", "离开房间后，好友将无法接受这次邀请。", "返回大厅"]
          : g?.me === 0 ? ["解散房间？", "解散后，好友将无法加入这个房间。", "解散房间"]
          : ["退出房间？", "退出后，房主仍会留在房间内。", "退出房间"],
        quit: ["返回大厅？", g?.code ? (g.seconds ? "离开后计时仍会继续，超时判负。可从大厅回到棋局。" : "离开不会认输，可从大厅回到棋局。")
          : "练习进度将保存在本机，可从大厅继续。", "返回大厅"],
      };
      const [title, content, confirmText] = messages[action];
      this.setData({ sheet: "confirm", confirmation: { action, title, content, confirmText, version: this.data.version } });
    },
    commitAction() {
      const { sheet, confirmation, version, busy, disconnected, closingSheet } = this.data;
      if (!this.live() || busy || disconnected || closingSheet || sheet !== "confirm" ||
          !confirmation || confirmation.version !== version) return;
      const { action } = confirmation;
      const g = this.game;
      this.setData({ sheet: "", confirmation: null });
      if (!g && action === "overwrite") return this.startLocal();
      if (action === "cancelSetup" && g?.phase === "deploy") return g.code ? this.command("leave") : this.toEntry();
      if (!g || (action !== "leave" && g.phase !== "playing")) return;
      if (action === "quit") return this.toEntry();
      if (g.code) return this.command(action);
      if (action === "restart") return this.startLocal(g);
      this.local(action);
    },
    rematch() {
      if (this.data.busy || this.data.disconnected || this.data.ended || this.game?.phase !== "result" || this.game.offer) return;
      this.stopReplay();
      if (this.game.code) return this.command("rematch");
      this.startLocal(this.game);
    },
    back() {
      if (this.data.busy || this.data.disconnected) return;
      if (this.data.offer?.mine) return this.showConfirmation("leave");
      if (this.game?.code && !this.data.ended) return this.command("leave");
      this.toEntry();
    },
    toEntry() {
      this.resetBoardView?.();
      this.saveLocal();
      this.guardExit(null);
      this.stopReplay();
      this.stopNetwork();
      this.cancelAnalysis();
      clearTimeout(this.noticeTimer);
      clearTimeout(this.effectTimer);
      this.game = null;
      this.invite = "";
      this.setData({ ...empty, practiceFace: practicePreview(), resumePractice: !!readPractice(this.api),
        resumeCode: savedRoom(this.api), "draft.password": password() });
      this.finishGameSession();
    },
  };
}

module.exports = { boardPage };
