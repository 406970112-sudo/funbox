'use strict'
const { tau, clamp, saturate, mix, sweep, span, ellipse, clayPainter } = require('./paint-tools')
function drawBug(ctx, x, y, phase, type, dizzy = false) {
  const c = ctx,
    { bloom, path, oval, globe, shade } = clayPainter(c)
  const ink = ['#696783', '#34334b', '#232036', '#1f1626']
  c.save()
  c.translate(x, y)
  c.rotate(0.057 * Math.sin(15 * phase))
  shade(0.83, 2.46, 8.58, 7.66, 0.31)
  for (const s of [-1, 1]) {
    c.save()
    c.scale(s, 1)
    path(
      (p) => {
        p.moveTo(2, -5)
        p.quadraticCurveTo(2.7, -7, 4.6, -7.5)
      },
      null,
      '#353049',
      0.61
    )
    globe(4.53, -7.46, 0.84, 0.82, ink)
    for (const i of [-1, 0, 1]) {
      const swing = (dizzy ? 1.12 : 0.62) * Math.sin(phase * (dizzy ? 36 : 17) + i * 3 + s * 1.57)
      globe(5.83 - i * i * 0.43, 1 + i * 3 + swing, 1.94, 0.7, ink, 0.48 * i + swing * 0.56)
    }
    c.restore()
  }
  globe(0, 1.56, 6.61, 6.52, ink)
  const shell = type
    ? ['#fff6ac', '#ffce44', '#ffac16', '#e86c08', '#cd4002']
    : ['#ffc9a9', '#ff6655', '#fa3c34', '#d61d2f', '#9d132b']
  for (const s of [-1, 1]) {
    c.save()
    c.scale(s, 1)
    path(
      (p) => {
        p.moveTo(0.26, -0.96)
        p.bezierCurveTo(0.26, -3.93, 4.06, -4.4, 5.64, -1.41)
        p.bezierCurveTo(7.56, 2.34, 5.66, 6.8, 1.6, 7.45)
        p.quadraticCurveTo(0.27, 7.71, 0.25, 6.36)
        p.closePath()
      },
      bloom(s < 0 ? 3.75 : 1.16, -1.16, 8.54, ...shell)
    )
    oval(3.56, 1.26, 1.12, 1.13, '#352039')
    oval(2.23, 4.82, 1.01, 0.96, '#362137')
    oval(5.39, 3.38, 0.57, 0.9, '#51253a', 0.41)
    c.restore()
  }
  shade(0, -1.9, 5.45, 3.09, 0.32)
  globe(0, -4.09, 4.54, 3.55, ink)
  for (const s of [-1, 1]) {
    if (dizzy) {
      c.save()
      c.translate(s * 1.91, -4.48)
      path(
        (p) => {
          p.moveTo(-0.92, -1.03)
          p.lineTo(0.92, 1.03)
          p.moveTo(0.92, -1.03)
          p.lineTo(-0.92, 1.03)
        },
        null,
        '#fff9ef',
        0.68
      )
      c.restore()
    } else {
      oval(s * 1.83, -4.48, 1, 1.28, '#fffefa')
      oval(s * 1.71, -4.39, 0.57, 0.79, '#161327')
      oval(s * 1.69 - 0.2, -4.68, 0.22, 0.27, '#ffffff')
    }
  }
  if (dizzy) oval(0, -2.74, 0.74, 0.63, '#ffaf93')
  else
    path(
      (p) => {
        p.moveTo(-0.9, -2.98)
        p.quadraticCurveTo(0, -2, 0.9, -2.98)
      },
      null,
      '#ffb5a5',
      0.36
    )
  oval(-4.46, -0.49, 0.65, 1.06, 'rgba(255,255,255,0.72157)', 0.47)
  c.restore()
}

function drawClock(ctx, x, y, phase) {
  const c = ctx,
    { wash, path, oval, globe, shade } = clayPainter(ctx)
  const metal = ['#fff9bc', '#ffe06b', '#ffb316', '#e9830e', '#b75b08']
  c.save()
  c.translate(x, y)
  c.rotate(0.091 * Math.sin(phase * 4))
  shade(0.69, 3.69, 8.04, 6.8, 0.27)
  for (const s of [-1, 1]) {
    globe(s * 4.31, 5.96, 0.91, 2.43, metal, -s * 0.52)
    globe(s * 5.01, -5.48, 3.03, 2.27, metal, s * 0.68)
  }
  globe(0, -6.05, 1.36, 1.63, metal)
  globe(0, 0.25, 7.42, 7.32, metal)
  oval(0, 0.26, 5.89, 5.87, wash(0, -5, 0, 6, '#c7730c', '#ffcd47', '#ffe894'))
  oval(0, 0.42, 5.4, 5.42, wash(0, -5, 0, 5, '#f8deb3', '#fffff7', '#fff9e4'))
  for (let i = 0; i < 4; i++) {
    oval(0, -3.97, 0.34, 0.48, '#cc8d55')
    c.rotate(Math.PI / 2)
  }
  path(
    (p) => {
      p.moveTo(0, -2.92)
      p.lineTo(0, 0.26)
      p.lineTo(2.42, 1.68)
    },
    null,
    '#3c3b50',
    0.98
  )
  globe(0, 0.24, 0.8, 0.8, ['#ff9480', '#ff5e4b', '#da2630'])
  oval(-4.8, -6.66, 1.12, 0.46, '#fff8c4', -0.32)
  const k = 0.7 + 0.27 * Math.sin(phase * 6)
  c.translate(5.2, -5.45)
  c.scale(k, k)
  path((p) => {
    p.moveTo(0, -3)
    p.quadraticCurveTo(0.2, -0.2, 2.88, 0)
    p.quadraticCurveTo(0.2, 0.2, 0, 2.88)
    p.quadraticCurveTo(-0.2, 0.2, -2.88, 0)
    p.quadraticCurveTo(-0.2, -0.2, 0, -3)
  }, '#ffffff')
  c.restore()
}
function plush(c, t, pose, lobby = 0, wave = 0, power = 0, air = 0, rig = null) {
  const { path: P, globe: G, oval: O, wash: L, bloom: R, shade: S } = clayPainter(c)
  const smile = pose === 'jump',
    hurt = pose === 'hurt'
  const focus = rig?.focus ?? (pose === 'slide' ? 1 : 0)
  const dive = focus > 0.63,
    brace = pose === 'brace' && !rig
  const wiggle = Math.sin(2.85 * t),
    breath = wiggle * 1.75
  const gait = rig?.gait
  const glide = rig?.glide || 0,
    brake = rig?.brake || 0,
    flutter = rig?.flutter || 0
  const climb = gait?.active || 0,
    effort = gait?.swing || 0
  const palmY = rig?.handY || 0,
    ankleY = rig?.footY || 0
  const charcoal = ['#585b71', '#373b54', '#232840', '#151c32', '#252d46']
  const gold = ['#fff69a', '#ffda3e', '#ffad1d', '#e37b11']
  const front = sweep(air),
    grip = 1 - front
  const yaw = rig?.yaw ?? grip,
    shoulder = rig?.arm ?? grip,
    hip = rig?.leg ?? grip
  const turn = rig?.turn || 0,
    trail = rig?.trail ?? yaw,
    look = rig?.look ?? yaw
  const wind = rig?.wind || 0,
    tuck = rig?.tuck || 0,
    nod = rig?.nod || 0
  const lean = yaw * (7 + 3 * lobby - 12 * glide - 7 * effort) + look * 2 + 1.5 * grip * wiggle
  const restArm = [
    12, 55, 12, 37, 35, 34, 52, 43, 70, 53, 84, 39, 93, 24, 104, 4, 128, 5, 134, 24, 143, 49, 118, 75, 95, 83, 70,
    93, 39, 89, 23, 77, 15, 71, 11, 63, 12, 55,
  ]
  const restLeg = [
    -6, 123, -12, 103, 8, 87, 28, 94, 42, 98, 50, 113, 63, 111, 73, 110, 75, 94, 92, 94, 111, 93, 119, 111, 110,
    127, 101, 146, 64, 151, 37, 148, 11, 146, -2, 138, -6, 123,
  ]
  const openArm = [
    36, 48, 42, 31, 61, 32, 72, 41, 81, 48, 90, 53, 95, 56, 107, 62, 106, 77, 96, 83, 88, 88, 76, 85, 66, 80, 55,
    75, 46, 67, 41, 61, 37, 56, 35, 52, 36, 48,
  ]
  const openLeg = [
    19, 115, 19, 98, 36, 92, 50, 103, 58, 110, 59, 115, 61, 122, 65, 130, 67, 139, 64, 145, 60, 158, 45, 161, 34,
    154, 25, 149, 22, 139, 21, 130, 20, 125, 19, 119, 19, 115,
  ]
  // 四肢轮廓按动作混合，肩膀和肘部运动时，手脚可固定在竹子上。
  function limb(a, b, amount, wx, wy, elbow, leg = false) {
    const xy = []
    const anchors = leg
      ? [0, 0, 0, 0, 0.08, 0.28, 0.46, 0.7, 0.95, 1, 1, 1, 0.92, 0.7, 0.35, 0.12, 0, 0, 0]
      : [0, 0, 0, 0.05, 0.15, 0.44, 0.78, 1, 1, 1, 1, 0.94, 0.62, 0.35, 0.1, 0, 0, 0, 0]
    for (let i = 0; i < 19; i++) {
      const w = anchors[i],
        curl = i > 1 && i < 17 ? 1 - Math.abs(0.49 - w) * 1.95 : 0
      xy.push(
        mix(a[2 * i], b[2 * i], amount) + wx * w,
        mix(a[2 * i + 1], b[2 * i + 1], amount) + wy * w + elbow * curl
      )
    }
    return xy
  }
  function paintShape(points, ink) {
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 6) {
      c.bezierCurveTo(points[i], points[i + 1], points[i + 2], points[i + 3], points[i + 4], points[i + 5])
    }
    c.closePath()
    c.fillStyle = ink
    c.fill()
  }
  c.save()
  if (Math.abs(shoulder) > 0.04) {
    c.save()
    c.globalAlpha *= Math.abs(shoulder)
    S(96 * shoulder, 46, 44, 69, 0.24, -0.05 * shoulder)
    S(
      (113 + (rig?.handX || 0)) * shoulder,
      48 + palmY,
      31,
      26,
      0.33 - 0.15 * (gait?.release || 0),
      -0.23 * shoulder
    )
    c.restore()
  }
  if (Math.abs(hip) > 0.06)
    S((97 + (rig?.footX || 0)) * hip, 124 + ankleY, 34, 15, 0.32 * Math.abs(hip), -0.16 * hip)
  // 转身时，领巾的两端随上一帧方向摆动。
  c.save()
  c.translate(-27 * trail, 38 + breath)
  const tailX = clamp(-145, -(93 + 39 * glide + 12 * climb) * trail - 25 * wind, 145)
  const sway = Math.sin(t * 5.4) * 4.5 + power * 9
  const length = Math.abs(tailX)
  c.scale(tailX > 0 ? -1 : 1, 1)
  c.rotate(
    -0.18 +
      0.05 * wiggle +
      glide * (0.85 + 0.12 * flutter) +
      0.24 * Math.abs(wind) +
      0.18 * (gait?.gaze || 0) -
      0.11 * effort
  )
  c.scale(Math.max(0.02, length / 96), 1)
  P(
    (p) => {
      p.moveTo(2, 3)
      p.bezierCurveTo(-28, -5, -56, 41, -86, 27)
      p.lineTo(-78, 39)
      p.lineTo(-85, 48)
      p.bezierCurveTo(-44, 58, -21, 15, 5, 20)
      p.closePath()
    },
    L(-26, 3, -14, 31, '#d32a30', '#ff6c45', '#ce262a')
  )
  P(
    (p) => {
      p.moveTo(-66, 30)
      p.quadraticCurveTo(-65, 39, -58, 44)
    },
    null,
    '#ffbf76',
    3
  )
  c.rotate(sway * 0.012)
  P(
    (p) => {
      p.moveTo(6, 6)
      p.bezierCurveTo(-12, -37, -54, -2, -96, -28)
      p.quadraticCurveTo(-97, -12, -88, -6)
      p.lineTo(-99, -1)
      p.bezierCurveTo(-69, 26, -38, -2, -3, 21)
      p.closePath()
    },
    L(-57, -24, -61, 17, '#ffa57d', '#ff7451', '#ff4630', '#db272a', '#b11e30')
  )
  P(
    (p) => {
      p.moveTo(-81, -20)
      p.quadraticCurveTo(-84, -4, -75, 7)
      p.moveTo(-74, -18)
      p.quadraticCurveTo(-77, -4, -68, 7)
    },
    null,
    '#ffcc7b',
    3
  )
  P(
    (p) => {
      p.moveTo(-61, -13)
      p.quadraticCurveTo(-38, -10, -25, -11)
    },
    null,
    '#ffad82',
    1.9
  )
  c.restore()
  function arm(dir) {
    const spread = dir * shoulder,
      weight = Math.max(0, spread),
      hidden = Math.max(0, -spread)
    const reach = rig?.handX || 0,
      vertical = palmY
    const elbow =
      breath * 0.6 + nod * (gait || glide || brake ? 0.7 : 5) + 0.52 * palmY + 6 * (gait?.release || 0) - glide * 5
    c.save()
    c.scale(dir, 1)
    if (hidden > 0) {
      const behind = span(hidden, 0, 0.58)
      c.beginPath()
      c.rect(-120, -80, 330, 310)
      // 反向画椭圆，让默认非零环绕裁切也能扣掉身体遮挡的部分。
      c.moveTo(78 * behind, 73)
      ellipse(c, 0, 73, 78 * behind, 80, 0, 0, -tau, true)
      c.closePath()
      c.clip()
      c.translate(-12 * hidden, 2 * hidden)
      c.scale(1 - 0.25 * hidden, 1 - 0.13 * hidden)
    }
    const lift = turn * 16 - 4 * tuck - 11 * dir * wind
    const x = weight * (reach - lobby * 2) - (1 - weight) * turn * 30
    const y = weight * vertical + (1 - weight) * lift
    const shape = limb(openArm, restArm, weight, x, y, elbow)
    if (weight > 0) S(56, 76 + elbow, 46, 15, 0.28 * weight, -0.17)
    paintShape(
      shape,
      L(57, 22 + y * 0.46, 66, 91 + y * 0.54, '#47536c', '#303953', '#19243c', '#121b30', '#2e3b56')
    )
    c.clip()
    c.globalAlpha *= weight
    G(
      114 + x,
      35 + y,
      28,
      32,
      ['#5d6981', '#404965', 'rgba(48,57,84,0.78039)', 'rgba(32,42,66,0.50196)', 'rgba(29,37,61,0)'],
      -0.28
    )
    P(
      (p) => {
        p.moveTo(23, 52)
        p.quadraticCurveTo(34, 41, 48, 50)
      },
      null,
      'rgba(129,147,170,0.26275)',
      3.4
    )
    c.translate(x, y)
    P(
      (p) => {
        p.moveTo(106, 18)
        p.quadraticCurveTo(117, 10, 126, 20)
      },
      null,
      'rgba(148,163,187,0.36078)',
      2.7
    )
    P(
      (p) => {
        p.moveTo(121, 46)
        p.quadraticCurveTo(126, 48, 126, 53)
        p.moveTo(115, 52)
        p.quadraticCurveTo(119, 54, 119, 59)
      },
      null,
      'rgba(17,26,50,0.65882)',
      2
    )
    c.restore()
  }
  function leg(dir) {
    const spread = dir * hip,
      weight = Math.max(0, spread),
      hidden = Math.max(0, -spread)
    c.save()
    c.scale(dir, 1)
    if (hidden > 0) {
      const fold = span(hidden, 0.01, 0.66)
      if (fold >= 1) {
        c.restore()
        return
      }
      c.translate(-42 * fold, 116 * fold)
      c.scale(1 - fold, 1 - fold)
    }
    const x = weight * ((rig?.footX || 0) - lobby * 2) + (1 - weight) * tuck * 10
    const y = weight * ankleY + (1 - weight) * (-tuck * 5 + wind * dir * 3 - turn * 4)
    const shape = limb(
      openLeg,
      restLeg,
      weight,
      x,
      y,
      -tuck * 3 + breath * 0.42 + 0.47 * ankleY - 5 * (gait?.fold || 0) - glide * 9,
      true
    )
    if (weight > 0) S(31, 124, 42, 24, 0.19 * weight, -0.05)
    paintShape(shape, R(20, 99, 57, '#58647b', '#303a53', '#1d263c', '#111a2f', '#202b44'))
    c.clip()
    c.globalAlpha *= weight
    G(92 + x, 111 + y, 24, 28, ['#525f7a', '#36405a', '#202a42', '#172038', 'rgba(24,34,56,0)'], 0.28)
    P(
      (p) => {
        p.moveTo(4, 112)
        p.quadraticCurveTo(15, 96, 32, 103)
      },
      null,
      'rgba(149,168,188,0.27451)',
      3
    )
    c.translate(x, y)
    P(
      (p) => {
        p.moveTo(83, 101)
        p.quadraticCurveTo(91, 95, 100, 101)
      },
      null,
      'rgba(156,167,191,0.27059)',
      2.6
    )
    c.restore()
  }
  // 背向镜头的手脚从身体后方向外伸出，攀爬时两侧交替借力。
  if (climb > 0.001) {
    c.save()
    c.scale(yaw < 0 ? -1 : 1, 1)
    const far = (foot, x, y) => {
      const start = foot ? 115 : 46,
        arc = foot ? 6 : 9
      S(x - 4, y + 15, 24, 16, 0.25 * climb)
      c.beginPath()
      c.moveTo(28, start - 8)
      c.bezierCurveTo(60, start - 11, x - 34, y + arc + 1, x - 15, y - 9)
      c.bezierCurveTo(x - 3, y - 24, x + 18, y - 17, x + 17, y + 2)
      c.bezierCurveTo(x + 16, y + 17, x + 4, y + 21, x - 10, y + 21)
      c.bezierCurveTo(x - 31, y + 21, 63, start + 23, 33, start + 19)
      c.closePath()
      c.fillStyle = L(x - 5, y - 21, x + 4, y + 24, '#515d73', '#313d55', '#142137', '#101b2d')
      c.fill()
      c.save()
      c.clip()
      G(x, y - 1, 17, 18, ['#65728a', '#3c4861', '#21304c', 'rgba(21,33,59,0)'])
      c.translate(x, y)
      P(
        (p) => {
          p.moveTo(-8, -10)
          p.quadraticCurveTo(0, -16, 7, -10)
        },
        null,
        'rgba(143,159,183,0.34902)',
        2.3
      )
      c.restore()
    }
    const footTurn = span(Math.abs(hip), 0.46, 1),
      handTurn = span(Math.abs(shoulder), 0.5, 0.99)
    if (footTurn > 0) far(true, mix(35, rig.backFootX, footTurn), mix(107, rig.backFootY, footTurn))
    if (handTurn > 0) far(false, mix(36, rig.backHandX, handTurn), mix(45, rig.backHandY, handTurn))
    c.restore()
  }
  c.save()
  c.translate(-3 * yaw, breath * 0.74 + nod)
  c.scale(1 + 0.011 * wiggle, 1 - 0.008 * wiggle)
  P(
    (p) => {
      p.moveTo(-52, 20)
      p.bezierCurveTo(-88, 59, -85, 121, -51, 138)
      p.bezierCurveTo(-24, 156, 25, 153, 52, 135)
      p.bezierCurveTo(84, 115, 89, 62, 51, 17)
      p.quadraticCurveTo(4, -5, -52, 20)
      p.closePath()
    },
    R(-19, 55, 109, '#fffef8', '#fffcf3', '#fff7ea', '#eee5d9', '#c2ccd1', '#86a7b6')
  )
  P(
    (p) => {
      p.moveTo(-77, 73)
      p.quadraticCurveTo(-76, 45, -51, 20)
      p.quadraticCurveTo(6, -4, 53, 17)
      p.quadraticCurveTo(75, 39, 78, 64)
      p.bezierCurveTo(63, 78, 34, 66, 12, 65)
      p.quadraticCurveTo(-7, 60, -36, 75)
      p.quadraticCurveTo(-55, 84, -77, 73)
      p.closePath()
    },
    L(-12, 12, 0, 77, '#161e33', '#282f48', '#202941')
  )
  S(3, 39, 74, 20, 0.35)
  c.restore()
  for (const dir of [-1, 1]) if (dir * hip < 0) leg(dir)
  for (const dir of [-1, 1]) if (dir * hip >= 0) leg(dir)
  for (const dir of [-1, 1]) arm(dir)
  c.save()
  c.translate(4 * yaw, breath + nod * 0.65)
  c.rotate(0.047 * yaw)
  P(
    (p) => {
      p.moveTo(-47, 14)
      p.quadraticCurveTo(-9, 4, 64, 10)
      p.quadraticCurveTo(82, 13, 76, 30)
      p.bezierCurveTo(70, 46, 30, 55, -22, 48)
      p.quadraticCurveTo(-54, 45, -54, 29)
      p.quadraticCurveTo(-54, 19, -47, 14)
      p.closePath()
    },
    L(10, 14, 16, 55, '#ad1c29', '#f84129', '#ff6544', '#ee392a', '#bf2534')
  )
  P(
    (p) => {
      p.moveTo(-42, 38)
      p.quadraticCurveTo(-24, 46, 10, 44)
    },
    null,
    '#ff9370',
    2.4
  )
  S(15, 15, 91, 33, 0.38, -0.09)
  S(12, 53, 18, 15, 0.35)
  c.save()
  c.translate(7 * yaw, 49)
  c.rotate(-0.11 * yaw + 0.12 * wind)
  G(0, 2, 12, 12, ['#e78823', '#ab5015', '#a3421e'])
  G(0, 0, 12, 12, gold)
  P((p) => {
    p.moveTo(0, -8)
    p.lineTo(2.6, -3.2)
    p.lineTo(8, -2.4)
    p.lineTo(4, 1.6)
    p.lineTo(4.8, 7)
    p.lineTo(0, 4.6)
    p.lineTo(-4.8, 7)
    p.lineTo(-4, 1.6)
    p.lineTo(-8, -2.4)
    p.lineTo(-2.5, -3)
    p.closePath()
  }, '#fff8be')
  c.restore()
  c.restore()
  // 头部倾向竹竿，领巾保持在脸颊下方。
  c.save()
  c.translate(lean, -39 + breath * 0.72 + glide * (4 + flutter * 2) + nod * 1.2 + (gait?.gaze || 0) * 4)
  c.rotate(
    0.098 * yaw -
      0.16 * lobby +
      0.016 * Math.sin(t * 1.6) +
      (hurt ? -0.19 : 0) -
      wave * 0.1 +
      power * 0.083 +
      0.09 * wind +
      yaw * (0.087 * effort + 0.088 * (gait?.gaze || 0) + glide * (0.112 + 0.024 * flutter))
  )
  for (const s of [-1, 1]) {
    G(s * 69, -55, 31, 31, charcoal)
    G(s * 69, -54, 19.5, 18.4, ['#19213b', '#28293c', '#34314a', '#555069'])
    G(s * 69, -50, 14.5, 12.5, ['#615269', '#473e53', '#39364e'])
  }
  const face = (p) => {
    p.moveTo(-92, 4)
    p.bezierCurveTo(-92, -48, -53, -76, 1, -76)
    p.bezierCurveTo(59, -76, 95, -38, 95, 8)
    p.bezierCurveTo(95, 53, 55, 74, 0, 74)
    p.bezierCurveTo(-58, 74, -92, 47, -92, 4)
    p.closePath()
  }
  P(face, R(-28, -40, 132, '#ffffff', '#fffefb', '#fffdf6', '#fff9ee', '#faf2ea', '#d2d4da', '#afcbd3'))
  c.save()
  c.clip()
  P(
    (p) => {
      p.moveTo(-90, 0)
      p.bezierCurveTo(-89, -42, -52, -73, -2, -73)
      p.quadraticCurveTo(37, -74, 58, -58)
    },
    null,
    'rgba(255,254,242,0.8)',
    4
  )
  const xLook = -9.5 * lobby + 5.6 * look,
    eyeY = -2.4 * lobby + 1.4 * Math.abs(yaw) + (gait?.gaze || 0) * 3.7
  const blink = Math.max(saturate(1 - Math.abs(((t + 1.7) % 4.11) - 3.09) / 0.11), span(focus, 0.045, 0.54))
  for (const s of [-1, 1]) {
    const x = 39 * s + xLook - 1.65 * s * Math.abs(yaw),
      y = eyeY + 2
    c.save()
    c.translate(64 * s + xLook * 0.74, 29)
    c.scale(22, 12)
    O(
      0,
      0,
      1,
      1,
      R(
        0,
        0,
        1,
        'rgba(255,154,134,0.9098)',
        'rgba(255,167,149,0.70196)',
        'rgba(255,200,171,0.14902)',
        'rgba(255,183,172,0)'
      )
    )
    c.restore()
    for (let j = -1; j <= 1; j++)
      O(63 * s + xLook * 0.6 + j * 5.6, 29.5, 1.2, 2.9, 'rgba(241,127,121,0.43922)', 0.45)
    G(x, y, 24.2 - 1.5 * s * yaw, 30.1, ['#545469', '#32374f', '#23263c', '#1b2239', '#252e44'], -s * 0.64)
    c.save()
    c.translate(x - 1.45 * s - 4.2 * lobby + look * 2.25, y - 2.3 - 2 * lobby + (gait?.gaze || 0) * 4.2)
    if (hurt) {
      P(
        (p) => {
          p.moveTo(-7, -6)
          p.lineTo(7, 6)
          p.moveTo(-7, 6)
          p.lineTo(7, -6)
        },
        null,
        '#fff',
        3.5
      )
    } else if (dive) {
      c.scale(-s, 1)
      P(
        (p) => {
          p.moveTo(-8, -9)
          p.lineTo(8, 0)
          p.lineTo(-8, 9)
        },
        null,
        '#fffdf2',
        4.8
      )
    } else if (brace || blink > 0.8 || (wave > 0.6 && s > 0)) {
      P(
        (p) => {
          p.moveTo(-10, 1)
          p.quadraticCurveTo(0, -11, 10, 1)
        },
        null,
        '#fffdf2',
        3.8
      )
    } else {
      c.scale(1, 1 - blink * 0.9)
      G(0, 0, 14.1, 15.4, ['#a6a7b6', '#5b6075', '#232a44', '#1e233b'])
      G(-0.45, -0.65, 13.1, 14.05, ['#2c3043', '#161a27', '#0b1022', '#1a1d31', '#3e4561'])
      P(
        (p) => {
          p.moveTo(-9, 6)
          p.quadraticCurveTo(-2, 14, 6, 8)
        },
        null,
        'rgba(163,168,197,0.41961)',
        1.8
      )
      O(-4.1, -5.8, 4.8, 4.9, '#fff')
      O(5.1, 3.3, 2.24, 2.4, '#fffdfb')
    }
    c.restore()
    P(
      (ctx) => {
        ctx.moveTo(x - 6, -34)
        ctx.quadraticCurveTo(x, -39, x + 7, -34)
      },
      null,
      'rgba(113,100,81,0.46667)',
      3
    )
  }
  c.translate(xLook, 0)
  S(0, 26, 25, 17, 0.09)
  G(0, 20, 24, 18, ['#fffcf1', '#fffcf3', '#fff8ef', '#f0e8e2'])
  P(
    (p) => {
      p.moveTo(-9.4, 10)
      p.bezierCurveTo(-10, 4, 10, 3.8, 9.4, 10)
      p.bezierCurveTo(9, 13, 4, 17, 0, 17)
      p.bezierCurveTo(-4, 17, -9, 13, -9.4, 10)
    },
    L(0, 5, 0, 16, '#5e5967', '#292638', '#1d2035')
  )
  O(-3.2, 8.2, 2.6, 1.25, 'rgba(255,255,255,0.6)', -0.2)
  if (hurt)
    P(
      (p) => {
        p.moveTo(-8, 27)
        p.quadraticCurveTo(0, 19, 8, 27)
      },
      null,
      '#573340',
      2.7
    )
  else if (lobby > 0.4 || smile || dive) {
    P((p) => {
      p.moveTo(-12, 24)
      p.quadraticCurveTo(-5, 28, 0, 23)
      p.quadraticCurveTo(6, 28, 12, 24)
      p.bezierCurveTo(10, 45, -9, 45, -12, 24)
    }, '#4f2632')
    P((p) => {
      p.moveTo(-7.8, 34)
      p.quadraticCurveTo(0, 27.8, 7.7, 34)
      p.quadraticCurveTo(0, 44, -7.8, 34)
    }, '#ff8586')
    P(
      (p) => {
        p.moveTo(0, 16)
        p.lineTo(0, 22)
        p.quadraticCurveTo(-5, 29, -13, 23)
        p.moveTo(0, 22)
        p.quadraticCurveTo(6, 29, 13, 23)
      },
      null,
      '#462836',
      2.65
    )
  } else
    P(
      (p) => {
        p.moveTo(0, 16)
        p.lineTo(0, 22)
        p.quadraticCurveTo(-5, 29, -13, 23)
        p.moveTo(0, 22)
        p.quadraticCurveTo(6, 29, 13, 23)
      },
      null,
      '#462836',
      3.3
    )
  c.restore()
  // 头顶竹芽。
  S(0, -72, 17, 4.2, 0.22)
  c.save()
  c.translate(0, -73)
  c.rotate(0.08 * wiggle + power * 0.33 - 0.41 * wind - 0.2 * effort + yaw * 0.22 * glide * flutter)
  P(
    (p) => {
      p.moveTo(0, 1)
      p.quadraticCurveTo(-2, -8, 5, -16)
    },
    null,
    '#499933',
    4.3
  )
  P(
    (p) => {
      p.moveTo(1, -6)
      p.bezierCurveTo(3, -26, 17, -37, 41, -33)
      p.bezierCurveTo(40, -11, 24, -2, 1, -6)
    },
    L(15, -38, 24, -5, '#eaff74', '#bee72c', '#70c432', '#2b9f46')
  )
  P(
    (p) => {
      p.moveTo(4, -9)
      p.quadraticCurveTo(14, -19, 32, -28)
    },
    null,
    '#e6f591',
    2
  )
  P(
    (p) => {
      p.moveTo(0, -5)
      p.bezierCurveTo(-3, -22, -16, -27, -33, -25)
      p.bezierCurveTo(-32, -10, -21, -1, 0, -5)
    },
    L(-8, -25, -14, -5, '#d4f95a', '#a8df31', '#42a741')
  )
  P(
    (p) => {
      p.moveTo(-3, -7)
      p.quadraticCurveTo(-15, -17, -26, -20)
    },
    null,
    '#e6fa8e',
    1.7
  )
  c.restore()
  c.restore()
  c.restore()
}
function drawPanda(c, x, y, s, t, pose) {
  c.save()
  c.translate(x + 15 * s, y)
  c.scale(-s * 0.145, 0.145)
  plush(c, t, pose, 0.88, 0.06)
  c.restore()
}
module.exports = { drawBug, drawClock, plush, drawPanda }
