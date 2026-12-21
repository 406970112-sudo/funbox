const test = require('node:test');
const assert = require('node:assert/strict');
const poker = require('../utils/poker-state');
function room(phase='betting') { return {id:'r',status:'active',selfParticipantId:'a',centsPerPoint:50,zhaJinHuaSettings:{rulesVersion:2,maxBetPoints:20,baoziBonusPoints:10,shunjinBonusPoints:5},participants:[{id:'a',displayName:'甲',role:'host',seatStatus:'seated',totalPoints:0},{id:'b',displayName:'乙',seatStatus:'seated',totalPoints:0}],currentZhaJinHuaHand:{id:'h',rulesVersion:3,phase,circleNumber:2,number:1,currentBetPoints:5,potPoints:11,currentTurnParticipantId:'a',players:[{participantId:'a',status:'active',bonusEligible:true,seen:false},{participantId:'b',status:'active',bonusEligible:true,seen:true}]}}; }
test('snapshot determines exact pot, blind/seen follow and turn permissions',()=>{let r=room();let v=poker.derivePoker(r,'a');assert.equal(v.hand.potPoints,11);assert.equal(v.rateMoney,'');assert.equal(v.members[0].money,'');assert.equal(v.followPoints,5);assert.equal(v.canCompare,true);r.currentZhaJinHuaHand.players[0].seen=true;assert.equal(poker.derivePoker(r,'a').followPoints,10);assert.equal(poker.derivePoker(r,'b').canAct,false);assert.equal(poker.derivePoker(r,'a',{offline:true}).canAct,false);assert.equal(poker.derivePoker(r,'a',{busy:true}).canAct,false);});
test('paid comparison restores selection without charging again',()=>{const r=room('comparing');r.currentZhaJinHuaHand.pendingComparison={actorParticipantId:'a',points:5};const v=poker.derivePoker(r,'a');assert.equal(v.comparePending,true);assert.equal(v.canCompare,false);assert.deepEqual(v.compareTargets.map(p=>p.id),['b']);assert.equal(poker.derivePoker(r,'b').comparePending,false);});
test('bonus uses frozen roster including folded and members only change between hands',()=>{const r=room('bonus');r.currentZhaJinHuaHand.players[1].status='folded';assert.equal(poker.derivePoker(r,'a').bonusPlayers.length,2);assert.equal(poker.derivePoker(r,'a').betweenHands,false);r.currentZhaJinHuaHand.phase='finished';r.participants.push({id:'c',seatStatus:'pending'});const v=poker.derivePoker(r,'a');assert.equal(v.canStart,true);assert.equal(v.pendingMembers.length,1);assert.equal(v.canManage,true);r.pendingHostParticipantId='b';assert.equal(poker.derivePoker(r,'b').canAcceptHost,true);});
test('turn reminders only fire once on a new own turn and not initial reconnect',()=>{const r=room();assert.equal(poker.shouldRemind(null,r,'a'),false);const previous=room();previous.currentZhaJinHuaHand.currentTurnParticipantId='b';assert.equal(poker.shouldRemind(previous,r,'a'),true);assert.equal(poker.shouldRemind(r,r,'a'),false);});
test('room creation drops obsolete rate and headcount even from a cached preset', () => {
  const data = {roomName:'老友局', hostNickname:'甲', roomPassword:'666666', rate:'1.00', antePoints:'1', maxBetPoints:'10', compareThreshold:'3', baoziBonusPoints:'10', shunjinBonusPoints:'5'};
  const input = poker.createPokerInput(data);
  assert.equal(input.maxPlayers, 0);
  assert.equal('centsPerPoint' in input, false);
  assert.deepEqual(input.zhaJinHuaSettings, {rulesVersion:2, antePoints:1, maxBetPoints:10, baoziBonusPoints:10, shunjinBonusPoints:5});
  assert.throws(() => poker.createPokerInput({...data, antePoints:'1.5'}));
  assert.throws(() => poker.createPokerInput({...data, maxBetPoints:'0'}));
});

test('one-on-one opens in the second circle, showdown additionally needs the frozen cap', () => {
  const r = room(), h = r.currentZhaJinHuaHand;
  for (const id of ['c','d','e']) h.players.push({participantId:id, status:'active'});
  h.settings = {...r.zhaJinHuaSettings, maxBetPoints:10};
  h.circleNumber = 1;
  h.currentBetPoints = 10;
  assert.equal(poker.derivePoker(r,'a').canCompare, false);
  assert.equal(poker.derivePoker(r,'a').canPropose, false);
  h.circleNumber++;
  h.currentBetPoints = 5;
  h.players[0].seen = true;
  assert.equal(poker.derivePoker(r,'a').canCompare, true);
  assert.equal(poker.derivePoker(r,'a').canPropose, false);
  h.currentBetPoints = 10;
  assert.equal(poker.derivePoker(r,'a').canCompare, true);
  assert.equal(poker.derivePoker(r,'a').canPropose, true);
  assert.equal(poker.derivePoker(r,'b').canPropose, false);
  h.showdownProposed = true;
  assert.equal(poker.derivePoker(r,'a').canCompare, true);
  assert.equal(poker.derivePoker(r,'a').canPropose, false);
});

test('lobby preview and active seats use the table order even when the host changes', () => {
  const r = room(), h = r.currentZhaJinHuaHand;
  r.currentZhaJinHuaHand = null;
  r.participants.push({id:'c',displayName:'丙'}, {id:'d',displayName:'丁'}, {id:'e',displayName:'戊'});
  const ids = ['b','a','c','d','e'];
  r.nextZhaJinHuaOpening = {seatParticipantIds:ids, dealerParticipantId:'c', starterParticipantId:'a'};
  let v = poker.derivePoker(r,'b');
  assert.equal(v.dealerName,'丙');
  assert.equal(v.starterName,'甲');
  assert.deepEqual(v.seats.map(s=>s.id),ids);
  delete r.nextZhaJinHuaOpening;
  r.currentZhaJinHuaHand = h;
  h.players = ids.map((participantId,i)=>({participantId,position:i+1,status:'active'}));
  Object.assign(h,{dealerParticipantId:'c',starterParticipantId:'a'});
  v = poker.derivePoker(r,'b');
  assert.equal(v.seats.find(s=>s.isDealer).id,'c');
  assert.equal(v.nextActorName,'乙');
  assert.deepEqual(poker.derivePoker(r,'a').compareTargets.map(p=>p.id), ['b','e','d','c']);
  h.currentTurnParticipantId = 'b';
  h.players[4].status = 'folded';
  h.players[3].status = 'eliminated';
  assert.equal(poker.derivePoker(r,'a').nextActorName,'丙');
  h.rulesVersion = 2;
  v = poker.derivePoker(r,'b');
  assert.equal(v.nextActorName,'甲');
  assert.equal(v.canPropose,true);
  assert.equal(v.bonusPlayers.length,5);
});

test('first-circle look warning and eligibility come from the current hand', () => {
  const r = room(), h = r.currentZhaJinHuaHand;
  h.circleNumber = 1;
  for (const p of h.players) delete p.bonusEligible;
  assert.equal(poker.derivePoker(r,'a').warnLookBonus,true);
  h.players[0].seen = true;
  assert.equal(poker.derivePoker(r,'a').warnLookBonus,false);
  h.phase = 'bonus';
  assert.equal(poker.derivePoker(r,'a').canRegisterBonus,false);
  Object.assign(h.players[1], {bonusEligible:true,status:'eliminated'});
  const v = poker.derivePoker(r,'a');
  assert.equal(v.canRegisterBonus,true);
  assert.deepEqual(v.bonusPlayers.map(p=>p.id),['b']);
  assert.equal(v.seats.length,2);
});

test('only remaining players without a vote may respond and voting pauses all other actions', () => {
  const r = room('voting'), h = r.currentZhaJinHuaHand;
  h.showdownVote = {version:4, agreedParticipantIds:['a']};
  h.players.push({participantId:'c', status:'folded'}, {participantId:'d', status:'eliminated'});
  for (const id of ['a','c','d','observer']) assert.equal(poker.derivePoker(r,id).canVote, false);
  const v = poker.derivePoker(r,'b');
  assert.equal(v.canVote, true);
  assert.equal(v.agreedCount, 1);
  assert.equal(v.liveCount, 2);
  assert.equal(poker.derivePoker(r,'b',{offline:true}).canVote, false);
  assert.equal(poker.derivePoker(r,'a').canAct, false);
  assert.equal(poker.derivePoker(r,'a').canCompare, false);
});
test('completed hand bill and next hand number survive current-hand clearing',()=>{const r=room('finished');r.zhaJinHuaHands=[{...r.currentZhaJinHuaHand,number:4,players:r.currentZhaJinHuaHand.players.map(p=>({...p,deltaPoints:7}))}];r.currentZhaJinHuaHand=null;const v=poker.derivePoker(r,'a');assert.equal(v.nextHandNumber,5);assert.equal(v.latestFinishedHand.number,4);assert.equal(v.resultPlayers[0].deltaText,'+7');assert.equal(v.betweenHands,true);});
test('pending applicants cannot leave seated roster and narrow screens keep twelve seats legible',()=>{const r=room();r.currentZhaJinHuaHand=null;r.participants[1].seatStatus='pending';assert.equal(poker.derivePoker(r,'b').canLeave,false);r.participants=Array.from({length:12},(_,i)=>({id:String(i),seatStatus:'seated',status:'active'}));assert.equal(poker.derivePoker(r,'0',{width:320}).seatColumns,2);assert.equal(poker.derivePoker(r,'0',{width:390}).seatColumns,2);assert.equal(poker.derivePoker(r,'0',{width:768}).seatColumns,3);});
test('cancelled hands retain numbering but never replace latest finished bill',()=>{const r=room();r.currentZhaJinHuaHand=null;r.zhaJinHuaHands=[{id:'c',number:6,status:'cancelled',players:[]},{id:'f',number:5,status:'finished',phase:'finished',players:[{participantId:'a',deltaPoints:3}]}];const v=poker.derivePoker(r,'a');assert.equal(v.nextHandNumber,7);assert.equal(v.latestFinishedHand.id,'f');assert.equal(v.resultPlayers[0].deltaText,'+3');assert.equal(v.ledger.length,2);});
test('pot emphasis follows points before settlement', () => {
  assert.deepEqual([199,200,499,500].map(poker.potPointBand), ['small','medium','medium','large']);
});
test('finite pot emphasis includes positive increment and obeys motion preferences',()=>{const before={id:'h',potPoints:10},after={id:'h',potPoints:12};assert.deepEqual(poker.potChangeFeedback(before,after,{}),{band:'small',deltaPoints:2});assert.equal(poker.potChangeFeedback(before,after,{reducedMotion:true}),null);assert.equal(poker.potChangeFeedback(before,after,{potMotion:false}),null);assert.equal(poker.potChangeFeedback(after,before,{}),null);assert.equal(poker.potChangeFeedback(before,{...after,id:'next'},{}),null);});

function seenRaiseSnapshots() {
  const before = {...room(), version: 8};
  before.currentZhaJinHuaHand.actions = [{sequence: 1, actionType: 'look', actorParticipantId: 'a', points: 0}];
  before.currentZhaJinHuaHand.players = [
    {participantId: 'a', position: 1, status: 'active', seen: true, contributionPoints: 6},
    {participantId: 'b', position: 2, status: 'active', contributionPoints: 5},
  ];
  const after = structuredClone(before);
  after.version = 9;
  after.currentZhaJinHuaHand.currentTurnParticipantId = 'b';
  after.currentZhaJinHuaHand.actions.push({sequence: 2, actionType: 'raise', actorParticipantId: 'a', points: 7});
  after.currentZhaJinHuaHand.players[0].contributionPoints = 20;
  after.currentZhaJinHuaHand.potPoints = 25;
  return {before, after};
}

test('seen raise shows the confirmed doubled contribution from the logged seat', () => {
  const {before, after} = seenRaiseSnapshots();
  const motion = poker.derivePokerMotion?.(before, after);
  assert.equal(motion?.sourcePosition, 1);
  assert.deepEqual(motion?.pot, {band: 'small', deltaPoints: 14});
  assert.equal(motion?.nextActorId, 'b');
});

test('historical or coalesced updates cannot attribute a pool increase to a single seat', () => {
  const {before, after} = seenRaiseSnapshots();
  const skipped = {...after, version: 10};
  const multiple = structuredClone(after);
  multiple.currentZhaJinHuaHand.actions.push({sequence: 3, actionType: 'fold', actorParticipantId: 'b', points: 0});
  for (const [previous, next] of [[null, after], [after, after], [after, before], [before, skipped], [before, multiple]]) {
    assert.equal(poker.derivePokerMotion?.(previous, next), null);
  }
  after.currentZhaJinHuaHand.players[0].contributionPoints = 13;
  assert.equal(poker.derivePokerMotion?.(before, after)?.pot, null);
});

test('amount feedback can be disabled independently of the confirmed new turn', () => {
  const {before, after} = seenRaiseSnapshots();
  const motion = poker.derivePokerMotion?.(before, after, {potMotion: false});
  assert.equal(motion?.pot, null);
  assert.equal(motion?.nextActorId, 'b');
});
test('actor and next seat skip folded players and wrap in seat order',()=>{const r=room();r.participants.push({id:'c',displayName:'丙'});r.currentZhaJinHuaHand.players=[{participantId:'a',position:1,status:'active'},{participantId:'b',position:2,status:'folded'},{participantId:'c',position:3,status:'active'}];let v=poker.derivePoker(r,'a');assert.equal(v.actorPosition,1);assert.equal(v.nextActorName,'丙');assert.equal(v.nextActorPosition,3);r.currentZhaJinHuaHand.currentTurnParticipantId='c';v=poker.derivePoker(r,'a');assert.equal(v.nextActorName,'甲');assert.equal(v.nextActorPosition,1);});
test('rejoining and admission notices stay visible outside management until resolved',()=>{const r=room();r.currentZhaJinHuaHand=null;r.participants[1].seatStatus='left';let view=poker.derivePoker(r,'b');assert.equal(view.seatNotice,'left');assert.equal(view.canRejoin,true);assert.equal(poker.derivePoker(r,'b',{offline:true}).seatNotice,'left');r.participants[1].seatStatus='pending';view=poker.derivePoker(r,'b');assert.equal(view.seatNotice,'pending');assert.equal(view.canRejoin,false);assert.equal(view.showAdmissionNotice,false);assert.equal(poker.derivePoker(r,'a').showAdmissionNotice,true);r.participants[1].seatStatus='seated';assert.equal(poker.derivePoker(r,'b').seatNotice,'');assert.equal(poker.derivePoker(r,'a').showAdmissionNotice,false);});
test('membership notices respect active hands and final settlement',()=>{const r=room();r.participants[1].seatStatus='left';let view=poker.derivePoker(r,'b');assert.equal(view.seatNotice,'left');assert.equal(view.canRejoin,false);r.participants[1].seatStatus='pending';assert.equal(poker.derivePoker(r,'a').showAdmissionNotice,true);assert.equal(poker.derivePoker(r,'a').canManage,false);r.status='settled';assert.equal(poker.derivePoker(r,'b').seatNotice,'');assert.equal(poker.derivePoker(r,'a').showAdmissionNotice,false);});
