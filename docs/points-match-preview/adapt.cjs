// 沿用两套原生牌桌。差异集中在积分规则、续局、核算与分享。
const fs = require('node:fs')
const read = file => fs.readFileSync(require('node:path').join(__dirname,file),'utf8')
module.exports = function preview(file,s) {
  function swap(a,b) {
    if (!(typeof a==='string' ? s.includes(a) : a.test(s))) throw Error(file+' 原模板已变化 '+a)
    s = s.replace(a,()=>b)
  }
  if(file==='table/index.wxml' || file==='holdem/index.wxml') {
    swap(/<block wx:elif="{{region.type === 'result' && mode === 'final'}}">[\s\S]*?<score-poster-sheet[^>]+\/>\s*<\/block>/,read('final.wxml'))
  }
  if(file==='table/lobby.wxml') {
    swap("item.i === 0 ? '房主 · 就位'", "item.i === (host ? 0 : 1) ? '房主 · 就位'")
  }
  if(file==='table/sheets.wxml') {
    swap('<block wx:elif="{{sheet === \'scores\'}}">','<block wx:elif="{{sheet === \'scores\'}}"><view wx:if="{{exitSummary}}" class="exit-log">超时退赛 · {{exitSummary}}</view>')
    swap('<view wx:if="{{hand && !final}}" class="row">','<view class="sub">桌上剩余 {{matchLeft[self.id]}} 分 · 互动已扣 {{spentTotal}} 分</view><button wx:if="{{personal.reward}}" class="link" bindtap="ledger">收藏奖励 +{{personal.reward}} 分 · 积分明细 ›</button><view wx:if="{{hand && !final}}" class="row">')
  }
  if(file==='table/fragments.wxml') {
    swap('净分已含喜钱，点玩家查看每局输赢','按剩余积分排名 · 净分只含牌局输赢和喜钱')
  }
  if(file==='holdem/sheets.wxml') {
    swap('<view wx:if="{{statement}}">','<view wx:if="{{statement}}"><view wx:if="{{exitSummary}}" class="exit-log">超时退赛 · {{exitSummary}}</view>')
    swap('我的单手最高 {{statement.mine.bestNet}} 分','最高单手 {{statement.mine.bestNet}} 分 · 按剩余积分排名')
    swap('<view wx:if="{{hand && !hand.ended}}">第 {{hand.number}} 手进行中，暂未计入</view>', '<view wx:if="{{hand && !hand.ended}}">第 {{hand.number}} 手进行中，暂未计入</view><button wx:if="{{personal.reward}}" class="link" bindtap="ledger">收藏奖励 +{{personal.reward}} 分 · 积分明细 ›</button>')
  }
  return s
}
