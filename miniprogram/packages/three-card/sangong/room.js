const { navigateTo } = require("../../../utils/page-entry");
const { PAGE, inviteFrom, invitePath } = require("../../../utils/sangong-link");
const { lobbyInvite } = require("../shared/table-tools");
const { bankFor, caps } = require("./view");
const { toast } = require("./session");
const { rateFields, rateConfig, sameRates } = require("./multipliers");

const dataset = (e) => e.currentTarget.dataset;
const confirm = (title, content, label) =>
  new Promise((resolve) =>
    wx.showModal({
      title,
      content,
      confirmText: label,
      confirmColor: "#b4472f",
      success: (r) => resolve(r.confirm),
      fail: () => resolve(false),
    }),
  );
const validName = (value) =>
  !!value.trim() && Array.from(value.trim()).length <= 32 && !/[\x00-\x1f\x7f-\x9f]/.test(value.trim());

function configuration(draft) {
  const { title, cap, limit, bank, timed } = draft;
  return { title: title.trim(), limit, cap, sangong: { bank, timed, ...rateConfig(draft) } };
}

const roomMethods = {
  openAuth() {
    if (!this.data.busy) navigateTo(wx, { url: "/pages/auth/index" });
  },
  goHome() {
    if (!this.data.busy) wx.reLaunch({ url: "/pages/index/index" });
  },
  configPatch(values) {
    const draft = { ...this.data.draft, ...values };
    draft.sangongCap = draft.cap;
    return {
      draft,
      ...rateFields(draft),
      isCustomCap: !caps.includes(draft.cap),
      bankHint: bankFor(draft.bank).hint,
    };
  },
  setCreateField(key, value) {
    if (this.data.busy) return;
    if (key === "sangongCap") key = "cap";
    this.setData({ ...this.configPatch({ [key]: key === "cap" ? Number(value) : value }), error: "" });
  },
  chooseBank(e) {
    this.audio?.tap();
    this.setCreateField("bank", bankFor(dataset(e).bank).key);
  },
  chooseLimit(e) {
    this.audio?.tap();
    this.setCreateField("limit", +dataset(e).n);
  },
  chooseCap(e) {
    this.audio?.tap();
    this.setCreateField("cap", +dataset(e).n);
  },
  customCap() {
    this.beginInlineEdit({ currentTarget: { dataset: { field: "sangongCap" } } });
  },
  setTimer(e) {
    this.setCreateField("timed", e.detail.value);
  },
  openSetup() {
    if (this.data.busy || this.data.mode !== "entry") return;
    this.editingConfig = { draft: this.data.draft };
    this.openSheet("setup");
  },
  saveSetup() {
    if (this.data.sheet !== "setup" || this.data.busy) return;
    this.editingConfig = null;
    this.dismiss();
  },
  openConfigEntry() {
    if (this.data.busy || !this.data.host || this.data.mode !== "lobby") return;
    this.editingConfig = { version: this.room.version, draft: this.data.draft };
    this.openSheet("config");
  },
  saveConfig() {
    if (this.data.sheet !== "config" || !this.editingConfig) return;
    const { version, draft } = this.editingConfig;
    const settings = configuration(this.data.draft);
    if (
      settings.cap === draft.cap &&
      settings.sangong.bank === draft.bank &&
      settings.sangong.timed === draft.timed &&
      sameRates(this.data.draft, draft)
    )
      return this.dismiss();
    this.audio?.tap();
    return this.send("configure", { version, ...settings });
  },
  switchMode(e) {
    if (this.data.busy) return;
    this.link = this.pending = null;
    this.setData({
      tab: dataset(e).mode,
      editingField: "",
      roomEditor: null,
      error: "",
      retryInvite: false,
      inviteStep: "",
      inviteName: "",
    });
  },
  beginInvite() {
    const invite = this.link.invite;

    this.setData({
      tab: "join",
      inviteName: "",
      error: "",
      retryInvite: false,
      inviteStep: "opening",
    });
    // Only the server supplies the signed-in profile name. Guests can look
    // up an existing seat, but must submit a nickname to create a new one.
    if (this.api.token) return this.send("join", { invite });
    return this.send("sync", { invite });
  },
  editInviteName(e) {
    this.setData({ inviteName: e.detail.value, error: "" });
  },
  joinInvite() {
    if (!this.link || this.data.inviteStep !== "name") return;
    const name = this.data.inviteName.trim();
    if (!validName(name)) return this.setData({ error: "请填写 1～32 个字符的昵称" });
    return this.send("join", { invite: this.link.invite, name });
  },
  retryJoin() {
    if (this.pending?.invite) return this.send(this.pending.action, this.pending);
    if (this.link) return this.beginInvite();
  },
  create() {
    const { name, title, cap, password } = this.data.draft;
    if (!title.trim() || ((!this.data.matchMode || this.api.token) && !validName(name)))
      return toast("请填写房间名和昵称");
    if (!/^\d{4,6}$/.test(password)) return toast("密码为 4～6 位数字");
    if (!Number.isInteger(cap) || cap < 1 || cap > 9999) return toast("封顶为 1～9999 的整数");
    this.audio?.tap();
    return this.createGame({ name: name.trim(), password, ...configuration(this.data.draft) });
  },
  updateJoin(fields) {
    const { joinCode, joinPassword, joinName } = { ...this.data, ...fields };
    const joinValid = /^\d{6}$/.test(joinCode) && /^\d{4,6}$/.test(joinPassword) && validName(joinName);
    this.setData({ ...fields, joinError: "", joinValid });
  },
  joinCode(e) {
    this.updateJoin({ joinCode: e.detail.value.trim() });
  },
  joinPassword(e) {
    this.updateJoin({ joinPassword: e.detail.value.trim() });
  },
  joinName(e) {
    this.updateJoin({ joinName: e.detail.value });
  },
  nextPassword() {
    this.setData({ joinFocus: "password" });
  },
  nextNickname() {
    this.setData({ joinFocus: "name" });
  },
  join() {
    const { joinValid, joinName, joinCode, joinPassword } = this.data;
    if (!joinValid) return this.setData({ joinError: "请输入 6 位房间码、4～6 位密码和昵称" });
    this.setData({ joinFocus: "" });
    return this.send("join", { name: joinName.trim(), code: joinCode, password: joinPassword });
  },
  resume() {
    if (this.data.resumeCode) return this.send("sync", { code: this.data.resumeCode });
  },
  scan() {
    wx.scanCode({
      scanType: ["qrCode", "wxCode"],
      success: (res) => {
        const link = inviteFrom(res.path || res.result);
        if (!link) return toast("请扫描比三公房间码");
        this.link = link;
        if (this.live()) this.beginInvite();
      },
    });
  },
  onShareAppMessage() {
    const invite = lobbyInvite(this.room);
    const from = this._tplPlacement || "home";
    return {
      title:
        "来【你的功能盒】玩比三公，" +
        (invite
          ? (this.room.match ? "点击加入积分赛「" : "点击免密加入「") + this.room.title + "」"
          : "约上好友在线对战、自动记分"),
      path: invite ? invitePath(invite, from) : PAGE + "?from=" + from,
    };
  },
  changeRoomMember(action, memberId) {
    return this.send(action, { memberId });
  },
  copy(e) {
    wx.setClipboardData({
      data: dataset(e).key === "statement" ? this.data.final.statement : this.data[dataset(e).key],
    });
  },
  rename() {
    if (!this.room || !this.data.canRename || this.data.busy) return;
    const { seq, room } = this;
    wx.showModal({
      title: "修改昵称",
      editable: true,
      content: this.data.self.name,
      success: (res) => {
        if (
          !res.confirm ||
          !this.live(seq) ||
          !this.data.canRename ||
          this.room?.code !== room.code ||
          this.room.records.length !== room.records.length
        )
          return;
        if (!validName(res.content || "")) return toast("请填写 1～32 个字符的昵称");
        return this.send("rename", { name: res.content.trim() });
      },
    });
  },
  startRoom() {
    if (!this.data.host || !this.data.canStart) return;
    if (this.data.matchShortfall) return toast(this.data.matchShortfall);
    this.audio?.tap();
    return this.send("start");
  },
  action(e) {
    if (dataset(e).action === "ready" && !this.data.host) {
      this.audio?.tap();
      return this.send("ready", { yes: !this.data.self.ready });
    }
  },
  async cancelRoom() {
    const room = this.room;
    if (!this.data.host || this.data.completed) return;
    if ((await confirm("取消房间？", "房间将解散，所有玩家将离开。", "确认取消")) && this.room === room)
      return this.send("close");
  },
  async danger() {
    const room = this.room;
    if (this.data.poll && !this.data.poll.answered) return this.decline();
    if ((await confirm("离开房间？", "已完成的对局会保留战绩。", "确认离开")) && room === this.room)
      return this.send("leave");
  },
  async backLobby() {
    const room = this.room;
    if (!this.data.host || !room?.hand || room.match) return;
    const text = this.data.done
      ? "本局战绩会保留，所有人回到房间重新准备。"
      : "本局尚未完成，返回后本局作废，不计入战绩。";
    if ((await confirm("返回房间？", text, "确认返回")) && room === this.room) return this.send("return");
  },
  backEntry() {
    this.clearRoom();
  },
  newRoom() {
    if (!this.canStartGame()) return;
    this.clearRoom();
    this.setData({ tab: "create" });
  },
};
module.exports = { roomMethods, confirm, dataset };
