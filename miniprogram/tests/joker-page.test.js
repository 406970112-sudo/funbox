const test = require('node:test');
const assert = require('node:assert/strict');

// Register the actual page, including its template gate and real room controller.
let controller;
global.Page = definition => { controller = definition; };
global.wx = {};
require('../packages/three-card/joker/index');
const { defaults, validate } = require('../utils/template-contract');
const key = 'game.joker';
const template = validate(key, defaults[key]);

function device(t) {
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'], now:12345});
  const storage = new Map(), vibrations = [], screen = [];
  const pages = [];
  t.after(() => { for (const p of pages) if (!p._tplDisposed) p.onUnload(); });
  global.wx = {
    request({url, success}) {
      assert.match(url,/\/page-entry\/game\.joker\?placement=(home|discover|recent)&contract=3/);
      const features = [{id:'joker',enabled:true,maintenance:false,visiblePlacements:['home','discover','recent'],audience:'all'}];
      success({statusCode:200,data:{access:'visible',pageKey:key,revision:1,viewerRole:storage.get('accessToken') ? 'normal' : '',features,...template}});
      return {abort() {}};
    },
    removeStorageSync(key) { storage.delete(key); },
    getStorageSync(key) { return structuredClone(storage.get(key)); },
    setStorageSync(key, value) { storage.set(key, structuredClone(value)); },
    vibrateShort({type}) { vibrations.push(type); },
    setKeepScreenOn({keepScreenOn}) { screen.push(keepScreenOn); },
    pageScrollTo() {},
  };
  async function open(options = {from:'discover'}) {
    const page = {
      ...controller,
      data:structuredClone(controller.data),
      setData(delta, next) {
        for (const [key, value] of Object.entries(delta)) {
          const steps = key.replace(/\[(\d+)\]/g,'.$1').split('.');
          const last = steps.pop();
          steps.reduce((obj, property) => obj[property],this.data)[last] = value;
        }
        if (next) next.call(this);
      },
    };
    page.onLoad(options);
    pages.push(page);
    await page.onShow();
    assert.equal(page.data.tplReady,true,page.data.tplMessage);
    return page;
  }
  return {open, storage, vibrations, screen, clock:t.mock.timers};
}
function event(dataset, value) {
  return {currentTarget:{dataset},detail:{value}};
}
function action(page, ftType) {
  const ftAction = page.data.tpl.sections[ftType].onTap;
  assert.equal(typeof page[ftAction],'function',ftType);
  page.handleTemplateTap(event({ftType,ftAction}));
}
const toggle = (page,key,value) => page.preference(event({key},value));
const card = (page,id) => page.tapCard(event({id}));
const ids = list => list.map(item => item.id);
const selected = page => ids(page.data.cards.filter(c => c.selected)).sort();
function share(page) {
  const {path} = page.onShareAppMessage();
  const [route, query] = path.split('?');
  assert.equal(route,'/packages/three-card/joker/index');
  const options = Object.fromEntries(new URLSearchParams(query));
  assert.equal(options.from,'discover');
  return options;
}
test('旧分享仍支持七张手牌、五张上限、四灯和换牌次数限制', async t => {
  const {open} = device(t), p = await open({from:'discover',seed:'12345',level:'standard'});
  toggle(p,'motion',false);
  p.acceptChallenge();
  const hand = p.data.cards;
  assert.equal(hand.length,7);
  assert.equal(p.data.peek,null);
  action(p,'controls');
  assert.equal(p.data.log.length,0);
  hand.slice(0,6).forEach(c => card(p,c.id));
  assert.equal(p.data.ids.length,5);
  assert.equal(p.data.tone,'warn');
  card(p,hand[0].id);
  assert.equal(p.data.ids.length,4);
  p.cancelCards();
  assert.equal(p.data.peek,null);
  const pair = hand.filter(c => hand.some(other => c.rank === other.rank && c.id !== other.id))[0];
  const choice = hand.filter(c => c.rank === pair.rank).slice(0,2);
  choice.forEach(c => card(p,c.id));
  const before = p.data.peek;
  assert.equal(before.name,'一对');
  assert.equal(p.data.lamps.filter(l => l.fresh).length,2);
  assert.equal(p.data.ghost,100 * before.gain / p.data.s.target);
  p.sortCards();
  assert.equal(p.data.sort,'suit');
  assert.deepEqual(selected(p),ids(choice).sort());
  assert.deepEqual(p.data.peek,before);
  p.inspect(event({i:0}));
  assert.equal(p.data.sheet,'partner');
  p.move(event({to:1}));
  assert.deepEqual(selected(p),ids(choice).sort());
  assert.equal(p.data.peek.gain,before.gain-9);
  assert.equal(p.data.sheet,'');
  p.swap();
  assert.ok(p.data.cards.every(c => !ids(choice).includes(c.id)));
  assert.equal(p.data.s.swaps,1);
  assert.equal(p.data.s.plays,4);
  assert.equal(p.data.s.score,0);
  assert.equal(p.data.s.deck.length,43);
  p.hint();
  p.swap();
  p.hint();
  p.swap();
  assert.equal(p.data.s.swaps,0);
  assert.equal(p.data.log.length,2);
  assert.ok(p.data.log.every(row => row.name === '换牌' && row.gain === 0));
});

test('从大厅进入单幕，长按放大、弃牌、换序和次数耗尽保持选牌一致', async t => {
  const {open,clock} = device(t), p = await open();
  toggle(p,'motion',false);
  action(p,'entry');
  assert.equal(p.data.s.rules,2);
  assert.equal(p.data.s.length,1);
  assert.equal(p.data.s.deck.length,44);
  const first = p.data.cards[0];
  p.beginDrag({...event({i:0}),touches:[{clientX:15}]});
  p.holdCard(event({i:0}));
  assert.equal(p.data.heldCard.id,first.id);
  p.endDrag();
  card(p,first.id);
  assert.equal(p.data.heldCard,null);
  assert.deepEqual(p.data.ids,[]);
  clock.tick(350);
  p.hint();
  assert.equal(p.data.peek.gain,64);
  const pick = selected(p);
  p.sortCards();
  p.inspect(event({i:0}));
  p.move(event({to:1}));
  assert.deepEqual(selected(p),pick);
  assert.equal(p.data.peek.gain,64);
  p.swap();
  assert.equal(p.data.s.deck.length,42);
  assert.equal(p.data.s.swaps,3);
  assert.ok(p.data.cards.every(c => !pick.includes(c.id)));
  for (let i=0;i<4;i++) { p.hint(); p.swap(); }
  assert.equal(p.data.s.swaps,0);
  assert.equal(p.data.s.plays,4);
  assert.equal(p.data.log.length,4);
  assert.ok(p.data.log.every(row => row.name==='弃牌' && row.gain===0));
});

test('已付费的卡包可暂存续选，恢复后不会重复扣费或跳过未领的牌', async t => {
  const {open} = device(t);
  let p = await open({from:'discover',seed:'33',level:'practice',rules:'2'});
  toggle(p,'motion',false);
  p.acceptChallenge();
  p.hint();
  action(p,'controls');
  assert.equal(p.data.s.coins,10);
  p.openPack();
  assert.equal(p.data.sheet,'pack');
  assert.equal(p.data.s.coins,6);
  p.close();
  p.onUnload();
  p = await open();
  assert.equal(p.data.saved.round,1);
  p.resume();
  action(p,'market');
  assert.equal(p.data.sheet,'pack');
  assert.equal(p.data.s.coins,6);
  p.focusPack(event({i:1}));
  p.pickPack(event({id:'moon'}));
  assert.equal(p.data.sheet,'pack');
  assert.equal(p.data.team.length,2);
  p.pickPack(event({id:'flower'}));
  p.pickPack(event({id:'flower'}));
  assert.deepEqual(ids(p.data.team),['drum','echo','flower']);
  assert.equal(p.data.s.pack,null);
  p.inspect(event({i:2}));
  p.askSell();
  p.sell();
  p.sell();
  assert.equal(p.data.s.coins,8);
  assert.equal(p.data.team.length,2);
  p.refreshShop();
  assert.equal(p.data.s.fee,3);
  assert.equal(p.data.s.coins,6);
  action(p,'market');
  assert.equal(p.data.s.round,2);
  assert.equal(p.data.s.target,600);
});

test('计分过程防连点，跳过、切后台和重新开页后每手只结算一次', async t => {
  const {open,clock,screen} = device(t);
  const p = await open();
  action(p,'entry');
  assert.equal(screen.at(-1),true);
  p.hint();
  const preview = p.data.peek, selectedIds = selected(p);
  action(p,'controls');
  assert.equal(p.data.busy,true);
  assert.equal(p.data.fx.score,(preview.base + preview.pips) * preview.startMult);
  action(p,'controls');
  p.swap();
  p.cancelCards();
  p.sortCards();
  p.open(event({sheet:'more'}));
  p.hint();
  card(p,p.data.cards[0].id);
  assert.equal(p.data.sheet,'');
  assert.deepEqual(selected(p),selectedIds);
  assert.equal(p.data.sort,'rank');
  clock.tick(250);
  assert.equal(p.data.fx.id,preview.steps[0].id);
  p.finishFx();
  clock.tick(2000);
  assert.equal(p.data.busy,false);
  assert.equal(p.data.log.length,1);
  assert.equal(p.data.s.total,preview.gain);
  assert.equal(p.data.s.plays,3);
  assert.equal(p.data.ids.length,0);
  p.hint();
  const score = preview.gain + p.data.peek.gain;
  action(p,'controls');
  p.onHide();
  assert.equal(p.data.busy,false);
  assert.equal(p.data.s.total,score);
  clock.tick(3000);
  await p.onShow();
  p.onUnload();
  const resumed = await open({from:'recent'});
  assert.equal(resumed.data.saved.total,score);
  resumed.resume();
  assert.equal(resumed.data.log.length,2);
  assert.deepEqual(resumed.data.s,p.data.s);
  assert.equal(resumed.data.s.total,score);
  resumed.backEntry();
  action(resumed,'entry');
  assert.equal(resumed.data.sheet,'reset');
  resumed.close();
  resumed.resume();
  assert.equal(resumed.data.s.total,score);
  resumed.abandon();
  assert.equal((await open()).data.saved,null);
});

test('旧局贯穿三幕，幕间刷新、招募、替换、续存，结算写入历史并可分享同牌挑战', async t => {
  const {open,clock} = device(t);
  let p = await open({from:'discover',seed:'12345',level:'practice'});
  toggle(p,'motion',false);
  p.acceptChallenge();
  const initial = p.data.s;
  assert.equal(initial.difficulty,'practice');
  let total = 0, moves = 0;
  for (let act = 1; act <= 3; act++) {
    assert.equal(p.data.s.act,act);
    assert.equal(p.data.s.score,0);
    assert.equal(p.data.s.plays,5);
    while (p.data.mode === 'table') {
      assert.ok(++moves <= 15);
      p.hint();
      assert.ok(p.data.peek && p.data.ids.length);
      total += p.data.peek.gain;
      action(p,'controls');
      assert.equal(p.data.busy,false);
      assert.equal(p.data.s.total,total);
      assert.equal(p.data.log[0].total,total);
      assert.equal(p.data.log.length,moves);
    }
    if (act === 3) break;
    assert.equal(p.data.mode,'shop');
    const market = p.data.s;
    p.refreshShop();
    assert.equal(p.data.s.coins,market.coins-1);
    assert.notDeepEqual(p.data.s.offers,market.offers);
    const [pick] = p.data.s.offers;
    const wallet = p.data.s.coins;
    p.buy(event({id:pick.id}));
    if (act === 2) {
      assert.equal(p.data.sheet,'replace');
      assert.equal(p.data.s.coins,wallet);
      p.replace(event({i:2}));
    }
    assert.equal(p.data.s.coins,wallet - pick.cost);
    assert.equal(p.data.team[2].id,pick.id);
    const snapshot = p.data.s;
    p.onUnload();
    p = await open();
    assert.equal(p.data.saved.market,true);
    p.resume();
    assert.deepEqual(p.data.s,snapshot);
    action(p,'market');
  }
  assert.equal(p.data.mode,'final');
  assert.equal(p.data.confetti,0);
  const {report} = p.data;
  assert.equal(report.won,true);
  assert.equal(report.total,total);
  assert.equal(report.log.length,moves);
  const challenge = share(p);
  assert.equal(challenge.score,String(total));
  assert.equal(challenge.level,'practice');
  assert.equal(challenge.rules,'1');
  const guest = await open(challenge);
  assert.equal(guest.data.sheet,'challenge');
  assert.equal(guest.data.challengeScore,total);
  assert.equal(guest.data.saved,null);
  guest.open(event({sheet:'history'}));
  guest.showRecord(event({i:0}));
  assert.deepEqual(guest.data.record,report);
  assert.equal(guest.data.best,total);
  clock.tick(1);
  guest.acceptChallenge();
  assert.deepEqual(guest.data.s.hand,initial.hand);
  guest.abandon();
  clock.tick(1);
  p.sameDeal();
  assert.deepEqual(p.data.s.hand,initial.hand);
  assert.equal(p.data.s.total,0);
});

test('换牌与计分动效可自然结束，最后一次计分完成后仅进入一次商店', async t => {
  const {open,clock} = device(t);
  const p = await open();
  action(p,'entry');
  card(p,p.data.cards[0].id);
  p.swap();
  assert.equal(p.data.fx.swap,true);
  p.swap();
  action(p,'controls');
  clock.tick(500);
  assert.equal(p.data.busy,false);
  assert.equal(p.data.log.length,1);
  assert.equal(p.data.s.swaps,3);
  p.abandon();
  // This shared practice deal completes all four lamps and the first act in a single hand.
  const q = await open({from:'discover',seed:'42',level:'practice'});
  q.acceptChallenge();
  q.hint();
  const {gain,bonus} = q.data.peek;
  assert.ok(bonus && gain >= q.data.s.target);
  action(q,'controls');
  clock.tick(670);
  assert.equal(q.data.fx.id,'lights');
  assert.equal(q.data.fx.score,gain);
  clock.tick(2000);
  assert.equal(q.data.mode,'shop');
  assert.equal(q.data.busy,false);
  assert.equal(q.data.fx,null);
  assert.equal(q.data.confetti,1);
  const coins = q.data.s.coins;
  clock.tick(5000);
  assert.equal(q.data.s.coins,coins);
  assert.equal(q.data.log.length,1);
});

test('横滑支持回退、撤销、五张上限与事件去重，被系统打断时还原选牌', async t => {
  const {open,clock} = device(t);
  const p = await open();
  wx.createSelectorQuery = () => ({
    in() { return this; },
    selectAll() { return this; },
    boundingClientRect(cb) { cb(p.data.cards.map((_,i) => ({left:10+i*50}))); return this; },
    exec() {},
  });
  action(p,'entry');
  const touch = i => ({...event({i}),touches:[{clientX:20+i*50}]});
  p.beginDrag(touch(0));
  p.dragCards(touch(6));
  assert.equal(p.data.ids.length,5);
  p.dragCards(touch(2));
  assert.deepEqual(p.data.ids,ids(p.data.cards.slice(0,3)));
  p.endDrag();
  card(p,p.data.cards[0].id);
  assert.equal(p.data.ids.length,3);
  clock.tick(280);
  p.beginDrag(touch(2));
  p.dragCards(touch(0));
  assert.deepEqual(p.data.ids,[]);
  p.cancelDrag();
  assert.equal(p.data.ids.length,3);
});

test('分享挑战中途重进保留目标分，战报只导出分幕得分，关闭后仍能重玩同牌', async t => {
  const {open} = device(t);
  let p = await open({from:'discover',seed:'56',score:'1180',level:'practice'});
  toggle(p,'motion',false);
  p.acceptChallenge();
  p.hint();
  action(p,'controls');
  p.backEntry();
  p = await open();
  p.resume();
  p.buy(event({id:p.data.s.offers[0].id}));
  for (let i=0;i<12 && !p.data.report;i++) {
    if (p.data.mode === 'shop') p.nextAct();
    p.hint();
    p.play();
  }
  assert.equal(p.data.report.versus,1180);
  assert.equal(p.data.report.total,1242);
  p.poster();
  assert.equal(p.data.posterOpen,true);
  assert.deepEqual(p.data.posterRows.map(row => row.total),[289,406,547]);
  p.closePoster();
  assert.equal(p.data.posterOpen,false);
  p.sameDeal();
  assert.equal(p.run.versus,1180);
});

test('推送先于提交回执到达也只记一手，远端分数更新不改变选牌或单人进度', async t => {
  const {open} = device(t), p = await open();
  toggle(p, 'motion', false);
  p.startSolo();
  p.hint();
  p.play();
  const solo = p.saved;
  p.backEntry();
  const members = [{id:1,name:'小云'}, {id:2,name:'小北'}];
  const state = {code:'123456', version:1, members, me:0, joker:{
    seed:43, phase:'playing', moves:[], players:members.map(({id}) => ({id, total:0, act:1, phase:'play'})),
  }};
  p.setData({players:members});
  p.room = state;
  p.receiveMatch(state);
  p.hint();
  const expected = p.data.peek.gain, ids = p.data.ids;
  let respond, sent;
  p.api.send = command => new Promise(resolve => { sent = command; respond = resolve; });
  const pending = p.play();
  p.play();
  assert.equal(sent.jokerMove.seq, 1);
  assert.equal(p.data.log.length, 0);
  assert.equal(p.data.submitting, true);
  const updated = structuredClone(state);
  updated.joker.players[1].total = 320;
  p.receiveMatch(updated);
  assert.deepEqual(p.data.ids, ids);
  assert.equal(p.data.standings[0].total,320);
  updated.joker.moves.push(sent.jokerMove);
  updated.joker.players[0].total = expected;
  p.receiveMatch(updated);
  assert.equal(p.data.submitting,false);
  assert.equal(p.data.log.length,1);
  respond(state);
  await pending;
  assert.equal(p.data.s.total,expected);
  assert.equal(p.data.log.length,1);
  p.exitTable();
  p.resume();
  assert.deepEqual(p.data.s,solo.state);
});

test('单人续玩、历史和偏好按账号区分，房间忙碌时不能开新局', async t => {
  const {open,storage} = device(t);
  const guest = await open();
  guest.setPreference({name:'小北'});
  guest.startSolo();
  const hand = guest.data.s.hand;
  guest.onUnload();
  storage.set('accessToken','member');
  storage.set('funboxUser',{id:17,displayName:'小云'});
  const user = await open();
  assert.equal(user.data.saved,null);
  assert.equal(user.data.nickname,'小云');
  assert.equal(user.data.history.length,0);
  user.setData({roomBusy:true});
  action(user,'entry');
  assert.equal(user.data.mode,'entry');
  user.setData({roomBusy:false});
  user.startSolo();
  user.onUnload();
  storage.delete('accessToken');
  storage.delete('funboxUser');
  const again = await open();
  again.resume();
  assert.deepEqual(again.data.s.hand,hand);
  assert.equal(again.data.nickname,'小北');
});

test('录音即刻停音，关麦尊重离开页面和背景音开关', () => {
  const Audio = require('../packages/three-card/joker/sound');
  let destroyed=0, resumed=0;
  const audio = new Audio(() => resumed++);
  audio.channels.music = {ctx:{destroy() {destroyed++;}}};
  audio.duck(true,true);
  assert.ok(audio.channels.music.ctx.volume < 0.05);
  audio.setMicActive(true);
  assert.equal(destroyed,1);
  assert.deepEqual(audio.channels,{});
  audio.setMicActive(false,false);
  assert.equal(resumed,0);
  audio.setMicActive(true);
  audio.setMicActive(false);
  assert.equal(resumed,1);
});

const fs = require('node:fs');
const path = require('node:path');
const wcc = path.join(process.env.WCC_DIR ||
  '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec',
  process.platform === 'win32' ? 'wcc.exe' : 'wcc');

test('微信原生 WXML 渲染模式切换、牌桌工具、计分和幕间商店，按钮绑定均有效', {
  skip: !fs.existsSync(wcc) && '未安装微信开发者工具',
}, async t => {
  const { open } = device(t), p = await open({from:'discover', seed:'42', level:'practice'});
  const root = path.resolve(__dirname,'..');
  const files = fs.readdirSync(root,{recursive:true}).filter(f => /\.(wxml|wxs)$/.test(f)
    && /^(templates|packages\/three-card)\//.test(f)).map(file=>'./'+file);
  const compiled = require('node:child_process').execFileSync(wcc,files,
    {cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
  const warnings = [];
  const runtime = {window:{},console:{...console, warn:msg=>warnings.push(msg), error:msg=>warnings.push(msg)}};
  require('node:vm').runInNewContext(compiled, runtime);
  const render = runtime.$gwx('./packages/three-card/joker/index.wxml');
  const flatten = n => n?.tag ? [n,...n.children.flatMap(flatten)] : [];
  function check(expected, extra={}) {
    const nodes = flatten(render({...p.data,...extra}));
    for (const [cls, count] of Object.entries(expected)) {
      assert.equal(nodes.filter(n=>n.attr?.class?.split(' ').includes(cls)).length,count,cls);
    }
    for (const n of nodes) {
      for (const [binding, handler] of Object.entries(n.attr || {})) {
        if (/^(?:capture-)?(?:catch|bind)/.test(binding) && handler) assert.equal(typeof p[handler],'function',handler);
      }
    }
    assert.deepEqual(warnings,[]);
  }
  check({'jk-start':1,'banner-fan':1,'jk-facecard':3,'jk-mask':1});
  p.close();
  p.friends();
  check({'jk-start':0,'create-submit':1,'mp-tabs':1});
  check({'lobby-header':1,'lobby-hero-btn':2},{canInvite:true,room:{...p.data.room, waiting:true,host:true,empty:[1]},members:[{id:1,name:'小南'}],self:{id:1}});
  p.roomExit();
  toggle(p,'motion',false);
  p.acceptChallenge();
  p.hint();
  check({'jk-slot':7,'jk-member':3,'jk-award':1,'jk-stack':1,'media-sort':1,'jk-tick':p.data.ids.length});
  const players=[{seat:0,mine:true,id:1,name:'我'},{seat:1,mine:false,id:2,name:'小南',presetKey:'avatars/cat.jpg'}];
  check({'jk-peer':1,'jk-chat-btn':1,'jk-voice-btn':1},{match:{},self:players[0],standings:players,chatReady:true,voiceAvailable:true});
  action(p,'controls');
  check({'jk-buy':p.data.s.offers.length,'jk-next':1,'jk-play':0});
  for (let i=0;i<18 && !p.data.report;i++) {
    if (p.data.mode==='shop') action(p,'market');
    p.hint();
    action(p,'controls');
  }
  check({'jk-again':1,'jk-poster':1,'jk-review':1});
  check({'jk-again':0,'jk-poster':0,'jk-standing':2},{match:{done:false},standings:players});
  p.backEntry();
  p.startOrConfirm(33,'practice');
  p.hint();
  check({'sea-frame':1,'jk-slot':8,'jk-member':6,'jk-award':1,'jk-stack':1,'jk-tick':4,'jk-center-pip':8});
  action(p,'controls');
  check({'baz-offer':2,'jk-buy':3,'jk-next':1,'baz-pack':1,'baz-vacant':4});
  p.buy(event({id:'crown'}));
  action(p,'market');
  p.hint();
  action(p,'controls');
  p.openPack();
  check({'pack-page':1,'unseal-card':3,'claim':1,'pack-owned':3});
  p.pickPack(event({id:p.data.packFocus.id}));
  check({'pack-page':0,'baz-pack':0,'baz-vacant':2});
  action(p,'market');
  for (let i=0; i<4 && p.data.mode==='table'; i++) {
    p.hint();
    action(p,'controls');
  }
  assert.equal(p.data.report.total,2340);
  check({'jf-scene':1,'jf-cup':1,'jk-again':1,'jk-poster':1,'jk-review':1});
  const link = share(p);
  assert.equal(link.rules,'2');
  const guest = await open(link);
  guest.acceptChallenge();
  guest.hint();
  assert.equal(guest.data.peek.gain,306);
  assert.equal(guest.data.cards.length,8);
});
