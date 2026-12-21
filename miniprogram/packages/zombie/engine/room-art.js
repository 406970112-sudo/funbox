'use strict'

const { roundPath, ellipsePath } = require('./canvas')
function paintRoom(c, kind, opened) {
  const k = kind,
    [a, b, d, h] = opened,
    home = !k,
    med = k === 1,
    shop = k === 3,
    fix = k === 2
  const I = '#372837',
    W = '#fff9e5',
    Y = '#ffbe25',
    O = '#f77b24',
    R = '#ed4941',
    A = '#45c2af',
    M = '#344a64',
    G = '#a3bbcc',
    F = '#657992',
    D = '#273347',
    S = '#37243646',
    L = '#ffffff94',
    U = '#fff'
  const [trim, wall, floor, grout, cap] = [
    ['#b9512a', '#ffce72', '#edac60', '#b46c40', '#ff9954'],
    ['#208a8a', '#caf7f2', '#ccf3df', '#86bfb9', '#77dccf'],
    ['#405372', '#8191a9', '#a0b3bb', '#66788d', '#667f9a'],
    ['#07927a', '#ffe3a2', '#f9e3b0', '#ddae78', '#49d3a0']
  ][k]
  const sides = [-1, 1],
    paint = [O, '#60c6fa', '#8bd040', R, Y, '#9177ed']
  function ink(f, o, w) {
    if (f) {
      c.fillStyle = f
      c.fill()
    }
    if (o) {
      c.strokeStyle = o
      c.lineWidth = w
      c.stroke()
    }
  }
  function box(x, y, w, v, r, f, o = I, l = 2) {
    c.beginPath()
    roundPath(c, x, y, w, v, r)
    ink(f, o, l)
  }
  function spot(x, y, r, s, f, o = I, w = 1.6) {
    c.beginPath()
    ellipsePath(c, x, y, r, s, 0, 0, 7)
    ink(f, o, w)
  }
  function path(p, f, o = I, w = 2) {
    c.beginPath()
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1])
    if (f) c.closePath()
    ink(f, o, w)
  }
  function line(x, y, u, v, f, w = 2) {
    path([x, y, u, v], 0, f, w)
  }
  function at(x, y, fn, rot = 0, s = 1) {
    c.save()
    c.translate(x, y)
    c.rotate(rot)
    c.scale(s, s)
    fn()
    c.restore()
  }
  function grad(y, v, t, b) {
    const g = c.createLinearGradient(0, y, 0, y + v)
    g.addColorStop(0, t)
    g.addColorStop(1, b)
    return g
  }
  function block(x, y, w, v, f, r = 5, q = 4) {
    box(x, y, w, v, r, f)
    if (w >= 15 && v >= 12) {
      box(x + 1, y + 1, w - 2, v - 2, r, grad(y, v, '#ffffff33', '#66253720'), 0)
      line(x + 2.6, y + r, x + 2.6, y + v - r, '#fff9d945', 1.6)
      line(x + w - 2.4, y + r, x + w - 2.4, y + v - r, '#5b242622', 2)
    }
    box(x + 1, y + v - q - 1, w - 2, q, r, S, 0)
    line(x + r, y + 2.6, x + w - r, y + 2.6, L, 2.2)
  }
  function shade(y = 48, r = 48) {
    box(7 - r, y - 27, r * 2, 38, 11, '#49302d21', 0)
    spot(5, y, r, 9, S, 0)
    spot(0, y, r * 0.79, 5, S, 0)
  }
  function stud(x, y) {
    spot(x, y, 2.4, 2.4, G, I, 1)
    line(x - 1, y + 1, x + 1, y - 1, F, 1)
  }
  function lamp(x, y, co) {
    box(x - 12, y - 2, 24, 20, 6, S, 0)
    block(x - 9, y - 6, 18, 18, F, 4)
    spot(x, y, 6, 6, co)
    spot(x - 1.7, y - 1.8, 2, 2, U, 0)
  }
  function cross(x, y, r, f = R) {
    box(x - r, y - r / 3, 2 * r, r / 1.5, 1, f, 0)
    box(x - r / 3, y - r, r / 1.5, 2 * r, 1, f, 0)
  }
  function stripe(x, y, w) {
    box(x, y, w, 9, 1, Y, I, 1.4)
    for (let i = 1; i < w - 12; i += 13)
      path([x + i, y + 8, x + i + 5, y + 1, x + i + 11, y + 1, x + i + 6, y + 8], I, 0)
  }
  function pot(x, y) {
    at(x, y, () => {
      spot(2, 4, 15, 5, S, 0)
      path([-12, -15, -8, 3, 8, 3, 12, -15], O)
      block(-14, -17, 28, 7, '#f5b057', 3, 2)
      for (let j = -2; j < 3; j++)
        at(
          0,
          -16,
          () => {
            spot(0, -8, 5, 12, j % 2 ? '#48ba59' : '#99df46')
            line(0, -6, 0, -15, '#348743', 1.3)
          },
          j * 0.64
        )
    })
  }
  function jar(x, y, n, bottle) {
    const f = paint[n % 6]
    if (bottle) box(x - 3, y - 22, 6, 8, 1, f, I, 1.2)
    box(x - 5, y - 16, 10, 16, 3, bottle ? f : W, I, 1.4)
    box(x - 4.5, y - 1 - (bottle ? 11 : 10), 9, 6, 1, bottle ? W : f, 0)
    if (med) cross(x, y - 8, 2.5, U)
    if (shop) spot(x, y - 9, 2.5, 2.5, f, 0)
    if (!bottle) box(x - 5, y - 18, 10, 4, 1, f, I, 1.25)
    line(x - 2, y - 13, x - 2, y - 8, L, 1.7)
  }
  function wrench(x, y, rot, s = 1) {
    at(
      x,
      y,
      () => {
        box(-3, -9, 6, 25, 3, G, I, 1.6)
        spot(0, 14, 3.6, 3.6, G)
        spot(0, 14, 1.45, 1.45, I, 0)
        path([-7, -10, -4, -17, -3, -10, 3, -10, 4, -17, 7, -10, 5, -5, 0, -2, -5, -5], G, I, 1.6)
        line(-1, 0, -1, 10, L, 1.3)
      },
      rot,
      s
    )
  }
  c.save()
  c.lineJoin = c.lineCap = 'round'
  box(5, 13, 350, 364, 12, S, 0)
  box(6, 6, 348, 364, 11, trim, I, 3)
  c.save()
  box(17, 80, 326, 279, 4, grout, 0)
  c.clip()
  const w = home ? 84 : fix ? 54 : 40.75,
    v = home ? 23 : fix ? 46 : 34
  for (let j = 0; j < 13; j++)
    for (let i = -1; i < 9; i++) {
      const x = 17 + i * w + (home && j % 2 ? 42 : 0),
        y = 81 + j * v
      box(x + 0.5, y + 0.55, w - 1, v - 1.1, 2, L, 0)
      box(x + 0.5, y + 2.4, w - 1, v - 3, 2, floor, 0)
      if ((i + j) % 2)
        box(
          x + 1,
          y + 1,
          w - 2,
          v - 2,
          1,
          home ? '#ffda883b' : fix ? '#e4f5ff29' : med ? '#fafffff0' : '#fffbe2cc',
          0
        )
      if (home) {
        if ((i + j) % 3 === 1) {
          line(x + 21, y + 14, x + 45, y + 14, '#a55f2944', 1.2)
          line(x + 25, y + 17, x + 40, y + 17, '#ffdc9f74', 1)
        }
        line(x + 9, y + 7, x + 48, y + 7, '#a35e2c36', 1.2)
        spot(x + 59, y + 13, 6, 1.4, '#a35e2c42', 0)
      }
      if (fix) for (const u of [5, 49]) spot(x + u, y + 6, 1.6, 1.6, '#56667b', 0)
    }
  box(17, 80, 326, 280, 2, grad(81, 64, S, '#43262600'), 0)
  path([17, 80, 343, 80, 343, 352, 330, 352, 330, 109, 24, 109, 24, 352, 17, 352], S, 0)
  if (!fix) {
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        c.save()
        c.translate(128 + i * 51 + j * 16, 99 + j * 55)
        path([0, 0, 46, 0, 61, 49, 15, 49], home ? '#fff6ad45' : '#fffefb36', 0)
        c.restore()
      }
  } else for (const s of sides) at(180 + s * 36, 94, () => stripe(0, 0, 251), Math.PI / 2)
  c.restore()
  block(13, 9, 334, 85, wall, 5, 9)
  for (let i = 0; i < 18; i++) {
    const x = 18 + i * 19
    if (fix) for (let y = 28; y < 86; y += 11) spot(x, y, 1.3, 1.3, M, 0)
    else line(x, 19, x, 81, home ? '#ff9a4454' : '#ffffff89', home ? 7 : 2)
  }
  block(15, 69, 330, 23, trim, 2)
  line(21, 75, 338, 75, cap, 4)
  block(6, 6, 348, 14, cap, 6)
  if (home) {
    block(122, 24, 116, 55, O, 5)
    box(130, 28, 100, 42, 3, grad(28, 42, '#54baf8', '#c5faff'))
    for (const x of [149, 201])
      for (let j = -1; j < 2; j++) spot(x + j * 9, 50 + 4 * Math.abs(j), 9, 7, U, 0)
    for (const x of [142, 155, 187, 207, 218]) spot(x, 68, 13, 8, '#8dd544', 0)
    line(180, 29, 180, 72, W, 4)
    line(133, 49, 229, 49, W, 3)
    block(119, 70, 122, 9, W, 3, 2)
    for (const s of sides)
      at(180 + 50 * s, 23, () => {
        c.scale(s, 1)
        path([-18, 2, -7, 33, -13, 48, 12, 48, 6, 34, 13, 2], A)
        line(-2, 6, 1, 24, '#9ff5dd', 3)
        block(-8, 29, 15, 6, Y, 3, 2)
      })
    for (let j = 0; j < 4; j++) {
      const x = 46 + 18 * j
      line(x, 30, x, 50, I, 4)
      spot(x, 50, 6, 8, j % 2 ? G : Y)
    }
    block(36, 25, 74, 7, '#a75a36', 3, 2)
    block(250, 31, 60, 9, O)
    for (const x of [263, 286]) {
      line(x + 8, 40, x + 8, 43, I, 2)
      spot(x + 17, 51, 6, 5, W)
      block(x, 43, 17, 16, x > 270 ? R : W, 3)
    }
  } else if (med) {
    block(110, 26, 140, 40, M, 7)
    for (const s of sides)
      at(180 + s * 48, 46, () => {
        path([-20, 1, -9, 1, -5, -9, 1, 10, 5, 1, 20, 1], 0, '#72ffce', 2.3)
      })
    block(158, 22, 44, 46, U, 9)
    cross(180, 44, 15)
    for (const x of [40, 261]) {
      block(x, 28, 60, 13, U)
      for (const j of [8, 47]) line(x + j, 31, x + j, 38, G)
      for (let j = 0; j < 5; j++) line(x + 16 + j * 7, 50, x + 16 + j * 7, 56, trim, 3)
    }
  } else if (fix) {
    stripe(35, 28, 85)
    stripe(240, 28, 85)
    for (const x of [37, 246]) {
      block(x, 47, 77, 11, F, 5)
      for (const j of [7, 59]) block(x + j, 43, 10, 18, G, 2)
    }
    block(129, 25, 102, 46, M, 6)
    wrench(180, 48, -0.83, 1.24)
    wrench(180, 48, 0.83, 1.24)
    for (const x of [142, 218]) for (let i = 0; i < 3; i++) spot(x, 36 + i * 10, 3, 3, i ? Y : R)
  } else {
    for (let i = 0; i < 14; i++) block(17 + i * 23.3, 17, 23.6, 31, [trim, W, O, W][i % 4], 7)
    for (let j = 0; j < 3; j++) {
      const x = 151 + j * 29
      line(x, 45, x, 53, I, 2)
      spot(x, 63, 10, 10, [R, Y, '#89d13f'][j])
      spot(x + 3, 54, 5, 2, A)
      spot(x - 3, 60, 2, 2, W, 0)
    }
  }
  for (const x of [17, 345]) {
    block(x - 10, 5, 20, 16, cap, 4)
    stud(x, 12)
  }
  for (const s of sides) {
    block(s < 0 ? 6 : 338, 16, 16, 347, cap, 6, 9)
    block(s < 0 ? 5 : 227, 349, 128, 23, trim, 5, 6)
    block(s < 0 ? 5 : 227, 343, 128, 15, cap, 5)
  }
  for (const x of [14, 346]) {
    for (let y = 42; y < 344; y += 53) line(x - 7, y, x + 7, y, I, 1.2)
    for (const y of [22, 175, 335]) stud(x, y)
  }
  for (const x of [30, 330]) lamp(x, 354, fix ? Y : home ? '#fff0a6' : '#a1ffeb')
  for (let j = 0; j < 3; j++) block(133 - 4 * j, 349 + j * 10, 94 + 8 * j, 14, j ? grout : cap, 4, 3)
  for (const x of [129, 231]) {
    block(x - 7, 337, 14, 35, cap, 4)
    block(x - 9, 336, 18, 13, fix ? Y : trim, 4)
    stud(x, 342)
  }
  for (let i = -3; i <= 3; i++) line(180 + i * 12, 352, 180 + i * 12, 357, I, 1)

  function handle(x, y, w = 17) {
    box(x - w / 2, y - 2, w, 5, 2, G, I, 1.3)
    line(x - w / 2 + 2, y - 0.8, x + w / 2 - 2, y - 0.8, W, 1)
  }
  function hinge(x, y, v, s, f) {
    at(x, y, () => {
      c.scale(s, 1)
      path([0, 0, 13, 8, 13, v + 9, 0, v], f)
      line(3, 6, 3, v - 2, L)
      line(9, v * 0.4, 9, v * 0.64, I, 3)
    })
  }
  function cabinet() {
    const t = med ? W : shop ? A : '#8cdff0'
    shade()
    block(-41, -53, 82, 104, t, 8, 8)
    box(-36, -46, 72, 89, 5, grad(-46, 84, M, F))
    if (shop) line(-30, -43, 30, -43, '#bcffee', 3)
    for (let j = 0; j < 3; j++) {
      const y = -17 + j * 27
      for (let i = 0; i < 5; i++)
        if (!a || (i + j + k) % 4 === 3) jar(-26 + i * 13, y, i + j * 3, shop || (!med && j === 1))
      block(-34, y, 68, 5, med ? A : G, 2, 1)
    }
    if (a) {
      hinge(-36, -44, 83, -1, t)
      hinge(36, -44, 83, 1, t)
      at(16, 50, () => jar(0, 0, 4, shop), 1.43)
    } else if (home) {
      block(-39, -50, 78, 37, t, 6)
      block(-39, -12, 78, 56, t, 6)
      handle(-17, -22, 26)
      handle(-17, -4, 26)
      at(
        17,
        9,
        () => {
          box(-10, -9, 20, 22, 1, W, I, 1)
          for (let j = 0; j < 3; j++) line(-6, j * 4, 5 - j * 2, j * 4, F, 1.4)
          spot(0, -9, 4, 4, R)
        },
        0.21
      )
      spot(21, -33, 5, 5, Y)
      spot(20, -34, 1.8, 1.8, W, 0)
      block(-1, -40, 11, 9, R, 2, 1)
      spot(3, -36, 1.6, 1.6, Y, 0)
      for (let i = -1; i <= 1; i++) line(13 + i * 6, 36, 15 + i * 6, 33, '#4a92ab', 2)
      path([-35, -45, -8, -45, -31, -17, -35, -17], '#ffffff3f', 0)
      line(-32, 7, -32, 32, L, 3)
    } else {
      for (const s of sides) {
        const x = s * 16
        box(x - 15.7, -39, 31.4, 79, 3, '#bcefff4b', I, 1.4)
        path([x - 15, -28, x + 6, -38, x + 15, -38, x + 15, -30, x - 15, -11], '#ffffff47', 0)
        line(s * 5, -6, s * 5, 11, I, 5)
        line(s * 5, -6, s * 5, 11, G, 2)
      }
      block(-39, -51, 78, 15, med ? W : O, 4)
      if (med) {
        cross(0, -44, 6)
        for (const x of [-20, 20]) line(x - 8, -44, x + 8, -44, A, 3)
      } else for (let i = 0; i < 5; i++) spot(i * 12 - 24, -44, 3, 3, W, 0)
    }
  }
  function tools() {
    shade()
    block(-44, -49, 88, 98, R, 6, 7)
    block(-46, -54, 92, 13, M, 4, 3)
    for (let j = 0; j < 4; j++) {
      const y = -39 + j * 20
      block(-40, y, 80, 17, j === 2 ? '#fa7137' : '#ee4339', 3, 3)
      handle(0, y + 5, 35)
    }
    if (a) {
      box(-37, -38, 74, 19, 3, D)
      for (let j = 0; j < 4; j++) wrench(j * 17 - 25, -28, 0.68, 0.65)
      block(-43, -22, 86, 19, R, 4)
      handle(0, -16, 39)
      box(-39, 8, 78, 25, 3, D)
      for (let j = 0; j < 6; j++) spot(j * 12 - 31, 23, 5, 5, j % 2 ? F : G)
      block(-43, 29, 86, 20, R, 4)
      handle(0, 36, 39)
    } else {
      wrench(0, -49, 1.4, 0.84)
      stripe(-34, 31, 68)
    }
  }
  at(75, 118, fix ? tools : cabinet)
  function kitchen() {
    shade(44, 52)
    block(-45, -26, 90, 73, '#e47b35', 5, 7)
    for (const i of [-42, 1]) {
      block(i, -6, 41, 47, '#ffac50')
      box(i + 6, 0, 29, 32, 3, '#d97734', '#9b4e2b', 1.6)
      spot(i + 21 + (i < 0 ? 12 : -12), 10, 3, 3, Y)
    }
    if (b) {
      box(-42, -7, 83, 47, 3, '#64362d')
      for (let j = 0; j < 3; j++) jar(j * 22 - 21, 33, j + 1, false)
      line(-39, 10, 39, 10, '#ffb654', 3)
      hinge(-43, -9, 45, -1, O)
      hinge(42, -9, 45, 1, O)
    }
    block(-50, -31, 100, 24, W, 5, 7)
    for (let j = 0; j < 2; j++) spot(-28 + j * 51, -20, 18, 6, M)
    block(-43, -43, 33, 24, R, 7, 6)
    handle(-44, -33, 10)
    handle(-10, -33, 10)
    spot(-26, -43, 18, 5, W)
    block(-31, -52, 10, 7, M)
    at(24, -26, () => {
      spot(0, 5, 15, 4, S, 0)
      block(-14, -13, 28, 17, A, 8)
      for (let j = 0; j < 3; j++) line(-10 + j * 10, -9, j * 9 - 11, -26, [O, G, Y][j], 4)
      spot(7, -27, 5, 6, Y)
    })
  }
  function firstAid() {
    shade(41, 48)
    block(-43, -30, 86, 74, W, 8, 7)
    for (const x of [-32, 32]) {
      line(x, -12, x, 37, '#82c3cd', 5)
      line(x, 29, x, 36, M, 5)
      stud(x, 31)
    }
    block(-21, -42, 42, 19, F)
    box(-13, -37, 26, 11, 3, wall)
    if (b) {
      block(-42, -51, 84, 53, W, 6)
      box(-37, -45, 74, 42, 4, '#c7e9e8')
      cross(0, -25, 12)
      box(-40, -6, 80, 27, 3, M)
      for (let j = 0; j < 4; j++) jar(-27 + j * 17, 16, j === 1 ? 0 : 3, false)
      block(-43, 17, 86, 24, W)
      handle(0, 26, 25)
    } else {
      block(-45, -33, 90, 21, R)
      spot(0, 11, 21, 21, U, '#caf3ed', 2)
      cross(0, 11, 17)
      for (const j of sides) block(j * 28 - 5, -24, 10, 20, G, 3)
    }
  }
  function shelves() {
    shade()
    block(-45, -53, 90, 104, fix ? F : trim, 5, 7)
    box(-39, -47, 78, 87, 4, fix ? M : '#925130')
    for (let j = 0; j < 3; j++) {
      const v = -22 + j * 29
      if (fix) {
        if (!j) {
          for (let i = -1; i < 2; i++) if (!b || i) wrench(i * 19, v - 12, b ? 0.75 : 0.14, 0.69)
        } else
          for (let i = -1; i < 2; i++)
            if (!b || i === j - 2) {
              const x = i * 23
              if (j === 1) {
                spot(x, v - 11, 10, 10, I)
                spot(x, v - 11, 5, 5, G)
              } else {
                block(x - 10, v - 17, 20, 18, i ? O : Y, 2)
                line(x - 6, v - 14, x + 6, v - 3, I, 2)
                line(x - 6, v - 3, x + 6, v - 14, I, 2)
              }
            }
      } else
        for (let i = 0; i < 4; i++)
          if (!b || i === j) {
            at(
              i * 18 - 27,
              v - 11,
              () => {
                const f = paint[(i + 2 * j) % 6]
                path([-8, -10, 8, -10, 7, 4, 8, 10, -8, 10, -7, 1], f, I, 1.4)
                spot(0, -1, 5, 5, W, 0)
                spot(0, 0, 3, 3, Y, 0)
                line(-5, 6, 5, 6, L, 1.6)
                line(-5, -7, 4, -7, L, 1)
              },
              b ? 0.3 : 0.07 * (i % 2 ? 1 : -1)
            )
          }
      block(-42, v, 84, 7, fix ? G : O, 2, 2)
      if (!fix) for (const x of [-25, 14]) box(x, v, 11, 6, 1, W, I, 1.2)
    }
    if (b) {
      block(-41, 38, 82, 14, fix ? F : O)
      handle(0, 44, 18)
      if (fix) wrench(-19, 55, 1.3, 0.8)
      else at(-17, 48, () => jar(0, 0, 3, true), -1.4)
    } else if (fix) stripe(-35, 37, 70)
  }
  at(279, 119, home ? kitchen : med ? firstAid : shelves)
  function sofa() {
    shade(40, 52)
    for (const x of [-35, 24]) block(x, 29, 12, 17, '#784235')
    block(-48, -33, 96, 72, '#d85d26', 11, 7)
    for (const i of [-1, 1]) {
      const x = i * 21
      block(x - 22, -41, 44, 44, '#fe8f39', 10, 6)
      for (const h of sides) line(x + 6 * h, -28, x - 6 * h, -16, '#cc553783', 1)
      spot(x, -22, 3, 3, '#cf4a26', '#a94827', 1)
    }
    box(-39, -5, 78, 31, 4, '#6a3931')
    block(-38, -3, 39, 30, '#ffab55', 7)
    if (d) {
      at(
        20,
        15,
        () => {
          block(-18, -11, 36, 22, '#f7dfaa')
          handle(0, 0)
        },
        -0.17,
        0.58
      )
      at(16, -21, () => block(-20, -16, 40, 32, '#ffae53', 8), 0.4)
    } else block(1, -3, 38, 30, '#ffab55', 7)
    for (const x of [-53, 36]) {
      block(x, -19, 17, 53, O, 7)
      block(x, -19, 17, 38, '#ff9b4f', 7)
    }
    at(
      d ? -25 : 24,
      d ? -18 : -9,
      () => {
        block(-13, -13, 26, 26, A, 6)
        path([-8, -1, 0, -9, 8, -1, 0, 7], W, 0)
        spot(0, -1, 3, 3, Y, 0)
      },
      d ? -0.33 : 0.3
    )
  }
  function bed() {
    shade(48, 46)
    line(41, -56, 41, 24, I, 5)
    line(41, -56, 41, 24, G, 2)
    line(29, -56, 50, -56, M, 3)
    block(36, -50, 14, 21, U, 3)
    box(39, -42, 8, 9, 2, '#50cae8', 0)
    path([44, -29, 50, -22, 48, -8, 41, -2], 0, U, 2)
    for (const x of [-30, 30]) spot(x, 48, 6, 6, F)
    block(-39, -49, 78, 97, G, 9, 7)
    block(-35, -46, 70, 84, W, 9)
    at(0, -34, () => block(-24, -12, 48, 27, U, 8), -0.04)
    if (d) {
      box(-32, -15, 64, 43, 5, F)
      for (let j = 0; j < 3; j++) line(-26, 11 * j - 7, 26, 11 * j - 7, M, 3)
      block(-35, -24, 70, 19, A, 7)
      at(14, 16, () => jar(0, 0, 5, false), 1.3)
    } else {
      block(-35, -14, 70, 48, A, 6)
      block(-36, -18, 72, 12, '#9ef7e2', 5)
      for (const x of [-27, 27]) line(x, -3, x, 22, '#d9fff3', 1.5)
      cross(0, 12, 10, W)
    }
    for (const x of [-42, 36]) block(x, -14, 7, 38, '#ddedee', 3)
  }
  function trunk() {
    shade(39, 50)
    if (d) {
      block(-44, -47, 88, 54, F)
      box(-37, -40, 74, 36, 3, M)
      wrench(-4, -25, 1.4)
    }
    block(-45, -10, 90, 53, '#e18219', 5, 6)
    if (d) {
      box(-42, -9, 84, 22, 2, D)
      for (let j = -1; j < 2; j++) spot(j * 19, 4, 8, 7, G)
      block(-42, 11, 84, 31, Y)
    } else block(-47, -31, 94, 35, Y, 6)
    stripe(-39, d ? 16 : -11, 78)
    for (const s of sides) block(23 * s - 6, d ? 21 : -4, 12, 18, G, 2)
    for (const x of [-37, 37]) for (const y of d ? [18, 34] : [-20, 31]) stud(x, y)
    handle(0, 26, 23)
  }
  function counter() {
    shade(43, 50)
    block(-47, -12, 94, 59, A)
    for (let i = 0; i < 7; i++) line(i * 11 - 33, 14, i * 11 - 33, 39, '#299780', 4)
    block(-51, -26, 102, 26, '#ffd57a', 5)
    block(-29, -43, 57, 37, W, 4)
    block(-20, -51, 39, 19, M, 4)
    box(-16, -48, 31, 10, 2, '#64ffb6', 0)
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 5; i++) box(i * 9 - 22, j * 8 - 29, 7, 6, 1, i === 4 ? O : G, I, 1)
    for (const x of [-38, 37]) jar(x, -7, x < 0 ? 1 : 3, true)
    if (d) {
      box(-38, -5, 76, 37, 4, D)
      for (const x of [-33, -12, 9]) box(x, 1, 18, 24, 2, F)
      block(-40, 25, 80, 21, W)
      handle(0, 34)
    } else {
      block(-35, -6, 70, 27, W)
      handle(0, 4, 34)
      spot(0, 13, 2.7, 2.7, M)
      path([18, 15, 32, 15, 27, 32, 21, 30, 16, 32], W, I, 1.4)
    }
  }
  at(276, 276, [sofa, bed, trunk, counter][k])
  if (home) {
    spot(307, 219, 21, 6, S, 0)
    block(292, 199, 32, 21, '#b55b24')
    spot(308, 198, 18, 6, O)
    spot(308, 197, 14, 4, '#ffe6b9')
    for (const x of [302, 314]) spot(x, 196, 6, 3, Y)
    block(316, 185, 14, 17, A)
    spot(323, 185, 7, 3, W)
  }
  if (!fix) pot(39, 225)
  else
    for (let j = 0; j < 2; j++) {
      const y = 219 - 15 * j
      block(24, y, 39, 17, M, 5)
      spot(43, y, 19, 9, F)
      spot(43, y, 10, 5, D)
    }
  if (fix) {
    for (let i = 0; i < 3; i++) spot(309 + Math.sin(i * 3) * 9, 204 + 11 * i, 7 + i * 3, 6, '#2839548e', 0)
    at(
      309,
      211,
      () => {
        block(-13, -18, 27, 31, R, 3)
        block(-12, -23, 9, 6, F, 2)
        block(0, -24, 12, 7, D, 3)
        path([0, -11, -6, 1, 1, 6, 7, 1], Y, I, 1.3)
      },
      0.12
    )
    wrench(280, 220, 1.84, 0.8)
  }
  if (shop)
    for (let j = 0; j < 2; j++) {
      block(301 - 8 * j, 206 - j * 14, 31, 21, '#e4a450')
      line(316 - j * 8, 208 - j * 14, 316 - j * 8, 217 - j * 14, W, 5)
    }
  if (med) {
    block(299, 206, 31, 23, W)
    block(302, 194, 25, 14, A)
    cross(315, 218, 7)
  }
  at(
    75,
    282,
    () => {
      box(-40, -20, 91, 59, 5, S, 0)
      if (h) {
        box(-43, -30, 86, 65, 6, '#62433f', I, 2.7)
        box(-35, -23, 70, 52, 4, grad(-23, 50, '#121527', '#3b374a'))
        for (const x of [-22, 22]) block(x - 2, -14, 5, 43, G, 2)
        for (let j = 0; j < 3; j++) block(-25, -9 + 13 * j, 50, 5, F, 1)
        block(-44, -42, 88, 19, home ? R : fix ? F : med ? W : A)
        line(-35, -35, 35, -35, W, 3)
        for (const x of [-34, 34]) stud(x, -33)
      } else if (home || shop) {
        const f = home ? '#df5142' : '#0aa884'
        for (const x of [-1, 1]) for (let i = -4; i <= 4; i++) line(42 * x, 6 * i, 50 * x, 6 * i, W, 3)
        block(-46, -32, 92, 65, f, 5)
        for (const y of [-20, 19]) for (let x = -27; x <= 27; x += 6) spot(x, y, 1.1, 1.1, '#ffefcb', 0)
        box(-39, -25, 78, 48, 2, 0, '#ffdc8e', 2.4)
        if (shop) {
          path([-20, -15, -13, -15, -7, 7, 15, 7, 20, -9, -11, -9], 0, Y, 4)
          for (const x of [-4, 4, 12]) line(x, -8, x - 1, 6, Y, 2)
          for (const x of [-5, 12]) spot(x, 13, 3, 3, W, 0)
        } else
          for (const x of [-24, 0, 24]) {
            path([x - 11, 0, x, -15, x + 11, 0, x, 15], Y, '#ffdca0')
            path([x - 6, 0, x, -9, x + 6, 0, x, 9], f, 0)
          }
        path([27, 33, 46, 14, 46, 33], S, 0)
        path([26, 33, 46, 14, 27, 15], W, I, 1.6)
      } else {
        block(-40, -31, 80, 63, fix ? M : W)
        if (fix) {
          for (let i = 0; i < 6; i++) box(-30, -22 + i * 7, 60, 4, 2, D, '#93b4bf', 1)
          stripe(-35, 19, 70)
          for (const i of sides) stud(i * 34, -25)
        } else {
          box(-34, -26, 68, 49, 3, '#c8f3e5', '#87cdbf', 2)
          path([-31, -23, -10, -23, -31, 2], '#ffffffe5', 0)
          path([-36, -22, -11, -8, -18, -3, 1, 3, -6, 12, 10, 24], 0, '#579f93')
          path([-11, -8, 8, -9, 21, -18], 0, '#579f93')
          path([22, -32, 40, -12, 40, -32], grout, '#466659')
        }
      }
    },
    h ? 0 : home ? -0.07 : med ? 0.09 : 0
  )
  c.restore()
}

module.exports = { paintRoom }
