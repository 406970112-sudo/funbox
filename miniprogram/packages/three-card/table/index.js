const { matchMethods, matchData, emptyMatch } = require("../shared/points-match");
const { navigateTo } = require("../../../utils/page-entry");
const { withTemplate } = require("../../../utils/template-host");
const { defaults } = require("../../../utils/template-contract");
const { getInitialPageThemeData, bindPageTheme } = require("../../../utils/theme");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { inviteFrom, invitePath } = require("../../../utils/battle-link");
const {
  saveRecentBattleRoom, clearRecentScoreRoom, getHostRoomPassword, saveHostRoomPassword,
} = require("../../../utils/score-session");
const { getAccessToken, getStoredUser } = require("../../../utils/auth");
const { profileAvatar, initialOf } = require("../../../utils/profile-avatar");
const { roomCreateMethods } = require("../../../utils/room-create");
const { parseYuanToCents, formatCNY } = require("../../../utils/score-format");
const { formatRoomCode } = require("../../../utils/score-qr");
const { motionClass, shouldCelebrate } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");
const { session, errorText, requestId } = require("./api");
const { announcements, BroadcastQueue, lookFrame } = require("./broadcast");
const { boardEffect } = require("./effects");
const peekMethods = require("./peek");
const { TableAudio } = require("./audio");
const { atelierData, atelierMethods } = require("./atelier");
const { watchTableArt } = require("./art");
const posterMethods = require("../shared/battle-poster");
const { assetUrl } = require("../../../utils/online-assets");
const { TableVoice } = require("./voice");
const { chatData, chatMethods, closed: chatClosed } = require("./chat");
const { configMethods, emptyConfig } = require("./config");
const { betRules, ruleFor, betLimits, validRaise, raiseSelection } = require("./betting");
const { project, preview, roundDetail, countdown, score, betControls } = require("./view");
const { memberMethods, battleRoster } = require("../../../utils/room-members");
const { emptyWaitNotice, readWaitNotice, syncWaitNotice, tickWaitNotice } = require("../shared/wait-notice");
const { updateTurnReminder, cancelTurnReminder } = require("../shared/turn-reminder");

const toast = (title) => wx.showToast({ title, icon: "none" });
const randomPassword = () => String(100000 + Math.floor(Math.random() * 900000));
const dataset = (e) => e.currentTarget.dataset;
const emptyWait = { ...emptyWaitNotice, wait: null, waitExit: false, picked: {}, pickedCount: 0 };
const emptyResult = { previousHand: null, resultPanel: "", exitPoll: 0 };
function previousResult(hand) {
  // 只复用本机刚才收到的可见牌面。战绩不补牌，上一局的邀请也不能再次操作。
  const { number, pot, players, mine, events, result: { winner, reason, awards, transfers } } = hand;
  return { number, pot, players, mine, events, autoShow: hand.autoShow, result: { winner, reason, awards, transfers } };
}
function interruptedResult(hand, members) {
  // 退出、超时等均可能直接返回大厅。按成员 ID 核对，不能用重排后的座位推断谁离开了。
  const remaining = new Set(members.map(p => p.id));
  if (hand.players.every(p => remaining.has(p.id))) return null;
  const players = hand.players.map(p => ({
    ...p, status: !remaining.has(p.id) ? "已离开" : p.status === "待回应" ? "未回应" : p.status,
  }));
  return { ...previousResult(hand), players, interrupted: true };
}
function duelChoice(hand, id) {
  const target = hand.targets.length === 1 ? hand.targets[0] : hand.targets.find(p => p.id === id);
  return target ? { target: target.i, id: target.id, name: target.name } : { target: -1 };
}
const canBet = (hand) => hand?.mine.acting && !hand.choosing;
const clockDeadline = room =>
  room?.hand?.turn >= 0 ? room.hand.deadline : room?.rematch?.no < 0 ? room.rematch.deadline : 0;
const timeoutMessage = "续局回应超时，已被移出房间";
const defaultBets = { limit: 6, betRule: "tiered", cap: 10 };
const draftBets = ({ betRule, cap }) => ({ ...betLimits(betRule, Number(cap)), hint: ruleFor(betRule).hint });
const { lobbyInvite, mediaMethods, inviteMethods, needsOpenEntry } = require("../shared/table-tools");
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
    ...mediaMethods,
    ...inviteMethods(invitePath),
    ...configMethods,
    ...chatMethods,
    ...atelierMethods,
    ...peekMethods,
    ...memberMethods, ...matchMethods,
    data: {
      ...chatData, ...matchData,
      ...atelierData,
      ...emptyConfig,
      ...emptyWait,
      lookFlash: null,
      lookChecking: false,
      peekEnabled: false,
      peek: null,
      propPreview: [],
      sheetTitles: {
        look: "现在看牌？",
        waitList: "候补名单",
        waitPick: "邀请候补入座",
        manual: "输入房间码",
        qr: "邀请好友",
        rules: "玩法规则",
        settings: "对局设置",
        raise: "加注",
        propose: "申请全场比牌？",
        poll: "全场比牌",
        result: "本局结果",
        previous: "上局结果",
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
            "发牌后，在局玩家随时可以看牌。只有自己能看见牌面，牌友会看到「已看」。看牌不扣分，之后按看牌档位计分。全场表决和自己选择比牌对象时暂停看牌。",
            "默认直接展开三张牌。可在「更多 → 对局设置」开启搓牌，向右搓开、向左推回，也可轻点逐张看或点「全开」。搓牌时已按看牌计分，轮到你时最后 5 秒会自动展开。",
            "每回合 30 秒，看牌与选人不重置。超时自动弃牌。",
            "房主发起再来一局后，其他玩家有 30 秒回应。关闭邀请不会暂停计时，超时未回应将被移出房间，已完成的战绩保留。",
            "中途离桌后回房，有空位就会自动入座。如果本局已经开始，点「准备好了」即可参加下一局。发牌前可以取消准备。",
            "用同一账号重新加入原房间，净分继续累计，最终只显示一条结算记录。游客需使用原设备并保留小程序缓存。",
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
          betting: true,
          paragraphs: [
            "单次封顶可填 2～999 的整数，切换规则不改变封顶。档位跟注取不超过封顶的最高档。例如封顶 16 分，最高可闷 6 分、看牌跟 15 分。",
            "点跟注直接投入所示分数。加注选择本次投入的总分并确认。封顶后不能再加注，仍可跟注、看牌、比牌或弃牌。",
            "封顶后最多再走 10 轮。从封顶者的下家开始，每位在局玩家行动一次算一轮。开局即封顶时，从首位玩家开始计数。",
            "看牌和表决不算行动，已出局的玩家直接跳过。第 10 轮走完，仍在局的玩家自动亮牌比大小，无需表决，不再扣分。",
          ],
        },
        {
          label: "比牌",
          paragraphs: [
            "第二轮起，点「比牌」或对手头像选人。只剩一位对手时自动选中。确认后按跟注分数扣分，取消不扣分。对手不能拒绝，同牌时发起人负。只结束发起方回合。",
            "首轮走完且封顶后，轮到你时可在「更多」中申请提前全场比牌。每回合限一次，全员同意即开牌。拒绝或表决超时继续原回合。封顶后的第 10 轮不再接受申请。",
          ],
        },
        {
          label: "喜钱与结算",
          paragraphs: [
            "首轮闷牌跟注或加注一次就有喜钱资格，之后看牌仍保留资格。喜钱按房主设置的封顶分数计算。局末 AAA 每人给封顶的两倍，普通豹子给封顶，顺金给一半。输牌或之后弃牌仍可领取，开局时其他所有人都要给。",
            "只剩一人、全场同意比牌或封顶后满 10 轮时结算。并列赢家平分底池，余分按座次分配。仅供好友娱乐记分。",
            "连续 10 分钟无人操作，房间自动解散，已完成的牌局按 1 分 1 金币结算。登录玩家可在「我的 → 最近战绩 → 游戏」查看全桌结算。",
          ],
        },
        {
          label: "局末亮牌",
          paragraphs: [
            "本局结束后，你可以在「本局结果」查看自己的牌，即使一直闷牌或已出局。旁观和候补玩家看不到手牌。",
            "中途一对一比牌只公布胜负。本局结束后，无论输赢，比牌双方都能看到对方的牌，即使后来弃牌或出局也不例外。",
            "最后两人一对一比牌结束本局，双方都向本局所有玩家亮牌。全场比牌时，所有参加最终比牌的人都亮牌。已弃牌或出局的玩家也能看到这些牌。",
            "主动弃牌或超时弃牌都不会向全桌亮牌。如果最后一位对手弃牌，赢家也不会向全桌亮牌。历史战绩不保留手牌。",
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
      ...emptyResult,
      duel: null,
      moreOpen: false,
      voice: { count: 0, speaking: {}, list: [] },
      voiceHint: "",
      voiceGuide: false,
      voicePanel: false,
      busy: false,
      online: false,
      qrImage: "",
      qrLocal: false,
      qrFailed: false,
      draft: { title: "周末好友局", name: "", ...defaultBets, password: "", code: "", joinPassword: "" },
      draftBets: draftBets(defaultBets),
      betRules,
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
      resumeFinal: false,
      host: false,
      rounds: [],
      hand: null,
      final: null,
    },
    onLoad(options) {
      this.audio = new TableAudio();
      this.chat = new TableVoice(this);
      this.link = inviteOptions(options);
      if (!this.link && !options.resume) {
        if (options.themeId) this.selectAtelierTheme(options.themeId);
        if (options.giftId) this.selectAtelierGift(options.giftId);
      }
      this.homeResume = !this.link && /^\d{6}$/.test(options.resume) ? options.resume : "";
      if ((options.invite || options.scene) && !this.link) toast("邀请无效，请向房主重新获取");
      this.seq = 0;
      this.setData({
        "draft.password": randomPassword(), audioSettings: this.audio.settings,
        peekEnabled: this.readPeekPreference(),
        voiceAvailable: !!(wx.createWebAudioContext && wx.connectSocket),
      });
    },
    onShow() {
      if (this.active) return;
      this.active = true;
      this.unbind = bindPageTheme(this);
      this.unbindArt = watchTableArt(this, { chips: "chips" });
      recordRecentTool("threeCard");
      const api = session(this._tplPlacement);
      if (this.api && (this.api.token !== api.token || !this.api.current())) {
        // Restore by code with a full snapshot before subscribing or acting.
        // Never replay an in-flight guest command as a different account.
        if (this.room && this.api.canResumeGuest?.()) this.homeResume = this.room.code;
        this.chat?.leave();
        this.releaseCode();
        this.room = null;
        this.pending = null;
        this.localPassword = "";
        this.setData({
          ...this.resetTableChat(),
          ...this.resetAtelier(),
          ...emptyWait,
          ...emptyConfig, ...emptyMatch, matchBalance:null, matchHeld:0,
          lookFlash: null, lookChecking: false,
          mode: "entry",
          sheet: "",
          ...emptyResult,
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
        resumeFinal: !this.homeResume && !!saved.final,
        "draft.name": this.data.draft.name || api.username,
      });
      this.clock = setInterval(() => this.tick(), 250);
      this.startAtelier();
      if (this.data.matchMode && !this.room && !this.data.matchIntent) this.loadMatchBalance();
      // If the host ended the invitation while we were away, we still need lobby updates.
      if (this.pending?.action === "leave" || this.pending?.action === "configure") this.subscribe();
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
      this.stopAtelier();
      this.stopMatchGuide();
      this.revealMatch();
      cancelTurnReminder(this);
      this.resetPeek();
      this.hideProps();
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
      const sheet = this.data.sheet || this.deferredResult || "";
      this.deferredResult = "";
      this.syncing = false;
      this.dirty = false;
      this.setData({
        sheet: sheet === "look" ? "" : sheet,
        peek: null,
        lookFlash: null,
        waitFlash: null,
        banners: [],
        pendingDuels: {},
        online: false,
        moreOpen: false,
        fx: this.data.hand && this.room?.hand ? boardEffect(this.data.hand, this.room.hand.events) : null,
      });
    },
    onUnload() {
      this.stopAtelier();
      this.stopMatchGuide();
      clearTimeout(this.matchTimer);
      cancelTurnReminder(this);
      this.resetPeek();
      this.hideProps();
      this.broadcasts?.stop();
      this.resetTableChat();
      this.audio?.stop();
      this.chat?.leave();
      this.releaseCode();
    },
    live(seq = this.seq) {
      return this.active && this.seq === seq && this._tplRuntime.live() && (getAccessToken() === this.api.token || this.api.walletPinned?.());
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
    tick(silent = false) {
      const deadline = clockDeadline(this.room);
      if (!this.live() || !this.room || this.room.final) return;
      tickWaitNotice(this);
      this.tickMatch();
      const flash = this.data.lookFlash;
      const now = Date.now() + this.offset;
      if (flash && flash.until <= now) this.setData({ lookFlash: lookFrame(this.data.hand, flash, [], now) });
      if (!this.resuming) this.chat?.guideTick();
      if (!deadline) return;
      const clock = countdown(deadline, Date.now() + this.offset);
      if (this.peekSession && this.data.hand?.mine.acting && clock.left <= 5) this.clearPeek();
      if (clock.left !== this.data.left) {
        if (!this.room.rematch) this.audio?.keepMusicPlaying();
        this.refreshChatScene(clock);
        this.setData(clock);
        this.tickProps();
        updateTurnReminder(this, clock.left, false, silent);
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
      const pending = this.pending;
      const checkingLook = this.data.lookChecking;
      this.syncing = true;
      try {
        const data = await this.api.send({
          action: "sync", code, version: this.room.version,
          ...(this.data.chatReady ? { chatAfter: this.resuming ? 0 : this.data.chatLast } : {}),
        });
        if (this.live(seq) && this.room?.code === code) {
          // An earlier sync can still show our seat after an exit has been submitted.
          if (data.left && this.pending?.action === "leave") return this.clearRoom(code, true);
          if (pending?.action === "leave" && this.pending === pending) this.pending = null;
          this.receive(data);
          if (checkingLook) {
            this.setData({ lookChecking: false });
            if (!this.data.peek) this.clearPeek();
          }
          this.chatHistoryPending = false;
          if (pending?.action === "configure" && this.pending === pending) this.pending = null;
        }
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate(e);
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
      if (needsOpenEntry(action, fields) && !this.canStartGame()) return;
      if (this.data.lookChecking && ["call", "raise", "compare", "look"].includes(action)) return;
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
        ...(this.room?.match && this.room.hand ? { handNo:this.room.hand.number,
          ...(this.room.rematch ? { poll:this.room.rematch.id } : {}) } : {}),
        ...(action === "join" || action === "sync" ? { chatAfter: 0 } : {}),
        ...fields,
      };
      const rematchExit = action === "leave" && command.poll;
      if (action === "create" || action === "join" || action === "configure" || fields.invite || rematchExit) {
        // Reuse the receipt when resuming a request interrupted in the background.
        if (
          this.pending &&
          Object.keys(command).every((k) => k === "requestId" || this.pending[k] === command[k])
        ) {
          command.requestId = this.pending.requestId;
        }
        this.pending = command;
      }
      if (action === "look") this.beginPeek();
      this.setData({ busy: true, error: "" });
      try {
        const data = await this.api.send(command);
        if (!this.live(seq)) return;
        if (data.matchPreview) return this.previewMatch(data,command);
        if (rematchExit && data.left) return this.clearRoom(command.code, true);
        // A guest's seat lookup can itself expire a rematch. Keep the invite
        // so the guest can submit a nickname through the regular join flow.
        if (action === "sync" && command.invite && data.left && !data.kicked) {
          this.pending = null;
          this.setData({ inviteStep: "name", retryInvite: false });
          return;
        }
        if (action === "create") this.localPassword = command.password;
        this.link = null;
        this.pending = null;
        this.receive(data, command);
        // 旧版服务端的 join 不带消息，解除 busy 后立即静默补拉，不等下一次心跳。
        if (action === "join" && this.data.chatReady && !data.messages) {
          this.chatHistoryPending = true;
          this.dirty = true;
        }
        if (action === "create" || action === "join" || fields.invite) this.subscribe();
        return true;
      } catch (e) {
        if (!this.live(seq)) return;
        if (this.themedRoomError(e, command)) return;
        if (gateError(e)) return this.retryTemplate(e);
        if (this.matchError(e,command)) return;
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
        // A lost look receipt may mean the server has already changed our price.
        if (e.isNetworkError && action === "look") this.setData({ lookChecking: true });
        this.setData({ error: errorText(e), retryInvite: !!this.pending?.invite });
        if (this.room || command.pointsMatch) {
          toast(errorText(e));
          this.dirty = true;
        } else if (e.code === "score_not_found" && command.code === this.data.resumeCode) this.clearRoom();
      } finally {
        if (this.live(seq)) {
          if (action === "look" && !this.data.peek && !this.data.lookChecking) this.clearPeek();
          this.setData({ busy: false });
          this.flush();
        }
      }
    },
    receive(room, command) {
      if (this.room?.code === room.code && room.version < this.room.version) return;
      if (this.finishMatch(room)) return;
      // A sync can arrive before the save response or recover a lost response.
      if (!command && this.pending?.action === "configure" && room.passwordVersion === this.pending.requestId) {
        command = this.pending;
      }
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
      if (resuming) this.resetPeek();
      const unchanged = old && room.code === old.code && room.version === old.version;
      const snapshot = unchanged ? old : room;
      if (snapshot.final || (!snapshot.hand && old?.hand)) this.audio?.stop();
      this.chat?.observe(snapshot, room.voiceCount);
      if (!snapshot.final) {
        if (resuming || old?.code !== snapshot.code || (!snapshot.hand && old?.hand)) this.audio?.preload();
        if (snapshot.hand?.turn >= 0) this.audio?.startMusic(snapshot.code + ":" + snapshot.hand.number);
      }
      if (unchanged) {
        const pulse = this.data.error ? { error: "" } : {};
        if (resuming) this.readAtelier(true);
        this.observeTableChat(snapshot, room.messages, pulse, resuming);
        if (Object.keys(pulse).length) this.setData(pulse);
        this.tick(resuming);
        return;
      }
      this.room = room;
      const prev = old?.hand,
        h = room.hand;
      const patch = project(room);
      this.applyMatch(room,patch);
      patch.memberList = battleRoster(room, patch);
      const first = !old || old.code !== room.code;
      const waitOnly = !first && room.waitBase > 0 && old.version >= room.waitBase;
      const wait = patch.wait;
      if (!wait.queued || wait.invitedMe) patch.waitExit = false;
      if (!first && old.viewer) {
        if (!wait.viewer) {
          if (h && !this.data.wait.nextSeat) toast(this.data.wait.returning ? "已入座，保留原有战绩" : "已入座，从第 " + h.number + " 局开始计分");
        } else if (this.data.wait.queued && !wait.nextSeat && !wait.open) toast("牌桌已满，本次候补结束");
        else if (wait.queued && command?.action === "waitReply" && !command.yes) toast("已跳过本局，继续候补");
        else if (wait.queued && h && prev && h.number !== prev.number) {
          const expired = this.data.wait.invitedMe && old.rematch?.deadline <= room.now;
          toast(expired ? "邀请已超时，继续候补" : "本局未入座，已保留候补");
        }
      }
      if (first || room.final || !!old.hand !== !!room.hand || old.title !== room.title) saveRecentBattleRoom(room);
      const inviteChanged = first || lobbyInvite(old) !== lobbyInvite(room);
      if (inviteChanged) {
        this.releaseCode();
        Object.assign(patch, { canInvite: !!lobbyInvite(room), qrImage: "", qrLocal: false, qrFailed: false });
      }
      const passwordKey = this.api.storage + "." + room.code;
      if (room.final) wx.setStorageSync(this.api.storage, { code: room.code, final: true, tracked: true });
      if (first || old.passwordVersion !== room.passwordVersion) {
        const saved = wx.getStorageSync(this.api.storage) || {};
        const revision = room.passwordVersion || 0;
        const changed = command?.action === "configure" && command.requestId === revision;
        const password = patch.host && !room.final
          ? (changed ? command.password : "") || (!revision && this.localPassword) || getHostRoomPassword(passwordKey, revision) ||
            (!revision && saved.code === room.code ? saved.password : "")
          : "";
        if (password) saveHostRoomPassword(passwordKey, password, revision);
        this.localPassword = "";
        patch.password = password;
      }
      if (first) {
        patch.failedAvatars = {};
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
      const resetBroadcasts = first || newHand || (!h && prev) || room.final;
      if (resetBroadcasts || (h?.turn === -1 && prev?.turn !== -1)) {
        Object.assign(patch, emptyResult);
        if (!first && !room.final && !wait.viewer && !old.viewer && prev?.turn === -1 &&
            this.data.hand?.mine.id === patch.self.id) {
          if (h?.turn >= 0 && prev.number + 1 === h.number) {
            patch.previousHand = previousResult(this.data.hand);
          } else if (!h && old.rematch && sheet === "result") {
            patch.previousHand = interruptedResult(this.data.hand, room.members);
            if (patch.previousHand) patch.resultPanel = this.data.resultPanel;
          }
        }
      }
      const celebrate = !this.data.motionClass && h?.turn === -1 && shouldCelebrate();
      const recent = (n) => !resuming || (n.at && room.now - n.at < n.duration);
      // 后台错过开牌时直接恢复本局结果，避免只回放同一时间戳下的部分开牌帧。
      let notices = !first && h && !room.final && !(resuming && patch.hand.autoShow)
        ? announcements(patch.hand, h.events, newHand ? 0 : prev.events.length, celebrate).filter(recent)
        : [];
      const looks = notices.filter(n => n.kind === "look" && !resuming && (!n.at || room.now - n.at < n.duration));
      notices = notices.filter(n => n.kind !== "look");
      const priorFlash = resetBroadcasts || resuming ? null : this.data.lookFlash;
      patch.lookFlash = lookFrame(patch.hand, priorFlash, looks, room.now);
      if (looks.length && patch.lookFlash && !priorFlash && !notices.length && !this.broadcasts?.current) {
        this.audio?.notice(looks[0], patch.hand);
      }
      const changedTurn = h && (newHand || prev.turn !== h.turn || prev.round !== h.round);
      // A second device can look at the cards without advancing the turn.
      const priceChanged = this.data.hand?.mine.seen !== patch.hand?.mine.seen;
      if ((sheet === "raise" && priceChanged) || (sheet === "look" && !patch.hand?.warnLook && !patch.hand?.lookLow)) sheet = "";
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
      if (patch.previousHand?.interrupted) sheet = "previous";
      if (h?.vote && !wait.viewer && (newHand || prev?.vote?.id !== h.vote.id)) sheet = "poll";
      // 仅在同一回合保留本地选择。旧版已扣分的回合重连后直接恢复选人。
      const choice = changedTurn || priceChanged ? null : this.data.duel;
      patch.duel = patch.hand?.canCompare && (choice || h.choosing)
        ? duelChoice(patch.hand, choice?.id) : null;
      if (sheet === "propose" && !patch.hand?.canVote) sheet = "";
      if (newHand) this.audio?.clearActions();
      updateTurnReminder(this, patch.left, changedTurn, resuming);
      if (resetBroadcasts || room.rematch) this.deferredResult = "";
      if (!room.final && !wait.viewer && h?.turn === -1 && (newHand || prev?.turn !== -1)) {
        // Let all clients see the verdict and the pot travel before the sheet.
        const pending = notices.some((item) => item.duel || item.kind === "pot" || item.kind === "bonus");
        this.deferredResult = !room.rematch && pending ? "result" : "";
        if (!this.deferredResult) sheet = "result";
      }
      if (room.rematch && !room.final) {
        const { canReply, declined, id } = patch.hand.poll;
        const invited = first || old.rematch?.id !== id;
        if (wait.viewer) {
          // 候补只收到入座邀请，不展示原桌玩家的结算。
          if (invited && canReply) sheet = "poll";
          else if (sheet === "poll" && (!wait.invitedMe || (this.data.hand.poll.canReply && !canReply))) sheet = "";
        } else if (invited) {
          // 原桌玩家在同一个结果页回应。收到同意回执时保留正在查看的内容，手动关闭后也不抢回焦点。
          if (canReply || patch.host || declined) sheet = "result";
          else if (first) sheet = "";
        }
      }
      if (sheet === "waitPick") {
        const selected = wait.people.filter(p => this.data.picked[p.id]);
        if (selected.length > wait.open) {
          selected.length = 0;
          toast("空位有变化，请重新选择");
        }
        patch.picked = selected.reduce((picked, p) => { picked[p.id] = true; return picked; }, {});
        patch.pickedCount = selected.length;
        if (!wait.people.length) sheet = "result";
      }
      // A scheduled removal releases the table immediately after the ledger
      // is written. Still show the completed hand to the remaining players.
      if (!first && !wait.viewer && prev?.turn >= 0 && !h && !room.final && room.records.length > old.records.length) {
        const last = room.records[room.records.length - 1];
        patch.detail = { ...roundDetail(last), events: last.events };
        patch.roundBack = "scores";
        if (last.number === prev.number && !this.data.motionClass && shouldCelebrate()) {
          // 移出玩家后座次会变，沿用刚结束那局的座位。历史记录不含手牌。
          const ended = {
            ...this.data.hand, ended: true, players: patch.detail.players, result: patch.detail, winners: last.winners,
          };
          notices = announcements(ended, last.events, prev.events.length).filter(n => n.flare && recent(n));
        }
        if (notices.length) this.deferredResult = "detail";
        sheet = notices.length ? "" : "detail";
      }
      sheet = this.syncRoomConfig(room, old, patch, sheet, command);
      if (sheet !== "roomMembers") patch.memberChoice = null;
      patch.sheet = sheet;
      if (sheet !== "result" || !patch.hand?.rematch || !patch.hand.poll.canReply || patch.hand.poll.id !== this.data.exitPoll) {
        patch.exitPoll = 0;
      }
      if (first || (!h && prev) || sheet || (changedTurn && h.turn < 0)) {
        patch.voicePanel = false;
        if (this.data.chatOpen || this.data.chatQuickOpen || this.data.chatRecipient) Object.assign(patch, chatClosed);
      } else if (changedTurn && h.turn === room.me) {
        patch.voicePanel = false;
      }
      this.syncPeek(patch, command);
      this.observeTableChat(room, room.messages, patch, resuming);
      if (first || !h || changedTurn || sheet) patch.moreOpen = false;
      if (room.final) {
        this.disconnect();
        patch.confetti = this.data.confetti + 1;
      }
      if (resetBroadcasts) {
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
      } else if (h && !this.broadcasts?.current) {
        patch.fx = boardEffect(patch.hand, h.events);
        if (patch.hand.ended) this.audio?.endMusic();
      }
      syncWaitNotice(this, patch, old, resuming);
      this.observeAtelier(room, old, command, patch, resuming);
      const restorePreview = this.data.qrLocal && this.data.sheet && !sheet && !inviteChanged;
      const layoutChanged = patch.mode !== this.data.mode || patch.count !== this.data.count || !!patch.duel !== !!this.data.duel;
      this.renderTable(patch, restorePreview);
      if (layoutChanged) this.updateProps();
      if (inviteChanged && lobbyInvite(room)) this.loadInviteCode();
    },
    renderTable(patch, restorePreview) {
      const item = patch.banners?.[0];
      if (!item?.flare && !restorePreview) return this.setData(patch);
      this.setData(patch, () => {
        if (item?.flare) this.broadcasts.bonusRendered(item);
        if (restorePreview) this.drawLocalCode();
      });
    },
    showNotice(item, initial) {
      const hand = initial ? initial.hand : this.data.hand;
      const update = {
        banners: item ? [item] : [],
        fx: hand ? boardEffect(hand, this.room.hand.events, item, !!this.data.motionClass) : null,
      };
      this.audio?.notice(item, hand, update.fx);
      if (!item && hand?.ended) this.audio?.endMusic();
      if (
        (item?.kind === "challenge" && item.target === hand.mine.i) ||
        (item?.kind === "pot" && hand.winners.includes(hand.mine.i)) ||
        (item?.kind === "bonus" && item.seat === hand?.mine.i)
      ) haptics.tapMedium();
      if (item?.foldSeat >= 0) {
        update.pendingDuels = { ...(initial?.pendingDuels || this.data.pendingDuels) };
        delete update.pendingDuels[item.foldSeat];
      }
      if (item?.flare) Object.assign(update, chatClosed, { moreOpen: false, voicePanel: false });
      if (!item && this.deferredResult) {
        if (!this.data.sheet) Object.assign(update, chatClosed, { sheet: this.deferredResult, moreOpen: false, voicePanel: false });
        this.deferredResult = "";
      }
      // The first frame must land in the same setData as the new snapshot.
      if (initial) Object.assign(initial, update);
      else this.renderTable(update);
    },
    onBonusEnd(e) {
      // 只等整层淡出，忽略翻牌、落筹等子动画。
      if (e.detail.animationName === "bonus-show") this.skipBonus(e);
    },
    skipBonus(e) {
      const current = this.data.banners[0];
      if (current?.flare && current.key === dataset(e).key) this.broadcasts?.skip();
    },
    clearRoom(code = this.room?.code || this.data.resumeCode, returnHome = false, { showResult = false } = {}) {
      this.hideProps();
      this.stopMatchGuide();
      cancelTurnReminder(this);
      this.resetPeek();
      clearRecentScoreRoom(code);
      this.audio?.stop();
      this.chat?.leave();
      this.releaseCode();
      this.seq++;
      this.syncing = false;
      this.dirty = false;
      this.broadcasts?.stop();
      this.deferredResult = "";
      this.disconnect();
      this.room = null;
      this.localPassword = "";
      this.pending = null;
      this.link = null;
      if (wx.getStorageSync(this.api.storage)?.code === code) wx.setStorageSync(this.api.storage, {});
      const reset = () => this.setData({
        ...emptyMatch, matchStanding:null, matchRules:false,
        ...this.resetAtelier(),
        ...this.resetTableChat(),
        ...emptyWait,
        ...emptyConfig,
        peek: null,
        lookFlash: null, lookChecking: false,
        memberList: null, memberChoice: null, members: [], self: null, totals: [],
        mode: "entry",
        sheet: "",
        ...emptyResult,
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
      if (!returnHome) {
        reset();
        if (!showResult) this.finishGameSession();
        return;
      }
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
        const data = await this.api.send({ action: "sync", code: this.data.resumeCode, chatAfter: 0 });
        if (this.live(seq)) {
          this.receive(data);
          this.subscribe();
        }
      } catch (e) {
        if (!this.live(seq)) return;
        if (gateError(e)) return this.retryTemplate(e);
        if (e.code === "score_action_forbidden" || e.code === "score_not_found") this.clearRoom();
        toast(errorText(e));
      } finally {
        if (this.live(seq)) this.setData({ busy: false });
      }
    },
    openAuth() {
      if (!this.data.busy) navigateTo(wx, { url: "/pages/auth/index" });
    },
    setCreateField(field, value) {
      const patch = { ["draft." + field]: value, error: "" };
      if (field === "cap") patch.customCap = !this.data.capOptions.includes(value);
      if (field === "cap" || field === "betRule") patch.draftBets = draftBets({ ...this.data.draft, [field]: value });
      this.setData(patch);
    },
    edit(e) {
      if (this.data.busy) return;
      this.setCreateField(dataset(e).key, e.detail.value);
    },
    chooseLimit(e) {
      if (this.data.busy) return;
      this.setCreateField("limit", Number(dataset(e).n));
    },
    chooseBetRule(e) {
      const { rule } = dataset(e);
      if (!this.data.busy && betRules.some(item => item.id === rule)) this.setCreateField("betRule", rule);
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
    },
    create() {
      if (this.data.atDraft?.id && this.data.atAccess === "visible" && !this.data.matchMode && !this.api.token) return this.openAuth();
      const { name, title, limit, betRule, cap, password } = this.data.draft;
      if (!title.trim() || ((!this.data.matchMode || this.api.token) && !validName(name))) return toast("请填写房间名和昵称");
      if (!/^\d{4,6}$/.test(password)) return toast("密码为 4～6 位数字");
      if (!Number.isInteger(+cap) || cap < 2 || cap > 999) return toast("封顶为 2～999 的整数");
      return this.createGame({
        name: name.trim(),
        title,
        limit,
        betRule,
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
      const watching = r?.me === 0 && !r.match && r.hand?.number && r.members.length + (r.nextSeats?.length || 0) < r.limit && !r.final;
      const invite = watching ? r.invite : lobbyInvite(r);
      return {
        title: "来【你的功能盒】玩炸金花，" +
          (invite ? (r.match ? "点击加入积分赛「" : watching ? "点击候补下一局「" : "点击免密加入「") + r.title + "」" : "约上好友在线对战、自动记分"),
        path: invite
          ? invitePath(invite, this._tplPlacement)
          : "/packages/three-card/table/index?from=" + this._tplPlacement,
        imageUrl: this.data.art.share || assetUrl("three-card/share.png"),
      };
    },
    goHome() {
      if (!this.data.busy) wx.reLaunch({ url: "/pages/index/index" });
    },
    startRoom() {
      if (this.data.host && this.data.canStart && this.data.atAccess === "visible" && this.data.atDraft?.id &&
          !this.data.match && !this.data.rounds.length) return this.beginThemedRoom();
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
      if (!this.room || !this.data.canRename || this.data.busy) return;
      const { seq, room } = this;
      wx.showModal({
        title: "修改昵称",
        editable: true,
        content: this.data.self.name,
        success: (res) => {
          if (!res.confirm || !this.live(seq) || !this.data.canRename || this.room?.code !== room.code ||
              this.room.records.length !== room.records.length) return;
          if (!validName(res.content || "")) return toast("请填写 1～32 个字符的昵称");
          return this.send("rename", { name: res.content.trim() });
        },
      });
    },
    noop() {},
    toggleMore() {
      if (this.data.mode === "table" && !this.data.sheet) {
        this.tapTable();
        this.setData({ moreOpen: !this.data.moreOpen, chatQuickOpen: false, waitFlash: null });
      }
    },
    toggleRule(e) {
      const index = Number(dataset(e).index);
      if (this.data.sheet !== "rules" || !this.data.rules[index]) return;
      this.setData({ expandedRule: this.data.expandedRule === index ? -1 : index });
    },
    dismiss() {
      if (this.data.sheet === "atelier") {
        if (this.data.atPending && this.data.atTab === "confirm") return;
        this.setData(this.clearAtelierPanel());
      }
      const clearReview = this.data.previousHand?.interrupted ? emptyResult : {};
      this.setData({ ...clearReview, sheet: "" }, () => this.drawLocalCode());
    },
    open(e) {
      if (this.propInterrupted) return;
      const { hand, wait, previousHand } = this.data;
      const sheet = dataset(e).sheet;
      if (sheet === "scores" && this.data.match) return this.showMatchScore();
      if (sheet === "rate" && this.data.match) return this.confirmMatchSettlement();
      if (sheet === "result" && (!hand?.ended || wait.viewer)) return;
      if (sheet === "previous" && (!previousHand || !hand || hand.ended || hand.vote || wait.viewer)) return;
      if (sheet === "poll" && !hand?.vote && !wait?.invitedMe) return;
      if (sheet === "roomMembers") return this.openMemberPanel();
      if (sheet === "propose" && (!this.data.hand?.canVote || !this.canChooseOpponent())) return;
      if (sheet === "rate" && !this.data.host) return;
      this.deferredResult = "";
      if (sheet === "rate") {
        this.rateVersion = this.room.version;
        this.updateRate("1");
      }
      if (sheet === "raise") {
        const { hand, busy } = this.data;
        if (busy || !canBet(hand) || !hand.raises.length) return;
        this.tapTable();
        // Keep the quick choices compact. The native picker exposes every legal tier.
        const choices = hand.raises;
        const raiseButtons = choices.length > 12 ? [...choices.slice(0, 11), hand.max] : choices;
        return this.setData({ sheet, raiseButtons, ...raiseSelection(hand, choices[0]), customPrice: "" });
      }
      if (this.data.mode === "table") this.tapTable();
      const update = { sheet, moreOpen: false, chatQuickOpen: false, waitFlash: null };
      if (sheet === "rules") {
        update.expandedRule = dataset(e).cap ? this.data.rules.findIndex(rule => rule.betting) : 0;
        update.activeRule = ruleFor((this.room || this.data.draft).betRule);
      }
      if (sheet === "scores") update.scoreTab = "players";
      this.setData(update);
    },
    readyNext() {
      const { wait, hand, self, busy } = this.data;
      if (busy || !wait?.nextSeat || !hand) return;
      return this.send("readyNext", { handNo: hand.number, yes: !self.ready });
    },
    async joinWait() {
      const { wait } = this.data;
      if (!wait?.viewer || wait.nextSeat || wait.queued || !wait.open || wait.pending) return;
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
    memberListVisible() {
      return readWaitNotice(this);
    },
    openWaiting() {
      const { host, hand, wait, busy } = this.data;
      if (!host || busy || !hand?.ended || wait.pending || !wait.open || !wait.people.length) return;
      this.setData({ ...readWaitNotice(this), sheet: "waitPick", picked: {}, pickedCount: 0, moreOpen: false, memberChoice: null });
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
      if (!original && (!ids.length || ids.length > wait.open)) return;
      if (original && pickedCount && !await confirm("原桌续局？", "本次不邀请候补好友，已准备的回房玩家会一起开局。", "原桌续局")) return;
      if (this.data.sheet === "waitPick" && this.data.hand?.number === hand.number) return this.send("rematch", { ids });
    },
    requestLook(e, confirm = false) {
      const { hand, sheet, duel, busy, left, fx, lookChecking } = this.data;
      if (!hand?.canLook || duel || busy || lookChecking || !left || fx?.kind === "deal" ||
          this.resuming || this.propInterrupted || Number(dataset(e).handNo) !== hand.number) return;
      if (confirm) {
        if (sheet !== "look" || !(hand.warnLook || hand.lookLow)) return;
        this.dismiss();
      } else {
        if (sheet) return;
        if (hand.warnLook || hand.lookLow) {
          this.tapTable();
          return this.setData({ sheet: "look", moreOpen: false, chatQuickOpen: false });
        }
      }
      return this.send("look", { handNo: hand.number });
    },
    confirmLook(e) {
      return this.requestLook(e, true);
    },
    applyPropBalance(balance) {
      const { hand, matchLeft } = this.data;
      const room = this.room;
      if (!room?.match || !hand || hand.ended || balance >= matchLeft[room.matchId]) return;
      const controls = betControls(room, hand.mine, hand.targets, balance);
      const patch = { hand: { ...hand, ...controls }, matchLeft: { ...matchLeft, [room.matchId]: balance } };
      if (!controls.canCompare) patch.duel = null;
      if (this.data.sheet === "raise" && !validRaise(patch.hand, this.data.price)) patch.sheet = "";
      this.setData(patch);
    },
    action(e) {
      if (this.propInterrupted) return;
      const { action } = dataset(e);
      if (action === "look") return this.requestLook(e);
      if (this.data.match && action === "rematch" && !this.data.canSettle) return;
      if (action === "rematch" && this.data.wait?.open && this.data.wait.people.length) return this.openWaiting();
      if (action === "ready") {
        if (this.data.configNotice?.unread) return this.viewRoomConfig();
        return this.send(action, { yes: !this.data.self.ready });
      }
      if (action === "propose" && (this.data.sheet !== "propose" || !this.data.hand?.canVote || !this.canChooseOpponent())) return;
      if (action === "call" && (!canBet(this.data.hand) || this.data.hand.shortBy)) return;
      return this.send(action);
    },
    danger(e) {
      if (this.propInterrupted) return;
      return this.confirmExit(dataset(e).action);
    },
    canFold() {
      const { hand, busy, left } = this.data;
      return !busy && canBet(hand) && left > 0 && Date.now() + this.offset < (this.room?.hand?.deadline || 0);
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
      const { busy, sheet, hand } = this.data;
      if (busy || sheet !== "raise" || !canBet(hand)) return;
      const price = e.type === "change" ? hand.raises[Number(e.detail.value)] : Number(dataset(e).n);
      this.tapTable();
      this.setData({ ...raiseSelection(hand, price), customPrice: "" });
    },
    customRaise(e) {
      if (this.data.sheet !== "raise" || this.data.hand?.tiered) return;
      const customPrice = e.detail.value;
      const price = Number(customPrice);
      this.setData({ customPrice, price: validRaise(this.data.hand, price) ? price : 0 });
    },
    confirmRaise() {
      if (this.propInterrupted) return;
      const { sheet, hand, price } = this.data;
      if (sheet !== "raise" || !canBet(hand) || !validRaise(hand, price)) return;
      return this.send("raise", { price });
    },
    canChooseOpponent() {
      const { hand, busy, left } = this.data;
      return !busy && hand?.canCompare && left > 0 && Date.now() + this.offset < (this.room?.hand?.deadline || 0);
    },
    selectOpponent(e) {
      if (this.propInterrupted) return;
      const { hand, sheet, moreOpen, chatOpen, voicePanel } = this.data;
      if (sheet || moreOpen || chatOpen || voicePanel || !this.canChooseOpponent()) return;
      const { n } = dataset(e);
      const player = hand.targets.find(p => p.i === Number(n));
      if (n !== undefined && !player) return;
      this.tapTable();
      this.setData({ duel: duelChoice(hand, player?.id), chatQuickOpen: false });
      this.updateProps();
    },
    cancelCompare() {
      if (!this.data.duel || !this.canChooseOpponent()) return;
      if (this.data.hand.choosing) return this.confirmExit("cancelDuel");
      this.tapTable();
      this.setData({ duel: null });
      this.updateProps();
    },
    compare() {
      if (this.propInterrupted) return;
      const { duel, hand, sheet } = this.data;
      if (!duel || sheet || !this.canChooseOpponent()) return;
      if (!hand.targets.some(p => p.i === duel.target && p.id === duel.id)) return;
      return this.send("compare", { target: duel.target });
    },
    respond(e) {
      const { hand, sheet, busy, exitPoll } = this.data;
      if (busy || exitPoll || !hand?.poll?.canReply) return;
      if (sheet !== (hand.rematch && !this.data.wait.viewer ? "result" : "poll")) return;
      const { poll, reply } = dataset(e);
      if (poll != null && Number(poll) !== hand.poll.id) return;
      if (hand.vote && (!this.data.left || !this.room?.hand || Date.now() + this.offset >= this.room.hand.deadline)) return;
      if (hand.rematch && this.rematchExpired()) return;
      const yes = reply === "yes";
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
      if (host || busy || !exitPoll || sheet !== "result" || !hand?.rematch ||
          !hand.poll.canReply || hand.poll.id !== exitPoll || this.rematchExpired()) return;
      if (this.data.match) return this.send("respond", { poll:exitPoll, yes:false });
      return this.send("leave", { poll: exitPoll });
    },
    toggleResult(e) {
      const { sheet, resultPanel, exitPoll } = this.data;
      if (exitPoll || (sheet !== "result" && sheet !== "previous")) return;
      const { panel } = dataset(e);
      const update = { resultPanel: resultPanel === panel ? "" : panel };
      if (update.resultPanel === "scores") update.scoreTab = "players";
      this.setData(update);
    },
    scoreTab(e) {
      this.setData({ scoreTab: dataset(e).tab });
    },
    player(e) {
      const id = Number(dataset(e).id);
      const person = this.data.totals.find((p) => p.id === id);
      const records = this.room?.records || this.matchRecords;
      if (!person || !records) return;
      const details = records
        .map((h) => {
          const item = h.players.find((p) => p.id === id);
          return item ? { ...score(item), number: h.number } : null;
        })
        .filter(Boolean)
        .reverse();
      this.setData({ sheet: "person", personBack: this.data.sheet, person, details });
    },
    detail(e) {
      const hand = (this.room?.records || this.matchRecords)?.find((h) => h.number === Number(dataset(e).n));
      if (!hand) return;
      const detail = roundDetail(hand);
      const self = this.data.self || this.data.matchResult?.mine;
      if (hand.players.some((p) => p.id === self?.id)) detail.events = hand.events;
      this.setData({ sheet: "detail", roundBack: this.data.sheet, detail });
    },
    goBack() {
      this.setData({ sheet: this.data.sheet === "detail" ? this.data.roundBack : this.data.personBack || "scores" });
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
    ...posterMethods,
  }),
);
