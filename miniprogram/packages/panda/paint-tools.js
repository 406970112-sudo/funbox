'use strict'

// 画面的设计尺寸为 390 × 790，移动逻辑采用 216 宽的坐标系。
const width = 390,
  stageHeight = 790,
  ratio = width / 216,
  topY = -9
const floorY = Math.floor(645 / ratio + topY)
const poles = [40, 108, 176],
  tau = 2 * Math.PI,
  clamp = (a, x, b) => Math.max(a, Math.min(b, x))
// 同一根竹子有左右两条路线。碰撞、落点和爪子抓握都以竹竿中心为参照。
const pole = (lane) => poles[Math.floor(lane / 2)]
const side = (lane) => lane % 2 === 0 ? -1 : 1
const bugX = (lane) => pole(lane) + 11 * side(lane)
const anchorX = (lane) => pole(lane) * ratio + side(lane) * 32.2
function seed(n) {
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}
function twinkle(c, x, y, r, color) {
  c.save()
  c.translate(x, y)
  c.scale(r, r)
  c.fillStyle = color
  c.beginPath()
  for (let i = 0; i < 4; i++) {
    c.moveTo(0, -1)
    c.quadraticCurveTo(0.06, -0.08, 1, 0)
    c.lineTo(0, 0)
    c.closePath()
    c.rotate(Math.PI / 2)
  }
  c.fill()
  c.restore()
}
const saturate = (n) => clamp(0, n, 1),
  mix = (a, b, p) => a + (b - a) * p
const sweep = (n) => {
  n = saturate(n)
  return n * n * (3 - 2 * n)
}
const span = (x, start, end) => sweep((x - start) / (end - start))

// 仅绘制整圈椭圆。旧版 Canvas 通过变换一个圆来补足 ellipse。
function ellipse(c, x, y, a, b, tilt, start, end, reverse = false) {
  if (a <= 0 || b <= 0) return
  if (typeof c.ellipse === 'function') {
    c.ellipse(x, y, a, b, tilt, start, end, reverse)
    return
  }
  c.save()
  c.translate(x, y)
  if (tilt) c.rotate(tilt)
  c.scale(a, b)
  c.arc(0, 0, 1, start, end, reverse)
  c.restore()
}

const brushes = new WeakMap()
function linear(c, x, y, X, Y, stops) {
  if (!c.createLinearGradient) return stops[Math.floor(stops.length / 2)][1]
  const g = c.createLinearGradient(x, y, X, Y)
  for (const [offset, tone] of stops) g.addColorStop(offset, tone)
  return g
}
function clayPainter(c) {
  if (brushes.has(c)) return brushes.get(c)
  function color(g, tones) {
    tones.forEach((tone, i) => g.addColorStop(i / (tones.length - 1), tone))
    return g
  }
  const wash = (x, y, X, Y, ...tones) =>
    c.createLinearGradient ? color(c.createLinearGradient(x, y, X, Y), tones) : tones[Math.floor(tones.length / 2)]
  const bloom = (x, y, r, ...tones) =>
    c.createRadialGradient
      ? color(c.createRadialGradient(x, y, 0, x, y, r), tones)
      : wash(x, y - r, x, y + r, ...tones)
  function path(trace, fill, edge, w = 0.4) {
    c.beginPath()
    trace(c)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (edge) {
      c.strokeStyle = edge
      c.lineWidth = w
      c.lineCap = 'round'
      c.lineJoin = 'round'
      c.stroke()
    }
  }
  function oval(x, y, a, b, fill, tilt = 0) {
    c.beginPath()
    ellipse(c, x, y, a, b, tilt, 0, Math.PI * 2)
    c.fillStyle = fill
    c.fill()
  }
  function globe(x, y, a, b, tones, tilt = 0) {
    c.save()
    c.translate(x, y)
    c.rotate(tilt)
    c.scale(a, b)
    oval(0, 0, 1, 1, bloom(-0.34, -0.49, 1.61, ...tones))
    c.restore()
  }
  function shade(x, y, a, b, alpha = 0.3, tilt = 0) {
    c.save()
    c.translate(x, y)
    c.rotate(tilt)
    c.scale(a, b)
    oval(
      0,
      0,
      1,
      1,
      bloom(0, 0, 1, 'rgba(31,41,59,' + alpha + ')', 'rgba(31,41,59,' + alpha * 0.68 + ')', 'rgba(31,41,59,0)')
    )
    c.restore()
  }
  const brush = { wash, bloom, path, oval, globe, shade }
  brushes.set(c, brush)
  return brush
}
module.exports = {
  width,
  stageHeight,
  ratio,
  topY,
  floorY,
  poles,
  pole,
  side,
  bugX,
  anchorX,
  tau,
  clamp,
  seed,
  twinkle,
  saturate,
  mix,
  sweep,
  span,
  ellipse,
  linear,
  clayPainter,
}
