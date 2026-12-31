const { hit, bullseye, sceneAt: worldAt } = require('./engine')
const { frames } = require('./sprites')
const { fallback } = require('./fallback')
const { skin, scene: sceneArt } = require('../../utils/atelier-skins')
const { createTextures } = require('./textures')

const { abs, min, max, floor, round, sin, cos, PI } = Math
const clamp = (v, a, b) => min(b, max(a, v))
const modelFor = (id, side) => (side ? 'side' : 'main') + id

function oval(g, x, y, rx, ry, angle) {
  if (g.ellipse) return g.ellipse(x, y, rx, ry, angle, 0, PI * 2)
  g.save()
  g.translate(x, y)
  if (angle) g.rotate(angle)
  g.scale(rx, ry)
  g.arc(0, 0, 1, 0, PI * 2)
  g.restore()
}

function createPainter(canvas, { invalidate = () => {}, onError = () => {} } = {}) {
  const textures = createTextures(canvas, invalidate, onError)
  const collected = new WeakMap()
  let c,
    currentLook,
    homeLand,
    lastGame,
    lastOrigin,
    region,
    prior,
    transition,
    destroyed = false
  function kitten(pose, frame) {
    const animated = pose === 'fly' || pose === 'run' || pose === 'glide'
    return pose + (animated ? frame : '') + currentLook
  }
  function sprite(g, key, x, y, w, h) {
    let img = textures.get(key)
    if (!img && /^(fly|smile|blink|glide|run|idle)/.test(key)) {
      const tiny = 'mini' + currentLook
      img = textures.get(tiny)
      if (img) key = tiny
    }
    if (!img) return fallback(g, key, x, y, w, h, currentLook)
    const rect = frames[key]
    return g.drawImage(img, rect[1], rect[2], rect[3], rect[4], x, y, w, h)
  }

  // Drawing an atlas through shadowBlur can force a full-texture blur for every
  // platform. A small soft contact shadow stays local to the destination.
  function stamp(g, img, x, y, w, h, shadow, tint, dx, dy) {
    if (!textures.get(img)) return fallback(g, img, x, y, w, h, currentLook)
    g.save()
    g.translate(x + w / 2 + dx, y + h * 0.8 + dy)
    g.scale(w * 0.5 + shadow, h * 0.22 + shadow)
    const shade = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    shade.addColorStop(0, tint)
    shade.addColorStop(0.5, tint)
    shade.addColorStop(1, 'rgba(41,39,72,0)')
    g.fillStyle = shade
    g.fillRect(-1, -1, 2, 2)
    g.restore()
    sprite(g, img, x, y, w, h)
  }
  function object(g, img, x, y, w, h, angle = 0) {
    g.save()
    g.translate(x, y)
    g.rotate((angle * PI) / 180)
    sprite(g, img, -w / 2, -h / 2, w, h)
    g.restore()
  }

  function fog(g, x, y, w, h, op = 0.7, mirror = 1) {
    g.save()
    g.globalAlpha *= op
    g.translate(x, y)
    g.scale(mirror, 1)
    sprite(g, 'cloud', -w * 0.54, -h * 0.52, w * 1.075, h * 1.04)
    g.restore()
  }
  function spot(g, x, y, r, color) {
    const a = g.createRadialGradient(x, y, 0, x, y, r)
    a.addColorStop(0, color)
    a.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = a
    g.fillRect(x - r, y - r, 2 * r, 2 * r)
  }

  function glint(g, x, y, r, angle = 0, alpha = 1) {
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    g.globalAlpha = alpha
    spot(g, 0, 0, 1.6 * r, 'rgba(255,227,127,0.741)')
    g.fillStyle = '#fffde4'
    g.beginPath()
    g.moveTo(0, -r)
    for (let i = 0; i < 4; i++) {
      g.quadraticCurveTo(0, 0, r * 0.85, 0)
      g.rotate(PI / 2)
    }
    g.closePath()
    g.fill()
    g.restore()
  }

  function menuView(t, a) {
    c.save()
    c.scale(240 / 867, 458 / 1652)
    const unitY = canvas.width * 1652 / (canvas.height * 867)

    const joy = a < 1.04,
      hop = joy ? max(0, sin((a * PI) / 0.84)) : 0
    const coat = skin(canvas)
    if (coat?.img) {
      sceneArt(c, coat, 0, 0, 867, 1152, unitY)
      sprite(c, 'title', 32, 68, 785, 277)
    } else if (homeLand !== 0) themedHome(homeLand, t)
    else {
      sprite(c, 'home', 0, 0, 867, 1152)
      sprite(c, 'trail', 0, 400, 867, 610)
      c.globalAlpha = 0.9
      object(
        c,
        'balloon',
        93 + sin(t * 0.47) * 7,
        420 + sin(t * 0.78) * 12,
        108,
        142,
        6 + 4 * sin(t * 0.82),
      )
      c.globalAlpha = 1
      object(c, 'side0', 0, 807 + sin(t * 1.13) * 7, 418, 378, -4)
      object(c, 'main0', 671, 968 + cos(t * 1.22) * 7, 413, 355, 1.2)
      sprite(c, 'front', 0, 930, 867, 225)
      for (const [k, x, y, w, ang] of [
        [0, 50, 563, 61, -18],
        [1, 681, 443, 67, -38],
        [2, 808, 819, 77, 37],
      ]) {
        const b = t * 1.34 + 2 * k
        object(c, 'leaf', x + sin(b) * 7, y + 4 * cos(b), w, w * 0.71, ang + sin(b) * 11)
      }
    }
    for (let j = 0; j < 2; j++) {
      const w = (homeLand ? 116 : 135) - j * 10,
        h = w,
        u = t * 2.1 + j * 0.91
      const x = (homeLand ? 769 : 751) - j * 34 + sin(u) * 4,
        y = (homeLand ? 492 + j * 139 : 573 + j * 166) + cos(u) * 8
      object(c, 'coin', x, y, w * (0.91 + 0.07 * sin(t * 1.73 + j)), h, 16 + j * 5 + 6 * sin(t * 1.9))
      glint(c, x + w * 0.37, y - h * 0.27, 20 + 10 * sin(t * 2.64 + j), 0.39, 0.86)
    }
    for (const [j, x, y, r] of [
      [0, 458, 856, 15],
      [1, 424, 878, 20],
      [2, 633, 799, 22],
      [3, 756, 673, 13],
      [4, 699, 511, 10],
      [5, 253, 910, 10],
      [6, 92, 178, 12],
      [7, 533, 111, 11],
    ]) {
      glint(c, x, y, r * (1 + 0.25 * sin(t * 2.85 + j)), 0.1 * t, 0.72 + 0.24 * sin(3 * t + j))
    }
    const y = (homeLand ? 625 : 641) + sin(t * 2.67) * 8 - 20 * hop
    const blink = t % 3.85
    const pose = joy ? 'smile' : blink > 3.55 && blink < 3.71 ? 'blink' : 'fly',
      idx = pose === 'fly' ? floor(8 * t) % 8 : 0
    const air = kitten(pose, idx)
    c.save()
    spot(c, 386 + sin(t) * 4, y, 310, 'rgba(255,234,180,0.576)')
    if (coat?.actor) {
      c.translate(386 + sin(t)*4,y)
      c.scale(1,unitY)
      coat.actor(c,0,0,560,t,false,hop)
    }
    else object(
      c,
      air,
      386 + sin(t) * 4,
      y,
      homeLand ? 571 : 603,
      homeLand ? 535 : 564,
      sin(t * 1.68) * 1.65 + hop * 7,
    )
    c.restore()
    if (joy) {
      const k = clamp(a, 0, 1)
      for (let i = 0; i < 5; i++) {
        const angle = (i - 2) * 0.48
        const d = 142 + k * 117,
          x = 476 + sin(angle) * d,
          y = 582 - cos(angle) * d
        c.globalAlpha = sin(k * PI)
        object(c, i % 2 ? 'hp' : 'star', x, y, 41, 41, -16 + i * 9 + 12 * k)
      }
    }
    c.restore()
  }

  function drifting(g, id, t, cam, menu = false) {
    const count = [8, 23, 16, 14, 21, 11, 24, 22, 30, 20][id]
    const wrap = (v, d) => ((v % d) + d) % d
    g.save()
    if (id === 5 || id === 6) {
      const sea = id === 6,
        dx = wrap(t * (sea ? 12 : 9) + 19, 358) - 52
      g.save()
      g.translate(dx, (sea ? 116 : 98) + sin(t * 0.8) * 4)
      g.fillStyle = sea ? 'rgba(169,248,255,0.722)' : 'rgba(255,253,242,0.78)'
      for (let h = 0; h < 5; h++) {
        const x = -h * 12,
          y = (h % 2) * 9 - h * 3.6 + sin(t * 1.7 + h) * 2
        if (sea) {
          g.beginPath()
          oval(g, x, y, 3.3, 1.55, 0)
          g.fill()
          g.beginPath()
          g.moveTo(x - 2, y)
          g.lineTo(x - 5, y - 1.8)
          g.lineTo(x - 5, y + 1.8)
          g.fill()
        } else {
          const h1 = 2.1 * sin(t * 3 + h * 0.4)
          g.beginPath()
          g.moveTo(x - 5, y - h1)
          g.quadraticCurveTo(x - 2, y - 2, x, y)
          g.quadraticCurveTo(x + 2, y - 2, x + 5, y - h1)
          g.quadraticCurveTo(x + 2, y, x, y + 1.6)
          g.quadraticCurveTo(x - 2, y, x - 5, y - h1)
          g.fill()
        }
      }
      g.restore()
    }
    if (id === 9) {
      for (let j = 0; j < 2; j++) {
        const phase = wrap(t * 0.34 + 0.51 * j, 1),
          x = 224 + 55 * j - 215 * phase,
          y = 14 + 81 * j + 154 * phase
        const trail = g.createLinearGradient(x, y, x + 41, y - 29)
        trail.addColorStop(0, '#fff4dd')
        trail.addColorStop(1, 'rgba(255,208,250,0)')
        g.globalAlpha = sin(phase * PI) * 0.84
        g.fillStyle = trail
        g.beginPath()
        g.moveTo(x - 1, y)
        g.lineTo(x + 43, y - 32)
        g.lineTo(x + 1, y + 1)
        g.fill()
        glint(g, x, y, 3, 0.26, g.globalAlpha)
      }
    }
    for (let j = 0; j < count; j++) {
      const r = 1 + ((j * 19) % 10) * 0.23,
        u = j * 5.19 + t * (0.98 + 0.17 * (j % 3))
      const speed = [-4, 10, 6, 0, -19, 7, -12, -6, 14, 0][id]
      const x = wrap(j * 103 + 4 * cos(u) + t * (id === 3 ? 27 : 1.9) + 12 * sin(u * 0.39), 262) - 11
      const y = wrap(j * 167 + 4 * sin(u) - cam * 0.213 + speed * t * r * 0.44, 368) - 6
      g.save()
      g.translate(x, y)
      g.rotate(id === 6 ? 0 : u * 0.74)
      g.globalAlpha = (menu ? 0.89 : 0.65) * (0.85 + 0.15 * cos(u))
      if (id === 1) {
        const w = r * (menu ? 1.35 : 0.97)
        const p = g.createLinearGradient(0, -w, 0, w)
        p.addColorStop(0, '#fffaff')
        p.addColorStop(0.58, '#ffb5cf')
        p.addColorStop(1, '#f5669e')
        g.fillStyle = p
        g.scale(0.42 + abs(cos(u)) * 0.58, 1)
        g.beginPath()
        g.moveTo(0, w * 1.24)
        g.bezierCurveTo(-w * 1.43, -w * 0.34, -w * 0.84, -w * 1.78, 0, -w * 0.78)
        g.bezierCurveTo(w * 0.72, -w * 1.72, w * 1.48, -w * 0.27, 0, w * 1.24)
        g.fill()
      } else if (id === 2) {
        g.beginPath()
        g.moveTo(-0.8 * r, 0)
        g.lineTo(0.8 * r, 0)
        g.lineCap = 'round'
        g.lineWidth = r * 0.98
        g.strokeStyle = ['#ff688a', '#fff3b2', '#9bfff1', '#fffef4'][j % 4]
        g.stroke()
      } else if (id === 3) {
        g.rotate(-u * 0.74)
        g.fillStyle = 'rgba(255,242,162,0.78)'
        g.beginPath()
        oval(g, 0, 0, r * 3.4, r * 0.22, -0.18)
        g.fill()
      } else if (id === 6) {
        const w = r * 1.42
        g.lineWidth = 0.52
        g.strokeStyle = 'rgba(214,250,255,0.604)'
        g.fillStyle = 'rgba(85,222,255,0.278)'
        g.beginPath()
        g.arc(0, 0, w, 0, PI * 2)
        g.fill()
        g.stroke()
        g.beginPath()
        g.arc(-w * 0.28, -w * 0.33, w * 0.24, 0, PI * 2)
        g.fillStyle = 'rgba(255,255,255,0.933)'
        g.fill()
      } else if (id === 4 || id === 7) {
        spot(g, 0, 0, r * 2.58, id === 4 ? 'rgba(255,134,19,0.812)' : 'rgba(184,255,116,0.804)')
        g.fillStyle = id === 4 ? '#fff1aa' : '#d8ffbc'
        g.beginPath()
        oval(g, 0, 0, r * 0.46, r * (id === 4 ? 0.96 : 0.46), 0)
        g.fill()
      } else if (id === 8) {
        if (j % 4 === 0) {
          g.strokeStyle = 'rgba(255,255,255,0.859)'
          g.lineWidth = 0.76
          g.lineCap = 'round'
          for (let k = 0; k < 6; k++) {
            g.beginPath()
            g.moveTo(0, 0)
            g.lineTo(0, r * 1.28)
            g.moveTo(-r * 0.38, r * 0.84)
            g.lineTo(0, r * 0.61)
            g.lineTo(r * 0.38, r * 0.84)
            g.stroke()
            g.rotate(PI / 3)
          }
        } else {
          g.beginPath()
          g.arc(0, 0, 0.76 * r, 0, PI * 2)
          g.fillStyle = 'rgba(248,255,255,0.831)'
          g.fill()
        }
      } else glint(g, 0, 0, r * 1.12, 0.7, 0.54 + 0.28 * sin(u * 1.4))
      g.restore()
    }
    g.restore()
  }
  function themedHome(id, t) {
    c.save()
    c.scale(867 / 240, 867 / 240)
    sprite(c, 'sky' + id, 0, 0, 240, 314)
    if ([1, 2, 3, 5, 8].includes(id)) {
      fog(c, 5, 74 + sin(t * 0.8) * 1.9, 44, 22, 0.43)
      fog(c, 238, 111 + sin(t * 0.92) * 2.6, 61, 31, 0.48, -1)
    }
    c.save()
    c.scale(240 / 867, 240 / 867)
    sprite(c, 'trail', 0, 400, 867, 610)
    c.restore()
    const main = modelFor(id, 0),
      side = modelFor(id, 1)
    const leftY = 223 + sin(t * 0.95) * 2.4,
      rightY = 248 + cos(t * 1.09) * 2.65
    const leftX = id === 3 ? -18 : id === 4 ? -5 : -10
    stamp(c, side, leftX, leftY - 37, 88, 74.25, 4, 'rgba(41,39,72,0.204)', 0, 5)
    stamp(c, main, 145, rightY - 43, 102, 86, 4, 'rgba(32,21,71,0.227)', 0, 5)
    if ([1, 2, 5, 8].includes(id)) {
      fog(c, 17, 299, 121, 50, 0.94)
      fog(c, 227, 305, 135, 56, 0.94, -1)
    }
    drifting(c, id, t, 0, true)
    stamp(c, 'title', 3.4, -1.2, 233, 114, 7.8, 'rgba(69,27,103,0.243)', -0.3, 6.1)
    c.restore()
  }
  function fieldLayer(g, id, t, cam, opacity = 1) {
    if (!opacity) return
    const isNight = [4, 6, 7, 9].includes(id)
    g.save()
    g.translate(0, 39)
    g.beginPath()
    g.rect(0, 0, 240, 360)
    g.clip()
    g.globalAlpha = opacity
    sprite(g, 'sky' + id, 0, 0, 240, 360)
    const localCam = clamp(cam, 0, 560)
    g.globalAlpha = opacity * (isNight ? 0.71 : 0.72)
    const offset = localCam * 0.108
    for (let i = 0; i < 2; i++) {
      const w = i ? 80 : 76,
        h = w * 0.84375
      const x = i ? (id === 3 ? 201 : 212) : 28,
        y = (i ? 226 : 93) + sin(0.91 * t + i) * 2.15 - offset
      object(g, modelFor(id, i), x, y, w, h, i ? 2 : -3)
    }
    if (id !== 4 && id < 6) {
      g.globalAlpha = opacity
      fog(g, 86, 218 - offset, 58, 24, 0.27)
      fog(g, 229, 79 - offset, 52, 26, 0.37, -1)
      fog(g, 11, 292 - offset, 82, 38, 0.62)
    }
    g.globalAlpha = opacity
    g.fillStyle = isNight ? 'rgba(40,36,84,0.157)' : 'rgba(255,250,250,0.173)'
    g.fillRect(0, 0, 240, 363)
    const a = g.createLinearGradient(0, 0, 240, 0)
    const tint = isNight ? '35,37,80' : '255,255,255'
    for (const [k, v] of [
      [0, '05'],
      [0.19, '15'],
      [0.44, '27'],
      [0.6, '2b'],
      [0.84, '18'],
      [1, '05'],
    ])
      a.addColorStop(k, 'rgba(' + tint + ',' + parseInt(v, 16) / 255 + ')')
    g.fillStyle = a
    g.fillRect(0, 0, 240, 360)
    if (opacity === 1) drifting(g, id, t, localCam)
    g.restore()
  }

  // Keep crossfades out of the physics state, including on retries and scene selection.
  function journeyBackground(s, t) {
    const id = worldAt(s)
    if (s !== lastGame || s.origin !== lastOrigin) {
      lastGame = s
      lastOrigin = s.origin
      region = id
      prior = null
    }
    if (region !== id) {
      prior = region
      region = id
      transition = s.t
    }
    const blend = prior == null ? 1 : clamp((s.t - transition) / 0.9, 0, 1)
    if (blend < 1) fieldLayer(c, prior, t, 560)
    else prior = null
    const scroll = s.cam - min(9, floor((s.level - 1) / 10)) * 560 + 104
    fieldLayer(c, id, t, scroll, blend * blend * (3 - 2 * blend))
    // The next floor's platforms can enter the viewport before the chapter changes.
    if (s.level < 91 && (s.level - 1) % 10 >= 4) {
      const next = (id + 1) % 10
      textures.get('board' + next)
      textures.get('sky' + next)
    }
  }

  function coin(g, x, y, s = 1, t = 0) {
    const w = 18 * s
    object(g, 'brightCoin', x, y, w * (1 - 0.16 * abs(sin(t * 3))), w, -12 + sin(t * 2) * 9)
  }
  function heart(g, x, y) {
    sprite(g, 'hp', x - 0.5, y - 1, 15, 15)
  }
  function slab(g, p, y, t, region) {
    const { x, w, kind, dir } = p
    g.save()
    g.translate(x, y)
    if (kind === 'grass' || kind === 'goal') {
      const board = 'board' + region
      const n = kind === 'goal' ? 3 : 1,
        width = w / n,
        height = clamp(width * 0.29, 17, 22)
      for (let j = 0; j < n; j++) {
        stamp(
          g,
          board,
          j * width - width / 34,
          -height / 6,
          (width * 36) / 34,
          height,
          2.3,
          'rgba(60,97,148,0.235)',
          0.45,
          2,
        )
      }
      if (kind === 'goal') {
        g.fillStyle = '#3159c0'
        g.font = 'bold 16px sans-serif'
        g.textAlign = 'center'
        g.strokeStyle = '#fff6d7'
        g.lineWidth = 2.7
        g.lineJoin = 'round'
        g.strokeText('100', w / 2, -31)
        g.fillText('100', w / 2, -31)
        for (const x of [15, w - 15])
          stamp(g, 'cup', x - 14, -24, 28, 23, 1.5, 'rgba(128,81,16,0.271)', 0, 1.4)
      }
    } else if (kind === 'spike') {
      stamp(g, 'rail', 0, -0.5, w, 10.5, 2, 'rgba(132,55,93,0.224)', 0, 1.5)
      const n = round(w / 13)
      for (let j = 0; j < n; j++) sprite(g, 'spike', (w * j) / n, -11, w / n, 15)
    } else if (kind === 'spring') {
      const u = (p.pulse || 0) / 0.29
      const h = 5.2 * u * cos((1 - u) * PI * 2.68)
      stamp(g, 'spring', 0, h - 1, w, 20.4 - h, 1.8, 'rgba(82,52,129,0.22)', 0.3, 1.6)
    } else if (kind === 'crumble') {
      const n = round(w / 15),
        width = w / n
      const shake = p.timer > 0 ? 1.25 - 0.8 * p.timer : 0
      for (let j = 0; j < n; j++) {
        g.save()
        g.translate((j + 0.5) * width, 6 + shake * sin(t * 37 + j * 1.85))
        if (shake) g.rotate(0.085 * shake * sin(t * 48 + j * 2))
        if (j % 2) g.scale(-1, 1)
        sprite(g, 'crumble', -width * 0.52, -7, width * 1.04, 15)
        g.restore()
      }
    } else if (kind === 'belt') {
      stamp(g, 'belt', 0, -1.25, w, 17.5, 1.9, 'rgba(37,71,135,0.243)', 0.35, 1.65)
      if (dir < 0) {
        g.translate(w, 0)
        g.scale(-1, 1)
      }
      g.save()
      g.beginPath()
      g.rect(w * 0.19, 2, w * 0.62, 11)
      g.clip()
      for (let j = ((t * 25) % 11) - 2; j < w; j += 11) sprite(g, 'arrow', j, 3.5, 6.6, 8.9)
      g.restore()
    }
    g.restore()
  }
  function pet(g, pose, t, x, y, w, dir) {
    const img = kitten(pose === 'fly' ? 'glide' : pose, pose !== 'idle' ? floor(t * 8) % 8 : 0)
    g.save()
    g.translate(x - 3.6 * dir, y + 1.3)
    g.scale(dir, 1)
    const coat = skin(canvas)
    if (coat?.actor) {
      g.scale(1, canvas.width * 458 / (canvas.height * 240))
      coat.actor(g,0,-w*.48,w*1.08,t,false,pose==='fly'?1:0)
    }
    else sprite(g, img, -w * 0.5, -w * 0.94, w, w * 0.94)
    g.restore()
  }
  function shine(g, x, y, s) {
    object(g, 'star', x, y, 17 * s, 19 * s)
  }
  function down(g, x, y, s) {
    g.save()
    g.translate(x, y)
    g.scale(s, s)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    for (const [dy, col] of [
      [2, '#c7801c'],
      [0, '#ffcf38'],
    ]) {
      g.beginPath()
      g.moveTo(-9, dy)
      g.lineTo(0, dy + 7)
      g.lineTo(9, dy)
      g.strokeStyle = col
      g.lineWidth = 5
      g.stroke()
    }
    g.restore()
  }

  function showTreasure(p, s, y, t) {
    const prize = p.loot && !p.loot.used ? p.loot : null
    const chest = p.f < 100 && p.f % 10 === 0 && p.f > s.lastChest
    if (!prize && !chest) return
    const x = prize ? prize.x : p.x + p.w * 0.5,
      dy = chest ? 18 : 17
    const a = t * 3.7 + x * 0.07,
      cy = y - dy + sin(a) * 1.46,
      w = chest ? 29 : 25.4
    c.save()
    c.fillStyle = 'rgba(37,51,77,0.188)'
    c.beginPath()
    oval(c, x, y + 0.2, 7.6 + sin(a), 1.72, 0)
    c.fill()
    spot(c, x, cy, 19, 'rgba(255,249,230,0.961)')
    object(c, chest ? 'chest' : 'loot-' + prize.id, x, cy, w, w, 3.4 * sin(a))
    glint(c, x + 10, cy - 7, 3.75, 0.26, 0.79 + cos(a) * 0.16)
    c.restore()
  }
  function landingHint(s, t) {
    if (s.standing || s.vy < 20 || s.y - s.cam > 380) return
    for (let i = s.slot; i < s.boards.length; i++) {
      const p = s.boards[i],
        y = p.y - s.cam
      if (y > 395 || p.y > s.y + 118) break
      if (p.gone || p.y < s.y || !hit(s.x, p)) continue
      const x = clamp(s.x, p.x + 5, p.x + p.w - 5),
        f = clamp((p.y - s.y) / 60, 0, 1)
      c.save()
      c.globalAlpha = 0.95 - 0.36 * f
      const gold = bullseye(s, p)
      c.lineWidth = 1.5
      c.strokeStyle = p.kind === 'spike' ? '#ff3a54' : gold ? '#fffae1' : '#fdffff'
      c.fillStyle =
        p.kind === 'spike' ? 'rgba(254,64,57,0.561)' : gold ? '#ffaf18' : 'rgba(33,82,185,0.455)'
      c.beginPath()
      oval(c, x, y + 0.4, 8 - 3 * f, 2.28, 0)
      c.fill()
      c.stroke()
      if (gold) {
        glint(c, x - 9, y - 1, 3.4, 0.17, 1)
        glint(c, x + 9, y - 0.8, 3.6, -0.15, 1)
      }
      c.restore()
      break
    }
  }
  function effects(s, t) {
    const b = s.buffs,
      x = s.x,
      y = s.y - s.cam - 16

    c.save()
    if (b.clock) {
      const tint = c.createLinearGradient(0, 43, 0, 116)
      tint.addColorStop(0, 'rgba(152,85,237,0.38)')
      tint.addColorStop(1, 'rgba(150,77,234,0)')
      c.fillStyle = tint
      c.fillRect(0, 43, 240, 74)
    }
    if (b.magnet) {
      for (let i = 0; i < 2; i++) {
        const f = (t * 1.45 + i * 0.5) % 1
        c.strokeStyle = i ? '#f45c5b' : '#2285ff'
        c.lineWidth = 1.26
        c.globalAlpha = f * 0.68
        c.beginPath()
        c.arc(x, y, 39 - 22 * f, PI * (i - 0.35), PI * (i + 0.35))
        c.stroke()
      }
      c.globalAlpha = 1
    }
    if (b.shield) {
      const r = 21.6 + 0.76 * sin(t * 5.2)
      const gl = c.createRadialGradient(x - 2, y - 2, 9, x, y, r)
      gl.addColorStop(0, 'rgba(114,221,255,0.047)')
      gl.addColorStop(0.8, 'rgba(113,222,255,0.345)')
      gl.addColorStop(1, 'rgba(60,146,250,0.863)')
      c.fillStyle = gl
      c.lineWidth = 1.4
      c.strokeStyle = '#edfcff'
      c.beginPath()
      c.arc(x, y, r, 0, PI * 2)
      c.fill()
      c.stroke()
      c.lineWidth = 2.1
      c.lineCap = 'round'
      c.beginPath()
      c.arc(x, y, r - 3, 3.69, 4.31)
      c.stroke()
      c.lineWidth = 1.2
      c.beginPath()
      c.arc(x, y, r - 2.5, 0.18, 0.68)
      c.stroke()
    }
    if (b.star) {
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + i * 2.094
        object(c, 'star', x + cos(a) * 23, y + sin(a) * 19, 5.9, 6.25, 38 * sin(a))
      }
    }
    if (b.wing && !s.standing && s.vy > 75) {
      for (const sign of [-1, 1])
        for (let j = 0; j < 3; j++) {
          c.beginPath()
          c.fillStyle = ['#85ffe4', '#caffec', '#ffffff'][j]
          oval(
            c,
            x + sign * (14 + j * 1.4),
            y + 10 - j * 3 + sin(t * 16) * 1.65,
            4.4 + 0.5 * j,
            2.5,
            -sign * (0.35 + 0.22 * j),
          )
          c.fill()
        }
    }
    c.restore()
  }
  function warning(s, t) {
    const y = s.y - s.cam,
      up = y < 111
    const strength = up ? clamp((111 - y) / 31, 0, 1) : clamp((y - 350) / 41, 0, 1)
    if (!strength || s.done || s.waiting) return
    const a = c.createLinearGradient(0, up ? 45 : 396, 0, up ? 102 : 343)
    a.addColorStop(0, '#ff3850')
    a.addColorStop(1, 'rgba(255,88,67,0)')
    c.save()
    c.globalAlpha = strength * (0.42 + 0.13 * sin(t * 12))
    c.fillStyle = a
    c.fillRect(0, up ? 40 : 343, 240, 58)
    c.restore()
  }

  function shade(g) {
    const fade = g.createLinearGradient(0, 376, 0, 398)
    fade.addColorStop(0, 'rgba(236,246,255,0)')
    fade.addColorStop(1, '#f5f7fa')
    g.fillStyle = fade
    g.fillRect(0, 376, 240, 83)
    g.save()
    g.translate(0, 54)
    g.scale(1, -1)
    for (let i = 0; i < 16; i++) sprite(g, 'top', i * 15, -1, 15, 19)
    g.restore()
  }
  function dropFeedback(s) {
    c.save()
    for (const d of s.dust) {
      const k = d.life / d.length,
        r = d.size * (0.35 + 0.65 * k),
        y = d.y - s.cam
      c.globalAlpha = min(1, k * 2)
      if (d.style === 'hit' || d.style === 'coin' || d.style === 'spring') {
        const tex = d.style === 'hit' && d.phase < PI ? 'hp' : 'star'
        object(c, tex, d.x, y, r * 2.2, r * 2.3, 48 * d.phase + 138 * k)
      } else if (d.style === 'crumb') {
        object(c, 'crumble', d.x, y, r * 2, r * 1.7, 142 * k + 90 * d.phase)
      } else {
        c.fillStyle = '#fffef7'
        c.beginPath()
        oval(c, d.x, y, r * 1.3, r, 0)
        c.fill()
      }
    }
    c.restore()
  }
  function streamCoins(s) {
    c.save()
    for (const item of s.pickups) {
      let a = collected.get(item) || item
      const pull = a.pull || 0
      if (pull && !a.caught && item.age >= pull) {
        a = { ...item, caught: true, x: s.x, y: s.y - s.cam - 14 }
        collected.set(item, a)
      }
      const f = clamp((item.age - pull) / (a.length - pull), 0, 1)
      for (let i = 3; i >= 0; i--) {
        const u = max(0, f - i * 0.044),
          q = u * u * (3 - 2 * u)
        const z = pull && !a.caught ? clamp(item.age / pull - i * 0.085, 0, 1) : 0
        const px = a.x + (168 - a.x) * q + 4 * u * (1 - u) * a.bend + (s.x - a.x) * z * z
        const py =
          a.y - (a.y - 33) * u * (1.55 - 0.55 * u) + (s.y - s.cam - 14 - a.y) * z * z - 10 * sin(PI * z)
        if (i) {
          const r = 1.72 - i * 0.34
          c.fillStyle = i === 1 ? '#fff5ad' : 'rgba(255,252,234,0.686)'
          c.beginPath()
          c.arc(px, py, r, 0, PI * 2)
          c.fill()
        } else {
          const h = 13.4 + sin(PI * f) * 3.5 - 4.3 * f
          object(c, 'coin', px, py, h * (0.64 + 0.36 * abs(cos(f * PI * 1.5))), h, -16 + f * 74)
        }
      }
    }
    c.restore()
  }
  function movingKitty(s, t, dir) {
    const x = s.x,
      y = s.y - s.cam,
      standing = s.standing
    const walk = !!(standing && dir)
    const land = s.landing / 0.24,
      launch = s.kick / 0.37
    const press = land * sin((1 - land) * PI * 2.36)
    const rebound = sin(launch * PI) * launch
    const stretch = !standing ? clamp((s.vy - 45) / 190, 0, 1) * 0.038 : 0.008 * sin(t * 3.8)
    const squish = press * 0.158 - rebound * 0.126 - stretch
    const rock = s.flash / 0.24
    const tilt = s.lean * (walk ? 0.045 : 0.102) + rock * sin(rock * PI * 3) * 0.134
    if (standing) {
      const w = 12 + press * 3
      c.fillStyle = 'rgba(55,35,67,0.169)'
      c.beginPath()
      oval(c, x, y + 0.65, w, 2, 0)
      c.fill()
      c.fillStyle = 'rgba(51,36,54,0.2)'
      c.beginPath()
      oval(c, x, y + 0.6, w * 0.68, 1.3, 0)
      c.fill()
    } else if (s.vy > 130) {
      c.save()
      c.lineCap = 'round'
      c.lineWidth = 1.35
      c.strokeStyle = 'rgba(255,255,255,0.729)'
      for (let j = 0; j < 3; j++) {
        const d = j === 0 ? -1 : 1,
          trail = 12 + (j === 2 ? 3 : 0),
          len = (j === 2 ? 5 : 9) + 2 * sin(30 * t + j)
        const tx = x + trail * d,
          ty = y - (j === 2 ? 33 : 38)
        c.beginPath()
        c.moveTo(tx, ty)
        c.lineTo(tx - 1.3 * s.lean, ty - len)
        c.stroke()
      }
      c.restore()
    }
    c.save()
    c.translate(x, y)
    c.rotate(tilt)
    c.scale(1 + 0.66 * squish, 1 - squish)
    if (s.immune > 0) c.globalAlpha = 0.72 + 0.28 * cos(s.immune * 25)
    pet(c, !standing ? 'fly' : walk ? 'run' : 'idle', walk ? s.walk * 2.45 : t, 0, 0, 40, s.dir)
    c.restore()
    if (s.brief > 0) {
      c.save()
      c.globalAlpha = min(1, 4 * s.brief)
      heart(c, x - 6, y - 50 - (0.7 - s.brief) * 18)
      c.restore()
    }
  }
  function gameView(s, t, dir) {
    const coat = skin(canvas)
    if (!sceneArt(c,coat,0,39,240,358,canvas.width * 458 / (canvas.height * 240))) journeyBackground(s, t)
    if (coat) {
      const spring=coat.index===1
      for(let i=0;i<7;i++){
        const u=(i+1)/8
        const x=s.x-s.dir*u*35+4*cos(i*1.3+t*4), y=s.y-s.cam-19+u*16+sin(t*5+i)*3
        if(!spring)shine(c,x,y,.45*(1-u)+.1)
        else {
          c.save();c.translate(x,y);c.rotate(i+t*3);c.globalAlpha=1-u
          c.beginPath();oval(c,0,0,1.55,3.2,0);c.fillStyle='#ffb2d2';c.fill()
          c.restore()
        }
      }
    }

    for (let i = s.slot; i < s.boards.length; i++) {
      const p = s.boards[i],
        y = p.y - s.cam
      if (y > 424) break
      if (p.gone) continue
      slab(c, p, y, s.t, worldAt(s, p.f))
      if (coat?.index===1 && (p.kind==='grass'||p.kind==='goal')) {
        c.save();c.translate(p.x,y)
        for(let j=0;j<5;j++){
          c.rotate(PI*2/5);c.beginPath();oval(c,0,-2.65,1.8,2.7,0)
          c.fillStyle=j%2?'#ffafd3':'#fff3f6';c.fill()
        }
        c.beginPath();c.arc(0,0,1.4,0,PI*2);c.fillStyle='#ffe072';c.fill()
        c.restore()
      }
      showTreasure(p, s, y, t)
      for (const a of p.coins)
        if (!a.used)
          coin(
            c,
            a.x,
            a.y - s.cam + sin(t * 4 + a.x * 0.03) * 1.55,
            0.71,
            sin(t * 3 + a.x * 0.03) * 0.41,
          )
    }
    warning(s, t)
    landingHint(s, t)
    effects(s, t)
    dropFeedback(s)
    movingKitty(s, t, dir)
    if (s.waiting && s.level === 1) {
      down(c, 120, 88 + round(2 * sin(t * 4)), 0.8)
      shine(c, 96, 108, 0.56)
      shine(c, 144, 115, 0.45)
    }
    shade(c)
    if (s.flash > 0) {
      c.globalAlpha = s.flash * 0.86
      c.fillStyle = '#ff3763'
      c.fillRect(0, 39, 240, 358)
      c.globalAlpha = 1
    }
    if (s.pickups.length) streamCoins(s)
  }

  function draw(ctx, { scene = 1, game = null, look = 0, time = 0, dir = 0, greet = Infinity }) {
    if (destroyed) return
    c = ctx
    homeLand = scene
    currentLook = look
    c.save()
    c.fillStyle = '#f5f7fa'
    c.fillRect(0, 0, 240, 458)
    if (game) {
      c.beginPath()
      c.rect(0, 39, 240, 358)
      c.clip()
      gameView(game, time, dir)
    } else {
      lastGame = null
      // Load the small still first so the hero is visible while its atlas decodes.
      textures.get('mini' + look)
      textures.get(scene === 0 ? 'home' : 'title')
      menuView(time, greet)
      textures.get('idle' + look)
    }
    c.restore()
    textures.endFrame()
  }
  function destroy() {
    destroyed = true
    c = lastGame = null
    textures.destroy()
  }
  return { draw, refresh: textures.refresh, destroy }
}
module.exports = { createPainter }
