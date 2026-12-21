'use strict'

const { roundPath, ellipsePath, createSurface } = require('./canvas')
function paintSite(c, i) {
  const K = '#172440',
    W = '#fffef2',
    H = '#ffffff9c',
    D = '#28305455',
    B = '#763633'
  const [A, Y, O, R, L, T, U, G, S, M, F, N, J] = [
    'fffef8 fff2bc e7a55e',
    'fff884 ffcd18 eb770b',
    'ffbc42 ff7613 c93618',
    'ff8275 ff3932 b71d34',
    '8cfaff 1eb8ff 1764bb',
    '80fffb 0cdbd5 038399',
    '64c8ff 2384ff 243fc1',
    'bafe57 64cb18 13994e',
    'ffffff e7f5ff 93b3d1',
    '94a6c5 4c6077 2b324e',
    'ffffff fcf6e8 d8d5b9',
    'ffb04a d87121 9a4021',
    'fffbd2 ffe596 e19749'
  ].map((x) => x.split(' ').map((t) => '#' + t))
  c.lineJoin = c.lineCap = 'round'
  function grad(y, h, v) {
    if (!Array.isArray(v)) return v
    const a = c.createLinearGradient(0, y, 0, y + h)
    v.forEach((k, j) => a.addColorStop(j * 0.5, k))
    return a
  }
  function fill(v, w = 6, b = K) {
    if (v) {
      c.fillStyle = v
      c.fill()
    }
    if (w) {
      c.strokeStyle = b
      c.lineWidth = w
      c.stroke()
    }
  }
  function box(x, y, w, h, r, v, s, b) {
    c.beginPath()
    roundPath(c, x, y, w, h, r)
    fill(grad(y, h, v), s, b)
  }
  function dot(x, y, r, v, h = r, s = 0, b) {
    c.beginPath()
    ellipsePath(c, x, y, r, h, 0, 0, 6.29)
    fill(grad(y - h, 2 * h, v), s, b)
  }
  function path(a) {
    c.beginPath()
    for (let j = 0; j < a.length; j += 2) c.lineTo(a[j], a[j + 1])
  }
  function poly(a, v, w, b) {
    path(a)
    c.closePath()
    fill(v, w, b)
  }
  function line(a, v, w = 4) {
    path(a)
    fill(null, w, v)
  }
  function at(x, y, r = 0, z = 1) {
    c.save()
    c.translate(x, y)
    c.rotate(r)
    c.scale(z, z)
  }
  function end() {
    c.restore()
  }
  function star(x, y, s, col = W) {
    at(x, y, 0, s)
    poly([0, -1, 0.23, -0.22, 0.86, 0, 0.2, 0.23, 0, 1, -0.24, 0.21, -0.79, 0, -0.23, -0.23], col, 0)
    end()
  }
  function glass(x, y, w, h, cross = false) {
    box(x, y, w, h, 5, L, 5)
    poly([x + 5, y + h * 0.61, x + w * 0.48, y + 4, x + w * 0.76, y + 4, x + 6, y + h - 5], H, 0)
    if (cross) {
      line([x + w * 0.5, y + 4, x + w * 0.5, y + h - 4], W)
      line([x + 3, y + h * 0.54, x + w - 3, y + h * 0.54], W)
    }
  }
  function plant(x, y, s) {
    at(x, y, 0, s)
    for (let j = 0; j < 2; j++) {
      for (let k = -2; k < 3; k++) {
        const a = k * 15,
          b = k * k * 3 - 10
        dot(a, b, 19, j ? G : null, 19, j ? 0 : 9)
      }
      dot(0, 11, 30, j ? '#74d91d' : null, 15, j ? 0 : 9)
    }
    dot(-21, -14, 8, G[0])
    dot(-8, -21, 7, G[0])
    dot(14, -3, 10, '#a1ef25')
    for (let k = 0; k < 5; k++) {
      const a = k * 1.257
      dot(20 + 8 * Math.cos(a), -13 + 8 * Math.sin(a), 6, W)
    }
    dot(20, -13, 5, Y)
    end()
  }
  function tire(x, y, s = 1) {
    at(x, y, 0, s)
    dot(0, 0, 36, M, 36, 6)
    dot(0, 0, 20, S, 20, 4)
    dot(0, 0, 10, M)
    for (let k = 0; k < 12; k++) {
      c.rotate(0.524)
      line([29, -1, 34, 2], K, 4)
    }
    end()
  }
  function fruit(x, y, v, z = 1) {
    at(x, y, -0.22, z)
    dot(0, 0, 16, v, 15, 3, B)
    dot(-6, -6, 4, H)
    line([0, -13, 1, -20], B, 3)
    dot(7, -16, 8, G, 4, 2)
    end()
  }
  function coin(x, y, z, a = 0) {
    at(x, y, a, z)
    dot(0, 4, 25, O, 25, 4, B)
    dot(0, 0, 25, Y, 25, 3.5, B)
    dot(0, 0, 18, Y, 18, 2.5, '#dd7408')
    poly([0, -14, 10, 0, 0, 14, -10, 0], '#d97c0c', 2, '#fffa99')
    star(-16, -14, 8)
    end()
  }
  function shade(x, y, w, h) {
    const p = w / 7
    for (let j = 0; j < 7; j++) {
      const a = x + j * p,
        b = a + (3 - j) * 4,
        v = j % 2 ? F : i === 3 ? G : O
      poly([b, y, b + p - 4, y, a + p, y + h, a, y + h], grad(y, h, v), 3)
      box(a, y + h - 6, p, 19, 8, v, 3)
    }
  }
  function plus(x, y, r) {
    at(x, y, 0, r)
    poly(
      [
        -12, -33, 12, -33, 12, -12, 33, -12, 33, 12, 12, 12, 12, 33, -12, 33, -12, 12, -33, 12, -33, -12,
        -12, -12
      ],
      grad(-33, 66, R),
      3,
      '#b31828'
    )
    end()
  }
  if (i < 4) {
    const roof = [O, T, U, G][i]
    dot(161, 275, 149, '#172a473a', 24)
    box(43, 143, 234, 136, 9, i === 0 ? A : F, 7)
    box(46, 156, 228, 29, 3, D, 0)
    box(39, 264, 242, 18, 5, S, 5)
    if (i < 2) {
      for (const x of [61, 210]) glass(x, 188, 49, 52, true)
      if (i === 0) {
        for (const x of [58, 207]) {
          box(x, 239, 56, 13, 5, N, 3)
          for (let k = 0; k < 5; k++) dot(x + 6 + 11 * k, 239 - (k % 2) * 5, 6, k % 2 ? Y : G)
        }
        box(121, 173, 78, 97, 4, N, 5)
        glass(132, 184, 56, 33, true)
        box(138, 227, 46, 26, 3, N, 3, B)
        dot(133, 233, 6, Y, 6, 3)
      } else {
        for (const x of [55, 203]) box(x, 248, 64, 10, 3, R, 0)
        for (const s of [-1, 1]) {
          glass(s < 0 ? 118 : 160, 179, 42, 90)
          box(156 + s * 10, 211, 8, 22, 4, F, 2)
        }
      }
      box(107, 265, 106, 25, 5, S, 5)
      line([116, 272, 203, 272], W, 4)
      plant(62, 266, 0.94)
      plant(258, 266, 0.94)
    }
    if (i === 0) {
      poly([66, 50, 254, 50, 292, 154, 28, 154], O[2], 9)
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 9; b++) {
          const w = 20 + a * 1.7,
            x = 160 + (b - 4.5) * w,
            y = 43 + 25 * a
          box(x, y, w + 2, 41, 9, O, 2.8, '#993326')
        }
      for (const x of [35, 258]) box(x, 120, 27, 40, 8, O, 3, '#993326')
      box(55, 38, 210, 22, 10, O, 5)
      line([72, 45, 155, 45], H, 4)
      for (const x of [87, 123, 159, 195]) line([x, 40, x, 55], '#bb441c', 3)
      box(212, 39, 36, 62, 5, N, 4)
      line([214, 64, 246, 64], B)
      line([214, 82, 246, 82], B)
      box(205, 21, 50, 30, 6, A, 5)
      box(213, 27, 34, 12, 4, B, 0)
      poly([85, 160, 160, 81, 235, 160], grad(86, 82, Y), 5)
      const a = [78, 158, 160, 78, 242, 158]
      line(a, K, 21)
      line(a, W, 12)
      dot(160, 134, 22, L, 22, 5)
      line([160, 115, 160, 153], W)
      line([140, 134, 180, 134], W)
    }
    if (i === 1 || i === 3) {
      box(50, 39, 220, 77, 21, roof)
      poly([50, 64, 270, 64, 296, 150, 290, 171, 30, 171, 24, 150], grad(64, 104, roof))
      for (let a = 0; a < 8; a++) {
        const x = 52 + 27 * a,
          u = 28 + 33 * a
        poly(
          [x, 63, x + 26, 63, u + 32, 148, u, 148],
          grad(60, 100, roof),
          2.6,
          i === 1 ? '#087a91' : '#257839'
        )
      }
      line([58, 53, 255, 53], H, 6)
      if (i === 1) {
        dot(160, 126, 56, T, 53, 6)
        dot(160, 131, 51, F, 46, 4)
        plus(160, 131, 1.06)
        line([156, 102, 156, 118], H, 4)
      }
    }
    if (i === 2) {
      poly([42, 155, 160, 80, 275, 155], F[1], 6)
      for (let a = 0; a < 10; a++) {
        const h = (x) => Math.abs(x - 160) * 0.37
        const x = 56 + a * 20,
          u = 31 + a * 25
        poly(
          [x, 26 + h(x), x + 20, 26 + h(x + 20), u + 25, 116 + h(u + 25), u, 116 + h(u)],
          grad(27, 139, U),
          3
        )
      }
      const a = [28, 165, 160, 115, 284, 165]
      line(a, K, 18)
      line(a, U[1], 8)
      for (let x = 94; x < 245; x += 16) line([x, 144, x, 176], '#c1a17b', 3)
      box(70, 166, 179, 108, 5, Y, 6)
      for (let k = 0; k < 5; k++) line([74, 181 + k * 17, 245, 181 + k * 17], '#d87a12', 3)
      box(137, 252, 45, 12, 4, M, 3)
      dot(159, 119, 51, U, 51, 7)
      at(159, 119, 0.77)
      line([0, -23, 0, 33], K, 24)
      line([0, -23, 0, 33], S[0], 15)
      dot(0, 29, 12, S, 12, 3)
      dot(0, 29, 5, K)
      poly(
        [-21, -37, -21, -15, -9, -4, 9, -4, 21, -15, 21, -37, 11, -37, 11, -23, 0, -16, -11, -23, -11, -37],
        S[0],
        3
      )
      end()
      box(81, 247, 33, 36, 3, R, 4)
      box(88, 238, 13, 10, 3, S, 3)
      line([88, 272, 107, 255], W, 4)
      tire(244, 245, 1.08)
      tire(275, 269, 0.76)
      plant(51, 267, 0.72)
    }
    if (i === 3) {
      box(51, 151, 215, 114, 4, M)
      glass(64, 165, 65, 97)
      glass(134, 165, 116, 91)
      line([121, 202, 121, 226], W, 5)
      shade(25, 119, 270, 49)
      box(83, 42, 154, 72, 29, F, 6)
      fruit(142, 83, R, 1.61)
      fruit(184, 82, Y, 1.47)
      box(139, 228, 155, 60, 7, N)
      for (let k = 0; k < 5; k++) fruit(160 + k * 28, 225, k < 2 ? R : G)
      for (let k = 0; k < 5; k++) fruit(150 + k * 31, 244, k > 2 ? Y : O)
      box(130, 249, 168, 27, 4, N, 4)
      line([150, 255, 285, 255], H, 3)
      plant(54, 269, 0.74)
    }
  } else if (i === 4) {
    for (const x of [32, 78, 132, 188, 242, 288]) {
      const a = [x, 113, 160 + (x - 160) * 0.51, 211]
      line(a, K, 6)
      line(a, W, 2)
    }
    c.beginPath()
    c.moveTo(23, 128)
    c.bezierCurveTo(17, -13, 303, -13, 297, 128)
    c.quadraticCurveTo(160, 84, 23, 128)
    fill(grad(15, 117, R), 7)
    for (let j = 0; j < 5; j++) {
      const x = 23 + j * 55,
        y = 118 + 4 * Math.abs(j - 2)
      c.beginPath()
      c.moveTo(160, 23)
      c.quadraticCurveTo(x + 20, 32, x, y)
      c.quadraticCurveTo(x + 27, 92, x + 55, y)
      c.quadraticCurveTo(x + 35, 32, 160, 23)
      fill(grad(21, 102, j % 2 ? A : R), 3.5)
    }
    for (const x of [28, 80, 135, 185, 240, 292]) dot(x, x < 40 || x > 280 ? 123 : 117, 4, Y, 5, 2)
    line([100, 61, 109, 51, 121, 44], H, 6)
    line([192, 41, 205, 51], H, 5)
    dot(160, 25, 17, R, 8, 4)
    box(87, 193, 146, 104, 8, U, 7)
    poly([87, 205, 112, 169, 210, 169, 233, 205], grad(169, 36, T))
    box(83, 200, 154, 21, 5, L, 5)
    for (const s of [-1, 1]) {
      const x = 160 + s * 48
      poly(
        [x - 9, 297, x - 9, 205, x - 9 - s * 9, 170, x + 9 - s * 9, 170, x + 9, 205, x + 9, 297],
        Y[1],
        4
      )
      box(x - 13, 229, 26, 19, 5, S, 4)
    }
    box(133, 229, 54, 52, 6, A, 4)
    plus(160, 255, 0.59)
    star(58, 215, 16, Y[1])
    star(254, 185, 22, W)
  } else if (i === 5) {
    dot(155, 269, 144, '#19224340', 25)
    box(104, 52, 171, 80, 17, N)
    box(121, 60, 18, 48, 5, M)
    box(20, 106, 273, 153, 26, T, 7)
    box(18, 214, 278, 49, 20, F)
    box(13, 226, 34, 17, 6, Y, 4)
    box(79, 84, 213, 127, 18, A)
    glass(32, 133, 62, 64)
    glass(105, 134, 150, 66)
    box(92, 204, 190, 14, 5, N)
    for (let k = 0; k < 4; k++) {
      const x = 107 + 38 * k
      poly([x, 147, x + 14, 171, x + 28, 147], k % 2 ? Y[1] : R[1], 3)
    }
    coin(151, 191, 0.61)
    coin(126, 193, 0.49)
    coin(232, 194, 0.55)
    box(175, 186, 40, 14, 3, N, 3)
    box(175, 180, 40, 9, 3, Y, 3)
    box(30, 190, 49, 11, 4, T, 4)
    line([37, 139, 67, 139], W, 3)
    dot(38, 219, 9, Y, 9, 3)
    dot(277, 215, 7, R, 8, 3)
    shade(82, 109, 214, 35)
    box(21, 103, 81, 24, 12, F)
    box(46, 67, 72, 34, 9, O)
    box(73, 59, 21, 10, 4, M, 3)
    for (const x of [57, 102]) box(x, 68, 7, 33, 3, F, 2)
    line([70, 75, 88, 75], H)
    tire(70, 251, 0.98)
    tire(236, 251, 0.98)
    coin(191, 65, 1.98, 0.16)
    coin(275, 234, 0.74, -0.37)
    coin(290, 259, 0.63, 0.31)
  } else if (i === 6) {
    dot(160, 275, 135, '#1f21413a', 25)
    for (const s of [-1, 1]) {
      const x = 160 + s * 83,
        j = s < 0 ? L : Y
      box(x - 29, 49, 58, 110, 10, M)
      for (let k = 0; k < 3; k++) box(x - 39, 59 + k * 22, 78, 23, 12, j, 5)
      dot(x, 55, 40, j, 28, 6)
      dot(x, 50, 24, j, 15, 4)
      star(x - 17, 44, 9)
      const a = [x + s * 20, 108, x + s * 47, 132, x + s * 54, 185, x + s * 37, 212]
      line(a, K, 25)
      line(a, j[1], 11)
      box(x - 33, 232, 66, 53, 9, M)
    }
    const z = [105, 51, 139, 63, 161, 31, 180, 68, 212, 47]
    line(z, K, 13)
    line(z, '#24bfff', 8)
    line(z, W, 4)
    box(35, 122, 250, 145, 20, O, 7)
    box(44, 136, 232, 116, 14, M)
    for (let j = 0; j < 5; j++) box(60, 154 + j * 18, 200, 10, 5, K, 0)
    for (const s of [-1, 1]) {
      const x = 160 + s * 85
      box(x - 21, 106, 42, 41, 8, S)
      dot(x, 127, 9, M)
      box(x - 19, 234, 38, 12, 6, s < 0 ? T : Y, 2)
    }
    for (const x of [68, 242]) for (let k = 0; k < 3; k++) line([x + 8 * k, 263, x + 8 * k + 3, 271], K, 3)
    dot(160, 179, 81, Y, 81, 7)
    dot(160, 179, 68, M, 68, 4)
    poly([163, 117, 110, 187, 148, 187, 136, 241, 211, 160, 171, 160, 196, 117], grad(114, 128, Y), 5)
    line([150, 145, 132, 174, 154, 174], W, 5)
    star(211, 113, 17)
  } else if (i === 7) {
    at(160, 160, -0.24)
    box(-113, -86, 222, 192, 10, J)
    poly([-87, -80, -12, -81, -25, -40, 17, -24, 7, 4, -45, 10, -72, 46, -87, 32], '#aad26a', 0)
    poly([92, -17, 63, 0, 43, 42, 26, 35, 19, 96, 92, 96], '#59ccee', 0)
    for (let j = 0; j < 3; j++) {
      const x = -81 + j * 25,
        y = -45 + (j % 2) * 7
      poly([x, y + 27, x + 19, y - 15, x + 37, y + 27], G[2], 2.5, '#297f50')
      poly([x + 10, y + 5, x + 19, y - 15, x + 28, y + 5], W, 0)
    }
    for (const s of [-1, 1]) {
      const x = 105 * s
      box(x - 22, -106, 44, 219, 18, J)
      dot(x, -93, 22, A, 18, 5)
      dot(x, -95, 11, N, 9, 3)
      line([x - 10, -58, x - 10, 74], H, 6)
    }
    dot(48, 56, 26, A, 26, 3, B)
    at(48, 56, 0.6)
    for (let k = 0; k < 4; k++) {
      c.rotate(1.571)
      poly([-6, 0, 0, -22, 6, 0], k === 3 ? R[1] : B, 0)
    }
    dot(0, 0, 4, Y)
    end()
    line([-14, -78, -14, -39, -7, -33], D, 2.4)
    for (const x of [-72, -49, -26]) line([x, 84, x + 17, 84], B, 2)
    for (let j = 0; j < 13; j++) {
      const v = j / 13
      dot(-62 + v * 119, 63 - 82 * v + 24 * Math.sin(v * 6.2), 5, B)
    }
    for (const s of [-1, 1]) {
      const a = [54 + s * 26, -56, 54 - s * 26, -2]
      line(a, B, 20)
      line(a, R[1], 13)
    }
    star(34, -48, 10)
    end()
    coin(58, 240, 1.11)
    star(249, 85, 16)
  } else if (i === 10) {
    for (const s of [1, -1]) {
      const v = s < 0 ? R : G
      at(160 + 61 * s, s < 0 ? 212 : 187, s * 0.25, s < 0 ? 1 : 0.93)
      c.beginPath()
      c.moveTo(-32, -77)
      c.lineTo(-32, -122)
      c.lineTo(32, -122)
      c.lineTo(32, -77)
      c.bezierCurveTo(115, -42, 107, 81, 10, 84)
      c.lineTo(-10, 84)
      c.bezierCurveTo(-107, 81, -115, -42, -32, -77)
      fill(grad(-96, 171, S), 9)
      c.beginPath()
      c.moveTo(-64, -33)
      c.bezierCurveTo(-20, -10, 23, -58, 64, -33)
      c.bezierCurveTo(92, 10, 61, 72, 6, 72)
      c.lineTo(-6, 72)
      c.bezierCurveTo(-61, 72, -92, 10, -64, -33)
      fill(grad(-43, 120, v), 4, v[2])
      box(-43, -129, 86, 27, 9, T, 6)
      dot(0, -126, 41, S, 12, 5)
      dot(0, -125, 28, '#47617f', 7, 3)
      line([-23, -93, -23, -78], W, 7)
      for (const [x, y, r] of [
        [-18, -148, 10],
        [17, -169, 15],
        [1, -73, 10],
        [-16, -50, 5],
        [-41, -14, 9],
        [45, 18, 7],
        [-34, 42, 5]
      ]) {
        dot(x, y, r, v, r, 3, v[2])
        dot(x - r * 0.23, y - r * 0.4, r * 0.29, W)
      }
      if (s < 0) {
        c.beginPath()
        c.moveTo(0, 43)
        c.bezierCurveTo(-66, -1, -17, -22, 0, 1)
        c.bezierCurveTo(17, -22, 66, -1, 0, 43)
        fill(W, 0)
      } else {
        at(8, 0)
        c.beginPath()
        c.moveTo(-18, 33)
        c.quadraticCurveTo(-41, -10, 29, -12)
        c.quadraticCurveTo(35, 40, -18, 33)
        fill(W, 0)
        line([-20, 38, 11, 7], v[2], 5)
        end()
      }
      line([-64, -44, -51, -57, -42, -61], W, 7)
      star(49, -43, 15)
      end()
    }
  } else if (i === 11) {
    at(160, 160, 0.39, 0.947)
    box(-35, -146, 70, 47, 11, Y, 8)
    line([-25, -135, 16, -135], W, 6)
    box(-85, -112, 170, 246, 29, M, 10)
    box(-73, -92, 146, 200, 16, T, 6)
    for (let k = 0; k < 4; k++) {
      const y = -78 + k * 45
      box(-58, y, 116, 38, 9, k === 0 ? L : G, 4, '#125474')
      line([-48, y + 7, 44, y + 7], H, 4)
    }
    for (const a of [-111, 105]) {
      box(-86, a, 172, 33, 12, L, 7)
      line([-73, a + 9, 30, a + 9], W, 5)
      box(44, a + 8, 26, 10, 5, U, 0)
    }
    poly([-5, -68, -56, 17, -10, 17, -19, 85, 55, -18, 14, -18, 39, -68], grad(-68, 145, A), 8)
    star(-64, -87, 20)
    end()
    star(251, 221, 21, T[0])
    star(55, 86, 15, L[0])
  } else if (i === 12) {
    for (const s of [1, -1]) {
      c.save()
      if (s === 1) {
        c.translate(320, 0)
        c.scale(-1, 1)
      }
      const v = s < 0 ? R : U
      const rod = [112, 44, 209, 281]
      line(rod, K, 25)
      line(rod, S[2], 12)
      line([109, 45, 205, 278], W, 4)
      line([194, 243, 210, 283], K, 32)
      line([194, 243, 210, 283], v[1], 17)
      c.beginPath()
      c.moveTo(111, 47)
      c.bezierCurveTo(71, 17, 60, 68, 12, 53)
      c.lineTo(37, 120)
      c.lineTo(18, 176)
      c.bezierCurveTo(75, 205, 86, 125, 152, 147)
      c.closePath()
      fill(grad(44, 139, v), 9)
      line([29, 67, 52, 67, 86, 51, 102, 52], H, 6)
      poly([53, 95, 87, 87, 82, 65, 127, 97, 98, 139, 94, 119, 60, 128], W, 3, v[2])
      line([112, 55, 145, 137], v[0], 7)
      dot(105, 37, 21, Y, 21, 7)
      star(99, 30, 9)
      end()
    }
    dot(161, 162, 20, Y, 20, 6)
    dot(161, 162, 7, N)
  } else if (i === 13) {
    at(160, 160, -0.79, 0.91)
    box(-171, -36, 285, 72, 13, M, 10)
    for (let k = -158; k < 99; k += 24) {
      line([k, -34, k + 21, 34], K, 23)
      line([k, -34, k + 21, 34], S[1], 12)
      line([k + 3, -27, k + 7, -12], W, 7)
    }
    poly([99, -56, 108, -75, 144, -75, 158, -41, 158, 41, 144, 76, 108, 76, 99, 54], grad(-78, 156, S), 10)
    poly([103, -39, 157, -39, 157, 26, 103, 26], grad(-44, 72, M), 6)
    line([114, -65, 134, -65], W, 7)
    line([110, -31, 144, -31], H, 5)
    end()
    at(121, 192, -0.17, 0.903)
    const face = [-108, -54, 0, -111, 108, -54, 108, 54, 0, 111, -108, 54]
    at(0, 19)
    poly(face, grad(-87, 182, M), 10)
    end()
    poly(face, grad(-107, 248, S), 10)
    poly([-98, -50, 0, -101, 98, -50, 73, -36, 0, -78, -78, -34], W, 0)
    poly([-103, 52, -73, 38, -4, 79, -4, 103], S[2], 0)
    poly([0, 103, 0, 78, 79, 39, 102, 51], '#7092b8', 0)
    dot(0, 0, 66, M, 66, 8)
    dot(0, 7, 50, K)
    line([-45, -30, -19, -48, 7, -49], S[2], 6)
    star(-75, -52, 21)
    star(85, 27, 15)
    end()
  } else {
    const open = i === 9
    for (let j = 0; j < 12; j++) {
      const a = j * 0.524
      at(160, 170, a)
      poly([-20, 0, 0, -142, 20, 0], '#ffdc473f', 0)
      end()
    }
    dot(158, 259, 127, '#73272442', 26)
    box(49, open ? 32 : 86, 222, open ? 152 : 108, 42, Y, 8, B)
    const u = open ? 51 : 105
    box(67, u, 186, 99, 29, open ? '#763329' : N, 4, B)
    for (let j = 0; j < 3; j++) line([82, u + 25 + j * 23, 238, u + 25 + j * 23], B, 3)
    if (open) {
      for (let j = 0; j < 11; j++) coin(72 + ((j * 33) % 177), 126 + Math.cos(j * 2) * 11, 0.94, j * 0.4)
      coin(145, 86, 0.95, 0.34)
      coin(215, 69, 0.78, -0.42)
    } else {
      for (const x of [88, 205]) box(x, u - 16, 27, 77, 7, Y, 4, B)
      line([117, 96, 203, 96], H, 5)
    }
    box(46, 158, 228, 113, 15, Y, 8, B)
    box(63, 175, 194, 77, 8, N, 4, B)
    for (let j = 0; j < 2; j++) line([64, 198 + j * 24, 257, 198 + j * 24], B, 3)
    for (const x of [85, 209]) {
      box(x, 172, 26, 93, 6, Y, 4, B)
      line([x + 6, 181, x + 6, 246], H)
      dot(x + 13, 249, 6, Y, 6, 2, B)
      dot(x + 13, 190, 5, Y, 5, 2, B)
    }
    for (const x of [61, 260]) box(x - 10, 239, 19, 26, 4, Y, 3, B)
    for (let j = 0; j < 3; j++) line([118, 218 + j * 12, 136 + j * 2, 218 + j * 12], '#963b20', 2)
    box(36, 149, 248, 31, 8, Y, 5, B)
    line([74, 155, 233, 155], W, 4)
    for (const x of [60, 260]) dot(x, 164, 7, Y, 7, 3, B)
    at(160, 183)
    poly([-53, -18, -30, -43, 30, -43, 53, -18, 49, 16, 0, 56, -49, 16], grad(-40, 98, Y), 6, B)
    poly([-38, -11, -20, -28, 21, -28, 38, -11, 0, 37], grad(-28, 65, L), 4)
    poly([-32, -9, 0, -25, 32, -9], T[0], 0)
    poly([-17, -9, 17, -9, 0, 31], U[2], 0)
    star(-16, -15, 14)
    end()
    if (open) {
      coin(242, 259, 1.04, -0.4)
      coin(272, 268, 0.82, 0.25)
      coin(65, 266, 0.84)
    }
    star(73, 91, 26, Y[0])
    star(248, 76, 17)
    star(196, 230, 12)
  }
}

function makeSiteArt(i, createCanvas = createSurface) {
  const cv = createCanvas(320, 320)
  paintSite(cv.getContext('2d'), i)
  return cv
}
module.exports = { paintSite, makeSiteArt }
