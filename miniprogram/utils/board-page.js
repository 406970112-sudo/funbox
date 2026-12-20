const { bindPageTheme, getInitialPageThemeData } = require("./theme");
const { dismissSheet, finishSheetClose } = require("./sheet-motion");
const { motionClass } = require("./ui-motion");
const { getFeatureEntriesSnapshot } = require("./feature-entries");
const { recordRecentTool } = require("./discover-entries");
const { roomCreateMethods } = require("./room-create");
const { getStoredUser } = require("./auth");
const { profileAvatar, initialOf } = require("./profile-avatar");
const haptics = require("./haptics");
const { session } = require("./battle-api");
const { boardOnline, savedRoom } = require("./board-online");

const password = () => String(Math.floor(100000 + Math.random() * 900000));
const empty = {
  editingField: "", roomEditor: null, errorField: "", confirmation: null, closingSheet: "",
  resultNotice: "", retrying: false, flash: "", turnNotice: "", toastText: "", toastNonce: 0,
  phase: "entry", sheet: "", resumeCode: "", code: "", error: "", busy: false, offer: null,
  joinCode: "", joinPassword: "", roomTitle: "", roomPassword: "", players: [], disconnected: false,
  selected: -1, hint: -1, step: 0, count: 0, zoom: false, x: 0, y: 0, stones: {}, last: -1, stroke: "",
  replaying: false, online: false, ended: false, localQr: false, qrPath: "",
};

function boardPage({ gameId, gameTitle, links, localGame, play, axis = [], cells = [] }) {
  const SETTINGS = "funbox." + gameId + ".settings.v1";
  const chess = gameId === "xiangqi";
  return {
    ...roomCreateMethods,
    ...boardOnline(gameId, gameTitle, links),
    ...play,
    data: {
      ...getInitialPageThemeData(), ...empty, axis, cells, chess, gameTitle,
      pieces: "/packages/" + gameId + "/art/pieces.png",
      trophy: "/packages/" + gameId + (chess ? "/art/cup.png" : "/art/pieces.png"),
      order: false, sound: true,
      draft: { mode: "friend", title: chess ? "好友象棋局" : "好友棋局", name: "", password: "", first: chess ? "host" : "random", seconds: chess ? 30 : 0, level: "medium" },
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
      this.setData({ order: !!prefs?.order, sound: prefs?.sound !== false });
    },

    live(epoch = this.epoch) {
      return this.active && this.epoch === epoch && this._tplRuntime.live();
    },
    onShow() {
      if (this.active) return;
      this.active = true;
      this.epoch++;
      this.unbind = bindPageTheme(this);
      recordRecentTool(gameId);
      const api = session(this._tplPlacement, gameId);
      const changed = !this.api || !this.api.current();
      this.api = api;
      if (changed) {
        this.game = null;
        this.creation = null;
        this.setData({ ...empty, draft: { ...this.data.draft, name: api.username, password: password() } });
      }
      this.setData({
        historyEntry: chess ? getFeatureEntriesSnapshot("profile").entries.gameHistory : "",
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
      this.active = false;
      finishSheetClose(this);
      this.epoch++;
      this.pauseTime = Date.now();
      this.unbind?.();
      this.stopNetwork();
      this.stopReplay();
      clearInterval(this.ticker);
      clearTimeout(this.thinking);
      clearTimeout(this.effectTimer);
      clearTimeout(this.noticeTimer);
      if (this.data.turnNotice && !this._tplDisposed) this.setData({ turnNotice: "" });
      this.audio?.stop();
      if (this.data.flash && !this._tplDisposed) this.setData({ flash: "" });
      if (["qr", "confirm"].includes(this.data.sheet) && !this._tplDisposed) this.setData({ sheet: "", confirmation: null });
    },
    onUnload() { this.audio?.destroy(); },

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
      if (!this.data.busy) wx.navigateTo({ url: "/pages/auth/index" });
    },
    switchMode(e) {
      const tab = e.currentTarget.dataset.mode;
      if (this.data.busy || !["create", "join"].includes(tab)) return;
      // The shared room tabs use create/join for the left and right positions.
      const mode = tab === "create" ? "friend" : "ai";
      if (this.data.draft.mode === mode) return;
      haptics.tapLight();
      this.setData({ "draft.mode": mode, editingField: "", roomEditor: null, error: "" });
    },
    setCreateField(field, value) {
      this.setData({ ["draft." + field]: value, error: "" });
    },
    choose(e) {
      const { field, value } = e.currentTarget.dataset;
      if (this.data.busy || !["first", "seconds", "level"].includes(field)) return;
      this.setCreateField(field, field === "seconds" ? Number(value) : value);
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
    setPreference(e) {
      const key = e.currentTarget.dataset.key;
      if (key !== "order" && key !== "sound") return;
      this.setData({ [key]: !!e.detail.value });
      if (!this.data.sound) this.audio?.stop();
      wx.setStorageSync(SETTINGS, { order: this.data.order, sound: this.data.sound });
    },
    avatarError(e) {
      const i = e.currentTarget.dataset.index;
      const p = this.data.players[i];
      if (p && p.image !== p.fallback) this.setData({ ["players[" + i + "].image"]: p.fallback });
    },

    start() {
      if (!this.live() || this.data.busy) return;
      const { mode, title, name, password, seconds, first } = this.data.draft;
      if (mode === "ai") return this.startLocal();
      if (mode !== "friend") return;
      if (!title.trim()) return this.setData({ error: "请填写房间名称" });
      if (!name.trim()) return this.setData({ error: "请填写我的昵称" });
      if (!/^\d{4,6}$/.test(password)) return this.setData({ error: "房间密码为 4～6 位数字" });
      return this.command("create", { name: name.trim(), title: title.trim(), password, seconds, first });
    },
    startLocal(previous) {
      this.setData({ sheet: "", error: "" });
      this.showGame(localGame(this.data.draft, Date.now(), previous));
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
          wx.navigateTo({ url: links.invitePath(link.invite, link.from) });
        },
        fail: err => { if (!/cancel/.test(err.errMsg)) this.toast("扫码失败，请重试"); },
      });
    },

    confirmAction(e) {
      this.showConfirmation(e.currentTarget.dataset.action);
    },
    showConfirmation(action) {
      const g = this.game;
      if (!g || this.data.busy || this.data.closingSheet || this.data.disconnected) return;
      const messages = {
        resign: ["确认认输？", "认输后，本局由对方获胜。", "确认认输"],
        restart: ["重新开局？", "当前对局不计入比分。", "重新开局"],
        leave: g.phase === "result" ? ["返回大厅？", "离开房间后，好友将无法接受这次邀请。", "返回大厅"]
          : g.me === 0 ? ["解散房间？", "解散后，好友将无法加入这个房间。", "解散房间"]
          : ["退出房间？", "退出后，房主仍会留在房间内。", "退出房间"],
        quit: ["退出本局？", "返回大厅后，本局进度将清除。", "退出练习"],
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
      this.stopReplay();
      this.stopNetwork();
      clearTimeout(this.thinking);
      clearTimeout(this.noticeTimer);
      this.game = null;
      this.invite = "";
      this.setData({ ...empty, resumeCode: savedRoom(this.api), "draft.password": password() });
    },
  };
}

module.exports = { boardPage };
