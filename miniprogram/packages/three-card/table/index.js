const { withTemplate } = require("../../../utils/template-host");
const { getInitialPageThemeData, bindPageTheme } = require("../../../utils/theme");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { inviteFrom, invitePath } = require("../../../utils/battle-link");
const { getAccessToken } = require("../../../utils/auth");
const { parseYuanToCents, formatCNY } = require("../../../utils/score-format");
const { drawScoreQRCode } = require("../../../utils/score-qr");
const { motionClass } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");
const { session, errorText, requestId } = require("./api");
const { project, preview, roundDetail, countdown, score } = require("./view");

const toast = (title) => wx.showToast({ title, icon: "none" });
const randomPassword = () => String(100000 + Math.floor(Math.random() * 900000));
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
const gateError = (e) => ["mini_feature_maintenance", "mini_feature_restricted", "unauthorized"].includes(e.code);
const inviteOptions = (o) => (o.invite || o.scene ? inviteFrom(o.invite || o.scene) : null);

Page(
  withTemplate("game.threeCard", {
    data: {
      sheetTitles: {
        manual: "输入房间码",
        qr: "邀请好友",
        rules: "玩法规则",
        bet: "选择跟注方式",
        duels: "选择比牌方式",
        compare: "选择比牌对手",
        propose: "申请全场比牌？",
        poll: "全桌表决",
        result: "本局结果",
        history: "给分记录",
        scores: "总战绩",
        person: "个人战绩",
        detail: "逐局明细",
        rate: "总结算",
      },
      rules: [
        {
          label: "开局",
          text: "3～8 人全员准备后开局。每局 100 分，每人先投入 1 分。首局房主先行动，以后从上一局赢家的下一位开始。",
        },
        {
          label: "牌型",
          text: "豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单张。QKA 最大顺，A23 最小顺。不分花色高低。",
        },
        {
          label: "跟注",
          text: "闷牌从 1 分起，已看牌按两倍给分。闷牌最多给封顶的一半，已看牌最多给封顶分。跟注或加注后直接轮到下一位。",
        },
        {
          label: "喜钱",
          text: "首轮闷牌跟注或加注才有资格。局末 AAA 每人给封顶的两倍，普通豹子给封顶，顺金给一半。输牌或之后弃牌仍可领取，开局时其他所有人都要给。",
        },
        {
          label: "一对一",
          text: "第二轮起可按卡片所示分数扣分并选对手。对手不能拒绝，同牌时发起人负。只结束发起方回合。",
        },
        {
          label: "全场比牌",
          text: "首轮走完且封顶后，轮到你时每回合可申请一次，全员同意才开牌。拒绝或表决超时继续原回合。",
        },
        { label: "计时", text: "每回合 30 秒，看牌与选人不重置。超时弃牌，已扣分等待比牌则只结束行动。" },
        {
          label: "结算",
          text: "不限轮数。剩一人或全场同意比牌后结算。并列赢家平分底池，余分按座次分配。仅供好友娱乐记分。",
        },
      ],
      ...getInitialPageThemeData(),
      mode: "entry",
      tab: "create",
      sheet: "",
      busy: false,
      online: false,
      draft: { title: "周末好友局", name: "", limit: 6, cap: 10, password: "", code: "", joinPassword: "" },
      sizes: [3, 4, 5, 6, 7, 8],
      rates: ["0.1", "0.5", "1", "2"],
      left: 30,
      progress: 100,
      confetti: 0,
      posterOpen: false,
      flash: "",
      error: "",
      resumeCode: "",
      host: false,
      rounds: [],
      hand: null,
      final: null,
    },
    onLoad(options) {
      this.link = inviteOptions(options);
      if ((options.invite || options.scene) && !this.link) toast("邀请无效，请向房主重新获取");
      this.seq = 0;
      this.setData({ "draft.password": randomPassword() });
    },
    onShow() {
      if (this.active) return;
      this.active = true;
      this.unbind = bindPageTheme(this);
      recordRecentTool("threeCard");
      const api = session(this._tplPlacement);
      if (this.api && this.api.token !== api.token) {
        this.room = null;
        this.pending = null;
        this.localPassword = "";
        this.setData({
          mode: "entry",
          sheet: "",
          posterOpen: false,
          hand: null,
          final: null,
          rounds: [],
          members: [],
          totals: [],
          password: "",
          error: "",
          "draft.name": "",
          "draft.password": randomPassword(),
          "draft.joinPassword": "",
          "draft.code": "",
          qrImage: "",
        });
      }
      this.api = api;
      const saved = wx.getStorageSync(api.storage) || {};
      this.setData({
        motionClass: motionClass(),
        busy: false,
        resumeCode: saved.code || "",
        "draft.name": saved.name || api.username || this.data.draft.name || "",
      });
      this.clock = setInterval(() => this.tick(), 250);
      if (this.pending) return this.send(this.pending.action, this.pending);
      if (this.link) return this.send("join", { invite: this.link.invite, name: this.data.draft.name });
      if (this.room) {
        this.subscribe();
        return this.sync();
      }
    },
    onHide() {
      this.active = false;
      this.seq++;
      if (this.unbind) this.unbind();
      this.disconnect();
      clearInterval(this.clock);
      clearTimeout(this.flashTimer);
      clearTimeout(this.followup);
      this.syncing = false;
      this.dirty = false;
      this.setData({ flash: "", online: false });
    },
    live(seq = this.seq) {
      return this.active && this.seq === seq && this._tplRuntime.live() && getAccessToken() === this.api.token;
    },
    disconnect() {
      if (this.stopSocket) this.stopSocket();
      this.stopSocket = null;
      clearInterval(this.poller);
    },
    subscribe() {
      this.disconnect();
      if (!this.room || this.room.final) return;
      const code = this.room.code,
        seq = this.seq;
      this.stopSocket = this.api.watch(
        code,
        (version) => {
          if (!this.live(seq) || !this.room || this.room.code !== code || version <= this.room.version) return;
          this.sync();
        },
        (status) => {
          if (!this.live(seq)) return;
          this.setData({ online: status === "online" });
          if (status === "online") this.sync();
        },
      );
      // REST is also the catch-up path for dropped socket notifications.
      this.poller = setInterval(() => {
        if (!this.data.online || Date.now() - (this.lastSync || 0) >= 5000) this.sync();
      }, 2000);
    },
    tick() {
      const h = this.room && this.room.hand;
      if (!this.live() || !h || h.turn < 0) return;
      const clock = countdown(h.deadline, Date.now() + this.offset);
      if (clock.left !== this.data.left) {
        this.setData(clock);
        if (clock.left === 5 && h.turn === this.room.me && !h.vote) haptics.notifyWarn();
      }
      if (!clock.left && Date.now() > (this.nextTimeout || 0)) {
        this.nextTimeout = Date.now() + 1000;
        this.sync();
      }
    },
    async sync() {
      if (!this.room || this.room.final || !this.live()) return;
      if (this.syncing || this.data.busy) {
        this.dirty = true;
        return;
      }
      const code = this.room.code,
        seq = this.seq;
      this.syncing = true;
      try {
        const data = await this.api.send({ action: "sync", code, version: this.room.version });
        if (this.live(seq) && this.room && this.room.code === code) this.receive(data);
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate();
        if (["score_not_found", "score_action_forbidden"].includes(e.code)) {
          this.clearRoom();
          toast(errorText(e));
        } else this.setData({ online: false, error: "正在重新同步牌局…" });
      } finally {
        if (this.live(seq)) {
          this.syncing = false;
          this.flush();
        }
      }
    },
    flush() {
      if (this.dirty && !this.syncing && !this.data.busy) {
        this.dirty = false;
        this.sync();
      }
    },
    async send(action, fields = {}) {
      if (!this.live() || this.data.busy) return;
      const seq = this.seq;
      const command = {
        code: this.room?.code || "",
        version: this.room?.version || 0,
        action,
        requestId: requestId(),
        ...fields,
      };
      if (action === "create" || action === "join") {
        // A lost create response must not create a second table on retry.
        if (
          this.pending &&
          Object.keys(command).every((k) => k === "requestId" || this.pending[k] === command[k])
        ) {
          command.requestId = this.pending.requestId;
        }
        this.pending = command;
      }
      this.setData({ busy: true, error: "" });
      try {
        const data = await this.api.send(command);
        if (!this.live(seq)) return;
        if (action === "create") this.localPassword = command.password;
        this.link = null;
        this.pending = null;
        this.receive(data);
        if (action === "create" || action === "join") this.subscribe();
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate();
        if (!e.isNetworkError) {
          this.link = null;
          this.pending = null;
        }
        this.setData({ error: errorText(e), retryInvite: !!this.pending?.invite });
        if (this.room) {
          toast(errorText(e));
          this.dirty = true;
        } else if (e.code === "score_not_found") this.clearRoom();
      } finally {
        if (this.live(seq)) {
          this.setData({ busy: false });
          this.flush();
        }
      }
    },
    receive(room) {
      if (room.left) {
        this.clearRoom();
        return;
      }
      const old = this.room;
      if (old && room.code === old.code && room.version < old.version) return;
      this.lastSync = Date.now();
      this.offset = room.now - this.lastSync;
      if (old && room.code === old.code && room.version === old.version) {
        if (this.data.error) this.setData({ error: "" });
        this.tick();
        return;
      }
      this.room = room;
      const prev = old?.hand,
        h = room.hand;
      const patch = project(room);
      const first = !old || old.code !== room.code;
      const saved = wx.getStorageSync(this.api.storage) || {};
      if (first || saved.name !== room.members[room.me].name) {
        const password = patch.host ? this.localPassword || (saved.code === room.code ? saved.password : "") : "";
        patch.password = password;
        wx.setStorageSync(this.api.storage, { name: room.members[room.me].name, code: room.code, password });
      }
      patch.error = "";
      patch.retryInvite = false;
      if (h && h.turn >= 0) Object.assign(patch, countdown(h.deadline, room.now));
      let sheet = this.data.sheet;
      const newHand = h && prev?.number !== h.number;
      const changedTurn = h && (newHand || prev.turn !== h.turn || prev.round !== h.round);
      if (
        first ||
        (!h && prev) ||
        changedTurn ||
        (prev?.vote && !h?.vote) ||
        room.final ||
        sheet === "rate" ||
        (sheet === "qr" && room.members.length === room.limit)
      )
        sheet = "";
      if (h?.vote) sheet = "poll";
      if (h?.choosing && h.turn === room.me && !prev?.choosing) {
        sheet = "compare";
        patch.target = -1;
      }
      if (h?.turn === room.me && changedTurn) haptics.remindTurn();
      if (h?.turn === -1 && prev?.turn !== -1) sheet = "result";
      if (
        room.rematch &&
        (!old?.rematch || old.rematch.id !== room.rematch.id || old.rematch.no !== room.rematch.no)
      )
        sheet = "poll";
      patch.sheet = sheet;
      if (room.final) {
        this.disconnect();
        patch.confetti = this.data.confetti + 1;
      }
      this.setData(patch);
      if (!first && h && !newHand) this.effects(h.events.slice(prev.events.length));
      if (newHand && !patch.hand.ended && h.round === 1 && h.events.length === 1)
        this.flash("第 " + h.number + " 局 · " + h.players[h.starter].name + " 先行动");
    },
    effects(events) {
      const challenge = events.find((e) => e.kind === "challenge");
      const duel = events.find((e) => e.kind === "duel");
      const bonus = events.filter((e) => e.kind === "bonus");
      const paid = events.find((e) => ["raise", "call", "startDuel"].includes(e.kind));
      if (challenge && duel) {
        const msg =
          challenge.target === this.room.me
            ? challenge.text.replace("向 " + this.room.members[this.room.me].name + " 发起", "向你发起")
            : challenge.text;
        this.flash(msg + "\n" + duel.text);
      } else if (paid) this.flash(paid.text, 850);
      if (bonus.length) {
        clearTimeout(this.followup);
        this.followup = setTimeout(
          () => {
            this.setData({ confetti: this.data.confetti + 1 });
            this.flash(bonus.map((e) => e.text).join("\n"), 3200);
          },
          duel ? 2300 : 0,
        );
      }
    },
    flash(text, ms = 2150) {
      clearTimeout(this.flashTimer);
      this.setData({ flash: text });
      this.flashTimer = setTimeout(() => this.setData({ flash: "" }), ms);
    },
    clearRoom() {
      this.seq++;
      this.syncing = false;
      this.dirty = false;
      clearTimeout(this.flashTimer);
      clearTimeout(this.followup);
      this.disconnect();
      this.room = null;
      this.localPassword = "";
      this.pending = null;
      this.link = null;
      const saved = wx.getStorageSync(this.api.storage) || {};
      wx.setStorageSync(this.api.storage, { name: saved.name || "" });
      this.setData({
        mode: "entry",
        sheet: "",
        hand: null,
        final: null,
        posterOpen: false,
        host: false,
        rounds: [],
        resumeCode: "",
        busy: false,
        online: false,
        flash: "",
        qrImage: "",
        password: "",
        "draft.password": randomPassword(),
        "draft.joinPassword": "",
        "draft.code": "",
      });
    },
    async resume() {
      if (!this.live() || this.data.busy) return;
      const seq = this.seq;
      this.setData({ busy: true });
      try {
        const data = await this.api.send({ action: "sync", code: this.data.resumeCode });
        if (this.live(seq)) {
          this.receive(data);
          this.subscribe();
        }
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate();
        if (e.code === "score_action_forbidden" || e.code === "score_not_found") this.clearRoom();
        toast(errorText(e));
      } finally {
        if (this.live(seq)) this.setData({ busy: false });
      }
    },
    edit(e) {
      this.setData({ ["draft." + dataset(e).key]: e.detail.value });
    },
    chooseLimit(e) {
      this.setData({ "draft.limit": Number(dataset(e).n) });
    },
    changeTab(e) {
      this.link = null;
      this.pending = null;
      this.setData({ tab: dataset(e).tab, error: "", retryInvite: false });
    },
    retryJoin() {
      if (this.pending?.invite) return this.send("join", this.pending);
    },
    create() {
      const { name, title, limit, cap, password } = this.data.draft;
      if (!name.trim() || !title.trim()) return toast("请填写房间名和昵称");
      if (!/^\d{4,6}$/.test(password)) return toast("密码为 4～6 位数字");
      if (!Number.isInteger(+cap) || cap < 2 || cap > 999) return toast("封顶为 2～999 的整数");
      return this.send("create", { name, title, limit, cap: +cap, password });
    },
    manual() {
      const { code, joinPassword, name } = this.data.draft;
      if (!/^\d{6}$/.test(code) || !/^\d{4,6}$/.test(joinPassword) || !name.trim())
        return toast("请填写房间码、密码和昵称");
      return this.send("join", { code, password: joinPassword, name });
    },
    scan() {
      wx.scanCode({
        scanType: ["qrCode", "wxCode"],
        success: (res) => {
          const link = inviteFrom(res.path || res.result);
          if (!link) return toast("请扫描好友对战房间码");
          this.link = link;
          if (this.live()) this.send("join", { invite: link.invite, name: this.data.draft.name });
        },
      });
    },
    onShareAppMessage() {
      const room = this.room;
      const invite = room?.invite && !room.hand && room.members.length < room.limit;
      return {
        title: invite ? "邀请你加入「" + room.title + "」" : "炸金花 · 好友对战",
        path: invite
          ? invitePath(room.invite, this._tplPlacement)
          : "/packages/three-card/table/index?from=" + this._tplPlacement,
        imageUrl: "/packages/three-card/art/share.webp",
      };
    },
    async qr() {
      const room = this.room;
      if (!room?.invite) return;
      this.setData({ sheet: "qr", qrImage: "", qrLocal: false });
      try {
        const result = await this.api.send({ action: "qr", code: room.code });
        if (this.data.sheet !== "qr" || !this.live()) return;
        this.setData({ qrImage: "data:" + result.mediaType + ";base64," + result.imageBase64 });
      } catch (e) {
        if (this.data.sheet !== "qr" || !this.live()) return;
        if (gateError(e)) return this.retryTemplate();
        this.setData({ qrLocal: true }, () =>
          drawScoreQRCode(this, "battleCode", invitePath(room.invite, this._tplPlacement), 220),
        );
      }
    },
    copy(e) {
      wx.setClipboardData({
        data: dataset(e).key === "statement" ? this.data.final.statement : this.data[dataset(e).key],
      });
    },
    rename() {
      wx.showModal({
        title: "修改昵称",
        editable: true,
        content: this.data.self.name,
        success: (res) => {
          if (res.confirm && this.live()) this.send("rename", { name: res.content.slice(0, 6) });
        },
      });
    },
    noop() {},
    dismiss() {
      this.setData({ sheet: "" });
    },
    open(e) {
      const sheet = dataset(e).sheet;
      if (sheet === "rate") {
        this.rateVersion = this.room.version;
        this.updateRate("1");
      }
      if (sheet === "bet") this.setData({ price: this.data.hand.cost });
      if (sheet === "compare") this.setData({ target: -1 });
      if (sheet === "scores") this.setData({ scoreTab: "players" });
      this.setData({ sheet });
    },
    action(e) {
      const { action } = dataset(e);
      if (action === "ready") return this.send(action, { yes: !this.data.self.ready });
      return this.send(action);
    },
    async danger(e) {
      const action = dataset(e).action;
      const labels = { fold: "弃牌", close: "解散房间", leave: "离开房间", cancelDuel: "取消比牌" };
      const current = this.room;
      const message =
        action === "close" && current.hand
          ? "本局未完成，解散后本局作废，所有玩家将离开房间。"
          : action === "fold" || action === "cancelDuel"
            ? "已扣的分数留在底池。"
            : "离开后将返回好友对战首页。";
      if ((await confirm("确认" + labels[action] + "？", message, labels[action])) && this.room === current)
        return this.send(action);
    },
    pick(e) {
      this.setData({ price: Number(dataset(e).n) });
    },
    customRaise(e) {
      this.setData({ price: Number(e.detail.value) });
    },
    bet() {
      const { price, hand: h } = this.data;
      if (!(price >= h.cost && price <= h.max && Number.isInteger(price * (h.mine.seen ? 1 : 2))))
        return toast("请按当前跟注范围选择分数");
      return this.send(price === h.cost ? "call" : "raise", { price });
    },
    select(e) {
      this.setData({ target: Number(dataset(e).n) });
    },
    compare() {
      if (this.data.target >= 0) return this.send("compare", { target: this.data.target });
    },
    respond(e) {
      const h = this.data.hand;
      if (!h?.poll?.canReply) return;
      return this.send(h.vote ? "vote" : "respond", { yes: dataset(e).reply === "yes", poll: h.poll.id });
    },
    scoreTab(e) {
      this.setData({ scoreTab: dataset(e).tab });
    },
    player(e) {
      const id = Number(dataset(e).id);
      const person = this.data.totals.find((p) => p.id === id);
      const details = this.room.records
        .map((h) => {
          const item = h.players.find((p) => p.id === id);
          return item ? { ...score(item), number: h.number } : null;
        })
        .filter(Boolean)
        .reverse();
      this.setData({ sheet: "person", person, details });
    },
    detail(e) {
      const hand = this.room.records.find((h) => h.number === Number(dataset(e).n));
      const detail = roundDetail(hand);
      if (hand.players.some((p) => p.id === this.data.self.id)) detail.events = hand.events;
      this.setData({ sheet: "detail", roundBack: this.data.sheet, detail });
    },
    goBack() {
      this.setData({ sheet: this.data.sheet === "detail" ? this.data.roundBack : "scores" });
    },
    updateRate(value) {
      const cents = parseYuanToCents(value);
      this.setData({ rate: value, cents, estimate: cents ? preview(this.data.totals, cents) : [] });
    },
    inputRate(e) {
      this.updateRate(e.detail.value);
    },
    presetRate(e) {
      this.updateRate(String(dataset(e).rate));
    },
    async settle() {
      const { cents, hand } = this.data;
      const version = this.rateVersion;
      if (!cents) return toast("每分 0.01～10000 元，最多两位小数");
      const warning = hand && !hand.ended ? "未结束的第 " + hand.number + " 局将舍弃。" : "";
      if (
        await confirm(
          "确认结算并散房？",
          warning + "每分 " + formatCNY(cents) + "，仅作记录。结算后无法修改。",
          "确认结算",
        )
      ) {
        return this.send("settle", { cents, version });
      }
    },
    poster() {
      this.setData({ posterOpen: true });
    },
    closePoster() {
      this.setData({ posterOpen: false });
    },
  }),
);
