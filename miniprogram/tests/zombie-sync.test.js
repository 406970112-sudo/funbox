const test = require('node:test')
const assert = require('node:assert/strict')
const { Link } = require('../packages/zombie/sync')
const { Expedition, runConfig } = require('../packages/zombie/expedition')

const makeConfig = () =>
  runConfig(
    {
      map: 1,
      team: [
        { hero: 2, gun: 2, skill: 5 },
        { hero: 3, gun: 6, skill: 0 }
      ]
    },
    0xfda11977,
    true,
    true
  )
const STEP = 1 / 60
function setup() {
  const links = [],
    sent = [[], []],
    failures = [],
    starts = [0, 0]
  let route = (role, type, data) => links[1 - role].receive(type, data)
  for (const role of [0, 1]) {
    links.push(
      new Link({
        role,
        begin(config) {
          starts[role]++
          // 同步测试不依赖页面和图集，仍用实际远征逻辑和引擎跑固定帧。
          const canvas = {
            getContext() {
              return {}
            }
          }
          return new Expedition(
            { canvas, art: { sprites: [] }, settings: { numbers: role === 0, shake: role === 1 } },
            config
          )
        },
        send(type, data) {
          const raw = JSON.stringify(data)
          assert.ok(Buffer.byteLength(raw) <= (role === 0 ? 128 * 1024 : 4096))
          const packet = JSON.parse(raw)
          sent[role].push(packet)
          route(role, type, packet)
          return true
        },
        fault: (message) => failures.push(message)
      })
    )
  }
  const [host, guest] = links
  function step(count = 1) {
    for (let n = 0; n < count; n++) {
      host.advance(STEP)
      guest.advance(STEP)
    }
  }
  function equal() {
    assert.equal(host.tick, guest.tick)
    assert.equal(host.run.screen, guest.run.screen)
    assert.deepEqual(host.run.config, guest.run.config)
    assert.deepEqual(host.run.end, guest.run.end)
    assert.deepEqual(host.run.state, guest.run.state)
    assert.deepEqual(failures, [])
  }
  function dispose() {
    host.dispose()
    guest.dispose()
  }
  return { host, guest, step, equal, sent, starts, failures, dispose, routeVia: (fn) => (route = fn) }
}
test('远征组队由房主发起，双方固定步长执行搜屋、选择奖励、开战和暂停', () => {
  const { host, guest, step, equal, starts, dispose } = setup()
  assert.equal(guest.start(makeConfig()), false)
  assert.ok(host.start(makeConfig()))
  assert.equal(host.start(makeConfig()), false)
  assert.deepEqual(starts, [1, 1])
  assert.notEqual(host.run.config, guest.run.config)
  assert.notEqual(host.run.engine, guest.run.engine)
  equal()
  guest.input('resume')
  step(4)
  assert.equal(host.run.screen, 'atlas')
  host.input('go', 0)
  step(2)
  assert.equal(host.run.screen, 'inside')
  for (const i of [0, 1, 3]) {
    assert.ok(host.input('search', i))
    step(26)
    equal()
  }
  assert.equal(host.run.screen, 'reward')
  assert.ok(host.input('prize', host.run.picks()[0]))
  step(2)
  assert.equal(host.run.screen, 'found')
  assert.ok(host.input('resume', null))
  step(6)
  assert.ok(guest.input('pause'))
  step(6)
  equal()
  assert.equal(host.run.screen, 'pause')
  const time = host.run.state.elapsed
  step(60)
  assert.equal(host.run.state.elapsed, time)
  assert.ok(guest.input('resume', undefined))
  step(6)
  assert.equal(host.run.screen, 'field')
  equal()
  dispose()
})

test('触摸密集时仅保留最新方向，限速发送，两端发包尺寸符合房间限制', () => {
  const { host, guest, sent, step, equal, dispose } = setup()
  host.start(makeConfig())
  host.input('street')
  step(2)
  const before = host.run.state
  for (const list of sent) list.length = 0
  for (let i = 0; i < 60; i++) {
    for (let j = 0; j < 8; j++) {
      assert.ok(guest.input('move2', 0, j === 7 ? 1 : -1))
      assert.ok(host.input('move', j === 7 ? 1 : -1, 0))
    }
    step()
  }
  equal()
  assert.ok(sent[0].length > 0 && sent[0].length <= 45)
  assert.ok(sent[1].length > 0 && sent[1].length <= 60)
  assert.ok(sent[1].every((packet) => packet.actions.every((op) => op[0] === 'move2' && op[2] === 1)))
  assert.ok(host.run.state.playerX > before.playerX)
  assert.ok(host.run.state.friendY > before.friendY)
  dispose()
})

test('丢首包、双向丢包、重复包及乱序后仍只执行一次，断开暂停并在同一场恢复', () => {
  const { host, guest, routeVia, starts, step, equal, dispose } = setup()
  let n = 0,
    stale = null
  routeVia((role, type, data) => {
    n++
    const receiver = role ? host : guest
    if (n === 1 || n % 5 === 0) return
    if (!role && n % 3 === 0) stale = data
    receiver.receive(type, data)
    receiver.receive(type, data)
    if (stale && !role) guest.receive(type, stale)
  })
  host.start(makeConfig())
  assert.equal(guest.run, null)
  host.input('street')
  for (let i = 0; i < 720; i++) {
    if (i % 12 === 0) {
      host.input('move', Math.cos(i), Math.sin(i))
      guest.input('move2', Math.sin(i), Math.cos(i))
    }
    if (i % 60 === 32) host.input('cast')
    if (i % 60 === 38) guest.input('cast2')
    if (host.run.screen === 'upgrade') host.input('pick', 0)
    step()
  }
  // 客端连续掉帧时房主不会无上限地保存指令。
  routeVia(() => {})
  step(150)
  const old = [host.tick, guest.tick]
  assert.ok(old[0] > old[1] && old[0] - old[1] <= 120)
  host.presence(false)
  guest.presence(false)
  assert.equal(guest.input('swap'), false)
  step(89 * 60)
  assert.deepEqual([host.tick, guest.tick], old)
  routeVia((role, type, data) => (role ? host : guest).receive(type, data))
  guest.presence(true)
  host.presence(true)
  step(100)
  assert.deepEqual(starts, [1, 1])
  equal()
  assert.ok(host.run.state.kills > 20)
  dispose()
})

test('房主和队员校验数据方向、编号、参数范围与命令白名单', () => {
  const { host, guest, sent, step, equal, dispose } = setup()
  assert.equal(host.start({ ...makeConfig(), lab: true }), false)
  assert.equal(host.start({ ...makeConfig(), seed: -1 }), false)
  host.start(makeConfig())
  step(2)
  const action = sent[1].at(-1)
  const frame = sent[0].at(-1)
  for (const op of [
    ['pick', 1],
    ['assist', 0],
    ['move', 0, 1],
    ['dash'],
    ['__proto__'],
    ['constructor'],
    ['yes', 1],
    ['cast2', {}],
    ['move2', NaN, 0],
    ['move2', -1.1, 0],
    ['move2', 0, Infinity],
    ['cast2', null, 'bad']
  ]) {
    assert.equal(guest.input(...op), false)
    assert.equal(host.receive('action', { ...action, actions: [op] }), false)
  }
  assert.equal(host.receive('frame', frame), false)
  assert.equal(guest.receive('action', action), false)
  assert.equal(host.receive('action', { ...action, first: 0 }), false)
  assert.equal(host.receive('action', { ...action, tick: 99999 }), false)
  assert.equal(host.receive('action', { ...action, actions: Array(99).fill(['cast2']) }), false)
  for (const op of [
    ['practice'],
    ['evo'],
    ['target'],
    ['point', 9],
    ['search', 4],
    ['bossPerk', 3],
    ['prize', 6],
    ['confirm', 'onLoad'],
    ['move', 0, '1'],
    ['dispose'],
    ['reset'],
    ['__proto__'],
    ['move', 0, null],
    ['pick', -1]
  ]) {
    assert.equal(host.input(...op), false)
    assert.equal(guest.receive('frame', { ...frame, tick: 3, events: [[3, op]] }), false)
  }
  assert.equal(
    guest.receive('frame', {
      ...frame,
      tick: 4,
      events: [
        [4, ['pause']],
        [3, ['resume']]
      ]
    }),
    false
  )
  assert.equal(guest.receive('frame', { ...frame, tick: 99999 }), false)
  assert.equal(guest.receive('frame', { ...frame, tick: 3, id: frame.id + 1 }), false)
  assert.equal(guest.receive('frame', { ...frame, tick: 3, unknown: true }), false)
  equal()
  dispose()
  assert.equal(host.input('dash'), false)
  assert.equal(guest.receive('frame', frame), false)
})

test('重新开局使用同一新种子，最终帧及回执丢失后可补发', () => {
  const { host, guest, step, equal, dispose, routeVia } = setup()
  host.start(makeConfig())
  host.input('confirm', 'reset')
  step(2)
  host.input('yes', 0xffffffff)
  step(4)
  equal()
  assert.equal(guest.run.config.seed, 0xffffffff)
  let dropped = false,
    ackLost = false
  routeVia((role, type, data) => {
    if (!role && data.end && !dropped) {
      dropped = true
      return
    }
    if (role && guest.run.end && !ackLost) {
      ackLost = true
      return
    }
    ;(role ? host : guest).receive(type, data)
  })
  host.input('confirm', 'quit')
  step(2)
  assert.equal(host.finished, false)
  assert.equal(guest.finished, false)
  step(2)
  assert.equal(host.finished, false)
  step(4)
  assert.ok(dropped && ackLost)
  assert.ok(host.finished && guest.finished)
  equal()
  assert.equal(host.run.end, 'home')
  dispose()
})
