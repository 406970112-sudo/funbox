const assert = require('node:assert/strict')
const test = require('node:test')
const {
  makeBattle,
  catalog,
  prepareSprites,
  makeSiteArt,
  paintRoom,
  pinPoint,
  chartPoint
} = require('../packages/zombie/engine/index')
const { makeSprites, atlasSizes } = require('../packages/zombie/media-manifest')
const dt = 1 / 60

const { canvasFactory } = require('./helpers/zombie-canvas.cjs')
function fixture(params = {}) {
  const { createCanvas, surfaces } = canvasFactory()
  const canvas = createCanvas(),
    sprites = makeSprites(atlasSizes.map(([width, height]) => ({ width, height })))
  const opts = { canvas, sprites, createCanvas, syncSeed: 817, questSeed: 3, ...params }
  const engine = makeBattle(opts)
  return { engine, canvas, surfaces, createCanvas, sprites }
}
function advance(engine, frames, renderEvery = 0) {
  for (let i = 0; i < frames; i++) {
    engine.step(dt)
    if (renderEvery && !(i % renderEvery)) engine.render()
  }
  return engine.stats()
}

test('原生图集按源像素裁切，探索物件和表情共享有限的画布，销毁时归还缓存', () => {
  const { createCanvas, surfaces } = canvasFactory()
  const sprites = makeSprites(atlasSizes.map(([width, height]) => ({ width, height })))
  const art = prepareSprites(sprites, createCanvas)
  const canvas = createCanvas(),
    ctx = canvas.getContext('2d')
  assert.equal(new Set(sprites.slice(150, 164).map((frame) => frame.image)).size, 1)
  for (let i = 150; i < 164; i++) assert.ok(art.drawSprite(ctx, i, 0, 0, 72, 72))
  for (let n = 0; n < 4; n++)
    for (let view = 0; view < 2; view++)
      for (let mood = 0; mood <= 6; mood++) {
        assert.ok(art.drawFace(ctx, n, view, mood, 0, 0, 43))
      }
  assert.equal(surfaces.length, 3)
  const b = makeBattle({ canvas, art, createCanvas, dpr: 3 })
  assert.equal(canvas.width, 780)
  assert.equal(canvas.height, 1560)
  const radar = createCanvas(240, 240),
    chart = createCanvas()
  b.animateRest(dt)
  b.render()
  b.drawMap(radar)
  const s = b.stats(),
    site = s.atlas.sites[0]
  b.brushMap(chart, s, site, false)
  assert.equal(chart.width, 780)
  assert.equal(chart.height, 1160)
  assert.deepEqual(pinPoint(site), [188, 310])
  assert.equal(chartPoint(2000, 1200)[0], 195)
  const count = surfaces.length
  b.toggleZoom()
  b.move(0, -1)
  for (let i = 0; i < 12; i++) {
    advance(b, 20)
    b.render()
    b.drawMap(radar, true)
  }
  assert.equal(surfaces.length, count)
  assert.ok(ctx.frames > 50)
  for (let i = 0; i < 4; i++) paintRoom(ctx, i, [false, true, false, true])
  assert.equal(makeSiteArt(12, createCanvas).width, 320)
  assert.ok(surfaces.every((x) => x.depth === 0))
  b.stop()
  assert.ok(art.drawSprite(ctx, 152, 0, 0, 20))
  assert.equal(b.stats().status, 'stop')
  art.dispose()
  assert.equal(sprites[150], undefined)
  assert.ok(
    surfaces
      .filter((v) => ![canvas, radar, chart, surfaces.at(-1)].includes(v))
      .every((x) => x.width === 1 && x.height === 1)
  )
})

test('试枪场底图越过上下边界，震屏时摇杆下方仍有草地', () => {
  for (const dpr of [1, 1.37, 2]) {
    const { engine, canvas } = fixture({ lab: true, dpr })
    const ctx = canvas.getContext('2d')
    let y, scale, bounds
    // 首张图片是训练场缓存，按实际镜头变换计算它在屏幕中的纵向范围。
    ctx.setTransform = (a, b, c, d, e, f) => {
      y = f
      scale = d
    }
    ctx.translate = (x, dy) => {
      y += dy * scale
    }
    ctx.scale = (x, sy) => {
      scale *= sy
    }
    ctx.drawImage = (img, ...args) => {
      if (bounds) return
      const [, top, , height] = args.slice(-4)
      bounds = [y + top * scale, y + (top + height) * scale]
    }
    engine.render()
    assert.ok(bounds[0] <= -10 * dpr)
    assert.ok(bounds[1] >= canvas.height + 10 * dpr)
    engine.stop()
  }
})

test('试枪场覆盖十二把原型枪、进化枪、精英怪和技能联动', () => {
  assert.equal(catalog.weapons.length, 12)
  assert.equal(catalog.supers.length, 12)
  for (let i = 0; i < 12; i++)
    for (const previewEvo of [false, true]) {
      const sounds = []
      const { engine: g } = fixture({
        hero: i % 4,
        lab: true,
        targetID: i,
        labGun: i,
        previewEvo,
        previewLink: i,
        sfx: (key) => sounds.push(key)
      })
      const s = advance(g, 125, 26)
      assert.equal(s.evolved, previewEvo)
      assert.ok(sounds.includes('gun' + i))
      assert.ok(s.kills > 0)
      g.stop()
    }
})

test('双控训练支持全部套餐、技能接力、双方确认合体和换位', () => {
  for (const [gun, other, skill, mateSkill] of catalog.plans) {
    const { engine: g } = fixture({
      duo: true,
      trialDuo: true,
      together: true,
      kit: { gun, skill },
      mateKit: { gun: other, skill: mateSkill }
    })
    g.enter()
    g.move(1, 0)
    g.moveMate(0, -1)
    advance(g, 14)
    g.move(0, 0)
    g.moveMate()
    g.power()
    assert.ok(g.mateCast())
    assert.ok(g.stats().bothCasts > 0)
    assert.ok(g.ultimate())
    assert.ok(g.ultimate(true))
    assert.equal(g.stats().activeUlt, catalog.skillStyle(skill, mateSkill))
    const s = advance(g, 250, 29)
    assert.equal(s.bothUlts, 1)
    assert.ok(s.kills > 0)
    g.switchLine()
    g.setDuo(other, mateSkill, false)
    assert.equal(g.stats().together, false)
    g.stop()
  }
})

test('联机分头走位时 2P 始终在自己的视区内，过场、队长视角和雷达保持一致', () => {
  const { engine, canvas, createCanvas } = fixture({
    duo: true,
    together: true,
    allyHero: 0,
    syncSeed: 4,
    questSeed: 4,
    settings: { shake: false }
  })
  const ctx = canvas.getContext('2d'),
    radar = createCanvas(180, 180)
  // 记录场景首个世界坐标变换，换算成画布逻辑像素。
  function view(seat) {
    const transforms = []
    ctx.translate = ctx.scale = (x, y) => {
      if (transforms.length < 3) transforms.push([x, y])
    }
    engine.render(seat)
    const [[x, y], [scale], [dx, dy]] = transforms
    const { friendX, friendY } = engine.stats()
    return [x + scale * (friendX + dx), y + scale * (friendY + dy)]
  }
  function viewport() {
    let rect
    radar.getContext('2d').strokeRect = (...args) => (rect = args)
    engine.drawMap(radar)
    return rect
  }
  engine.incursion()
  assert.equal(engine.stats().raid.mode, 'intro')
  assert.deepEqual(view(1), view(0))
  engine.raidSkip()
  engine.move(-1, 0)
  engine.moveMate(1, 0)
  for (let i = 0; i < 12; i++) {
    advance(engine, 10)
    const host = view(0),
      map = viewport(),
      [x, y] = view(1)
    assert.ok(x > 60 && x < 330 && y > 240 && y < 510, '2P 屏幕位置 ' + [x, y])
    assert.deepEqual(viewport(), map)
    assert.deepEqual(view(), host)
  }
  assert.ok(view(0)[0] > 390, '队员已走出队长视野')
  engine.stop()
})

test('密集联射限制同屏数字，首领战隐藏电台地名，保留暴击和受伤提示', () => {
  const { engine, canvas } = fixture({
    duo: true,
    together: true,
    kit: { gun: 7, skill: 0, density: 2 },
    mateKit: { gun: 6, skill: 3 },
    syncSeed: 4,
    questSeed: 4
  })
  let count = 0,
    critical = false,
    hurt = false,
    raid = false
  const stations = engine.stats().stations.map((m) => m.title)
  canvas.getContext('2d').strokeText = (value) => {
    if (/^\d+!?$/.test(value)) count++
    if (/^\d+!$/.test(value)) critical = true
    if (/^-\d+$/.test(value)) hurt = true
    if (raid) assert.ok(!stations.includes(value), value)
  }
  engine.select(0)
  for (let i = 0; i < 600; i++) {
    if (i % 110 === 0) {
      engine.ultimate()
      engine.ultimate(true)
    }
    if (i % 45 === 0 || i === 11) {
      engine.power()
      engine.mateCast()
    }
    engine.step(dt)
    const s = engine.stats()
    if (s.raid?.mode) engine.raidSkip()
    if (i % 4 !== 1) continue
    count = 0
    raid = !!s.raid
    engine.render()
    assert.ok(count <= (raid ? 3 : 4), '同屏伤害数字 ' + count)
  }
  assert.ok(raid, '未触发电台首领战')
  assert.ok(critical, '未显示暴击数字')
  assert.ok(hurt, '未显示受伤提示')
  engine.stop()
})

test('三选一可暂缓和重抽，已触发的组合能进化武器', () => {
  const { engine: g } = fixture({ kit: { gun: 6, skill: 0, density: 0 } })
  assert.equal(advance(g, 10).elapsed, 0)
  g.enter()
  assert.ok(g.claim())
  const hand = g.roll()
  assert.deepEqual(hand, ['arc', 'fire', 'drone'])
  g.deferClaim()
  assert.ok(g.claim())
  assert.deepEqual(g.roll(), hand)
  assert.equal(advance(g, 10).elapsed, 0)
  assert.ok(g.upgrade('arc'))
  function nextHand() {
    for (let i = 0; i < 30 && !g.stats().available; i++) advance(g, 20)
    assert.ok(g.claim())
  }
  nextHand()
  assert.ok(g.roll().includes('power'))
  assert.ok(g.upgrade('power'))
  assert.equal(g.stats().gems, 1)
  nextHand()
  assert.ok(g.roll().includes('evo6'))
  assert.ok(g.upgrade('evo6'))
  assert.equal(g.stats().gems, 0)
  assert.ok(g.stats().evolved)
  assert.ok(g.stats().built.length === 3)
  g.stop()
  const { engine: h } = fixture()
  h.claim()
  const before = h.roll(),
    after = h.roll(true)
  assert.ok(!before.some((k) => after.includes(k)))
  assert.deepEqual(h.roll(true), after)
  assert.equal(h.stats().reroll, false)
  h.stop()
})

test('从搜屋到保卫空投和寻宝的路线能完整闭环，奖励只结算一次', () => {
  const { engine: g } = fixture({ hero: 2, kit: { gun: 2, skill: 5, density: 0 } })
  function walkTo(id) {
    assert.ok(g.pathTo(id))
    for (let i = 0; i < 1800; i++) {
      g.step(dt)
      if (!(i % 20)) {
        const s = g.stats()
        if (s.atlas.waiting) return g.acceptArrival()
        if (s.energy >= 100) g.power()
      }
    }
    assert.fail('未抵达 ' + id)
  }
  assert.equal(g.openCache(), false)
  assert.equal(g.pathTo(8), false)
  const first = walkTo(0)
  assert.equal(g.scavenge(first, 3), false)
  assert.ok(g.scavenge(first, 1))
  assert.ok(g.scavenge(first, 0))
  assert.ok(g.scavenge(0, 3))
  assert.ok(g.takeFind(first, -1))
  assert.equal(g.takeFind(first, -1), false)
  assert.ok(g.scavenge(0, 2))
  assert.ok(first.complete)
  assert.ok(g.craft(2))
  assert.deepEqual(g.stats().bonusArms, ['evo2'])
  assert.equal(walkTo(4).type, 1)
  assert.ok(g.discover(4, 'hold'))
  assert.ok(g.stats().mission.defense)
  assert.equal(advance(g, 381).mission, null)
  assert.equal(g.acceptArrival().id, 4)
  assert.ok(g.takeFind(4, -1))
  assert.equal(walkTo(8).type, 3)
  assert.ok(g.openCache(8))
  assert.ok(g.takeFind(8, -1))
  assert.equal(g.openCache(8), false)
  assert.equal(g.stats().atlas.chests, 2)
  assert.equal(g.stats().atlas.events, 1)
  g.stop()
})

function mission(questSeed, id = 6, together = true) {
  const { engine: g } = fixture({
    duo: true,
    questSeed,
    together,
    hero: 2,
    allyHero: 3,
    kit: { gun: 2, skill: 5, density: 0 }
  })
  const s0 = g.stats(),
    site = s0.atlas.sites[id]
  assert.ok(g.pathTo(id))
  let m,
    done = false,
    s
  for (let i = 0; i < 1600; i++) {
    if (!(i % 16)) {
      s = g.stats()
      if (s.atlas.waiting) {
        done = true
        break
      }
      if (s.mission) {
        m = s.mission.title
        if (!s.mission.auto0) g.jobControl(0)
        if (!s.mission.auto1) g.jobControl(1)
        if (!s.mission.progress) g.render()
      }
      if (together && s.atlas.route) g.moveMate(s.playerX - s.friendX, s.playerY - s.friendY)
      g.power()
    }
    g.step(dt)
  }
  assert.ok(done, '未完成协作 ' + site.kind)
  {
    const item = g.acceptArrival()
    assert.equal(item, site)
    assert.ok(g.takeFind(item.id, -1))
  }
  g.stop()
  assert.equal(s.atlas.jobs, 1)
  return m
}
test('三种野外任务在 AI 搭档和双人辅助操作下均可通关', () => {
  for (const controlled of [false, true]) {
    assert.equal(mission(0, 7, controlled), '双人供电')
    assert.equal(mission(1, 6, controlled), '信号校准')
    assert.equal(mission(4, 6, controlled), '双人换位')
  }
})
function autoCampaign(map, duo) {
  const options = {
    duo,
    map,
    hero: 2,
    allyHero: 3,
    kit: { gun: 2, skill: 5, density: 0 },
    mateKit: { gun: 6, skill: 0 }
  }
  const { engine: g, createCanvas } = fixture(options)
  const paper = createCanvas(200, 200)
  const seen = new Set(),
    defeated = new Set()
  g.enter()
  g.auto()
  if (duo) g.incursion()
  let s
  for (let f = 0; f < 60 * 200; f++) {
    if (f % 10 === 0) {
      s = g.stats()
      if (s.status !== 'run') break
      if (s.raid) {
        const r = s.raid
        seen.add(r.id + ':' + r.phase)
        if (r.choice) g.raidTake(r.phase === 1 ? 1 : 5)
        if (!r.mode && r.auto < 0 && f % 180 === 0) g.raidAction()
        if (r.mode === 'death') defeated.add(r.id)
      } else if (g.claim()) {
        const opts = g.roll()
        g.upgrade(opts[0])
      } else if (!s.pilot) g.auto()
      if (!s.raid?.mode) {
        g.power()
        g.mateCast()
        if (!s.confirm) g.ultimate()
      }
      if (f % 110 === 0) {
        g.render()
        g.drawMap(paper)
      }
    }
    g.step(dt)
  }
  s = g.stats()
  g.stop()
  assert.equal(s.status, 'win')
  assert.equal(s.done, 2)
  if (duo) {
    assert.equal(seen.size, 9)
    assert.deepEqual([...defeated], [map, (map + 1) % 3, (map + 2) % 3])
  }
}
test('三张地图能走完电台、防守和撤离，双人模式打完三位首领的九个阶段', () => {
  for (let map = 0; map < 3; map++) autoCampaign(map, true)
  autoCampaign(0, false)
})
function compareTimeline(options, ticks = 900) {
  const { engine: a, createCanvas } = fixture({
    ...options,
    settings: { numbers: true, shake: true },
    dpr: 2
  })
  const { engine: b } = fixture({ ...options, settings: { numbers: false, shake: false }, dpr: 1 })
  const radar = createCanvas(150, 150)

  for (const game of [a, b]) {
    game.enter()
    if (!options.lab && !options.trialDuo) {
      game.claim()
      game.roll()
      game.deferClaim()
      game.claim()
      game.roll(true)
      game.upgrade(game.stats().offers[0])
    }
  }

  for (let frame = 0; frame < ticks; frame++) {
    for (const game of [a, b]) {
      if (frame % 77 === 10) {
        game.move(Math.sin(frame) * 0.6, Math.cos(frame) * 0.8)
        game.moveMate(Math.cos(frame) * 0.4, Math.sin(frame) * 0.9)
      }
      if (frame % 139 === 8) game.power()
      if (frame % 139 === 16 && options.duo) game.mateCast()
      if (frame % 107 === 21 && options.duo) {
        game.ultimate()
        game.ultimate(true)
      }
      if (frame % 54 === 43) game.dash()
      if (frame === 278 && options.duo && !options.trialDuo && !options.lab) game.incursion()
      if (frame % 60 === 25) {
        const s = game.stats()
        if (s.raid?.choice) {
          game.raidTake((s.raid.phase - 1) * 3 + 1)
        }
        if (s.canClaim && game.claim()) {
          game.roll()
          game.upgrade(game.stats().offers[0])
        }
      }
      game.step(dt)
    }
    if (frame % 2 === 0) a.render()
    if (frame % 9 === 0) a.drawMap(radar, frame % 27 === 0)
    if (frame % 31 === 0) b.render(options.together ? 1 : undefined)
    if (frame % 53 === 0) assert.deepEqual(a.stats(), b.stats(), 'frame ' + frame)
  }
  assert.deepEqual(a.stats(), b.stats())
  const s = a.stats()
  a.stop()
  b.stop()
  return s
}
test('相同种子和固定步长下，双控两端不同画质、渲染与地图刷新频率保持状态一致', () => {
  const s = compareTimeline({ duo: true, together: true }, 1200)
  assert.ok(s.kills > 0)
  assert.ok(s.raid || s.raidLast)
  const t = compareTimeline({ duo: false }, 840)
  assert.ok(t.built.length > 1)
})
