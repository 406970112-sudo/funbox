'use strict'

const { roundPath, ellipsePath, drawFrame, release } = require('./canvas')

// 按视野复用的地形缓存、道路与环境绘制。
module.exports = function installTerrain(game) {
  const { lab, dpr, c, sprites, createCanvas, map, TAU, W, white, stations, atlas, gold, cyan } = game
  // 最远镜头一次最多覆盖 3 × 5 块。复用一张纹理，整局不随走动增加画布。
  const cache = new Map(),
    columns = lab ? 1 : 4,
    tileSize = lab ? 600 : dpr > 1 ? 480 : 400,
    pitch = tileSize + 4
  let paper = null
  function freeTerrain() {
    cache.clear()
    release(paper)
    paper = null
  }
  const camera = { x: 2000, y: 2400, s: 0.82 }
  function glow(x, y, r, color) {
    const g = c.createRadialGradient(x, y, 2, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    c.fillStyle = g
    c.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  function sprite(n, x, y, s) {
    if (sprites[n]) drawFrame(c, sprites[n], x - s / 2, y - s / 2, s, s)
  }
  function visible(a, b = 0) {
    return Math.abs(a.x - camera.x) < 205 / camera.s + b && Math.abs(a.y - camera.y) < 395 / camera.s + b
  }
  function asphalt(b) {
    const key = b.k
    if (cache.has(key)) {
      const v = cache.get(key)
      cache.delete(key)
      cache.set(key, v)
      return v
    }
    if (!paper) paper = createCanvas(columns * pitch, columns * pitch)
    let cv
    if (cache.size >= columns * columns) {
      const first = cache.keys().next().value
      cv = cache.get(first)
      cache.delete(first)
    } else {
      const x = (cache.size % columns) * pitch + 2,
        y = Math.floor(cache.size / columns) * pitch + 2
      cv = { image: paper, x, y, width: tileSize, height: tileSize }
    }
    const z = paper.getContext('2d')
    z.save()
    z.setTransform(tileSize / 400, 0, 0, tileSize / 400, cv.x, cv.y)
    z.beginPath()
    z.rect(0, 0, 400, 400)
    z.clip()
    z.clearRect(0, 0, 400, 400)
    z.lineJoin = z.lineCap = 'round'
    let seed = (key + 127) * 9781 + map * 537
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const pick = (a) => a[Math.floor(rand() * a.length)]
    const port = map === 1,
      tech = map === 2,
      park = b.kind === 2,
      cargo = b.kind === 3
    const objects = game.props.filter((o) => Math.abs(o.x - b.x) < 200 && Math.abs(o.y - b.y) < 200)
    const home = !lab && objects.find((o) => o.n < 37),
      dock = !lab && !park && (cargo || home?.n === 36)
    const [grout, tile, light, curb, lip, pave, accent] = [
      [
        '#ceb490',
        ['#edd6b2', '#f3deb9', '#efd9b2', '#f1d8aa'],
        '#fff4d9',
        '#93704c',
        '#dec28f',
        '#fff1cc',
        '#f19a32'
      ],
      [
        '#90afaf',
        ['#bcd7d7', '#c3dddd', '#c8dfdc', '#c2dad5'],
        '#edf8e4',
        '#416778',
        '#a6bfcb',
        '#e0f0e9',
        '#ffffca'
      ],
      [
        '#99b2d0',
        ['#c9e1f3', '#c7dcf0', '#c3daef', '#c9e0f0'],
        '#effaff',
        '#45618c',
        '#b5c6df',
        '#f1fcff',
        '#50e8fc'
      ]
    ][map]
    function fill(f, o, w) {
      if (f) {
        z.fillStyle = f
        z.fill()
      }
      if (o) {
        z.strokeStyle = o
        z.lineWidth = w
        z.stroke()
      }
    }
    function oval(x, y, w, h, f, a = 0, o, l = 1.3) {
      z.beginPath()
      ellipsePath(z, x, y, w, h, a, 0, TAU)
      fill(f, o, l)
    }
    function box(x, y, w, h, r, f, o, l = 1.3) {
      z.beginPath()
      roundPath(z, x, y, w, h, r)
      fill(f, o, l)
    }
    function line(x, y, a, d, f, w) {
      z.beginPath()
      z.moveTo(x, y)
      z.lineTo(a, d)
      fill(0, f, w)
    }
    function poly(v, f) {
      z.beginPath()
      for (let i = 0; i < v.length; i += 2) z.lineTo(v[i], v[i + 1])
      z.closePath()
      fill(f)
    }
    function quadrant(i) {
      z.save()
      z.translate(200, 200)
      z.rotate((i * TAU) / 4)
      z.translate(-200, -200)
    }
    function fade(y, h, a, d) {
      const g = z.createLinearGradient(0, y, 0, y + h)
      g.addColorStop(0, a)
      g.addColorStop(1, d)
      return g
    }
    function rivet(x, y, r) {
      oval(x, y + 0.9, r, r, '#ffffffd7')
      oval(x, y, r, r, '#46545e88')
      oval(x - 0.4, y - 0.6, r * 0.42, r * 0.42, '#ffffffb5')
    }
    function tuft(x, y, s) {
      oval(x + 1, y + 1, s * 0.92, s * 0.29, '#42762b3c')
      for (let k = -1; k <= 1; k++) {
        const h = (0.5 + rand() * 0.59) * s,
          dx = k * s * 0.81
        poly(
          [
            x - 2,
            y,
            x + dx * 0.8 - 1,
            y - h * 0.77,
            x + dx,
            y - h,
            x + dx * 0.82 + 1,
            y - h * 0.6,
            x + 1,
            y + 1
          ],
          '#488c3998'
        )
        line(x + 0.4, y - 1, x + dx * 0.85, y - h + 1, k ? '#c0ed65' : '#e3fa94', 1.4)
      }
    }
    function flower(x, y, r, f) {
      oval(x + 1, y + 2, r * 1.9, r * 1.47, '#28582f55')
      for (let i = 0; i < 5; i++) {
        const a = (i * TAU) / 5 + 0.58
        oval(x + r * Math.cos(a), y + r * Math.sin(a), r * 0.84, r * 0.91, f, a)
      }
      oval(x, y + 0.28, 0.75 * r, 0.75 * r, '#dd8d2e')
      oval(x - 0.38, y - 0.3, 0.6 * r, 0.6 * r, '#ffe343')
    }
    function grate(x, y) {
      box(x, y, 32, 12, 3, '#fffde8')
      box(x, y - 1.5, 32, 12, 3, '#a3a49e', '#645f57', 1)
      for (let i = 0; i < 6; i++) box(x + 3 + i * 4.65, y + 0.8, 2.5, 6.6, 1, '#434f55')
    }
    z.fillStyle = grout
    z.fillRect(0, 0, 400, 400)
    const size = port ? 80 : tech ? 100 : 66.66666667,
      H = port ? 50 : tech ? 80 : 40
    for (let row = 0; row < 400 / H; row++)
      for (let col = 0; col <= 400 / size + 0.01; col++) {
        const x = (col - (row % 2 && !tech ? 0.5 : 0)) * size,
          y = row * H
        if (x > 54 && x + size < 345 && y > 54 && y + H < 345) continue
        box(x + 0.65, y + 0.65, size - 1.3, H - 1.3, tech ? 6 : 4, light)
        box(x + 0.65, y + 3, size - 1.3, H - 4, tech ? 5 : 3, pick(tile))
        if (tech || (port && rand() > 0.74)) {
          rivet(x + 6, y + 7, 1.55)
          rivet(x + size - 6, y + H - 6, 1.55)
        }
        if (rand() > 0.33) {
          const u = x + 11 + rand() * (size - 24),
            v = y + 10 + rand() * (H - 20)
          oval(u, v, 2.8, 1.5, '#78634428', -0.2)
          oval(u + 5, v - 3, 1.5, 1, '#78634432')
        }
      }
    for (let i = 0; i < 4; i++) {
      quadrant(i)
      const xi = b.i + +(i === 1 || i === 2),
        yi = b.j + +(i >= 2),
        mark = (xi * 73 + yi * 41 + map) % 7
      if (xi > 0 && yi > 0 && xi < 10 && yi < 10 && (mark === 1 || mark === 5)) {
        oval(0, 0, 39, 39, light)
        oval(0, 0, 35, 35, tile[0], 0, grout, 2)
        oval(0, 0, 29, 29, 0, 0, grout, 1.1)
        for (let j = 0; j < 4; j++) {
          const t = ((j + 0.5) * TAU) / 16
          oval(32 * Math.cos(t), 32 * Math.sin(t), 1.35, 1.35, grout)
        }
        if (!map) oval(12, 12, 6, 10, '#fff9e1cc', -0.785)
        else if (tech) poly([6, 11, 15, 3, 22, 9, 15, 19], '#65b4d55e')
        else for (let j = 0; j < 3; j++) line(23 - 8 * j, 0, 0, 23 - 8 * j, '#72949b7a', 2.7)
        oval(0, 0, 7, 7, accent + '88')
      }
      const keySide = i % 2 ? b.j * 11 + b.i + (i === 1 ? 1 : 0) : b.j * 17 + b.i + (i === 2 ? 17 : 0)
      if (keySide % 3 === 0) {
        for (const x of [80, 302]) for (let m = 0; m < 3; m++) box(x, 5 + m * 13, 18, 7.5, 2, '#fffdf3bb')
      }
      for (let j = 0; j < 4; j++) box(103 + 56 * j, -2, 26, 4, 1.5, '#fffdf399')
      if (port) {
        for (let j = 0; j < 9; j++)
          poly([118 + 17 * j, 44, 125 + 17 * j, 36, 133 + 17 * j, 36, 126 + 17 * j, 44], '#f7f4b38c')
      } else if (tech) {
        for (let j = 0; j < 3; j++)
          poly([175 + j * 21, 40, 183 + j * 21, 30, 191 + j * 21, 40, 183 + j * 21, 36], '#629bc75c')
      }
      if (rand() > 0.57) grate(rand() > 0.5 ? 108 : 260, 34)
      z.restore()
    }
    box(49, 56, 305, 301, 41, '#49382322')
    box(50, 54, 300, 299, 39, curb + 'a4')
    box(50, 50, 300, 301, 39, curb)
    box(51.5, 51.5, 297, 296.7, 37, lip)
    box(51.5, 51, 297, 293, 37, pave)
    box(52, 53.7, 296, 290, 36, fade(55, 288, pave, lip + 'df'))
    for (let j = 0; j < 4; j++) {
      quadrant(j)
      for (let h = 0; h < 8; h++) {
        const x = 91 + 31 * h
        if ((port || tech) && (h === 1 || h === 5)) {
          box(x + 2, 52, 27, 9, 2, curb)
          box(x + 3, 53, 25, 5, 1.5, tech ? '#6dffff' : '#ffc638')
          line(x + 5, 54, x + 26, 54, '#fffde5c9', 1.4)
        }
        line(x, 51, x, 65, curb + '88', 1.6)
        line(x + 1.4, 52, x + 1.4, 64, '#fffbe7ad', 1.2)
      }
      line(62, 62, 72, 72, curb + '83', 1.4)
      z.restore()
    }
    box(61, 61, 278, 277, 29, '#4e7942')
    box(62, 61, 276, 274, 28, '#70b93c')
    z.save()
    const lawns = [
      ['#a6d95e', '#90d04e', '#b1db67'],
      ['#8dd680', '#70cc80', '#8bd683'],
      ['#97dfa4', '#90dd83', '#a7dfa0']
    ]
    box(62, 61, 276, 271, 28, lawns[map][b.kind - 1])
    z.clip()
    const pattern = b.k % 4 === 1 || park
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++)
        if ((j + (pattern ? i : 0)) % 2 === 0) {
          z.fillStyle = '#fff8af25'
          z.fillRect(62 + i * 35, 60 + j * 35, 35, 35)
        }
    box(60, 60, 280, 276, 0, fade(61, 275, '#fff67e3d', '#00783618'))
    for (let i = 0; i < 170; i++) {
      const x = rand() * 280 + 60,
        y = rand() * 278 + 60
      oval(x, y, 1 + rand() * 2.9, 0.7 + rand() * 0.9, rand() > 0.47 ? '#46792835' : '#f8ffad7b', -0.24)
    }
    for (let j = 0; j < (park ? 3 : 1); j++) {
      const a = rand() * 220 + 92,
        h = rand() * 222 + 90
      for (let i = 0; i < 18; i++) {
        const x = a + rand() * 70 - 35,
          y = h + rand() * 31 - 12
        oval(x, y, rand() * 9 + 3, 4 + rand() * 4, '#32843614', -0.2)
      }
    }
    if (dock) {
      const panel = tech ? '#d4e7ed' : port ? '#98b6bc' : '#dac391'
      box(88, 91, 224, 217, 15, '#41643e65')
      box(88, 87, 224, 216, 15, panel, curb, 1.8)
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const x = 93 + j * 54,
            y = 92 + i * 51.5
          box(x, y, 52, 50, 6, light)
          box(x, y + 2.5, 52, 47.5, 5, pick(tile))
          rivet(x + 5, y + 7, 1.5)
          rivet(x + 47, y + 43, 1.5)
        }
      for (let i = 0; i < 2; i++) {
        const y = 99 + i * 185
        box(108, y, 184, 10, 2, curb + 'aa')
        for (let j = 0; j < 11; j++)
          poly(
            [110 + j * 16, y + 9, 116 + j * 16, y + 1, 124 + j * 16, y + 1, 118 + j * 16, y + 9],
            tech ? '#86ffff' : '#ffe777'
          )
      }
      if (home) {
        box(151, 298, 98, 44, 3, curb)
        for (let i = 0; i < 6; i++) {
          const x = 153 + i * 16
          box(x, 299, 14, 39, 2, lip)
          line(x + 3, 302, x + 3, 333, pave, 1.3)
          rivet(x + 8, 325, 1.5)
        }
      }
    } else if (home) {
      for (let i = 0; i < 4; i++) {
        const y = 267 + i * 18
        for (let j = 0; j < 3; j++) {
          const x = 155 + j * 30
          box(x, y, 29, 18, 4, '#6258317a')
          box(x, y - 2.5, 29, 17, 4, pave)
          box(x + 1, y, 27, 14, 3, pick(tile))
        }
      }
      if (home.n === 35) {
        for (const x of [138, 262]) {
          oval(x, 313, 12, 12, '#f8faf3dd')
          box(x - 2, 305, 4, 16, 1, '#e57261')
          box(x - 8, 311, 16, 4, 1, '#e57261')
        }
      }
    } else if (park && !lab) {
      const way = b.k % 2 ? -1 : 1
      for (let j = 0; j < 9; j++) {
        const y = 82 + 28 * j,
          x = 199 + way * 20 * Math.sin(j * 0.8) + rand() * 6
        oval(x, y + 2, 16, 9, '#4771328a', 0.2)
        oval(x, y, 16, 9, '#d8df99', 0.2)
        oval(x - 3, y - 2, 12, 6, '#f1eaad', 0.2)
        oval(x + 12, y + 10, 4, 2.5, '#edf5b0')
      }
    }
    for (let i = 0; i < 44; i++) {
      const x = rand() * 262 + 69,
        y = rand() * 252 + 71
      if ((dock && x > 82 && x < 318 && y > 80 && y < 312) || (x > 147 && x < 253 && home && y > 275))
        continue
      tuft(x, y, 4 + rand() * 5)
    }
    for (let i = 0; i < 4; i++) {
      const x = i % 2 ? 313 : 87,
        y = i < 2 ? 84 : 307
      if (!lab && rand() > 0.84) continue
      for (let j = 0; j < 7; j++) {
        const u = x + rand() * 29 - 14,
          v = y + rand() * 24 - 12
        if (dock && u > 87 && u < 313 && v > 86 && v < 305) continue
        tuft(u, v, 6 + rand() * 7)
        if (j % 2 === 0)
          flower(u - 1, v - 5, 2 + rand() * 1.4, pick(['#fffddd', '#fff', '#ff9cb5', '#ffdc43']))
      }
    }
    for (const [x, y, size, f] of b.litter) {
      if (x < 77 || x > 323 || y < 78 || y > 318 || (dock && x > 86 && x < 317 && y > 80 && y < 310))
        continue
      if (f < 0.31) flower(x, y, 1.5 + size * 0.22, f < 0.08 ? '#ff9a7d' : '#fffceb')
    }
    if (!lab) {
      function toadstool(x, y, s) {
        z.save()
        z.translate(x, y)
        z.scale(s, s)
        z.rotate(-0.21)
        oval(3, 1, 11, 4, '#25563255')
        box(-4, -12, 8, 13, 3, '#fff2bd', '#6a5935', 1.45)
        oval(0, -12, 11, 6, '#e1492f', 0, '#7a4122', 1.45)
        oval(0, -15, 8, 6, '#fe6148')
        oval(-4, -17, 3, 2, '#fffce5', -0.38)
        oval(4, -13, 2, 1.8, '#fffce5')
        z.restore()
      }
      function planter() {
        box(-24, -2, 48, 18, 6, '#2d4e3055')
        box(-22, -6, 44, 18, 4, '#ba6134', '#7a4d27', 1.6)
        for (let j = -1; j <= 1; j++) box(j * 13 - 6, 3, 12, 7, 1.5, '#ef974d')
        box(-24, -8, 48, 12, 5, '#ffb45c', '#73472a', 1.7)
        for (let j = -2; j <= 2; j++) {
          oval(j * 8, -5, 9, 8, '#459b37')
          oval(j * 8, -8, 7, 6, '#a2e03b')
          flower(j * 8, -8 + Math.sin(j * 2) * 3, 2.9, j % 2 ? '#fa6a5a' : '#fff7d1')
        }
      }
      function buoy() {
        oval(4, 4, 20, 13, '#294a4855')
        oval(0, -2, 17, 14, '#84472a', 0, '#38464f', 1.6)
        oval(0, -5, 17, 14, '#fa6e2e', 0, '#8b3625', 1.3)
        for (let j = 0; j < 4; j++) {
          const a = 0.64 + (j * TAU) / 4
          z.beginPath()
          ellipsePath(z, 0, -5, 12, 10, 0, a - 0.21, a + 0.21)
          fill(0, '#fffdeb', 8)
        }
        oval(0, -5, 8, 6, '#984226', 0, '#85311e')
        oval(0, -3, 7, 4, '#79b776')
      }
      function beaconCap() {
        oval(2, 5, 19, 11, '#21436b57')
        box(-16, -9, 32, 21, 6, '#7291bc', '#344468', 1.7)
        box(-16, -15, 32, 21, 6, '#e6f9ff', '#344468', 1.7)
        box(-12, -12, 24, 13, 4, '#3693b9')
        for (let j = -1; j <= 1; j++) box(j * 7 - 2.1, -10, 4.2, 9, 1.6, '#5ffff9')
        line(-9, 9, 7, 9, '#77fbfe', 1.7)
      }
      const spots = [
        [91, 91],
        [309, 91],
        [91, 303],
        [309, 303]
      ]
      const spot = spots
        .map((_, j) => spots[(j + key) % 4])
        .find(([a, h]) =>
          objects.every(
            (o) => Math.abs(o.x - b.x + 200 - a) > o.w + 21 || Math.abs(o.y - b.y + 200 - h) > o.h + 18
          )
        )
      if (spot && key % 5 !== 3) {
        z.save()
        z.translate(...spot)
        z.scale(0.87, 0.87)
        if (park && !tech) {
          toadstool(1, 0, 1)
          toadstool(14, 4, 0.68)
        } else if (tech) beaconCap()
        else if (port) buoy()
        else planter()
        z.restore()
      }
    }
    z.restore()
    for (const [x, y, size, f] of b.litter)
      if (x > 11 && y > 11 && x < 389 && y < 389 && (x < 47 || y < 47 || x > 353 || y > 353) && f < 0.37) {
        const a = f * 5 - 1
        oval(x + 0.8, y + 1.6, size, 2.7, '#62362132', a)
        oval(x, y, size, 2.4, f < 0.14 ? '#90be56' : '#e8ae54', a)
        oval(x, y - 0.4, size * 0.8, 0.63, '#fff6b2', a)
      }
    if (!lab)
      for (const o of objects) {
        const x = o.x - 400 * b.i,
          y = o.y - 400 * b.j
        if (o.n < 37) {
          box(x - o.w * 0.95 + 8, y - o.h * 0.52 + 12, o.w * 2, o.h * 1.75, 17, '#28503642')
          box(x - o.w * 0.92, y + o.h * 0.7, o.w * 1.95, o.h * 0.37, 10, '#26343655')
        } else if (o.n === 40) {
          oval(x + 11, y + o.s * 0.24, o.s * 0.39, o.s * 0.23, '#16452847', -0.28)
          for (let i = 0; i < 6; i++)
            oval(
              x + 15 + Math.cos(i) * o.s * 0.29,
              y + o.s * (0.21 + Math.sin(i) * 0.13),
              o.s * 0.16,
              o.s * 0.12,
              '#1645281c'
            )
        } else if (o.n === 37 || o.n === 38)
          box(x - o.w + 6, y - o.h + 8, 2 * o.w, o.h * 2, 12, '#24324350')
        else oval(x + 4, y + o.h * 0.86, o.w * 1.14, o.h * 0.58, '#28432c52')
        oval(x + 2, y + o.h * 0.95, o.w * 0.94, o.h * 0.26, '#19302337')
      }
    z.restore()
    cache.set(key, cv)
    return cv
  }
  const streetProps = game.props.slice().sort((a, b) => a.y + a.h - b.y - b.h)
  function ground() {
    c.save()
    const x = camera.x,
      y = camera.y,
      s = camera.s,
      t = game.elapsed
    const shore = Math.min(x, W - x) < 212 / s + 5 || Math.min(y, W - y) < 405 / s + 5
    c.imageSmoothingEnabled = true
    if (shore) {
      c.fillStyle = ['#40c6ca', '#43aec9', '#669dd1'][map]
      c.fillRect(x - 220 / s, y - 420 / s, 440 / s, 840 / s)
      for (let i = Math.floor((x - 270 / s) / 108); i < (x + 270 / s) / 108; i++)
        for (let j = Math.floor((y - 435 / s) / 65); j < (y + 435 / s) / 65; j++) {
          const a = 108 * i + Math.sin(7 * j + i) * 37 + Math.cos(0.74 * t + j) * 7,
            b = j * 65 + Math.cos(i * 7) * 16
          if (a > -20 && a < W + 20 && b > -10 && b < W + 10) continue
          c.beginPath()
          c.moveTo(a - 16, b)
          c.quadraticCurveTo(a - 8, b + 4, a, b - 1)
          c.quadraticCurveTo(a + 6, b + 3, a + 15, b)
          game.stroke('#c7ffff66', 2)
          game.oval(a + 20, b, 2, 1, '#d5ffffa5')
        }
    }
    for (const b of game.sectors)
      if (visible(b, 202) && cache.has(b.k)) {
        const v = cache.get(b.k)
        cache.delete(b.k)
        cache.set(b.k, v)
      }
    for (const b of game.sectors)
      if (visible(b, 202)) drawFrame(c, asphalt(b), b.i * 400 - 0.45, b.j * 400 - 0.45, 400.9, 400.9)
    if (shore)
      for (let d = 0; d < 4; d++) {
        if ([y, W - x, W - y, x][d] > 407 / s + 20) continue
        c.save()
        c.translate(W / 2, W / 2)
        c.rotate((d * TAU) / 4)
        c.translate(-W / 2, -W / 2)
        const wash = c.createLinearGradient(0, -115, 0, 0)
        wash.addColorStop(0, '#ccffff00')
        wash.addColorStop(0.85, '#caffed65')
        wash.addColorStop(1, '#edffff90')
        c.fillStyle = wash
        c.fillRect(0, -115, W, 115)
        game.rect(0, -17, W, 26, '#18506596')
        game.rect(0, -11, W, 18, '#8c5835')
        game.rect(0, -1, W, 13, '#654237')
        const a = [x, y, W - x, W - y][d]
        for (
          let i = Math.max(0, Math.floor((a - 420 / s) / 112));
          i < Math.min(35, (a + 420 / s) / 112);
          i++
        ) {
          const u = i * 112
          c.beginPath()
          for (let j = 0; j <= 6; j++) c.lineTo(u + 18 * j, -32 - 4 * Math.sin(j * 0.87 + t + i * 6 + 1))
          game.stroke('#e5ffff6b', 3)
        }
        for (
          let i = Math.max(0, Math.floor((a - 430 / s) / 42));
          i < Math.min(96, (a + 430 / s) / 42);
          i++
        ) {
          const u = i * 42
          game.pill(u, -6, Math.min(W - u, 41), 15, 2, '#e7a75e', '#764734', 1)
          game.rect(u + 1, -5, Math.min(W - u - 1, 39), 3, '#ffe38a')
          if (i % 3 === 0) {
            game.oval(u, -4, 8, 7, '#8c5a39', '#653735', 1.5)
            game.oval(u, -7, 8, 6, '#fcd579', '#653735', 1.5)
            game.oval(u, -7, 4, 3, '#e5a855')
          }
        }
        c.restore()
      }
    if (shore)
      for (const u of [0, W])
        for (const v of [0, W])
          if (visible({ x: u, y: v }, 116)) {
            c.save()
            c.translate(u, v)
            c.scale(u ? 1 : -1, v ? 1 : -1)
            const foam = c.createRadialGradient(0, 0, 0, 0, 0, 115)
            foam.addColorStop(0, '#edffff90')
            foam.addColorStop(0.15, '#caffed65')
            foam.addColorStop(1, '#ccffff00')
            c.fillStyle = foam
            c.fillRect(0, 0, 115, 115)
            c.restore()
            game.oval(u, v + 3, 17, 16, '#874e2e', '#64392f', 2)
            game.oval(u, v - 3, 17, 16, '#f7b85f', '#64392f', 2)
            game.oval(u, v - 4, 12, 11, '#ffdb8e', '#cb8846', 1.6)
            game.oval(u, v - 4, 7, 6, '#e5a653', '#c9873c', 1.6)
          }
    for (const o of streetProps) {
      if (!visible(o, o.s * 0.63)) continue
      const { n, s: size } = o,
        u = t + o.x * 0.017 + o.y * 0.023
      c.save()
      c.translate(o.x, o.y)
      if (o.rotation) c.rotate(TAU / 4)
      if (n === 40) {
        c.translate(0, size * 0.39)
        c.rotate(Math.sin(t * 1.4 + o.x) * 0.018)
        c.translate(0, -size * 0.39)
      }
      if (n === 34) {
        for (let j = 0; j < 3; j++) {
          const h = (u * 0.38 + j / 3) % 1
          game.oval(
            size * 0.25 + Math.sin(u * 1.2 + h * 3) * 3 + 12 * h,
            -size * 0.39 - 29 * h,
            4 + 6 * h,
            3 + 5 * h,
            'rgba(254,254,242,' + (1 - h) * 0.57 + ')'
          )
        }
      }
      sprite(o.house?.art || n, 0, 0, size)
      if (n === 37 || n === 38) {
        const k = u % 7
        if (k < 0.64) {
          c.save()
          c.globalAlpha = Math.sin(k * 4.9) * 0.78
          game.glint(size * (k * 0.41 - 0.13), size * 0.1, 5, white)
          c.restore()
        }
      } else if (n === 40 && o.x % 7 < 2) {
        const h = (u * 0.23) % 1
        c.save()
        c.globalAlpha = Math.sin(h * 3.14)
        c.translate(size * 0.38 + 8 * Math.sin(8 * h), size * (h * 0.66 - 0.24))
        c.rotate(u * 2.6)
        game.oval(0, 0, 5, 2, '#bfe950', '#538e35', 0.9)
        c.restore()
      }
      c.restore()
    }
    for (const b of game.sectors)
      if (visible(b, 240) && b.kind === 2) {
        const a = t * 0.74 + b.k * 1.97
        c.save()
        c.translate(b.x + 96 * Math.sin(a * 0.57), b.y + 118 * Math.sin(a) + 5 * Math.sin(7 * a))
        c.rotate(Math.cos(a) * 0.66)
        const w = 1.2 + Math.abs(Math.sin(t * 10 + b.k)) * 2.5
        for (const h of [-1, 1]) {
          c.save()
          c.rotate(h * 0.42)
          game.oval(w * h, -2, w, 5, b.k % 2 ? '#fff590' : '#fff9d8', '#955a43', 1)
          game.oval(w * 0.8 * h, 3, w * 0.66, 3, '#ffc967', '#955a43', 0.9)
          c.restore()
        }
        game.oval(0, 0, 1, 4, '#995743')
        c.restore()
      }
    for (const m of game.items)
      if (!m.used && visible(m, 35)) {
        c.save()
        c.translate(m.x, m.y)
        const h = Math.sin(t * 3 + m.x),
          med = m.n === 10,
          col = med ? '#ff7481' : '#ffed7a'
        if (game.chief) {
          // 首领战仍可拾取物资，保留图标，移除大光晕和闪光。
          sprite(m.n, 0, -2 + h, 25)
          c.restore()
          continue
        }
        game.oval(1, 14, 16 + h, 6, '#4e392f4d')
        glow(0, 0, 33, col + 'a5')
        sprite(m.n, 0, -3 + 3 * h, 36)
        game.glint(13, -15, 4 + 2 * h, '#fffde2')
        c.restore()
      }
    for (const m of stations) {
      if (!visible(m, 112)) continue
      const active = !atlas.route && m === game.beacon(),
        hel = m.code === 'H',
        col = m.done ? '#8affb6' : active ? gold : cyan
      c.save()
      c.translate(m.x, m.y)
      if (game.chief || game.job || game.defense) {
        // 接通电台和撤离都要等战斗或任务结束，暂时只留淡色地标。
        c.globalAlpha *= 0.48
        if (hel) {
          game.rect(-17, -20, 8, 40, white)
          game.rect(9, -20, 8, 40, white)
          game.rect(-10, -4, 20, 8, white)
        } else sprite(m.done ? 23 : 21, 0, 0, 42)
        c.restore()
        continue
      }
      game.oval(0, 5, 65, 65, '#343e5b6e')
      game.oval(0, 0, 63, 63, '#3454798e', '#224368', 4)
      game.oval(0, 0, 57, 57, '#a0f1ff29', '#e6fbffae', 1.4)
      c.save()
      c.rotate(active ? t * 0.4 : 0)
      for (let i = 0; i < 12; i++) {
        c.rotate(TAU / 12)
        c.beginPath()
        c.arc(0, 0, 62, -0.18, 0.18)
        game.stroke(col, 4)
      }
      c.restore()
      if (hel) {
        game.rect(-18, -24, 9, 48, col)
        game.rect(9, -24, 9, 48, col)
        game.rect(-18, -5, 36, 10, col)
        if (game.exitReady) sprite(24, 0, -38, 95)
      } else {
        glow(0, 0, 63, col + '58')
        game.oval(1, 22, 22, 7, '#0b294276')
        sprite(m.done ? 23 : 21, 0, -3 + Math.sin(t * 2) * 2, 62)
      }
      if (game.interact > 0 && active) {
        c.beginPath()
        c.arc(0, 0, 65, -TAU * 0.25, TAU * (game.interact - 0.25))
        game.stroke('#55f3b2', 6)
      }
      game.text(m.done ? '已接通' : m.title, 0, -76, col)
      c.restore()
    }
    c.restore()
  }
  Object.assign(game, { freeTerrain, camera, glow, sprite, visible, asphalt, streetProps, ground })
}
