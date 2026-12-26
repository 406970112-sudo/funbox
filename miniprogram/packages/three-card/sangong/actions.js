const { parseYuanToCents, formatCNY } = require("../../../utils/score-format");
const { preview } = require("../table/view");
const { betFields, detailFor, profileFor } = require("./view");
const { toast } = require("./session");
const { confirm, dataset } = require("./room");

const titles = {
  bet: "本局押注",
  rules: "玩法规则",
  members: "牌局成员",
  manual: "输入房间信息",
  qr: "扫码加入房间",
  player: "个人战绩",
  record: "单局明细",
  settings: "对局设置",
  config: "修改配置",
  setup: "更多设置",
  scores: "总战绩",
  rate: "总结算",
};

const actions = {
  noop() {},
  toggleMore() {
    this.audio?.tap();
    if (!this.data.sheet)
      this.setData({ moreOpen: !this.data.moreOpen, chatQuickOpen: false, voicePanel: false });
  },
  titleFor(sheet, round = this.data.round) {
    return sheet === "result" ? "第 " + round + " 局 · 本局结算" : titles[sheet];
  },
  open(e) {
    this.audio?.tap();
    return this.openSheet(dataset(e).sheet);
  },
  openSheet(sheet, fields = {}) {
    if (this.finishing) return;
    const d = this.data;
    if (d.compare) this.skipCompare();
    if (d.sheet === "settings" && sheet !== d.sheet) this.audio?.closePreview?.();
    if (sheet === "members" && d.host && d.memberList) return this.openMemberPanel();
    if (sheet === "manual") this.updateJoin({ joinName: d.joinName || d.draft.name, joinFocus: "" });
    if (sheet === "rate") {
      if (!d.host || !d.completed || d.poll) return;
      if (d.match) return this.confirmMatchSettlement();
      this.rateVersion = this.room.version;
      this.returnResult = d.sheet === "result";
      this.setRate("1");
    }
    if (sheet === "result") {
      if (!d.done || !this.room?.hand) return;
      fields.detail = detailFor(this.room.hand, d.self.id, d.canNext);
    }
    if (sheet === "scores") fields.scoreTab = fields.scoreTab || "players";
    this.setData(
      {
        sheet,
        sheetTitle: this.titleFor(sheet),
        moreOpen: false,
        voicePanel: false,
        chatQuickOpen: false,
        breakdown: false,
        ...fields,
      },
      () => this.updateProps(),
    );
  },
  qr() {
    if (!this.data.canInvite) return;
    this.openSheet("qr");
    this.drawLocalCode();
  },
  dismiss() {
    if (this.data.busy) return;
    if (this.data.sheet === "settings") this.audio?.closePreview?.();
    if (this.data.sheet === "record") return this.openSheet("scores", { scoreTab: "rounds" });
    const patch = this.editingConfig ? this.configPatch(this.editingConfig.draft) : {};
    this.editingConfig = null;
    this.setData({ sheet: "", memberChoice: null, editingField: "", roomEditor: null, ...patch }, () => {
      this.drawLocalCode();
      this.updateProps();
      this.flushReveals();
    });
  },
  rule(e) {
    const i = +dataset(e).index;
    this.setData({ expanded: this.data.expanded === i ? -1 : i });
  },
  pref(e) {
    const motion = e.detail.value;
    if (!motion) {
      if (this.data.peek) this.clearPeek();
      this.skipCompare();
    }
    wx.setStorageSync("funbox.sangong.motion", motion);
    this.setData({ motion });
  },
  editSangongProps(e) {
    this.audio?.closePreview?.();
    this.editProps(e);
  },
  scoreTab(e) {
    this.setData({ scoreTab: dataset(e).tab });
  },
  breakdown() {
    this.setData({ breakdown: !this.data.breakdown });
  },
  player(e) {
    const { i, id } = dataset(e);
    const { members, ranking } = this.data;
    const person = profileFor(
      id != null ? +id : members[i]?.id,
      this.room?.records || this.matchRecords || [],
      ranking,
      members,
    );
    if (person) this.openSheet("player", { person });
  },
  detail(e) {
    const h = (this.room?.records || this.matchRecords || []).find((p) => p.number === +dataset(e).n);
    if (h) this.openSheet("record", { detail: detailFor(h, this.data.self.id) });
  },
  showMatchRecords() {
    this.openSheet("scores", { scoreTab: "rounds" });
  },
  showLastMatchHand() {
    this.hideMatchLedger();
    const h = this.matchRecords?.[this.matchRecords.length - 1];
    if (h) this.openSheet("record", { detail: detailFor(h, this.data.self.id) });
  },
  bet() {
    if (this.data.needsBet) this.openSheet("bet");
  },
  chooseBet(e) {
    this.audio?.tap();
    this.setData({ ...betFields(dataset(e).n, this.data.maxBet), customBet: false });
  },
  betInput(e) {
    this.setData({ ...betFields(e.detail.value, this.data.maxBet), customBet: true });
  },
  betDone(e) {
    this.betInput(e);
    return this.placeBet();
  },
  placeBet() {
    if (!this.data.needsBet || this.data.sheet !== "bet") return;
    const { validBet, betValue } = betFields(this.data.betInput, this.data.maxBet);
    if (!validBet) return toast("请输入有效押注分数");
    return this.send("bet", { wager: betValue });
  },
  peek() {
    if (!this.canShowHand() || this.data.peekLoading) return;
    if (this.data.peeked) return this.nextPeek();
    if (this.room.hand.players[this.room.me].cards?.length === 3) return this.showPrivate();
    this.setData({ peekLoading: true });
    return this.sync(true);
  },
  canShowHand() {
    const hand = this.room?.hand;
    return !!(
      hand &&
      this.active &&
      !this.resuming &&
      !this.data.busy &&
      this.data.canReveal &&
      this.now() >= hand.sangong.revealAt &&
      (!hand.deadline || this.now() < hand.deadline)
    );
  },
  reveal() {
    if (!this.canShowHand()) return;
    if (this.data.peek) this.clearPeek();
    return this.send("reveal");
  },
  again() {
    if (!this.data.host || !this.data.done || this.data.poll) return;
    if (!this.data.canNext) return this.finish();
    return this.send("rematch");
  },
  accept() {
    const { poll } = this.data;
    if (!poll || poll.answered) return;
    if (this.now() >= poll.deadline) return this.sync();
    this.audio?.tap();
    return this.send("respond", { yes: true });
  },
  decline() {
    const { poll } = this.data;
    if (poll && !poll.answered) this.setData({ exitPoll: poll.id });
  },
  cancelRematchExit() {
    this.setData({ exitPoll: 0 });
  },
  confirmRematchExit() {
    const { poll, exitPoll } = this.data;
    this.cancelRematchExit();
    if (!poll || poll.answered || poll.id !== exitPoll || this.now() >= poll.deadline) return this.sync();
    return this.send("respond", { yes: false });
  },
  async leaveMatch() {
    const r = this.room;
    if (!r?.match || !r.hand || this.data.busy) return;
    if (this.data.matchMine?.leaving) return toast("本局结束后自动离场");
    if (r.rematch && !this.data.poll.answered) return this.decline();
    const msg = (this.data.done ? "" : "系统将托管至本局结束。") + "退赛后按剩余积分结算，不能重新加入本场。";
    if ((await confirm("确认退赛？", msg, "确认退赛")) && this.room === r) return this.send("leave");
  },
  finish() {
    this.openSheet("rate");
  },
  cancelRate() {
    this.returnResult ? this.openSheet("result") : this.dismiss();
  },
  presetRate(e) {
    this.setRate(String(dataset(e).rate));
  },
  inputRate(e) {
    this.setRate(e.detail.value);
  },
  setRate(rateInput) {
    const cents = parseYuanToCents(rateInput);
    this.setData({
      rateInput,
      rateValue: cents ? cents / 100 : 0,
      estimate: cents ? preview(this.data.totals, cents) : [],
    });
  },
  async settleRoom() {
    const { host, sheet, completed, rateInput, match, mode, done } = this.data;
    const cents = parseYuanToCents(rateInput),
      version = this.rateVersion;
    if (!host || sheet !== "rate" || !cents || match || !completed || this.data.busy) return;
    const message =
      (mode === "table" && !done ? "当前局未完成，将作废。" : "") +
      "共 " +
      completed +
      " 局，每积分换算 " +
      formatCNY(cents) +
      "。结算后不能继续本房间。";
    if (!(await confirm("确认总结算？", message, "确认结算"))) return;
    if (!this.live() || this.data.sheet !== "rate") return;
    if (version !== this.room?.version) {
      this.setRate(rateInput);
      this.rateVersion = this.room.version;
      return toast("房间已变化，请重新核对");
    }
    return this.send("settle", { version, cents });
  },
};
module.exports = { actions };
