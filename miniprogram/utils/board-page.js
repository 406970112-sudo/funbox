const { bindPageTheme, getInitialPageThemeData } = require("./theme");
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
  editingField: "", roomEditor: null,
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
      ...getInitialPageThemeData(), ...empty, axis, cells, order: false, sound: true,
      draft: { mode: "friend", title: chess ? "好友象棋局" : "好友棋局", name: "", password: "", first: chess ? "host" : "random", seconds: chess ? 30 : 0, level: "medium" },
      limits: [30, 60, 0],
      levels: [{ id: "easy", label: "轻松" }, { id: "medium", label: "进阶" }, { id: "hard", label: "高手" }],
    },

    onLoad(options) {
      this.epoch = 0;
      const raw = options.invite || options.scene;
      this.link = links.inviteFrom(raw);
      this.openCode = !this.link && /^\d{6}$/.test(options.resume) ? options.resume : "";
      if (raw && !this.link) this.toast("邀请无效，请向房主重新获取");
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
      this.ticker = setInterval(() => this.tick(), 300);
      if (this.game?.code) {
        this.layoutBoard(this.data.zoom);
        this.previewQr?.();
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
      this.epoch++;
      this.pauseTime = Date.now();
      this.unbind?.();
      this.stopNetwork();
      this.stopReplay();
      clearInterval(this.ticker);
      clearTimeout(this.thinking);
      clearTimeout(this.effectTimer);
      this.audio?.stop();
      if (this.data.flash && !this._tplDisposed) this.setData({ flash: "" });
      if (this.data.sheet === "qr" && !this._tplDisposed) this.setData({ sheet: "" });
    },
    onUnload() { this.audio?.destroy(); },

    toast(title) { wx.showToast({ title, icon: "none" }); },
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
        this.setData({ [field]: e.detail.value, error: "" });
      }
    },
    openSheet(e) {
      if (!this.data.busy) this.setData({ sheet: e.currentTarget.dataset.sheet, error: "" });
    },
    closeSheet() {
      if (this.data.busy) return;
      if (!this.previewQr) this.releaseQr();
      this.setData({ sheet: "", error: "" }, () => this.previewQr?.());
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
      const { draft, joinCode: code, joinPassword: password, sheet } = this.data;
      const name = draft.name.trim();
      if (!name) return this.setData({ error: "请填写我的昵称" });
      if (sheet === "invite" && this.invite) return this.command("join", { invite: this.invite, name });
      if (!/^\d{6}$/.test(code)) return this.setData({ error: "请输入 6 位数字房间码" });
      if (!/^\d{4,6}$/.test(password)) return this.setData({ error: "请输入 4～6 位数字密码" });
      return this.command("join", { code, password, name });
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
      const action = e.currentTarget.dataset.action;
      const g = this.game;
      const messages = {
        resign: ["确认认输？", "认输后，本局由对方获胜。", "认输"],
        restart: ["重新开局？", "当前对局不计入比分。", "重新开局"],
        leave: [g.me === 0 ? "解散房间？" : "退出房间？", "确定返回" + gameTitle + "大厅吗？", "确定"],
        quit: ["退出本局？", "返回大厅后，本局进度将清除。", "退出"],
      };
      const [title, content, confirmText] = messages[action];
      const epoch = this.epoch;
      wx.showModal({ title, content, confirmText, success: res => {
        if (!res.confirm || !this.live(epoch) || g !== this.game || (action !== "leave" && g.phase !== "playing")) return;
        this.closeSheet();
        if (action === "quit") return this.toEntry();
        if (g.code) return this.command(action);
        if (action === "restart") return this.startLocal(g);
        this.local(action);
      } });
    },
    rematch() {
      this.stopReplay();
      if (this.game.code) return this.command("rematch");
      this.startLocal(this.game);
    },
    back() {
      if (this.game?.code && !this.data.ended) return this.command("leave");
      this.toEntry();
    },
    toEntry() {
      this.stopReplay();
      this.stopNetwork();
      clearTimeout(this.thinking);
      this.game = null;
      this.invite = "";
      this.setData({ ...empty, resumeCode: savedRoom(this.api), "draft.password": password() });
    },
  };
}

module.exports = { boardPage };
