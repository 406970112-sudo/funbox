const test = require('node:test');
const assert = require('node:assert/strict');

// Register the actual page, including its local V1 template host, room and chat methods.
let controller;
global.Page = definition => { controller = definition; };
global.wx = {};
require('../miniprogram/packages/joker/index');
const access = require('../miniprogram/utils/access');

function device(t) {
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'], now:12345});
  const storage = new Map(), vibrations = [], screen = [];
  global.wx = {
    getStorageSync(key) { return structuredClone(storage.get(key)); },
    setStorageSync(key, value) { storage.set(key, structuredClone(value)); },
    vibrateShort({type}) { vibrations.push(type); },
    setKeepScreenOn({keepScreenOn}) { screen.push(keepScreenOn); },
    pageScrollTo() {},
  };
  function open(options = {placement:'discover'}) {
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
    page.onShow();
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
  assert.equal(route,'/packages/joker/index');
  const options = Object.fromEntries(new URLSearchParams(query));
  assert.equal(options.placement,'share');
  return options;
}

test('入口、维护、分享直达均经过模板检查，明示重试后只执行已注册动作', t => {
  const {open} = device(t);
  access.save({discover:false});
  const p = open();
  assert.equal(p.data.tplReady,false);
  assert.equal(p.data.tpl,null);
  assert.match(p.data.tplMessage,/开放/);
  p.handleTemplateTap(event({ftType:'entry',ftAction:'startSolo'}));
  assert.equal(p.run,undefined);
  assert.equal(open({placement:'home'}).data.tplReady,true);
  access.save({enabled:false});
  assert.equal(open({placement:'share'}).data.tplReady,false);
  access.save({guests:false});
  assert.equal(open({placement:'share',room:'427106'}).data.mode,'entry');
  access.save({maintenance:true});
  p.retryTemplate();
  assert.match(p.data.tplMessage,/维护/);
  access.save({});
  p.retryTemplate();
  assert.deepEqual(p.data.tpl.layout.map(r => r.type),['intro','entry','seats','table','controls','market','result']);
  assert.equal(p.data.tplReady,true);
  assert.deepEqual(share(p),{placement:'share'});
  p.handleTemplateTap(event({ftType:'entry',ftAction:'play'}));
  assert.equal(p.data.mode,'entry');
  action(p,'entry');
  assert.equal(p.data.mode,'table');
  assert.equal(p.data.cards.length,7);
  assert.equal(p.data.s.difficulty,'standard');
});

test('选牌、五张上限、排序、伙伴位置与预估分同步，换牌耗尽后无重复扣次', t => {
  const {open} = device(t), p = open();
  toggle(p,'motion',false);
  action(p,'entry');
  const hand = p.data.cards;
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

test('计分过程防连点，跳过、切后台和重新开页后每手只结算一次', t => {
  const {open,clock,screen} = device(t);
  const p = open();
  action(p,'entry');
  assert.equal(screen.at(-1),true);
  p.hint();
  const preview = p.data.peek, selectedIds = selected(p);
  action(p,'controls');
  assert.equal(p.data.busy,true);
  assert.equal(p.data.fx.score,preview.base + preview.pips);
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
  p.onShow();
  p.onUnload();
  const resumed = open({placement:'recent'});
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
  assert.equal(open().data.saved,null);
});

test('提示贯穿三幕，幕间刷新、招募、替换、续存，结算写入历史并可分享同牌挑战', t => {
  const {open,clock} = device(t);
  let p = open();
  toggle(p,'motion',false);
  p.chooseLevel(event({i:0}));
  action(p,'entry');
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
    p = open();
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
  const guest = open(challenge);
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

test('好友积分赛只在本机结算，分享不带密码，放弃覆盖保留候场和原进度', t => {
  const {open,storage,clock} = device(t);
  t.mock.method(Math,'random',() => 0.27106);
  const p = open();
  toggle(p,'motion',false);
  action(p,'entry');
  const orig = p.data.s;
  p.backEntry();
  p.friends();
  p.roomMode(event({mode:'points'}));
  p.roomLimit(event({n:2}));
  p.roomCreate();
  const invitation = share(p);
  assert.deepEqual(invitation,{placement:'share',room:p.data.room.code});
  assert.match(invitation.room,/^6\d{5}$/);
  const joiner = open(invitation);
  assert.equal(joiner.data.room.invite.code,invitation.room);
  joiner.roomJoin();
  assert.equal(joiner.data.room.points,true);
  p.roomStart();
  assert.equal(p.data.sheet,'reset');
  p.close();
  assert.equal(p.data.room.waiting,true);
  assert.deepEqual(p.saved.state,orig);
  p.roomStart();
  clock.tick(1);
  p.confirmStart();
  assert.equal(p.data.room.waiting,false);
  assert.equal(p.data.match.points,true);
  assert.equal(p.data.s.seed,Number(invitation.room));
  assert.equal(p.data.standings.length,2);
  p.socialOpen(event({target:1}));
  assert.equal(p.data.social.tab,'props');
  p.socialGift(event({id:'tea'}));
  clock.tick(1600);
  assert.equal(p.data.social.last.name,p.data.players[1].name);
  for (let i = 0; i < 4; i++) {
    card(p,p.data.cards[0].id);
    action(p,'controls');
  }
  const report = p.data.report;
  assert.equal(report.won,false);
  assert.equal(report.points,true);
  assert.equal(report.standings[0].mine,false);
  assert.deepEqual(report.standings.map(s => s.delta),['+10','−10']);
  assert.ok([...storage.keys()].every(key => key.startsWith('jokerPreview')));
  const previousSeed = p.data.s.seed;
  clock.tick(1);
  action(p,'result');
  assert.notEqual(p.data.s.seed,previousSeed);
  assert.equal(p.data.match.points,true);
});

test('昵称、精简动效与音画设置记住偏好，关闭音效和退场会销毁独立播放通道', async t => {
  const {open,storage,vibrations} = device(t);
  storage.set('funboxInteractionPreferencesV1',{motion:'light',haptics:false});
  const sounds = [];
  wx.createInnerAudioContext = () => ({
    onError() {}, onEnded() {},
    play() { sounds.push(this); },
    destroy() { this.destroyed = true; },
  });
  // Reproduce a successful digest check without downloading or playing any audio.
  wx.downloadFile = ({url,success}) => success({statusCode:200,tempFilePath:url});
  wx.getFileSystemManager = () => ({
    getFileInfo({filePath,success}) { success({digest:filePath.split('.').at(-2)}); },
    copyFileSync() { throw Error('no file writes in tests'); },
  });
  wx.env = {USER_DATA_PATH:'wxfile://test'};
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const p = open();
  assert.equal(p.data.motion,false);
  assert.equal(p.data.prefs.haptics,false);
  p.open(event({sheet:'account'}));
  p.editNickname(event({},'  '));
  p.confirmName();
  assert.equal(p.data.sheet,'account');
  p.editNickname(event({},'  舞台灯  '));
  p.confirmName();
  toggle(p,'music',true);
  action(p,'entry');
  await settle();
  assert.equal(vibrations.length,0);
  assert.equal(sounds.length,2);
  assert.ok(sounds.every(s => s.src.startsWith('https://xwhub.cn/miniprogram/')));
  const music = sounds.find(s => s.loop);
  assert.ok(music);
  toggle(p,'effects',false);
  assert.equal(sounds.find(s => !s.loop).destroyed,true);
  assert.ok(!music.destroyed);
  toggle(p,'motion',true);
  assert.equal(p.data.confetti,1);
  toggle(p,'haptics',true);
  assert.equal(vibrations.length,1);
  p.onHide();
  assert.equal(music.destroyed,true);
  p.onShow();
  await settle();
  assert.equal(sounds.length,3);
  p.backEntry();
  assert.ok(sounds.every(s => s.destroyed));
  const q = open();
  assert.equal(q.data.nickname,'舞台灯');
  assert.equal(q.data.motion,true);
  assert.equal(q.data.prefs.effects,false);
  assert.equal(q.data.prefs.music,true);
  assert.equal(q.data.prefs.haptics,true);
});

test('换牌与计分动效可自然结束，最后一次计分完成后仅进入一次商店', t => {
  const {open,clock} = device(t);
  const p = open();
  action(p,'entry');
  card(p,p.data.cards[0].id);
  p.swap();
  assert.equal(p.data.fx.swap,true);
  p.swap();
  action(p,'controls');
  clock.tick(500);
  assert.equal(p.data.busy,false);
  assert.equal(p.data.log.length,1);
  assert.equal(p.data.s.swaps,1);
  p.abandon();
  // This shared practice deal completes all four lamps and the first act in a single hand.
  const q = open({placement:'share',seed:'42',level:'practice'});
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

test('存储读写失败仍能开局和临时续玩，重开页面不虚报本地进度', t => {
  const {open} = device(t);
  wx.getStorageSync = wx.setStorageSync = () => { throw Error('storage unavailable'); };
  const p = open();
  assert.equal(p.data.tplReady,true);
  toggle(p,'motion',false);
  assert.equal(p.data.tone,'warn');
  action(p,'entry');
  assert.match(p.data.message,/空间不足/);
  p.hint();
  action(p,'controls');
  const total = p.data.s.total;
  assert.ok(total > 0);
  p.backEntry();
  assert.equal(p.data.saved.total,total);
  p.resume();
  assert.equal(p.data.s.total,total);
  p.onUnload();
  assert.equal(open().data.saved,null);
});

test('横滑支持回退、撤销、五张上限与事件去重，被系统打断时还原选牌', t => {
  const {open,clock} = device(t);
  const p = open();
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

test('好友场两对点按切换排序，保持四张牌、亮灯、236 分预估与剩余牌堆', t => {
  const {open} = device(t);
  const page = open({placement:'share',room:'415667'});
  page.roomJoin();
  page.roomReady();
  page.roomStart();
  page.hint();
  const {cards,lamps,peek,deck} = page.data;
  assert.equal(peek.gain,236);
  assert.equal(page.data.s.deck.length,45);
  for (const order of ['suit','rank']) {
    page.sortCards();
    assert.equal(page.data.sort,order);
    assert.equal(ids(page.data.cards).join() === ids(cards).join(),order === 'rank');
    assert.deepEqual(selected(page),['CA','DQ','HQ','SA']);
    assert.deepEqual(page.data.peek,peek);
    assert.deepEqual(page.data.lamps,lamps);
    assert.deepEqual(page.data.deck,deck);
    assert.equal(page.data.sheet,'');
  }
});

test('分享挑战中途重进保留目标分，战报只导出分幕得分，关闭后仍能重玩同牌', t => {
  const {open} = device(t);
  let p = open({placement:'share',seed:'56',score:'1180',level:'practice'});
  toggle(p,'motion',false);
  p.acceptChallenge();
  p.hint();
  action(p,'controls');
  p.backEntry();
  p = open();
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
