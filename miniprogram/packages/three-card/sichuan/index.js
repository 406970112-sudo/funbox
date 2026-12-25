const { getInitialPageThemeData } = require("../../../utils/theme");
const { withTemplate } = require("../../../utils/template-host");
const { navigateTo } = require("../../../utils/page-entry");
const { roomCreateMethods } = require("../../../utils/room-create");
const { memberMethods } = require("../../../utils/room-members");
const { chatData, chatMethods } = require("../table/chat");
const { matchMethods, matchData } = require("../shared/points-match");
const { inviteMethods, mediaMethods, lobbyInvite } = require("../shared/table-tools");
const { PAGE, inviteFrom, invitePath } = require("../../../utils/sichuan-link");
const { connection, initial } = require("./connection");
const { decision, statement, suits, flags, initialRules, ruleText, suggestedIndices } = require("./view");

const audioKey = "funbox.sichuan.preferences.1";
const toast = (title) => wx.showToast({ title, icon: "none" });
const dataset = (e) => e.currentTarget.dataset;
const validName = (s) => s && s.trim() && Array.from(s.trim()).length <= 32;
const defaultSettings = {
  audioOn: true,
  speech: true,
  effects: true,
  speaker: "女声",
  lang: "川麻用语",
  callVol: 88,
  clipVol: 72,
  back: "jade",
  reduceMotion: false,
};

Page(
  withTemplate("game.sichuan", {
    ...roomCreateMethods,
    ...mediaMethods,
    ...inviteMethods(invitePath),
    ...memberMethods,
    ...matchMethods,
    ...chatMethods,
    ...connection,
    data: {
      ...getInitialPageThemeData(),
      ...chatData,
      ...matchData,
      ...initial,
      sichuan: true,
      tab: "create",
      draft: { name: "", title: "成都茶馆", password: "", code: "", joinPassword: "" },
      art: {},
      voice: {},
      settings: defaultSettings,
      flags,
      suits,
      options: initialRules,
      rules: initialRules,
      ruleSummary: ruleText(initialRules),
      bases: [1, 2, 5, 10, 20],
      caps: [1, 2, 3, 4, 5, 6, 8, 10],
      backs: [
        { key: "jade", name: "翡翠绿" },
        { key: "ice", name: "冰川蓝" },
        { key: "gold", name: "琥珀金" },
      ],
      toggles: [
        { key: "audioOn", name: "牌桌声音" },
        { key: "effects", name: "牌声和特效" },
        { key: "speech", name: "操作播报" },
        { key: "reduceMotion", name: "减少动态效果" },
      ],
      sheetTitles: {
        manual: "输入房间码",
        rules: "玩法规则",
        config: "房间玩法",
        settings: "音画设置",
        more: "牌桌菜单",
        scores: "本场战绩",
        qr: "邀请好友",
        history: "计分明细",
        exit: "确定不继续吗？",
        skip: "确认过胡？",
        rate: "结束本场？",
        leave: "离开房间？",
        close: "解散房间？",
        meld: "亮牌详情",
      },
      wait: {},
      left: 30,
    },
    noop() {},
    onResize(e) {
      this.resizeDesk(e.size);
    },
    resizeDesk(size) {
      const { windowWidth: w, windowHeight: h } = size || wx.getWindowInfo?.() || wx.getSystemInfoSync();
      const rotate = w < h,
        width = Math.min(Math.max(w, h), Math.min(w, h) * 2.02);
      this.setData({
        rotated: rotate,
        deskStyle:
          "--u:" +
          width / 100 +
          "px;width:" +
          width +
          "px;height:" +
          width / 2.02 +
          "px;font-size:" +
          width / 100 +
          "px;transform:translate(-50%,-50%) rotate(" +
          (rotate ? 90 : 0) +
          "deg)",
      });
    },
    setupAudio() {
      const settings = { ...defaultSettings, ...(wx.getStorageSync(audioKey) || {}) };
      this.setData({ settings });
      this.audio = {
        setMicActive: (mic) => this.fx()?.configure({ mic }),
        duck: (joined) => this.fx()?.configure({ joined }),
        tap: () => this.play("pick"),
        chatMessage: (id) => {
          if (id) this.play("chat", id);
        },
      };
    },
    fx() {
      return this.selectComponent?.("#fx");
    },
    play(kind, n = 0, pos = 0) {
      if (this.active) this.fx()?.play(kind, n, pos);
    },
    animateTurn(t, prev, newDeal, silent) {
      const fx = this.fx();
      fx?.configure({ ...this.data.settings, mic: !!this.chat.mic, joined: !!this.chat.joined });
      if (silent) return;
      const e = t.event;
      const fresh = e && (!prev || newDeal || e.id !== prev.event?.id);
      if (fresh) {
        const seat = ["kong", "hu"].includes(e.kind) ? e.from : e.i;
        const kind =
          e.kind === "discard" ? "drop" : e.kind === "two" && e.winners?.length === 3 ? "three" : e.kind;
        if (!["exchange", "lack"].includes(kind)) this.play(kind, e.n, (seat - this.room.me + 4) % 4);
      }
      clearTimeout(this.drawTimer);
      const called = fresh && ["kong", "add", "dark", "pung"].includes(e.kind);
      if (newDeal || (prev?.phase !== t.phase && ["lack", "swap"].includes(t.phase))) {
        this.play(t.phase === "swap" ? "swap" : t.phase === "lack" ? "lack" : "start");
      } else if (t.drawn && prev?.actionId !== t.actionId && !this.room.auto) {
        const action = t.actionId;
        this.drawTimer = setTimeout(
          () => {
            if (this.room?.table?.actionId === action) this.play("draw", t.drawn);
          },
          called ? 1600 : fresh ? 850 : 60,
        );
      }
    },
    preference(e) {
      const { key, value } = dataset(e),
        settings = { ...this.data.settings, [key]: value ?? e.detail.value };
      wx.setStorageSync(audioKey, settings);
      this.setData({ settings });
      const fx = this.fx();
      fx?.configure(settings);
      if (settings.audioOn && ["speaker", "lang"].includes(key)) this.play("voice", 21);
    },
    setCreateField(k, v) {
      this.setData({ ["draft." + k]: v, error: "" });
    },
    edit(e) {
      if (!this.data.busy) this.setCreateField(dataset(e).key, e.detail.value);
    },
    switchMode(e) {
      if (this.data.busy) return;
      this.link = this.pending = null;
      this.setData({ tab: dataset(e).mode, inviteStep: "", error: "", editingField: "", roomEditor: null });
    },
    rule(e) {
      if (this.data.busy) return;
      const { key, value } = dataset(e);
      if (!Object.hasOwnProperty.call(initialRules, key)) return;
      const options = { ...this.data.options, [key]: value ?? e.detail.value };
      this.setData({ options, error: "" });
    },
    saveRules(e) {
      const r = {
        ...this.data.options,
        base: Number(this.data.options.base),
        cap: Number(this.data.options.cap),
      };
      if (!Number.isInteger(r.base) || r.base < 1 || r.base > 9999) return toast("底分请填 1～9999 的整数");
      if (!Number.isInteger(r.cap) || r.cap < 1 || r.cap > 20) return toast("封顶请填 1～20 番");
      this.setData({ options: r });
      if (this.room) return this.send("configure", { title: this.room.title, rules: r });
      this.setData({ rules: r, ruleSummary: ruleText(r), sheet: "" });
    },
    openConfigEntry() {
      this.setData({ options: { ...this.data.rules }, sheet: "config" });
    },
    create() {
      const { title, password, name } = this.data.draft;
      if (!title.trim() || ((!this.data.matchMode || this.api.token) && !validName(name)))
        return toast("请填写房间名和昵称");
      if (!/^\d{4,6}$/.test(password)) return toast("密码为 4～6 位数字");
      return this.createGame({
        title: title.trim(),
        name: name.trim(),
        password,
        limit: 4,
        rules: this.data.rules,
      });
    },
    manual() {
      const { code, joinPassword, name } = this.data.draft;
      if (!/^\d{6}$/.test(code) || !/^\d{4,6}$/.test(joinPassword) || !validName(name))
        return toast("请填写房间码、密码和昵称");
      return this.send("join", { code, password: joinPassword, name: name.trim() });
    },
    scan() {
      wx.scanCode({
        scanType: ["qrCode", "wxCode"],
        success: (r) => {
          if (!this.live()) return;
          this.link = inviteFrom(r.path || r.result);
          if (this.link) this.beginInvite();
          else toast("请扫描四川麻将房间码");
        },
      });
    },
    beginInvite() {
      this.setData({ tab: "join", inviteStep: "opening", error: "", retryInvite: false });
      return this.send(this.api.token ? "join" : "sync", { invite: this.link.invite });
    },
    editInviteName(e) {
      this.setData({ inviteName: e.detail.value, error: "" });
    },
    joinInvite() {
      if (!validName(this.data.inviteName)) return toast("请填写昵称");
      if (this.link)
        return this.send("join", { invite: this.link.invite, name: this.data.inviteName.trim() });
    },
    retryJoin() {
      if (this.link) return this.beginInvite();
    },
    resume() {
      return this.send("sync", { code: this.data.resumeCode });
    },
    openAuth() {
      navigateTo(wx, { url: "/pages/auth/index" });
    },
    goHome() {
      wx.reLaunch({ url: "/pages/index/index" });
    },
    onShareAppMessage() {
      const token = lobbyInvite(this.room);
      return {
        title: token ? "来「" + this.room.title + "」打四川麻将" : "四川麻将 · 4 人血战到底",
        path: token ? invitePath(token, this._tplPlacement) : PAGE + "?from=" + this._tplPlacement,
      };
    },
    rename() {
      const r = this.room;
      wx.showModal({
        title: "修改昵称",
        editable: true,
        placeholderText: "输入本局昵称",
        success: (res) => {
          if (res.confirm && this.room?.code === r.code && validName(res.content))
            this.send("rename", { name: res.content.trim() });
        },
      });
    },
    changeRoomMember(action, memberId) {
      return this.send(action, { memberId });
    },
    copy(e) {
      wx.setClipboardData({
        data:
          dataset(e).key === "statement"
            ? statement(
                this.data.title,
                this.data.final.rows,
                this.data.rounds.length,
                this.data.final.posterRoom.anonymous,
              )
            : this.data[dataset(e).key],
      });
    },
    anonymous(e) {
      this.setData({ "final.posterRoom.anonymous": e.detail.value });
    },
    poster() {
      this.setData({ posterOpen: true });
    },
    closePoster() {
      this.setData({ posterOpen: false });
    },
    showTotal() {
      if (!this.data.lastDeal || !this.data.final) return;
      this.setData({
        mode: "final",
        lastDeal: false,
        summary: "",
        sheet: "",
        table: null,
        hand: null,
        confetti: this.data.final.mine?.rank === 1 ? Date.now() : 0,
      });
    },
    clearRoom() {
      this.resetRoom();
      if (this.data.matchMode) this.loadMatchBalance();
    },
    open(e) {
      const { sheet } = dataset(e);
      this.setData({ sheet, error: "", moreOpen: false, voicePanel: false });
    },
    dismiss() {
      if (!this.data.busy)
        this.setData({ sheet: "", error: "", moreOpen: false }, () => this.drawLocalCode());
    },
    startRoom() {
      if (this.data.host && this.data.canStart && this.data.mode === "lobby") return this.send("start");
    },
    cancelRoom() {
      if (!this.data.rounds.length) this.setData({ sheet: "close" });
    },
    danger() {
      this.setData({ sheet: "leave" });
    },
    action(e) {
      const { action, poll } = dataset(e);
      if (!this.room || this.data.busy || this.data.lastDeal) return;
      if (poll && Number(poll) !== this.room.rematch?.id) return this.sync();
      if (action === "ready") return this.send(action, { yes: !this.data.self.ready });
      if (action === "respond" || action === "exit") {
        if (!this.data.vote?.ask || this.room.rematch.deadline <= Date.now() + this.offset)
          return this.sync();
        return this.send(action === "exit" ? "leave" : "respond", { yes: action === "respond" });
      }
      if (action === "auto") return this.send("auto", { yes: !this.room.auto });
      if (["return", "settle", "rematch", "close", "leave", "cancelRematch"].includes(action))
        return this.send(action);
    },
    summary(e) {
      this.setData({ summary: dataset(e).tab || "" });
    },
    inspect(e) {
      const { seat, group } = dataset(e),
        meld = this.data.seats[seat]?.melds[group];
      if (meld) this.setData({ sheet: "meld", zoom: meld, zoomName: this.data.seats[seat].name });
    },
    choose(indices) {
      this.pick = indices;
      this.setData(decision(this.room, indices));
    },
    chooseNone() {
      this.choose([]);
    },
    suggest() {
      const t = this.room?.table;
      if (!t || t.done || this.data.busy) return;
      this.choose(suggestedIndices(t.hand, t.suggest).slice(0, t.phase === "swap" ? 3 : 1));
    },
    touchTile(e) {
      if (!this.room?.table) return;
      const touch = e.touches[0];
      this.gesture = {
        x: touch.clientX,
        y: touch.clientY,
        index: Number(dataset(e).index),
        id: this.room.table.actionId,
      };
    },
    releaseTile(e) {
      const g = this.gesture,
        p = e.changedTouches[0];
      this.gesture = null;
      if (!g || !p) return;
      if (g.id !== this.room?.table?.actionId) {
        this.swiped = Date.now();
        return;
      }
      const up = this.data.rotated ? p.clientX - g.x : g.y - p.clientY;
      if (up > 28 && this.data.canPlay) {
        this.swiped = Date.now();
        this.selectTile(g.index, true);
      }
    },
    tapTile(e) {
      if (Date.now() - (this.swiped || 0) < 300) return;
      this.selectTile(Number(dataset(e).index), false);
    },
    selectTile(i, swipe) {
      const d = this.data,
        t = this.room?.table,
        card = d.rack[i];
      if (!card || !t || d.busy || d.auto || t.done) return;
      if (d.offer) {
        if (card.held) return this.choose(this.pick.filter((j) => j !== i));
        if (this.pick.length === 3) return toast("请先取消一张");
        if (this.pick.length && Math.floor(t.hand[this.pick[0]] / 10) !== Math.floor(card.n / 10))
          return toast("请选择同一花色的三张牌");
        this.play("pick");
        return this.choose(this.pick.concat(i));
      }
      if (!d.canPlay) return;
      if (card.unavailable) return toast("请先打完定缺的花色");
      if (card.held || swipe) return this.move("discard", [card.n]);
      this.play("pick");
      this.choose([i]);
    },
    operate(e) {
      const { op, n, step } = dataset(e),
        t = this.room?.table;
      if (!t || t.done || this.data.busy || t.actionId !== Number(step) || this.room.auto) return;
      if (op === "pass" && this.data.canWin && this.data.sheet !== "skip")
        return this.setData({ sheet: "skip" });
      if (op === "exchange" || op === "discard") {
        if (this.pick.length !== (op === "exchange" ? 3 : 1))
          return toast(op === "exchange" ? "请选择同花色三张" : "请先选牌");
        return this.move(
          op,
          this.pick.map((i) => t.hand[i]),
        );
      }
      if (op === "lack") this.play("lack" + n);
      if (op === "pass") this.play("pass");
      return this.move(op, n == null ? [] : [Number(n)]);
    },
    move(action, tiles) {
      const t = this.room.table;
      if (!t.actions.includes(action) || this.data.left <= 0) return this.sync();
      return this.send(action, { actionId: t.actionId, tiles });
    },
  }),
);
