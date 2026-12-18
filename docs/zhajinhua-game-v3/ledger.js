// 牌局只记分，散房时才用麻将记分的金额格式换算。
const FriendLedger=(()=>{
  const {parseYuanToCents,formatCNY}=typeof module==='undefined'?ScoreFormat:require('../../miniprogram/utils/score-format');

  function record(room) {
    const g=room.game;
    if (!g?.result || room.records.at(-1)?.number===g.number) return;
    const players=g.players.map(({id,name,avatar,paid,share,bonus})=>({
      pid:room.members[id].pid,name,avatar,paid,share,bonus,base:share-paid,net:share-paid+bonus,
      won:g.result.winners.includes(id)
    }));
    room.records.push({number:g.number,players,pot:g.result.amount,
      bonuses:g.events.filter(e=>e.type==='bonus'),transfers:g.transfers});
  }
  function totals(records) {
    const all=new Map();
    for(const record of records) for(const p of record.players) {
      if(!all.has(p.pid)) all.set(p.pid,{pid:p.pid,name:p.name,avatar:p.avatar,count:0,wins:0,base:0,bonus:0,net:0});
      const row=all.get(p.pid);
      row.count++;
      row.wins+=Number(p.won);
      row.base+=p.base;
      row.bonus+=p.bonus;
      row.net+=p.net;
    }
    return [...all.values()].sort((a,b)=>b.net-a.net || a.pid-b.pid);
  }
  function calculate(records,rate) {
    const cents=parseYuanToCents(rate);
    if(!cents) throw Error('请输入 0.01～10000 元，最多两位小数');
    const rows=totals(records);
    // 奇数分币乘半分时会出现半分币尾差。先向下取整，按入座顺序补齐余分。
    const halves=[];
    let balance=0;
    for (const row of rows) {
      const exact=row.net*cents;
      if(!Number.isSafeInteger(exact*2)) throw Error('金额超出范围，请减小每分金额');
      row.amount=Math.floor(exact);
      if(row.amount!==exact) halves.push(row);
      balance+=row.amount;
    }
    halves.sort((a,b)=>a.pid-b.pid);
    if(halves.length!==-balance*2) throw Error('总分不平，请核对战绩');
    for(let i=0;i< -balance;i++) halves[i].amount++;
    return {rows,cents,rounded:!!halves.length};
  }
  return {record,totals,calculate,formatCNY,parseYuanToCents};
})();
if(typeof module!=='undefined') module.exports=FriendLedger;
