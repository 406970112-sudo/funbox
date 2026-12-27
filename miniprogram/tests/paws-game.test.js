const test = require('node:test')
const assert = require('node:assert/strict')
const { restore, record, dress } = require('../packages/paws/catalog')
const { sceneAt } = require('../packages/paws/engine')
const { defaults } = require('../utils/template-contract')

// Exercise the native page controller with a deferred Canvas query. The real
// template host and entry policy are covered by template-catalog.test.js.
function mount(t) {
  const storage = {},
    frames = new Map(),
    events = [],
    queries = [],
    cues = []
  let controller,
    completion = 0,
    draws = 0,
    discarded = 0,
    lastFrame = 0
  const context = {
    setTransform(...args) {
      this.transform = args
    },
  }
  const node = {
    getContext: () => context,
    requestAnimationFrame(callback) {
      frames.set(++lastFrame, callback)
      return lastFrame
    },
    cancelAnimationFrame(id) {
      frames.delete(id)
    },
  }
  global.wx = {
    getStorageSync: (k) => structuredClone(storage[k]),
    setStorageSync: (k, v) => (storage[k] = structuredClone(v)),
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenHeight: 844,
      safeArea: { bottom: 810 },
      pixelRatio: 4,
    }),
    getMenuButtonBoundingClientRect: () => ({ top: 51, height: 32 }),
    createSelectorQuery: () => ({
      in() {
        return this
      },
      select(id) {
        assert.equal(id, '#paws')
        return this
      },
      fields() {
        return this
      },
      exec(fn) {
        queries.push(fn)
      },
    }),
    showToast({ title }) {
      events.push(title)
    },
  }
  const answer = (canvas = node) => queries.shift()([{ node: canvas, width: 390, height: 719, left: 10 }])
  const audio = {
    sync(patch) {
      this.state = { ...this.state, ...structuredClone(patch) }
    },
    show() {
      events.push('show')
    },
    hide() {
      events.push('hide')
    },
    destroy() {
      events.push('destroy')
    },
    progress: () => ({ time: 13, duration: 40 }),
    cue(id) {
      cues.push(id)
    },
    dispatch(g, list) {
      events.push(...list.map((e) => e.type))
    },
  }
  const modulePath = require.resolve('../packages/paws/index')
  delete require.cache[modulePath]
  // stage 解构保存了本次用例的画笔，下一次挂载要使用新的测试画笔。
  delete require.cache[require.resolve('../packages/paws/stage')]
  t.mock.method(require('../utils/template-host'), 'withTemplate', (key, definition) => {
    assert.equal(key, 'game.paws')
    return definition
  })
  t.mock.method(require('../packages/paws/audio'), 'createPawsAudio', () => audio)
  t.mock.method(require('../packages/paws/paint'), 'createPainter', () => ({
    draw() {
      draws++
    },
    destroy() {
      discarded++
    },
    refresh() {
      events.push('refresh')
    },
  }))
  global.Page = (p) => {
    controller = p
  }
  require(modulePath)
  const blocks = structuredClone(defaults['game.paws'].blocks)
  const page = {
    ...controller,
    data: {
      ...controller.data,
      tplReady: true,
      tpl: { layout: blocks, sections: Object.fromEntries(blocks.map((b) => [b.type, b])) },
    },
    setData(patch, callback) {
      assert.ok(!patch.game && !patch.boards)
      Object.assign(this.data, structuredClone(patch))
      callback?.()
    },
    canStartGame: () => true,
    finishGameSession() {
      completion++
      assert.equal(this.data.pawsActive, false)
    },
  }
  page.onLoad()
  t.after(() => {
    if (page.visible) page.onHide()
    if (page.audio && !events.includes('destroy')) page.onUnload()
    delete require.cache[modulePath]
    delete global.Page
    delete global.wx
  })
  const tap = (go, id) => page.act({ currentTarget: { dataset: { go, id } } })
  return {
    page,
    events,
    cues,
    audio,
    frames,
    tap,
    storage,
    answer,
    node,
    context,
    queries,
    show() {
      page.onShow()
      page.onReady()
      answer()
    },
    counts: () => ({ completion, draws, discarded }),
  }
}

test('普通导航页切入后不重复扣导航栏高度，分屏和公告仍保留可用空间', (t) => {
  const info = {
    windowWidth: 390, windowHeight: 753, screenWidth: 390, screenHeight: 844,
    statusBarHeight: 47, safeArea: { bottom: 810 },
  }
  mount(t)
  const { layout } = require('../packages/paws/stage')
  wx.getWindowInfo = () => info
  assert.equal(layout(false).height, 719)
  assert.equal(layout(true).height, 687)
  info.screenWidth = 768
  assert.equal(layout(false).height, 628)
  info.screenWidth = 390
  info.windowHeight = 560
  assert.equal(layout(false).height, 435)
})

test('开局等待画布就绪，只保留有效查询和单个动画循环，隐藏及卸载清理资源', (t) => {
  const { page, frames, tap, answer, node, context, queries, counts, events } = mount(t)
  page.onShow()
  tap('start')
  assert.equal(page.data.pawsActive, false)
  page.onReady()
  page.onResize()
  assert.equal(queries.length, 2)
  answer()
  assert.equal(frames.size, 0)
  answer(null)
  assert.equal(page.data.canvasError, true)
  page.measureCanvas()
  answer()
  assert.equal(page.data.pawsActive, true)
  assert.equal(page.data.canvasError, false)
  assert.equal(node.width, 1170)
  assert.deepEqual(context.transform, [1170 / 240, 0, 0, 2157 / 458, 0, 0])
  assert.equal(page.data.box.height, 719)
  assert.equal(frames.size, 1)
  page.measureCanvas()
  page.onHide()
  answer()
  assert.equal(frames.size, 0)
  assert.equal(page.data.sheet, 'pause')
  page.onShow()
  answer({ ...node })
  assert.equal(counts().discarded, 1)
  assert.equal(frames.size, 0)
  tap('resume')
  page.onHide()
  page.onUnload()
  assert.equal(counts().discarded, 2)
  assert.equal(frames.size, 0)
  assert.deepEqual(events.slice(-2), ['hide', 'destroy'])
})

test('滑动选景与道具入局，短按微移、多指交接和取消，后台返回不自动移动', (t) => {
  const { page, tap, show, frames, storage, audio } = mount(t)
  show()
  assert.equal(page.data.scene, 1)
  page.swipeStart({ touches: [{ clientX: 210, clientY: 260 }] })
  page.swipeEnd({ changedTouches: [{ clientX: 120, clientY: 250 }] })
  tap('gear')
  tap('item', 'clock')
  tap('pack')
  const g = page.game
  assert.equal(storage['paws.v1.guest'].starter, 'clock')
  assert.equal(g.origin, 2)
  assert.equal(g.buffs.clock, 6)
  assert.ok(g.waiting)
  const a = { identifier: 0, clientX: 100 },
    b = { identifier: 1, clientX: 350 }
  page.press({ touches: [a] })
  page.release({ touches: [] })
  page.advance(0.05)
  assert.ok(g.x < 120)
  page.press({ touches: [a] })
  page.press({ touches: [a, b], changedTouches: [b] })
  assert.equal(page.dir, 1)
  page.release({ touches: [a] })
  assert.equal(page.dir, -1)
  page.move({ touches: [{ ...a, clientX: 360 }] })
  assert.equal(page.dir, 1)
  page.clearInput({ type: 'touchcancel' })
  assert.equal(g.nudgeUntil, 0)
  page.press({ touches: [b] })
  page.onHide()
  assert.equal(page.dir, 0)
  assert.equal(page.data.sheet, 'pause')
  assert.equal(frames.size, 0)
  page.onShow()
  assert.equal(audio.state.mode, 'pause')
  tap('atlas')
  tap('place', 7)
  assert.equal(page.data.sheet, 'pause')
  assert.equal(sceneAt(g), 7)
  assert.equal(page.profile.scene, 2)
  tap('resume')
  assert.equal(audio.state.mode, 'play')
  assert.equal(g, page.game)
  assert.equal(frames.size, 1)
})

test('宝箱暂停、不可跳过、选完等方向输入，过第十一层联动切歌', (t) => {
  const { page, tap, show, frames, audio, cues } = mount(t)
  show()
  tap('start')
  const g = page.game
  g.level = g.chest = 10
  page.openChest()
  const picks = page.data.picks
  assert.equal(picks.length, 3)
  assert.equal(page.data.nextScene, 2)
  assert.equal(frames.size, 0)
  assert.equal(audio.state.mode, 'chest')
  page.back()
  tap('menu')
  tap('claim', 'invalid')
  assert.equal(page.data.sheet, 'chest')
  tap('claim', picks[0].id)
  assert.ok(g.buffs[picks[0].id])
  assert.ok(g.waiting)
  assert.equal(page.data.sheet, '')
  g.level = 11
  page.press({ touches: [{ clientX: 30, identifier: 1 }] })
  page.advance(0.016)
  assert.equal(audio.state.scene, 2)
  assert.ok(cues.includes('change'))
})

test('结算只发一次金币，试穿和买断，重开和退出受模板权限保护', (t) => {
  const { page, tap, show, storage, counts, frames } = mount(t)
  show()
  page.canStartGame = () => false
  tap('start')
  assert.equal(page.game, null)
  page.canStartGame = () => true
  tap('start')
  Object.assign(page.game, { coins: 32, level: 23, done: true, t: 34.4 })
  page.finish()
  page.finish()
  assert.equal(page.data.sheet, 'finish')
  assert.equal(counts().completion, 1)
  assert.equal(storage['paws.v1.guest'].wallet, 32)
  tap('closet', 3)
  assert.equal(page.data.locked, true)
  tap('wear')
  assert.equal(page.profile.look, 0)
  tap('look', 2)
  tap('wear')
  assert.equal(page.data.sheet, 'finish')
  assert.equal(page.profile.look, 2)
  assert.equal(page.profile.wallet, 12)
  assert.equal(page.data.nextLook.id, 3)
  tap('menu')
  tap('scores')
  assert.deepEqual(page.data.records, [{ id: 0, coins: 32, level: 23, time: '00:34' }])
  tap('start')
  const current = page.game
  current.coins = 41
  tap('pause')
  page.canStartGame = () => false
  tap('start')
  assert.equal(page.game, current)
  tap('menu')
  assert.equal(page.data.sheet, 'leave')
  tap('leave')
  assert.equal(page.game, null)
  assert.equal(storage['paws.v1.guest'].wallet, 12)
  assert.equal(frames.size, 1)
})

test('结算后买下推荐装扮即更新下一套，全部拥有后隐藏推荐，不重复结算', (t) => {
  const { page, tap, show, counts } = mount(t)
  show()
  tap('start')
  Object.assign(page.game, { coins: 80, level: 52, done: true })
  page.finish()
  for (const id of [2, 3]) {
    assert.equal(page.data.nextLook.id, id)
    tap('closet', id)
    tap('wear')
    assert.equal(page.data.sheet, 'finish')
    assert.equal(page.profile.look, id)
  }
  assert.equal(page.data.nextLook, null)
  assert.equal(page.profile.wallet, 0)
  assert.equal(counts().completion, 1)
})

test('音量、试听场景、纯音乐与示例音效独立，离开后恢复当前关卡并按账号隔离', (t) => {
  const { page, tap, show, audio, storage, answer, cues } = mount(t)
  show()
  tap('start')
  tap('sound')
  assert.equal(audio.state.mode, 'preview')
  assert.equal(page.data.elapsed, '00:13')
  assert.equal(page.data.percent, 32.5)
  tap('next')
  tap('pure')
  assert.equal(audio.state.scene, 2)
  assert.equal(audio.state.pure, true)
  const slider = { currentTarget: { dataset: { bus: 'music' } }, detail: { value: 38 } }
  page.mixChange({ ...slider, type: 'changing' })
  assert.equal(audio.state.mix.music, 38)
  page.mixChange({ ...slider, type: 'change' })
  tap('soundTab', 1)
  tap('demo', 'coin')
  assert.equal(cues.at(-1), 'coin')
  assert.equal(audio.state.mode, 'silent')
  tap('all')
  assert.equal(storage['paws.v1.guest'].mix.on, false)
  tap('dismiss')
  assert.equal(page.data.sheet, 'pause')
  assert.equal(audio.state.scene, 1)
  assert.equal(page.meter, null)
  page.onAccessRevoked('account-changed')
  page.onHide()
  storage.accessToken = 'token'
  storage.funboxUser = { id: 8 }
  page.onShow()
  answer()
  assert.equal(page.game, null)
  assert.equal(page.key, 'paws.v1.user:8')
  assert.equal(page.profile.mix.music, 62)
  assert.equal(page.profile.mix.on, true)
})

test('坏档回退、免费装扮与金币装扮限制、最近五局和最高纪录独立保存', () => {
  const p = restore({
    runs: [null, {}, { level: 150 }],
    wallet: -18,
    scene: 43,
    mix: { fx: 0, music: 'no' },
    look: 3,
  })
  assert.deepEqual([p.best, p.wallet, p.look, p.scene, p.mix.music, p.mix.fx], [0, 0, 0, 1, 62, 0])
  assert.equal(dress(p, 1), true)
  assert.equal(dress(p, 3), false)
  for (const level of [90, 8, 9, 12, 2, 3]) record(p, { coins: 11, t: 1, level })
  assert.equal(dress(p, 3), true)
  assert.equal(dress(p, 3), true)
  assert.equal(p.wallet, 6)
  const again = restore(p)
  assert.equal(again.best, 90)
  assert.equal(again.look, 3)
  assert.deepEqual(
    again.runs.map((r) => r.level),
    [3, 2, 12, 9, 8],
  )
})
