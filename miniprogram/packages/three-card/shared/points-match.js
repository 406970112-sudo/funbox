const { standings, matchResult, matchLedger, resultMethods } = require("./match-result");
const { guideMethods } = require("./match-guide");
const { request } = require("../../../utils/request");
const { navigateTo } = require("../../../utils/page-entry");
const emptyMatch = {
  match: null, matchResult: null, matchBusted: {}, matchLeft: {}, matchMine: null, matchRewardNotice:null,
  matchPoster: null, matchAnonymous: false, matchLedgerOpen: false, matchLedger: null,
};
const matchData = { ...emptyMatch, matchMode:false, matchIntent:null, matchBalance:null, matchHeld:0, matchRules:false };
const toast = title => wx.showToast({title, icon:"none"});

function bankruptcies(m) {
  const out = {};
  for (const p of Object.values(m.players)) {
    if (p.exit === "out" && p.exitHand === m.completed) out[p.id] = true;
  }
  return out;
}

const matchMethods = {
  ...resultMethods,
  ...guideMethods,
  selectMatch(e) {
    if (this.data.busy) return;
    const matchMode = e.currentTarget.dataset.mode === "points";
    this.setData({matchMode});
    if (matchMode) this.loadMatchBalance();
  },
  openMatchWallet() {
    if (!this.api.token) return this.matchLogin();
    this.setData({walletMounted:false, matchIntent:{wallet:true}});
  },
  async loadMatchBalance() {
    const api = this.api;
    if (!api.token) return this.setData({matchBalance:null, matchHeld:0});
    const epoch = this.walletEpoch = (this.walletEpoch || 0) + 1;
    try {
      const {wallet} = await request({path:"/miniprogram/points", bearerToken:api.token, method:"GET"});
      if (api === this.api && api.current() && this.active && epoch === this.walletEpoch) {
        this.setData({matchBalance:wallet.balance, matchHeld:wallet.held || 0});
      }
    } catch {
      if (epoch === this.walletEpoch && this.active) this.setData({matchBalance:null});
    }
  },
  syncMatchBalance(e) {
    this.walletEpoch = (this.walletEpoch || 0) + 1;
    this.setData({matchBalance:e.detail.balance, matchHeld:e.detail.held});
  },
  createGame(fields) {
    if (!this.data.matchMode) return this.send("create",fields);
    if (this.api.token && this.data.matchBalance >= 10 && !this.data.matchHeld) {
      return this.send("create",{...fields,pointsMatch:true});
    }
    this.previewMatch(fields, fields, true);
  },
  previewMatch(meta, fields, create = false) {
    this.pending = this.link = null;
    // Keep invitation and password out of the component data and the route.
    const {invite,code,password,name} = fields;
    this.matchFields = create ? fields : invite ? {invite,name} : {code,password,name};
    this.walletEpoch = (this.walletEpoch || 0) + 1;
    this.setData({walletMounted:false,matchIntent:{create,title:meta.title,limit:meta.limit,hostName:meta.hostName || ""},
      busy:false, inviteStep:"", sheet:"", error:"", retryInvite:false, tab:create ? "create" : "join"});
  },
  walletReady() { this.setData({walletMounted:true}); },
  dismissMatch() {
    this.matchFields = null;
    this.setData({matchIntent:null});
  },
  matchLogin() {
    navigateTo(wx, {url:"/pages/auth/index?mode=login"});
  },
  confirmMatch() {
    const {matchIntent:intent} = this.data;
    if (!intent || intent.wallet || !this.matchFields || !this.api.token || this.data.busy) return;
    const fields = {...this.matchFields,pointsMatch:true};
    if (!fields.name) fields.name = this.api.username;
    return this.send(intent.create ? "create" : "join",fields);
  },
  matchError(e, command) {
    if (!command.pointsMatch) return false;
    if (e.isNetworkError || e.statusCode >= 500) {
      if (this.data.matchIntent) toast("入场未确认，请重试");
      return false;
    }
    if (e.code === "match_low" || e.code === "match_busy") {
      const meta = this.data.matchIntent || command;
      this.setData({ matchIntent:null }, () => this.previewMatch(meta,command,command.action === "create"));
      this.pending = null;
      return true;
    }
    this.dismissMatch();
    if (command.invite && e.code === "score_nickname_conflict") this.link = {invite:command.invite,from:this._tplPlacement};
    return false;
  },
  openMatchRules() { this.setData({matchRules:true,moreOpen:false,sheet:""}); },
  closeMatchRules() { this.setData({matchRules:false}); },
  showMatchScore() {
    const r = this.room;
    if (!r?.match) return;
    this.setData({matchStanding:standings(r.match,r.matchId),moreOpen:false,sheet:""});
  },
  hideMatchScore() { this.setData({matchStanding:null}); },
  applyMatch(room,patch) {
    const match = room.match;
    if (!match) {
      if (this.data.match) Object.assign(patch,emptyMatch);
      return;
    }
    this.matchFields = null;
    const matchMine = match.players[room.matchId];
    const matchLeft = {};
    for (const p of room.hand?.players || []) {
      matchLeft[p.id] = match.players[p.id].balance - (room.hand.turn >= 0 ? (p.reserved ?? p.paid) : 0);
    }
    const owner = room.members.find(m => !match.players[m.id]?.exit);
    const host = owner?.id === room.matchId;
    const reading = !patch.hand?.mine?.acting && !patch.hand?.legal && !room.rematch;
    const matchLedgerOpen = !!this.data.matchLedgerOpen && reading;
    const previousPoll = this.data.holdem ? this.data.vote?.id : this.data.hand?.poll?.id;
    if (room.rematch && room.rematch.id !== previousPoll) patch.matchRules = false;
    Object.assign(patch,{host,match,matchMine,matchLeft,matchMode:true,matchIntent:null,
      matchLedgerOpen, matchLedger:matchLedgerOpen && matchMine ? matchLedger(matchMine,matchLeft) : null,
      matchStanding:this.data.matchStanding && reading ? standings(match,room.matchId) : null,
      matchBusted:bankruptcies(match),canSettle:host && !!patch.hand?.ended && !room.rematch,
      canInvite:!room.hand && !!room.invite && room.members.length < room.limit});
    const previous = this.data.match;
    if (matchMine?.reward > 0 && this.data.code === room.code && previous?.players[room.matchId] &&
        !previous.players[room.matchId].reward && room.hand) {
      this.showMatchReward(matchMine.reward,matchLeft[room.matchId]);
    }
    if (previous && this.data.code === room.code && previous.completed === match.completed && !room.rematch) {
      const absent = Object.values(match.players).filter(p=>p.exit==="timeout" && !previous.players[p.id]?.exit);
      if (absent.length) toast(absent.map(p=>p.name).join("、")+" 超时，已自动退赛");
    }
  },
  confirmMatchSettlement() {
    const room = this.room;
    if (!room?.match || !this.data.canSettle || this.data.busy) return;
    wx.showModal({title:"确认总结算？",confirmText:"确认结算",
      content:"已完成 "+room.match.completed+(this.data.holdem?" 手":" 局")+"，按剩余积分排名。结算后本场结束。",
      success:res=>{
        if (res.confirm && this.live() && this.data.canSettle && this.room?.code===room.code &&
            this.room.version===room.version) this.send("settle");
      }});
  },
  leaveMatch() {
    const room = this.room;
    if (!room?.match || this.data.busy) return;
    if (this.data.matchMine?.leaving) return toast("本轮结束后自动离场");
    const declining = !!(room.rematch && this.data.holdem && this.data.vote?.canReply);
    const cancel = !!(room.rematch && this.data.host);
    const leaving = this.data.sichuan
      ? (room.hand.turn >= 0 ? "系统将托管至本局结束，届时全桌" : "退赛后不足 4 人，全桌")
      : (cancel ? "将取消本次续局邀请，由下一位玩家接任房主。" : "") + (room.hand.turn >= 0 ? "当前手牌将弃牌，本轮结束后" : "离场时");
    wx.showModal({title:declining?"确定不继续吗？":"确认退赛？",confirmText:"确认退出",confirmColor:"#d34444",
      content:leaving + "按实际剩余积分结算，无法重新加入本场。",
      success:res => {
        if (res.confirm && this.live() && this.room?.code === room.code && this.room?.hand?.number === room.hand.number &&
            this.room.rematch?.id === room.rematch?.id) {
          if (declining && (!this.data.vote?.canReply || room.rematch.deadline <= Date.now()+this.offset)) return this.sync();
          this.setData({sheet:"",moreOpen:false});
          if (declining) this.send("respond",{yes:false});
          else this.send("leave");
        }
      }});
  },
  openMatchCenter() { navigateTo(wx, {url:"/packages/points/index"}); },
  openMatchLedger() { navigateTo(wx, {url:"/packages/points/index?view=history"}); },
  finishMatch(r, fromHistory = false) {
    const match = r.match, mine = match?.players[r.matchId];
    if (!mine || !mine.settled || (!mine.exit && !match.done)) return false;
    this.stopMatchGuide?.();
    const busted = bankruptcies(match);
    const animate = this.room?.hand && this.room.code === r.code && this.room.hand.turn >= 0 &&
      Object.keys(busted).length && !this.data.reduced && !this.data.motionClass;
    const frozen = animate ? {hand:this.data.hand, members:this.data.members, me:this.data.me, fx:this.data.fx,
      count:this.data.count, self:this.data.self, matchBusted:busted, match, matchMine:mine,
      matchLeft:Object.fromEntries(Object.values(match.players).map(p=>[p.id,p.balance]))} : {};
    const result = matchResult(r, this.data.holdem);
    const old = this.room?.code === r.code ? this.room : null;
    this.matchSettings = {
      title: r.title, limit: r.limit || old?.limit,
      ...(this.data.holdem ? r.rules || old?.rules : { cap:r.cap || old?.cap, betRule:r.betRule || old?.betRule }),
    };
    if (this.data.holdem) {
      if (!fromHistory) this.room = r;
      this.resetRoom(!fromHistory, { showResult: true });
      this.historyID = r.roomId;
    } else {
      this.clearRoom(r.code, false, { showResult: true });
      this.matchRecords = (r.records || old?.records || []).filter(h => h.number <= result.completed);
    }
    this.setData({...frozen, mode:animate ? "table" : "matchResult", matchIntent:null, matchMode:true,
      matchRules:false, matchStanding:null, matchResult:result, matchBalance:null, busy:false, sheet:"", moreOpen:false});
    this.loadMatchBalance();
    if (animate) this.matchTimer = setTimeout(() => this.revealMatch(), 3050);
    return true;
  },
  revealMatch() {
    clearTimeout(this.matchTimer);
    if (this.data.matchResult) this.setData({mode:"matchResult",hand:null,match:null,members:[],self:null,fx:null});
  },
  closeMatchResult() {
    this.matchRecords = this.historyID = this.matchSettings = null;
    this.setData({...emptyMatch, mode:"entry", tab:"create", matchBalance:null, totals:[], rounds:[], history:[], detail:null});
    this.finishGameSession();
    this.loadMatchBalance();
  },
  againMatch() {
    if (!this.data.matchResult || !this.canStartGame()) return;
    const settings = this.matchSettings;
    this.closeMatchResult();
    for (const [key, value] of Object.entries(settings)) {
      if (value != null) this.setCreateField(key, value);
    }
    if (this.data.holdem) this.setCreateField("password", String(100000 + Math.floor(Math.random() * 900000)));
  },
};
module.exports = { matchData, emptyMatch, matchMethods, standings };
