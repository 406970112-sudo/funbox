const test = require('node:test')
const assert = require('node:assert/strict')
const { canvasFactory } = require('./helpers/zombie-canvas.cjs')
const { createEngine } = require('../packages/panda/engine')
const { createPainter, drawBug, drawClock, drawPanda, drawPrize, drawWordmark } = require('../packages/panda/paint')

function scene(width = 1170, height = 2370) {
  const { createCanvas, surfaces } = canvasFactory()
  const canvas = createCanvas(width, height)
  const native = {
    createOffscreenCanvas({ type, width, height }) {
      if (type !== '2d') throw new Error('需要离屏 2D 上下文')
      return createCanvas(width, height)
    },
  }
  const engine = createEngine()
  const painter = createPainter(canvas, engine, { native })
  return { canvas, ctx: canvas.getContext('2d'), engine, painter, surfaces }
}

test('首帧同步绘制，标题和竹林按需缓存，返回大厅不新增整屏画布', () => {
  const { canvas, ctx, engine, painter, surfaces } = scene()
  assert.equal(surfaces.length, 1)
  painter.paint()
  const home = ctx.frames
  assert.ok(home > 0)
  const cached = surfaces.slice(1)
  assert.ok(cached.length > 0)
  assert.ok(cached.reduce((n, s) => n + s.width * s.height * 4, 0) < 16 * 1024 * 1024)
  engine.greet()
  engine.advance(0.1)
  painter.paint()
  engine.start()
  for (let i = 0; i < 6; i++) {
    engine.advance(0.1)
    painter.paint()
  }
  const playing = ctx.frames
  assert.ok(playing > home)
  engine.fresh()
  painter.paint()
  assert.equal(ctx.frames, playing + home)
  assert.equal(surfaces.length, cached.length + 1)
  assert.ok(surfaces.every(s => s.depth === 0))
  painter.destroy()
  painter.destroy()
  assert.ok(cached.every(s => s.width === 1 && s.height === 1))
  assert.equal(canvas.width, 1170)
  painter.paint()
  assert.equal(ctx.frames, playing + home)
})

test('早期 2D 上下文没有新图元和离屏能力时，也能直接绘制游戏与玩法图标', () => {
  const { createCanvas } = canvasFactory()
  const canvas = createCanvas(320, 548)
  const ctx = canvas.getContext('2d')
  delete ctx.createRadialGradient
  delete ctx.createLinearGradient
  delete ctx.transform
  delete ctx.setTransform
  let arcs = 0
  const arc = ctx.arc
  ctx.arc = (...args) => {
    arcs++
    arc(...args)
  }
  const engine = createEngine({ reducedMotion: true })
  const painter = createPainter(canvas, engine)
  painter.paint()
  const first = arcs
  assert.ok(first > 0)
  engine.start()
  engine.move('hit')
  engine.advance(0.07)
  painter.paint()
  assert.ok(arcs > first)
  assert.equal(ctx.frames, 0)
  assert.equal(canvas.depth, 0)
  drawClock(ctx, 12, 12, 0.5)
  drawBug(ctx, 12, 12, 1, 1)
  drawPanda(ctx, 38, 23, -1, 1, 'jump')
  drawPrize(ctx)
  drawWordmark(ctx)
  assert.equal(canvas.depth, 0)
  painter.destroy()
})

test('设备不支持混合画布时同帧切回直绘，释放错误缓存且不重复尝试', () => {
  const { ctx, painter, surfaces } = scene(640, 1460)
  let attempts = 0, fills = 0
  ctx.drawImage = () => {
    attempts++
    throw new Error('drawImage unavailable')
  }
  ctx.fillRect = () => { fills++ }
  painter.paint()
  assert.equal(attempts, 1)
  assert.ok(fills > 0)
  painter.paint()
  assert.equal(attempts, 1)
  assert.equal(surfaces[1].width, 1)
  assert.ok(surfaces.every(s => s.depth === 0))
  painter.destroy()
})

test('长短屏换竹、攀爬、坐击、反弹和飞虫特效不写回引擎，裁切和变换均有效', () => {
  const { canvas, ctx, engine, painter, surfaces } = scene(640, 1056)
  const labels = new Set(), poses = new Set()
  ctx.fillText = (value) => labels.add(value)
  engine.start()
  for (const key of ['hit', 'up', 'left', 'right', 'down']) {
    if (key === 'up') canvas.height = 1450
    engine.move(key)
    for (let i = 0; i < 12; i++) {
      engine.advance(0.05)
      poses.add(engine.game.motion?.pose)
      const before = JSON.stringify(engine.game)
      painter.paint()
      assert.equal(JSON.stringify(engine.game), before)
      assert.ok(surfaces.every(s => s.depth === 0))
    }
  }
  assert.ok(labels.has('+10'))
  assert.ok(['slide', 'recoil', 'jump', 'climb'].every(pose => poses.has(pose)))
  // 旧尺寸的缓存已释放，新尺寸仍走带源矩形的离屏裁切。
  assert.equal(surfaces[1].width, 1)
  assert.ok(surfaces.at(-1).width > 1)
  painter.destroy()
})
