const test = require('node:test')
const assert = require('node:assert/strict')
const { createEngine } = require('../packages/panda/engine')

// 用虚拟时钟驱动公开接口，避免测试依赖真实帧率或等待定时器。
function advance(engine, ms, frame = 20) {
  for (let left = ms; left > 0; left -= frame) engine.advance(Math.min(left, frame) / 1000)
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`)
}

// 测动作时留出上下空间，单独布置虫子和闹钟，不让随机刷新影响路径。
function practice(options) {
  const e = createEngine(options)
  e.start()
  Object.assign(e.game, { y: 210, bugs: [], next: 120, pickup: null, watchIn: 120 })
  return e
}

function insect(e, offset, t = 0, l = e.game.lane) {
  return { l, y: e.game.y + offset, t, v: 0 }
}

test('大厅可打招呼，进入对局后等第一次操作再开始倒计时', () => {
  const e = createEngine()
  assert.equal(e.mode, 'ready')
  e.greet()
  assert.equal(e.cheer, 1)
  e.press('hit', 0)
  e.field('start', 1, 150, 100, 790)
  advance(e, 1000)
  assert.equal(e.cheer, 0)
  assert.deepEqual(e.pressed, [])
  assert.equal(e.game.motion, null)
  e.start()
  assert.equal(e.mode, 'play')
  assert.equal(e.intro, 0)
  const before = JSON.stringify(e.game)
  advance(e, 2500)
  assert.equal(e.intro, 1)
  assert.equal(e.started, false)
  assert.equal(JSON.stringify(e.game), before)
  const a = e.game
  assert.deepEqual([a.life, a.time, a.lane, a.y], [3, 60, 2, 132])
  e.press('up')
  e.release('key:up')
  assert.equal(e.started, true)
  advance(e, 500)
  close(a.time, 59.5)
  close(a.age, 0.5)
  close(a.y, 115)
  assert.ok(a.bugs[0].y < 154 && a.pickup.y > 127)
})

test('点按上下各走一步，连续左右移能走遍三根竹子两侧，外缘不能越界', () => {
  const e = practice()
  for (const [key, y] of [
    ['up', 193],
    ['down', 210],
  ]) {
    e.press(key, 0)
    e.press(key, 0)
    e.release(0)
    advance(e, 500)
    close(e.game.y, y)
    assert.equal(e.game.motion, null)
  }
  for (const lane of [1, 0, 0, 1, 2, 3, 4, 5, 5]) {
    const from = e.game.lane
    e.move(lane < from || lane === 0 ? 'left' : 'right')
    if (lane === from) assert.equal(e.game.motion, null)
    else assert.equal(e.game.motion.wrap, Math.floor(from / 2) === Math.floor(lane / 2))
    advance(e, 350)
    assert.equal(e.game.lane, lane)
    close(e.game.y, 210)
  }
  e.press('up', 1)
  advance(e, 2100)
  close(e.game.y, 98)
  e.release(1)
  e.press('down', 2)
  advance(e, 3800)
  close(e.game.y, 317)
  assert.equal(e.game.motion, null)
})

for (const dir of ['up', 'down']) {
  const sign = dir === 'up' ? -1 : 1
  test(`长按${sign < 0 ? '上' : '下'}键后单指横移换侧再换竹，过程中保持攀爬速度和方向`, () => {
    const e = practice(),
      reference = practice()
    e.pad(0, 0, sign * 0.32, true)
    reference.press(dir)
    advance(e, 180)
    advance(reference, 180)
    for (const lane of [3, 4]) {
      e.pad(0, 0.34, 0)
      assert.deepEqual(e.pressed, [dir, 'right'])
      assert.equal(e.game.motion.pose, 'jump')
      assert.equal(e.game.motion.diagonal, true)
      for (let i = 0; i < 36; i++) {
        const y = e.game.y
        e.advance(0.01)
        reference.advance(0.01)
        assert.ok(sign * (e.game.y - y) > 0, '换竹时不应停下或反向')
        if (e.game.motion.pose === 'jump') close(e.game.motion.rail, reference.game.y)
      }
      assert.equal(e.game.motion.pose, 'climb')
      assert.equal(e.game.lane, lane)
      close(e.game.y, reference.game.y)
      e.pad(0, 0.39, 0)
      assert.equal(e.game.motion.pose, 'climb', '同侧滑动不重复跳')
      e.pad(0, 0, sign * 0.32)
      assert.deepEqual(e.pressed, [dir])
    }
    const y = e.game.y
    e.pad(0, 0.8, 0)
    assert.deepEqual(e.pressed, [])
    advance(e, 300)
    assert.equal(e.game.motion, null)
    assert.ok(Math.abs(e.game.y - y) < 4, '松手后只保留短制动')
  })

  test(`${sign < 0 ? '上爬' : '下爬'}中间坐击继承手脚姿势，落空后按住方向会继续爬`, () => {
    const e = practice()
    e.press(dir, 1)
    advance(e, 200)
    const climb = e.game.motion
    const hands = e.climbCycle(climb, e.motionStage(climb))
    e.press('hit', 2)
    e.release(2)
    const slide = e.game.motion
    const launch = e.downhill(slide, e.motionStage(slide))
    for (const k of ['handX', 'handY', 'footX', 'footY', 'shift', 'tilt', 'squash']) {
      close(launch[k], hands[k])
    }
    advance(e, 400)
    assert.equal(e.game.motion.pose, 'climb')
    assert.equal(e.game.motion.key, dir)
    const y = e.game.y
    advance(e, 80)
    assert.ok(sign * (e.game.y - y) > 0)
  })
}

test('多指按住方向键只换一次侧，快速排队的横移和坐击按先后顺序执行', () => {
  const e = practice()
  e.press('up', 5)
  advance(e, 180)
  e.press('left', 6)
  e.release(5)
  advance(e, 880)
  assert.equal(e.game.lane, 1)
  assert.equal(e.game.motion, null)
  e.release(6)
  const y = e.game.y
  for (const key of ['right', 'right', 'right', 'hit']) e.move(key)
  advance(e, 920)
  assert.equal(e.game.lane, 4)
  assert.equal(e.game.motion.pose, 'slide')
  advance(e, 520)
  assert.ok(e.game.y > y)
  assert.equal(e.game.motion, null)
})

test('场内轻触、四向滑动、取消和其他手指不会相互串扰', () => {
  for (const [dx, dy, pose, target] of [
    [3, -2, 'climb', 2],
    [0, -40, 'climb', 2],
    [0, 40, 'slide', 2],
    [-50, 7, 'jump', 1],
    [50, -7, 'jump', 3],
  ]) {
    const e = practice()
    e.field('start', 0, 140, 260, 740)
    e.field('end', 1, 10, 50, 740)
    assert.equal(e.started, false)
    e.field('move', 0, 140 + dx, 260 + dy, 740)
    e.field('end', 0, 140 + dx, 260 + dy, 740)
    assert.equal(e.game.motion.pose, pose)
    assert.equal(e.game.motion.target, target)
    if (pose === 'climb') assert.equal(e.game.motion.key, 'up')
  }
  const e = practice()
  e.field('start', 1, 140, 200, 790)
  e.field('cancel', 1, 140, 300, 790)
  advance(e, 500)
  assert.equal(e.started, false)
})

test('长按场地按实际高度选取上下方向，可接横滑再接坐击，抬手不重复触发', () => {
  for (const [height, dir] of [
    [600, 'down'],
    [960, 'up'],
  ]) {
    const e = practice()
    e.field('start', 7, 100, 380, height)
    advance(e, 220)
    assert.equal(e.started, false)
    advance(e, 160)
    assert.deepEqual(e.pressed, [dir])
    e.field('move', 7, 150, 380, height)
    assert.equal(e.game.motion.diagonal, true)
    advance(e, 360)
    assert.equal(e.game.lane, 3)
    e.field('move', 7, 100, 380, height)
    e.field('move', 7, 100, 430, height)
    assert.equal(e.game.motion.pose, 'slide')
    assert.equal(Math.sign(e.game.motion.blendIn.vy), dir === 'up' ? -1 : 1)
    e.field('end', 7, 100, 430, height)
    assert.deepEqual(e.pressed, [])
    advance(e, 560)
    assert.equal(e.game.motion, null)
  }
})

test('初始坐击可在低帧率下撞飞正下方红虫，停顿和回弹后特效清除', () => {
  const e = createEngine()
  e.start()
  e.move('hit')
  assert.equal(e.intro, 1)
  assert.equal(e.game.fired, 0)
  advance(e, 300, 120)
  const a = e.game
  assert.deepEqual([a.score, a.bounces, a.life, a.bugs.length], [10, 1, 3, 4])
  assert.equal(a.motion.pose, 'recoil')
  assert.equal(a.motion.win, true)
  assert.ok(e.impact > 0)
  assert.equal(a.effects[0].num, '+10')
  const landed = a.y
  advance(e, 130)
  assert.ok(a.y < landed)
  advance(e, 1100)
  assert.equal(a.motion, null)
  assert.equal(a.effects.length, 0)
  assert.equal(e.impact, 0)
})

test('坐击仅命中同侧下方且在射程内的第一只虫，普通下爬会受伤', () => {
  const e = practice()
  const a = e.game
  a.y = 150
  a.bugs = [insect(e, -39), insect(e, 36, 1, 3), insect(e, 116)]
  e.move('hit')
  advance(e, 550)
  assert.deepEqual([a.score, a.bounces, a.life, a.bugs.length], [0, 0, 3, 3])
  a.bugs = [insect(e, 48), insect(e, 80, 1)]
  e.move('hit')
  advance(e, 750)
  assert.deepEqual([a.score, a.bounces, a.bugs.length, a.bugs[0].t], [10, 1, 1, 1])
  a.bugs = [insect(e, 28)]
  e.move('down')
  advance(e, 360)
  assert.deepEqual([a.life, a.score, a.chain, a.expire], [2, 10, 0, 0])
})

test('连击每次加五分并封顶，金虫翻倍，超过 3.1 秒再撞从头计分', () => {
  const e = practice()
  const a = e.game
  a.y = 142
  const totals = [10, 40, 60, 110, 140, 200]
  totals.forEach((total, i) => {
    a.bugs = [insect(e, 39, i % 2)]
    e.move('hit')
    advance(e, 720)
    assert.deepEqual([a.score, a.bounces, a.chain, a.life], [total, i + 1, i + 1, 3])
    assert.ok(a.expire > a.age)
  })
  advance(e, 3200)
  a.bugs = [insect(e, 39)]
  e.move('hit')
  advance(e, 720)
  assert.deepEqual([a.score, a.chain, a.bounces], [210, 1, 7])
})

test('时钟只在同侧接住时加五秒，最多 99 秒，过底后会重新投放', () => {
  const e = practice()
  const a = e.game
  a.pickup = { l: 3, y: a.y }
  e.move('up')
  advance(e, 40)
  close(a.time, 59.96)
  a.pickup.l = 2
  advance(e, 10)
  close(a.time, 64.95)
  assert.equal(a.pickup, null)
  assert.equal(a.effects[0].num, '+5')
  assert.equal(a.score, 0)
  a.time = 98
  a.pickup = { l: 2, y: a.y }
  advance(e, 10)
  close(a.time, 99)
  a.pickup = { l: 3, y: 346 }
  a.watchIn = 0.015
  advance(e, 10)
  assert.equal(a.pickup, null)
  advance(e, 20)
  assert.deepEqual(a.pickup, { l: 3, y: 80 })
})

test('每第五只新虫为金色，底部不堆叠，爬出上沿后清除', () => {
  const e = practice()
  const a = e.game
  // 五侧都有虫子占据底部，唯一可用的一侧为最右侧。
  a.bugs = Array.from({ length: 5 }, (_, l) => insect(e, 90, 0, l))
  a.spawnNo = 4
  a.next = 0
  e.move('up')
  advance(e, 10)
  const gold = a.bugs[5]
  assert.deepEqual([gold.l, gold.t, a.spawnNo], [5, 1, 5])
  assert.ok(gold.v > 0 && gold.v <= 35)
  a.next = 0
  advance(e, 20)
  assert.equal(a.bugs.length, 6)
  assert.equal(a.spawnNo, 5)
  gold.y = 72.1
  advance(e, 10)
  assert.equal(a.bugs.length, 5)
  assert.ok(!a.bugs.includes(gold))
})

test('受伤保护只扣一颗心，三次受伤结束，重开清空触点、队列和成绩', () => {
  const e = practice()
  const a = e.game
  a.bugs = [insect(e, 0), insect(e, 1)]
  e.press('up', 0)
  e.release(0)
  advance(e, 400)
  assert.equal(a.life, 2)
  assert.ok(a.guard > 0)
  advance(e, 1120)
  assert.equal(a.life, 1)
  advance(e, 1600)
  a.bugs = [insect(e, 0)]
  e.press('down', 0)
  advance(e, 20)
  assert.deepEqual([e.mode, a.reason, a.life], ['done', 'loss', 0])
  assert.deepEqual(e.pressed, [])
  const frozen = JSON.stringify(a)
  e.move('hit')
  advance(e, 1000)
  assert.equal(JSON.stringify(a), frozen)
  e.start()
  assert.notEqual(e.game, a)
  assert.deepEqual([e.game.life, e.game.time, e.game.score, e.game.guard], [3, 60, 0, 0])
  assert.equal(e.started, false)
  assert.equal(e.game.reason, undefined)
  e.move('hit')
  advance(e, 350)
  assert.equal(e.game.score, 10)
  e.move('left')
  e.fresh()
  assert.equal(e.mode, 'ready')
  assert.equal(e.game.score, 0)
  assert.deepEqual(e.game.effects, [])
  e.start()
  e.move('up')
  advance(e, 750)
  assert.equal(e.game.lane, 2)
  assert.equal(e.game.motion, null)
})

test('暂停清除持续输入和未决手势，时间耗尽时停止响应并只结算一次', () => {
  const cues = []
  const e = practice({ audio: { play: (name) => cues.push(name), endRub() {}, rub() {} } })
  e.pad(3, 0, -0.3, true)
  e.field('start', 5, 100, 380, 600)
  e.clearHeld()
  advance(e, 600)
  assert.deepEqual(e.pressed, [])
  assert.equal(e.game.motion, null)
  e.game.time = 0.025
  e.press('left', 2)
  advance(e, 120, 120)
  assert.deepEqual([e.mode, e.game.reason, e.game.time, e.game.life], ['done', 'time', 0, 3])
  assert.deepEqual(e.pressed, [])
  e.press('up', 2)
  advance(e, 800)
  assert.deepEqual(e.pressed, [])
  assert.equal(cues.filter((x) => x === 'end').length, 1)
})
