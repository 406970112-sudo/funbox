const test = require('node:test')
const assert = require('node:assert/strict')
const { canvasFactory } = require('./helpers/zombie-canvas.cjs')
const { makeSprites, atlasSizes } = require('../packages/zombie/media-manifest')
const { prepareSprites, catalog } = require('../packages/zombie/engine')
const { soloMotion } = require('../packages/zombie/engine/boss-motion')
const { enemyMotion } = require('../packages/zombie/engine/enemy-motion')
const install = [
  require('../packages/zombie/engine/state'),
  require('../packages/zombie/engine/movement'),
  require('../packages/zombie/engine/characters'),
  require('../packages/zombie/engine/enemies'),
  require('../packages/zombie/engine/elites'),
  require('../packages/zombie/engine/projectiles'),
  require('../packages/zombie/engine/damage'),
  require('../packages/zombie/engine/evolution'),
  require('../packages/zombie/engine/boss-art'),
  require('../packages/zombie/engine/boss-attacks')
]

function arena() {
  const { createCanvas, surfaces } = canvasFactory()
  const c = createCanvas(780, 1560).getContext('2d')
  const sprites = makeSprites(atlasSizes.map(([width, height]) => ({ width, height })))
  const art = prepareSprites(sprites, createCanvas)
  const game = {
    c,
    art,
    sprites,
    math: Math,
    pi: Math.PI,
    duo: true,
    map: 0,
    W: 4000,
    hero: 0,
    allyHero: 1,
    R: () => 0.5,
    inkRandom: () => 0.5,
    sfx() {},
    blocked: () => false,
    clear: () => true,
    raidOpen: (p) => p,
    freePoint: (x, y) => ({ x, y }),
    shakeMag: 0
  }
  for (const setup of install) setup(game)
  game.hurt = () => {}
  game.travel = () => {}
  game.eachIn = () => {}
  game.addFoe = () => {}
  Object.assign(game.p, { x: 850, y: 1000 })
  Object.assign(game.q, { x: 1150, y: 1000 })
  game.chief = game.makeFoe(7, 1000, 1000)
  game.makePose(game.chief)
  return { game, surfaces }
}

test('九种技能按每次攻击的预警、出手、维持与收势取姿态，清场立即取消', () => {
  const { game: g, surfaces } = arena()
  const cases = [
    [['cone', 1.04]],
    [
      ['punch', 0.87],
      ['punch', 1.6],
      ['punch', 2.33]
    ],
    [
      ['ring', 0.99],
      ['ring', 1.71],
      ['ring', 2.43]
    ],
    [
      ['pool', 0.32],
      ['pool', 0.56],
      ['pool', 0.8]
    ],
    [
      ['vine', 1.06],
      ['vine', 2.23]
    ],
    [
      ['spores', 0.78],
      ['spores', 1.7]
    ],
    [
      ['rail', 0.98],
      ['rail', 1.77]
    ],
    [['spin', 1.1]],
    [
      ['bolt', 0.89],
      ['bolt', 1.66],
      ['chain', 2.56]
    ]
  ]
  const count = surfaces.length
  for (const [index, beats] of cases.entries()) {
    const id = Math.floor(index / 3),
      phase = index % 3
    g.raid = {
      id,
      phase,
      spec: catalog.bossList[id],
      facing: 1,
      tank: 0,
      stun: 0,
      caught: -1,
      warning: -1,
      seal: false
    }
    g.raidFire(phase)
    let clock = 0
    const sample = (t) => {
      g.raidHazardsStep(t - clock)
      clock = g.elapsed = t
      const before = g.raidMotion()
      g.raidHazardsDraw(false)
      const draws = g.c.frames
      g.kingBody()
      assert.ok(g.c.frames - draws >= 5, '各部件应独立绘制')
      g.raidHazardsDraw(true)
      assert.deepEqual(g.raidMotion(), before, '绘制不能推进攻击时钟')
      assert.ok(surfaces.every((x) => x.depth === 0))
      return before
    }
    for (const [j, [form, t]] of beats.entries()) {
      const wind = sample(t - (form === 'pool' ? (j ? 0.06 : 0.14) : 0.18))
      assert.equal(wind.form, form)
      assert.ok(wind.wind > 0.7 && wind.hit < 0.1, JSON.stringify(wind))
      const hit = sample(t + 0.001)
      assert.equal(hit.form, form)
      assert.equal(hit.hit, 1)
      assert.equal(hit.wind, 0)
      if (form === 'punch') {
        assert.equal(hit.side, j === 1 ? -1 : 1)
        assert.equal(Math.sign(Math.cos(hit.angle)), j === 1 ? 1 : -1, '下一次锁定不能改变上一拳的目标')
      }
      if (form === 'spin') assert.equal(sample(t + 1.9).hit, 1)
    }
    assert.equal(sample(g.raid.cast + 0.4), undefined)
    g.raidFire(phase)
    g.raidHazardsStep(0.2)
    assert.ok(g.raidMotion())
    g.raidHazardsClear()
    assert.equal(g.raidMotion(), undefined)
    assert.equal(g.raid.cast, 0)
    assert.equal(surfaces.length, count + id + 1, '每位首领仅缓存一张部件画布')
  }
  g.art.dispose()
  assert.ok(surfaces.slice(1).every((x) => x.width === 1 && x.height === 1))
})

test('单人重砸、扇射和毒环沿用各自的判定计时，死亡后不再出招', () => {
  const { game: g } = arena()
  for (const [id, burst, form] of [
    [7, 0, 'cone'],
    [7, 1, 'fan'],
    [32, 0, 'spores']
  ]) {
    const e = g.makeFoe(id, 1000, 1000)
    g.makePose(e)
    e.skill = 0
    e.burst = burst
    g.brain(e, g.p, 0.01)
    const warn = e.cast.total
    g.brain(e, g.p, warn - 0.18)
    assert.ok(soloMotion(e, g.elapsed).wind > 0.95)
    g.draw(e)
    g.brain(e, g.p, 0.19)
    assert.equal(e.cast, null)
    assert.equal(soloMotion(e, g.elapsed).form, form)
    assert.equal(soloMotion(e, g.elapsed).hit, 1)
    assert.equal(soloMotion(e, g.elapsed + 0.31).hit, 0)
    e.fallen = true
    assert.equal(soloMotion(e, g.elapsed).hit, 0)
  }
})

test('普攻击中、喷吐、冲刺和精英施法有独立反馈，取消蓄力不会误播收招', () => {
  const { game: g } = arena()
  for (const [id, style] of [
    [4, 'punch'],
    [25, 'spit'],
    [26, 'charge'],
    [27, 'call'],
    [29, 'fuse'],
    [30, 'charge']
  ]) {
    const e = g.makeFoe(id, 872, 1000)
    g.makePose(e)
    e.skill = 0
    g.brain(e, g.p, 0.01)
    assert.equal(enemyMotion(e, g.elapsed).style, style)
    if (e.cast) {
      g.brain(e, g.p, e.cast.t * 0.8)
      assert.ok(enemyMotion(e, g.elapsed).wind > 0.7)
      if (id === 26 || id === 30) {
        g.brain(e, g.p, e.cast.t + 0.01)
        assert.equal(enemyMotion(e, g.elapsed).hit, 1)
        g.brain(e, g.p, 1)
        assert.equal(enemyMotion(e, g.elapsed).style, 'land')
        assert.equal(enemyMotion(e, g.elapsed + 0.24), undefined)
      }
    }
    g.draw(e)
  }
  for (let id = 80; id < 92; id++) {
    const e = g.makeFoe(id, 1000, 1000)
    g.makePose(e)
    g.initElite(e)
    e.skill = 0
    g.enemies.push(e)
    g.eliteBrain(e, g.p, 0.01)
    g.eliteStep(0.55)
    assert.ok(enemyMotion(e, g.elapsed).wind > 0.5)
    g.draw(e)
    e.cast = null
    e.rest = 0.48
    g.eliteStep(0.5)
    assert.equal(enemyMotion(e, g.elapsed), undefined)
    e.skill = e.rest = 0
    g.eliteBrain(e, g.p, 0.01)
    g.eliteStep(e.cast.total + 0.01)
    assert.equal(e.cast, null)
    assert.equal(enemyMotion(e, g.elapsed).hit, 1)
    g.draw(e)
    assert.equal(enemyMotion(e, g.elapsed + 0.86), undefined)
  }
})
