'use strict'

const { tau, clamp, saturate, sweep, ellipse, clayPainter, twinkle, floorY } = require('./paint-tools')
const { blade } = require('./paint-forest')
const { drawBug } = require('./paint-actors')

function five(c, x, y, r, angle = 0, gold = true) {
  const { wash, path } = clayPainter(c)
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(r / 10, r / 10)
  path(
    (p) => {
      p.moveTo(-1.65, -8.1)
      p.quadraticCurveTo(0, -11.5, 1.65, -8.1)
      p.lineTo(3.56, -4.4)
      p.lineTo(7.96, -3.8)
      p.quadraticCurveTo(11, -3.5, 8.6, -1)
      p.lineTo(5.45, 2.1)
      p.lineTo(6.2, 6.5)
      p.quadraticCurveTo(6.7, 9.5, 3.8, 8.1)
      p.lineTo(0, 6.2)
      p.lineTo(-3.8, 8.1)
      p.quadraticCurveTo(-6.7, 9.5, -6.2, 6.5)
      p.lineTo(-5.45, 2.1)
      p.lineTo(-8.6, -1)
      p.quadraticCurveTo(-11, -3.5, -7.96, -3.8)
      p.lineTo(-3.56, -4.4)
      p.closePath()
    },
    gold ? wash(0, -9, 1, 9, '#fff69e', '#ffe33f', '#ff9126') : '#fffdf2',
    gold ? '#fff7d4' : '#fff',
    1.1
  )
  path(
    (p) => {
      p.moveTo(-6, -2)
      p.lineTo(-2, -2.7)
      p.lineTo(-0.5, -6.5)
    },
    null,
    '#fffde7',
    1.35
  )
  c.restore()
}
function slipstream(c, x, y, phase) {
  const { wash, path, oval } = clayPainter(c)
  c.save()
  c.translate(x, y)
  c.globalAlpha = saturate(phase * 5)
  c.scale(1, 0.42 + 0.91 * phase)
  for (const side of [-1, 1]) {
    c.save()
    c.scale(side, 1)
    path(
      (p) => {
        p.moveTo(10, 18)
        p.quadraticCurveTo(30, 7, 31, -50)
        p.quadraticCurveTo(33, -14, 22, -8)
        p.lineTo(29, -14)
        p.quadraticCurveTo(26, 13, 10, 18)
      },
      wash(0, -43, 0, 18, 'rgba(255,255,255,0)', 'rgba(190,255,255,0.56471)', '#fffccc')
    )
    path(
      (p) => {
        p.moveTo(20, 1)
        p.quadraticCurveTo(30, -24, 23, -64)
        p.quadraticCurveTo(35, -30, 20, 1)
      },
      wash(0, -64, 0, 1, 'rgba(189,252,255,0)', 'rgba(190,255,255,0.81176)', '#ffef85')
    )
    path((p) => {
      p.moveTo(18, 9)
      p.quadraticCurveTo(29, -5, 29, -24)
      p.quadraticCurveTo(32, -6, 18, 9)
    }, 'rgba(255,255,255,0.87059)')
    c.restore()
  }
  path(
    (p) => {
      p.moveTo(-17, 8)
      p.quadraticCurveTo(-16, -21, -23, -72)
      p.quadraticCurveTo(-16, -56, -11, -48)
      p.lineTo(-6, -85)
      p.lineTo(0, -67)
      p.lineTo(7, -92)
      p.lineTo(13, -56)
      p.lineTo(22, -76)
      p.quadraticCurveTo(15, -24, 17, 8)
      p.quadraticCurveTo(0, 31, -17, 8)
    },
    wash(0, -84, 0, 15, 'rgba(238,255,255,0)', 'rgba(255,254,241,0.45882)', 'rgba(211,255,254,0.93725)', '#fffce2')
  )
  for (const s of [-1, 1]) {
    c.save()
    c.scale(s, 1)
    path(
      (p) => {
        p.moveTo(11, 14)
        p.quadraticCurveTo(23, -9, 16, -64)
        p.quadraticCurveTo(26, -4, 11, 14)
      },
      wash(0, -61, 0, 12, 'rgba(255,254,236,0)', '#fffce7', '#fff17f')
    )
    for (let i = 0; i < 4; i++) {
      const h = (i * 17 + phase * 66 + s * 9 + 69) % 53
      const left = 18 + i * 2.7,
        top = h - 66
      c.save()
      c.translate(left, top)
      c.scale(0.53 + 1.05 * (i % 2), 1.35 - i * 0.17)
      path(
        (p) => {
          p.moveTo(0, -8)
          p.quadraticCurveTo(2.6, 18, 0, 18)
          p.quadraticCurveTo(-2.6, 18, 0, -8)
        },
        wash(0, -7, 0, 18, 'rgba(255,254,248,0)', 'rgba(255,255,255,0.87059)', '#ffffe9')
      )
      c.restore()
    }
    c.restore()
  }
  oval(0, 17, 16, 3.8, 'rgba(255,248,183,0.91765)')
  c.restore()
}
function brush(c, x, y, heading, u, amount) {
  const { path: P, wash: L, oval: O } = clayPainter(c)
  c.save()
  c.translate(x, y)
  c.scale(heading, 1)
  c.globalAlpha *= amount
  const glow = L(
    0,
    -83,
    0,
    23,
    'rgba(225,255,241,0)',
    'rgba(251,255,213,0.36863)',
    'rgba(255,255,201,0.92549)',
    'rgba(255,255,219,0)'
  )
  P((p) => {
    p.moveTo(-9, -93)
    p.quadraticCurveTo(-5, -44, -8, 12)
    p.lineTo(-4, 22)
    p.quadraticCurveTo(-1, -45, -9, -93)
  }, glow)
  P((p) => {
    p.moveTo(9, -58)
    p.quadraticCurveTo(12, -23, 6, 6)
    p.lineTo(4, 16)
    p.quadraticCurveTo(7, -17, 9, -58)
  }, glow)
  for (let j = 0; j < 11; j++) {
    const q = (u * 2.39 + j * 0.381966) % 1,
      a = 1 - q
    const x0 = (j % 3 === 0 ? -5 : 4) + (j % 3 === 0 ? -1 : 1) * q * (6 + (j % 4) * 4)
    const y0 = (j % 2 ? -1 : 38) - q * (25 + 12 * (j % 4))
    c.save()
    c.translate(x0, y0)
    c.rotate(0.14 + (j % 4) * 0.083)
    c.globalAlpha *= Math.sin(Math.PI * q)
    if (j % 3 === 0) twinkle(c, 0, 0, 1.1 + 2.3 * a, '#fff9af')
    else {
      O(0, 0, 1.18, 1.8 + (j % 3) * a * 3, '#ffea76')
      O(0.18, 0.7, 0.77, 1.5 + (j % 3) * a * 1.8, '#fffff4')
    }
    c.restore()
  }
  c.restore()
}

function badge(c) {
  // 分数标签两端为半圆，直接用 arc 兼容缺少 roundRect 的 2D 上下文。
  c.arc(7.25, 0, 8.95, -Math.PI / 2, Math.PI / 2)
  c.arc(-7.25, 0, 8.95, Math.PI / 2, Math.PI * 1.5)
  c.closePath()
}

function punchMark(c, e) {
  const u = e.age
  if (e.b === null || u > 0.365) return
  const near = e.x < 64 || e.x > 152,
    side = near ? e.s : -e.s
  const y = clamp(94, e.y + (near ? 1 : -11) - 13 * sweep(u / 0.35), floorY - 46)
  const x = clamp(32, e.x + side * (near ? 60 : 49), 184)
  const appear = saturate((u + 0.004) / 0.062),
    fade = sweep((u - 0.187) / 0.132)
  const z = (e.b ? 0.71 : 0.635) * (0.48 + 0.52 * appear + 0.16 * Math.sin(appear * Math.PI)) * (1 - 0.3 * fade)
  c.save()
  c.translate(x, y)
  c.rotate(-0.19 + 0.09 * sweep(u / 0.24))
  c.scale(z, z)
  if (c.transform) c.transform(1, 0, -0.18, 1, 0, 0)
  c.globalAlpha = (1 - fade) * appear
  c.lineJoin = c.lineCap = 'round'
  const { wash, path } = clayPainter(c)
  const boom = (p) => {
    p.moveTo(-32, -12)
    p.lineTo(-33, 11)
    p.moveTo(-32, -12)
    p.lineTo(-21, -12)
    p.lineTo(-22, 9)
    p.lineTo(-32, 10)
    p.moveTo(-5, -20)
    p.quadraticCurveTo(-10, -12, -16, -8)
    p.moveTo(-8, -16)
    p.lineTo(10, -16)
    p.quadraticCurveTo(4, -3, -17, 3)
    p.moveTo(-10, -13)
    p.quadraticCurveTo(-2, -3, 14, 1)
    p.moveTo(-6, 5)
    p.lineTo(3, 10)
    p.moveTo(-10, 14)
    p.lineTo(3, 20)
    p.moveTo(28, -15)
    p.lineTo(24, 4)
    p.moveTo(22, 14)
    p.lineTo(22.2, 14.6)
  }
  c.save()
  c.translate(0.5, 2.25)
  c.strokeStyle = '#72332e'
  c.lineWidth = 12.4
  c.beginPath()
  boom(c)
  c.stroke()
  c.restore()
  for (const [tone, w] of [
    ['#fffdf2', 15.4],
    ['#652724', 11.3],
    [wash(0, -19, 0, 20, '#fffaca', '#ffe569', '#ffba2d', '#ff9c20'), 6.7],
  ]) {
    c.strokeStyle = tone
    c.lineWidth = w
    c.beginPath()
    boom(c)
    c.stroke()
  }
  path(
    (p) => {
      p.moveTo(-48, -19)
      p.lineTo(-41, -12)
      p.moveTo(-52, -5)
      p.lineTo(-43, -4)
      p.moveTo(36, -8)
      p.lineTo(45, -14)
    },
    null,
    '#fff',
    5
  )
  path(
    (p) => {
      p.moveTo(-48, -19)
      p.lineTo(-41, -12)
      p.moveTo(-52, -5)
      p.lineTo(-43, -4)
      p.moveTo(36, -8)
      p.lineTo(45, -14)
    },
    null,
    '#ff9e12',
    2.3
  )
  c.restore()
}
function impactRays(c, e) {
  const u = e.age,
    p = saturate(u / 0.255)
  if (p >= 1 || e.b === null) return
  const { bloom, wash } = clayPainter(c)
  c.save()
  c.translate(e.x, e.y)
  c.globalAlpha = (1 - sweep(p)) * (e.b ? 0.29 : 0.21)
  c.fillStyle = bloom(0, 0, 173, 'rgba(17,68,105,0)', 'rgba(32,70,131,0.53333)', '#103361')
  c.fillRect(-240, -430, 480, 860)
  c.globalAlpha = 0.93 * (1 - sweep((p - 0.16) / 0.84))
  const push = 1 - (1 - p) ** 3
  for (let n = 0; n < 22; n++) {
    const theta = (n * tau) / 22 + 0.058 * Math.cos(n * 6.65 + e.seed)
    if (Math.sin(theta) < -0.83) continue
    const near = 19 + (16 + ((n * 17) % 42)) * push,
      far = near + 15 + ((n * 23) % 43) * (1 - p)
    const w = (n % 3 === 0 ? 2.6 : 1.5) * (1 - p * 0.6)
    c.save()
    c.rotate(theta)
    c.translate(near, 0)
    const len = far - near
    const tint = n % 3 === 0 ? '#fff784' : '#ffffff'
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(0.61 * len, -w)
    c.lineTo(len, 0)
    c.lineTo(0.6 * len, w)
    c.closePath()
    c.fillStyle = wash(0, 0, len, 0, 'rgba(255,255,255,0)', tint, 'rgba(255,255,255,0.38431)')
    c.fill()
    c.restore()
  }
  c.restore()
}
function halo(c, e) {
  if (e.age > 0.38 || e.b === null) return
  impactRays(c, e)
  const { bloom, wash, oval, path } = clayPainter(c),
    u = e.age,
    p = saturate(u / 0.38)
  const force = 1 - Math.pow(1 - p, 4),
    gold = e.b === 1,
    d = gold ? 1.18 : 1.03
  c.save()
  c.translate(e.x, e.y)
  c.scale(d, d)
  c.globalAlpha = 1 - sweep((p - 0.28) / 0.65)
  const r = 26 + force * 42
  oval(
    0,
    0,
    r,
    r,
    bloom(
      0,
      0,
      r,
      '#ffffeb',
      'rgba(255,247,168,0.93725)',
      gold ? 'rgba(255,171,17,0.52157)' : 'rgba(255,233,83,0.41176)',
      'rgba(255,220,71,0)'
    )
  )
  c.save()
  c.rotate(-e.s * 0.081)
  c.scale(1, 0.715)
  c.rotate(0.24)
  c.beginPath()
  for (let i = 0; i < 24; i++) {
    const ang = (i * tau) / 24,
      rad = i % 2 ? 10 + force * 10 : 22 + force * (12 + ((i * 13) % 31))
    const x = Math.cos(ang) * rad,
      y = Math.sin(ang) * rad
    if (!i) c.moveTo(x, y)
    else c.lineTo(x, y)
  }
  c.closePath()
  c.fillStyle = bloom(0, 0, 55, '#fffef9', '#fffdd7', '#ffd637', '#ffac1e', '#ff7845')
  c.lineJoin = 'round'
  c.strokeStyle = '#fffbe8'
  c.lineWidth = 3.1 * (1 - p)
  c.stroke()
  c.fill()
  c.restore()
  c.save()
  c.rotate(-0.14 * e.s)
  c.scale(0.43 + 0.72 * force, 0.5 + 0.59 * force)
  for (const side of [-1, 1]) {
    c.save()
    c.scale(side, 1)
    path(
      (p) => {
        p.moveTo(6, 9)
        p.quadraticCurveTo(48, 12, 57, -7)
        p.quadraticCurveTo(59, 14, 6, 9)
      },
      wash(0, 0, 55, 0, 'rgba(255,255,230,0)', '#ffffff', '#fff5ca')
    )
    path(
      (p) => {
        p.moveTo(14, 12)
        p.quadraticCurveTo(42, 15, 65, -3)
        p.quadraticCurveTo(52, 14, 14, 12)
      },
      wash(15, 0, 60, 0, 'rgba(255,239,169,0)', '#ffc716', '#fff')
    )
    c.restore()
  }
  c.restore()
  for (let i = 0; i < 2; i++) {
    const q = saturate((p - i * 0.16) / (1 - 0.16 * i))
    if (!q) continue
    c.beginPath()
    ellipse(c, 0, 1, 13 + 46 * (1 - (1 - q) ** 2), 4 + q * 12, -e.s * 0.085, 0, tau)
    c.strokeStyle = i ? '#fff8a0' : '#fff'
    c.lineWidth = (i ? 2 : 3.2) * (1 - q)
    c.stroke()
  }
  c.restore()
}
function spray(c, e) {
  const u = e.age
  if (u > 0.69) return
  const { globe, oval, path } = clayPainter(c)
  const gold = e.b === 1,
    win = e.b !== null,
    limit = gold ? 15 : 11
  c.save()
  c.translate(e.x, e.y)
  c.scale(gold ? 1.12 : 1, gold ? 1.12 : 1)
  if (win && u < 0.37) {
    const p = u / 0.37,
      f = 1 - (1 - p) ** 3
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side, 1)
      for (let i = 0; i < 5; i++) {
        const angle = i * 0.46 + side * 0.12 - 0.85
        const out = 13 + (25 + 9 * Math.sin(i * 4 + e.seed)) * f
        const x = Math.cos(angle) * out,
          y = Math.sin(angle) * out * 0.65 + 5
        c.save()
        c.translate(x, y)
        c.rotate(angle)
        c.globalAlpha = (1 - sweep((p - 0.45) / 0.55)) * 0.95
        const size = (4.4 + 1.6 * Math.cos(i * 2)) * Math.sin(Math.PI * (0.16 + 0.84 * p))
        globe(0, 0, size * 1.5, size, ['#fff', '#fffefa', '#fff4c4', 'rgba(255,222,146,0.6)'])
        oval(size * 1.43, 1, size * 0.49, size * 0.46, '#fff9da')
        c.restore()
      }
      c.restore()
    }
  }
  for (let i = 0; i < limit; i++) {
    const v = u / (0.46 + ((i * 7) % 6) * 0.043)
    if (v >= 1) continue
    const a = (i * tau) / limit + e.seed,
      q = 1 - (1 - v) ** 2.65
    const radius = 7 + q * (35 + ((i * 17) % 27)),
      x = Math.cos(a) * radius,
      y = Math.sin(a) * radius * 0.72 + 35 * v * v - 11 * v
    const alpha = 1 - sweep((v - 0.52) / 0.48)
    c.save()
    c.globalAlpha = alpha
    c.translate(x, y)
    if (!win) twinkle(c, 0, 0, 4.3 * (1 - v), i % 2 ? '#fff' : e.num ? '#7ef4df' : '#ff6955')
    else if (i % 4 === 0) five(c, 0, 0, 5.5 * (1 - v * 0.68), a + u * 8)
    else if (i % 4 === 1 && i > 1) blade(c, -2.2, 0, 9.7 - v * 3, 3.8, a + u * 14, 3)
    else if (i % 4 === 2) twinkle(c, 0, 0, 5 * (1 - v * 0.3), '#fff')
    else {
      c.rotate(a)
      c.scale(1 - v * 0.5, 1 - v * 0.6)
      path(
        (p) => {
          p.moveTo(-2, -1)
          p.quadraticCurveTo(12, 0, 13, 0)
          p.quadraticCurveTo(-5, 2, -2, -1)
        },
        i % 3 ? '#fffca3' : '#fff'
      )
    }
    c.restore()
  }
  c.restore()
}
function flyingBug(c, e, t) {
  const u = e.age,
    p = (u - e.hold * 0.77) / e.life
  if (p > 1) return
  const { wash, oval, bloom } = clayPainter(c),
    gold = e.b === 1
  const nudge = gold ? 17 : 12,
    position = (q) => {
      q = saturate(q)
      return [
        e.x + e.s * (e.far * (q + 0.43 * q * (1 - q)) + nudge * (1 - (1 - saturate(q * 7)) ** 2) * (1 - q)),
        e.y + e.height * (5.5 * q * q - 4.68 * q),
      ]
    }
  const [x, y] = position(p),
    speed = saturate(p * 4.4)
  c.save()
  if (p > 0.025) {
    const tail = Math.min(p, 0.245)
    for (let i = -1; i <= 1; i++) {
      c.save()
      c.globalAlpha = (i ? 0.74 : 0.86) * (1 - sweep((p - 0.68) / 0.32))
      const [x0, y0] = position(p - tail)
      const ribbon = wash(
        x0,
        y0,
        x,
        y,
        'rgba(255,244,169,0)',
        i ? 'rgba(255,255,237,0.78824)' : gold ? 'rgba(255,171,0,0.96863)' : 'rgba(255,118,57,0.94118)',
        i ? '#fff' : '#ffffa0'
      )
      c.beginPath()
      for (const side of [1, -1]) {
        for (let n = 0; n <= 14; n++) {
          const f = side === 1 ? n / 14 : 1 - n / 14,
            q = p - tail + f * tail,
            [X, Y] = position(q)
          const a =
              e.s *
              (e.far * (1.43 - 0.86 * q) +
                nudge * (14 * (1 - saturate(q * 7)) * (1 - q) + (1 - saturate(q * 7)) ** 2 - 1)),
            b = e.height * (11 * q - 4.68),
            len = Math.hypot(a, b)
          const off = (i * 9.2 + (i ? 1.22 : 7.6) * f * side) * (0.19 + 0.81 * f)
          c.lineTo(X - (b / len) * off, Y + (a / len) * off)
        }
      }
      c.closePath()
      c.fillStyle = ribbon
      c.fill()
      c.restore()
    }
  }
  c.translate(x, y)
  const grow = sweep((p + 0.016) / 0.145),
    size = 1.19 + 0.72 * grow + 0.27 * Math.sin(Math.PI * speed) - 1.04 * sweep((p - 0.235) / 0.765)
  const flat = 0.45 * (1 - sweep((p + 0.01) / 0.085))
  c.globalAlpha = 1 - sweep((p - 0.82) / 0.18)
  if (p > 0.03) {
    oval(
      0,
      0,
      20,
      20,
      bloom(0, 0, 20, 'rgba(255,254,244,0.8549)', 'rgba(255,250,205,0.41961)', 'rgba(255,253,218,0)')
    )
    c.save()
    c.rotate(e.s * p * 9)
    for (let i = 0; i < 3; i++) {
      c.rotate(tau / 3)
      const r = size * 10.4
      five(c, r, 0, 1.87 * size, -p * 11, i !== 0)
    }
    c.restore()
  }
  c.rotate(e.s * (Math.max(0, p) * 13.45 + speed * 1.95))
  c.scale(size * (1 + flat * 0.44), size * (1 - flat))
  c.save()
  c.globalAlpha *= 0.48
  oval(0, 0.15, 7.2, 8.22, '#ffffed')
  c.restore()
  drawBug(c, 0, 0, t, e.b, true)
  c.restore()
}
function award(c, e, anim) {
  if (!e.num) return
  const u = e.age,
    p = anim ? saturate((u - (e.b === null ? 0.02 : 0.202)) / 0.805) : 0.5
  const follow = e.leave == null ? 0 : saturate((u - e.leave) / 0.175)
  if ((anim && p === 0) || follow === 1) return
  const gold = e.b === 1,
    watch = e.b === null,
    near = e.x < 54 || e.x > 162
  const s = near ? e.s : -e.s
  const x = clamp(20, e.x + s * ((near ? 34 : 24) + 6 * sweep(p * 3)), 196)
  const y = clamp(84, e.y + (watch ? 0 : 32) - (anim ? 18 * (1 - (1 - p) ** 3) + 8 * p : 15), floorY - 15)
  c.save()
  c.translate(x, y)
  c.rotate(-0.083 * s)
  const z = anim ? 0.68 + 0.32 * sweep(p / 0.085) + 0.22 * Math.sin(Math.PI * saturate(p / 0.195)) : 1
  c.scale(z, z)
  c.globalAlpha = anim ? saturate(p * 18) * (1 - sweep((p - 0.68) / 0.32)) : 1
  c.globalAlpha *= 1 - sweep(follow)
  if (anim && follow > 0) c.scale(1 - 0.32 * follow, 1 - 0.32 * follow)
  const { wash } = clayPainter(c)
  const fill = watch ? ['#55e1bb', '#07977c'] : gold ? ['#ffe854', '#ffae15'] : ['#ffffff', '#f9feff']
  const ink = watch ? '#fff' : gold ? '#793606' : '#215ae3'
  c.save()
  c.scale(gold ? 1.08 : 1, 1)
  c.beginPath()
  badge(c)
  c.fillStyle = gold ? '#e8740f' : 'rgba(36,93,157,0.35294)'
  c.fill()
  c.translate(0, -1.1)
  c.beginPath()
  badge(c)
  c.fillStyle = wash(0, -9, 0, 9, ...fill)
  c.fill()
  c.lineWidth = 1.2
  c.strokeStyle = '#fff'
  c.stroke()
  c.restore()
  c.fillStyle = ink
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = '900 italic 11.6px "Avenir Next", Helvetica, sans-serif'
  c.fillText(e.num + (watch ? 's' : ''), 0, -0.23)
  if (!watch) five(c, -13.5 * s, -8, 4.3, anim ? u * 4 : 0, !gold)
  c.restore()
}

function effect(c, e, t, animate) {
  if (animate) {
    halo(c, e)
    spray(c, e)
    if (e.b !== null) flyingBug(c, e, t)
  }
  award(c, e, animate)
  if (animate) punchMark(c, e)
}
module.exports = { slipstream, brush, effect }
