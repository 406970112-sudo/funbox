const {test}=require('node:test');
const assert=require('node:assert/strict');
const poster=require('./poster');

function report(amounts) {
  return poster.prepare({title:'周末好友局',records:[{},{}],invite:'private',password:'private',
    final:{settledAt:1700000000000,cents:50,rows:amounts.map((amount,i)=>({
      name:'玩家'+i,pid:i+1,net:amount/50,amount
    }))}});
}

test('复用战报模板，隐藏金额时同时关闭单价、金额与转账建议，不携带入座凭证',()=>{
  const data=report([2300,650,-1350,-1600]);
  const score=poster.model(data,{showMoney:false,showTransfers:true});
  assert.equal(score.showTransfersBox,false);
  assert.deepEqual(score.transfers,[]);
  assert.equal(score.mvp.primaryValue,'+46 分');
  assert.equal(score.metaLine,'4 人 · 共 2 局');
  assert.ok(score.rows.every(p=>p.valueText===p.scoreText));
  assert.ok(!JSON.stringify(data).includes('private'));
  const full=poster.model(data,{showMoney:true,showTransfers:true});
  assert.equal(full.mvp.primaryValue,'+¥23.00');
  assert.equal(full.transfers.length,3);
  assert.equal(full.dateText,score.dateText);
  assert.equal(poster.model(data,{showMoney:true,showTransfers:false}).showTransfersBox,false);
});

test('战报按分币选择较少笔数，同额抵消，转账前后金额一致',()=>{
  const amounts=[800,700,600,-200,-700,-600,-600];
  const {settlementTransfers:items}=report(amounts);
  assert.equal(items.length,4);
  const balances=amounts.map(()=>0);
  for(const {fromName,toName,amountText} of items) {
    const cents=Math.round(Number(amountText.slice(1))*100);
    balances[Number(fromName.slice(2))]-=cents;
    balances[Number(toName.slice(2))]+=cents;
  }
  assert.deepEqual(balances,amounts);
  assert.deepEqual(report([0,0,0]).settlementTransfers,[]);
});

test('换座超过模板上限后不截断榜单，不显示不完整的转账建议',()=>{
  const data=report([1200,...Array(12).fill(-100)]);
  const m=poster.model(data,{showMoney:true,showTransfers:true});
  assert.equal(m.rows.length,13);
  assert.equal(m.rows.at(-1).rank,13);
  assert.equal(m.showTransfersBox,false);
});
