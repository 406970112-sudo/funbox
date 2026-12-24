const { seatAvatar } = require("../table/avatars");
const { request } = require("../../../utils/request");
const { navigateTo } = require("../../../utils/page-entry");
const emptyMatch = { match: null, matchResult: null, matchBusted: {}, matchLeft: {}, matchWait: 0, matchMine: null };
const matchData = { ...emptyMatch, matchMode:false, matchIntent:null, matchBalance:null, matchHeld:0, matchRules:false };
const toast = title => wx.showToast({title, icon:"none"});

function standings(match, me) {
  const rows = Object.values(match.players).sort((a,b) => b.balance - a.balance || a.id - b.id);
  let rank = 0;
  return rows.map((p,i) => {
    if (!i || p.balance !== rows[i-1].balance) rank = i+1;
    const delta = p.balance - p.initial;
    return {...p, ...seatAvatar(p), rank, mine:p.id === me, net:(delta > 0 ? "+" : "") + delta};
  });
}
function bankruptcies(m) {
  const out = {};
  for (const p of Object.values(m.players)) {
    if (p.exit === "out" && p.exitHand === m.completed) out[p.id] = true;
  }
  return out;
}

const matchMethods = {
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
      matchLeft[p.id] = match.players[p.id].balance - (room.hand.turn >= 0 ? p.paid : 0);
    }
    Object.assign(patch,{match,matchMine,matchLeft,matchMode:true,matchIntent:null,
      matchStanding:this.data.matchStanding && !patch.hand?.mine?.acting && !patch.hand?.legal ? standings(match,room.matchId) : null,
      matchBusted:bankruptcies(match),matchWait:Math.max(0,Math.ceil(((match.nextAt || 0)-room.now)/1000)),
      canSettle:false,canInvite:!room.hand && !!room.invite && room.members.length < room.limit});
  },
  tickMatch() {
    if (!this.room?.match?.nextAt || !this.data.matchWait) return;
    const n = Math.max(0,Math.ceil((this.room.match.nextAt - Date.now() - this.offset)/1000));
    if (n !== this.data.matchWait) this.setData({matchWait:n});
  },
  nextMatch() {
    if (!this.room?.match || this.data.matchWait || this.data.busy) return;
    this.setData({sheet:"", moreOpen:false});
    return this.send("next");
  },
  leaveMatch() {
    const room = this.room;
    if (!room?.match || this.data.busy) return;
    if (this.data.matchMine?.leaving) return toast("本轮结束后自动离场");
    wx.showModal({title:"确认退赛？",confirmText:"退赛",confirmColor:"#d34444",
      content:(room.hand.turn >= 0 ? "当前手牌将弃牌，本轮结束后" : "离场时") + "按净输赢结算，无法重新加入本场。",
      success:res => {
        if (res.confirm && this.room?.code === room.code && this.room?.hand?.number === room.hand.number) {
          this.setData({sheet:"",moreOpen:false});
          this.send("leave");
        }
      }});
  },
  openMatchCenter() { navigateTo(wx, {url:"/packages/points/index"}); },
  openMatchLedger() { navigateTo(wx, {url:"/packages/points/index?view=history"}); },
  showLastMatchHand() {
    const {mine,completed}=this.data.matchResult;
    wx.showModal({ title:"第 " + (mine.exitHand || completed) + (this.data.holdem ? " 手" : " 局") + "明细",
      content:"实际投入 " + mine.lastPaid + " 分，分得底池 " + mine.lastAward +
        " 分，本轮净输赢 " + (mine.lastAward - mine.lastPaid) + " 分。", showCancel:false,confirmText:"知道了" });
  },
  finishMatch(r) {
    const match = r.match, mine = match?.players[r.matchId];
    if (!mine || !mine.settled || (!mine.exit && !match.done)) return false;
    const busted = bankruptcies(match);
    const animate = this.room?.hand && this.room.code === r.code && this.room.hand.turn >= 0 &&
      Object.keys(busted).length && !this.data.reduced && !this.data.motionClass;
    const frozen = animate ? {hand:this.data.hand, members:this.data.members, me:this.data.me, fx:this.data.fx,
      count:this.data.count, self:this.data.self, matchBusted:busted, match, matchMine:mine,
      matchLeft:Object.fromEntries(Object.values(match.players).map(p=>[p.id,p.balance]))} : {};
    const rows = standings(match,r.matchId);
    const result = {title:r.title,completed:match.completed, done:!!match.done, rows, mine:rows.find(p=>p.mine)};
    if (this.data.holdem) { this.room = r; this.resetRoom(true); }
    else this.clearRoom(r.code);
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
    this.setData({...emptyMatch, mode:"entry", tab:"create", matchBalance:null});
    this.loadMatchBalance();
  },
};
module.exports = { matchData, emptyMatch, matchMethods, standings };
