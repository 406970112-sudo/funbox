const {withTemplate} = require('../../../utils/template-host');
const {getInteractionPreferences} = require('../../../utils/ui-motion');
const E = require('./engine');
const {view,makeRun,advance,summary,roster,ACTS} = require('./session');
const {posterData} = require('./poster');
const Audio = require('./sound');
const room = require('./room/index');
const online = require('./online');
const {storage, owner} = require('../../../utils/joker-storage');
const {getStoredUser} = require('../../../utils/auth');
const {recordRecentTool} = require('../../../utils/discover-entries');
const {PAGE} = require('../../../utils/joker-link');
const {withPlacement} = require('../../../utils/template-share');

function top() { if (wx.pageScrollTo) wx.pageScrollTo({scrollTop:0,duration:0}); }
function data(e) { return e.currentTarget.dataset; }
const buttons = [
  {key:'effects',title:'牌桌音效',desc:'选牌、换牌与过关提示'},
  {key:'music',title:'背景音乐',desc:'使用棋牌房间的配乐'},
  {key:'haptics',title:'触感反馈',desc:'选中、出牌与过关时轻振'},
  {key:'motion',title:'精致动效',desc:'发牌、伙伴连击、点灯与彩带'},
];
const sheets = {
  more:'牌桌菜单', settings:'音画设置', rules:'玩法规则', album:'小丑图鉴', partner:'伙伴顺序',
  history:'我的对局', record:'对局详情', deck:'剩余牌堆', standings:'对局战绩', log:'本局回放',
  replace:'替换伙伴', quit:'离开牌桌', reset:'重新开始', account:'我的昵称', detail:'计分明细',
  challenge:'同牌挑战', abandon:'结束本局',
};
const difficulties = [
  {id:'practice',label:'练习',plays:5,swaps:3,targets:E.targets('practice')},
  {id:'standard',label:'标准',plays:4,swaps:2,targets:E.targets('standard')},
];

Page(withTemplate('game.joker', {
  data:{
    ...room.data, submitting:false, syncError:false,
    mode:'entry', sheet:'', nickname:'小玩家', players:[], motion:true, sort:'rank', busy:false, ids:[],
    prefs:{}, buttons, history:[], acts:ACTS, roster, hands:E.HANDS.slice().reverse(),
    difficulties, level:difficulties[1], confetti:0, notify:0, message:'', tone:'info',
    dots:[0,1,2,3,4,5,6,7], posterOpen:false, posterRows:[], posterRoom:null,
  },
  ...room.methods,
  ...online,
  onLoad(options) {
    this.audio = new Audio(() => this.music());
    this.loadPlayer();
    this.roomLoad(options);
    if (!options.invite && !options.scene && !options.resume && /^\d{1,16}$/.test(options.seed || '') &&
        Number.isSafeInteger(Number(options.seed)) && Number(options.seed) > 0) {
      const level = difficulties[options.level === 'practice' ? 0 : 1];
      this.setData({level, challenge:Number(options.seed), challengeScore:/^\d{1,6}$/.test(options.score || '') ? Number(options.score) : 0});
      this.panel('challenge');
    }
  },
  loadPlayer() {
    this.storageWarning = false;
    this.store = storage(owner());
    const device = getInteractionPreferences();
    const {saved, history, best, prefs:local} = this.store.load();
    this.saved = saved;
    const prefs = {effects:true, music:false, haptics:device.haptics, motion:device.motion === 'full', ...local};
    const name = this.store.id !== 'guest' && getStoredUser()?.displayName;
    this.audio.settings = prefs;
    this.setData({
      prefs, motion:prefs.motion, nickname:prefs.name || name || '小玩家', sort:prefs.sort || 'rank',
      history, best, saved:this.describeSave(), record:null, editName:'', posterOpen:false, posterRoom:null, posterRows:[],
    });
  },
  onShow() {
    if (this.visible) return;
    this.visible = true;
    if (this.store.id !== owner()) {
      this.dismissEffects();
      this.run = this.pendingSolo = null;
      this.setData({mode:'entry', sheet:'', log:[], s:null, report:null, match:null, standings:[], busy:false});
      this.loadPlayer();
    }
    recordRecentTool('joker');
    this.roomShow();
    this.music();
  },
  onHide() {
    this.visible = false;
    this.roomHide();
    this.stopSending();
    this.cancelDrag();
    this.finishFx();
    this.audio.stopAll();
  },
  onUnload() { this.roomUnload(); },
  onShareAppMessage() {
    const invite = this.roomShare();
    if (invite) return invite;
    const {mode,s,report,match} = this.data;
    const path = withPlacement(PAGE, this._tplPlacement || 'home');
    if (mode === 'final' && report && !report.left && (!match || match.done)) {
      return {title:'我在小丑牌巡演拿到 ' + report.total + ' 分，同一副牌你能拿多少？',
        path:path + '&seed=' + s.seed + '&score=' + report.total + '&level=' + s.difficulty};
    }
    return {title:'小丑牌 · 一起点亮四盏花色灯', path};
  },
  stop() {},
  toast(text, tone = 'info') { this.setData({message:text, tone, notify:this.data.notify + 1}); },
  sound(name) { if (this.visible && this.data.prefs.effects) this.audio.play(name); },
  music() {
    if (this.visible && this.data.prefs.music && ['table','shop'].includes(this.data.mode)) this.audio.play('lucky-streak','music');
    else this.audio.stop('music');
  },
  vibrate(type = 'light') {
    if (this.visible && this.data.prefs.haptics && wx.vibrateShort) wx.vibrateShort({type, fail() {}});
  },
  setPreference(patch) {
    const prefs = {...this.data.prefs,...patch};
    this.setData({prefs, motion:prefs.motion});
    this.audio.settings = prefs;
    if (!this.store.write('prefs',prefs)) this.toast('偏好仅本次有效','warn');
  },
  preference(e) {
    const key = data(e).key;
    this.setPreference({[key]:e.detail.value});
    if (key === 'music') this.music();
    if (key === 'effects') e.detail.value ? this.sound('tap') : this.audio.stop('fx');
    if (key === 'haptics') this.vibrate();
    if (key === 'motion' && e.detail.value) this.celebrate();
  },
  panel(name, patch = {}) {
    this.setData({sheet:name, title:sheets[name], ...patch});
  },
  open(e) {
    if (this.data.busy || this.data.submitting) return;
    const name = data(e).sheet;
    if (name === 'more' && this.data.sheet === 'more') return this.close();
    this.panel(name, name === 'account' ? {editName:this.data.nickname} : {});
  },
  close() { this.setData({sheet:''}); },
  editNickname(e) { this.setData({editName:e.detail.value}); },
  confirmName() {
    const name = this.data.editName.trim();
    if (!name) return this.toast('请填写昵称','warn');
    this.setPreference({name});
    this.setData({nickname:name,sheet:''});
  },
  showRules() { if (!this.data.busy && !this.data.submitting) this.panel('rules'); },
  showRecord(e) { this.panel('record',{record:this.data.history[data(e).i]}); },
  poster() {
    const report = this.data.sheet === 'record' ? this.data.record : this.data.report;
    const player = report.standings.find(p => p.mine);
    this.setData({...posterData(report,player ? player.name : this.data.nickname),posterOpen:true});
  },
  closePoster() { this.setData({posterOpen:false}); },
  chooseLevel(e) { this.setData({level:difficulties[data(e).i]}); this.vibrate(); },
  friends() { if (!this.data.roomBusy && this.canStartGame()) this.roomOpen('create'); },
  describeSave() {
    const state = this.saved?.state;
    return state ? {act:state.act,total:state.total,market:state.phase === 'shop',mode:state.difficulty === 'standard' ? '标准' : '练习'} : null;
  },
  startSolo() { this.startOrConfirm(Date.now(), this.data.level.id); },
  acceptChallenge() { this.startOrConfirm(this.data.challenge, this.data.level.id, this.data.challengeScore); },
  startOrConfirm(seed, difficulty, versus) {
    if (this.data.roomBusy || !this.canStartGame()) return;
    this.pendingSolo = {seed,difficulty,versus};
    if (this.saved) this.panel('reset');
    else this.confirmStart();
  },
  confirmStart() {
    if (this.data.roomBusy || !this.pendingSolo || !this.canStartGame()) return;
    const {seed,difficulty,versus} = this.pendingSolo;
    this.pendingSolo = null;
    this.launch(makeRun(seed,difficulty,versus));
  },
  resume() { if (!this.data.roomBusy && this.saved && this.canStartGame()) this.launch(this.saved); },
  again() {
    if (this.data.roomBusy || !this.canStartGame()) return;
    if (this.run.match) {
      if (!this.run.match.done) return;
      this.roomExit();
      this.friends();
      return;
    }
    this.launch(makeRun(Date.now(),this.run.state.difficulty));
  },
  sameDeal() {
    if (this.data.roomBusy || !this.canStartGame()) return;
    const {state,match,versus} = this.run;
    if (match) {
      if (!match.done) return;
      this.roomExit();
    }
    this.startOrConfirm(state.seed,state.difficulty,versus);
  },
  launch(run) {
    this.run = run;
    this.setData({sheet:'',match:null,challenge:null,report:null,standings:[]});
    this.render(run.state);
    this.sound('deal');
    this.vibrate();
    top();
  },
  saveRun() {
    this.saved = this.run;
    if (!this.store.write('run',this.saved) && !this.storageWarning) {
      this.storageWarning = true;
      this.toast('空间不足，仅本次保留进度','warn');
    }
  },
  exitTable() {
    if (this.data.roomBusy) return;
    if (this.run?.match) return this.roomExit();
    this.backEntry();
  },
  backEntry() {
    this.stopSending();
    this.dismissEffects();
    this.audio.stopAll();
    if (this.store.id !== owner()) this.loadPlayer();
    this.run = this.drag = this.pendingSolo = null;
    this.setData({mode:'entry',sheet:'',busy:false,syncError:false,saved:this.describeSave(),match:null,
      report:null,posterOpen:false,log:[],standings:[],s:null,ids:[],peek:null,'room.waiting':false});
    this.finishGameSession();
  },
  abandon() {
    if (this.run.match) return this.roomLeave();
    this.saved = null;
    this.store.write('run',null);
    this.backEntry();
  },
  render(s) {
    // A guest may have signed in at the prop tray without leaving this page.
    if (this.run.match && this.store.id !== owner() && this.api.current()) this.loadPlayer();
    const mode = s.phase === 'play' ? 'table' : s.phase === 'shop' ? 'shop' : 'final';
    const {match, log, standings} = this.run;
    const changed = mode !== this.data.mode;
    const fields = {
      ...view(s,[],this.data.sort), mode, busy:false, fx:null, sheet:'', log, match:match || null,
      standings:standings || [], nextTarget:E.targets(s.difficulty)[s.act] || 0,
    };
    if (mode === 'final') {
      const report = summary(this.run);
      fields.report = report;
      if (!match) {
        this.saved = fields.saved = null;
        this.store.write('run', null);
      }
      if ((!match || match.done) && !report.left) {
        const history = [report,...this.data.history.filter(r => r.id !== report.id)].slice(0,15);
        Object.assign(fields,{history,best:Math.max(this.data.best,report.total)});
        if (report.total > this.data.best) this.store.write('best',report.total);
        if (!this.store.write('history',history)) this.toast('战绩仅本次有效','warn');
      }
    } else if (!match) this.saveRun();
    this.setData(fields);
    if (changed) { top(); this.music(); }
    if (changed && (mode === 'shop' || s.phase === 'won')) {
      this.celebrate();
      this.sound('win');
    }
  },
  celebrate() {
    if (this.data.motion && this.visible && getInteractionPreferences().celebration) this.setData({confetti:this.data.confetti+1});
  },
  select(ids, sort = this.data.sort) {
    const {cards,team,peek,lamps,ghost} = view(this.run.state,ids,sort);
    this.setData({cards,team,peek,lamps,ghost,ids,sort});
  },
  tapCard(e) {
    if (this.data.busy || this.data.submitting) return;
    if (this.swipeUntil && Date.now() < this.swipeUntil) return;
    const id = data(e).id;
    const ids = this.data.ids.slice();
    const i = ids.indexOf(id);
    if (i >= 0) ids.splice(i,1);
    else if (ids.length === 5) return this.toast('最多选 5 张，再点已选牌可放下','warn');
    else ids.push(id);
    this.select(ids);
    this.vibrate();
    this.sound('tap');
  },
  // A sweep paints or erases one contiguous range. Retracing restores the previous choices.
  beginDrag(e) {
    if (this.data.busy || this.data.submitting || e.touches.length !== 1) return;
    const start = Number(data(e).i);
    this.swipeUntil = 0;
    const drag = this.drag = {
      start,ids:this.data.ids.slice(),x:e.touches[0].clientX, last:start,
      erase:this.data.ids.includes(this.data.cards[start].id),
    };
    if (!wx.createSelectorQuery) return;
    wx.createSelectorQuery().in(this).selectAll('.jk-slot').boundingClientRect(rows => {
      if (drag === this.drag && rows && rows.length === 7) drag.edges = rows.map(r => r.left);
    }).exec();
  },
  dragCards(e) {
    const drag = this.drag;
    if (!drag || !drag.edges || this.data.busy || e.touches.length !== 1) return;
    const x = e.touches[0].clientX;
    if (!drag.changed && Math.abs(x-drag.x) < 9) return;
    const end = Math.max(0,drag.edges.filter(edge => edge <= x).length-1);
    if (end === drag.last) return;
    drag.last = end;
    drag.changed = true;
    const ids = drag.ids.slice();
    const dir = end < drag.start ? -1 : 1;
    for (let i = drag.start; i !== end+dir; i += dir) {
      const id = this.data.cards[i].id;
      if (drag.erase && ids.includes(id)) ids.splice(ids.indexOf(id),1);
      else if (!drag.erase && ids.length < 5 && !ids.includes(id)) ids.push(id);
    }
    this.select(ids);
    this.vibrate();
  },
  endDrag() {
    if (this.drag && this.drag.changed) this.swipeUntil = Date.now() + 250;
    this.drag = null;
  },
  cancelDrag() {
    if (this.drag && this.drag.changed && !this.data.busy) this.select(this.drag.ids);
    this.endDrag();
  },
  sortCards() {
    if (this.data.busy || this.data.submitting) return;
    const sort = this.data.sort === 'rank' ? 'suit' : 'rank';
    this.setPreference({sort});
    this.select(this.data.ids,sort);
    this.vibrate();
  },
  cancelCards() { if (!this.data.busy && !this.data.submitting) this.select([]); },
  hint() {
    if (this.data.busy || this.data.submitting) return;
    this.select(E.hint(this.run.state));
    this.sound('look');
    this.vibrate();
  },
  play() { return this.dispatch({kind:'play', ids:this.data.ids}); },
  swap() { return this.dispatch({kind:'swap', ids:this.data.ids}); },
  dispatch(move) {
    if (this.data.busy || this.data.submitting || this.data.syncError || !this.run) return;
    if (move.kind === 'move' && this.run.match && this.run.seq >= 96) return this.toast('本局调整次数已用完','warn');
    const next = advance(this.run,move);
    if (next === this.run) return;
    if (this.run.match) return this.sendMove(move);
    this.run = next;
    this.afterMove(move);
  },
  afterMove(move) {
    const next = this.run.state;
    if (move.kind !== 'play' && move.kind !== 'swap') {
      const ids = this.data.ids;
      this.render(next);
      if (move.kind === 'move' && ids.length) this.select(ids);
      if (move.kind === 'buy') {
        this.sound('bonus');
        this.toast(next.jokers.find(j => j.id === move.id).name + ' 加入巡演','success');
      } else if (move.kind !== 'move') this.sound('deal');
      this.vibrate();
      return;
    }
    const swap = move.kind === 'swap';
    const p = next.last;
    this.drag = null;
    this.committed = next;
    this.vibrate('medium');
    this.sound(swap ? 'fold' : 'deal');
    if (!this.data.motion) return this.finishFx();
    const steps = swap ? [] : p.steps.concat(p.bonus ? [{id:'lights',name:'四灯齐亮',text:'+80',score:p.gain}] : []);
    const fx = {swap,score:swap ? 0 : p.base+p.pips, id:'base', text:swap ? '换牌中' : p.name};
    this.setData({busy:true, fx});
    this.timers = steps.map((step,i) => setTimeout(() => {
      this.setData({fx:{...fx,id:step.id,score:step.score,text:step.name + ' ' + step.text}});
      if (step.id === 'lights') this.sound('bonus');
    }, 240 + i*205));
    if (!swap) this.timers.push(setTimeout(() => this.setData({'fx.collect':true}), 260 + steps.length*205));
    this.timers.push(setTimeout(() => this.finishFx(), swap ? 300 : 550 + steps.length*205));
  },
  dismissEffects() {
    (this.timers || []).forEach(clearTimeout);
    this.timers = [];
    this.committed = null;
  },
  finishFx() {
    if (!this.committed) return;
    const state = this.committed;
    this.dismissEffects();
    this.render(state);
  },
  inspect(e) {
    if (this.data.busy || this.data.submitting) return;
    const i = data(e).i;
    this.panel('partner',{partner:this.data.team[i],pos:i});
  },
  move(e) { return this.dispatch({kind:'move',from:this.data.pos,to:Number(data(e).to)}); },
  buy(e) {
    const item = this.run.state.offers.find(o => o.id === data(e).id);
    if (!item || item.cost > this.run.state.coins || this.data.submitting) return;
    if (this.run.state.jokers.length === 3) this.panel('replace',{purchase:item});
    else return this.dispatch({kind:'buy',id:item.id});
  },
  replace(e) { return this.dispatch({kind:'buy',id:this.data.purchase.id,replace:Number(data(e).i)}); },
  refreshShop() { return this.dispatch({kind:'refresh'}); },
  nextAct() { return this.dispatch({kind:'next'}); },
}));
