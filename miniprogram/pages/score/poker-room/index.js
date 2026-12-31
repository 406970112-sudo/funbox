const { navigateTo } = require("../../../utils/page-entry");
const { withTemplate } = require("../../../utils/template-host");
const { buildScoreShare } = require("../../../utils/invite");
const base=require('../../../utils/score-room-base');
const api=require('../../../utils/score-api');
const {parseYuanToCents}=require('../../../utils/score-format');
const {derivePoker,shouldRemind,pokerSettings,derivePokerMotion}=require('../../../utils/poker-state');
const {saveRecentScoreRoom}=require('../../../utils/score-session');
const {reduceMotionEnabled, setInteractionPreferences}=require('../../../utils/ui-motion');
const {SCORE_NOTICE_MS}=require('../../../utils/score-ux');
const {buildPokerChipStacks}=require('../../../utils/score-visuals');
const haptics=require('../../../utils/haptics');
const { dismissSheet, finishSheetClose } = require('../../../utils/sheet-motion');
const POKER_MOTION_DURATION = 960;
const LOOK_HOLD_MS = 400;
const emptyRaise = {raiseTurn:'', raiseBase:'', raiseCostPoints:0};

// 同一轮的成员更新和断线重连保留草稿。轮询可能跳过中间的行动，不能只比当前玩家。
function raiseTurnKey(room, poker) {
 const hand = poker?.hand;
 // 房主等待邀请码时，房间快照可能已经更新，牌桌视图仍停留在上一场。
 if (room?.status !== 'active' || !hand?.id || room.currentZhaJinHuaHand?.id !== hand.id ||
     poker.betweenHands || !poker.canRaise) return '';
 return JSON.stringify([room.id, hand.id, hand.currentTurnParticipantId, hand.circleNumber,
  hand.actions?.length || 0, hand.currentBetPoints, poker.canLook, poker.settings.maxBetPoints]);
}

function raiseFields(poker, raiseBase) {
 const points = Number(raiseBase);
 const seen = poker.seats.find(player => player.isSelf)?.seen;
 return {raiseBase, raiseCostPoints:Number.isSafeInteger(points) && points > 0 ? points * (seen ? 2 : 1) : 0};
}

function confirm(title,content){return new Promise(resolve=>wx.showModal({title,content,confirmColor:'#2d5bff',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));}

function chipFlight(anchor, pot, seat) {
 if (!anchor || !pot?.width || !pot.height || !seat?.width || !seat.height) return null;
 const fromX = seat.left + seat.width / 2;
 const fromY = seat.top + seat.height / 2;
 return {
  startX: fromX - anchor.left,
  startY: fromY - anchor.top,
  travelX: pot.left + pot.width / 2 - fromX,
  travelY: pot.top + pot.height / 2 - fromY,
 };
}

Page(withTemplate("score.pokerRoom", {...base,
 data:{...base.data,settlementRates:['0.1','0.5','1'],qrSize:78,poker:null,offline:false,sheet:'',targetId:'',outcome:'',winnerId:'',...emptyRaise,bonusSelections:[],bonusRows:[],bonusEnabled:false,expandedBonusId:'',bonusChecked:false,reducedMotion:false,potMotion:true,vibrate:true,pokerMotion:[],settingsDraft:{},vibrationKeys:[],pokerChipStacks:[[],[],[]],isPotCapped:false,lookHolding:false,lookState:'',pokerNotice:null},
 onLoad(options){
  if(wx.getWindowInfo){try{this.setData({windowWidth:wx.getWindowInfo().windowWidth});}catch(e){}}
  this.initMahjongMotion();
  const prefs=wx.getStorageSync('funboxPokerFeedback')||{};
  this.setData({potMotion:prefs.potMotion!==false});
  base.onLoad.call(this,options);
 },

 networkStateChanged() {
  base.networkStateChanged.call(this);
  if (this.writesPaused()) this.clearPokerMotion();
  this.scheduleVoteRefresh();
 },

 scheduleVoteRefresh() {
  clearTimeout(this.voteTimer);
  const vote = this.data.room?.currentZhaJinHuaHand?.showdownVote;
  if (!vote?.expiresAt || this.writesPaused()) return;
  // The server decides whether the vote has expired. Polling also covers clock skew.
  const delay = Date.parse(vote.expiresAt) - Date.now();
  if (!Number.isFinite(delay) || delay < -1000) return;
  this.voteTimer = setTimeout(() => {
   if (!this.writesPaused()) this.refreshRoom();
  }, Math.max(1000, Math.min(30000, delay) + 150));
 },

 clearChipMotion() {
  clearTimeout(this.pokerMotionTimer);
  this.pokerMotionTimer = null;
  this.pendingPokerMotion = null;
  if (this.data.pokerMotion.length) this.setData({pokerMotion: []});
 },

 clearPokerMotion() {
  this.clearChipMotion();
  this.cancelLookHold();
  clearTimeout(this._pokerNoticeTimer);
  this._pokerNoticeTimer = null;
  if (this.data.pokerNotice) this.setData({pokerNotice:null});
 },

 showPokerNotice(label, value, unit = '分') {
  if (this.writesPaused()) return;
  clearTimeout(this._pokerNoticeTimer);
  this.setData({pokerNotice:{label, value, unit, version:this.data.room.version}});
  this._pokerNoticeTimer = setTimeout(() => {
   this._pokerNoticeTimer = null;
   this.setData({pokerNotice:null});
  }, SCORE_NOTICE_MS);
 },

 canPlayPokerMotion() {
  return !this.realtimeMotionBaseline && !this.writesPaused() && !this.data.reducedMotion && !reduceMotionEnabled();
 },

 updatePokerMotion(previous, room) {
  const matchesRoom = () => this.data.room?.id === room.id && Number(this.data.room?.version) === Number(room.version);
  if (!matchesRoom()) return;
  if (previous?.id === room.id && Number(previous.version) === Number(room.version)) return;
  if (this.realtimeMotionBaseline || this.writesPaused()) return;
  const effect = derivePokerMotion(previous, room, {potMotion: this.data.potMotion});
  if (!effect) return;
  if (effect.pot && effect.actorId === this.currentParticipantId(room) && effect.actionType !== 'compare_pay') {
   this.showPokerNotice(effect.actionType === 'raise' ? '已加注' : '已跟注', effect.pot.deltaPoints);
  }
  if (!this.canPlayPokerMotion()) return;

  this.pendingPokerMotion = effect;
  const current = () => this.pendingPokerMotion === effect && matchesRoom() && this.canPlayPokerMotion();
  const show = (flight = null) => {
   if (!current()) return;
   this.setData({pokerMotion: [{...effect, flight}]});
   this.pokerMotionTimer = setTimeout(() => this.clearChipMotion(), POKER_MOTION_DURATION);
  };
  if (!effect.pot || !Number.isSafeInteger(effect.sourcePosition) || !wx.nextTick || !wx.createSelectorQuery) {
   show();
   return;
  }

  wx.nextTick(() => {
   if (!current()) return;
   const query = wx.createSelectorQuery();
   query.select('#poker-motion-anchor').boundingClientRect();
   query.select('#poker-pot-values').boundingClientRect();
   query.select(`#poker-seat-number-${effect.sourcePosition}`).boundingClientRect();
   query.exec(results => {
    const [anchor, pot, seat] = results || [];
    show(chipFlight(anchor, pot, seat));
   });
  });
 },

 updatePoker() {
  if (!this.data.room) return;
  const id = this.currentParticipantId(this.data.room);
  const poker = derivePoker(this.data.room, id, {
   offline: this.data.offline || this.data.networkSyncing,
   busy: this.data.busy || !!this.data.lookState,
   width: this.data.windowWidth,
  });
  const pokerChipStacks = buildPokerChipStacks(poker.hand?.potPoints, poker.settings.antePoints);
  this.setData({poker, pokerChipStacks, isPotCapped: poker.isPotCapped});
 },
 async applyRoom(room){
  const old=this.data.room;if(old&&old.id===room.id&&room.version<old.version)return false;
  const suppressMotion = this.motionResuming || this.realtimeMotionBaseline;
  if (this.pageVisible !== false && this.pageActive !== false && !this.data.offline) this.motionResuming = false;
  if(old&&old.id===room.id&&old.version===room.version&&!this.data.loading&&this.data.poker?.betweenHands){saveRecentScoreRoom(room,this.credential);this.lastRoomSyncAt=Date.now();this.maybeBindParticipantAccount();return false;}
  if (old?.id !== room.id || Number(old?.version) !== Number(room.version)) this.clearPokerMotion();
  const id=this.currentParticipantId(room);
  if (this.data.sheet === 'raise' && this.data.raiseTurn !== raiseTurnKey(room, derivePoker(room, id))) {
   const closing = this.data.closingSheet === 'sheet';
   if (closing) finishSheetClose(this);
   this.setData({sheet:'', ...emptyRaise});
   if (!closing) this.showRoomToast('牌局已变化，已取消本次加注', 'info');
  }
  const liveBeforeApply = !suppressMotion && !this.writesPaused();
  const generation = this.networkGeneration || 0;
  const remind=shouldRemind(old,room,id),key=room.currentZhaJinHuaHand?`${room.currentZhaJinHuaHand.id}:${(room.currentZhaJinHuaHand.actions||[]).length}`:'';
  await base.applyRoom.call(this,room);this.updatePoker();
  if (this.data.room?.id !== room.id || this.data.room.version !== room.version) return false;
  const live = liveBeforeApply && generation === (this.networkGeneration || 0) && !this.writesPaused();
  if (this.pendingLook) this.reconcileLook(room, live);
  if (remind && live && !this.remindedKeys?.has(key)) {
   this.remindedKeys = this.remindedKeys || new Set();
   this.remindedKeys.add(key);
   haptics.remindTurn();
  }
  const h=room.currentZhaJinHuaHand,oldH=old&&old.currentZhaJinHuaHand;
  const ownsPaidComparison = h && h.phase === 'comparing' && h.pendingComparison?.actorParticipantId === id;
  const sameHand = oldH && h && oldH.id === h.id;
  this.scheduleVoteRefresh();
  if (this.data.settlementOpen && !this.data.poker.betweenHands) this.setData({settlementOpen:false});
  if (h?.showdownVote && h.showdownVote.version !== oldH?.showdownVote?.version && this.data.poker.canVote) {
    this.setData({sheet:''});
  }
  // Transport state disables submission, but must not discard a valid draft.
  const paymentDraftValid = sameHand && derivePoker(room, id).canCompare;
  if (ownsPaidComparison) {
    const newlyPaid = !sameHand || oldH.phase !== 'comparing';
    if (newlyPaid || this.data.sheet === 'comparePay') this.setData({sheet: 'compare'});
  } else if (this.data.sheet === 'compare' || (this.data.sheet === 'comparePay' && !paymentDraftValid)) {
    this.setData({sheet: '', targetId: '', outcome: ''});
  }
  if(!oldH||oldH.id!==(h&&h.id)||oldH.phase!==(h&&h.phase))this.setData({bonusSelections:[],bonusEnabled:false,expandedBonusId:'',bonusChecked:false,winnerId:''});
  this.updateBonusRows();
  if(this.data.poker.ended)this.setData({sheet:''});
  if (liveBeforeApply && generation === (this.networkGeneration || 0)) this.updatePokerMotion(old, room);
  return true;
 },
 async ensureInviteToken(){return base.ensureInviteToken.call(this);},
 async confirmCurrent(title,content){
  if(this.data.busy||this.confirmationPending||this.writesPaused())return false;
  const reviewed=this.data.room;this.confirmationPending=true;this.setData({busy:true,errorMessage:''});this.updatePoker();
  try{const ok=await confirm(title,content);if(!ok)return false;if(this.writesPaused()){this.setData({errorMessage:'网络中断或尚未完成同步，请稍后重试。'});return false;}if(!this.data.room||this.data.room.id!==reviewed?.id||this.data.room.version!==reviewed?.version){this.setData({errorMessage:'牌局已经变化，请重新核对后操作。'});return false;}return true;}
  finally{this.confirmationPending=false;this.setData({busy:false});this.updatePoker();}
 },
 async runMutation(fn){if(this.data.busy||this.confirmationPending||this.writesPaused()||!this.data.room)return;this.setData({busy:true,errorMessage:''});this.updatePoker();try{await this.applyRoom(await fn());}catch(e){if(e.snapshot)await this.applyRoom(e.snapshot);else await this.refreshRoom();this.setData({errorMessage:api.getScoreErrorMessage(e)});}finally{this.setData({busy:false});this.updatePoker();}},
 async startHand(){
  if(!this.data.poker.canStart)return;
  const generation=this.networkGeneration||0;
  await this.runMutation(async()=>{
   let room=this.data.room;
   if(room.status==='waiting')room=await api.startScoreRoom(this.credential,room);
   // Starting the room and starting a hand are separate writes. A recovered
   // connection still invalidates this old intent; only a fresh tap may retry.
   if(this.writesPaused()||generation!==(this.networkGeneration||0))throw new Error('牌局同步状态已变化，请核对最新记录后重新开场。');
   return api.startPokerHand(this.credential,room);
  });
 },
 act(input){const h=this.data.poker.hand;if(!h)return;return this.runMutation(()=>api.pokerAction(this.credential,this.data.room,h.id,input));},
 follow(){if(this.data.poker.canAct)return this.act({actionType:'follow'});},
 startLookHold(event) {
  if (!this.data.poker?.canLook || this.data.busy || this.data.lookState || this.writesPaused()) return;
  this.cancelLookHold();
  if (event?.touches?.length > 1) return;
  const point = event?.touches?.[0];
  const hold = {point, version:this.data.room.version, hand:this.data.poker.hand.id};
  this._lookHold = hold;
  this.setData({lookHolding:true});
  if (point && wx.createSelectorQuery) {
   const query = wx.createSelectorQuery();
   query.select('#poker-look-hold').boundingClientRect();
   query.exec(results => {
    if (this._lookHold === hold) hold.bounds = results?.[0];
   });
  }
  haptics.tapLight();
  this._lookHoldTimer = setTimeout(() => {
   if (this._lookHold !== hold) return;
   this.cancelLookHold();
   if (this.data.room.version !== hold.version || this.data.poker?.hand?.id !== hold.hand) return;
   this.look();
  }, LOOK_HOLD_MS);
 },
 moveLookHold(event) {
  const hold = this._lookHold;
  if (!hold) return;
  const point = event.touches?.[0];
  if (!point || event.touches.length !== 1 || point.identifier !== hold.point?.identifier) {
   this.cancelLookHold();
   return;
  }
  const {clientX:x, clientY:y} = point;
  const rect = hold.bounds;
  // During the async layout query err on the side of cancelling a drag.
  const outside = rect
   ? x < rect.left || x > rect.right || y < rect.top || y > rect.bottom
   : !hold.point || Math.abs(x-hold.point.clientX) > 12 || Math.abs(y-hold.point.clientY) > 12;
  if (outside) this.cancelLookHold();
 },
 cancelLookHold() {
  clearTimeout(this._lookHoldTimer);
  this._lookHoldTimer = null;
  this._lookHold = null;
  if (this.data.lookHolding) this.setData({lookHolding:false});
 },
 async look() {
  if (!this.data.poker?.canLook || this.data.busy || this.data.lookState || this.writesPaused()) return;
  const room = this.data.room;
  const pending = {roomId:room.id, handId:this.data.poker.hand.id, actor:this.currentParticipantId(room), version:room.version};
  this.pendingLook = pending;
  this.setData({lookState:'sending',busy:true,errorMessage:''});
  this.updatePoker();
  try {
   await this.applyRoom(await api.pokerAction(this.credential,room,pending.handId,{actionType:'look'}));
   if (this.pendingLook === pending) this.setData({lookState:'unknown'});
  } catch (error) {
   if (this.pendingLook !== pending) return;
   if (error.snapshot) await this.applyRoom(error.snapshot);
   if (this.pendingLook !== pending) return;
   if (error.isNetworkError || error.statusCode >= 500 || error.statusCode === 408) {
    this.setData({lookState:'unknown'});
   } else {
    this.pendingLook = null;
    this.setData({lookState:'',errorMessage:api.getScoreErrorMessage(error)});
   }
  } finally {
   this.setData({busy:false});
   this.updatePoker();
  }
 },
 reconcileLook(room, live) {
  const pending = this.pendingLook;
  const hand = room.currentZhaJinHuaHand;
  const sameHand = room.id === pending.roomId && hand?.id === pending.handId && room.status === 'active' &&
    this.currentParticipantId(room) === pending.actor;
  if (sameHand && room.version <= pending.version) return;
  const seen = sameHand && hand.players?.some(player => player.participantId === pending.actor && player.seen);
  this.pendingLook = null;
  this.setData({lookState:''});
  this.updatePoker();
  if (live && seen && hand.phase === 'betting') {
   haptics.notifySuccess();
   this.showPokerNotice('已看牌，跟注', this.data.poker.followPoints);
  }
  else if (live && sameHand && !seen) this.showRoomToast('牌局已变化，请重新核对','info');
 },
 async checkLookState() {
  if (this.data.lookState !== 'unknown' || this.data.busy || this.writesPaused()) return;
  this.setData({lookState:'checking'});
  const ok = await this.refreshRoom();
  if (this.data.lookState !== 'checking') return;
  if (!ok || this.writesPaused()) return this.setData({lookState:'unknown'});
  // No state change. A late response cannot mutate this version twice.
  this.pendingLook = null;
  this.setData({lookState:''});
  this.updatePoker();
  this.showRoomToast('当前仍为闷牌，长按可重新确认','info');
 },
 async fold() {
  const poker = this.data.poker;
  if (!poker.canAct) return;
  let message = '已投入分数留在积分池，退出本场行动。';
  if (poker.hasBonuses) {
   const eligible = poker.bonusPlayers.some(p => p.isSelf);
   message += eligible ? '仍可领取喜钱，也要支付其他人的喜钱。' : '本场不能领取喜钱，仍要支付其他人的喜钱。';
  }
  if (await this.confirmCurrent('确认弃牌？', message)) return this.act({actionType:'fold'});
 },
 openRaise() {
  const {room, poker} = this.data;
  const raiseTurn = raiseTurnKey(room, poker);
  if (!raiseTurn || this.writesPaused()) return;
  this.setData({sheet:'raise', raiseTurn, ...raiseFields(poker, String(poker.hand.currentBetPoints + 1))});
 },
 isCurrentRaise(event) {
  const {sheet, closingSheet, raiseTurn, poker} = this.data;
  const turn = event?.currentTarget?.dataset?.turn;
  return sheet === 'raise' && !closingSheet && !!poker?.hand && !!raiseTurn && (turn === undefined || turn === raiseTurn);
 },
 confirmRaise(event) {
  const {room, poker, raiseTurn, raiseBase} = this.data;
  if (!this.isCurrentRaise(event) || this.writesPaused() || raiseTurn !== raiseTurnKey(room, poker)) return;
  const points = Number(raiseBase);
  if (!Number.isSafeInteger(points) || points <= poker.hand.currentBetPoints || points > poker.settings.maxBetPoints) {
   return this.setData({errorMessage:'新基准需高于当前基准且不超过封顶。'});
  }
  this.setData({sheet:'', ...emptyRaise});
  return this.act({actionType:'raise', points});
 },
 openCompare(){if(this.data.poker.canCompare)this.setData({sheet:'comparePay'});},
 async payCompare(){if(!this.data.poker.canCompare)return;return this.act({actionType:'compare_pay'});},
 selectTarget(e){if(this.data.poker.comparePending)this.setData({targetId:e.currentTarget.dataset.id,outcome:''});},
 selectOutcome(e){this.setData({outcome:e.currentTarget.dataset.value});},
 async confirmCompare(){const p=this.data.poker;if(!p.comparePending||!p.compareTargets.some(t=>t.id===this.data.targetId)||!['win','lose','tie'].includes(this.data.outcome))return;if(await this.confirmCurrent('已现场核对比牌结果？','同大小主动方输；本次只记录结果，不会再次扣分。'))return this.act({actionType:'compare_result',targetParticipantId:this.data.targetId,outcome:this.data.outcome});},
 async proposeShowdown() {
  if (!this.data.poker.canPropose) return;
  if (await this.confirmCurrent('申请全场比牌？', '不扣分。30 秒内所有在局玩家同意才开牌，有人不同意或超时则由你继续行动。')) {
   return this.act({actionType:'showdown_propose'});
  }
 },
 voteShowdown(event) {
  const {outcome, version} = event.currentTarget.dataset;
  const poker = this.data.poker;
  if (!poker.canVote || Number(version) !== poker.hand.showdownVote.version || !['agree','reject'].includes(outcome)) return;
  return this.act({actionType:'showdown_vote', outcome});
 },
 selectWinner(e){this.setData({winnerId:e.currentTarget.dataset.id});},
 async confirmShowdown(){if(!this.data.isHost||this.data.poker.phase!=='showdown'||!this.data.poker.showdownPlayers.some(p=>p.id===this.data.winnerId))return;if(await this.confirmCurrent('确认现场开牌赢家？','请核对实体牌。并列时先按桌上约定确认唯一赢家，再记录。'))return this.act({actionType:'showdown',winnerParticipantId:this.data.winnerId});},
 updateBonusRows(){this.setData({bonusRows:this.data.poker.bonusPlayers.map(p=>({...p,selectedKind:(this.data.bonusSelections.find(b=>b.participantId===p.id)||{}).kind||''}))});},
 enableBonuses(){if(!this.data.isHost||this.data.poker.phase!=='bonus'||!this.data.poker.canRegisterBonus||this.data.busy||this.data.offline||this.data.networkSyncing)return;this.setData({bonusEnabled:true});},
 disableBonuses(){if(!this.data.isHost||this.data.busy||this.data.offline||this.data.networkSyncing)return;this.setData({bonusEnabled:false,bonusSelections:[],expandedBonusId:'',bonusChecked:false});this.updateBonusRows();},
 toggleBonusPlayer(e){if(!this.data.isHost||!this.data.bonusEnabled||this.data.busy||this.data.offline||this.data.networkSyncing)return;const id=e.currentTarget.dataset.id;if(!this.data.poker.bonusPlayers.some(p=>p.id===id))return;this.setData({expandedBonusId:this.data.expandedBonusId===id?'':id});},
 chooseBonus(e){if(!this.data.isHost||!this.data.bonusEnabled||this.data.poker.phase!=='bonus'||this.data.busy||this.data.offline||this.data.networkSyncing)return;const id=e.currentTarget.dataset.id,kind=e.currentTarget.dataset.kind;if(!['','baozi','shunjin'].includes(kind)||!this.data.poker.bonusPlayers.some(p=>p.id===id))return;const entries=this.data.bonusSelections.filter(b=>b.participantId!==id);if(kind)entries.push({participantId:id,kind});this.setData({bonusSelections:entries,bonusChecked:false,expandedBonusId:''});this.updateBonusRows();},
 toggleBonusCheck(){if(!this.data.isHost||!this.data.bonusEnabled||this.data.busy||this.data.offline||this.data.networkSyncing)return;this.setData({bonusChecked:!this.data.bonusChecked});},
 async confirmBonus(e) {
  if (!this.data.isHost || this.data.poker.phase !== 'bonus') return;
  const none = e.currentTarget.dataset.none;
  if (!none && (!this.data.bonusEnabled || !this.data.bonusChecked)) return this.setData({errorMessage:'请先确认已现场核对牌型与本场所有喜钱。'});
  const bonuses = none ? [] : this.data.bonusSelections;
  if (!await this.confirmCurrent(none ? '确认本场无喜钱？' : '确认喜钱入账？', '喜钱与本场输赢无关，本场冻结名单内其他所有人支付，包含已弃牌玩家。')) return;
  await this.runMutation(() => api.confirmPokerBonuses(this.credential, this.data.room, this.data.poker.hand.id, bonuses));
  if (bonuses.length && !this.data.errorMessage && !this.writesPaused() && this.data.poker.betweenHands) {
   haptics.notifySuccess();
   this.showPokerNotice('已为', bonuses.length, '人登记喜钱');
  }
 },
 openSheet(e){if(this.data.busy)return;const sheet=e.currentTarget.dataset.sheet;if(sheet==='members'&&this.data.isHost)return this.openMemberPanel();if(sheet==='settings'){const s=this.data.room.zhaJinHuaSettings;this.setData({settingsDraft:{baoziBonusPoints:0,shunjinBonusPoints:0,...s}});}this.setData({sheet});},
 closeSheet(event) {
  if (this.data.busy) return;
  dismissSheet(this, event, 'sheet', this.data.sheet === 'raise' ? {sheet:'', ...emptyRaise} : {sheet:''});
 },
 field(e) {
  const {field} = e.currentTarget.dataset;
  if (field === 'raiseBase') {
   if (!this.isCurrentRaise(e)) return;
   this.setData({...raiseFields(this.data.poker, e.detail.value), errorMessage:''});
   return;
  }
  this.setData({[field]:e.detail.value, errorMessage:''});
 },
 async memberAction(e){const {id,action}=e.currentTarget.dataset;if(!this.data.poker.betweenHands)return;if(['leave','offer_host'].includes(action)&&!await this.confirmCurrent(action==='leave'?'确认离场？':'转让房主？','身份、累计分数与历史保留。房主转让需对方接受后生效。'))return;return this.runMutation(()=>api.managePokerMember(this.credential,this.data.room,id,action));},
 async saveSettings() {
  if (!this.data.poker.canManage) return;
  try {
   const settings = pokerSettings(this.data.settingsDraft);
   await this.runMutation(() => api.updatePokerSettings(this.credential, this.data.room, settings));
   if (!this.data.errorMessage) this.setData({sheet:''});
  } catch (error) {
   this.setData({errorMessage:error.message});
  }
 },
 async cancelHand(){const p=this.data.poker;if(!this.data.isHost||!p.hand||p.betweenHands||p.ended||this.data.busy||this.data.offline)return;const reviewed=this.data.room,handId=p.hand.id;if(await this.confirmCurrent('撤销本场？','全部本场投入和喜钱不入账，累计历史保留。仅用于现场牌局无法继续的情况。'))await this.runMutation(()=>api.cancelPokerHand(this.credential,reviewed,handId));},
 openSettlement() {
  if (!this.data.poker.canManage || this.data.room.status !== 'active' || this.writesPaused()) return;
  this.setData({sheet:''});
  base.openSettlement.call(this);
 },
 chooseSettlementRate(event) {
  const rate = event.currentTarget.dataset.rate;
  if (this.data.settlementOpen && !this.data.busy && this.data.settlementRates.includes(rate)) {
   this.updateSettlementPreview(rate);
  }
 },
 updateSettlementPreview(value) {
  base.updateSettlementPreview.call(this, value);
  const cents = parseYuanToCents(value);
  if (!cents) {
   this.setData({settlementRateError:'每分可设 0.01～10000 金币，最多两位小数。'});
  } else if (this.data.settlementRows.some(row => !Number.isSafeInteger(row.totalPoints * cents))) {
   this.setData({settlementRateValid:false, settlementRateError:'预计金币数过大，请调低换算比例。'});
  }
 },
 async confirmSettlement() {
  if (!this.data.poker.canManage || !this.data.settlementRateValid) return;
  try {
   await base.confirmSettlement.call(this);
  } finally {
   // A conflict can replace the room while the base handler still holds its busy lock.
   this.updatePoker();
  }
 },
 togglePreference(event) {
  const field = event.currentTarget.dataset.field;
  const enabled = !!event.detail.value;
  if (field === 'potMotion') {
   const previous = wx.getStorageSync('funboxPokerFeedback') || {};
   try {
    wx.setStorageSync('funboxPokerFeedback',{...previous,potMotion:enabled});
    this.setData({potMotion:enabled});
    this.clearChipMotion();
   } catch (_) {
    this.showRoomToast('偏好未保存，请稍后重试','warn');
   }
   return;
  }
  if (field === 'vibrate') setInteractionPreferences({turnReminder:enabled});
  else if (field === 'reducedMotion') {
   setInteractionPreferences({motion:enabled ? 'light' : 'full'});
   this.clearPokerMotion();
  }
  this.initMahjongMotion();
 },
 openPokerCreate(){const name=encodeURIComponent(this.data.room?.name||'');const nick=encodeURIComponent(this.data.self?.displayName||'');navigateTo(wx, {url:`/pages/score/poker/index?roomName=${name}&hostNickname=${nick}`});},
 onShareAppMessage() {
  const { room, previewRoom, inviteToken } = this.data;
  return buildScoreShare("zhajinhua", { roomName: room?.name || previewRoom?.name, inviteToken });
 },
}));
