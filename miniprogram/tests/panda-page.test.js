const test = require('node:test')
const assert = require('node:assert/strict')
const { canvasFactory } = require('./helpers/zombie-canvas.cjs')
const { layout } = require('../packages/panda/controls')
const { validate, defaults } = require('../utils/template-contract')

function mockPage(t, options = {}) {
  const { createCanvas } = canvasFactory()
  let definition,
    now = 1000,
    next = 0
  const frames = new Map(),
    queries = [],
    redirects = [],
    requests = [],
    downloads = []
  const saved = { accessToken: 'member', funboxUser: { id: 'a' }, ...options.saved }
  const canvas = createCanvas()
  canvas.requestAnimationFrame = (fn) => {
    frames.set(++next, fn)
    return next
  }
  canvas.cancelAnimationFrame = (id) => frames.delete(id)
  const tick = (count = 1, dt = 20) => {
    for (let i = 0; i < count; i++) {
      now += dt
      const queue = [...frames.values()]
      frames.clear()
      for (const run of queue) run(now)
    }
  }
  t.mock.method(Date, 'now', () => now)
  global.wx = {
    getStorageSync: (k) => saved[k],
    setStorageSync(k, v) {
      saved[k] = v
    },
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenHeight: 844,
      pixelRatio: 3,
      safeArea: { bottom: 810 },
    }),
    getMenuButtonBoundingClientRect: () => ({ top: 52, height: 32 }),
    getSystemInfoSync() {
      return this.getWindowInfo()
    },
    downloadFile(r) {
      downloads.push(r.url)
      r.fail({ errMsg: 'offline' })
    },
    request(r) {
      requests.push(r)
      return { abort() {} }
    },
    switchTab(r) {
      redirects.push(r.url)
    },
    createOffscreenCanvas: ({ width, height }) => createCanvas(width, height),
    createSelectorQuery() {
      return {
        in() {
          return this
        },
        select() {
          return this
        },
        selectAll() {
          this.all = true
          return this
        },
        fields() {
          return this
        },
        exec(cb) {
          if (this.all) cb([['prize', 'mascot', 'bug', 'alarm'].map((id) => ({ id, node: createCanvas() }))])
          else if (options.defer) queries.push(cb)
          else cb([{ node: canvas }])
        },
      }
    },
  }
  global.getCurrentPages = () => [{}]
  global.Page = (p) => {
    definition = p
  }
  const file = require.resolve('../packages/panda/index')
  delete require.cache[file]
  require(file)
  const page = {
    ...definition,
    data: { ...definition.data },
    setData(patch, done) {
      Object.assign(this.data, patch)
      done?.()
    },
  }
  page.onLoad({ from: 'recent' })
  async function reply(allow = true) {
    const req = requests.shift()
    const updating = req.url.endsWith('/features')
    if (!updating) assert.match(req.url, /page-entry\/game\.panda\?placement=recent/)
    const spec = structuredClone(defaults['game.panda'])
    spec.blocks[0].title = '竹林挑战'
    const data = allow || updating
      ? {
          pageKey: 'game.panda',
          access: 'visible',
          revision: 101,
          viewerRole: 'normal',
          features: [
            {
              id: 'panda',
              enabled: allow,
              maintenance: false,
              visiblePlacements: ['recent'],
              audience: 'all',
            },
          ],
          ...validate('game.panda', spec),
        }
      : { error: 'mini_feature_restricted' }
    req.success({ statusCode: allow || updating ? 200 : 403, data })
    await new Promise((resolve) => setImmediate(resolve))
  }
  async function open() {
    const task = page.onShow()
    page.onReady()
    assert.equal(page.canvas, undefined)
    assert.equal(downloads.length, 0)
    await reply()
    await task
  }
  function touch(area, type, id, x, y, key) {
    page.touch({
      type: 'touch' + type,
      currentTarget: { dataset: { area } },
      target: { dataset: { key } },
      changedTouches: [{ identifier: id, clientX: x, clientY: y }],
    })
  }
  t.after(() => {
    if (!page._tplDisposed) page.onUnload()
    delete global.wx
    delete global.Page
    delete global.getCurrentPages
  })
  return { page, open, tick, touch, reply, frames, canvas, downloads, queries, saved, redirects, requests }
}

test('审核通过后再绘制并拉取媒体，断网仍可双指操作，计分和重开受实时入口控制', async (t) => {
  const { page, open, tick, touch, reply, frames, canvas, downloads, redirects, saved } = mockPage(t)
  await open()
  assert.ok(page.data.loaded)
  assert.equal(canvas.width, 780)
  assert.match(page.onShareAppMessage().path, /^\/packages\/panda\/index\?from=recent$/)
  assert.equal(page.onShareAppMessage().title, '竹林挑战')
  assert.ok(downloads.some((x) => x.endsWith('.mp3')))
  for (const url of downloads)
    assert.match(url, /^https:\/\/xwhub\.cn\/miniprogram\/panda\/.+\.[a-f0-9]{40}\.mp3$/)
  page.start()
  assert.equal(page.data.pandaActive, true)
  tick(8, 100)
  assert.equal(page.data.seconds, 60)
  touch('pad', 'start', 0, 109, 730, 'up')
  tick(4)
  touch('pad', 'move', 0, 175, 750)
  assert.deepEqual(page.engine.pressed, ['up', 'right'])
  touch('hit', 'start', 1, 300, 740)
  assert.equal(page.data.hit, true)
  touch('hit', 'end', 1, 300, 740)
  assert.deepEqual(page.engine.pressed, ['up', 'right'])
  touch('pad', 'cancel', 0, 175, 750)
  assert.deepEqual(page.engine.pressed, [])
  page.start()
  touch('field', 'start', 2, 191, 275)
  touch('field', 'end', 2, 191, 386)
  tick(25)
  assert.equal(page.data.score, 10)
  const refresh = page._tplRuntime.refresh()
  await reply(false)
  await refresh
  page.engine.game.time = 0.01
  tick(2)
  assert.equal(page.data.sheet, 'time')
  assert.equal(page.data.best, 10)
  assert.equal(saved['panda.best.v1.user:a'], 10)
  assert.equal(frames.size, 0)
  page.start()
  assert.equal(page.engine.mode, 'done')
  page.home()
  assert.equal(page.data.tplReady, false)
  assert.deepEqual(redirects, ['/pages/index/index'])
  assert.equal(page.audio.active(), false)
})
test('暂停、说明、切后台和恢复不重置对局或提前消耗时间，按键不会粘住', async (t) => {
  const { page, open, tick, touch, frames, requests, reply } = mockPage(t)
  await open()
  page.start()
  touch('pad', 'start', 0, 109, 787, 'down')
  tick(6)
  const before = page.engine.game.time
  page.openSheet('pause')
  page.openSheet('help')
  page.closePanel()
  assert.equal(page.data.sheet, 'pause')
  assert.equal(page.audio.active(), false)
  assert.equal(frames.size, 0)
  page.closePanel()
  assert.equal(page.audio.active(), true)
  assert.equal(frames.size, 1)
  page.onHide()
  assert.equal(page.audio.active(), false)
  assert.equal(frames.size, 0)
  tick(10, 120)
  const resuming = page.onShow()
  if (requests.length) await reply()
  await resuming
  assert.equal(page.data.sheet, 'pause')
  assert.equal(page.engine.game.time, before)
  assert.deepEqual(page.engine.pressed, [])
  page.closePanel()
  tick(3)
  assert.ok(page.engine.game.time < before)
  assert.equal(frames.size, 1)
  page.onUnload()
  assert.equal(frames.size, 0)
  assert.ok(page.audio.dead)
})
test('画布加载重试、音乐与音效分开保存，卸载后延迟返回的节点不再启动游戏', async (t) => {
  const { page, open, canvas, queries, downloads, frames, saved } = mockPage(t, {
    defer: true,
    saved: { 'panda.sound.v1': { music: false, effects: true } },
  })
  await open()
  queries.shift()([null])
  assert.equal(page.data.canvasError, true)
  assert.equal(downloads.length, 0)
  page.mount()
  queries.shift()([{ node: canvas }])
  assert.equal(page.data.loaded, true)
  assert.ok(!downloads.some((x) => x.includes('grove.')))
  page.openSheet('sound')
  page.soundChange({ currentTarget: { dataset: { option: 'effects' } }, detail: { value: false } })
  assert.deepEqual(saved['panda.sound.v1'], { music: false, effects: false })
  page.closePanel()
  page.onResize()
  page.onUnload()
  queries.shift()([{ node: canvas }])
  assert.equal(frames.size, 0)
  assert.equal(page.canvas, null)
})
test('长短屏的方向盘位于安全区内，最高抓点不碰计分栏', () => {
  for (const [w, h, bar, bottom] of [
    [320, 568, 20, 0],
    [375, 667, 20, 0],
    [390, 844, 52, 34],
    [430, 932, 59, 34],
    [768, 1024, 24, 20],
  ]) {
    const geo = layout({
      windowWidth: w,
      windowHeight: h,
      statusBarHeight: bar,
      screenHeight: h,
      safeArea: { bottom: h - bottom },
    })
    assert.ok(geo.padY + 96 * geo.zoom <= h - bottom + 0.1)
    assert.ok(geo.padX > 0 && geo.padX + 185 * geo.zoom < w * 0.55)
    assert.ok(geo.hud + 50 * geo.zoom <= geo.top + 0.244 * geo.height - 45 * geo.zoom)
  }
})

test('从普通导航页转入时画布方向盘和触控区对齐，分屏时仍按当前窗口布局', () => {
  const info = {
    windowWidth: 390, windowHeight: 753, screenWidth: 390, screenHeight: 844,
    statusBarHeight: 47, safeArea: { bottom: 810 },
  }
  const capsule = { top: 51, height: 32 }
  const geo = layout(info, capsule)
  assert.equal(geo.padY, 710)
  assert.equal(geo.top + geo.height - geo.bottom - 96 * geo.zoom, geo.padY)
  assert.deepEqual(geo, layout({ ...info, windowHeight: 844 }, capsule))
  for (const patch of [{ windowHeight: 560 }, { screenWidth: 768 }, { safeArea: { bottom: 730 } }]) {
    const window = { ...info, ...patch }
    const g = layout(window, capsule)
    assert.equal(g.top + g.height, window.windowHeight)
  }
})
