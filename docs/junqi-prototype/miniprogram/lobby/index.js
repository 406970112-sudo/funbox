const QRCode = require("./qrcode/index");
const { tapLight } = require("../utils/haptics");
const { dismissSheet } = require("../utils/sheet-motion");

const editorFields = {
  title: { label: "房间名称", hint: "输入本局使用的房间名称", type: "text", length: 12 },
  name: { label: "我的昵称", hint: "仅用于本次房间", type: "text", length: 32 },
  password: { label: "房间密码", hint: "请输入 4～6 位数字", type: "number", length: 6 },
};
const variants = [
  { id: "dark", label: "暗棋", tip: "先布阵，再试探对手。只有自己的棋子可见。" },
  { id: "open", label: "明棋", tip: "双方布阵后亮明棋子，比一比谁算得远。" },
  { id: "flip", label: "翻棋", tip: "棋子打乱扣放。每手可以翻一枚棋，或走一步。" },
];
const options = {
  variant: variants.map(item => item.id),
  seconds: [30, 60, 0],
  first: ["host", "guest", "random"],
  level: [1, 2, 3],
};
const numberCode = () => String(Math.floor(100000 + Math.random() * 900000));
const DEMO = { code: "385612", password: "2026" };
const initial = {
  draft: { mode: "ai", variant: "dark", level: 2, first: "host", seconds: 0, name: "小北", title: "好友军棋局", password: numberCode() },
  lobbyIdentity: 1, lobbyRoles: ["游客", "已登录用户", "VIP", "SVIP"],
  limits: options.seconds,
  levels: [{ id: 1, label: "轻松" }, { id: 2, label: "进阶" }, { id: 3, label: "高手" }],
  variants,
  variantTips: variants.reduce((items, v) => ({ ...items, [v.id]: v.tip }), {}),
  lobbySheet: "", lobbyError: "", lobbyField: "", lobbyJoinCode: "", lobbyPassword: "",
  editingField: "", roomEditor: null, lobbyRoom: null, lobbyQr: [], lobbyBusy: false,
  lobbyTitles: {
    join: "输入房间码加入", scan: "扫码加入", invite: "好友邀请你下军棋", share: "邀请好友",
    qr: "邀请好友", leave: "解散房间？", exit: "退出房间？", overwrite: "开始新练习？", account: "本局身份",
  },
};

// Invitations carry game options and a demo room number only. No passwords or account data.
function invitation(code, draft) {
  return ["junqi-demo", code, draft.variant, draft.seconds, draft.first].join(":");
}
function parseInvitation(raw) {
  const match = /^junqi-demo:(\d{6}):(dark|open|flip):(30|60|0):(host|guest|random)$/.exec(raw);
  if (!match) return null;
  const [, code, variant, seconds, first] = match;
  return { code, variant, seconds: Number(seconds), first: first === "random" ? first : first === "host" ? "guest" : "host" };
}

// Draw horizontal runs of modules as native views. This also avoids covering the sheet
// with a native canvas on older devices. Both sizes retain a four-module quiet zone.
function qrRows(code, draft) {
  const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M);
  qr.addData(invitation(code, draft));
  qr.make();
  const n = qr.getModuleCount();
  const rows = [];
  const unit = 100 / (n + 8);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n;) {
      if (!qr.isDark(y, x)) { x++; continue; }
      const start = x;
      while (x < n && qr.isDark(y, x)) x++;
      rows.push(`left:${((start + 4) * unit).toFixed(4)}%;top:${((y + 4) * unit).toFixed(4)}%;width:${((x - start) * unit).toFixed(4)}%;height:${unit.toFixed(4)}%;`);
    }
  }
  return rows;
}
function member(seat, name, avatar) {
  const key = "avatars/" + avatar + ".jpg";
  return { seat, name, initial: Array.from(name)[0], fallback: key, presetKey: key, backupKey: "avatars/cat.jpg" };
}
function roomFor(draft, code, owner) {
  const self = member(0, draft.name, "panda");
  const friend = member(1, "阿远", "fox");
  return {
    code, owner, seats: owner ? 1 : 2,
    title: owner ? draft.title : "阿远的军棋局",
    password: owner ? draft.password : "",
    players: owner ? [self] : [self, friend],
    variant: variants.find(item => item.id === draft.variant).label,
    first: { host: "我先手", guest: "好友先手", random: "随机先手" }[draft.first],
    limit: draft.seconds ? "每手 " + draft.seconds + " 秒" : "不限时",
  };
}

const methods = {
  noop() {},
  switchMode(e) {
    const mode = e.currentTarget.dataset.mode === "create" ? "friend" : "ai";
    if (this.data.draft.mode === mode) return;
    tapLight();
    this.setData({ "draft.mode": mode, lobbyError: "" });
  },
  lobbyChoose(e) {
    const { field, value } = e.currentTarget.dataset;
    const next = field === "seconds" || field === "level" ? Number(value) : value;
    if (options[field] && options[field].includes(next) && this.data.draft[field] !== next) {
      tapLight();
      this.setData({ ["draft." + field]: next });
    }
  },

  // The room-create editor owns its draft until the user confirms.
  beginInlineEdit(e) {
    const { field } = e.currentTarget.dataset;
    if (!editorFields[field]) return;
    this.setData({
      editingField: field,
      roomEditor: { ...editorFields[field], value: this.data.draft[field], keyboard: 0, error: "" },
    });
  },
  moveCreateEditor(e) {
    if (this.data.editingField) this.setData({ "roomEditor.keyboard": e.detail.height || 0 });
  },
  editCreateValue(e) {
    if (this.data.editingField) this.setData({ "roomEditor.value": e.detail.value, "roomEditor.error": "" });
  },
  endInlineEdit() { this.setData({ editingField: "", roomEditor: null }); },
  saveCreateValue(e) {
    const { editingField, roomEditor } = this.data;
    if (!editingField || !roomEditor) return;
    const value = (e.detail.value == null ? roomEditor.value : e.detail.value).trim();
    if (!value) return this.setData({ "roomEditor.error": "请填写" + roomEditor.label });
    if (editingField === "password" && !/^\d{4,6}$/.test(value)) return this.setData({ "roomEditor.error": roomEditor.hint });
    this.setData({ ["draft." + editingField]: value, editingField: "", roomEditor: null, lobbyError: "" });
  },
  openLobbySheet(e) {
    const sheet = e.currentTarget.dataset.lobby;
    this.setData({ lobbySheet: sheet, lobbyField: "", lobbyError: "", lobbyNickname: this.data.draft.name });
  },
  closeLobbySheet(e) {
    if (this.data.lobbyBusy) return;
    this.lobbyInvitation = null;
    dismissSheet(this, e, "lobbySheet", { lobbySheet: "", lobbyField: "", lobbyError: "" });
  },
  startLobby() {
    if (this.data.phase !== "entry" || this.data.lobbySheet) return;
    const { draft, resumePractice } = this.data;
    if (draft.mode === "ai") {
      if (resumePractice) return this.setData({ lobbySheet: "overwrite" });
      return this.beginMatch();
    }
    if (!draft.title.trim()) return this.setData({ lobbyError: "请填写房间名称" });
    if (!draft.name.trim()) return this.setData({ lobbyError: "请填写我的昵称" });
    if (!/^\d{4,6}$/.test(draft.password)) return this.setData({ lobbyError: "房间密码为 4～6 位数字" });
    const code = numberCode();
    this.setData({
      phase: "waiting", lobbyRoom: roomFor(draft, code, true), lobbyQr: qrRows(code, draft),
      lobbyError: "", lobbySheet: "",
    });
  },
  startLobbyGame() {
    if (this.data.phase === "waiting" && this.data.lobbyRoom.seats === 2) this.beginMatch();
  },
  lobbyInviteGuest() {
    if (this.data.phase !== "waiting" || this.data.lobbyRoom.seats !== 1) return;
    this.setData({
      lobbySheet: "", "lobbyRoom.seats": 2, "lobbyRoom.players[1]": member(1, "阿远", "fox"),
    });
    this.toast("阿远已入座");
  },
  lobbyCopy() {
    const { code, password } = this.data.lobbyRoom;
    wx.setClipboardData({
      data: password ? "军棋样稿 房间码 " + code + " 密码 " + password : code,
      fail: () => this.toast("复制失败，请手动输入房间码"),
    });
  },
  confirmLobbyAction() {
    if (this.data.lobbySheet === "overwrite") {
      this.setData({ lobbySheet: "" });
      return this.beginMatch();
    }
    this.setData({
      phase: "entry", lobbyRoom: null, lobbySheet: "", lobbyQr: [], lobbyPassword: "",
      lobbyJoinCode: "", "draft.password": numberCode(),
    });
  },

  lobbyEdit(e) {
    const { field } = e.currentTarget.dataset;
    if (!["lobbyJoinCode", "lobbyPassword", "lobbyNickname"].includes(field)) return;
    this.setData({ [field]: e.detail.value, lobbyError: "", lobbyField: "" });
  },
  fillLobbyExample() {
    this.setData({ lobbyJoinCode: DEMO.code, lobbyPassword: DEMO.password, lobbyError: "", lobbyField: "" });
  },
  lobbyScan(e) {
    const showInvite = invite => {
      this.lobbyInvitation = invite;
      this.setData({ lobbySheet: "invite", lobbyJoinCode: invite.code, lobbyError: "", lobbyBusy: false });
    };
    if (e.currentTarget.dataset.example) return showInvite({ code: DEMO.code });
    if (!wx.scanCode) return this.setData({ lobbyError: "此设备无法扫码，请使用示例邀请" });
    this.setData({ lobbyBusy: true, lobbyError: "" });
    wx.scanCode({
      scanType: ["qrCode"],
      success: res => {
        const invite = parseInvitation(res.result);
        if (invite) return showInvite(invite);
        this.setData({ lobbyBusy: false, lobbyError: "请扫描军棋样稿的房间邀请码" });
      },
      fail: err => this.setData({
        lobbyBusy: false, lobbyError: /cancel/.test(err.errMsg) ? "" : "扫码失败，请重试或使用示例邀请",
      }),
    });
  },
  joinLobby() {
    const { lobbyNickname, lobbyJoinCode, lobbyPassword, lobbySheet, draft } = this.data;
    const fail = (field, error) => this.setData({ lobbyField: field, lobbyError: error });
    const name = lobbyNickname.trim();
    if (lobbySheet === "join") {
      if (!/^\d{6}$/.test(lobbyJoinCode)) return fail("lobbyJoinCode", "请输入 6 位数字房间码");
      if (!/^\d{4,6}$/.test(lobbyPassword)) return fail("lobbyPassword", "请输入 4～6 位数字密码");
      if (lobbyJoinCode !== DEMO.code) return fail("lobbyJoinCode", "未找到此房间，请使用示例房间码");
      if (lobbyPassword !== DEMO.password) return fail("lobbyPassword", "密码不正确，请重试");
    } else if (lobbySheet !== "invite" || !this.lobbyInvitation) return;
    if (!name) return fail("lobbyNickname", "请填写我的昵称");
    const next = { ...draft, name };
    const info = this.lobbyInvitation;
    if (info && info.variant) Object.assign(next, { variant: info.variant, first: info.first, seconds: info.seconds });
    this.lobbyInvitation = null;
    this.setData({
      draft: next, phase: "waiting", lobbyRoom: roomFor(next, lobbyJoinCode, false), lobbyQr: [],
      lobbyError: "", lobbyField: "", lobbySheet: "", lobbyPassword: "", lobbyJoinCode: "",
    });
  },
};

module.exports = { initial, methods };
