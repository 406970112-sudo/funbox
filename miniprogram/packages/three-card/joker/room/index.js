const { session, requestId, errorText } = require("../../table/api");
const { seatAvatar } = require("../../table/avatars");
const { needsOpenEntry, lobbyInvite, inviteMethods } = require("../../shared/table-tools");
const { getStoredUser } = require("../../../../utils/auth");
const { profileAvatar, initialOf, handleAvatarError } = require("../../../../utils/profile-avatar");
const { inviteFrom, invitePath } = require("../../../../utils/joker-link");
const { battleRoster, memberMethods } = require("../../../../utils/room-members");
const {
  saveRecentBattleRoom, clearRecentScoreRoom, getHostRoomPassword, saveHostRoomPassword,
} = require("../../../../utils/score-session");
const social = require("../social/index");
const { formMethods, draft } = require("./forms");

const unavailable = e => ["mini_feature_restricted", "mini_feature_maintenance", "unauthorized"].includes(e.code);
const gone = e => ["score_not_found", "score_action_forbidden", "score_rejoin_approval"].includes(e.code);
const finished = r => r?.joker?.phase === "finished";
const empty = {
  roomBusy: false, online: false, roomOffline: false, resumeFinal: false, code: "", me: -1, self: null,
  members: [], players: [], host: false, count: 0, memberList: null, memberChoice: null,
  qrLocal: false, qrImage: "", qrFailed: false, matchIntent: null, walletMounted: false,
  matchBalance: null, matchHeld: 0, canInvite: false,
};

function view(room, storage) {
  const { code, title, limit, me, joker } = room;
  const waiting = joker.phase === "waiting", host = me === 0;
  const members = room.members.map((p, seat) => ({ ...p, ...seatAvatar(p), host: seat === 0, seat, i: seat }));
  const self = members[me], count = members.length;
  const ready = members.filter(p => p.ready).length;
  const canStart = count >= 2 && ready === count;
  const memberList = host && waiting ? { ...battleRoster(room, { members, totals: [] }), minPlayers: 2 } : null;
  const canInvite = !!lobbyInvite(room);
  const status = count < 2 ? "差 1 人可开始" : canStart ? "等待房主开局" : "等 " + (count - ready) + " 人准备";
  // 只用小丑牌的个人进度描述房间，通用 hand 在这里没有轮次含义。
  const mine = joker.players[me];
  room.pulse = {
    lobby: waiting, unit: joker.rules === 2 ? "轮" : "幕", handNumber: mine?.round || mine?.act || 0,
    statusText: waiting ? ready + "/" + count + " 已准备 · " + status :
      mine?.phase === "play" ? "正在出牌" : mine?.phase === "shop" ? "招募伙伴" : "等待结算",
  };
  return {
    code, me, self, count, members, players: members, host, memberList, canInvite,
    "room.rules": joker.rules || 1, "room.waiting": waiting, "room.host": host, "room.name": self.name,
    "room.title": title, "room.code": code, "room.pretty": code.slice(0, 3) + " " + code.slice(3),
    "room.password": host && waiting ? getHostRoomPassword(storage + "." + code, room.passwordVersion) : "",
    "room.points": !!room.match, "room.limit": limit, "room.ready": ready,
    "room.canStart": canStart, "room.status": status,
    "room.empty": Array.from({ length: limit - count }, (_, i) => i),
  };
}

const methods = {
  ...social.methods,
  ...memberMethods,
  ...inviteMethods(invitePath),
  ...formMethods,
  handleAvatarError,
  roomLoad(options = {}) {
    this.seq = 0;
    this.socialLoad();
    const token = options.invite || options.scene;
    this.roomLink = inviteFrom(token);
    this.roomRestore = !token && /^\d{6}$/.test(options.resume) ? options.resume : "";
    this.setData({ room: { ...draft(), tab: token ? "join" : "create" }, ...(token ? { mode: "room" } : {}) });
    if (token && !this.roomLink) this.toast("邀请无效，请重新扫码");
  },
  roomShow() {
    if (this.active) return;
    this.active = true;
    const api = session(this._tplPlacement, "joker");
    if (this.api && (!this.api.current() || this.api.token !== api.token)) {
      // 游客登录后可继续确认积分，但不能跨账号重放之前的任何房间指令。
      const login = !this.api.token && !!api.token;
      const fromRoom = !!this.room;
      const link = login && !fromRoom && this.roomLink;
      const intent = login && !fromRoom && this.data.matchIntent;
      const fields = intent && this.matchFields;
      const restore = login && this.api.canResumeGuest() && this.room?.code;
      this.roomDetach(false);
      this.roomRestore = restore;
      if (fromRoom) this.backEntry();
      this.roomLink = link || null;
      this.matchFields = fields || null;
      const form = draft();
      if (intent) {
        Object.assign(form, { tab: intent.create || intent.wallet ? "create" : "join",
          points: !!(intent.create || intent.wallet), invite: !!link });
        if (intent.create) Object.assign(form, fields);
      }
      this.setData({ room: form, matchIntent: intent || null, ...(intent || link ? { mode: "room" } : {}) });
    }
    this.api = api;
    api.voicePath = "/miniprogram/joker/voice";
    const saved = wx.getStorageSync(api.storage);
    const name = this.data.room.name || this.data.prefs?.name || api.username || this.data.nickname || "";
    this.setData({
      signedIn: !!api.token, ...profileAvatar(api.token && getStoredUser()),
      accountName: api.username || "游客", accountInitial: initialOf(api.username),
      "room.name": name, roomBusy: false,
      resumeCode: this.roomRestore || saved?.code || "", resumeFinal: !this.roomRestore && !!saved?.final,
    });
    if (this.room && !finished(this.room)) this.subscribe();
    // 仅恢复切后台时仍在途的请求。已经提示失败的操作只能由玩家主动重试。
    if (this.roomInterrupted && this.roomPending) {
      this.roomInterrupted = false;
      return this.roomSend(this.roomPending.action, this.roomPending);
    }
    if (this.data.matchIntent) return;
    if (this.roomLink && !this.data.room.invite) return this.roomBeginInvite();
    if (this.roomRestore) {
      this.roomRestore = "";
      return this.roomResume();
    }
    if (this.room) return this.sync(true);
    if (this.data.mode === "room" && this.data.room.points) this.loadMatchBalance();
  },
  roomHide() {
    if (!this.active) return;
    this.active = false;
    this.seq++;
    this.roomInterrupted = this.data.roomBusy;
    this.roomResuming = !!this.room;
    this.syncing = this.roomDirty = this.forceRoomRefresh = false;
    this.disconnect();
    this.socialPause();
    this.setData({ online: false, voicePanel: false, roomBusy: false });
  },
  roomUnload() {
    this.roomHide();
    this.releaseCode();
    this.socialEnd();
  },
  live(seq = this.seq) {
    return this.active && this.seq === seq && this._tplRuntime.live() && this.api.current();
  },
  disconnect() {
    clearInterval(this.roomPoll);
    this.stopSocket?.();
    this.stopSocket = this.roomPoll = null;
  },
  subscribe() {
    this.disconnect();
    const seq = this.seq, code = this.room.code;
    const current = () => this.live(seq) && this.room?.code === code && !finished(this.room);
    this.stopSocket = this.api.watch(code, (version, chat = 0) => {
      if (current() && (version > this.room.version || chat > this.data.chatLast)) this.sync();
    }, status => {
      if (!current()) return;
      this.setData({ online: status === "online" });
      if (status === "online") this.sync();
    });
    this.roomPoll = setInterval(() => {
      if (current() && Date.now() - this.lastRoomSync >= (this.data.online ? 4500 : 1500)) this.sync();
    }, 750);
  },
  flushRoom() {
    if (this.roomDirty && !this.syncing && !this.data.roomBusy) {
      this.roomDirty = false;
      return this.sync(this.forceRoomRefresh);
    }
  },
  async sync(force = false) {
    const r = this.room, seq = this.seq;
    if (!r || (finished(r) && !this.data.syncError) || !this.live()) return;
    if (this.syncing || this.data.roomBusy) {
      this.roomDirty = true;
      if (force) this.forceRoomRefresh = true;
      return;
    }
    this.syncing = true;
    this.lastRoomSync = Date.now();
    this.forceRoomRefresh = false;
    try {
      const next = await this.api.send({
        action: "sync", code: r.code, version: force || this.roomResuming || this.data.syncError ? 0 : r.version,
        chatAfter: this.roomResuming ? 0 : this.data.chatLast,
      });
      if (this.live(seq)) this.roomReceive(next);
    } catch (e) {
      if (!this.live(seq)) return;
      if (unavailable(e)) return this.retryTemplate(e);
      if (gone(e)) return this.roomGone();
      if (!this.data.roomOffline) this.toast("暂时无法同步房间，正在重连", "warn");
      this.setData({ online: false, roomOffline: true });
    } finally {
      if (this.live(seq)) {
        this.syncing = false;
        this.flushRoom();
      }
    }
  },
  async roomSend(action, fields = {}) {
    if (!this.live() || this.data.roomBusy) return false;
    if (needsOpenEntry(action, fields) && !this.canStartGame()) return false;
    const r = this.room, seq = this.seq;
    const cmd = { action, code: r?.code || "", version: r?.version || 0, chatAfter: this.data.chatLast, ...fields };
    if (action === "create" || action === "join") cmd.jokerRules = 2;
    // 相同请求可安全重试，切换操作、对象、输入或房间版本都必须换新编号。
    const last = this.roomPending;
    const identical = last && Object.keys(cmd).every(k => last[k] === cmd[k]) &&
      Object.keys(last).every(k => k === "requestId" || k in cmd);
    cmd.requestId = identical ? last.requestId : requestId();
    this.roomPending = cmd;
    this.setData({ roomBusy: true, "room.error": "" });
    try {
      const next = await this.api.send(cmd);
      if (!this.live(seq)) return false;
      this.roomPending = null;
      if (next.matchPreview) {
        this.roomWallet(next, cmd);
        return false;
      }
      if (action === "leave" || action === "close") {
        this.roomDetach(true);
        this.backEntry();
        return true;
      }
      if (next.left) {
        this.roomGone(next.code || cmd.code);
        return false;
      }
      if (action === "create") saveHostRoomPassword(this.api.storage + "." + next.code, cmd.password, next.passwordVersion);
      this.roomLink = this.matchFields = null;
      this.setData({ matchIntent: null, "room.invite": false, "room.joinPassword": "", "room.panel": "" });
      this.roomReceive(next);
      return true;
    } catch (e) {
      if (!this.live(seq)) return false;
      if (!e.isNetworkError && !(e.statusCode >= 500)) this.roomPending = null;
      if (unavailable(e)) return this.retryTemplate(e);
      if (action === "sync" && cmd.invite && e.code === "score_action_forbidden") {
        this.setData({ "room.invite": true, "room.name": this.api.username || "" });
        return false;
      }
      if (!cmd.invite && (action === "sync" || action === "leave") && gone(e)) {
        this.roomGone(cmd.code);
        return false;
      }
      if (cmd.pointsMatch && (e.code === "match_low" || e.code === "match_busy")) {
        this.roomWallet(this.data.matchIntent || cmd, cmd, action === "create");
      } else if (cmd.pointsMatch && !this.roomPending) {
        this.matchFields = null;
        this.setData({ matchIntent: null });
      }
      const message = errorText(e);
      const patch = { "room.error": message };
      if (cmd.invite) patch["room.invite"] = true;
      if (this.data.room.panel === "manual") patch["room.focus"] =
        e.code === "score_nickname_conflict" ? "name" : e.code === "score_room_password_invalid" ? "joinPassword" : "code";
      this.setData(patch);
      this.toast(message);
      if (r) this.roomDirty = this.forceRoomRefresh = true;
      return false;
    } finally {
      if (this.live(seq)) {
        this.setData({ roomBusy: false });
        this.flushRoom();
      }
    }
  },
  roomReceive(next, options = {}) {
    const prev = this.room;
    if (prev && ((next.code && next.code !== prev.code) || next.version < prev.version)) return;
    const end = finished(next);
    if (next.left || (next.closed && !end)) return this.roomGone(next.code);
    this.offset = (next.now || Date.now()) - Date.now();
    this.lastRoomSync = Date.now();
    if (!next.members || !next.joker) {
      if (!prev || finished(prev)) return;
      const patch = { roomOffline: false };
      this.socialObserve(prev, next, patch, false);
      this.setData(patch);
      return;
    }
    if (!next.members[next.me]) return this.roomGone(next.code);
    const waiting = next.joker.phase === "waiting";
    const changed = !prev || next.version > prev.version || this.roomResuming || this.data.syncError;
    const patch = { ...view(next, this.api.storage), roomOffline: false, resumeFinal: false, resumeCode: end ? "" : next.code };
    if (waiting) patch.mode = "room";
    if (!waiting || !prev) {
      patch["room.panel"] = "";
      patch["room.invite"] = false;
    }
    if (lobbyInvite(prev) !== lobbyInvite(next)) {
      this.releaseCode();
      Object.assign(patch, { qrLocal: false, qrImage: "", qrFailed: false });
      if (this.data.sheet === "qr") patch.sheet = "";
    }
    if (!patch.memberList && this.data.sheet === "roomMembers") patch.sheet = "";
    if (changed) {
      if (end) this.roomForget(next.code);
      else {
        wx.setStorageSync(this.api.storage, { code: next.code, tracked: true, final: false });
        saveRecentBattleRoom(next, "joker");
      }
    }
    this.room = next;
    if (end) {
      this.disconnect();
      Object.assign(patch, this.socialEnd());
    } else {
      this.socialObserve(next, next, patch, this.roomResuming);
    }
    this.roomResuming = false;
    this.setData(patch, () => {
      if (!this.live() || !lobbyInvite(this.room)) return;
      if (!this.data.qrImage && !this.data.qrLocal && !this.data.qrFailed) this.loadInviteCode();
      else if (this.data.qrLocal) this.drawLocalCode();
    });
    if (!prev && !end) this.subscribe();
    if (!waiting && changed && !options.skipMatch) this.receiveMatch(next);
  },
  roomForget(code) {
    if (!code) return;
    if (wx.getStorageSync(this.api.storage)?.code === code) wx.removeStorageSync(this.api.storage);
    clearRecentScoreRoom(code);
  },
  roomGone(code = this.room?.code) {
    this.roomForget(code);
    this.roomDetach(false);
    this.backEntry();
    this.toast("房间已关闭或已离开");
  },
  roomDetach(remove = false) {
    const code = this.room?.code;
    this.seq++;
    this.disconnect();
    this.releaseCode();
    this.roomLink = this.room = this.roomPending = this.matchFields = null;
    this.syncing = this.roomDirty = this.forceRoomRefresh = this.roomResuming = this.roomInterrupted = false;
    if (remove) this.roomForget(code);
    const saved = wx.getStorageSync(this.api.storage);
    const patch = { ...empty, ...this.socialEnd(), room: draft(), resumeCode: saved?.code || "", resumeFinal: !!saved?.final };
    if (["qr", "roomMembers"].includes(this.data.sheet)) patch.sheet = "";
    this.setData(patch);
  },
  roomExit() {
    if (this.data.roomBusy) return;
    this.roomDetach(false);
    this.backEntry();
  },
  roomLeave() {
    if (!this.room || finished(this.room)) return this.roomExit();
    return this.roomSend("leave");
  },
  roomShare() {
    const invite = lobbyInvite(this.room);
    if (!invite) return null;
    return {
      title: "来【你的功能盒】玩小丑牌，" + (this.room.match ? "点击加入积分赛「" : "点击免密加入「") + this.room.title + "」",
      path: invitePath(invite, this._tplPlacement || "home"),
    };
  },
};

module.exports = { data: { ...empty, ...social.data, room: draft(), resumeCode: "" }, methods };
