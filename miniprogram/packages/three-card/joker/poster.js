const { ACTS, LEGACY_ACTS } = require('./session')

// Keep room IDs, hands, invitation codes and account details out of the poster.
function posterData(report, nickname) {
  const friends = !!report.standings.length
  const bestHand = report.log.find(hand => hand.gain && hand.gain === report.best)
  const posterRoom = {
    title: report.rules === 2 ? (report.won ? '巡演通关！' : '第 ' + report.act + ' 幕第 ' + report.round + ' 轮谢幕') :
      report.won ? '三幕全通关！' : '第 ' + report.act + ' 幕谢幕',
    mode: report.mode, friends, date: report.date, name: nickname || '小玩家',
    total: report.total, best: report.best, hand: bestHand ? bestHand.name : '',
    team: report.team.map(p => p.name).join(' · ')
  }
  const posterRows = friends
    ? report.standings.map(p => ({ name: p.name, total: p.total, mine: p.mine, rank: p.rank }))
    : (report.rules === 2 ? ACTS : LEGACY_ACTS).slice(0, report.act).map((name, i) => ({
        name, total: report.log.reduce((sum, h) => h.act === i + 1 ? sum + h.gain : sum, 0)
      }))
  return { posterRoom, posterRows }
}

module.exports = { posterData }
