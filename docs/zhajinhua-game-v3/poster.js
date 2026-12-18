// 战报只接收已结算的排行和房间名，不带邀请码、玩家凭证或手牌。
const FriendPoster=(()=>{
  const poster=typeof module==='undefined'?ScorePoster:require('../../miniprogram/utils/score-poster');
  const {formatCNY}=typeof module==='undefined'?ScoreFormat:require('../../miniprogram/utils/score-format');

  // 按分币抵消，优先最少笔数。同笔数按入座顺序选取，避免客户端之间结果不同。
  function suggestions(rows) {
    const people=rows.filter(p=>p.amount).sort((a,b)=>a.pid-b.pid);
    // 海报至多显示 8 笔。换座后人数超过此范围时不展示可能不完整的建议。
    if(people.length>9) return null;
    const memo=new Map();
    function solve(amounts) {
      const i=amounts.findIndex(Boolean);
      if(i<0) return [];
      const key=amounts.join(',');
      if(memo.has(key)) return memo.get(key);
      let best;
      for(let j=i+1;j<amounts.length;j++) {
        if(amounts[i]*amounts[j]>=0) continue;
        const [from,to]=amounts[i]<0?[i,j]:[j,i];
        const cents=Math.min(-amounts[from],amounts[to]);
        const next=amounts.slice();
        next[from]+=cents;
        next[to]-=cents;
        const tail=solve(next);
        if(!best || tail.length+1<best.length) best=[{
          fromName:people[from].name,toName:people[to].name,amountText:formatCNY(cents)
        },...tail];
        if(!next[i] && !next[j]) break;
      }
      if(!best) throw Error('结算金额不平，请核对战绩');
      memo.set(key,best);
      return best;
    }
    return solve(people.map(p=>p.amount));
  }

  function prepare({title,records,final}) {
    const names=new Set();
    const rows=final.rows.map(p=>{
      const name=names.has(p.name)?p.name+'·'+p.pid:p.name;
      names.add(p.name);
      return {...p,name,totalPoints:p.net,amountCents:p.amount};
    });
    return {room:{name:title,gameType:'zhajinhua',settledAt:final.settledAt},
      count:records.length,settlementRateText:formatCNY(final.cents),
      settlementRows:rows,settlementTransfers:suggestions(rows)};
  }

  function model(data,options) {
    const m=poster.buildPosterModel({...data,options:{showMoney:options.showMoney,
      showTransfers:options.showTransfers && !!data.settlementTransfers}});
    m.gameTag='炸金花 · 已结算';
    m.metaLine=data.settlementRows.length+' 人 · 共 '+data.count+' 局'+
      (options.showMoney?' · 每分 '+data.settlementRateText:'');
    // 同一房间多次换人，仍保留所有曾经入局的玩家。
    const max=Math.max(1,...data.settlementRows.map(p=>Math.abs(p.net)));
    while(m.rows.length<data.settlementRows.length) {
      const extra=poster.buildPosterModel({settlementRows:data.settlementRows.slice(m.rows.length),options});
      for(const row of extra.rows) {
        row.rank=m.rows.length+1;
        if(row.totalPoints) row.barPct=Math.max(12,Math.round(Math.abs(row.totalPoints)/max*100));
        m.rows.push(row);
        m.height+=64;
      }
    }
    return m;
  }
  function draw(canvas,data,options,logoImage) {
    const m=model(data,options);
    const scale=Math.min(2,Math.floor(16000/m.height*100)/100);
    canvas.width=m.width*scale;
    canvas.height=m.height*scale;
    const ctx=canvas.getContext('2d');
    ctx.scale(scale,scale);
    poster.drawPosterOnCanvas(ctx,m,options.theme,{logoImage});
    canvas.setAttribute('aria-label',m.roomTitle+'，'+m.metaLine+'。'+m.rows.map(r=>r.name+' '+r.valueText).join('，'));
  }
  return {prepare,model,draw};
})();
if(typeof module!=='undefined') module.exports=FriendPoster;
