const test = require('node:test')
const assert = require('node:assert/strict')
const { canvasFactory } = require('./helpers/zombie-canvas.cjs')
const { atlases, atlasSizes, images } = require('../packages/zombie/media-manifest')
const { defaults, validate } = require('../utils/template-contract')
const event = (dataset) => ({ currentTarget: { dataset } })
const invite = 'a'.repeat(32)

function fixture(t) {
  const storage = new Map(),
    requests = [],
    assets = [],
    sockets = [],
    pages = []
  const { createCanvas } = canvasFactory()
  const policy = {
    id: 'zombie',
    enabled: true,
    audience: 'all',
    visiblePlacements: ['home', 'discover', 'recent'],
    maintenance: false
  }
  const key = 'game.zombie',
    spec = structuredClone(defaults[key].blocks)
  spec.find((b) => b.type === 'entry').friend = '和朋友出发'
  const template = { ...defaults[key], blocks: spec }
  const layout = validate(key, template, false)
  let next,
    broken = ''
  global.wx = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    request({ url, success }) {
      requests.push(url)
      const data = url.endsWith('/features')
        ? { viewerRole: '', features: [policy] }
        : { pageKey: key, spec: template, revision: 1, actions: layout.actions, contract: layout.contract }
      success({ statusCode: 200, data })
    },
    getWindowInfo() {
      return { windowWidth: 360, windowHeight: 727, screenHeight: 812, safeArea: { bottom: 785 } }
    },
    createSelectorQuery() {
      let page
      return {
        in(p) {
          page = p
          return this
        },
        select(id) {
          assert.equal(id, '#street')
          return this
        },
        fields() {
          return this
        },
        exec(fn) {
          fn([{ node: page.node, width: 360, height: 700, left: 0, top: 0 }])
        }
      }
    },
    createOffscreenCanvas({ width, height }) {
      return createCanvas(width, height)
    },
    connectSocket() {
      const socket = {
        sent: [],
        onOpen(fn) {
          this.open = fn
        },
        onMessage(fn) {
          this.receive = (msg) => fn({ data: JSON.stringify(msg) })
        },
        onClose(fn) {
          this.closed = fn
        },
        onError(fn) {
          this.error = fn
        },
        send({ data, complete }) {
          this.sent.push(JSON.parse(data))
          if (complete) complete()
        },
        close() {
          this.ended = true
        }
      }
      sockets.push(socket)
      return socket
    }
  }
  const media = require('../utils/online-assets')
  t.mock.method(media, 'loadAsset', async (key) => {
    assets.push(key)
    return key === broken ? '' : key
  })
  const file = require.resolve('../packages/zombie/game/index')
  const reload = [
    file,
    require.resolve('../packages/zombie/media'),
    require.resolve('../packages/zombie/game/party')
  ]
  for (const path of reload) delete require.cache[path]
  global.Page = (spec) => {
    next = spec
  }
  require(file)
  t.after(() => {
    for (const page of pages) page.onUnload()
    for (const path of reload) delete require.cache[path]
    delete global.Page
    delete global.wx
  })
  async function open(options = {}) {
    let serial = 0,
      time = 0
    const timers = new Map()
    const node = Object.assign(createCanvas(), {
      createImage() {
        return {
          set src(value) {
            const [w, h] = atlasSizes[atlases.indexOf(value)]
            this.width = w
            this.height = h
            this.onload()
          }
        }
      },
      requestAnimationFrame(fn) {
        timers.set(++serial, fn)
        return serial
      },
      cancelAnimationFrame(id) {
        timers.delete(id)
      }
    })
    const page = {
      ...next,
      node,
      data: structuredClone(next.data),
      timers,
      setData(data, fn) {
        Object.assign(this.data, data)
        if (fn) fn()
      },
      frameStep(times = 1) {
        for (let i = 0; i < times; i++) {
          assert.equal(timers.size, 1)
          const [[id, fn]] = timers
          timers.delete(id)
          fn((time += 1000 / 60))
        }
      },
      tap(key, value) {
        const zone = this.display.paint.targets.find(
          (b) => b.cmd === key && (value === undefined || value === b.v)
        )
        assert.ok(zone, 'missing button ' + key)
        const event = {
          changedTouches: [
            { identifier: 1, x: ((zone.x + zone.w / 2) * 360) / 390, y: ((zone.y + zone.h / 2) * 700) / 780 }
          ]
        }
        this.touchStart(event)
        this.touchEnd(event)
      }
    }
    pages.push(page)
    page.onLoad({ from: 'home', ...options })
    page.onReady()
    await page.onShow()
    await new Promise((resolve) => setImmediate(resolve))
    return page
  }
  return {
    open,
    policy,
    storage,
    requests,
    assets,
    sockets,
    fail(key) {
      broken = key
    }
  }
}
test('僵尸分享链接被维护拦截时不下载、不建房，恢复后使用在线模板', async (t) => {
  const f = fixture(t)
  f.policy.maintenance = true
  const p = await f.open({ invite })
  assert.equal(p.data.tplReady, false)
  assert.equal(f.assets.length, 0)
  assert.equal(f.sockets.length, 0)
  f.policy.maintenance = false
  await p.retryTemplate()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(p.data.tpl.sections.entry.friend, '和朋友出发')
  assert.ok(f.requests.some((url) => url.includes('game.zombie?placement=home&contract=3')))
  assert.equal(p.data.loaded, true)
  assert.equal(f.sockets.length, 1)
  const [s] = f.sockets
  s.open()
  assert.deepEqual(s.sent[0], { type: 'join', invite })
  p.onHide()
  assert.equal(s.ended, true)
})
test('冷启动缺图可重试，两个席位分别配置男性，试枪、合击演练和操作归还大厅', async (t) => {
  const f = fixture(t)
  f.fail(images.logo)
  const p = await f.open()
  assert.match(p.data.error, /资源/)
  assert.equal(p.data.loaded, false)
  f.fail('')
  await p.retryMedia()
  assert.equal(p.data.loaded, true)
  for (const tab of [0, 1, 2, 3]) {
    p.guide(event({ tab }))
    assert.ok(p.data.manual.every((v) => v.src && v.name && v.text))
    p.dismiss()
  }
  for (const no of [0, 1]) {
    p.editSeat(event({ no }))
    p.choose(event({ i: no * 2 }))
    p.selectCategory(event({ tab: 1 }))
    p.choose(event({ i: 9 + no }))
    p.applyLoadout()
  }
  assert.deepEqual(
    p.pref.team.map((u) => u.hero),
    [0, 2]
  )
  p.editSeat(event({ no: 1 }))
  for (const duo of [0, 1]) {
    p.practice(event({ duo }))
    assert.equal(p.run.config.team[0].gun, duo ? 9 : 10)
    assert.equal(p.run.config.trialDuo, !!duo)
    p.frameStep(2)
    p.tap('practice')
    p.frameStep()
    assert.equal(p.data.sheet, 'loadout')
    assert.equal(p.timers.size, 0)
  }
})
test('地图和屋内触摸按画布缩放，搜查不重复，隐藏暂停，模板重新验证后再继续', async (t) => {
  const f = fixture(t)
  const p = await f.open()
  p.startLocal(event({ duo: 1 }))
  assert.equal(p.run.screen, 'atlas')
  p.tap('go')
  p.frameStep(2)
  assert.equal(p.run.screen, 'inside')
  p.tap('search', 0)
  p.frameStep(28)
  assert.equal(p.run.site.picked, 1)
  p.tap('map')
  p.frameStep()
  p.tap('street')
  p.frameStep()
  const e = { changedTouches: [{ identifier: 23, clientX: 70, clientY: 615 }] }
  p.touchStart(e)
  p.touchMove({ changedTouches: [{ identifier: 23, clientX: 131, clientY: 615 }] })
  const x = p.run.state.playerX
  p.frameStep(24)
  assert.ok(p.run.state.playerX > x)
  p.touchCancel(e)
  p.onHide()
  assert.equal(p.run.screen, 'pause')
  assert.equal(p.timers.size, 0)
  await p.onShow()
  p.frameStep()
  p.tap('resume')
  p.frameStep(2)
  assert.equal(p.run.screen, 'field')
  f.policy.maintenance = true
  await p._tplRuntime.refresh()
  assert.equal(p.timers.size, 0)
  assert.equal(p.data.tplReady, false)
})
async function pairedPages(t) {
  const f = fixture(t)
  const host = await f.open()
  host.createRoom()
  const [a] = f.sockets
  const welcome = (socket, role, paired) => {
    socket.open()
    socket.receive({ type: 'welcome', role, paired, invite, token: (role ? 'g' : 'h').repeat(32) })
  }
  welcome(a, 0, false)
  const share = host.onShareAppMessage({ from: 'button' })
  assert.equal(share.path, '/packages/zombie/game/index?from=home&invite=' + invite)
  assert.ok(!JSON.stringify(share).includes('h'.repeat(32)))
  const partner = await f.open({ invite })
  const guestSocket = () => f.sockets.at(-1)
  welcome(guestSocket(), 1, true)
  a.receive({ type: 'presence', paired: true })
  const flush = () => {
    const b = guestSocket()
    for (const [source, target] of [
      [a, b],
      [b, a]
    ]) {
      for (const msg of source.sent.splice(0)) {
        if (['kit', 'frame', 'action'].includes(msg.type)) target.receive(msg)
      }
    }
  }
  flush()
  function advance(n) {
    for (let i = 0; i < n; i++) {
      if (host.run) host.frameStep()
      flush()
      if (partner.run) partner.frameStep()
      flush()
    }
  }
  return { host, partner, flush, advance, welcome, a, guestSocket }
}
test('取消准备与开局交错，换装或原样重新准备只接受最新的一次开局', async (t) => {
  const { host, partner, flush } = await pairedPages(t)
  partner.readyUp()
  flush()
  for (const change of [false, true]) {
    partner.readyUp()
    host.startOnline()
    const obsoleteId = host.link.id
    if (change) {
      partner.editSeat(event({ no: 1 }))
      partner.choose(event({ i: 3 }))
      partner.applyLoadout()
    }
    partner.readyUp()
    // Deliver the stale start before informing the host of the cancellation.
    flush()
    assert.equal(host.data.scene, 'party')
    assert.equal(partner.data.scene, 'party')
    assert.equal(host.timers.size, 0)
    assert.equal(partner.timers.size, 0)
    assert.equal(host.data.partnerReady, true)
    assert.notEqual(host.readyId, obsoleteId)
    assert.equal(host.readyId, partner.readyId)
    flush()
  }
  host.startOnline()
  flush()
  assert.equal(host.run.config.team[1].hero, 3)
  assert.deepEqual(host.run.config, partner.run.config)
  for (let i = 0; i < 115; i++) {
    host.frameStep()
    flush()
    partner.frameStep()
    flush()
  }
  assert.ok(host.link.ready && host.link.tick > 90)
  assert.equal(partner.link.id, host.link.id)
})
test('终局回执丢失时重连，保留新一局准备状态和队员离队操作', async (t) => {
  const { host, partner, a, guestSocket, welcome, advance, flush } = await pairedPages(t)
  partner.readyUp()
  flush()
  host.startOnline()
  advance(8)
  const id = host.link.id
  host.tap('confirm', 'quit')
  // Deliver the terminal frame, but drop both the acknowledgement and the
  // next ready message. On resume, the new kit precedes the repeated ack.
  for (let i = 0; partner.run && i < 10; i++) {
    host.frameStep()
    flush()
    partner.frameStep()
    guestSocket().sent.length = 0
  }
  assert.equal(partner.data.scene, 'party')
  partner.readyUp()
  partner.onHide()
  a.receive({ type: 'presence', paired: false })
  await partner.onShow()
  welcome(guestSocket(), 1, true)
  a.receive({ type: 'presence', paired: true })
  flush()
  advance(12)
  assert.equal(host.data.scene, 'party')
  assert.equal(host.data.partnerReady, true)
  assert.equal(host.data.roomHint, '准备就绪')
  host.startOnline()
  advance(8)
  assert.notEqual(host.link.id, id)
  assert.equal(host.link.id, partner.link.id)
  host.tap('go')
  advance(6)
  assert.equal(partner.run.screen, 'inside')
  assert.deepEqual(
    partner.display.paint.targets.map((t) => t.cmd),
    ['leave']
  )
})
test('结算卡片显示上局地图，另一端切换街区不会串局', async (t) => {
  const { host, partner, advance, flush } = await pairedPages(t)
  host.seed = () => 4
  host.selectMap(event({ i: 2 }))
  host.density(event({ i: 2 }))
  partner.readyUp()
  flush()
  const original = partner.data.mapName
  host.startOnline()
  advance(8)
  host.tap('street')
  advance(8)
  host.tap('incursion')
  // Keep the simulation and both message queues real while avoiding thousands
  // of redundant draw calls during the unattended wave.
  host.paint = partner.paint = () => {}
  advance(3000)
  assert.equal(partner.data.scene, 'result')
  assert.deepEqual(host.data.result, partner.data.result)
  host.again()
  host.selectMap(event({ i: 0 }))
  flush()
  assert.notEqual(partner.data.mapName, original)
  assert.equal(partner.data.result.mapName, original)
  partner.again()
  assert.equal(partner.data.mapName, host.data.mapName)
})
test('首领过场松开摇杆或切后台时，重连和跳过动画都不会恢复旧方向', async (t) => {
  for (const hide of [false, true]) {
    const { host, partner, flush, advance, welcome, a, guestSocket } = await pairedPages(t)
    host.seed = () => 3
    partner.readyUp()
    flush()
    host.startOnline()
    flush()
    host.tap('street')
    advance(8)
    const drag = { changedTouches: [{ identifier: 2, x: 107, y: 616 }] }
    partner.touchStart(drag)
    advance(15)
    assert.ok(partner.display.sticks[1][0] > 0.9)
    host.tap('incursion')
    advance(8)
    assert.equal(partner.run.state.raid.mode, 'intro')
    if (hide) {
      partner.onHide()
      a.receive({ type: 'presence', paired: false })
      await partner.onShow()
      welcome(guestSocket(), 1, true)
      a.receive({ type: 'presence', paired: true })
    } else {
      partner.touchEnd(drag)
    }
    advance(6)
    assert.equal(partner.display.sticks[1], null)
    host.tap('skip')
    advance(20)
    const x = partner.run.state.friendX
    advance(40)
    assert.ok(Math.abs(partner.run.state.friendX - x) < 15, '摇杆已松开，仍在移动')
    host.leaveRoom()
    partner.leaveRoom()
  }
})
test('双端邀请、各自配装、准备、开战、切后台留席并同步恢复', async (t) => {
  const { host, partner, flush, welcome, a, guestSocket } = await pairedPages(t)
  partner.editSeat(event({ no: 0 }))
  assert.equal(partner.data.sheet, '')
  partner.editSeat(event({ no: 1 }))
  partner.choose(event({ i: 2 }))
  partner.applyLoadout()
  partner.readyUp()
  flush()
  assert.equal(host.data.partnerReady, true)
  host.startOnline()
  flush()
  assert.deepEqual(host.run.config, partner.run.config)
  assert.deepEqual(
    host.run.config.team.map((v) => v.hero),
    [0, 2]
  )
  host.tap('street')
  const tick = () => {
    host.frameStep()
    flush()
    partner.frameStep()
    flush()
  }
  for (let i = 0; i < 10; i++) tick()
  assert.equal(partner.run.screen, 'field')
  assert.ok(!partner.display.paint.targets.some((b) => ['auto', 'claim', 'incursion'].includes(b.cmd)))
  partner.onHide()
  a.receive({ type: 'presence', paired: false })
  const tickAtLoss = host.link.tick
  host.frameStep(5)
  assert.equal(host.link.tick, tickAtLoss)
  await partner.onShow()
  const b = guestSocket()
  welcome(b, 1, true)
  assert.equal(b.sent[0].type, 'resume')
  a.receive({ type: 'presence', paired: true })
  for (let i = 0; i < 10; i++) tick()
  assert.ok(partner.link.tick > tickAtLoss)
  assert.ok(Math.abs(partner.link.tick - host.link.tick) <= 2)
  host.leaveRoom()
  assert.equal(host.timers.size, 0)
  assert.equal(host.data.scene, 'lobby')
  assert.equal(host.room, null)
})
