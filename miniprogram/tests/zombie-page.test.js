const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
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
  const wechat = {
    showToast() {},
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    request({ url, success }) {
      requests.push(url)
      const snapshot = { viewerRole: '', features: [policy] }
      if (url.endsWith('/features')) return success({ statusCode: 200, data: snapshot })
      if (policy.maintenance) return success({ statusCode: 503, data: { error: 'mini_feature_maintenance' } })
      success({ statusCode: 200, data: { ...snapshot, access: 'visible', pageKey: key,
        spec: template, revision: 1, actions: layout.actions, contract: layout.contract } })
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
  global.wx = wechat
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
    // Paired scenarios mount more than one fixture. Unload against its own host.
    global.wx = wechat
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
  assert.ok(f.requests.some((url) => url.includes('/page-entry/game.zombie?placement=home&contract=3')))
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
test('大厅首个出击按钮使用单人配装，无需建房，重玩仍是单人', async (t) => {
  const f = fixture(t)
  const p = await f.open()
  const markup = readFileSync(require.resolve('../packages/zombie/game/index.wxml'), 'utf8')
  const buttons = [...markup.matchAll(/<button\b[^>]*bindtap="(startLocal|createRoom)"[^>]*>[\s\S]*?<\/button>/g)]
  const [first, handler] = buttons[0]
  assert.match(first, /region\.solo/)
  assert.match(first, /\bgold\b/)
  assert.ok(buttons[0].index < markup.indexOf('bindtap="editSeat"'))
  assert.equal(buttons.filter(([button]) => button.includes('region.solo')).length, 1)
  assert.doesNotMatch(markup, /同屏双控|setMode/)
  const [, duo] = first.match(/data-duo="(\d)"/)
  p[handler](event({ duo }))
  assert.equal(p.run.config.duo, false)
  p.tap('street')
  p.frameStep(2)
  assert.equal(p.run.state.friend, 0)
  assert.ok(!p.display.paint.targets.some((b) => ['cast2', 'swap'].includes(b.cmd)))
  p.finish({ win: false })
  p.again()
  assert.equal(p.run.config.duo, false)
  assert.equal(f.sockets.length, 0)
})
test('地图和屋内触摸按画布缩放，搜查不重复，隐藏暂停，维护时可打完并查看战绩', async (t) => {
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
  p.frameStep(2)
  assert.equal(p.data.tplReady, true)
  p.finish({ win: true })
  p.again()
  assert.equal(p.data.scene, 'result')
  assert.equal(p.data.result.win, true)
  assert.equal(p.data.tplReady, true)
  p.leaveRoom()
  assert.equal(p.timers.size, 0)
  assert.equal(p.data.tplReady, false)
})

test('换一局确认期间关闭入口，仍能取消并继续原局，退出后按新状态显示', async (t) => {
  const f = fixture(t)
  const p = await f.open()
  p.startLocal(event({ duo: 0 }))
  const atlas = p.run.state.atlas
  p.tap('confirm', 'reset')
  p.frameStep(2)
  f.policy.maintenance = true
  await p._tplRuntime.refresh()
  p.tap('yes')
  p.frameStep(2)
  assert.ok(p.run.state.atlas === atlas)
  p.tap('cancel')
  p.frameStep(2)
  assert.equal(p.run.screen, 'atlas')
  p.tap('confirm', 'quit')
  p.frameStep()
  assert.equal(p.data.scene, 'lobby')
  assert.equal(p.data.tplReady, false)
})

test('失效后的延迟点击不能开启本地局、演练或组队', async (t) => {
  const f = fixture(t)
  const p = await f.open()
  p.canStartGame = () => false
  p.startLocal(event({ duo: 0 }))
  p.practice(event({ duo: 1 }))
  p.createRoom()
  assert.equal(p.data.scene, 'lobby')
  assert.equal(p.timers.size + f.sockets.length, 0)
})
function checkFieldControls(p) {
  const targets = p.display.paint.targets
  assert.equal(targets.filter((b) => b.cmd === 'pause').length, 1)
  for (const [i, b] of targets.entries()) {
    assert.ok(!['zoom', 'formation', 'incursion', 'bag', 'build'].includes(b.cmd), b.cmd)
    assert.ok(b.w >= 44 && b.h >= 44, b.cmd)
    assert.ok(b.y + b.h <= 140 || b.y >= 590, b.cmd)
    for (const a of targets.slice(0, i)) {
      assert.ok(
        a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
        a.cmd + ' 与 ' + b.cmd + ' 触控区重叠'
      )
    }
  }
}

test('走位不被升级打断，强化保留到主动领取，低频操作收到暂停页', async (t) => {
  const f = fixture(t)
  const p = await f.open()
  p.seed = () => 3
  p.startLocal(event({ duo: 1 }))
  p.tap('street')
  for (let i = 0; i < 360; i++) p.run.step()
  p.frameStep(2)
  assert.equal(p.run.screen, 'field')
  assert.ok(p.run.state.elapsed > 5.2)
  const queued = p.run.state.available
  assert.ok(queued > 0)
  checkFieldControls(p)
  p.tap('claim')
  p.frameStep()
  assert.equal(p.run.screen, 'upgrade')
  p.tap('later')
  p.frameStep()
  assert.equal(p.run.state.available, queued)
  p.tap('claim')
  p.frameStep()
  p.tap('pick', 0)
  p.frameStep()
  assert.equal(p.run.state.level, 1)
  p.tap('pause')
  p.frameStep()
  const before = p.run.state
  p.tap('formation')
  p.tap('zoom')
  p.tap('numbers')
  p.tap('shake')
  p.frameStep(6)
  assert.equal(p.run.screen, 'pause')
  assert.equal(p.run.state.elapsed, before.elapsed)
  assert.equal(p.run.state.far, !before.far)
  assert.equal(p.run.state.standClose, !before.standClose)
  assert.deepEqual(p.run.options.settings, { numbers: false, shake: false })
  assert.equal(f.storage.get(p.key).numbers, false)
  p.tap('incursion')
  p.frameStep(2)
  p.tap('skip')
  p.frameStep(3)
  checkFieldControls(p)
  assert.ok(p.display.paint.targets.some((b) => b.cmd === 'tactic'))
})

test('被抓时换位键就地切换为救援，遮挡更少的单条提示优先显示救援倒计时', async (t) => {
  const p = await fixture(t).open()
  p.startLocal(event({ duo: 1 }))
  p.tap('street')
  p.frameStep(2)
  p.tap('pause')
  p.frameStep()
  p.tap('incursion')
  p.frameStep(2)
  p.tap('skip')
  p.frameStep(3)
  const ui = p.display.paint
  const swap = ui.targets.find((b) => b.cmd === 'swap')
  const raid = p.run.state.raid
  Object.assign(raid, { phase: 1, caught: 1, deadline: 5, hintTime: 1, hint: '普通提示' })
  const hints = []
  ui.ribbon = (label) => hints.push(label)
  p.paint(1)
  checkFieldControls(p)
  assert.equal(hints.length, 1)
  assert.match(hints[0], /2P 被抓.*1P.*救援.*5\.0s/)
  assert.ok(!ui.targets.some((b) => b.cmd === 'swap'))
  assert.equal(ui.hit(swap.x + swap.w / 2, swap.y + swap.h / 2).cmd, 'tactic')
  p.tap('tactic')
  assert.equal(raid.auto, 0)
})

test('旧双控存档进入 AI 陪练，保留配装，双指只能移动本人且仍可快速折返', async (t) => {
  const f = fixture(t)
  f.storage.set('zombieKit.v1.guest', { twin: true, team: [{ gun: 9 }, { gun: 10 }] })
  const p = await f.open()
  p.startLocal(event({ duo: 1 }))
  assert.equal(p.run.state.together, false)
  assert.deepEqual(p.run.config.team.map((u) => u.gun), [9, 10])
  p.tap('street')
  p.frameStep(2)
  checkFieldControls(p)
  const at = (identifier, x) => ({ identifier, x, y: 470 })
  const commands = t.mock.method(p.run, 'command')
  p.touchStart({ changedTouches: [at(1, 63), at(2, 297)] })
  p.touchMove({ changedTouches: [at(1, 184), at(2, 240)] })
  p.touchMove({ changedTouches: [at(1, 121)] })
  p.touchEnd({ changedTouches: [at(1, 121)] })
  p.touchEnd({ changedTouches: [at(2, 240)] })
  const moves = commands.mock.calls.map((call) => call.arguments)
  assert.ok(moves.every(([cmd]) => cmd === 'move'))
  assert.ok(moves[1][1] > 0.9)
  assert.ok(moves[2][1] < -0.7)
  assert.deepEqual(moves.at(-1), ['move', 0, 0])
  p.tap('pause')
  p.frameStep()
  p.tap('formation')
  p.tap('numbers')
  assert.ok(!('twin' in f.storage.get(p.key)))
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
test('队员准备和队长开局均需有效入口，首帧到达前失效时撤销开局', async (t) => {
  const { host, partner, flush } = await pairedPages(t)
  let open = false
  partner.canStartGame = () => open
  partner.readyUp()
  assert.equal(partner.data.partnerReady, false)
  open = true
  partner.readyUp()
  flush()
  assert.equal(host.data.partnerReady, true)
  let hostOpen = false
  host.canStartGame = () => hostOpen
  host.startOnline()
  assert.equal(host.data.scene, 'party')
  hostOpen = true
  host.startOnline()
  open = false
  flush()
  assert.equal(partner.data.scene, 'party')
  assert.equal(partner.data.roomHint, '已加入队伍')
  assert.equal(host.data.scene, 'party')
  assert.equal(host.data.partnerReady, false)
})

test('关闭入口后双方继续同步到末帧，查看结果期间队友离开不遮住结果', async (t) => {
  const { host, partner, flush, advance, guestSocket } = await pairedPages(t)
  host.seed = () => 4
  host.selectMap(event({ i: 2 }))
  host.density(event({ i: 2 }))
  partner.readyUp()
  flush()
  host.startOnline()
  advance(8)
  host.canStartGame = partner.canStartGame = () => false
  host.tap('street')
  advance(8)
  host.tap('pause')
  advance(6)
  host.tap('incursion')
  host.paint = partner.paint = () => {}
  advance(3000)
  assert.equal(host.data.scene, 'result')
  assert.deepEqual(partner.data.result, host.data.result)
  host.leaveRoom()
  guestSocket().receive({ type: 'ended' })
  assert.equal(partner.data.scene, 'result')
  const markup = readFileSync(require.resolve('../packages/zombie/game/index.wxml'), 'utf8')
  const [, condition] = markup.match(/<view wx:if="{{([^}]+)}}" class="overlay">/)
  const overlay = () => !!require('node:vm').runInNewContext(condition, { ...partner.data })
  assert.equal(overlay(), false)
  partner.again()
  assert.equal(partner.data.scene, 'party')
  assert.equal(overlay(), true)
})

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
  host.tap('pause')
  advance(6)
  partner.tap('numbers')
  assert.equal(partner.run.options.settings.numbers, false)
  assert.equal(host.run.options.settings.numbers, true)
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
    assert.ok(partner.display.stick[0] > 0.9)
    // Simulate an encounter while the teammate is still moving. Opening
    // the pause menu first would already have cancelled their joystick.
    assert.ok(host.link.input('incursion'))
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
    assert.equal(partner.display.stick, null)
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
