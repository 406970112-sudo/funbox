'use strict'
const { ratio, stageHeight, poles, tau, seed, twinkle, mix, linear, clayPainter } = require('./paint-tools')
function blade(c, x, y, length, width, angle, k = 0) {
  const { path: P, wash: L } = clayPainter(c)
  const pal = [
    ['#237957', '#3fbb70', '#aff16f', '#ddffa0'],
    ['#176f57', '#23a269', '#7cd450', '#cfff6f'],
    ['#147764', '#158568', '#42c882', '#a8e765'],
    ['#368f3a', '#86d244', '#c7f047', '#f6ff99'],
    ['#729c40', '#a5cc43', '#daea57', '#ffffa2'],
  ][k]
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(length / 100, width / 35)
  P(
    (p) => {
      p.moveTo(0, 0)
      p.bezierCurveTo(8, -8, 16, -20, 43, -22)
      p.bezierCurveTo(70, -25, 89, -15, 100, -11)
      p.bezierCurveTo(75, -10, 60, 13, 32, 11)
      p.bezierCurveTo(16, 10, 4, 4, 0, 0)
    },
    L(26, 13, 23, -23, ...pal)
  )
  P(
    (p) => {
      p.moveTo(2, 0)
      p.quadraticCurveTo(26, -11, 64, -12)
      p.quadraticCurveTo(31, -7, 2, 0)
    },
    null,
    'rgba(251,255,185,0.36078)',
    1.8
  )
  P(
    (p) => {
      p.moveTo(15, -10)
      p.quadraticCurveTo(36, -26, 67, -20)
    },
    null,
    'rgba(255,255,206,0.38824)',
    2.4
  )
  c.restore()
}
function branch(c, x, y, s, size, angle, tone = 0) {
  c.save()
  c.translate(x, y)
  c.scale(size * s, size)
  c.rotate(angle)
  const { path: P, wash: L } = clayPainter(c)
  P(
    (p) => {
      p.moveTo(0, 0)
      p.quadraticCurveTo(40, -24, 94, -12)
    },
    null,
    L(0, 0, 94, 0, '#51a956', '#a3cf5a'),
    3.4
  )
  for (const [a, b, d, w, t, k] of [
    [15, -6, 46, 16, -1.14, 0],
    [31, -10, 54, 19, -0.67, 0],
    [41, -12, 56, 16, 1.22, 1],
    [60, -14, 55, 19, -0.47, 3],
    [74, -14, 56, 19, 0.81, 0],
    [89, -13, 62, 17, 0.23, 1],
  ])
    blade(c, a, b, d, w, t, tone || k)
  c.restore()
}
function stalk(c, x, y, theta, rad, shift = 0) {
  const { path: P, wash: L, oval: O } = clayPainter(c),
    rand = seed(66513 + shift * 493)
  c.save()
  c.translate(x, y)
  c.rotate(theta)
  c.scale(rad / 32, rad / 32)
  c.fillStyle = linear(c, -32, 0, 32, 0, [
    [0, '#96dc69'],
    [0.1, '#bdec5c'],
    [0.28, '#d0f378'],
    [0.47, '#a9e342'],
    [0.7, '#7ace39'],
    [0.9, '#40af4b'],
    [1, '#24945a'],
  ])
  c.fillRect(-32, -1330, 64, 2910)
  for (let j = -6; j < 9; j++) {
    c.save()
    c.translate(0, 179 * j + shift)
    c.fillStyle = L(
      0,
      0,
      0,
      179,
      'rgba(18,111,78,0.44706)',
      'rgba(43,123,26,0.03137)',
      'rgba(242,255,65,0.08235)',
      'rgba(239,254,41,0.09412)',
      'rgba(70,155,66,0.19216)'
    )
    c.fillRect(-32, 0, 64, 179)
    for (let i = 0; i < 12; i++) {
      const dx = -27 + 55 * rand(),
        dy = 16 + 135 * rand()
      O(
        dx,
        dy,
        rand() * 1.1 + 0.3,
        rand() * 3 + 0.5,
        i % 2 ? 'rgba(44,143,48,0.13333)' : 'rgba(251,255,186,0.32157)'
      )
    }
    P(
      (p) => {
        p.moveTo(-19, 29)
        p.quadraticCurveTo(-20, 69, -19, 128)
      },
      null,
      L(0, 26, 0, 120, 'rgba(255,255,198,0.51373)', 'rgba(255,255,239,0.03922)'),
      4.3
    )
    P(
      (p) => {
        p.moveTo(-25, 32)
        p.lineTo(-25, 59)
      },
      null,
      'rgba(255,255,185,0.3098)',
      1.45
    )
    P(
      (p) => {
        p.moveTo(13, 21)
        p.quadraticCurveTo(11, 106, 13, 131)
      },
      null,
      'rgba(34,149,58,0.14118)',
      1.7
    )
    P(
      (p) => {
        p.moveTo(-32, 2)
        p.quadraticCurveTo(-2, 10, 32, 2)
        p.lineTo(32, 18)
        p.quadraticCurveTo(2, 20, -32, 19)
        p.closePath()
      },
      L(0, 1, 0, 16, 'rgba(14,105,52,0.66667)', 'rgba(64,134,46,0)')
    )
    P(
      (p) => {
        p.moveTo(-32, -6)
        p.quadraticCurveTo(3, -1, 32, -6)
        p.bezierCurveTo(39, -5, 40, 4, 32, 7)
        p.quadraticCurveTo(2, 13, -32, 7)
        p.bezierCurveTo(-39, 7, -39, -4, -32, -6)
        p.closePath()
      },
      L(-38, 0, 38, 4, '#83c643', '#c6e958', '#8bd258', '#299550', '#1a8554')
    )
    P(
      (p) => {
        p.moveTo(-34, -4)
        p.quadraticCurveTo(2, 1, 34, -4)
      },
      null,
      L(-35, 0, 32, 0, '#f0ff94', '#f5ff92', '#b1f25e', '#69cd5a'),
      5.1
    )
    P(
      (p) => {
        p.moveTo(-22, -2.6)
        p.quadraticCurveTo(-15, -1.3, -7, -1.6)
      },
      null,
      '#fffda3',
      2.5
    )
    c.restore()
  }
  c.restore()
}
function daisy(c, x, y, size, angle, coral = false) {
  const { globe: G, shade: S } = clayPainter(c)
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(size, size * 0.9)
  S(1, 5, 19, 16, 0.26)
  for (let i = 0; i < 5; i++) {
    G(
      Math.sin((tau * i) / 5) * 9,
      -Math.cos((tau * i) / 5) * 9,
      6.3,
      8.4,
      coral ? ['#ffddad', '#ff9274', '#ff6653'] : ['#fff', '#fffcf4', '#e4e5de'],
      (tau * i) / 5
    )
  }
  S(0, 1, 8, 8, 0.12)
  G(0, 0, 6, 6, ['#fffb81', '#ffd22b', '#fa9716'])
  c.restore()
}

// 远景、近景、竹竿分别保留自己的随机种子，分层重绘时叶片位置不变。
function vista(c) {
  const { path: P, wash: L, oval: O } = clayPainter(c),
    rand = seed(94)
  c.fillStyle = linear(c, 0, 0, 0, 553, [
    [0, '#e2f6ff'],
    [0.29, '#a9e0ff'],
    [0.54, '#ccf3ff'],
    [0.76, '#fff8ce'],
    [1, '#91dcd3'],
  ])
  c.fillRect(0, 0, 390, stageHeight)
  O(24, 261, 233, 233, clayPainter(c).bloom(24, 261, 233, 'rgba(255,248,212,0.65882)', 'rgba(255,250,212,0)'))
  for (const [x, w] of [
    [0, 50],
    [76, 19],
    [128, 8],
  ]) {
    P(
      (ctx) => {
        ctx.moveTo(x, 0)
        ctx.lineTo(x + w, 0)
        ctx.lineTo(x + w + 236, 553)
        ctx.lineTo(x - 2 * w + 236, 553)
        ctx.closePath()
      },
      L(0, 0, 210, 489, 'rgba(255,255,255,0)', 'rgba(255,254,221,0.26667)', 'rgba(255,251,228,0)')
    )
  }
  function cloud(x, y, z) {
    c.save()
    c.translate(x, y)
    c.scale(z, z)
    P(
      (p) => {
        p.moveTo(-94, 7)
        p.quadraticCurveTo(-117, 3, -84, -5)
        p.quadraticCurveTo(-86, -29, -58, -25)
        p.bezierCurveTo(-53, -66, 3, -64, 12, -34)
        p.quadraticCurveTo(36, -39, 49, -17)
        p.quadraticCurveTo(77, -21, 81, -3)
        p.lineTo(103, 4)
        p.quadraticCurveTo(112, 10, 92, 11)
        p.lineTo(-85, 11)
        p.closePath()
      },
      L(
        0,
        -56,
        0,
        10,
        'rgba(255,255,255,0.98039)',
        'rgba(255,254,242,0.94902)',
        'rgba(255,253,241,0.73725)',
        'rgba(255,254,250,0.21176)'
      )
    )
    O(73, 15, 46, 2, 'rgba(255,254,246,0.54118)')
    O(120, 22, 16, 1.8, 'rgba(255,254,246,0.63922)')
    c.restore()
  }
  cloud(22, 251, 0.96)
  cloud(375, 283, 1.41)
  cloud(187, 285, 0.43)
  cloud(39, 355, 0.6)
  function peak(x, y, w, h, light, dark) {
    c.save()
    c.translate(x, y)
    c.scale(w / 100, h / 100)
    P(
      (p) => {
        p.moveTo(-115, 100)
        p.bezierCurveTo(-39, 90, -71, 3, -8, 0)
        p.bezierCurveTo(45, -3, 28, 64, 109, 100)
        p.closePath()
      },
      L(-40, 25, 60, 44, light, dark)
    )
    P(
      (p) => {
        p.moveTo(-68, 79)
        p.bezierCurveTo(-38, 33, -46, 12, -8, 2)
        p.bezierCurveTo(-47, 39, -11, 50, -68, 79)
        p.closePath()
      },
      L(-25, 0, -30, 66, 'rgba(255,255,255,0.36078)', 'rgba(255,255,255,0)')
    )
    c.restore()
  }
  c.save()
  c.translate(0, 64)
  for (const [x, y, w] of [
    [-28, 292, 54],
    [51, 371, 92],
    [126, 342, 87],
    [237, 353, 121],
    [355, 322, 79],
    [399, 296, 54],
  ])
    peak(x, y, w, 504 - y, '#aedfca', '#85cfce')
  c.fillStyle = L(0, 360, 0, 504, 'rgba(255,253,235,0)', 'rgba(255,254,236,0.92941)')
  c.fillRect(0, 360, 390, 150)
  for (const [x, y, w] of [
    [-14, 337, 92],
    [44, 395, 55],
    [83, 422, 122],
    [225, 437, 103],
    [340, 385, 110],
    [399, 348, 72],
  ])
    peak(x, y, w, 502 - y, '#84d9bb', '#4abbac')
  c.fillStyle = L(0, 380, 0, 504, 'rgba(250,255,223,0)', 'rgba(222,255,247,0.83137)')
  c.fillRect(0, 380, 390, 130)
  c.fillStyle = L(0, 498, 0, 733, '#d7ffed', '#8ce1df', '#51caca', '#379ea6')
  c.fillRect(0, 498, 390, 237)
  for (let i = 0; i < 61; i++)
    O(rand() * 390, 498 + rand() * 157, 1 + 14 * rand(), 0.45 + rand() * 0.6, 'rgba(254,255,223,0.6902)')
  for (let i = 0; i < 24; i++)
    O(79 + 232 * rand(), 511 + rand() * 137, 7 + 21 * rand(), 0.48, 'rgba(61,185,183,0.28235)')
  for (const [x, y, w] of [
    [144, 538, 28],
    [183, 560, 11],
    [240, 576, 35],
    [171, 592, 38],
    [223, 607, 22],
    [122, 628, 34],
  ]) {
    O(x, y, w, 0.84, 'rgba(229,255,253,0.58431)')
    O(x + w * 0.6, y + 4, w * 0.4, 0.7, 'rgba(249,255,247,0.67451)')
    twinkle(c, x - w * 0.3, y, 2.7, '#fffee0')
  }
  for (const s of [-1, 1]) {
    c.save()
    if (s === 1) {
      c.translate(390, 0)
      c.scale(-1, 1)
    }
    for (let i = 0; i < 7; i++) {
      c.save()
      c.globalAlpha = 0.07 + 0.022 * i
      const x = rand() * 65 - 6
      const z = i * 0.028 + 0.13
      c.translate(x, 440)
      c.rotate(-0.08 + rand() * 0.27)
      c.fillStyle = '#218d81'
      c.fillRect(-z * 14, -367, z * 28, 455)
      for (let k = 0; k < 5; k++) {
        const y = -45 - k * 76
        c.fillRect(-z * 18, y, z * 36, 2.6)
        branch(c, 0, y, k % 2 ? 1 : -1, z + 0.11, 0.2, 2)
      }
      c.restore()
    }
    for (let i = 0; i < 3; i++) {
      c.save()
      c.translate(-25 * i, 24 * i)
      c.scale(s === 1 ? 0.87 : 1, 1)
      const tin = [
        ['#b5e980', '#68cf8c', '#47bb94'],
        ['#a4e767', '#48c182', '#35a982'],
        ['#7eda69', '#28b37a', '#199b80'],
      ][i]
      P(
        (p) => {
          p.moveTo(0, 397)
          p.quadraticCurveTo(47, 418, 49, 449)
          p.bezierCurveTo(67, 440, 87, 455, 88, 471)
          p.quadraticCurveTo(119, 472, 120, 489)
          p.quadraticCurveTo(138, 486, 150, 503)
          p.bezierCurveTo(94, 514, 23, 512, 0, 509)
          p.closePath()
        },
        L(0, 412, 26, 512, ...tin)
      )
      O(64, 508, 94, 4, tin[2])
      O(126, 514, 32, 1.2, '#e8ffef')
      O(114, 518, 13, 0.8, '#e8ffef')
      for (let j = 0; j < 6; j++) {
        const a = 19 + j * 17
        blade(c, a, 439 + j * 12, 23 + 6 * rand(), 13, rand() * -1.4, i % 2)
      }
      c.restore()
    }
    c.restore()
  }
  c.restore()
}

function edge(f) {
  const rand = seed(859367294)
  for (const s of [1, -1]) {
    f.save()
    if (s < 0) {
      f.translate(390, 0)
      f.scale(-1, 1)
    }
    branch(f, -12, 91, 1, s === 1 ? 0.46 : 0.35, 0.93, 0)
    branch(f, -10, s === 1 ? 123 : 163, 1, 0.54, 0.94, 1)
    branch(f, -13, 194, 1, 0.33, -0.55, 2)
    for (let i = 0; i < 14; i++)
      blade(f, -10 + rand() * 33, 704 - i * 5, 60 + rand() * 51, 21 + rand() * 12, -0.05 - rand() * 1.56, i % 3)
    f.restore()
  }
  const turf = clayPainter(f).wash(
    0,
    653,
    0,
    792,
    'rgba(134,217,66,0)',
    '#69c955',
    '#209358',
    '#106256',
    '#12534d'
  )
  f.fillStyle = turf
  f.fillRect(0, 653, 390, 139)
  f.save()
  f.translate(0, 116)
  for (let i = 0; i < 65; i++) {
    const x = rand() * 390,
      u = Math.abs(x - 195) / 195
    blade(
      f,
      x,
      592 - 45 * u * u * u + 16 * rand(),
      24 + 51 * rand(),
      14 + 19 * rand(),
      -0.24 - rand() * 2.6,
      Math.floor(4 * rand())
    )
  }
  for (const [x, y, z, k] of [
    [11, 501, 0.62, 1],
    [40, 531, 0.93, 0],
    [71, 551, 0.52, 0],
    [100, 568, 0.62, 1],
    [185, 574, 0.43, 0],
    [303, 562, 0.66, 0],
    [350, 536, 0.89, 1],
    [378, 512, 0.57, 0],
  ])
    daisy(f, x, y, z, rand(), k)
  f.restore()
  for (let i = 0; i < 59; i++) {
    const x = rand() * 428 - 19
    blade(f, x, 733 + rand() * 35, 36 + 54 * rand(), 18 + 22 * rand(), -0.1 - rand() * 2.9, Math.floor(3 * rand()))
  }
  for (let i = 0; i < 39; i++) {
    const x = rand() * 416 - 14
    blade(f, x, 801 + rand() * 20, 48 + 62 * rand(), 22 + 23 * rand(), -0.2 - rand() * 2.7, Math.floor(3 * rand()))
  }
  f.fillStyle = clayPainter(f).wash(
    0,
    665,
    0,
    790,
    'rgba(13,83,89,0)',
    'rgba(8,92,91,0.44706)',
    'rgba(13,77,85,0.80392)'
  )
  f.fillRect(0, 665, 390, 125)
}

function playfield(p) {
  const rand = seed(3062527048)
  for (let i = 0; i < 3; i++) {
    const x = poles[i] * ratio

    for (let j = 0; j < 7; j++)
      branch(p, x, 184 + 81 * j + [-12, 17, 0][i], (i + j) % 2 ? 1 : -1, 0.26 + 0.11 * rand(), -0.14)
    stalk(p, x, 352, 0, 11.4, [49, 136, -10][i])
  }
}

function lobbyStalk(c, p) {
  c.save()
  c.translate(mix(286, 195, p), mix(382, 255, p))
  c.rotate(0.162 * (1 - p))
  const z = mix(1, 0.35625, p)
  c.scale(z, z)
  branch(c, 24, -140, 1, 0.87, -0.53, 1)
  branch(c, 30, 37, 1, 0.75, 0.02)
  branch(c, -25, -153, -1, 0.53, 0.11)
  stalk(c, 0, 0, 0, 32, 33)
  c.restore()
}
function flight(c, t, extra) {
  const { globe: G, oval: O, path: P } = clayPainter(c)
  const x = 48 + Math.cos(t * 2) * 4 + extra * 36,
    y = 246 + Math.sin(t * 3.1) * 5 - extra * 21
  c.save()
  if (c.setLineDash) {
    c.setLineDash([3.7, 6])
    c.lineDashOffset = -t * 5
  }
  P(
    (ctx) => {
      ctx.moveTo(-8, 338)
      ctx.bezierCurveTo(51, 341, 46, 302, 25, 309)
      ctx.bezierCurveTo(4, 316, 29, 339, 45, 309)
      ctx.quadraticCurveTo(53, 292, x, y + 12)
    },
    null,
    'rgba(40,120,161,0.63922)',
    1.85
  )
  c.restore()
  c.save()
  c.translate(x, y)
  c.rotate(0.3 + Math.sin(t * 1.7) * 0.09)
  c.scale(1.16, 1.16)
  const shell = ['#ffbf9e', '#ff6545', '#fa3226', '#c01b28'],
    ink = ['#5a6272', '#262c47', '#121930']
  for (const s of [-1, 1]) {
    c.save()
    c.scale(s, 1)
    O(13, -4, 6 + Math.abs(3 * Math.sin(t * 19)), 12, 'rgba(255,255,255,0.81569)', 0.82)
    O(11, 2, 5, 9, 'rgba(255,255,255,0.80392)', 1.34)
    c.restore()
  }
  G(-2, 2, 14.5, 12.7, ink)
  G(-5, -0.8, 13.8, 12.6, shell)
  P(
    (p) => {
      p.moveTo(-14, -9)
      p.quadraticCurveTo(3, -7, 1, 10)
    },
    null,
    '#70242f',
    1.35
  )
  O(-11, 1, 2.8, 2.5, '#272039')
  O(-5, 7, 1.96, 1.69, '#292139')
  O(-1, -8, 1.8, 1.55, '#2e233b')
  O(-10, -7, 3.4, 1.5, 'rgba(255,237,230,0.66667)', -0.57)
  P(
    (p) => {
      p.moveTo(10, -5)
      p.quadraticCurveTo(10, -12, 14, -13)
      p.moveTo(14, -3)
      p.quadraticCurveTo(18, -9, 22, -8)
    },
    null,
    '#2d3045',
    1.3
  )
  G(14, -13, 1.6, 1.6, ink)
  G(22, -8, 1.6, 1.6, ink)
  G(10.6, 1.2, 8.7, 8.4, ink)
  for (let j = 0; j < 2; j++) {
    O(j * 6 + 10, -0.1 + j, 2.58, 3.25, '#fff')
    O(j * 6 + 10.5, 0.52 + j, 1.65, 2.2, '#111321')
    O(j * 6 + 10, 0.1 + j, 0.66, 0.77, '#fff')
  }
  P(
    (p) => {
      p.moveTo(9.4, 4.4)
      p.quadraticCurveTo(11.8, 7.2, 13.8, 5.06)
    },
    null,
    '#ffbab7',
    1.17
  )
  c.restore()
}

module.exports = { blade, branch, stalk, vista, edge, playfield, lobbyStalk, flight }
