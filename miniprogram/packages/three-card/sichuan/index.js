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
const { RoomMusic } = require("./music");
const { TableAudio } = require("./audio");
const { ledgerInfo } = require("./ledger");
const { decision, statement, suits, flags, initialRules, ruleText, suggestedIndices } = require("./view");

const audioKey = "funbox.sichuan.preferences.1";
const toast = (title) => wx.showToast({ title, icon: "none" });
const dataset = (e) => e.currentTarget.dataset;
const validName = (s) => s && s.trim() && Array.from(s.trim()).length <= 32;
const defaultSettings = {
  audioOn: true,
  music: true,
  musicVol: 20,
  speech: true,
  effects: true,
  speaker: "女声",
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
        { key: "audioOn", name: "游戏声音总开关" },
        { key: "music", name: "背景音乐" },
        { key: "effects", name: "牌声和特效" },
        { key: "speech", name: "语音播报" },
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
      if (this.gesture) this.cancelTile();
      this.resizeDesk(e.size);
    },
    resizeDesk(size) {
      const info = wx.getWindowInfo?.() || wx.getSystemInfoSync();
      const { windowWidth, windowHeight } = size || info;
      // 窗口已扣除导航栏，另给底部手势条和横屏刘海留出空间。
      const safe = info.windowWidth === windowWidth && info.safeArea;
      const bottom = safe ? Math.max(0, info.screenHeight - safe.bottom) || 0 : 0;
      const w = safe?.width && info.screenWidth === windowWidth ? safe.width : windowWidth;
      const h = windowHeight - bottom;
      const rotate = windowWidth < windowHeight;
      const width = rotate ? Math.min(h, w * 2.02) : Math.min(w, h * 2.02);
      const left = (w < windowWidth ? safe.left || 0 : 0) + w / 2;
      this.setData({
        rotated: rotate,
        propDesk: { width, height: width / 2.02, x: left, y: h / 2, rotate },
        deskStyle:
          `left:${left}px;top:${h / 2}px;--u:${width / 100}px;` +
          `width:${width}px;height:${width / 2.02}px;font-size:${width / 100}px;` +
          `transform:translate(-50%,-50%) rotate(${rotate ? 90 : 0}deg)`,
      });
    },
    setupAudio() {
      let saved;
      try { saved = wx.getStorageSync(audioKey); } catch { /* 使用默认设置。 */ }
      const settings = { ...defaultSettings };
      for (const key of Object.keys(settings)) {
        if (saved?.[key] != null) settings[key] = saved[key];
      }
      if (settings.speaker !== "男声") settings.speaker = "女声";
      this.setData({ settings });
      this.music = new RoomMusic(settings);
      this.lobbySound = new TableAudio();
      this.audio = {
        setMicActive: (mic, resume) => {
          this.audio.mic = mic;
          this.music.setMicActive(mic, resume);
          if (mic) this.lobbySound.stop();
          this.fx()?.configure({ mic });
        },
        duck: (joined, speaking) => {
          this.music.duck(joined, speaking);
          this.fx()?.configure({ joined: !!joined });
        },
        tap: () => this.play("pick"),
        chatMessage: (id, incoming) => {
          if (id || incoming) this.play("chat", id);
        },
      };
    },
    fx() {
      return this.selectComponent?.("#fx");
    },
    play(kind, n = 0, pos = 0) {
      if (!this.active) return;
      // 候场没有牌桌组件，只按需播放快捷消息和设置试听。
      if (this.data.mode === "lobby") {
        if (this.room?.table || (kind !== "chat" && kind !== "voice")) return;
        this.lobbySound.configure({ ...this.data.settings, mic: !!this.audio.mic }, false);
        return this.lobbySound.play(kind, n, pos);
      }
      this.fx()?.play(kind, n, pos);
    },
    animateTurn(t, prev, newDeal, silent) {
      const fx = this.fx();
      fx?.configure({ ...this.data.settings, mic: !!this.audio.mic, joined: !!this.chat.joined });
      if (silent) return;
      const e = t.event;
      const fresh = e && (!prev || newDeal || e.id !== prev.event?.id);
      if (fresh) {
        const seat = ["kong", "hu"].includes(e.kind) ? e.from : e.i;
        let kind = e.kind;
        if (kind === "discard") kind = "drop";
        if (kind === "two" && e.winners?.length === 3) kind = "three";
        if (kind === "bloom" && t.players[e.i]?.won?.pat?.point) kind = "point";
        if (!["exchange", "lack"].includes(kind)) this.play(kind, e.n, (seat - this.room.me + 4) % 4);
      }
      if (!newDeal && prev?.actionId === t.actionId && !fresh) return;
      clearTimeout(this.drawTimer);
      const called = fresh && ["kong", "add", "dark", "pung"].includes(e.kind);
      if (t.done && !prev?.done) {
        const wash = t.reason === "牌墙已空" && !t.players.some(p => p.won);
        const code = this.room.code;
        this.drawTimer = setTimeout(() => {
          if (this.room?.code === code && this.data.table?.done && this.data.table.number === t.number)
            this.play(wash ? "wash" : "end");
        }, fresh ? 2100 : 300);
      } else if ((newDeal && !fresh) || (prev?.phase !== t.phase && ["lack", "swap"].includes(t.phase))) {
        this.play(t.phase === "swap" ? "swap" : t.phase === "lack" ? "lack" : "start");
      } else if (fresh && e.kind === "lack") {
        // 庄家最后一个定缺时，先让「缺万」等确认音播完。
        if (this.room.auto || !t.actions.includes("discard")) return;
        this.drawTimer = setTimeout(() => {
          if (this.room?.table?.actionId === t.actionId && !this.room.auto) this.play("play");
        }, prev?.actions.includes("lack") ? 1250 : 60);
      } else if (t.drawn && !this.room.auto && (fresh || t.drawn !== prev?.drawn)) {
        // 过自摸也会更新 actionId，但手里的摸牌没变。
        this.drawTimer = setTimeout(() => {
          if (this.room?.table?.actionId === t.actionId && !this.room.auto) this.play("draw", t.drawn);
        }, called || (fresh && e.winners?.length) ? 1600 : fresh ? 850 : 60);
      }
    },
    preference(e) {
      const { key, value } = dataset(e);
      if (!Object.hasOwnProperty.call(defaultSettings, key)) return;
      const settings = { ...this.data.settings, [key]: value ?? e.detail.value };
      if (key === "speaker" && !["女声", "男声"].includes(settings.speaker)) return;
      this.setData({ settings });
      if (["audioOn", "music", "musicVol"].includes(key)) this.music.configure(settings);
      if (key !== "music" && key !== "musicVol") {
        if (this.data.mode === "lobby") this.lobbySound.configure(settings, false);
        this.fx()?.configure(settings);
      }
      if (settings.audioOn && key === "speaker") this.play("voice", 21);
      try { wx.setStorageSync(audioKey, settings); } catch { toast("音画设置仅本次有效"); }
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
    saveRules() {
      if (this.data.busy) return;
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
      if (!this.data.busy) this.setData({ options: { ...this.data.rules }, sheet: "config", error: "" });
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
      if (!/^\d{6}$/.test(code)) return this.setData({ error: "请输入 6 位房间码" });
      if (!/^\d{4,6}$/.test(joinPassword)) return this.setData({ error: "密码为 4～6 位数字" });
      if (!validName(name)) return this.setData({ error: "请输入 1～32 个字的昵称" });
      return this.send("join", { code, password: joinPassword, name: name.trim() });
    },
    scan() {
      wx.scanCode({
        scanType: ["qrCode", "wxCode"],
        success: (r) => {
          if (!this.live()) return;
          this.link = inviteFrom(r.path || r.result);
          if (this.link) this.beginInvite();
          else this.setData({ error: "请扫描四川麻将的邀请码，或输入房间码加入" });
        },
        fail: (e) => {
          if (this.live() && !/cancel/i.test(e.errMsg || ""))
            this.setData({ error: "无法扫码，请检查相机权限，或输入房间码加入" });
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
          if (!res.confirm || this.room?.code !== r.code) return;
          if (!validName(res.content)) return toast("请输入 1～32 个字的昵称");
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
    showRiver(e) {
      const riverSeat = Number(dataset(e).i);
      if (!this.data.table || !this.data.seats[riverSeat]) return;
      // 长按头像和点击头像共用入口，打开牌河时主动让出道具栏。
      if (this.data.propTray) this.tapOutsideProps();
      this.setData({ sheet: "river", riverSeat, chatQuickOpen: false, voicePanel: false });
    },
    showLedger(e) {
      const i = Number(dataset(e).i);
      const ledger = ledgerInfo(this.data, i);
      if (ledger) this.setData({ sheet: "ledger", ledgerSeat: i, ledger, chatQuickOpen: false });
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
    previewDiscard(e) {
      // 未选牌时只预选，不提交动作。确认出牌仍走 operate 的回合校验。
      const t = this.room?.table;
      if (!t || t.actionId !== Number(dataset(e).step) || this.room.auto || this.data.busy ||
          !this.data.canPlay || this.data.selected || this.data.left <= 0) return;
      this.suggest();
      toast(this.pick?.length ? "已选推荐牌，再点一次确认打出" : "请先选牌");
    },
    tapOutsideProps(e) {
      // 页面捕获阶段也能看到落在手牌之外的第二指。
      if (this.gesture && e?.touches?.length > 1) this.cancelTile();
      chatMethods.tapOutsideProps.call(this, e);
    },
    cancelTile() {
      this.gesture = null;
      this.skipTileTap = true;
    },
    touchTile(e) {
      if (e.touches?.length !== 1) return this.cancelTile();
      if (this.propInterrupted || !this.room?.table) {
        this.gesture = null;
        return;
      }
      const touch = e.touches[0];
      // 只拦截被取消或已上滑的这一次手势，不吞掉下一次单指点按。
      this.skipTileTap = false;
      this.gesture = {
        identifier: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        index: Number(dataset(e).index),
        id: this.room.table.actionId,
      };
    },
    releaseTile(e) {
      const g = this.gesture;
      if (!g) return;
      if (e.touches?.length || e.changedTouches?.length !== 1 ||
          e.changedTouches[0].identifier !== g.identifier || g.id !== this.room?.table?.actionId)
        return this.cancelTile();
      const p = e.changedTouches[0];
      const up = this.data.rotated ? p.clientX - g.x : g.y - p.clientY;
      this.gesture = null;
      if (up > 28 && this.data.canPlay) {
        this.skipTileTap = true;
        this.selectTile(g.index, true);
      }
    },
    tapTile(e) {
      if (this.propInterrupted || this.gesture || this.skipTileTap) return;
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
