const {withTemplate} = require('../../utils/template-host');
const {getInteractionPreferences} = require('../../utils/ui-motion');
const E = require('./engine');
const {view,makeRun,rankings,summary,roster,ACTS} = require('./session');
const {posterData} = require('./poster');
const Audio = require('./sound');
const room = require('./room/index');
const social = require('./social/index');

const keys = {run:'jokerPreviewRunV1', history:'jokerPreviewHistoryV1', prefs:'jokerPreviewPrefsV1',best:'jokerPreviewBestV1'};
function read(key, fallback) {
  try { return wx.getStorageSync(keys[key]) || fallback; } catch (_) { return fallback; }
}
function write(key, value) {
  try { wx.setStorageSync(keys[key],value); return true; } catch (_) { return false; }
}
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
    ...room.data, ...social.data,
    mode:'entry', sheet:'', nickname:'小玩家', players:[], motion:true, sort:'rank', busy:false, ids:[],
    prefs:{}, buttons, history:[], acts:ACTS, roster, hands:E.HANDS.slice().reverse(),
    difficulties, level:difficulties[1], confetti:0, notify:0, message:'', tone:'info',
    dots:[0,1,2,3,4,5,6,7], posterOpen:false, posterRows:[], posterRoom:null,
  },
  ...room.methods,
  ...social.methods,
  onLoad(options) {
    this.audio = new Audio();
    const device = getInteractionPreferences();
    const prefs = {effects:true, music:false, haptics:device.haptics, motion:device.motion === 'full',...read('prefs',{})};
    this.saved = read('run',null);
    const history = read('history',[]);
    this.setData({
      prefs, motion:prefs.motion, nickname:prefs.name || '小玩家', sort:prefs.sort || 'rank',
      history, best:history.reduce((n,r) => Math.max(n,r.total),read('best',0)), saved:this.describeSave(),
    });
    if (options.room) this.roomOpen('join',String(options.room));
    else if (/^\d{1,16}$/.test(options.seed || '')) {
      const level = difficulties[options.level === 'practice' ? 0 : 1];
      this.setData({ level, challenge:Number(options.seed), challengeScore:/^\d{1,6}$/.test(options.score || '') ? Number(options.score) : 0 });
      this.panel('challenge');
    }
  },
  onShow() {
    this.visible = true;
    this.music();
  },
  onHide() {
    this.visible = false;
    this.cancelDrag();
    this.finishFx();
    this.music();
    this.audio.stopAll();
    this.socialReset();
  },
  onUnload() { this.onHide(); },
  onShareAppMessage() {
    const {mode,room,s,report} = this.data;
    const path = '/packages/joker/index?placement=share';
    if (mode === 'room' && room.waiting) {
      return {title:'来参加我的小丑牌同牌挑战',path:path + '&room=' + room.code};
    }
    if (mode === 'final' && report) {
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
    if (wx.setKeepScreenOn) wx.setKeepScreenOn({keepScreenOn:this.visible && this.data.mode === 'table',fail() {}});
  },
  vibrate(type = 'light') {
    if (this.visible && this.data.prefs.haptics && wx.vibrateShort) wx.vibrateShort({type, fail() {}});
  },
  setPreference(patch) {
    const prefs = {...this.data.prefs,...patch};
    this.setData({prefs, motion:prefs.motion});
    if (!write('prefs',prefs)) this.toast('偏好仅本次有效','warn');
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
    if (this.data.busy) return;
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
  showRules() { if (!this.data.busy) this.panel('rules'); },
  showRecord(e) { this.panel('record',{record:this.data.history[data(e).i]}); },
  poster() {
    const report = this.data.sheet === 'record' ? this.data.record : this.data.report;
    const player = report.standings.find(p => p.mine);
    this.setData({...posterData(report,player ? player.name : this.data.nickname),posterOpen:true});
  },
  closePoster() { this.setData({posterOpen:false}); },
  chooseLevel(e) { this.setData({level:difficulties[data(e).i]}); this.vibrate(); },
  friends() { this.roomOpen('create'); },
  describeSave() {
    if (!this.saved) return null;
    const {state,match} = this.saved;
    return {act:state.act,total:state.total,market:state.phase === 'shop',mode:match ? '好友场' : state.difficulty === 'standard' ? '标准' : '练习'};
  },
  startSolo() {
    this.pending = {seed:Date.now(), difficulty:this.data.level.id};
    this.startOrConfirm();
  },
  acceptChallenge() {
    this.pending = {seed:this.data.challenge, difficulty:this.data.level.id, versus:this.data.challengeScore};
    this.startOrConfirm();
  },
  startMatch(match) {
    this.pending = {seed:match.seed,difficulty:'standard',match};
    this.startOrConfirm();
  },
  startOrConfirm() {
    if (this.saved) this.panel('reset');
    else this.confirmStart();
  },
  confirmStart() {
    if (!this.pending) return;
    const {seed,difficulty,match,versus} = this.pending;
    this.pending = null;
    this.launch(makeRun(seed,difficulty,match,versus));
  },
  resume() { if (this.saved) this.launch(this.saved); },
  again() {
    const {state,match} = this.run;
    const seed = Date.now();
    this.launch(makeRun(seed,state.difficulty,match && {...match,seed}));
  },
  sameDeal() {
    const {state,match} = this.run;
    this.launch(makeRun(state.seed,state.difficulty,match,this.run.versus));
  },
  launch(run) {
    this.run = run;
    this.socialReset();
    this.setData({ sheet:'', match:run.match, players:run.match ? run.match.players : [], log:run.log,
      challenge:null, 'room.waiting':false, report:null });
    this.render(run.state);
    this.sound('deal');
    this.vibrate();
    top();
  },
  saveRun() {
    this.saved = this.run;
    if (!write('run',this.saved) && !this.storageWarning) {
      this.storageWarning = true;
      this.toast('空间不足，仅本次保留进度','warn');
    }
  },
  backEntry() {
    this.finishFx();
    this.socialReset(true);
    this.audio.stopAll();
    this.run = null;
    this.setData({mode:'entry',sheet:'',saved:this.describeSave(),match:null,players:[], 'room.waiting':false});
    this.music();
    top();
  },
  abandon() {
    this.saved = null;
    write('run',null);
    this.backEntry();
  },
  render(s, patch = {}) {
    this.run.state = s;
    const mode = s.phase === 'play' ? 'table' : s.phase === 'shop' ? 'shop' : 'final';
    const score = this.run.match ? rankings(this.run) : [];
    const changed = mode !== this.data.mode;
    const fields = {
      ...view(s,[],this.data.sort), mode, busy:false, fx:null, sheet:'', log:this.run.log, standings:score,
      nextTarget:E.targets(s.difficulty)[s.act] || 0,...patch,
    };
    if (mode === 'final') {
      this.saved = null;
      const report = summary(this.run);
      const history = [report,...this.data.history.filter(r => r.id !== report.id)].slice(0,15);
      Object.assign(fields,{report,history,best:Math.max(this.data.best,report.total),saved:null});
      if (report.total > this.data.best) write('best',report.total);
      if (!write('history',history)) this.toast('战绩仅本次有效','warn');
      write('run',null);
    } else this.saveRun();
    this.setData(fields);
    if (changed) { top(); this.music(); }
    if (changed && (mode === 'shop' || s.phase === 'won')) {
      this.celebrate();
      this.sound('win');
    }
  },
  celebrate() {
    if (this.data.motion && this.visible) this.setData({confetti:this.data.confetti+1});
  },
  select(ids, sort = this.data.sort) {
    const {cards,team,peek,lamps,ghost} = view(this.run.state,ids,sort);
    this.setData({cards,team,peek,lamps,ghost,ids,sort});
  },
  tapCard(e) {
    if (this.data.busy) return;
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
    if (this.data.busy || e.touches.length !== 1) return;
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
    if (this.data.busy) return;
    const sort = this.data.sort === 'rank' ? 'suit' : 'rank';
    this.setPreference({sort});
    this.select(this.data.ids,sort);
    this.vibrate();
  },
  cancelCards() { if (!this.data.busy) this.select([]); },
  hint() {
    if (this.data.busy) return;
    this.select(E.hint(this.run.state));
    this.sound('look');
    this.vibrate();
  },
  play() { this.applyCards(false); },
  swap() { this.applyCards(true); },
  applyCards(swap) {
    if (this.data.busy || !this.data.ids.length) return;
    const s = this.run.state;
    const ids = this.data.ids;
    const next = swap ? E.swap(s,ids) : E.play(s,ids);
    if (s === next) return;
    const p = next.last;
    const item = {act:s.act, n:this.run.log.length, cards:s.hand.filter(c => ids.includes(c.id)),
      name:swap ? '换牌' : p.name, gain:swap ? 0 : p.gain, total:next.total, detail:p};
    this.run.log = [item,...this.run.log];
    this.run.state = next;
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
  finishFx() {
    if (!this.committed) return;
    (this.timers || []).forEach(clearTimeout);
    const state = this.committed;
    this.committed = null;
    this.render(state);
  },
  inspect(e) {
    if (this.data.busy) return;
    const i = data(e).i;
    this.panel('partner',{partner:this.data.team[i],pos:i});
  },
  move(e) {
    const to = Number(data(e).to);
    const next = E.move(this.run.state,this.data.pos,to);
    if (next === this.run.state) return;
    const ids = this.data.ids;
    this.render(next);
    this.select(ids);
    this.vibrate();
  },
  buy(e) {
    const item = this.run.state.offers.find(o => o.id === data(e).id);
    if (!item || item.cost > this.run.state.coins) return;
    if (this.run.state.jokers.length === 3) this.panel('replace',{purchase:item});
    else this.recruit(item.id);
  },
  replace(e) { this.recruit(this.data.purchase.id,Number(data(e).i)); },
  recruit(id,pos) {
    const next = E.buy(this.run.state,id,pos);
    if (next === this.run.state) return;
    this.render(next);
    this.sound('bonus');
    this.vibrate();
    this.toast(next.jokers.find(j => j.id === id).name + ' 加入巡演','success');
  },
  refreshShop() {
    const next = E.refresh(this.run.state);
    if (next === this.run.state) return;
    this.render(next);
    this.sound('deal');
  },
  nextAct() {
    if (this.run.state.phase !== 'shop') return;
    this.render(E.next(this.run.state));
    this.sound('deal');
  },
}));
