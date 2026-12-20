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
const { chatData, chatMethods, closed: chatClosed } = require("./chat");
const { project, preview, roundDetail, countdown, score } = require("./view");
const { memberMethods, battleRoster } = require("../../../utils/room-members");

const toast = (title) => wx.showToast({ title, icon: "none" });
const randomPassword = () => String(100000 + Math.floor(Math.random() * 900000));
const dataset = (e) => e.currentTarget.dataset;
const emptyWait = { wait: null, waitExit: false, picked: {}, pickedCount: 0 };
function duelChoice(hand, id) {
  const target = hand.targets.length === 1 ? hand.targets[0] : hand.targets.find(p => p.id === id);
  return target ? { target: target.i, id: target.id, name: target.name } : { target: -1 };
}
const canBet = (hand) => hand?.mine.acting && !hand.choosing;
const clockDeadline = room =>
  room?.hand?.turn >= 0 ? room.hand.deadline : room?.rematch?.no < 0 ? room.rematch.deadline : 0;
const timeoutMessage = "续局回应超时，已被移出房间";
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
    ...chatMethods,
    ...memberMethods,
    data: {
      ...chatData,
      ...emptyWait,
      sheetTitles: {
        waitList: "候补名单",
        waitPick: "邀请候补入座",
        manual: "输入房间码",
        qr: "邀请好友",
        rules: "玩法规则",
        raise: "加注",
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
            "3～8 人全员准备后开局，每人先投入 1 分。从发牌人的下家开始逆时针发三圈，玩家按逆时针顺序行动。首局房主发牌并先行动，续局由上局赢家发牌、下家先行动。牌桌显示累计净分，从 0 分开始，可以为负。",
            "每回合 30 秒，看牌与选人不重置。超时自动弃牌。",
            "房主发起再来一局后，其他玩家有 30 秒回应。关闭邀请不会暂停计时，超时未回应将被移出房间，已完成的战绩保留。",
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
            "第二轮起，点「比牌」或对手头像选人。只剩一位对手时自动选中。确认后按跟注分数扣分，取消不扣分。对手不能拒绝，同牌时发起人负。只结束发起方回合。",
            "首轮走完且封顶后，轮到你时可在「更多」中申请全场比牌。每回合限一次，所有在局玩家同意才开牌。拒绝或表决超时继续原回合。",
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
      exitPoll: 0,
      duel: null,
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
          ...this.resetTableChat(),
          ...emptyWait,
          mode: "entry",
          sheet: "",
          exitPoll: 0,
          posterOpen: false,
          hand: null,
          final: null,
          rounds: [],
          host: false, self: null, memberList: null, memberChoice: null,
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
      // If the host ended the invitation while we were away, we still need lobby updates.
      if (this.pending?.action === "leave") this.subscribe();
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
      this.pauseTableChat();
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
      this.resetTableChat();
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
        (version, sequence = 0) => {
          if (!this.live(seq) || !this.room || this.room.code !== code) return;
          if (version <= this.room.version && sequence <= this.data.chatLast) return;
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
      const deadline = clockDeadline(this.room);
      if (!this.live() || !deadline || this.room.final) return;
      const clock = countdown(deadline, Date.now() + this.offset);
      if (clock.left !== this.data.left) {
        if (!this.room.rematch) this.audio?.keepMusicPlaying();
        this.setData(clock);
      }
      if (!this.room.rematch) this.remindCountdown(clock.left);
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
      const pending = this.pending;
      this.syncing = true;
      try {
        const data = await this.api.send({
          action: "sync", code, version: this.room.version,
          ...(this.data.chatReady ? { chatAfter: this.data.chatLast } : {}),
        });
        if (this.live(seq) && this.room?.code === code) {
          // An earlier sync can still show our seat after an exit has been submitted.
          if (data.left && this.pending?.action === "leave") return this.clearRoom(code, true);
          if (pending?.action === "leave" && this.pending === pending) this.pending = null;
          this.receive(data);
        }
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate();
        if (["score_not_found", "score_action_forbidden"].includes(e.code)) {
          // The exit may have committed even if its response was lost.
          if (this.pending?.action === "leave" && e.code === "score_action_forbidden") {
            return this.clearRoom(code, true);
          }
          const idle = e.code === "score_not_found" && this.room?.idleUntil && Date.now() + this.offset >= this.room.idleUntil;
          const timedOut = !this.room?.viewer && e.code === "score_action_forbidden" && this.data.hand?.rematch && this.data.hand.poll.canReply;
          const viewer = !!this.room?.viewer;
          this.clearRoom();
          toast(idle ? "房间闲置 10 分钟，已关闭" : viewer ? "房间已结束" : timedOut ? timeoutMessage : errorText(e));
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
    changeRoomMember(action, memberId) {
      if (!this.room || this.room.me !== 0 || this.data.memberList?.version !== this.room.version) return false;
      return this.send(action, { memberId });
    },
    async send(action, fields = {}) {
      if (!this.live() || this.data.busy) return;
      if (action === "ready" || action === "start" || this.data.mode === "table") {
        if (["raise", "compare", "fold"].includes(action)) haptics.tapMedium();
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
      const rematchExit = action === "leave" && command.poll;
      if (action === "create" || action === "join" || fields.invite || rematchExit) {
        // Reuse the receipt when resuming a request interrupted in the background.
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
        if (rematchExit && data.left) return this.clearRoom(command.code, true);
        if (action === "create") this.localPassword = command.password;
        this.link = null;
        this.pending = null;
        this.receive(data, command);
        if (action === "create" || action === "join" || fields.invite) this.subscribe();
        return true;
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate();
        if (rematchExit && e.code === "score_action_forbidden") return this.clearRoom(command.code, true);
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
        if (e.code === "score_rejoin_approval" && command.invite) {
          this.pending = null;
          this.setData({ inviteStep: "name", inviteName: command.name || this.api.username, error: errorText(e) });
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
    receive(room, command) {
      if (this.room?.code === room.code && room.version < this.room.version) return;
      if (room.left || room.closed) {
        const timedOut = !this.room?.viewer && room.left && this.data.hand?.rematch && this.data.hand.poll.canReply;
        const title = this.room?.title;
        this.clearRoom(room.code);
        if (room.kicked) {
          wx.showModal({ title: "你已被移出房间", content: "房主已将你移出" + (title ? "「" + title + "」" : "房间") +
            "。已完成的战绩保留，再次加入需经房主同意。", showCancel: false, confirmText: "我知道了" });
        } else if (timedOut) toast(timeoutMessage);
        return;
      }
      const old = this.room;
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
        const pulse = this.data.error ? { error: "" } : {};
        this.observeTableChat(snapshot, room.messages, pulse, resuming);
        if (Object.keys(pulse).length) this.setData(pulse);
        this.tick();
        return;
      }
      this.room = room;
      const prev = old?.hand,
        h = room.hand;
      const patch = project(room);
      patch.memberList = battleRoster(room, patch);
      const first = !old || old.code !== room.code;
      const waitOnly = !first && room.waitBase > 0 && old.version >= room.waitBase;
      const wait = patch.wait;
      if (!wait.queued || wait.invitedMe) patch.waitExit = false;
      if (!first && old.viewer) {
        if (!wait.viewer && h) toast(this.data.wait.returning ? "已入座，保留原有战绩" : "已入座，从第 " + h.number + " 局开始计分");
        else if (this.data.wait.queued && !wait.open) toast("牌桌已满，本次候补结束");
        else if (wait.queued && command?.action === "waitReply" && !command.yes) toast("已跳过本局，继续候补");
        else if (wait.queued && h && prev && h.number !== prev.number) {
          const expired = this.data.wait.invitedMe && old.rematch?.deadline <= room.now;
          toast(expired ? "邀请已超时，继续候补" : "本局未入座，已保留候补");
        }
      }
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
      const deadline = clockDeadline(room);
      if (deadline) Object.assign(patch, countdown(deadline, room.now));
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
        (changedTurn && (sheet !== "roomMembers" || newHand || h.turn === room.me || h.turn < 0)) ||
        (prev?.vote && !h?.vote) ||
        room.final ||
        (!waitOnly && (sheet === "rate" || sheet === "fold")) ||
        (sheet === "qr" && !lobbyInvite(room))
      )
        sheet = "";
      if (h?.vote && !wait.viewer) sheet = "poll";
      // 仅在同一回合保留本地选择。旧版已扣分的回合重连后直接恢复选人。
      const choice = changedTurn ? null : this.data.duel;
      patch.duel = patch.hand?.canCompare && (choice || h.choosing)
        ? duelChoice(patch.hand, choice?.id) : null;
      if (sheet === "propose" && !patch.hand?.canVote) sheet = "";
      if (newHand) this.audio?.clearActions();
      if (h && h.turn >= 0) this.remindCountdown(patch.left, changedTurn);
      if (!h || newHand || room.rematch) this.deferredResult = false;
      if (!wait.viewer && h?.turn === -1 && prev?.turn !== -1) {
        // Let all clients see the verdict and the pot travel before the sheet.
        this.deferredResult =
          !room.rematch && notices.some((item) => item.duel || item.kind === "pot" || item.kind === "bonus");
        if (!this.deferredResult) sheet = "result";
      }
      if (room.rematch) {
        const { canReply, declined, id } = patch.hand.poll;
        if (first || old.rematch?.id !== id || old.rematch.no !== room.rematch.no) {
          sheet = canReply || patch.host || (declined && !wait.viewer) ? "poll" : "";
        } else if (sheet === "poll" && this.data.hand.poll.canReply && !canReply) {
          // Both command replies and realtime sync can be the first acknowledgement.
          sheet = "";
        }
      }
      if (sheet === "waitPick") {
        const selected = wait.people.filter(p => this.data.picked[p.id]);
        patch.picked = selected.reduce((picked, p) => { picked[p.id] = true; return picked; }, {});
        patch.pickedCount = selected.length;
        if (!wait.people.length) sheet = "result";
      }
      // A scheduled removal releases the table immediately after the ledger
      // is written. Still show the completed hand to the remaining players.
      if (!wait.viewer && prev?.turn >= 0 && !h && !room.final && room.records.length > old.records.length) {
        const last = room.records[room.records.length - 1];
        patch.detail = { ...roundDetail(last), events: last.events };
        patch.roundBack = "scores";
        sheet = "detail";
      }
      if (sheet !== "roomMembers") patch.memberChoice = null;
      patch.sheet = sheet;
      if (sheet !== "poll" || !patch.hand?.rematch || !patch.hand.poll.canReply || patch.hand.poll.id !== this.data.exitPoll) {
        patch.exitPoll = 0;
      }
      if (first || !h || sheet || (changedTurn && (h.turn === room.me || h.turn < 0))) {
        patch.voicePanel = false;
        if (this.data.chatOpen) Object.assign(patch, chatClosed);
      }
      this.observeTableChat(room, room.messages, patch, resuming);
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
        if (!this.data.sheet) Object.assign(update, chatClosed, { sheet: "result", moreOpen: false, voicePanel: false });
      }
      // The first frame must land in the same setData as the new snapshot.
      if (initial) Object.assign(initial, update);
      else this.setData(update);
    },
    clearRoom(code = this.room?.code || this.data.resumeCode, returnHome = false) {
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
      const reset = () => this.setData({
        ...this.resetTableChat(),
        ...emptyWait,
        memberList: null, memberChoice: null, members: [], self: null, totals: [],
        mode: "entry",
        sheet: "",
        exitPoll: 0,
        duel: null,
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
      if (!returnHome) return reset();
      // Keep the table covered until navigation, without flashing the game entry screen.
      const success = () => toast("已退出房间");
      const url = "/pages/index/index";
      wx.reLaunch({ url, success, fail: () => wx.switchTab({ url, success, fail: reset }) });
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
      const r = this.room;
      const watching = r?.me === 0 && r.hand?.number && r.members.length < r.limit && !r.final;
      const invite = watching ? r.invite : lobbyInvite(r);
      return {
        title: "来【你的功能盒】玩炸金花，" +
          (invite ? (watching ? "点击候补下一局「" : "点击免密加入「") + r.title + "」" : "约上好友在线对战、自动记分"),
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
      if (sheet === "propose" && (!this.data.hand?.canVote || !this.canChooseOpponent())) return;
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
      if (sheet === "scores") update.scoreTab = "players";
      this.setData(update);
    },
    async joinWait() {
      const { wait } = this.data;
      if (!wait?.viewer || wait.queued || !wait.open || wait.pending) return;
      if (await this.send("queue") && this.data.sheet === "waitList") this.dismiss();
    },
    confirmWaitExit() {
      const { wait, busy } = this.data;
      if (!busy && wait?.queued && !wait.invitedMe) this.setData({ waitExit: true });
    },
    cancelWaitExit() {
      this.setData({ waitExit: false });
    },
    leaveWait() {
      if (!this.data.waitExit || this.data.busy || this.data.wait.invitedMe) return;
      this.cancelWaitExit();
      return this.send("unqueue");
    },
    openWaiting() {
      const { host, hand, wait, busy } = this.data;
      if (!host || busy || !hand?.ended || wait.pending || !wait.open || !wait.people.length) return;
      this.setData({ sheet: "waitPick", picked: {}, pickedCount: 0, moreOpen: false, memberChoice: null });
    },
    pickWaiting(e) {
      const id = Number(dataset(e).id);
      const { sheet, busy, wait, picked, pickedCount } = this.data;
      if (sheet !== "waitPick" || busy || !wait.people.some(p => p.id === id)) return;
      if (!picked[id] && pickedCount >= wait.open) return toast("最多可邀请 " + wait.open + " 人");
      this.tapTable();
      this.setData({ picked: { ...picked, [id]: !picked[id] }, pickedCount: pickedCount + (picked[id] ? -1 : 1) });
    },
    async inviteWaiting(e) {
      const { sheet, host, busy, hand, wait, picked, pickedCount } = this.data;
      if (!host || busy || sheet !== "waitPick" || !hand?.ended || wait.pending) return;
      const original = !!dataset(e).original;
      const ids = original ? [] : wait.people.filter(p => picked[p.id]).map(p => p.id);
      if (!original && !ids.length) return;
      if (original && pickedCount && !await confirm("原桌续局？", "本次只邀请原桌玩家，已选的候补好友将继续等待。", "原桌续局")) return;
      if (this.data.sheet === "waitPick" && this.data.hand?.number === hand.number) return this.send("rematch", { ids });
    },
    action(e) {
      const { action } = dataset(e);
      if (action === "rematch" && this.data.wait?.open && this.data.wait.people.length) return this.openWaiting();
      if (action === "ready") return this.send(action, { yes: !this.data.self.ready });
      if (action === "propose" && (this.data.sheet !== "propose" || !this.data.hand?.canVote || !this.canChooseOpponent())) return;
      if (action === "call" && !canBet(this.data.hand)) return;
      return this.send(action);
    },
    danger(e) {
      return this.confirmExit(dataset(e).action);
    },
    canFold() {
      const { hand, busy, left } = this.data;
      return !busy && canBet(hand) && left > 0 && Date.now() + this.offset < this.room.hand.deadline;
    },
    confirmFold() {
      if (this.data.sheet !== "fold" || !this.canFold()) return;
      this.setData({ sheet: "" });
      return this.send("fold");
    },
    async confirmExit(action) {
      if (action === "fold") {
        if (!this.data.sheet && this.canFold()) this.setData({ sheet: "fold", moreOpen: false });
        return;
      }
      const labels = { close: this.room.hand ? "解散房间" : "取消房间", leave: "离开房间", cancelDuel: "取消比牌" };
      const current = this.room;
      const message =
        action === "close"
          ? (current.hand ? "本局未完成，解散后本局作废，所有玩家将离开房间。" : "取消后所有玩家将离开房间，已发出的邀请将失效。")
          : action === "cancelDuel"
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
    canChooseOpponent() {
      const { hand, busy, left } = this.data;
      return !busy && hand?.canCompare && left > 0 && Date.now() + this.offset < this.room.hand.deadline;
    },
    selectOpponent(e) {
      const { hand, sheet, moreOpen, chatOpen, voicePanel } = this.data;
      if (sheet || moreOpen || chatOpen || voicePanel || !this.canChooseOpponent()) return;
      const { n } = dataset(e);
      const player = hand.targets.find(p => p.i === Number(n));
      if (n !== undefined && !player) return;
      this.tapTable();
      this.setData({ duel: duelChoice(hand, player?.id) });
    },
    cancelCompare() {
      if (!this.data.duel || !this.canChooseOpponent()) return;
      if (this.data.hand.choosing) return this.confirmExit("cancelDuel");
      this.tapTable();
      this.setData({ duel: null });
    },
    compare() {
      const { duel, hand, sheet } = this.data;
      if (!duel || sheet || !this.canChooseOpponent()) return;
      if (!hand.targets.some(p => p.i === duel.target && p.id === duel.id)) return;
      return this.send("compare", { target: duel.target });
    },
    respond(e) {
      const { hand, sheet, busy, exitPoll } = this.data;
      if (busy || exitPoll || sheet !== "poll" || !hand?.poll?.canReply) return;
      if (hand.rematch && this.rematchExpired()) return;
      const yes = dataset(e).reply === "yes";
      if (hand.rematch && this.data.wait?.viewer) {
        return this.send("waitReply", { yes, poll: hand.poll.id });
      }
      if (hand.rematch && !yes) {
        this.tapTable();
        return this.setData({ exitPoll: hand.poll.id });
      }
      return this.send(hand.vote ? "vote" : "respond", { yes, poll: hand.poll.id });
    },
    rematchExpired() {
      const deadline = this.room?.rematch?.deadline;
      return !!deadline && Date.now() + this.offset >= deadline;
    },
    cancelRematchExit() {
      if (this.data.busy) return;
      if (this.pending?.action === "leave") this.pending = null;
      this.setData({ exitPoll: 0 });
    },
    confirmRematchExit() {
      const { hand, sheet, busy, exitPoll, host } = this.data;
      if (host || busy || !exitPoll || sheet !== "poll" || !hand?.rematch ||
          !hand.poll.canReply || hand.poll.id !== exitPoll || this.rematchExpired()) return;
      return this.send("leave", { poll: exitPoll });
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
