const { session, requestId, errorText } = require("../../../utils/battle-api");
const { connectScoreRealtime } = require("../../../utils/score-realtime");
const { saveRecentBattleRoom, clearRecentScoreRoom, getHostRoomPassword, saveHostRoomPassword, clearHostRoomPassword } = require("../../../utils/score-session");
const { getStoredUser } = require("../../../utils/auth");
const { profileAvatar, initialOf } = require("../../../utils/profile-avatar");
const { bindPageTheme } = require("../../../utils/theme");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { motionClass } = require("../../../utils/ui-motion");
const { inviteFrom } = require("../../../utils/holdem-link");
const { watchTableArt } = require("../table/art");
const { HoldemVoice } = require("./voice");
const { lobbyInvite } = require("../shared/table-tools");
const { HoldemAudio } = require("./audio");
const { project } = require("./view");
const haptics = require("../../../utils/haptics");

const toast = title => wx.showToast({ title, icon: "none" });
const gated = e => ["mini_feature_maintenance", "mini_feature_restricted", "unauthorized"].includes(e.code);
const departed = e => ["score_action_forbidden", "score_not_found", "score_rejoin_approval"].includes(e.code);
const randomPassword = () => String(100000 + Math.floor(Math.random() * 900000));
const turnKey = r => r?.hand && [r.roomId, r.hand.number, r.hand.turnId].join("/");
const clean = {
  mode: "entry", hand: null, members: [], self: null, final: null, vote: null, statement: null,
  host: false, viewer: false, code: "", password: "", title: "", history: [], detail: null, rooms: [],
  memberList: null, memberChoice: null, summary: null, waiting: [], failedAvatars: {}, online: false,
  sheet: "", moreOpen: false, voicePanel: false, busy: false, error: "", qrImage: "", qrLocal: false,
  posterRows: [], posterRoom: null, events: [], person: null, picked: {}, pickedCount: 0, fx: null,
  inviteName: "", reading: false, raise: null, canInvite: false, canStart: false, voiceAvailable: false,
  inviteStep: "", inviteTitle: "", inviteOrigin: null, resumeCode: "", retryWrite: false, editHeight: 0, posterOpen: false,
};
function newDraft() {
  return { title: "周末好友局", name: "", password: randomPassword(), code: "", joinPassword: "",
    limit: 6, cap: 20, bigBlind: 2, turnSeconds: 30 };
}
function lastSeats(api) {
  const saved = wx.getStorageSync(api.storage);
  return Array.isArray(saved?.rooms) ? saved.rooms : [];
}
function inviteOrigin(room) {
  const phase = { waiting: "等待开局", playing: "牌局进行中", handEnd: "本手已结束", rematch: "续局确认中" };
  const status = room.viewer ? "旁观中" : room.hand?.legal ? "轮到你行动" : phase[room.phase];
  return { roomId: room.roomId, code: room.code, title: room.title, status };
}
function remember(api, room, remove) {
  if (!room?.roomId || !api.current()) return;
  const rooms = lastSeats(api).filter(t => t.roomId !== room.roomId);
  if (remove) {
    clearRecentScoreRoom(room.code, { keepSeat: true });
    clearHostRoomPassword(api.storage + "." + room.roomId);
  } else {
    rooms.unshift({ code: room.code, roomId: room.roomId, title: room.title });
    saveRecentBattleRoom(room, "holdem");
  }
  wx.setStorageSync(api.storage, { rooms: rooms.slice(0, 12) });
}
function bindAPI(page) {
  const api = session(page._tplPlacement, "holdem");
  return {
    ...api, voicePath: "/miniprogram/holdem/voice",
    send: command => api.send(command.code && !command.roomId && command.action !== "join"
      ? { ...command, roomId: page.room?.roomId } : command),
  };
}
const lifecycle = {
  onLoad(options) {
    this.seq = 0;
    this.offset = 0;
    this.audio = new HoldemAudio();
    this.chat = new HoldemVoice(this);
    this.link = inviteFrom(options.invite || options.scene);
    if (!this.link && (options.invite || options.scene)) toast("邀请无效，请让房主重新发送");
    if (!this.link && /^\d{6}$/.test(options.resume) && options.roomId) {
      this.resumeTarget = { code: options.resume, roomId: options.roomId };
    }
    this.recordTarget = options.statement;
    this.setData({ draft: newDraft(), audioSettings: this.audio.settings });
  },
  onShow() {
    if (this.active) return;
    this.active = true;
    const changed = this.api && !this.api.current();
    if (changed) {
      this.resetRoom();
      this.link = this.resumeTarget = this.recordTarget = null;
      this.setData({ draft: newDraft(), inviteName: "", tab: "create" });
    }
    const api = this.api = bindAPI(this);
    this.unbind = bindPageTheme(this);
    this.unbindArt = watchTableArt(this, { share: "holdem/share" });
    recordRecentTool("holdem");
    const saved = lastSeats(api);
    this.setData({
      signedIn: !!api.token, accountName: api.username || (api.token ? "已登录" : "游客"),
      ...profileAvatar(api.token && getStoredUser()), accountInitial: api.token ? initialOf(api.username) : "游",
      "draft.name": this.data.draft.name || api.username,
      resumeCode: saved[0]?.code || "", recentSeats: saved,
      editingField: "", roomEditor: null, motionClass: motionClass(),
      hints: wx.getStorageSync("funbox.holdem.hints") !== false,
      reduced: !!motionClass() || wx.getStorageSync("funbox.holdem.reduced") === true,
      busy: false,
    });
    this.timer = setInterval(() => this.tick(), 250);
    if (this.pending) return this.retry();
    if (this.link) {
      if (!this.link.from || this.link.from !== this._tplPlacement) return this.switchMode({currentTarget:{dataset:{mode:"join"}}});
      if (this.data.inviteStep === "name") return;
      return this.checkInvite();
    }
    if (this.recordTarget) {
      const id = this.recordTarget;
      this.recordTarget = null;
      return this.historyTable(id, true);
    }
    if (this.resumeTarget) return this.resume();
    if (this.room && !this.room.final) return this.sync(true);
  },
  onHide() {
    this.active = false;
    this.seq++;
    clearInterval(this.timer);
    clearTimeout(this.resultTimer);
    clearTimeout(this.fxEnd);
    this.unbind?.();
    this.unbindArt?.();
    this.disconnect();
    this.reading = this.syncing = null;
    this.pauseTableChat();
    this.chat.pause();
    this.audio.stop(true);
    this.setData({ busy: false, online: false, voicePanel: false, sheet: "", moreOpen: false, editHeight: 0 });
  },
  onUnload() {
    if (this.active) this.onHide();
    this.chat.leave();
    this.audio.stop();
    this.releaseCode();
  },
  live(seq = this.seq) {
    return this.active && seq === this.seq && this.api.current();
  },
  resetRoom(remove = false) {
    if (remove) remember(this.api, this.room || this.resumeTarget, true);
    this.seq++;
    clearTimeout(this.resultTimer);
    clearTimeout(this.fxEnd);
    this.disconnect();
    this.chat.leave();
    this.audio.stop();
    this.releaseCode();
    this.room = this.pending = this.resumeTarget = this.syncing = this.reading = this.historyID = null;
    this.refreshDue = false;
    const saved = this.api?.current() ? lastSeats(this.api) : [];
    this.setData({ ...clean, ...this.resetTableChat(), recentSeats: saved, resumeCode: saved[0]?.code || "" });
  },
  disconnect() {
    this.socket?.();
    this.socket = null;
  },
  subscribe() {
    if (this.socket || !this.room || this.room.final) return;
    const { code, roomId } = this.room;
    const seq = this.seq;
    this.socket = connectScoreRealtime({
      roomId, eventType: "holdem.updated",
      issueTicket: async () => (await this.api.send({ action: "ticket", roomId, code })).ticket,
      onStatus: status => { if (this.live(seq)) this.setData({ online: status === "online" }); },
      onInvalidate: (v, cursor) => {
        if (this.live(seq) && (v > this.room.version || cursor > this.data.chatLast)) this.sync();
      },
    });
  },
  tick() {
    const room = this.room;
    if (!room || room.final || !this.live()) return;
    const deadline = room.rematch?.deadline || room.hand?.deadline;
    const now = Date.now() + this.offset;
    const left = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
    const idle = room.idleUntil && room.idleUntil - now < 60000 ? Math.max(0, Math.ceil((room.idleUntil - now) / 1000)) : 0;
    const secondChanged = left !== this.data.left;
    if (secondChanged || idle !== this.data.idle) this.setData({ left, idle });
    if (left && left <= 5 && room.hand?.turn === room.me && !room.viewer) {
      if (secondChanged && left === 5) this.audio.alert("clock");
      if (this.data.chatOpen) this.dismissTableChat();
      if (this.data.voicePanel || this.data.moreOpen) this.setData({ voicePanel: false, moreOpen: false });
      if (this.data.sheet && !["raise", "fold"].includes(this.data.sheet)) this.dismiss();
      if (secondChanged && left <= 3) haptics.remindTurn();
    }
    const gap = Date.now() - this.lastPull;
    if (!this.syncing && !this.data.busy && (gap > (this.data.online ? 5000 : 2000) || (left === 0 && gap > 600))) this.sync();
  },
  async checkInvite(switchConfirmed = false) {
    if (!this.live() || !this.link || this.data.busy || this.pending) return;
    const { seq, api, link } = this;
    this.setData({ busy: true, inviteStep: "checking", inviteOrigin: null, error: "" });
    try {
      const target = await api.send({ action: "sync", invite: link.invite, preview: true });
      if (!this.live(seq)) return;
      this.setData({ inviteTitle: target.title });
      // Recheck the last table before offering to switch. Never turn a
      // network failure into permission to silently leave a timed hand.
      if (!switchConfirmed) {
        for (const saved of lastSeats(api)) {
          if (saved.roomId === target.roomId) break;
          let prior;
          try {
            prior = await api.send({ action: "sync", roomId: saved.roomId, code: saved.code });
          } catch (e) {
            if (!departed(e)) throw e;
          }
          if (!this.live(seq)) return;
          if (!prior || prior.left || prior.final) {
            remember(api, saved, true);
            const recentSeats = lastSeats(api);
            this.setData({ recentSeats, resumeCode: recentSeats[0]?.code || "" });
            continue;
          }
          return this.setData({ busy: false, inviteStep: "switch", inviteOrigin: inviteOrigin(prior) });
        }
      }
      this.setData({ busy: false });
      if (!target.preview && !(target.viewer && target.phase === "waiting")) {
        this.link = null;
        return this.receive(target, null, true);
      }
      const name = target.viewer?.name || api.username;
      this.setData({ inviteStep: "name", inviteName: name });
      if (name) return this.joinInvite();
    } catch (e) {
      if (!this.live(seq)) return;
      if (gated(e)) return this.retryTemplate();
      this.setData({ busy: false, inviteStep: "retry", error: errorText(e) });
    }
  },
  retryInvite() { return this.checkInvite(); },
  continueInvite() {
    if (this.data.inviteStep === "switch") return this.checkInvite(true);
  },
  returnToOriginal() {
    if (this.data.busy || this.data.inviteStep !== "switch") return;
    this.resumeTarget = this.data.inviteOrigin;
    this.link = null;
    this.setData({ inviteStep: "", inviteTitle: "", inviteOrigin: null });
    return this.resume();
  },
  resume(e) {
    if (this.pending) return toast("请先重试待确认的操作");
    const target = this.resumeTarget || lastSeats(this.api)[Number(e?.currentTarget?.dataset?.index || 0)];
    if (!target || this.data.busy) return;
    this.resumeTarget = target;
    this.setData({ busy: true, sheet: "", error: "" });
    return this.sync(true);
  },
  async sync(full = false) {
    const target = this.room || this.resumeTarget;
    if (!target || target.final || !this.live()) return;
    if (this.syncing || this.pending && this.data.busy) { this.refreshDue = true; return; }
    const seq = this.seq;
    const request = this.syncing = {};
    this.lastPull = Date.now();
    try {
      const state = await this.api.send({
        action: "sync", roomId: target.roomId, code: target.code,
        version: full ? 0 : target.version, voiceEpoch: target.voiceEpoch || 0, chatAfter: full ? 0 : this.data.chatLast,
      });
      if (!this.live(seq) || request !== this.syncing || state.roomId !== target.roomId) return;
      if (!state.phase && !state.left) {
        if (state.version !== this.room?.version) return;
        const patch = {};
        this.observeTableChat(this.room, state.messages, patch);
        if (Object.keys(patch).length) this.setData(patch);
        this.chat.observe(this.room, state.voiceCount);
        this.offset = state.now - Date.now();
      } else this.receive(state, null, full);
    } catch (e) {
      if (!this.live(seq) || request !== this.syncing) return;
      if (gated(e)) return this.retryTemplate();
      if (departed(e)) this.resetRoom(true);
      if (full || departed(e)) this.setData({ error: errorText(e) });
      if (this.room) this.setData({ online: false });
    } finally {
      if (this.syncing === request) {
        this.syncing = null;
        if (this.live(seq) && !this.pending) this.setData({ busy: false });
        this.flush();
      }
    }
  },
  flush() {
    if (this.refreshDue && this.live() && !this.syncing && !this.data.busy) {
      this.refreshDue = false;
      this.sync();
    }
  },
  retry() { if (this.pending) return this.send(this.pending.action, {}, this.pending); },
  async send(action, fields = {}, retry) {
    if (!this.live() || this.data.busy || this.pending && !retry || this.syncing && !this.room) return false;
    const r = this.room;
    const seq = this.seq;
    const command = retry || {
      action, requestId: requestId(),
      ...(r ? { code: r.code, roomId: r.roomId, version: r.version, lobbyId: r.lobbyId,
        pollId: r.rematch?.id, handNo: r.hand?.number, turnId: r.hand?.turnId, playVersion: r.playVersion,
        voiceEpoch: r.voiceEpoch, chatAfter: this.data.chatLast } : {}), ...fields,
    };
    this.pending = command;
    this.setData({ busy: true, retryWrite: false, error: "", memberError: "" });
    try {
      const state = await this.api.send(command);
      if (!this.live(seq)) return false;
      this.pending = null;
      this.link = null;
      this.receive(state, command);
      if (action === "leaveAfterHand" && !state.left) toast("已预约离座，本手结束前可撤销");
      return true;
    } catch (e) {
      if (!this.live(seq)) return false;
      if (e.isNetworkError || e.statusCode >= 500 && !e.code?.startsWith("holdem_") && !gated(e)) {
        this.setData({ retryWrite: true, error: "正在确认操作结果，请重试" });
        return false;
      }
      this.pending = null;
      if (gated(e)) return this.retryTemplate();
      const message = e.code === "holdem_create_disabled" ? "暂不开放新房间" : errorText(e);
      if (r && departed(e)) this.refreshDue = true;
      if (e.statusCode === 409 || e.code === "score_not_your_turn") {
        this.refreshDue = true;
        this.dismiss();
      }
      if (action === "join" && this.link) this.setData({ inviteStep: "name", inviteName: command.name });
      this.setData({ error: message, memberError: message });
      toast(message);
      return false;
    } finally {
      if (this.live(seq)) {
        this.setData({ busy: false });
        this.flush();
      }
    }
  },
  receive(state, command, full = false) {
    const old = this.room;
    if (old && (old.roomId !== state.roomId || state.version < old.version)) return;
    if (state.left) {
      this.resetRoom(true);
      toast(state.kicked ? "已被移出房间" : state.full ? "牌桌已满" : "已退出房间");
      return;
    }
    const r = this.room = state;
    this.offset = r.now - Date.now();
    this.lastPull = Date.now();
    this.resumeTarget = null;
    const patch = project(r);
    const qrChanged = lobbyInvite(r) !== lobbyInvite(old);
    if (qrChanged || r.final) {
      this.releaseCode();
      Object.assign(patch, { qrImage: "", qrLocal: false, qrFailed: false });
    }
    if (!old || r.final || full) remember(this.api, r, !!r.final);
    const passwordKey = this.api.storage + "." + r.roomId;
    if (command?.action === "create" && patch.host) saveHostRoomPassword(passwordKey, command.password);
    patch.password = patch.host ? getHostRoomPassword(passwordKey) : "";
    patch.inviteStep = patch.inviteTitle = patch.error = "";
    patch.inviteOrigin = null;
    patch.voiceAvailable = !!(wx.createWebAudioContext && wx.connectSocket && !r.voiceDisabled && r.chatEnabled);
    const h = r.hand, was = old?.hand;
    const changed = turnKey(old) !== turnKey(r);
    const newVote = r.rematch && old?.rematch?.id !== r.rematch.id;
    const finished = h && h.turn < 0 && was?.turn >= 0;
    const newHand = h && h.number !== was?.number;
    const wasActing = was?.turn === old?.me && !!was;
    const acting = !!h?.legal && !r.viewer;
    const close = command && !["remove", "allowRejoin", "undoRemove"].includes(command.action) ||
      patch.mode !== this.data.mode || newHand || finished || newVote || old?.rematch && !r.rematch ||
      qrChanged && this.data.sheet === "qr" || changed && (acting || wasActing);
    if (close) {
      clearTimeout(this.resultTimer);
      this.reading = null;
      if (this.data.chatOpen) this.dismissTableChat();
      Object.assign(patch, { sheet: "", moreOpen: false, voicePanel: false, editHeight: 0, memberChoice: null, picked: {} });
    }
    if (newVote && (patch.vote.canReply || patch.host)) patch.sheet = "poll";
    if (finished && !r.viewer && !r.rematch) {
      this.resultTimer = setTimeout(() => {
        if (this.live() && this.room?.phase === "handEnd" && this.room.hand.number === h.number &&
          !this.data.sheet && !this.data.chatOpen && !this.data.voicePanel) this.setData({sheet: "result"});
      }, this.data.reduced ? 0 : 1000);
    }
    const replay = full || !old || r.replayed;
    this.chat.observe(r, r.voiceCount);
    this.observeTableChat(r, r.messages, patch, replay);
    this.audio.observe(r, old, replay);
    if (!replay && changed && acting) {
      this.audio.alert("turn");
      haptics.remindTurn();
    }
    if (h && !replay && (changed || finished)) {
      const e = h.events[h.events.length - 1];
      patch.fx = !this.data.reduced ? {
        seat: e.seat, paid: e.paidDelta, folded: e.kind === "fold",
        deal: !!newHand, reveal: (was?.board?.length || 0), win: !!finished,
      } : null;
      clearTimeout(this.fxEnd);
      this.fxEnd = setTimeout(() => { if (this.active) this.setData({fx:null}); }, 900);
    } else if (!h || replay) patch.fx = null;
    if (!old || old.voiceEpoch !== r.voiceEpoch) patch.failedAvatars = {};
    this.setData(patch, () => {
      if (lobbyInvite(r) && !this.data.qrImage && this.room === r) this.loadInviteCode();
    });
    if (r.final) this.disconnect();
    else this.subscribe();
    this.tick();
  },
};
module.exports = { lifecycle, clean, newDraft, toast, gated, turnKey };
