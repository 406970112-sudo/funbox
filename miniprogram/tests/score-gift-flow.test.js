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
test('table selection keeps independent drafts and undo across players, and never alters real scores',async t=>{
  const p = page(t);
  await p.applyRoom(room());
  p.switchScoreViewMode({currentTarget:{dataset:{mode:'table'}}});
  p.quickAdjustGift(tap('b',5));
  p.selectTableSeat(tap('c'));
  p.quickAdjustGift(tap('c',2));
  assert.equal(p.data.giftTotal,7);
  assert.equal(p.data.mahjongTableSeats.find(s=>s.id==='b').pointsInput,'5');
  assert.equal(p.data.mahjongTableSeats.find(s=>s.id==='c').pointsInput,'2');
  assert.equal(p.data.mahjongTableSeats.find(s=>s.id==='c').totalPoints,0);
  p.undoGiftDraft();
  assert.equal(p.data.giftTotal,5);
  p.clearAllGifts();
  p.undoGiftDraft();
  assert.equal(p.data.giftTotal,5);
  await p.applyRoom({...room(6),participants:room().participants.filter(s=>s.id!=='b')});
  p.undoGiftDraft();
  assert.equal(p.data.canUndoGift,false);
  assert.equal(p.data.giftTotal,0);
});
test('a timeout looks up the exact receipt, keeps the latest scores and offers host reversal by exact id',async t=>{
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
  await p.reverseGift(tap(p.data.giftReceipt.batchId));
  assert.match(calls[2].url,/batch-1\/reverse$/);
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
