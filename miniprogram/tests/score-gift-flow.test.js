const test = require('node:test');
const assert = require('node:assert/strict');
const base = require('../utils/score-room-base');
const storage = new Map();
const calls = [];
const tap = (id, delta) => ({ currentTarget: { dataset: {id, delta} } });
const room = (version = 5, batches = []) => ({
  id: 'r', version, gameType: 'mahjong', status: 'active', selfParticipantId: 'a',
  participants: ['a', 'b', 'c'].map((id,i) => ({
    id, displayName: id, role: i ? 'guest' : 'host', status:'active', joinedAt: String(i), totalPoints: 0,
  })),
  giftBatches: batches,
});
const batch = {id:'batch-1',number:1,kind:'normal',createdBy:'a',gifts:[{fromParticipantId:'a',toParticipantId:'b',points:5}]};
const success = (options, data) => options.success({ statusCode: 200, data });
function page(t) {
  const p = {...base, pageVisible:true, pageActive:true, data:structuredClone(base.data),
    credential:{token:'guest',kind:'guest'}, setData(p,done){Object.assign(this.data,p);done?.();},
    startRealtime(){},startPolling(){},maybeBindParticipantAccount(){},
  };
  t.after(()=>p.onHide());
  return p;
}
test.beforeEach(()=>{
  storage.clear();
  calls.length=0;
  global.wx = {
    getStorageSync:k=>storage.get(k), setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),
    removeStorageSync:k=>storage.delete(k), showModal:o=>o.success({confirm:true}),
    request:options=>{calls.push(options);options.fail({errMsg:'timeout'});},
  };
});
test('table selection keeps independent drafts across players, removes draft undo, and never alters real scores',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  assert.equal(p.data.scoreViewMode, 'list');
  assert.equal(p.undoGiftDraft, undefined);
  p.switchScoreViewMode({currentTarget:{dataset:{mode:'table'}}});
  p.quickAdjustGift(tap('b',5));
  p.selectTableSeat(tap('c'));
  p.quickAdjustGift(tap('c',2));
  assert.equal(p.data.giftTotal,7);
  assert.equal(p.data.mahjongTableSeats.find(s=>s.id==='b').pointsInput,'5');
  assert.equal(p.data.mahjongTableSeats.find(s=>s.id==='c').pointsInput,'2');
  assert.equal(p.data.mahjongTableSeats.find(s=>s.id==='c').totalPoints,0);
  p.clearGiftRecipient(tap('c'));
  assert.equal(p.data.giftTotal,5);
  p.clearAllGifts();
  assert.equal(p.data.giftTotal,0);
  p.quickAdjustGift(tap('b',5));
  await p.applyRoom({...room(6),participants:room().participants.filter(s=>s.id!=='b')});
  assert.equal(p.data.giftTotal,0);
});
test('a timeout confirms the exact batch and the host can still reverse it from history after the notice expires',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const p = page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  wx.request = o=>{
    calls.push(o);
    if (calls.length===1) return o.fail({errMsg:'timeout'});
    if (calls.length===2) return success(o,{room:room(7,[{...batch,id:'newer',number:2},batch]),giftBatchId:batch.id});
    success(o,{room:room(8,[{id:'rev',kind:'reversal',reversesBatchId:batch.id},batch])});
  };
  await p.submitGifts();
  assert.equal(calls.length,2);
  assert.equal(calls[1].method,'GET');
  assert.equal(new URL(calls[1].url).searchParams.get('giftActionId'),calls[0].data.clientActionId);
  assert.equal(p.data.room.version,7);
  assert.equal(p.data.giftTotal,0);
  assert.equal(p.data.giftReceipt.batchId,batch.id);
  assert.equal(p.data.giftReceipt.label,'已给b');
  assert.equal(p.data.giftReceipt.points,5);
  t.mock.timers.tick(1600);
  assert.equal(p.data.giftReceipt,null);
  const entry = p.data.giftHistory.find(row => row.id === batch.id);
  assert.equal(entry.canReverse,true);
  await p.reverseGift(tap(entry.id));
  assert.match(calls[2].url,/batch-1\/reverse$/);
  assert.equal(p.data.giftReceipt,null);
});
for (const gameType of ['mahjong', 'generic']) {
  test(gameType + ' updates received points and history without a score popup', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date']});
    const p = page(t);
    await p.applyRoom({...room(), gameType, selfParticipantId:'b'});
    const after = {...room(6, [batch]), gameType, selfParticipantId:'b'};
    after.participants[0].totalPoints = -5;
    after.participants[1].totalPoints = 5;
    await p.applyRoom(after);

    assert.equal(p.data.motionNotice, '');
    assert.equal(p.data.giftReceipt, null);
    assert.equal(p.data.participants[0].scoreText, '+5');
    assert.equal(p.data.giftHistory[0].items[0].text, 'a 给 b 5 分');
    if (gameType === 'mahjong') {
      assert.equal(p.data.motionSeatDeltas.b, '+5');
      assert.equal(p.data.motionTransfers.length, 1);
      t.mock.timers.tick(1300);
      assert.deepEqual(p.data.motionSeatDeltas, {});
      assert.deepEqual(p.data.motionTransfers, []);
      assert.equal(p.data.motionScoreRows.find(row => row.id === 'b').displayScoreText, '+5');
    }
  });
}
test('a local mahjong gift shows just the recipient and amount, even when the leader changes',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const p=page(t);
  const before=room();
  before.participants[1].displayName='小满';
  before.participants.forEach((person,i)=>{person.totalPoints=[12,4,-16][i];});
  await p.applyRoom(before);
  p.quickAdjustGift(tap('b',12));
  const after=structuredClone(before);
  after.version++;
  after.participants[0].totalPoints=0;
  after.participants[1].totalPoints=16;
  after.giftBatches=[{...batch,gifts:[{...batch.gifts[0],points:12}]}];
  wx.request=o=>success(o,{room:after});
  await p.submitGifts();
  assert.equal(p.data.overtakeBanner,null);
  assert.equal(p.data.settleConfettiTrigger,0);
  assert.equal(p.data.motionQueshenSwap.toId,'b');
  assert.equal(p.data.giftReceipt.label,'已给小满');
  assert.equal(p.data.giftReceipt.points,12);
  t.mock.timers.tick(1599);
  assert.ok(p.data.giftReceipt);
  t.mock.timers.tick(1);
  assert.equal(p.data.giftReceipt,null);
});
test('a reversed receipt recovered after a timeout never reports a successful gift',async t=>{
  const p=page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  wx.request=o=>o.method==='POST' ? o.fail({errMsg:'timeout'}) :
    success(o,{room:room(7,[{id:'rev',kind:'reversal',reversesBatchId:batch.id},batch]),giftBatchId:batch.id});
  await p.submitGifts();
  assert.equal(p.data.giftReceipt.label,'已撤销');
  assert.equal(p.data.giftReceipt.points,5);
});
test('a new guest gift replaces the previous timer and a host reversal dismisses only the matching receipt',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const p=page(t);
  const first={...batch,createdBy:'b',gifts:[{fromParticipantId:'b',toParticipantId:'c',points:5}]};
  const second={...first,id:'second',number:2,gifts:[{fromParticipantId:'b',toParticipantId:'a',points:3}]};
  const snapshot=(version,batches=[])=>({...room(version,batches),selfParticipantId:'b',gameType:'generic'});
  await p.applyRoom(snapshot(5));
  p.quickAdjustGift(tap('c',5));
  wx.request=o=>success(o,{room:snapshot(6,[first])});
  await p.submitGifts();
  t.mock.timers.tick(900);
  p.quickAdjustGift(tap('a',3));
  wx.request=o=>success(o,{room:snapshot(7,[second,first])});
  await p.submitGifts();
  t.mock.timers.tick(800);
  const reversal={id:'rev-1',kind:'reversal',reversesBatchId:first.id};
  await p.applyRoom(snapshot(8,[reversal,second,first]));
  assert.equal(p.data.giftReceipt.label,'已给a');
  assert.equal(p.data.giftReceipt.points,3);
  await p.applyRoom(snapshot(9,[{...reversal,id:'rev-2',reversesBatchId:second.id},reversal,second,first]));
  assert.equal(p.data.giftReceipt,null);
});
test('uncertain writes survive page disposal and retry only via the original operation',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  await p.submitGifts();
  await p.submitGifts();
  p.clearAllGifts();
  p.quickAdjustGift(tap('b',2));
  assert.equal(p.data.giftTotal,5);
  assert.equal(p.data.canSubmitGifts,false);
  assert.equal(calls.length,2);
  p.onUnload();
  const next = page(t);
  wx.request = o=>{
    calls.push(o);
    if (o.method==='GET') return success(o,{room:room(),giftBatchId:''});
    success(o,{room:room(6,[batch])});
  };
  next.data.roomId='r';
  await next.loadRoom();
  assert.equal(next.data.giftTotal,5);
  assert.equal(next.data.canSubmitGifts,false);
  assert.ok(next.data.giftPending);
  await next.retryPendingGift();
  assert.equal(calls.filter(o=>o.method==='POST').length,2);
  assert.deepEqual(calls.at(-1).data,calls[0].data);
  assert.equal(next.data.giftPending,false);
  assert.equal(next.data.giftTotal,0);
});
test('same sender and amount in another batch never counts as the original receipt',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  wx.request = o=>{
    calls.push(o);
    if (o.method==='POST') return o.fail({errMsg:'timeout'});
    success(o,{room:room(6,[batch]),giftBatchId:''});
  };
  await p.submitGifts();
  assert.equal(p.data.giftReceipt,null);
  assert.equal(p.data.giftTotal,5);
  assert.equal(p.data.giftPending,false);
  assert.match(p.data.giftError,/未入账/);
  assert.equal(calls.length,2);
});
test('a legacy response without a receipt cannot trigger a new action or replace a newer snapshot',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  wx.request = o=>{
    calls.push(o);
    if (calls.length===1) return success(o,{});
    if (o.method==='GET') return success(o,{room:room(7,[{...batch,id:'later',number:2},batch])});
    success(o,{room:room(6,[batch])});
  };
  await p.submitGifts();
  assert.equal(p.data.giftPending,true);
  assert.equal(p.data.giftReceipt,null);
  await p.reverseGift(tap('later'));
  p.openSettlement();
  assert.equal(p.data.settlementOpen,false);
  assert.equal(calls.length,2);
  await p.retryPendingGift();
  assert.deepEqual(calls[2].data,calls[0].data);
  assert.equal(p.data.room.version,7);
  assert.equal(p.data.giftReceipt.batchId,batch.id);
});
test('a final snapshot releases an in-flight submit and ignores its late receipt',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  let respond;
  wx.request = o=>{respond=()=>success(o,{room:room(6,[batch])});};
  const pending=p.submitGifts();
  assert.equal(p.data.busy,true);
  await p.applyRoom({...room(7,[batch]),status:'settled'});
  respond();
  await pending;
  assert.equal(p.data.busy,false);
  assert.equal(p.data.room.status,'settled');
  assert.equal(p.data.giftPending,false);
  assert.equal(p.data.giftReceipt,null);
});
test('quick increments preserve invalid drafts until they are explicitly corrected',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  p.handleGiftInput({...tap('b'),detail:{value:'2147483648'}});
  p.quickAdjustGift(tap('b',5));
  assert.equal(p.data.recipients[0].pointsInput,'2147483648');
  assert.equal(p.data.canSubmitGifts,false);
  assert.match(p.data.giftError,/修正/);
});

test('mahjong defaults to leaderboard, long press repeats cleanly, and view preference persists', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const p = page(t);
  await p.applyRoom(room());
  assert.equal(p.data.scoreViewMode, 'list');
  p.quickAdjustGift(tap('b',-1));
  assert.equal(p.data.giftTotal,0);
  p.quickAdjustGift(tap('b',2));
  p.startQuickHold({...tap('b',5),touches:[{clientX:10,clientY:10}]});
  t.mock.timers.tick(300);
  t.mock.timers.tick(265);
  assert.equal(p.data.giftTotal,17);
  p.moveQuickHold({touches:[{clientX:150,clientY:150}]});
  t.mock.timers.tick(600);
  assert.equal(p.data.giftTotal,17);
  p.selectTableSeat(tap('c'));
  assert.equal(p.data.tableSelectedRecipientId,'c');
  p.switchScoreViewMode({currentTarget:{dataset:{mode:'table'}}});
  const next = page(t);
  await next.applyRoom(room());
  assert.equal(next.data.scoreViewMode,'table');
});

test('header settlement entry guides hosts before scoring and opens settlement once scored', async t => {
  const p = page(t);
  await p.applyRoom(room(5, []));
  assert.equal(p.data.canSettleNow, false);
  p.handleHeaderSettlementTap();
  assert.equal(p.data.settlementOpen, false);
  assert.match(p.data.toastText, /记分后即可结算/);

  await p.applyRoom(room(6, [batch]));
  assert.equal(p.data.canSettleNow, true);
  p.handleHeaderSettlementTap();
  assert.equal(p.data.settlementOpen, true);

  const guest = page(t);
  await guest.applyRoom({ ...room(6, [batch]), selfParticipantId: 'b' });
  assert.equal(guest.data.canSettleNow, false);
  guest.handleHeaderSettlementTap();
  assert.equal(guest.data.settlementOpen, false);
});

test('mahjong throne swap triggers both queshen swap motion and queshen overtake banner', async t => {
  const p = page(t);
  const r1 = room(5, []);
  r1.participants[0].totalPoints = 12;
  r1.participants[1].totalPoints = 4;
  r1.participants[2].totalPoints = -16;
  await p.applyRoom(r1);
  assert.equal(p.data.motionScoreRows.find(row => row.id === 'a').isQueshen, true);

  const r2 = room(6, [{ ...batch, gifts: [{ fromParticipantId: 'a', toParticipantId: 'b', points: 10 }] }]);
  r2.participants[0].totalPoints = 2;
  r2.participants[1].totalPoints = 14;
  r2.participants[2].totalPoints = -16;
  await p.applyRoom(r2);
  assert.equal(p.data.motionQueshenSwap.kind, 'swap');
  assert.equal(p.data.motionQueshenSwap.fromId, 'a');
  assert.equal(p.data.motionQueshenSwap.toId, 'b');
  assert.deepEqual(p.data.overtakeBanner, { name: 'b', pts: 14, isMahjong: true });
});

test('a quick gift replaces an earlier leader banner without letting it reappear after the receipt', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const p = page(t);
  await p.applyRoom(room());
  p.showOvertakeBanner('b', 14, 'mahjong');
  p.quickAdjustGift(tap('b',5));
  wx.request=o=>success(o,{room:room(6,[batch])});
  await p.submitGifts();
  t.mock.timers.tick(1600);
  assert.equal(p.data.giftReceipt,null);
  assert.equal(p.data.overtakeBanner,null);
});

test('draft recovery requires consent, matches by id and blocks changed rosters until reviewed', async t => {
  const p = page(t);
  await p.applyRoom(room());
  p.quickAdjustGift(tap('b',5));
  p.quickAdjustGift(tap('c',2));
  const other = page(t);
  await other.applyRoom({...room(), selfParticipantId:'c'});
  assert.equal(other.data.restoreDraft,null);
  const next = page(t);
  const changed = room(6);
  changed.participants[1].id='d';
  await next.applyRoom(changed);
  assert.equal(next.data.restoreDraft.changed,true);
  assert.equal(next.data.giftTotal,0);
  await next.submitGifts();
  assert.equal(calls.length,0);
  next.recoverDraft({currentTarget:{dataset:{action:'restore'}}});
  assert.equal(next.data.giftTotal,2);
  assert.equal(next.data.recipients.find(r=>r.id==='d').pointsInput,'');
  assert.equal(next.data.canSubmitGifts,false);
  const again = page(t);
  await again.applyRoom(changed);
  assert.equal(again.data.restoreDraft.changed,true);
  next.reviewGiftRecipients();
  assert.equal(next.data.canSubmitGifts,true);
  await next.applyRoom({...room(7),status:'settled'});
  assert.equal(storage.has('funboxGiftDraftV1:r:a'),false);
});

test('live rank changes update scores while an open general editor stays in place', async t => {
  const p = page(t);
  await p.applyRoom({...room(),gameType:'generic'});
  p.toggleEditor(tap('b'));
  const updated = {...room(6),gameType:'generic'};
  updated.participants[2].totalPoints=8;
  updated.participants[0].totalPoints=-8;
  await p.applyRoom(updated);
  assert.deepEqual(p.data.boardRows.map(row=>row.id),['a','b','c']);
  assert.equal(p.data.boardRows[2].totalPoints,8);
  p.toggleEditor(tap('b'));
  assert.equal(p.data.boardRows[0].id,'c');
  p.toggleEditor(tap('a'));
  assert.equal(p.data.expandedId,'');
});

test('general members can give to several others only from their own score', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const general = {...room(), gameType:'generic', selfParticipantId:'b'};
  const p = page(t);
  await p.applyRoom(general);
  assert.deepEqual(p.data.recipients.map(person => person.id), ['a','c']);
  p.toggleEditor(tap('a'));
  assert.equal(p.data.expandedId,'a');
  p.quickAdjustGift(tap('a',5));
  p.quickAdjustGift(tap('b',10));
  p.quickAdjustGift(tap('c',3));
  assert.equal(p.data.giftTotal,8);
  const next = page(t);
  await next.applyRoom(general);
  next.recoverDraft({currentTarget:{dataset:{action:'restore'}}});
  assert.equal(next.data.giftPreview,'你 给 a 5 分，c 3 分');
  assert.equal(next.data.canSubmitGifts,true);
  const allocations = [{toParticipantId:'a',points:5},{toParticipantId:'c',points:3}];
  wx.request=o=>{
    calls.push(o);
    success(o,{room:{...general,version:6,giftBatches:[{...batch,createdBy:'b',
      gifts:allocations.map(g=>({...g,fromParticipantId:'b'}))}]}});
  };
  await next.submitGifts();
  assert.equal('fromParticipantId' in calls[0].data,false);
  assert.deepEqual(calls[0].data.allocations,allocations);
  assert.equal(next.data.giftTotal,0);
  assert.equal(next.data.giftHistory[0].canReverse,false);
  assert.equal(next.data.giftReceipt.label,'已给 2 人，共');
  assert.equal(next.data.giftReceipt.points,8);
  assert.deepEqual(next.data.giftHistory[0].items.map(item=>item.text),['b 给 a 5 分','b 给 c 3 分']);
  t.mock.timers.tick(1600);
  assert.equal(next.data.giftReceipt,null);
  assert.equal(storage.has('funboxGiftDraftV1:r:b'),false);
});

test('legacy delegated drafts and retries never become personal gifts', async t => {
  const legacy = {...room(5,[{...batch,createdBy:'c'}]),gameType:'generic',scoringMode:'managed',recorderId:'c'};
  storage.set('funboxGiftDraftV1:r:a', {managed:true,giverId:'c',roster:['a','b'],values:[['b','5']]});
  storage.set('funboxPendingGiftV1:r:a', {roomId:'r',actor:'a',giverId:'c',version:5,actionId:'old',
    allocations:[{toParticipantId:'b',points:5}]});
  const p = page(t);
  await p.applyRoom(legacy);
  assert.equal(p.data.restoreDraft,null);
  assert.equal(p.data.giftPending,false);
  assert.equal(p.data.giftTotal,0);
  assert.deepEqual(p.data.recipients.map(person => person.id), ['b','c']);
  assert.equal(p.data.giftHistory[0].items[0].text,'a 给 b 5 分');
  assert.equal(storage.has('funboxGiftDraftV1:r:a'),false);
  assert.equal(storage.has('funboxPendingGiftV1:r:a'),false);
  await p.retryPendingGift();
  assert.equal(calls.length,0);
});

test('member filters include both sides of a transfer, and seat swaps use the latest room version', async t => {
  const p=page(t);
  await p.applyRoom(room(5,[batch]));
  p.openPanel({currentTarget:{dataset:{panel:'history'}}});
  p.filterHistory(tap('b'));
  assert.equal(p.data.historyMatches.length,1);
  p.filterHistory(tap('a'));
  assert.equal(p.data.historyMatches.length,1);
  p.filterHistory(tap('c'));
  assert.equal(p.data.historyMatches.length,0);
  const q=page(t);
  q.ensureInviteToken=()=>{};
  q.ensureInviteCode=()=>{};
  const waiting = {...room(6),status:'waiting',maxPlayers:4};
  await q.applyRoom(waiting);
  q.openPanel({currentTarget:{dataset:{panel:'seats'}}});
  for(const index of [0,2]) q.pickSeat({currentTarget:{dataset:{index}}});
  assert.deepEqual(q.data.seatPlayers.map(p=>p.id),['c','b','a']);
  await q.applyRoom({...waiting,version:7});
  await q.saveOptions();
  assert.equal(calls.length,0);
  assert.match(q.data.panelError,/房间已更新/);
});

test('opening a low editor and showing the keyboard scrolls only enough to clear confirmation', async t => {
  const p = page(t);
  await p.applyRoom({...room(),gameType:'generic'});
  const offsets=[];
  wx.pageScrollTo=({scrollTop})=>offsets.push(scrollTop);
  let dockTop=560;
  wx.createSelectorQuery=()=>({
    select(){return this;},boundingClientRect(){return this;},selectViewport(){return this;},scrollOffset(){return this;},
    exec(cb){cb([{top:350,bottom:600},{top:dockTop},{scrollTop:100}]);},
  });
  p.toggleEditor(tap('c'));
  dockTop=400;
  p.setKeyboard({currentTarget:{dataset:{index:2}},detail:{height:210}});
  assert.deepEqual(offsets,[156,316]);
  p.resetKeyboard();
  assert.equal(p.data.scoreKeyboard,0);
});
