const { inviteFrom, invitePath } = require("../../../../utils/joker-link");
const { navigateTo } = require("../../../../utils/page-entry");
const { matchMethods } = require("../../shared/points-match");

const dataset = e => e.currentTarget.dataset;
const valid = value => !!value.trim() && Array.from(value.trim()).length <= 32 && !/[\x00-\x1f\x7f-\x9f]/.test(value);
const passwordOK = value => /^\d{4,6}$/.test(value);
const fields = {
  title: { label: "房间名称", hint: "给牌局取个名字", length: 32, type: "text" },
  name: { label: "我的昵称", hint: "仅在本局内显示", length: 32, type: "text" },
  password: { label: "房间密码", hint: "请设置 4～6 位数字密码", length: 6, type: "number" },
};
const draft = () => ({
  tab: "create", title: "今晚来一局", name: "", limit: 4, points: false,
  password: String(100000 + Math.floor(Math.random() * 900000)),
  code: "", joinPassword: "", error: "", waiting: false, invite: false,
  scanning: false, panel: "", keyboard: 0, focus: "", editor: null,
});

const formMethods = {
  openAuth() {
    if (!this.data.roomBusy) navigateTo(wx, { url: "/pages/auth/index" });
  },
  roomOpen(tab) {
    if (this.room || this.data.roomBusy) return;
    const name = this.data.prefs?.name || this.api.username || this.data.nickname;
    this.setData({ mode: "room", room: { ...draft(), tab: tab === "join" ? "join" : "create", name } });
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
  },
  roomTab(e) {
    if (this.data.roomBusy) return;
    this.roomLink = this.roomPending = null;
    this.setData({ "room.tab": dataset(e).mode, "room.invite": false, "room.panel": "", "room.error": "" });
  },
  roomMode(e) {
    if (this.data.roomBusy) return;
    const points = dataset(e).mode === "points";
    this.setData({ "room.points": points });
    if (points) this.loadMatchBalance();
  },
  roomLimit(e) {
    if (!this.data.roomBusy) this.setData({ "room.limit": Number(dataset(e).n) });
  },
  roomPanel(e) {
    if (this.data.roomBusy) return;
    const { panel } = dataset(e);
    this.setData({ "room.panel": panel, "room.error": "", "room.focus": panel === "manual" ? "code" : "" });
  },
  roomClose() {
    if (this.data.roomBusy) return;
    this.setData({ "room.panel": "", "room.editor": null, "room.error": "", "room.keyboard": 0, "room.focus": "" },
      () => this.drawLocalCode());
  },
  roomEdit(e) {
    if (this.data.roomBusy) return;
    const key = dataset(e).field;
    this.setData({ "room.panel": "editor", "room.error": "",
      "room.editor": { ...fields[key], key, value: this.data.room[key] } });
  },
  roomFocus(e) {
    this.setData({ "room.focus": dataset(e).field });
  },
  roomKeyboard(e) {
    this.setData({ "room.keyboard": Math.max(0, e.detail.height || 0) });
  },
  roomInput(e) {
    if (this.data.roomBusy) return;
    this.setData({ ["room." + dataset(e).field]: e.detail.value, "room.error": "" });
  },
  roomNext(e) {
    this.setData({ "room.focus": dataset(e).field === "code" ? "joinPassword" : "name" });
  },
  roomSave(e) {
    const { editor, waiting } = this.data.room;
    if (!editor || this.data.roomBusy) return;
    const { key, hint, label } = editor;
    const value = (e?.detail?.value ?? editor.value).trim();
    if (key === "password" ? !passwordOK(value) : !valid(value))
      return this.setData({ "room.error": key === "password" ? hint : "请填写" + label });
    if (waiting && key === "name" && value !== this.data.self.name) return this.roomSend("rename", { name: value });
    this.setData({ ["room." + key]: value });
    this.roomClose();
  },
  roomCreate() {
    if (this.data.roomBusy || this.room) return;
    const { name, title, password, limit, points } = this.data.room;
    if (!valid(name) || !valid(title)) return this.toast("请填写房间名称和昵称");
    if (!passwordOK(password)) return this.toast("密码为 4～6 位数字");
    const values = { name: name.trim(), title: title.trim(), limit, password };
    if (points) return this.roomWallet(values, values, true);
    return this.roomSend("create", values);
  },
  roomJoin() {
    if (this.data.roomBusy || this.room) return;
    const { name, code, joinPassword } = this.data.room;
    const invalid = (focus, error) => this.setData({ "room.focus": focus, "room.error": error });
    const invite = this.roomLink?.invite;
    if (!invite && !/^\d{6}$/.test(code)) return invalid("code", "房间码为 6 位数字");
    if (!invite && !passwordOK(joinPassword)) return invalid("joinPassword", "密码为 4～6 位数字");
    if (!valid(name)) return invalid("name", "请填写昵称");
    const join = invite ? { invite } : { code, password: joinPassword };
    return this.roomSend("join", { ...join, name: name.trim() });
  },
  roomScan() {
    if (this.data.roomBusy || this.data.room.scanning) return;
    this.setData({ "room.scanning": true, "room.error": "" });
    wx.scanCode({
      scanType: ["qrCode", "wxCode"],
      success: res => {
        const link = inviteFrom(res.path || res.result);
        if (!link) return this.setData({ "room.error": "请扫描小丑牌的房间邀请码" });
        if (link.from !== this._tplPlacement) return navigateTo(wx, { url: invitePath(link.invite, link.from) });
        this.roomLink = link;
        if (this.live()) this.roomBeginInvite();
      },
      fail: e => {
        if (!e.errMsg?.includes("cancel")) this.setData({ "room.error": "扫码未完成，也可输入房间码加入" });
      },
      complete: () => this.setData({ "room.scanning": false }),
    });
  },
  roomBeginInvite() {
    const { invite } = this.roomLink;
    this.setData({ mode: "room", "room.tab": "join", "room.invite": true });
    // 游客先找回已有座位。新成员需主动提交昵称，积分赛始终再次确认。
    return this.roomSend(this.api.token ? "join" : "sync", { invite });
  },
  roomResume() {
    if (!this.data.resumeCode || this.room) return;
    return this.roomSend("sync", { code: this.data.resumeCode });
  },
  roomSeat(e) {
    if (this.data.roomBusy || !this.room) return;
    if (Number(dataset(e).i) === this.room.me) return this.roomEdit(e);
    return this.openChatReactions(e);
  },
  roomReady() {
    if (this.data.room.waiting && !this.data.host) return this.roomSend("ready", { yes: !this.data.self.ready });
  },
  roomStart() {
    if (this.data.host && this.data.room.waiting && this.data.room.canStart) return this.roomSend("start");
  },
  roomCopy(e) {
    const data = this.data.room[dataset(e).key];
    if (data) wx.setClipboardData({ data });
  },
  roomCancel() {
    if (this.data.room.waiting) return this.roomSend(this.data.host ? "close" : "leave");
  },
  roomQr() { if (!this.data.roomBusy) this.qr(); },
  roomMembers() { if (!this.data.roomBusy) this.openMemberPanel(); },
  roomRules() { if (!this.data.roomBusy) this.showRules(); },
  changeRoomMember(action, memberId) {
    return this.roomSend(action, { memberId });
  },
  dismiss() {
    if (this.data.roomBusy) return;
    this.setData({ sheet: "", memberChoice: null }, () => this.drawLocalCode());
  },
  loadMatchBalance: matchMethods.loadMatchBalance,
  syncMatchBalance: matchMethods.syncMatchBalance,
  walletReady: matchMethods.walletReady,
  openMatchWallet() {
    if (!this.data.roomBusy) matchMethods.openMatchWallet.call(this);
  },
  matchLogin: matchMethods.matchLogin,
  roomWallet(meta, values, create = false) {
    if (this.data.matchIntent) {
      // 确认期间余额或占用情况变化，重新挂载组件拉取最新钱包。
      const seq = this.seq;
      this.setData({ matchIntent: null }, () => {
        if (this.live(seq) && !this.room) this.roomWallet(meta, values, create);
      });
      return;
    }
    const { name, code, invite, password } = values;
    // 组件只拿公开房间资料，邀请令牌及密码留在页面控制器。
    this.matchFields = create ? { name, title: meta.title, limit: meta.limit, password } :
      invite ? { name, invite } : { name, password, code };
    this.walletEpoch = (this.walletEpoch || 0) + 1;
    this.setData({
      "room.panel": "", "room.keyboard": 0, walletMounted: false,
      matchIntent: { create, title: meta.title, limit: meta.limit, hostName: meta.hostName || "" },
    });
  },
  dismissMatch() {
    if (!this.data.roomBusy) {
      this.roomPending = null;
      matchMethods.dismissMatch.call(this);
    }
  },
  confirmMatch() {
    const { matchIntent } = this.data;
    if (!matchIntent || matchIntent.wallet || !this.matchFields || !this.api.token || this.data.roomBusy) return;
    return this.roomSend(matchIntent.create ? "create" : "join", {
      ...this.matchFields, name: this.matchFields.name || this.api.username, pointsMatch: true,
    });
  },
};

module.exports = { formMethods, draft };
