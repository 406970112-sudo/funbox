const { clayPainter } = require('./paint-tools')

// 画布与原生点击区域共用这组尺寸。微信胶囊和底部安全区按实际窗口计算。
function layout(info, capsule) {
  const { windowWidth: w, windowHeight, statusBarHeight = 20, safeArea, screenHeight } = info
  // 从普通导航页切入时，窗口高度偶尔仍扣除了上一页的状态栏和 44px 导航栏。
  const staleHeight =
    (!info.screenWidth || info.screenWidth === w) &&
    safeArea?.bottom > windowHeight &&
    Math.abs(screenHeight - windowHeight - info.statusBarHeight - 44) <= 1
  const h = staleHeight ? screenHeight : windowHeight
  const width = Math.min(w, Math.round(h * 0.61), 520)
  const zoom = width / 390
  const left = (w - width) / 2
  const nav = capsule?.height ? capsule.top + capsule.height / 2 : statusBarHeight + 22
  const hud = nav + 22 + Math.max(6, 10 * zoom)
  const bottom = Math.max(19 * zoom, Math.min(48, (screenHeight || h) - (safeArea?.bottom || h)) + 4)
  // 短屏也给 HUD 与最高攀爬点之间留出头部空间。
  const top = Math.max(0, Math.ceil((hud + 99 * zoom - 0.243 * h) / 0.757))
  return {
    width,
    height: h - top,
    left,
    zoom,
    top,
    nav,
    hud,
    bottom,
    padX: left + 17 * zoom,
    padY: h - bottom - 96 * zoom,
    ratio: Math.min(2, info.pixelRatio || 1),
  }
}

function body(p) {
  p.moveTo(2, 47)
  p.bezierCurveTo(2, 29, 14, 18, 32, 18)
  p.lineTo(45, 18)
  p.bezierCurveTo(59, 18, 58, 2, 76, 2)
  p.lineTo(104, 2)
  p.bezierCurveTo(122, 2, 121, 18, 135, 18)
  p.lineTo(148, 18)
  p.bezierCurveTo(166, 18, 178, 29, 178, 47)
  p.bezierCurveTo(178, 65, 166, 76, 148, 76)
  p.lineTo(135, 76)
  p.bezierCurveTo(121, 76, 122, 92, 104, 92)
  p.lineTo(76, 92)
  p.bezierCurveTo(58, 92, 59, 76, 45, 76)
  p.lineTo(32, 76)
  p.bezierCurveTo(14, 76, 2, 65, 2, 47)
  p.closePath()
}
function arrow(p) {
  p.moveTo(15.7, 4.5)
  p.quadraticCurveTo(17.7, 2.8, 19.4, 4.5)
  p.quadraticCurveTo(21, 6.2, 19.6, 8)
  p.lineTo(16.1, 12)
  p.lineTo(24.1, 12)
  p.quadraticCurveTo(27, 12, 27, 15)
  p.quadraticCurveTo(27, 18, 24.1, 18)
  p.lineTo(16.1, 18)
  p.lineTo(19.6, 22)
  p.quadraticCurveTo(21, 23.8, 19.4, 25.5)
  p.quadraticCurveTo(17.7, 27.2, 15.7, 25.5)
  p.lineTo(5.3, 17.5)
  p.quadraticCurveTo(2.7, 15, 5.3, 12.5)
  p.closePath()
}

const positions = [
  ['left', 30, 47, 0],
  ['up', 90, 21, 1],
  ['down', 90, 73, -1],
  ['right', 150, 47, 2],
]
function rocker(c, pressed) {
  const { path, oval, wash, bloom } = clayPainter(c)
  c.save()
  c.scale(185 / 180, 1)
  c.save()
  c.translate(0, 4)
  c.shadowColor = 'rgba(9,46,73,.36)'
  c.shadowOffsetY = 6
  c.shadowBlur = 11
  path(body, wash(90, 0, 90, 96, '#e2f3ff', '#a9c1e7'), '#aec5ed', 1.05)
  c.restore()
  path(body, wash(54, 1, 72, 94, '#fff', '#fbfdff', '#e4efff'), 'white', 1.8)
  path(
    (p) => {
      for (const y of [25, 69]) {
        const dy = y < 47 ? -6 : 6
        p.moveTo(52, y)
        p.lineTo(73, 47 + dy)
        p.quadraticCurveTo(81, 47, 89, 47)
        p.lineTo(91, 47)
        p.quadraticCurveTo(99, 47, 107, 47 + dy)
        p.lineTo(128, y)
      }
    },
    null,
    '#d0dff6',
    1.35,
  )
  oval(90, 47, 9.6, 9.6, 'white')
  oval(90, 47.3, 3.3, 3.3, '#b5c9ed')
  for (const [name, x, y, d] of positions) {
    const active = pressed.includes(name)
    c.save()
    c.translate(x, y)
    if (active) {
      oval(0, 0, 30, 22, bloom(0, 0, 26, '#98bdff', 'rgba(185,210,255,0)'))
      c.translate(0, 2)
    }
    const color = active ? '#153fc7' : wash(0, -11, 6, 11, '#589aff', '#204ff4')
    c.rotate((d * Math.PI) / 2)
    const s = active ? 0.8 : 0.89
    c.scale(s, s)
    c.translate(-15, -15)
    path(arrow, color)
    c.restore()
  }
  c.restore()
}

// 从顶点顺时针沿胶囊边缘绘制连击剩余时间。无须每帧 setData。
function streak(c, progress) {
  const r = 35,
    a = 40,
    arc = Math.PI * r
  let left = (4 * a + 2 * arc) * progress
  const take = (length) => {
    const d = Math.max(0, Math.min(length, left))
    left -= d
    return d
  }
  c.beginPath()
  c.moveTo(0, -r)
  c.lineTo(take(a), -r)
  if (left > 0) c.arc(a, 0, r, -Math.PI / 2, -Math.PI / 2 + take(arc) / r)
  if (left > 0) c.lineTo(a - take(2 * a), r)
  if (left > 0) c.arc(-a, 0, r, Math.PI / 2, Math.PI / 2 + take(arc) / r)
  if (left > 0) c.lineTo(-a + take(a), -r)
  c.lineCap = 'round'
  c.lineWidth = 4
  c.strokeStyle = clayPainter(c).wash(-65, -32, 65, 30, '#fff3a0', '#ffcd37', '#ff993b')
  c.shadowColor = '#ffb20c'
  c.shadowBlur = 5
  c.stroke()
}
function drawControls(canvas, geo, engine) {
  const c = canvas.getContext('2d')
  c.save()
  c.scale(canvas.width / 390, (canvas.height / geo.height) * geo.zoom)
  c.translate(17, (geo.height - geo.bottom) / geo.zoom - 96)
  rocker(c, engine.pressed)
  const { age, expire } = engine.game
  if (expire > age) {
    c.translate(284, 50)
    streak(c, (expire - age) / 3.1)
  }
  c.restore()
}
module.exports = { layout, drawControls }
