const { roomView, detailFor, historyView, betFields, faceCards, timerFields, turnClock, turnFields } = require("./view");
const { matchResult } = require("../shared/match-result");
const { lobbyInvite } = require("../shared/table-tools");
const { clearRecentScoreRoom } = require("../../../utils/score-session");
const Props = require("../../../utils/table-props");
const { toast } = require("./session");
const { rateDraft, sameRates } = require("./multipliers");
const { describe, summaryFor } = require("./comparison");
const strength = ["", "nine", "mixed", "small", "big", "boom"];
// 仅为已公开的大牌选择特效主角。与服务端同档比较一致，输赢仍只读结算结果。
function rank(row) {
  const tier = strength.indexOf(row.fx);
  if (tier <= 0) return 0;
  const { courts, highWithSuit } = describe(row.cards);
  return tier * 1000 + courts * 100 + highWithSuit;
}
const strongestFirst = (a, b) => rank(b) - rank(a);
const sameHand = (a, b) =>
  !!a && !!b && a.number === b.number && a.sangong.startVersion === b.sangong.startVersion;
const entryPatch = {
  sheet: "",
  moreOpen: false,
  voicePanel: false,
  matchRules: false,
  matchIntent: null,
  matchStanding: null,
  matchLedgerOpen: false,
  inviteStep: "",
  error: "",
  breakdown: false,
  editingField: "",
  memberChoice: null,
  exitPoll: 0,
};

const playMethods = {
  // 三公是同时行动。不能把庄家当成炸金花中唯一正在操作的人。
  updateProps(game) {
    const r = game || this.room;
    const stage = Props.stage(this);
    this.pendingProps = !stage && r ? { g: r } : null;
    if (!stage || !this.active) return;
    const d = this.data;
    const turn = r?.hand?.players[r.me] && turnFields(r, this.now(), this.playingDeal);
    const blocked =
      !r ||
      !!(
        r.final ||
        r.me < 0 ||
        r.match?.done ||
        r.rematch ||
        turn?.done ||
        d.showcase ||
        d.compare ||
        d.matchLedgerOpen ||
        d.matchStanding ||
        d.matchRules ||
        this.finishing ||
        d.voicePanel
      );
    // 同一局从押注进入发牌时保留互动面板，发完牌才开始亮牌提醒。
    const mine = !blocked && !!(turn?.needsBet || turn?.canReveal);
    stage.sync(this, r, false, {
      blocked, mine, peeking: !!this.peekSession,
      ...(mine && turnClock(r)),
      danger: turn?.needsBet ? "超时自动押 1 分" : "超时自动亮牌",
    });
    if (this.peekSession?.pending) {
      stage.events(this.peekSession.pending, this.now());
      this.peekSession.pending = null;
    }
  },
  cancelAnimations() {
    this.resetPeek();
    this.clearCompare();
    if (this.data.dealerFlight) this.setData({ dealerFlight: "" });
    clearTimeout(this.revealTimer);
    this.stopEffects();
    this.audio?.cancelCues();
    this.playingDeal = this.finishing = false;
    this.revealIds = new Set();
    this.revealLeader = null;
  },
  receive(r, cmd) {
    const prev = this.room;
    if (this.finishing || (prev && (r.code !== prev.code || r.version < prev.version))) return;
    if (r.left) {
      this.clearRoom();
      return;
    }
    this.offset = r.now - Date.now();
    this.lastSync = Date.now();
    if (r.match?.done || (r.match && r.me < 0 && r.match.players[r.matchId]?.exit))
      return this.endMatch(r, cmd);
    if (!r.members) {
      if (!prev) return;
      this.chat.observe(prev, r.voiceCount || 0);
      if (r.messages?.length) {
        const fields = {};
        this.observeTableChat(prev, r.messages, fields);
        this.setData(fields);
      }
      return;
    }
    const h = r.hand,
      old = prev?.hand,
      same = sameHand(h, old);
    const resume = this.resuming || (!prev && cmd?.action === "sync");
    const pollChanged = prev?.rematch?.id !== r.rematch?.id;
    const changed = !prev || (!same && !!(h || old)) || pollChanged || !!r.final || resume;
    if (changed) this.cancelAnimations();
    const patch = roomView(r, r.now, this.playingDeal);
    const entering = changed || patch.mode !== this.data.mode;
    const keepPrivate = !entering && patch.canReveal;
    patch.peeked = keepPrivate && this.data.peeked;
    patch.peekLoading = keepPrivate && this.data.peekLoading;
    patch.revealFlip =
      !!patch.mine?.seen && !patch.done && !entering &&
      (this.data.mine?.seen ? !!this.data.revealFlip : !this.data.peeked);
    if (patch.peeked) patch.mine = { ...patch.mine, cards: this.data.mine.cards };
    else {
      this.resetPeek();
      patch.peek = null;
      patch.privateKind = "";
    }
    const newDeal = patch.dealing && !this.playingDeal;
    const ended = patch.done && (!same || old.sangong.phase !== "done");
    const newBet = patch.needsBet && (entering || !this.data.needsBet);
    patch.summary = patch.done ? summaryFor(patch) : null;
    if (entering || newDeal || ended || (cmd && !["bet", "reveal"].includes(cmd.action))) {
      Object.assign(patch, entryPatch);
      if (this.data.chatOpen) this.dismissTableChat();
      if (this.data.chatQuickOpen) patch.chatQuickOpen = false;
    }
    if (this.data.sheet === "record" && patch.sheet == null) delete patch.detail;
    const staleConfig =
      this.editingConfig &&
      cmd?.action !== "configure" &&
      !entering &&
      this.editingConfig.version !== r.version;
    if (
      (patch.mode === "lobby" &&
        (!this.editingConfig || entering || staleConfig || cmd?.action === "configure")) ||
      patch.mode === "table"
    ) {
      Object.assign(
        patch,
        this.configPatch({
          title: r.title,
          cap: r.cap,
          bank: r.sangong.bank,
          limit: r.limit,
          timed: r.sangong.timed,
          ...rateDraft(h?.sangong || r.sangong),
        }),
      );
      this.editingConfig = null;
    }
    if (this.data.sheet === "config" && staleConfig) {
      Object.assign(patch, { sheet: "", editingField: "", roomEditor: null });
      toast("房间已变化，请重新修改配置");
    }
    if (
      prev &&
      !patch.host &&
      !h &&
      !r.final &&
      (prev.cap !== r.cap ||
        prev.sangong.bank !== r.sangong.bank ||
        prev.sangong.timed !== r.sangong.timed ||
        !sameRates(rateDraft(prev.sangong), rateDraft(r.sangong)))
    ) {
      toast("房主已修改配置，请重新准备");
    }
    if (newBet)
      Object.assign(patch, betFields(patch.maxBet === 1 ? "1" : "", patch.maxBet), {
        sheet: "bet",
        customBet: false,
      });
    if (!patch.needsBet && this.data.sheet === "bet") patch.sheet = "";
    if (r.rematch && (entering || cmd?.action === "respond"))
      patch.sheet = "result";
    if (patch.sheet) patch.sheetTitle = this.titleFor(patch.sheet, patch.round);
    this.syncStakes(patch, entering, newDeal ? h.sangong.revealAt - r.now : 0);
    if (newDeal) this.playingDeal = true;
    this.applyMatch(r, patch);
    this.remember(r, patch);
    this.room = r;
    this.resuming = false;
    this.scheduleShowdown();
    if (entering && !h) this.audio?.clearActions();
    if (r.final) {
      this.disconnect();
      this.chat.leave();
      this.hideProps();
      Object.assign(patch, this.resetTableChat(), {
        confetti: patch.final.personal?.champion ? Date.now() : 0,
      });
    } else {
      if (h)
        r.pulse = {
          myTurn: patch.needsBet || patch.canReveal,
          ended: patch.done,
          lobby: false,
          unit: "局",
          statusText: patch.turnText,
          vote: !!r.rematch,
          number: h.number,
        };
      this.chat.observe(r, r.voiceCount || 0);
      this.observeTableChat(r, r.messages, patch, resume);
    }
    if (!resume && same && !r.rematch) this.queueReveals(old, patch, cmd);
    if (ended && !entering && !r.rematch && !this.data.showcase && !this.revealIds.size) {
      this.compareHands(patch);
      if (!patch.compare && patch.mine.net > 0) this.audio?.effect?.("win", 0, 0.38);
    }
    this.audio?.observe?.(r, prev, patch, resume);
    this.setData(patch, () => {
      if (!this.live() || this.room?.code !== r.code) return;
      if (this.data.peekLoading && this.room.hand?.players[this.room.me].cards?.length === 3)
        this.showPrivate();
      if (lobbyInvite(this.room) && !this.data.qrImage && !this.data.qrLocal) this.loadInviteCode();
      if (newDeal && sameHand(this.room.hand, h) && this.playingDeal) {
        const lag = this.now() - h.sangong.dealAt;
        const timing = this.playDeal(
          {
            count: patch.count,
            windowMs: h.sangong.revealAt - h.sangong.dealAt,
            dealer: h.starter,
            me: r.me,
            quiet: !this.data.motion,
            name: h.starter === r.me ? "我" : patch.members[h.starter].name,
            lag,
            lead: Math.max(0, (this._sgLandingUntil || 0) - Date.now()),
          },
          () => {
            this.playingDeal = false;
            this.finishDeal();
          },
        );
        this.audio?.notice({ kind: "deal" }, h, timing);
      } else if (
        h &&
        sameHand(this.room.hand, h) &&
        !this.playingDeal &&
        !this._sgBoxes &&
        (entering || patch.stakes?.length)
      ) {
        this.measureStakes();
      }
      this.updateProps();
      this.flushReveals();
    });
    if (!prev && !r.final) this.subscribe();
  },
  showPrivate() {
    const cards = this.room?.hand?.players[this.room.me].cards;
    if (!this.canShowHand() || this.data.peeked || cards?.length !== 3) return;
    const faces = faceCards(cards);
    this.audio?.effect?.("flip", 0, 0.36);
    this.setData({
      ...this.beginPeek(),
      peeked: true,
      peekLoading: false,
      privateKind: describe(faces).kind,
      mine: { ...this.data.mine, cards: faces },
    }, () => this.updateProps());
  },
  scheduleShowdown() {
    clearTimeout(this.revealTimer);
    const hand = this.room.hand;
    if (hand?.sangong.phase !== "reveal" || !hand.deadline) return;
    // 截止时主动取结算，不等普通的在线轮询或另一名玩家操作。
    this.revealTimer = setTimeout(
      () => {
        if (this.live() && this.room?.hand === hand) this.sync(true);
      },
      Math.max(0, hand.deadline - this.now()),
    );
  },
  finishDeal() {
    const r = this.room,
      h = r?.hand;
    if (!h || this.playingDeal || this.now() < h.sangong.revealAt) return;
    const fields = roomView(r, this.now());
    if (fields.canReveal) this.audio?.alert("turn");
    r.pulse.myTurn = fields.canReveal;
    r.pulse.statusText = fields.turnText;
    this.setData(
      {
        dealing: false,
        showdown: fields.showdown,
        ...timerFields(r, this.now()),
        canReveal: fields.canReveal,
        turnText: fields.turnText,
        "hand.mine.acting": fields.canReveal,
        chatPulse: { ...this.data.chatPulse, ...r.pulse },
      },
      () => {
        this.updateProps();
        this.flushReveals();
      },
    );
    // 发牌结束本身不推进房间版本。强制拉取只发给本机的三张牌。
    if (fields.canReveal && h.players[r.me].cards?.length !== 3) this.sync(true);
  },
  queueReveals(old, patch, cmd) {
    const rows = patch.players;
    const fresh = rows.filter((p) => p.seen && !old.players[p.i].seen);
    if (!fresh.length) return;
    const own = fresh.find((p) => p.mine);
    const live = this.data.showcase?.person.i;
    if (patch.done) this.revealIds.clear();
    // 还没亮牌的人只看对方座位上的光效，不用先跳过全屏再操作。
    if (patch.canReveal) return;
    if (own && !own.fx && !this.data.showcase) this.audio?.ordinary?.(own, this.data.peeked);
    if (patch.done && live != null) {
      // 全场结算恰好赶上正在播放的特效，直接补上其净分和同桌大牌。
      this.revealIds.add(live);
      this.revealLeader = live;
      for (const p of rows) if (p.fx) this.revealIds.add(p.i);
      return;
    }
    for (const p of fresh) if (p.fx) this.revealIds.add(p.i);
    if (own?.fx && (!patch.done || cmd?.action === "reveal" || this.pending?.action === "reveal"))
      this.revealLeader = patch.me;
  },
  flushReveals() {
    if (
      !this.live() ||
      this.data.mode !== "table" ||
      this.data.dealing ||
      // 同局中的大牌特效在玩家收起面板后再播，结算仍按原流程立即展示。
      (!this.data.done && Props.stage(this)?.data?.mode) ||
      (this.data.showcase && !this.data.done) ||
      this.room?.rematch ||
      this.finishing
    )
      return;
    // 同一批亮牌只占一次全屏，保留最高牌以及其它玩家的大牌。
    const rows = [...this.revealIds]
      .map((i) => this.data.players[i])
      .filter((p) => p?.seen)
      .sort(strongestFirst);
    const at = rows.findIndex((p) => p.i === this.revealLeader);
    if (at > 0) rows.unshift(rows.splice(at, 1)[0]);
    // 同一位玩家还在翻牌时收到结算，直接在原舞台补上净分，不再翻第二次。
    if (this.data.showcase && (!rows.length || this.data.showcase.person.i !== rows[0].i)) return;
    if (
      rows.length &&
      !this.data.sheet &&
      !this.data.chatOpen &&
      !this.data.matchLedgerOpen &&
      !this.data.matchStanding
    ) {
      this.revealIds.clear();
      this.revealLeader = null;
      this.setData({ moreOpen: false, voicePanel: false, chatQuickOpen: false });
      this.playReveal(
        {
          leader: rows[0],
          peers: rows.slice(1),
          mine: this.data.mine,
          me: this.data.me,
          quiet: !this.data.motion,
        },
        () => {
          if (this.data.done) this.handoffDealer();
          this.flushReveals();
        },
      );
      this.updateProps();
      return;
    }
  },
  replayHand(e) {
    const leader = this.data.players[Number(e.currentTarget.dataset.i)];
    const h = this.room?.hand;
    if (!this.data.done || !leader?.fx || this.room.rematch || this.data.sheet !== "result") return;
    this.setData({ sheet: "" });
    this.playReveal(
      {
        leader,
        me: this.data.me,
        mine: this.data.mine,
        peers: this.data.players.filter((p) => p.seen && p.fx).sort(strongestFirst),
        replay: true,
        quiet: !this.data.motion,
      },
      () => {
        if (this.live() && sameHand(h, this.room?.hand)) this.openSheet("result");
      },
    );
  },
  endMatch(r, cmd) {
    const records = r.records || [],
      last = records[records.length - 1];
    const old = this.room?.hand;
    const resume = this.resuming || (!this.room && cmd?.action === "sync");
    const lastDeal = !resume && sameHand(last, old) && old.turn >= 0;
    const showing = lastDeal && this.data.showcase;
    const result = matchResult(r, false);
    result.game = "比三公";
    result.endedByCount = !!r.match.done && result.rows.filter((p) => !p.exit).length < 3;
    if (showing) {
      clearTimeout(this.revealTimer);
    } else this.cancelAnimations();
    this.disconnect();
    this.hideProps();
    this.chat.leave();
    this.finishing = true;
    const finish = () => {
      if (!this.finishing || !this.live()) return;
      this.resetSession();
      this.matchRecords = records;
      if (!resume) this.audio?.finish?.();
      this.matchSettings = {
        title: r.title,
        cap: r.cap,
        limit: r.limit,
        bank: r.sangong.bank,
        timed: true,
        ...rateDraft(r.sangong),
      };
      clearRecentScoreRoom(r.code);
      wx.setStorageSync(this.api.storage, { code: r.code, final: true, tracked: true });
      this.setData({
        ...historyView(records, r.members || [], r.matchId),
        mode: "matchResult",
        matchResult: result,
        matchMode: true,
        self: result.mine,
        resumeCode: r.code,
        resumeFinal: true,
        confetti: result.mine.champion ? Date.now() : 0,
      });
      this.loadMatchBalance();
    };
    if (lastDeal) {
      const detail = detailFor(last, r.matchId, false, r.match);
      const peers = detail.rows.filter((p) => p.fx && !old.players[p.i].seen).sort(strongestFirst);
      const manual = cmd?.action === "reveal" || this.pending?.action === "reveal";
      const leader = showing
        ? detail.rows[showing.person.i]
        : manual && detail.personal?.fx
          ? detail.personal
          : peers[0];
      if (!detail.personal) return finish();
      const patch = {
        ...entryPatch,
        chatOpen: false,
        done: true,
        canNext: false,
        peek: null,
        privateKind: "",
        peeked: false,
        peekLoading: false,
        canReveal: false,
        showdown: false,
        revealFlip: false,
        legacyHand: !last.sangong.xs?.length,
        players: detail.rows,
        banker: detail.rows[last.starter],
        others: this.data.others.map((p) => ({ ...p, ...detail.rows[p.i] })),
        mine: detail.personal,
      };
      patch.summary = summaryFor(patch);
      // 积分赛最后一局也先看完本手输赢，再进入总榜。恢复页面时直接回到总榜。
      if (!leader) {
        this.compareHands(patch, finish);
        if (!patch.compare) return finish();
        return this.setData(patch);
      }
      this.setData(patch);
      this.playReveal(
        {
          leader,
          players: detail.rows,
          peers,
          mine: detail.personal,
          me: this.room.me,
          quiet: !this.data.motion,
        },
        finish,
      );
    } else finish();
  },
};
module.exports = { playMethods };
