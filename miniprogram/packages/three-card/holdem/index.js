const { matchMethods, matchData } = require("../shared/points-match");
const { navigateTo } = require("../../../utils/page-entry");
const { withTemplate } = require("../../../utils/template-host");
const { getInitialPageThemeData } = require("../../../utils/theme");
const { roomCreateMethods } = require("../../../utils/room-create");
const { memberMethods } = require("../../../utils/room-members");
const { invitePath, inviteFrom, PAGE } = require("../../../utils/holdem-link");
const { chatMethods, chatData } = require("../table/chat");
const { inviteMethods, mediaMethods } = require("../shared/table-tools");
const { readWaitNotice } = require("../shared/wait-notice");
const { lifecycle, clean, newDraft, toast, turnKey } = require("./session");
const { eventsOf, raiseOptions } = require("./view");
const { recordMethods } = require("./records");
const { assetUrl } = require("../../../utils/online-assets");

const dataOf = e => e.currentTarget.dataset;
const validName = s => s?.trim() && Array.from(s.trim()).length <= 32;
Page(withTemplate("game.holdem", {
  ...roomCreateMethods, ...memberMethods, ...matchMethods, ...chatMethods, ...inviteMethods(invitePath),
  ...mediaMethods, ...lifecycle, ...recordMethods,
  data: {
    ...getInitialPageThemeData(), ...chatData, ...matchData, ...clean, holdem: true, tab: "create", art: {},
    voice: { speaking: {}, count: 0, list: [] }, banners: [], voiceHint: "", voiceGuide: false, draft: newDraft(),
    sizes: [2, 3, 4, 5, 6], capOptions: [10, 20, 50, 100], blinds: [2, 4, 10], seconds: [0, 30, 60],
    sheetTitles: { manual: "输入房间码", qr: "邀请好友", options: "盲注与计时", rules: "玩法规则",
      raise: "加注至", fold: "确认弃牌？", pot: "底池明细", log: "行动记录", best: "我的牌型", person: "牌友详情",
      more: "更多", settings: "牌桌设置", poll: "续局邀请", wait: "候补名单", rooms: "我的对局",
      scores: "本桌战绩", result: "本手结果", records: "逐手记录", detail: "本手明细", rate: "确认总结算",
      leave: "离开房间", close: "取消房间？", seats: "可恢复的房间" },
    soundOptions: [{ key: "music", name: "背景音乐" }, { key: "effects", name: "互动音效" }, { key: "speech", name: "操作播报" }],
  },
  noop() {},
  enterVoice() { this.dismiss(); this.voiceRoom(); },
  cancelLeave() { if (this.data.vote) this.openSheet("poll"); else this.dismiss(); },
  openAuth() { navigateTo(wx, { url: "/pages/auth/index?mode=login" }); },
  goHome() { if (!this.data.busy) wx.reLaunch({ url: "/pages/index/index" }); },
  copy(e) { wx.setClipboardData({ data: this.data[dataOf(e).key] }); },
  setCreateField(field, value) {
    const patch = { ["draft." + field]: value, error: "" };
    if (field === "cap") {
      patch.customCap = !this.data.capOptions.includes(value);
      if (this.data.draft.bigBlind > value) {
        patch["draft.bigBlind"] = 2;
        toast("盲注已调整为 1 / 2");
      }
    }
    this.setData(patch);
  },
  beginInlineEdit(e) {
    roomCreateMethods.beginInlineEdit.call(this, e);
    if (dataOf(e).field === "cap" && this.data.editingField === "cap") this.setData({ "roomEditor.label": "每人每轮封顶" });
  },
  edit(e) { if (!this.data.busy) this.setCreateField(dataOf(e).key, e.detail.value); },
  choose(e) { if (!this.data.busy) this.setCreateField(dataOf(e).key, Number(dataOf(e).n)); },
  switchMode(e) {
    if (this.data.busy || this.pending) return;
    this.link = this.resumeTarget = null;
    this.setData({ tab: dataOf(e).mode, inviteStep: "", inviteTitle: "", inviteOrigin: null, editingField: "", error: "", inviteName: "" });
  },
  create() {
    const { name, title, password, cap, limit, turnSeconds, bigBlind } = this.data.draft;
    if ((!this.data.matchMode || this.api.token) && !validName(name)) return toast("请先填写我的昵称");
    if (!title.trim() || !/^\d{4,6}$/.test(password)) return toast("请检查房间名称和密码");
    return this.createGame({ name: name.trim(), title: title.trim(), password, cap, limit, turnSeconds, bigBlind });
  },
  manual() {
    const { name, code, joinPassword } = this.data.draft;
    if (!validName(name) || !/^\d{6}$/.test(code) || !/^\d{4,6}$/.test(joinPassword)) return toast("请检查房间码、密码和昵称");
    return this.send("join", { code, name: name.trim(), password: joinPassword });
  },
  scan() {
    const seq = this.seq;
    wx.scanCode({ scanType: ["qrCode", "wxCode"], success: res => {
      if (!this.live(seq)) return;
      const link = inviteFrom(res.path || res.result);
      if (!link) return toast("请扫描德州扑克房间码");
      navigateTo(wx, { url: invitePath(link.invite, link.from) });
    } });
  },
  editInviteName(e) { this.setData({ inviteName: e.detail.value }); },
  joinInvite() {
    const name = this.data.inviteStep === "name" ? this.data.inviteName : this.api.username;
    if (!this.link || !validName(name)) return toast("请输入昵称");
    return this.send("join", { name: name.trim(), invite: this.link.invite });
  },
  onShareAppMessage() {
    const r = this.room;
    const invite = this.data.canInvite && !r?.final && r?.invite;
    return {
      title: invite ? "来「" + r.title + "」打德州，" + (r.match ? "点击加入积分赛" : r.hand ? "旁观并候补下一手" : "点击加入房间") : "约上好友，来局德州扑克",
      path: invite ? invitePath(invite, this._tplPlacement) : PAGE + "?from=" + this._tplPlacement,
      imageUrl: this.data.art.share || assetUrl("holdem/share.png"),
    };
  },
  rename() {
    const seq = this.seq;
    wx.showModal({ title: "修改昵称", editable: true, placeholderText: this.data.self.name, success: result => {
      if (!result.confirm || !this.live(seq)) return;
      if (!validName(result.content)) return toast("昵称为 1～32 个字");
      this.send("rename", { name: result.content.trim() });
    } });
  },
  startRoom() { if (this.data.canStart) return this.send("start"); },
  cancelRoom() { this.setData({ sheet: "close" }); },
  changeRoomMember(action, memberId) { return this.send(action, { memberId }); },
  applyPropBalance(balance) {
    const { hand, matchLeft } = this.data;
    const room = this.room;
    if (!room?.match || !hand || hand.ended || balance >= matchLeft[room.matchId]) return;
    const patch = { matchLeft: { ...matchLeft, [room.matchId]: balance } };
    if (hand.legal) {
      // 扣分回执只收紧本手可用金额，始终以上次服务端给出的合法操作为上限。
      const legal = { ...hand.legal };
      legal.shortBy = Math.max(0, hand.highest - hand.mine.streetPaid - balance);
      if (legal.shortBy) legal.callBy = 0;
      legal.maxRaiseTo = Math.min(legal.maxRaiseTo || 0, hand.mine.streetPaid + balance);
      if (legal.maxRaiseTo < legal.minRaiseTo) legal.maxRaiseTo = legal.minRaiseTo = 0;
      patch.hand = { ...hand, legal, extra: legal.shortBy ? "积分不足，仅可弃牌" : hand.extra };
      if (this.data.sheet === "raise") {
        if (legal.maxRaiseTo) patch.raise = raiseOptions(patch.hand, this.data.raise.value);
        else patch.sheet = "";
      }
    }
    this.setData(patch);
  },
  action(e) {
    if (this.propInterrupted) return;
    const { action } = dataOf(e);
    if (action === "settle" || action === "settleAfterHand") {
      const { sheet, statement, hand, canSettle, completed } = this.data;
      if (!canSettle || sheet !== "rate" || !statement || statement.completed !== completed ||
        action !== (hand && !hand.ended ? "settleAfterHand" : "settle")) return;
    }
    if (action === "ready") return this.send(action, { yes: !this.data.self.ready });
    if (action === "queue" && this.data.queueClosed) return;
    if (action === "leave" && this.data.sheet !== "leave") return this.openSheet("leave");
    if (action === "rematch") {
      if (!this.data.host || !this.data.hand?.ended || this.data.vote) return;
      if (this.data.waiting.length) return this.openSheet("wait");
    }
    if (["call", "check", "fold"].includes(action) && (!this.data.hand?.legal || this.data.left === 0)) return;
    if ((action === "call" || action === "check") && this.data.hand.legal.shortBy) return;
    return this.send(action);
  },
  respond(e) {
    if (!this.data.vote?.canReply || !this.data.left) return;
    const yes = !!dataOf(e).yes;
    if (this.data.viewer) return this.send("waitReply", { yes });
    if (this.data.match && this.room.rematch?.deadline <= Date.now()+this.offset) return this.sync();
    if (yes) return this.send("respond", { yes });
    if (this.data.match) return this.leaveMatch();
    this.openSheet("leave");
  },
  togglePick(e) {
    if (this.data.busy || this.pending || this.data.sheet !== "wait") return;
    const id = dataOf(e).id, picked = { ...this.data.picked };
    if (picked[id]) delete picked[id];
    else if (Object.keys(picked).length < this.data.limit - this.data.count) picked[id] = true;
    else return toast("已选满空位");
    this.setData({ picked, pickedCount: Object.keys(picked).length });
  },
  inviteWaiting() {
    if (!this.data.host || this.data.sheet !== "wait" || !this.data.hand?.ended || this.data.vote) return;
    if (this.pending?.action === "rematch") return this.retry();
    return this.send("rematch", { ids: this.data.waiting.filter(p => this.data.picked[p.id]).map(p => p.id) });
  },
  open(e) {
    if (this.propInterrupted) return;
    return this.openSheet(dataOf(e).sheet, dataOf(e).i);
  },
  openSheet(sheet, i) {
    if (sheet === "scores" && this.data.match) return this.showMatchScore();
    if (sheet === "rate" && this.data.match) return this.confirmMatchSettlement();
    if (this.data.busy) return;
    if (sheet === "rate" && !this.data.canSettle) return;
    this.reading = null;
    if (sheet === "scores" || sheet === "rate") return this.scores(sheet);
    if (sheet === "records") return this.records();
    const patch = { sheet, voicePanel: false, chatQuickOpen: false, error: "", editHeight: 0, reading: false, waitFlash: null };
    if (sheet === "log") patch.events = eventsOf(this.room.hand);
    if (sheet === "person") patch.person = this.data.hand.players[i];
    if (sheet === "wait") Object.assign(patch, readWaitNotice(this), { picked: {}, pickedCount: 0 });
    if (sheet === "raise") {
      if (!this.data.hand.legal?.maxRaiseTo || this.data.left === 0) return;
      this.raiseTurn = turnKey(this.room);
      patch.raise = raiseOptions(this.data.hand);
    }
    this.setData(patch);
  },
  dismiss() {
    this.reading = null;
    this.setData({ sheet: "", error: "", reading: false, editHeight: 0 }, () => this.drawLocalCode());
  },
  customRaise(e) { if (this.data.sheet !== "raise") return; this.setData({ raise: raiseOptions(this.data.hand, e.detail.value) }); },
  pickRaise(e) {
    if (this.data.sheet !== "raise") return;
    const { n, step } = dataOf(e);
    const r = this.data.raise;
    const value = n || Math.min(r.max, Math.max(r.min, (Number(r.value) || r.min) + Number(step)));
    this.setData({ raise: raiseOptions(this.data.hand, value) });
  },
  moveKeyboard(e) { this.setData({ editHeight: e.detail.height || 0 }); },
  confirmRaise() {
    if (this.propInterrupted) return;
    const { hand, raise, left } = this.data;
    if (this.raiseTurn !== turnKey(this.room) || !hand?.legal || !raise.valid || left === 0) return;
    return this.send(hand.highest ? "raise" : "bet", { to: Number(raise.value) });
  },
  preference(e) {
    const key = dataOf(e).key;
    this.setData({ [key]: e.detail.value });
    if (key !== "anonymous") wx.setStorageSync("funbox.holdem." + key, e.detail.value);
  },
  again() {
    if (!this.canStartGame()) return;
    const { rules, limit, title } = this.data;
    this.resetRoom();
    this.setData({ tab: "create", draft: { ...newDraft(), ...rules, limit, title, name: this.api.username || this.data.draft.name },
      customCap: !this.data.capOptions.includes(rules.cap) });
  },
}));
