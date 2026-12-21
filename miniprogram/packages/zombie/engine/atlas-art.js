'use strict'

const { resize, roundPath, ellipsePath, dashPath, drawFrame } = require('./canvas')
function chartPoint(x, y) {
  const py = 96 + (419 * y) / 4000
  return [195 + (x - 2000) * (0.085 + py * 0.000022), py]
}
function pinPoint(s) {
  if (!s.type) return s.id ? chartPoint(s.px, s.py) : [188, 310]
  const [x, y] = chartPoint(s.px, s.py)
  if (s.type === 3) return [x < 195 ? 59 : 331, y < 300 ? 150 : 450]
  if (s.px === 2000) return [195, s.py < 2000 ? 159 : 450]
  return [x < 195 ? 64 : 324, s.py < 2200 ? 292 : 307]
}
function brushMap(canvas, s, target, escape, map, sprites, dpr) {
  resize(canvas, Math.round(390 * dpr), Math.round(580 * dpr))
  const z = canvas.getContext('2d'),
    a = s.atlas,
    W = 390,
    H = 580,
    pi = Math.PI
  let seed = (a.seed * 741 + map) | 0
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 0) / 4294967296
  z.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
  z.lineCap = z.lineJoin = 'round'
  z.imageSmoothingQuality = 'high'
  function fill(col, edge, w) {
    if (col) {
      z.fillStyle = col
      z.fill()
    }
    if (edge) {
      z.strokeStyle = edge
      z.lineWidth = w
      z.stroke()
    }
  }
  function oval(x, y, w, h, f, o, l) {
    z.beginPath()
    ellipsePath(z, x, y, w, h, 0, 0, pi * 2)
    fill(f, o, l)
  }
  function rect(x, y, w, h, f, r = 0, o, l) {
    z.beginPath()
    roundPath(z, x, y, w, h, r)
    fill(f, o, l)
  }
  function line(p, c, w) {
    z.beginPath()
    p.forEach(([x, y]) => z.lineTo(x, y))
    fill(null, c, w)
  }
  function grad(y, h, stops) {
    let g = z.createLinearGradient(0, y, 0, y + h)
    stops.forEach((f, i) => g.addColorStop(i / (stops.length - 1), f))
    return g
  }
  function draw(i, x, y, l) {
    if (sprites[i]) drawFrame(z, sprites[i], x - l / 2, y - l / 2, l, l)
  }
  const sky = ['#2ba9ff', '#1bbafa', '#6a7bed'][map],
    aqua = ['#22d2ea', '#10cce0', '#59c7fa'][map],
    turf = ['#9ade5f', '#a7dc57', '#88d990'][map]
  rect(0, 0, W, H, grad(0, 130, [sky, '#77dcff', '#e3fff7']))
  z.save()
  z.translate(195, 82)
  for (let i = 0; i < 24; i++) {
    z.rotate(pi / 12)
    z.beginPath()
    z.moveTo(0, 0)
    z.lineTo(278, -12)
    z.lineTo(278, 16)
    fill('#ffffff1c')
  }
  z.restore()
  function cloud(x, y, l) {
    z.save()
    z.translate(x, y)
    z.scale(l, l)
    for (const [x, y, r] of [
      [-31, 0, 15],
      [30, 1, 13],
      [-17, -7, 18],
      [15, -7, 15],
      [2, -12, 22]
    ]) {
      oval(x, y, r, r * 0.88, '#cae8ff')
      oval(x, y - 3, r, r * 0.84, '#fffef7')
    }
    rect(-31, 2, 63, 10, '#cae8ff', 5)
    rect(-33, -2, 65, 9, '#fffef7', 4)
    z.restore()
  }
  cloud(5, 68, 0.96)
  cloud(380, 52, 1.25)
  cloud(286, 68, 0.5)
  cloud(87, 48, 0.44)
  for (let j = 0; j < 20; j++) {
    const x = j * 22 - 2,
      y = rnd() * 17 + 61,
      w = rnd() * 17 + 11
    rect(x, y, w, 63, '#6bbbd6', 3)
    rect(x, y + 2, w * 0.7, 48, '#98d9eb', 2)
    for (let k = 0; k < 5; k++) rect(x + 3, y + 5 + k * 7, w * 0.4, 3, '#d0f4ff')
  }
  rect(0, 88, W, 492, grad(88, 452, [aqua, '#43dafa', '#2caff0']))
  for (let i = 0; i < 219; i++) {
    let x = rnd() * 390,
      y = 88 + rnd() * 463
    line(
      [
        [x, y],
        [x + 4, y + 2],
        [x + 12, y]
      ],
      '#ffffff65',
      1 + rnd()
    )
  }
  const globe = (of, dy) => {
    z.beginPath()
    z.moveTo(28 + of, 110 + dy)
    z.quadraticCurveTo(42, 89 + dy, 80, 92 + dy)
    z.lineTo(310, 92 + dy)
    z.quadraticCurveTo(355 - of, 89 + dy, 362 - of, 120 + dy)
    z.lineTo(390 - of, 474 + dy)
    z.quadraticCurveTo(390, 510 + dy, 329, 512 + dy)
    z.lineTo(55, 512 + dy)
    z.quadraticCurveTo(-3, 512 + dy, of, 470 + dy)
    z.closePath()
  }
  globe(0, 12)
  fill('#b57136', '#cdfdf8', 7)
  globe(0, 7)
  fill('#ffa057', '#9b623c', 1.6)
  globe(0, 0)
  fill('#aae665', '#5da83e', 3)
  z.save()
  z.clip()
  rect(0, 80, 395, 451, turf)
  for (let i = 0; i < 1000; i++) {
    const x = rnd() * 390,
      y = 86 + rnd() * 430
    oval(x, y, rnd() * 5 + 1, rnd() * 3 + 0.6, i % 2 ? '#287b3529' : '#ffffb048')
  }
  const roads = [
    [
      [5, 218],
      [92, 222],
      [142, 210],
      [248, 214],
      [300, 207],
      [397, 210]
    ],
    [
      [0, 383],
      [98, 380],
      [148, 391],
      [237, 392],
      [288, 379],
      [398, 369]
    ],
    [
      [133, 74],
      [142, 210],
      [132, 279],
      [148, 391],
      [113, 448],
      [119, 544]
    ],
    [
      [255, 58],
      [248, 214],
      [263, 300],
      [237, 392],
      [272, 441],
      [277, 530]
    ],
    [
      [60, 141],
      [93, 201],
      [55, 282],
      [89, 381],
      [57, 454]
    ],
    [
      [327, 143],
      [313, 216],
      [342, 307],
      [309, 377],
      [326, 477]
    ],
    [
      [0, 298],
      [125, 286],
      [185, 306],
      [256, 285],
      [384, 313]
    ]
  ]
  for (const [color, w] of [
    ['#6fab49', 25],
    ['#e8d2a1', 23],
    ['#fff2cd', 21],
    ['#eabf85', 16],
    ['#ffdc9d', 14]
  ])
    for (const r of roads) line(r, color, w)
  dashPath(z, [5, 7])
  for (const r of roads) line(r, '#fff6d9', 2)
  dashPath(z, [])
  for (let i = 0; i < 86; i++) {
    const x = 12 + rnd() * 370,
      y = 85 + rnd() * 428
    if ((x > 122 && x < 156) || (x > 232 && x < 266) || Math.abs(y - 216) < 13 || Math.abs(y - 383) < 16)
      continue
    for (let j = 0; j < 3; j++) {
      const g = x + rnd() * 12,
        b = y + rnd() * 5
      oval(g, b + 2, 2, 1.3, '#41671366')
      oval(g, b, 1.6, 1.55, j === 0 ? '#fffbd0' : '#ffe56d')
    }
  }
  const lake = map === 1 ? 180 : map === 2 ? 324 : 65
  oval(lake, 338, 44, 25, '#ffedb2', '#7fbd49', 2)
  oval(lake, 338, 39, 21, '#b2feef')
  oval(lake, 337, 36, 19, '#4bd8e4', '#1cb9cb', 2)
  for (const k of [-1, 1])
    line(
      [
        [lake + k * 15 - 7, 337 + k * 7],
        [lake + k * 15, 337 + k * 7],
        [lake + k * 15 + 4, 335 + k * 7]
      ],
      '#ecffff',
      1.6
    )
  function wood(x, y) {
    for (let j = 0; j < 7; j++) {
      rect(x + j * 5, y - 3, 5, 23, '#edac59', 1, '#9f6432', 0.85)
      rect(x + j * 5 + 1, y, 2, 14, '#ffe08c', 1)
    }
    for (let off of [0, 17])
      line(
        [
          [x - 2, y + off],
          [x + 38, y + off]
        ],
        '#89552f',
        2
      )
  }
  wood(lake - 17, 330)
  for (let i = 0; i < 28; i++) {
    const x = 10 + rnd() * 368,
      y = 113 + rnd() * 386
    if (
      Math.abs(y - 215) < 16 ||
      Math.abs(y - 384) < 16 ||
      Math.abs(y - 300) < 16 ||
      Math.abs(x - 135) < 19 ||
      Math.abs(x - 251) < 19 ||
      (Math.abs(x - lake) < 47 && Math.abs(y - 333) < 29)
    )
      continue
    draw(34 + (i % 3), x, y, 18 + rnd() * 14)
  }
  for (const [x, y] of [
    [103, 255],
    [174, 244],
    [211, 242],
    [299, 246],
    [106, 355],
    [178, 349],
    [285, 355],
    [114, 114],
    [273, 121],
    [263, 488],
    [74, 492]
  ]) {
    draw(34 + Math.floor(rnd() * 3), x, y, 29)
    draw(40, x - 15, y + 8, 17)
  }
  for (let i = 0; i < 97; i++) {
    let x = 5 + rnd() * 374,
      y = 97 + rnd() * 417
    if (i < 40) {
      x = i % 2 ? 18 + rnd() * 18 : 354 + rnd() * 22
      y = 86 + Math.floor(i / 2) * 22
    }
    if (
      Math.abs(y - 216) < 13 ||
      Math.abs(y - 383) < 13 ||
      Math.abs(x - 133) < 11 ||
      Math.abs(x - 248) < 11
    )
      continue
    const w = rnd() * 16 + 13
    oval(x, y + w * 0.29, w * 0.46, w * 0.18, '#286b3963')
    draw(40, x, y, w)
  }
  for (const [x, y, a] of [
    [95, 219, -1.66],
    [286, 212, 1.58],
    [145, 379, -1.48],
    [246, 357, 0.13],
    [255, 250, -0.2],
    [245, 137, 0.13]
  ]) {
    z.save()
    z.translate(x, y)
    z.rotate(a)
    draw(rnd() > 0.42 ? 37 : 38, 0, 0, 23)
    z.restore()
  }
  for (const [x, y] of [
    [147, 190],
    [221, 394],
    [56, 362],
    [350, 220],
    [224, 116]
  ]) {
    oval(x, y + 12, 8, 3, '#27342747')
    draw([4, 5, 6, 25, 28][Math.floor(rnd() * 5)], x, y, 24)
  }
  z.restore()
  for (let i = 0; i < 12; i++) {
    draw(40, 5 + i * 35, 504 + rnd() * 7, 23 + rnd() * 12)
  }
  for (const [x, y, l] of [
    [-6, 484, 1],
    [382, 496, 0.8],
    [-4, 260, 0.46],
    [396, 387, 0.62],
    [385, 122, 0.5]
  ])
    cloud(x, y, l)
  const r = chartPoint(s.playerX, s.playerY)
  if (target && !target.complete && (target.type !== 3 || a.clue)) {
    const v = escape ? chartPoint(target.x, target.y) : pinPoint(target)
    if (Math.hypot(r[0] - v[0], r[1] - v[1]) > 44)
      for (const [w, color] of [
        [6.8, '#222e5780'],
        [3.8, '#fffbc5']
      ]) {
        z.beginPath()
        z.moveTo(...r)
        z.bezierCurveTo((v[0] + r[0]) / 2 + 48, r[1] + 22, (r[0] + v[0]) / 2 - 50, v[1], v[0], v[1])
        z.lineWidth = w
        z.strokeStyle = color
        dashPath(z, [4, 7])
        z.stroke()
      }
  }
  dashPath(z, [])
  if (escape) {
    for (const m of a.sites) {
      const [x, y] = pinPoint(m)
      if (m.type === 3 && !a.clue) continue
      draw(m.art, x, y, 40)
    }
  }
}

module.exports = { brushMap, chartPoint, pinPoint }
