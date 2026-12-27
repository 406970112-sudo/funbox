const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const { canvasFactory } = require('./helpers/zombie-canvas.cjs')
const { defaults } = require('../utils/template-contract')
const { specimen } = require('../packages/fishing/catalog')
const assets = require('../utils/online-assets')
require('./helpers/native-controller.cjs')

test('375 × 667 短屏扣除导航栏后使用缩小的水面，为抛竿按钮和操作说明留出空间', () => {
  const css = readFileSync(require.resolve('../packages/fishing/index.wxss'), 'utf8')
  const [, w, h, side] = css.match(
    /@media\s*\(min-aspect-ratio:\s*(\d+)\s*\/\s*(\d+)\)\s*\{\s*\.water\s*\{\s*width:\s*(\d+)rpx/
  )
  assert.ok(w / h <= 375 / (667 - 64))
  assert.ok(w / h > 390 / (844 - 91))
  assert.ok(Number(side) <= 560)
})

test('各子视图自行导入共用图集，手势和弹窗事件均能到达页面控制器', (t) => {
  const { page } = mount(t)
  for (const file of ['index', 'collection', 'sheets']) {
    const source = readFileSync(require.resolve('../packages/fishing/' + file + '.wxml'), 'utf8')
    // include 不会向子文件传递父级的 template 声明。
    assert.match(source, /<import src="\.\/art\.wxml"/)
    for (const [, name] of source.matchAll(/(?:bind|catch)\w+="(\w+)"/g)) {
      assert.equal(typeof page[name], 'function', file + ': ' + name)
    }
  }
})

function mount(t, stored = {}) {
  const storage = new Map(Object.entries(stored)),
    titles = [],
    frames = new Map()
  let definition,
    canvas,
    next = 1
  const { createCanvas } = canvasFactory()
  t.mock.method(assets, 'loadAsset', async () => '')
  function replaceCanvas() {
    canvas = Object.assign(createCanvas(), {
      requestAnimationFrame(callback) {
        frames.set(next, callback)
        return next++
      },
      cancelAnimationFrame(id) {
        frames.delete(id)
      },
    })
    canvas.getContext().clip = () => {}
  }
  replaceCanvas()
  global.wx = {
    getStorageSync: (k) => structuredClone(storage.get(k)),
    setStorageSync: (k, v) => storage.set(k, structuredClone(v)),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast() {},
    getWindowInfo: () => ({ pixelRatio: 2 }),
    createSelectorQuery: () => ({
      in() {
        return this
      },
      select() {
        return this
      },
      fields() {
        return this
      },
      exec(cb) {
        cb([{ node: canvas, width: 320, height: 320, left: 27, top: 85 }])
      },
    }),
  }
  global.Page = (d) => {
    definition = d
  }
  const file = require.resolve('../packages/fishing/index')
  delete require.cache[file]
  require(file)
  const sections = Object.fromEntries(structuredClone(defaults['game.fishing'].blocks).map((b) => [b.type, b]))
  sections.intro.title = '周末去钓鱼'
  const page = {
    ...definition,
    data: { ...structuredClone(definition.data), tpl: { sections }, tplReady: true },
    setData(patch, cb) {
      Object.assign(this.data, structuredClone(patch))
      cb?.()
    },
  }
  page.onLoad()
  page.onShow()
  page.onReady()
  t.after(() => {
    page.onHide()
    page.onUnload()
    assert.equal(frames.size, 0)
    delete global.Page
    delete global.wx
    delete require.cache[file]
  })
  const act = (go, id) => page.act({ currentTarget: { dataset: { go, id } } })
  const point = { identifier: 1, clientX: 200, clientY: 200 }
  const down = (dir = 0) => page.touchStart({ currentTarget: { dataset: { dir } }, touches: [point] })
  const up = () => page.touchEnd({ changedTouches: [point] })
  const tick = (dt = 0.05) => {
    page.game.tick(dt)
    page.updateHud()
  }
  function until(phase) {
    for (let i = 0; i < 190 && page.data.hud.phase !== phase; i++) tick()
    assert.equal(page.data.hud.phase, phase)
  }
  return { page, storage, titles, frames, replaceCanvas, act, down, up, tick, until }
}

test('页面重新挂载水面时直接查询当前页画布，跨页查询被忽略也能抛竿', (t) => {
  const { page, act, down, up, frames, replaceCanvas } = mount(t)
  const first = page.canvas
  act('kit')
  replaceCanvas()
  page.createSelectorQuery = wx.createSelectorQuery
  wx.createSelectorQuery = () => ({
    in() { return this },
    select() { return this },
    fields() { return this },
    exec() {}, // 开发者工具未能定位页面时会直接忽略查询，不回调。
  })
  act('play')
  assert.notEqual(page.canvas, first)
  assert.equal(frames.size, 1)
  down()
  up()
  assert.equal(page.data.hud.phase, 'fly')
})

test('选择特色鱼、滑动图鉴、切换可用饵和试钓都指向同一鱼影', (t) => {
  const { page, act, titles, frames } = mount(t)
  assert.equal(titles[0], '周末去钓鱼')
  assert.equal(frames.size, 1)
  act('places')
  act('visit', 4)
  act('pick', 2)
  assert.equal(frames.size, 0)
  assert.equal(page.audio.state.place, 4)
  const id = page.data.visit.current.i
  act('region', 4)
  act('detail', id)
  page.swipeStart({ touches: [{ clientX: 179, clientY: 90 }] })
  page.swipeEnd({ changedTouches: [{ clientX: 21, clientY: 93 }] })
  assert.notEqual(page.data.record.i, id)
  act('flip', -1)
  const alt = page.data.record.choices[1].i
  act('baitChoice', alt)
  act('target', id)
  assert.equal(page.data.tab, 'play')
  assert.equal(page.d.bait, alt)
  assert.equal(page.data.target.i, id)
  assert.equal(specimen(page.d.place, page.d.bait, page.d.lane), id)
  assert.equal(frames.size, 1)
})

test('抛竿和冲刺切换按钮不依赖卸载后的 touchend，结算及卖出只计一次', (t) => {
  const { page, act, down, up, tick, until, storage } = mount(t)
  act('kit')
  act('lane', 2)
  act('rod', 2)
  act('bait', 7)
  act('play')
  const i = page.data.target.i
  let finished = 0
  page.finishGameSession = () => {
    assert.equal(page.data.fishingActive, false)
    finished++
  }
  down()
  up()
  assert.equal(page.data.fishingActive, true)
  until('bite')
  down()
  let pulls = 0
  for (let n = 0; n < 50 && page.data.hud.phase !== 'land'; n++) {
    if (page.data.hud.phase === 'rush') {
      pulls++
      tick(0.18)
      down(page.data.hud.dir)
      up()
    } else down()
  }
  assert.ok(pulls > 0)
  until('rest')
  assert.equal(finished, 1)
  assert.equal(page.data.result.item.i, i)
  assert.equal(page.data.result.kind, 'reward')
  assert.equal(page.d.basket.length, 1)
  const value = page.d.basket[0].value
  act('basket')
  act('sell')
  act('sell')
  assert.equal(page.d.coins, 280 + 25 + value)
  const saved = storage.get('fishing.v1.guest')
  assert.equal(saved.counts[i], 1)
  assert.equal(saved.basket.length, 0)
  assert.equal(saved.max[i], page.data.result.w)
  page.d.basket = Array.from({ length: 60 }, () => ({ i, w: 1, value: 12 }))
  act('play')
  down()
  up()
  assert.equal(page.data.tab, 'basket')
  assert.equal(page.data.size, 60)
})

test('蓄力中复查失败不抛竿，暂停与重建画布不会重复开局或保留试听高亮', (t) => {
  const { page, act, down, up, replaceCanvas, frames, until, tick } = mount(t)
  down()
  page.canStartGame = () => false
  up()
  assert.equal(page.game.active(), false)
  page.canStartGame = () => true
  down()
  up()
  until('bite')
  act('settings')
  act('auto')
  page.dismiss()
  for (let k = 0; k < 150; k++) tick()
  assert.equal(page.data.hud.phase, 'bite')
  act('settings')
  act('auto')
  page.dismiss()
  tick()
  assert.equal(page.data.hud.phase, 'bite')
  const prior = page.canvas
  page.onHide()
  assert.equal(frames.size, 0)
  assert.equal(page.audio.hidden, true)
  replaceCanvas()
  page.onShow()
  assert.notEqual(page.canvas, prior)
  assert.equal(page.data.hud.phase, 'bite')
  act('radio')
  act('room', 5)
  act('sample', 'cast')
  assert.equal(page.audio.state.place, 5)
  assert.notEqual(page.d.place, 5)
  page.onHide()
  page.onShow()
  assert.equal(page.data.sample, '')
  act('play')
  assert.equal(page.audio.state.place, page.d.place)
  assert.equal(frames.size, 1)
})

test('音量和图鉴按游客及账号隔离，无资料时不写入游客存档', (t) => {
  const { page, act, storage } = mount(t, { 'fishing.v1.guest': { coins: 550, place: 1 } })
  assert.equal(page.d.coins, 550)
  act('radio')
  page.volume({ type: 'change', detail: { value: 17 }, currentTarget: { dataset: { id: 1 } } })
  act('mute', 1)
  assert.equal(page.audio.state.mix[1], 0)
  act('mute', 1)
  assert.equal(page.audio.state.mix[1], 17)
  page.onHide()
  storage.set('accessToken', 'test')
  page.onShow()
  assert.equal(page.d.coins, 280)
  act('kit')
  act('rod', 7)
  assert.equal(storage.get('fishing.v1.guest').rod, 4)
  page.onHide()
  storage.set('funboxUser', { id: 'alice' })
  page.onShow()
  act('kit')
  act('rod', 1)
  assert.equal(storage.get('fishing.v1.user:alice').rod, 1)
  page.onHide()
  storage.delete('accessToken')
  page.onShow()
  assert.equal(page.d.coins, 550)
  assert.equal(page.d.mix[1], 17)
  assert.equal(page.d.rod, 4)
})
