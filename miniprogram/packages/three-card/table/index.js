const { withTemplate } = require("../../../utils/template-host");
const { defaults } = require("../../../utils/template-contract");
const { getInitialPageThemeData, bindPageTheme } = require("../../../utils/theme");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { inviteFrom, invitePath } = require("../../../utils/battle-link");
const {
  saveRecentBattleRoom, clearRecentScoreRoom, getHostRoomPassword, saveHostRoomPassword,
} = require("../../../utils/score-session");
const { getAccessToken, getStoredUser } = require("../../../utils/auth");
const { profileAvatar, initialOf, resolveAvatarUrl } = require("../../../utils/profile-avatar");
const { roomCreateMethods } = require("../../../utils/room-create");
const { parseYuanToCents, formatCNY } = require("../../../utils/score-format");
const { drawScoreQRCode, formatRoomCode, writeQrImageFile, removeQrImageFile } = require("../../../utils/score-qr");
const { motionClass } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");
const { session, errorText, requestId } = require("./api");
const { announcements, BroadcastQueue } = require("./broadcast");
const { boardEffect } = require("./effects");
const { TableAudio } = require("./audio");
const { watchTableArt } = require("./art");
const { assetUrl, cachedAsset } = require("../../../utils/online-assets");
const { TableVoice } = require("./voice");
const { project, preview, roundDetail, countdown, score } = require("./view");

const toast = (title) => wx.showToast({ title, icon: "none" });
const randomPassword = () => String(100000 + Math.floor(Math.random() * 900000));
const dataset = (e) => e.currentTarget.dataset;
const canBet = (hand) => hand?.mine.acting && !hand.choosing;
const validRaise = (hand, price) =>
  price > hand.cost && price <= hand.max && Number.isInteger(price * (hand.mine.seen ? 1 : 2));
const lobbyInvite = (r) =>
  r && r.me === 0 && !r.hand && !r.final && r.members.length < r.limit ? r.invite || "" : "";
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
const validName = (value) =>
  !!value.trim() && Array.from(value.trim()).length <= 32 && !/[\x00-\x1f\x7f-\x9f]/.test(value.trim());

Page(
  withTemplate("game.threeCard", {
    ...roomCreateMethods,
    data: {
      sheetTitles: {
        manual: "输入房间码",
        qr: "邀请好友",
        rules: "玩法规则",
        raise: "加注",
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
      expandedRule: 0,
      rules: [
        {
          label: "开局与计时",
          paragraphs: [
            "3～8 人全员准备后开局，每人先投入 1 分。首局房主发牌并先行动。续局由上局赢家发牌，从下家开始顺时针发三圈，下家先行动。牌桌显示累计净分，从 0 分开始，可以为负。",
            "每回合 30 秒，看牌与选人不重置。超时弃牌，已扣分等待比牌则只结束行动。",
          ],
        },
        {
          label: "牌型大小",
          paragraphs: [
            "豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单张。QKA 最大顺，A23 最小顺。不分花色高低。",
            "235 不吃豹子。杂色 235 是最小的散牌，同花 235 算金花。一对一和全场比牌都按此规则判定。",
          ],
        },
        {
          label: "跟注与加注",
          paragraphs: [
            "闷牌从 1 分起，已看牌按两倍给分。闷牌最多给封顶的一半，已看牌最多给封顶分。",
            "点跟注直接投入所示分数，加注需选择本次总分并确认。",
          ],
        },
        {
          label: "比牌",
          paragraphs: [
            "第二轮起可发起一对一比牌。按卡片所示分数扣分并选对手。对手不能拒绝，同牌时发起人负。只结束发起方回合。",
            "首轮走完且封顶后，轮到你时每回合可申请一次全场比牌，全员同意才开牌。拒绝或表决超时继续原回合。",
          ],
        },
        {
          label: "喜钱与结算",
          paragraphs: [
            "首轮闷牌跟注或加注才有喜钱资格。局末 AAA 每人给封顶的两倍，普通豹子给封顶，顺金给一半。输牌或之后弃牌仍可领取，开局时其他所有人都要给。",
            "不限轮数。剩一人或全场同意比牌后结算。并列赢家平分底池，余分按座次分配。仅供好友娱乐记分。",
          ],
        },
      ],
      ...getInitialPageThemeData(),
      mode: "entry",
      tab: "create",
      // Revision 1 is the original system seed, retained when the server upgrades.
      defaultIntro: defaults["game.threeCard"].blocks.find((block) => block.type === "intro"),
      editingField: "",
      accountName: "",
      accountInitial: "游",
      inviteStep: "",
      inviteName: "",
      sheet: "",
      moreOpen: false,
      voice: { count: 0, speaking: {}, list: [] },
      voicePanel: false,
      busy: false,
      online: false,
      qrImage: "",
      qrLocal: false,
      qrFailed: false,
      draft: { title: "周末好友局", name: "", limit: 6, cap: 10, password: "", code: "", joinPassword: "" },
      sizes: [3, 4, 5, 6, 7, 8],
      capOptions: [10, 20, 50, 100],
      rates: ["0.1", "0.5", "1", "2"],
      left: 30,
      progress: 100,
      confetti: 0,
      posterOpen: false,
      failedAvatars: {},
      art: {},
      banners: [],
      fx: null,
      pendingDuels: {},
      error: "",
      resumeCode: "",
      host: false,
      rounds: [],
      hand: null,
      final: null,
    },
    onLoad(options) {
      this.audio = new TableAudio();
      this.chat = new TableVoice(this);
      this.link = inviteOptions(options);
      this.homeResume = !this.link && /^\d{6}$/.test(options.resume) ? options.resume : "";
      if ((options.invite || options.scene) && !this.link) toast("邀请无效，请向房主重新获取");
      this.seq = 0;
      this.setData({
        "draft.password": randomPassword(), audioSettings: this.audio.settings,
        voiceAvailable: !!(wx.createWebAudioContext && wx.connectSocket),
      });
    },
    onShow() {
      if (this.active) return;
      this.active = true;
      this.unbind = bindPageTheme(this);
      this.unbindArt = watchTableArt(this);
      recordRecentTool("threeCard");
      const api = session(this._tplPlacement);
      if (this.api && (this.api.token !== api.token || !this.api.current())) {
        this.chat?.leave();
        this.releaseCode();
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
          inviteStep: "",
          inviteName: "",
          retryInvite: false,
          "draft.password": randomPassword(),
          "draft.joinPassword": "",
          "draft.code": "",
          qrImage: "",
        });
      }
      this.api = api;
      const saved = wx.getStorageSync(api.storage) || {};
      this.setData({
        signedIn: !!api.token,
        ...profileAvatar(api.token && getStoredUser()),
        accountInitial: api.token ? initialOf(api.username || "功能盒用户") : "游",
        failedAvatars: {},
        accountName: api.username || (api.token ? "已登录" : "游客"),
        editingField: "",
        roomEditor: null,
        motionClass: motionClass(),
        busy: false,
        resumeCode: this.homeResume || saved.code || "",
        "draft.name": this.data.draft.name || api.username,
      });
      this.clock = setInterval(() => this.tick(), 250);
      if (this.pending) return this.send(this.pending.action, this.pending);
      if (this.link && this.data.inviteStep !== "name") return this.beginInvite();
      if (this.homeResume) {
        this.homeResume = "";
        return this.resume();
      }
      if (this.room) {
        this.subscribe();
        if (lobbyInvite(this.room) && !this.data.qrImage) this.loadInviteCode();
        return this.sync();
      }
    },
    onHide() {
      this.active = false;
      this.chat?.pause();
      this.audio?.stop(true);
      this.seq++;
      if (this.unbind) this.unbind();
      this.unbindArt?.();
      this.disconnect();
      clearInterval(this.clock);
      this.broadcasts?.stop();
      this.resuming = !!this.room;
      this.deferredResult = false;
      this.syncing = false;
      this.dirty = false;
      this.setData({
        banners: [],
        pendingDuels: {},
        online: false,
        moreOpen: false,
        fx: this.data.hand && this.room?.hand ? boardEffect(this.data.hand, this.room.hand.events) : null,
      });
    },
    onUnload() {
      this.chat?.leave();
      this.audio?.stop();
      this.releaseCode();
    },
    handleSeatAvatarError(event) {
      const { id, src, temp } = dataset(event);
      const member = this.data.members?.find(p => p.id === Number(id));
      if (!this.active || !src || (member && member.image !== src)) return;
      const prior = this.data.failedAvatars[id];
      const save = path => this.setData({ failedAvatars: { ...this.data.failedAvatars, [id]: { src, path } } });
      if (prior?.src === src) {
        if (temp && prior.path === temp) save("");
        return;
      }
      save("");
      // A transient <image> error should not replace the photo for the whole game.
      if (!src.startsWith(resolveAvatarUrl("/avatars/")) || !wx.downloadFile) return;
      const seq = this.seq;
      wx.downloadFile({
        url: src, timeout: 10000,
        success: ({ statusCode, tempFilePath }) => {
          if (statusCode === 200 && tempFilePath && this.live(seq) && this.data.failedAvatars[id]?.src === src) {
            save(tempFilePath);
          }
        },
        fail() {},
      });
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
    remindCountdown(left, changedTurn = false) {
      const { hand, me, final } = this.room;
      if (changedTurn) this.lastCountdownSecond = Infinity;
      if (!this.active || this.resuming || final || hand.turn !== me || hand.vote || hand.players[me].out) return;
      // 推送和本地计时可能落在同一秒。校时回拨或表决恢复时也不重复提醒。
      if (left >= this.lastCountdownSecond) return;
      this.lastCountdownSecond = left;
      if (left <= 0) return;
      if (left === 5) this.audio?.alert("clock");
      else if (changedTurn) this.audio?.alert("turn");
      if (changedTurn) haptics.remindTurn();
      else if (left <= 3) haptics.tapLight();
    },
    tick() {
      const h = this.room && this.room.hand;
      if (!this.live() || !h || h.turn < 0 || this.room.final) return;
      const clock = countdown(h.deadline, Date.now() + this.offset);
      if (clock.left !== this.data.left) {
        this.audio?.keepMusicPlaying();
        this.setData(clock);
      }
      this.remindCountdown(clock.left);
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
          const idle = e.code === "score_not_found" && this.room?.idleUntil && Date.now() + this.offset >= this.room.idleUntil;
          this.clearRoom();
          toast(idle ? "房间闲置 10 分钟，已关闭" : errorText(e));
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
      if (action === "ready" || action === "start" || this.data.mode === "table") {
        if (["raise", "compare", "startDuel", "fold"].includes(action)) haptics.tapMedium();
        else haptics.tapLight();
        if (this.data.mode === "table") this.audio?.tap();
      }
      const seq = this.seq;
      const command = {
        code: this.room?.code || "",
        version: this.room?.version || 0,
        action,
        requestId: requestId(),
        ...fields,
      };
      if (action === "create" || action === "join" || fields.invite) {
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
        if (action === "create" || action === "join" || fields.invite) this.subscribe();
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate();
        if (
          command.invite &&
          (e.code === "score_nickname_conflict" ||
            e.code === "score_invalid_input" ||
            (action === "sync" && e.code === "score_action_forbidden"))
        ) {
          this.pending = null;
          this.setData({
            inviteStep: "name",
            retryInvite: false,
            error: e.code === "score_nickname_conflict" ? "房间里已有同名玩家，请换一个昵称" : "",
          });
          return;
        }
        if (!e.isNetworkError) {
          this.link = null;
          this.pending = null;
          if (command.invite) this.setData({ inviteStep: "" });
        }
        this.setData({ error: errorText(e), retryInvite: !!this.pending?.invite });
        if (this.room) {
          toast(errorText(e));
          this.dirty = true;
        } else if (e.code === "score_not_found" && command.code === this.data.resumeCode) this.clearRoom();
      } finally {
        if (this.live(seq)) {
          this.setData({ busy: false });
          this.flush();
        }
      }
    },
    receive(room) {
      if (room.left || room.closed) {
        this.clearRoom(room.code);
        return;
      }
      const old = this.room;
      if (old && room.code === old.code && room.version < old.version) return;
      this.lastSync = Date.now();
      this.offset = room.now - this.lastSync;
      const resuming = this.resuming;
      this.resuming = false;
      const unchanged = old && room.code === old.code && room.version === old.version;
      const snapshot = unchanged ? old : room;
      this.chat?.observe(snapshot, room.voiceCount);
      if (snapshot.final || (!snapshot.hand && old?.hand)) this.audio?.stop();
      if (!snapshot.final) {
        if (resuming || old?.code !== snapshot.code || (!snapshot.hand && old?.hand)) this.audio?.preload();
        if (snapshot.hand?.turn >= 0) this.audio?.startMusic(snapshot.code + ":" + snapshot.hand.number);
      }
      if (unchanged) {
        if (this.data.error) this.setData({ error: "" });
        this.tick();
        return;
      }
      this.room = room;
      const prev = old?.hand,
        h = room.hand;
      const patch = project(room);
      const first = !old || old.code !== room.code;
      if (first || room.final || !!old.hand !== !!room.hand) saveRecentBattleRoom(room);
      const inviteChanged = first || lobbyInvite(old) !== lobbyInvite(room);
      if (inviteChanged) {
        this.releaseCode();
        Object.assign(patch, { canInvite: !!lobbyInvite(room), qrImage: "", qrLocal: false, qrFailed: false });
      }
      const passwordKey = this.api.storage + "." + room.code;
      if (room.final) wx.setStorageSync(this.api.storage, { code: room.code, final: true, tracked: true });
      if (first) {
        const saved = wx.getStorageSync(this.api.storage) || {};
        patch.failedAvatars = {};
        const password = patch.host && !room.final
          ? this.localPassword || getHostRoomPassword(passwordKey) || (saved.code === room.code ? saved.password : "")
          : "";
        if (password) saveHostRoomPassword(passwordKey, password);
        this.localPassword = "";
        patch.password = password;
        patch.formattedCode = formatRoomCode(room.code);
        if (!room.final) wx.setStorageSync(this.api.storage, { code: room.code, tracked: true });
        patch.inviteStep = "";
        patch.inviteName = "";
      }
      patch.error = "";
      patch.retryInvite = false;
      if (h && h.turn >= 0) Object.assign(patch, countdown(h.deadline, room.now));
      let sheet = this.data.sheet;
      const newHand = h && (first || prev?.number !== h.number);
      const notices = !first && h
        ? announcements(patch.hand, h.events, newHand ? 0 : prev.events.length)
            .filter((n) => !resuming || (n.at && room.now - n.at < n.duration))
        : [];
      const changedTurn = h && (newHand || prev.turn !== h.turn || prev.round !== h.round);
      if (
        first ||
        (!h && prev) ||
        changedTurn ||
        (prev?.vote && !h?.vote) ||
        room.final ||
        sheet === "rate" ||
        (sheet === "qr" && !lobbyInvite(room))
      )
        sheet = "";
      if (h?.vote) sheet = "poll";
      if (h?.choosing && h.turn === room.me && !prev?.choosing) {
        sheet = "compare";
        patch.target = -1;
      }
      if (newHand) this.audio?.clearActions();
      if (h && h.turn >= 0) this.remindCountdown(patch.left, changedTurn);
      if (!h || newHand || room.rematch) this.deferredResult = false;
      if (h?.turn === -1 && prev?.turn !== -1) {
        // Let all clients see the verdict and the pot travel before the sheet.
        this.deferredResult =
          !room.rematch && notices.some((item) => item.duel || item.kind === "pot" || item.kind === "bonus");
        if (!this.deferredResult) sheet = "result";
      }
      if (
        room.rematch &&
        (!old?.rematch || old.rematch.id !== room.rematch.id || old.rematch.no !== room.rematch.no)
      )
        sheet = "poll";
      patch.sheet = sheet;
      if (first || !h || sheet || (changedTurn && (h.turn === room.me || h.turn < 0))) patch.voicePanel = false;
      if (first || !h || changedTurn || sheet) patch.moreOpen = false;
      if (room.final) {
        this.disconnect();
        patch.confetti = this.data.confetti + 1;
      }
      if (first || !h || newHand) {
        this.broadcasts?.stop();
        patch.banners = [];
        patch.pendingDuels = {};
        patch.fx = null;
      }
      // A snapshot can contain several turns. Keep the corresponding fans
      // visible until their own fold/verdict, without holding back controls.
      for (const notice of notices) {
        if (notice.foldSeat < 0) continue;
        if (!patch.pendingDuels) patch.pendingDuels = { ...this.data.pendingDuels };
        patch.pendingDuels[notice.foldSeat] = true;
      }
      // One push can cover several actions. The previous snapshot is the cursor,
      // including when a sync response and our own action response race.
      if (notices.length) {
        if (!this.broadcasts)
          this.broadcasts = new BroadcastQueue(
            (item, initial) => this.showNotice(item, initial),
            () => Date.now() + this.offset,
          );
        this.broadcasts.enqueue(notices, patch);
      } else if (h && !this.broadcasts?.timer) {
        patch.fx = boardEffect(patch.hand, h.events);
        if (patch.hand.ended) this.audio?.endMusic();
      }
      const restorePreview = this.data.qrLocal && this.data.sheet && !sheet && !inviteChanged;
      this.setData(patch, restorePreview ? () => this.drawLocalCode() : undefined);
      if (inviteChanged && lobbyInvite(room)) this.loadInviteCode();
    },
    showNotice(item, initial) {
      const hand = initial?.hand || this.data.hand;
      const update = {
        banners: item ? [item] : [],
        fx: boardEffect(hand, this.room.hand.events, item, !!this.data.motionClass),
      };
      this.audio?.notice(item, hand, update.fx);
      if (!item && hand.ended) this.audio?.endMusic();
      if (
        (item?.kind === "challenge" && item.target === hand.mine.i) ||
        (item?.kind === "pot" && hand.winners.includes(hand.mine.i)) ||
        (item?.kind === "bonus" && item.seat === hand.mine.i)
      ) haptics.tapMedium();
      if (item?.foldSeat >= 0) {
        update.pendingDuels = { ...(initial?.pendingDuels || this.data.pendingDuels) };
        delete update.pendingDuels[item.foldSeat];
      }
      if (item?.kind === "bonus") update.confetti = this.data.confetti + 1;
      if (!item && this.deferredResult) {
        this.deferredResult = false;
        if (!this.data.sheet) Object.assign(update, { sheet: "result", moreOpen: false, voicePanel: false });
      }
      // The first frame must land in the same setData as the new snapshot.
      if (initial) Object.assign(initial, update);
      else this.setData(update);
    },
    clearRoom(code = this.room?.code || this.data.resumeCode) {
      clearRecentScoreRoom(code);
      this.chat?.leave();
      this.audio?.stop();
      this.releaseCode();
      this.seq++;
      this.syncing = false;
      this.dirty = false;
      this.broadcasts?.stop();
      this.disconnect();
      this.room = null;
      this.localPassword = "";
      this.pending = null;
      this.link = null;
      if (wx.getStorageSync(this.api.storage)?.code === code) wx.setStorageSync(this.api.storage, {});
      this.setData({
        mode: "entry",
        sheet: "",
        moreOpen: false,
        hand: null,
        final: null,
        posterOpen: false,
        host: false,
        rounds: [],
        resumeCode: "",
        busy: false,
        online: false,
        banners: [],
        fx: null,
        pendingDuels: {},
        qrImage: "",
        password: "",
        "draft.name": this.api.username,
        inviteStep: "",
        inviteName: "",
        retryInvite: false,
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
    openAuth() {
      if (!this.data.busy) wx.navigateTo({ url: "/pages/auth/index" });
    },
    setCreateField(field, value) {
      const patch = { ["draft." + field]: value, error: "" };
      if (field === "cap") patch.customCap = !this.data.capOptions.includes(value);
      this.setData(patch);
    },
    edit(e) {
      if (this.data.busy) return;
      this.setData({ ["draft." + dataset(e).key]: e.detail.value, error: "" });
    },
    chooseLimit(e) {
      if (this.data.busy) return;
      this.setCreateField("limit", Number(dataset(e).n));
    },
    chooseCap(e) {
      const cap = Number(dataset(e).n);
      if (this.data.busy || !this.data.capOptions.includes(cap)) return;
      this.setCreateField("cap", cap);
    },
    switchMode(e) {
      if (this.data.busy) return;
      const tab = dataset(e).mode;
      haptics.tapLight();
      this.link = null;
      this.pending = null;
      this.setData({ tab, editingField: "", roomEditor: null, error: "", retryInvite: false, inviteStep: "", inviteName: "" });
    },
    beginInvite() {
      const invite = this.link.invite;
      const restore = !this.api.token && !!this.data.resumeCode;
      this.setData({
        tab: "join",
        inviteName: "",
        error: "",
        retryInvite: false,
        inviteStep: this.api.token || restore ? "opening" : "name",
      });
      // Only the server supplies the signed-in profile name. Guests can look
      // up an existing seat, but must submit a nickname to create a new one.
      if (this.api.token) return this.send("join", { invite });
      if (restore) return this.send("sync", { invite });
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
    },
    create() {
      const { name, title, limit, cap, password } = this.data.draft;
      if (!validName(name) || !title.trim()) return toast("请填写房间名和昵称");
      if (!/^\d{4,6}$/.test(password)) return toast("密码为 4～6 位数字");
      if (!Number.isInteger(+cap) || cap < 2 || cap > 999) return toast("封顶为 2～999 的整数");
      return this.send("create", {
        name: name.trim(),
        title,
        limit,
        cap: +cap,
        password,
      });
    },
    manual() {
      const { code, joinPassword, name } = this.data.draft;
      if (!/^\d{6}$/.test(code) || !/^\d{4,6}$/.test(joinPassword) || !validName(name))
        return toast("请填写房间码、密码和昵称");
      return this.send("join", {
        code,
        password: joinPassword,
        name: name.trim(),
      });
    },
    scan() {
      wx.scanCode({
        scanType: ["qrCode", "wxCode"],
        success: (res) => {
          const link = inviteFrom(res.path || res.result);
          if (!link) return toast("请扫描好友对战房间码");
          this.link = link;
          if (this.live()) this.beginInvite();
        },
      });
    },
    onShareAppMessage() {
      const invite = lobbyInvite(this.room);
      return {
        title: "来【你的功能盒】玩炸金花，" +
          (invite ? "点击免密加入「" + this.room.title + "」" : "约上好友在线对战、自动记分"),
        path: invite
          ? invitePath(invite, this._tplPlacement)
          : "/packages/three-card/table/index?from=" + this._tplPlacement,
        imageUrl: this.data.art.share || assetUrl("three-card/share.png"),
      };
    },
    releaseCode() {
      this.qrRequest = null;
      removeQrImageFile(this.data.qrImage);
    },
    async loadInviteCode() {
      const invite = lobbyInvite(this.room);
      if (!invite || this.data.qrImage) return;
      const seq = this.seq;
      if (this.qrRequest?.seq === seq) return;
      const code = this.room.code;
      const request = { seq };
      this.qrRequest = request;
      const current = () => this.qrRequest === request && this.live(seq) && lobbyInvite(this.room) === invite;
      this.setData({ qrLocal: false, qrFailed: false });
      try {
        const result = await this.api.send({ action: "qr", code });
        if (!current()) return;
        if (!result.imageBase64) return this.useLocalCode();
        const file = await writeQrImageFile(result.imageBase64, "battle-" + code, result.mediaType);
        if (!current()) return removeQrImageFile(file);
        this.setData({ qrImage: file });
      } catch (e) {
        if (!current()) return;
        if (gateError(e)) return this.retryTemplate();
        this.useLocalCode();
      } finally {
        if (this.qrRequest === request) this.qrRequest = null;
      }
    },
    useLocalCode(event) {
      if (!lobbyInvite(this.room) || (event && event.currentTarget.dataset.src !== this.data.qrImage)) return;
      this.releaseCode();
      this.setData({ qrImage: "", qrLocal: true }, () => this.drawLocalCode());
    },
    drawLocalCode() {
      const invite = lobbyInvite(this.room);
      const { sheet, qrLocal } = this.data;
      if (!invite || !qrLocal || (sheet && sheet !== "qr")) return;
      try {
        // The invite path has 37 modules and a four-module quiet zone on each side.
        drawScoreQRCode(this, sheet ? "battleCode" : "battlePreview", invitePath(invite, this._tplPlacement), sheet ? 225 : 90);
      } catch {
        this.setData({ qrLocal: false, qrFailed: true });
      }
    },
    qr() {
      if (lobbyInvite(this.room)) this.setData({ sheet: "qr" }, () => this.drawLocalCode());
    },
    goHome() {
      if (!this.data.busy) wx.reLaunch({ url: "/pages/index/index" });
    },
    startRoom() {
      if (this.data.host && this.data.canStart) return this.send("start");
    },
    cancelRoom() {
      if (this.data.host && !this.data.rounds.length) return this.confirmExit("close");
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
          if (!res.confirm || !this.live()) return;
          if (!validName(res.content || "")) return toast("请填写 1～32 个字符的昵称");
          this.send("rename", { name: res.content.trim() });
        },
      });
    },
    noop() {},
    voiceArtError(e) {
      const { src } = dataset(e);
      const { art } = this.data;
      if (!this.active || !src) return;
      const key = ["tools", "icons"].find(name => art[name] === src);
      if (key) this.setData({ art: { ...art, [key]: "" } });
    },
    voiceRoom() { this.chat.tapRoom(); },
    voiceMic() { return this.chat.toggleMic(); },
    voiceAll() { this.chat.toggleAll(); },
    voiceSeat(e) { this.chat.toggleSeat(Number(dataset(e).seat)); },
    voiceExit() { this.chat.leave(); },
    voiceDismiss() { this.setData({ voicePanel: false }); },
    voiceDrag(e) { this.voiceStart = e.touches[0].clientY; },
    voiceDrop(e) {
      if (e.changedTouches[0].clientY - this.voiceStart > 36) this.voiceDismiss();
    },
    tapTable() {
      haptics.tapLight();
      this.audio?.tap();
    },
    toggleAudio(e) {
      if (this.data.mode !== "table") return;
      const { key, value } = dataset(e);
      this.audio.setOption(key, value ?? e.detail.value);
      this.setData({ audioSettings: this.audio.settings });
      haptics.tapLight();
    },
    toggleMore() {
      if (this.data.mode === "table" && !this.data.sheet) {
        this.tapTable();
        this.setData({ moreOpen: !this.data.moreOpen });
      }
    },
    toggleRule(e) {
      const index = Number(dataset(e).index);
      if (this.data.sheet !== "rules" || !this.data.rules[index]) return;
      this.setData({ expandedRule: this.data.expandedRule === index ? -1 : index });
    },
    dismiss() {
      this.setData({ sheet: "" }, () => this.drawLocalCode());
    },
    open(e) {
      const sheet = dataset(e).sheet;
      if (sheet === "rate" && !this.data.host) return;
      this.deferredResult = false;
      if (sheet === "rate") {
        this.rateVersion = this.room.version;
        this.updateRate("1");
      }
      if (sheet === "raise") {
        const { hand, busy } = this.data;
        if (busy || !canBet(hand) || !hand.raises.length) return;
        this.tapTable();
        return this.setData({ sheet, price: hand.raises[0], customPrice: "" });
      }
      if (this.data.mode === "table") this.tapTable();
      const update = { sheet, moreOpen: false };
      if (sheet === "rules") update.expandedRule = 0;
      if (sheet === "compare") update.target = -1;
      if (sheet === "scores") update.scoreTab = "players";
      this.setData(update);
    },
    action(e) {
      const { action } = dataset(e);
      if (action === "ready") return this.send(action, { yes: !this.data.self.ready });
      if (action === "call" && !canBet(this.data.hand)) return;
      return this.send(action);
    },
    danger(e) {
      return this.confirmExit(dataset(e).action);
    },
    async confirmExit(action) {
      const labels = { fold: "弃牌", close: this.room.hand ? "解散房间" : "取消房间", leave: "离开房间", cancelDuel: "取消比牌" };
      const current = this.room;
      const message =
        action === "close"
          ? (current.hand ? "本局未完成，解散后本局作废，所有玩家将离开房间。" : "取消后所有玩家将离开房间，已发出的邀请将失效。")
          : action === "fold" || action === "cancelDuel"
            ? "已扣的分数留在底池。"
            : "离开后将返回好友对战首页。";
      if ((await confirm("确认" + labels[action] + "？", message, labels[action])) && this.room === current)
        return this.send(action);
    },
    pick(e) {
      this.tapTable();
      this.setData({ price: Number(dataset(e).n), customPrice: "" });
    },
    customRaise(e) {
      if (this.data.sheet !== "raise") return;
      const customPrice = e.detail.value;
      const price = Number(customPrice);
      this.setData({ customPrice, price: validRaise(this.data.hand, price) ? price : 0 });
    },
    confirmRaise() {
      const { sheet, hand, price } = this.data;
      if (sheet !== "raise" || !canBet(hand) || !validRaise(hand, price)) return;
      return this.send("raise", { price });
    },
    select(e) {
      this.tapTable();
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
      if (!cents) return toast("每分 0.01～10000 金币，最多两位小数");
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
      const { final, self, accountInitial, avatarUrl, avatarFallbackUrl } = this.data;
      const patch = { posterOpen: true };
      // 本地副本必须匹配入座时的账号图片。旧房间没有头像地址，仍可使用本机资料。
      const winner = final.rows[0];
      const frame = this.data.art.champion;
      if (frame) patch["final.posterRoom.battle.frame"] = frame;
      const portrait = winner && cachedAsset(winner.presetKey);
      if (portrait) patch[winner.photo ? "final.posterRoom.battle.fallback" : "final.posterRoom.battle.avatar"] = portrait;
      if (avatarUrl && winner?.id === self.id && (!winner.avatarUrl || avatarFallbackUrl === winner.image)) {
        patch["final.posterRoom.battle.avatar"] = avatarUrl;
        patch["final.posterRoom.battle.fallback"] = avatarFallbackUrl || winner.image;
        patch["final.posterRoom.battle.initial"] = accountInitial;
      }
      this.setData(patch);
    },
    closePoster() {
      this.setData({ posterOpen: false });
    },
  }),
);
