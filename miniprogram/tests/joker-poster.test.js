const test = require('node:test')
const assert = require('node:assert/strict')
const { posterData } = require('../packages/three-card/joker/poster')
const { buildPosterModel, drawPosterOnCanvas } = require('../packages/three-card/joker/poster-sheet/canvas')

const solo = {
  mode: '练习', total: 1028, best: 508, date: '12月29日 14:55', won: true, act: 3,
  team: [{ name: '鼓点' }, { name: '火箭' }],
  log: [{ act: 3, gain: 508, name: '四条' }, { act: 2, gain: 320 }, { act: 1, gain: 200 }, { act: 1, gain: 0 }],
  standings: []
}
const friends = {
  ...solo, mode: '积分赛',
  standings: [
    { name: '小云', total: 1028, mine: true, avatar: 'hidden', delta: 0 },
    { name: '团子', total: 1028 }, { name: '小狐狸', total: 920 }, { name: '小米', total: 799 }
  ]
}
function fields(report) {
  const { posterRoom, posterRows } = posterData(report, '小云')
  return { room: posterRoom, settlementRows: posterRows }
}

test('战报按幕汇总有效分数，隐藏昵称不隐藏幕名，保留最佳牌型', () => {
  const model = buildPosterModel({ ...fields(solo), anonymous: true })
  assert.deepEqual(model.rows.map(r => r.total), [200, 320, 508])
  assert.equal(model.rows[0].name, '初登舞台')
  assert.equal(model.hand, '四条')
  assert.equal(model.name, '小玩家')
  assert.equal(model.team, '鼓点 · 火箭')
  const ended = buildPosterModel(fields({ ...solo, won: false, act: 2 }))
  assert.equal(ended.rows.length, 2)
  assert.equal(ended.title, '第 2 幕谢幕')
})

test('好友战报支持并列、匿名和三主题 Canvas 绘制，缺图回退可读', () => {
  const model = buildPosterModel({ ...fields(friends), anonymous: true })
  assert.deepEqual(model.rows.map(r => r.rank), [1, 1, 3, 4])
  assert.doesNotMatch(JSON.stringify(model), /小云|小米|团子|狐狸|delta|avatar|seed/)
  const colors = new Set()
  for (const theme of ['blue', 'gold', 'dark']) {
    const lines = []
    const ctx = {
      createLinearGradient: () => ({ addColorStop(i, color) { if (i === 0) colors.add(color) } }),
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {}, beginPath() {}, closePath() {}, fill() {}, moveTo() {}, lineTo() {},
      arc() {}, arcTo() {}, save() {}, restore() {}, translate() {}, rotate() {}, quadraticCurveTo() {},
      measureText: s => ({ width: s.length * 14 }),
      fillText(s, x, y) {
        lines.push(s)
        assert.ok(Number.isFinite(x) && Number.isFinite(y) && y < model.height)
      }
    }
    drawPosterOnCanvas(ctx, model, theme)
    assert.ok(lines.includes('同牌排名') && lines.includes('玩家 1（我）') && lines.includes('盒'))
    assert.doesNotMatch(lines.join(''), /余额|转账|金币|元|扫码开局|搜一搜/)
  }
  assert.equal(colors.size, 3)
})

test('切换匿名或主题后旧战报不得重新出现，生成失败可重试', async () => {
  let sheet
  global.Component = definition => { sheet = definition }
  global.wx = { getStorageSync: () => ({ haptics: false }) }
  require('../packages/three-card/joker/poster-sheet/index')
  const host = {
    ...sheet.methods,
    data: { ...sheet.data, visible: true, ...fields(friends) },
    setData(changes, next) { Object.assign(this.data, changes); if (next) next() }
  }
  let finish
  host.renderToTempFile = () => new Promise(resolve => { finish = resolve })
  host.rebuildModel()
  await Promise.resolve()
  host.renderToTempFile = async () => 'private-preview'
  host.toggleAnonymous()
  assert.equal(host.data.previewFile, '')
  finish('stale-preview')
  await host._drawing
  assert.equal(host.data.previewFile, 'private-preview')
  assert.equal(host.data.model.name, '小玩家')
  host.renderToTempFile = async () => { throw Error('no canvas') }
  host.selectTheme({ currentTarget: { dataset: { index: 2 } } })
  await host._drawing
  assert.equal(host.data.themeKey, 'dark')
  assert.equal(host.data.previewFailed, true)
  assert.equal(host.data.previewFile, '')
  host.renderToTempFile = async () => 'retry-preview'
  host.rebuildModel()
  await host._drawing
  assert.equal(host.data.previewFile, 'retry-preview')
})
