const { clamp, mix } = require('./game')
const { inFront } = require('./catalog')
const { frameData } = require('./sprites')
const tau = Math.PI * 2,
  ease = (x) => x * x * (3 - 2 * x)
// All geometry (including touch hit tests) uses the same 390-unit square.
function paint(ctx, s, images, coat) {
  const {
    d,
    phase,
    age,
    ambient,
    castPos,
    landing,
    launchAngle,
    wait,
    targetLane,
    aim,
    precise,
    barriers,
    counter,
    dir,
    shock,
    scoreFx,
    shake,
    castBait,
    fightX,
    fightY,
    fishAngle,
    facing,
    reelTime,
    reelView,
    bar,
    charge,
    catchId,
    frostTime,
    lastPos,
    question,
    liveRod,
    fishSpot,
    timedSpot,
  } = s
  function ellipse(x, y, rx, ry, rotation, start, end) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rotation)
    ctx.scale(rx, ry)
    ctx.arc(0, 0, 1, start, end)
    ctx.restore()
  }
  function liftedFish(x, y, v) {
    const { key, x: u, y: w, w: tw, h: th, side } = frameData(catchId),
      image = images[key]
    const z = ((0.25 + v * 0.91) * 112) / side
    if (!image) {
      swimmer(x, y, -0.45, 2, 1, 0.9)
      return
    }
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(((-33 + v * 48) * Math.PI) / 180)
    ctx.drawImage(image, u, w, tw, th, -tw * z * 0.5, -th * z * 0.5, tw * z, th * z)
    ctx.restore()
  }
  function signal(x, y) {
    ctx.save()
    ctx.translate(Math.min(362, x + 15), y - 44 + 3 * Math.sin(age * 15))
    oval(0, 2, 16, 16, 'rgba(18,56,98,0.251)')
    oval(0, 0, 16, 16, question ? '#f39a29' : '#ff5535')
    oval(0, 0, 16, 16, 'white', 2)
    ctx.fillStyle = 'white'
    ctx.font = 'bold 24px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(question ? '?' : '!', 0, 8)
    ctx.restore()
  }

  const sizes = [0.93, 1.28, 1.59]
  function star(x, y, size, tint = '#fffbd0') {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size, size)
    ctx.beginPath()
    ctx.moveTo(0, -1.18)
    for (let i = 0; i < 4; i++) {
      ctx.quadraticCurveTo(0.075, -0.079, 1.18, 0)
      ctx.rotate(tau / 4)
    }
    ctx.fillStyle = tint
    ctx.fill()
    ctx.restore()
  }
  function focusRipple(x, y, success, active) {
    const pulse = 0.5 + 0.5 * Math.sin(ambient * 3.2),
      rx = active ? 35 : 36 + pulse * 5,
      ry = active ? 25 : 17 + pulse * 3
    ctx.save()
    if (active || success) {
      ctx.translate(x, y)
      ctx.scale(1, ry / rx)
      oval(
        0,
        0,
        rx * 1.45,
        rx * 1.45,
        glaze(
          0,
          0,
          rx * 1.45,
          success
            ? ['rgba(255,205,74,0.067)', 'rgba(255,221,88,0.333)', 'rgba(255,255,221,0)']
            : ['rgba(255,255,255,0.063)', 'rgba(255,255,255,0.231)', 'rgba(252,255,255,0)']
        )
      )
      ctx.restore()
      ctx.save()
    }
    const rim = success ? '#fff49e' : '#ffffff'
    const arc = (start, end, thick, col) => {
      ctx.beginPath()
      ellipse(x, y, rx, ry, 0, start, end)
      ctx.lineWidth = thick
      ctx.strokeStyle = col
      ctx.stroke()
    }
    arc(0, tau, 1.55, success ? 'rgba(161,108,18,0.333)' : 'rgba(1,86,123,0.282)')
    for (let k = 0; k < 4; k++) {
      const ang = (k * tau) / 4 + ambient * (active ? 1.26 : 0.49)
      arc(ang + 0.18, ang + 1.39, active ? 4 : 2.5, rim)
    }
    if (!active) {
      const yy = y - ry - 12 - 3 * pulse
      ctx.beginPath()
      ctx.moveTo(x - 8, yy - 4)
      ctx.lineTo(x + 8, yy - 4)
      ctx.lineTo(x, yy + 4)
      ctx.closePath()
      ctx.lineWidth = 3.8
      ctx.strokeStyle = '#fffeee'
      ctx.stroke()
      ctx.fillStyle = '#ffb636'
      ctx.fill()
    } else {
      for (let j = 0; j < 4; j++) {
        const t = (j * tau) / 4
        const ex = x + rx * Math.cos(t),
          ey = y + ry * Math.sin(t)
        line(ex - 3 * Math.cos(t), ey - 3 * Math.sin(t), ex + 7 * Math.cos(t), ey + 7 * Math.sin(t), 3.5, rim)
      }
    }
    if (success) {
      star(x + rx - 1, y - ry * 0.67, 3.8 + 3 * pulse)
      star(x - rx + 1, y + ry * 0.45, 4.35 - pulse * 2)
    }
    ctx.restore()
  }
  function schools(x, y) {
    const ready = phase === 'rest',
      lining = phase === 'charge',
      inWater = phase === 'wait' || phase === 'bite'
    const aimPos = lining ? aim || timedSpot(charge) : null
    if (aimPos) {
      ctx.save()
      ctx.beginPath()
      ctx.setLineDash?.([3, 9])
      ctx.moveTo(131, 231)
      ctx.quadraticCurveTo(187, Math.max(-21, aimPos.y - 157), aimPos.x, aimPos.y)
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(255,255,255,0.922)'
      ctx.stroke()
      ctx.restore()
    }
    for (let i = 0; i < 3; i++) {
      const p = fishSpot(i),
        focus = i === targetLane,
        aimed = lining && i === Math.floor(charge * 3)
      const h = ambient * (0.78 + i * 0.11) + i * 2.23
      const start = Math.cos(h) > 0 ? 0 : Math.PI
      let heading = start + Math.sin(h * 2) * 0.18,
        gap = 0
      if (inWater && focus) {
        gap = phase === 'bite' ? 1 : ease(clamp((age / wait - 0.1) / 0.46))
        heading = Math.atan2(y - p.y + 8, x - p.x + 3)
        if (phase === 'wait') gap *= 1 - 0.5 * Math.sin(Math.PI * clamp((age / wait - 0.57) * 2.7))
      }
      const xx = mix(p.x, x - Math.cos(heading) * 11, gap),
        yy = mix(p.y, y + 2 - Math.sin(heading) * 6, gap)
      const visible = ready || lining || focus
      if (focus && phase === 'land') continue
      const alpha = (visible ? (lining && !aimed ? 0.3 : 0.62) : 0.24) * (d.place === 2 ? 1.18 : 1)
      swimmer(xx, yy, heading, sizes[i], i, alpha)
      if (ready && focus) focusRipple(xx, yy, true, false)
      if ((ready || lining) && d.motion) {
        for (let j = 0; j < 3; j++) {
          const a = (ambient * 0.45 + j * 0.29 + i * 0.34) % 1
          const bx = xx + (14 + j * 4) * Math.cos(heading) + Math.sin(a * 5 + j) * 4,
            by = yy - a * 29
          ctx.save()
          ctx.globalAlpha = Math.sin(a * Math.PI) * 0.86
          const r = 1.85 + 1.05 * (j % 2)
          oval(bx, by, r, r, '#e3ffff', 1.3)
          oval(bx - 0.4, by - 0.6, 0.6, 0.61, '#fff')
          ctx.restore()
        }
      }
    }
    if (aimPos) focusRipple(aimPos.x, aimPos.y, precise, true)
  }
  function drawBubble(x, y, r, op) {
    ctx.save()
    ctx.globalAlpha = clamp(op)
    oval(x, y, r, r, 'rgba(217,255,255,0.157)')
    oval(x, y, r, r, 'rgba(193,251,255,0.851)', 0.75 + 0.06 * r)
    oval(x - r * 0.32, y - r * 0.4, r * 0.29, r * 0.22, '#fff')
    ctx.restore()
  }
  function underwater() {
    const moving = phase === 'rush',
      t = reelTime
    const x = fightX + Math.sin(t * 71) * shake * 12
    const y = fightY + (moving ? Math.sin(t * 25) * 4 : 0)
    const size = [106, 128, 145][targetLane] + bar * 13
    const rot = fishAngle + 0.105 * Math.sin(t * (moving ? 24 : 9))
    if (d.motion) {
      for (let i = 0; i < 22; i++) {
        const p = (0.618 * i + t * (0.095 + (i % 6) * 0.014)) % 1
        const bx = ((i * 133.37 + 13) % 365) + Math.sin(t * (0.5 + i * 0.04) + i) * 10,
          by = 378 - 387 * p
        drawBubble(bx, by, 1.2 + ((i * 4.35) % 4.6), 0.52 * Math.sin(Math.PI * p))
      }
      for (let i = 0; i < 4; i++) {
        const f = (i * 94 + ambient * (9 + (i % 3) * 2)) % 525
        swimmer(f - 60, 260 + Math.sin(ambient * 0.7 + i * 1.9) * 10 + 15 * i, 0.06, 0.51 + i * 0.04, i, 0.16)
      }
    }
    const color = d.place === 2 ? 'rgba(19,41,99,0.267)' : 'rgba(0,98,153,0.333)'
    oval(x, 344, size * 0.53, 8, 'rgba(0,66,96,0.071)')
    const { key, x: u0, y: v0, w: tw, h: th, side, sheet, sheetH } = frameData(catchId)
    const fx = ((inFront(catchId) ? 0.05 : 0.395) * size * facing * tw) / side,
      fy = ((inFront(catchId) ? -0.38 : 0.046) * size * th) / side
    const cx = x + fx * Math.cos(rot) - fy * Math.sin(rot),
      cy = y + fx * Math.sin(rot) + fy * Math.cos(rot)
    const ax = moving ? 195 + dir * 73 : 175 + Math.sin(t * 3) * 18
    let slack = moving ? 0 : (1 - shock) * 18
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(ax, -4)
    ctx.quadraticCurveTo((ax + cx) * 0.5 + slack, cy * 0.43 + slack, cx, cy)
    ctx.strokeStyle = 'rgba(10,68,133,0.412)'
    ctx.lineWidth = 4.3
    ctx.stroke()
    ctx.strokeStyle = moving ? '#ffeba7' : '#fffffe'
    ctx.lineWidth = moving ? 2.6 : 1.96
    ctx.stroke()
    const u = Math.atan2(cy, cx - ax)
    const gx = cx - 18 * Math.cos(u),
      gy = cy - 18 * Math.sin(u)
    oval(gx, gy, 4.4, 4.4, '#dee8f5', 1.9)
    oval(gx, gy, 2.7, 2.7, '#3183b0', 1.2)
    ctx.restore()
    const eye = (0.48 + Math.sin(t * 9) * 0.03) * size
    for (let j = 0; j < 9; j++) {
      const p = (j * 0.27 + t * (moving ? 1.85 : 0.89)) % 1
      const dx = (eye + 58 * p) * -facing,
        dy = ((j % 5) - 2) * 12 - p * 20
      const xx = x + dx * Math.cos(rot) - dy * Math.sin(rot),
        yy = y + dx * Math.sin(rot) + dy * Math.cos(rot)
      if (moving || shock > 0)
        line(xx, yy, xx - facing * (5 + 13 * p), yy + 2, 1.22 + 2 * (1 - p), 'rgba(255,255,255,0.522)')
      else if (d.motion) drawBubble(xx, yy, (1 - p) * 4.2, (1 - p) * 0.85)
    }
    if (moving) {
      const radius = 64 + Math.sin(5 * t) * 4,
        px = 195 + dir * 89,
        py = 161
      ctx.save()
      ctx.translate(px, py)
      ctx.scale(dir, 1)
      for (let i = 0; i < 3; i++) {
        ctx.globalAlpha = 0.45 + 0.53 * (1 + Math.sin(5 * t + i * 1.44)) * 0.5
        const d1 = -radius * 0.59 + i * radius * 0.44
        ctx.beginPath()
        ctx.moveTo(d1, -21)
        ctx.lineTo(d1 + 19, 0)
        ctx.lineTo(d1, 21)
        ctx.lineWidth = 13
        ctx.strokeStyle = 'rgba(0,57,106,0.329)'
        ctx.stroke()
        ctx.lineWidth = 9.5
        ctx.strokeStyle = '#fff7d2'
        ctx.stroke()
      }
      ctx.restore()
    }
    const atlas = images[key]
    if (atlas) {
      const ratio = size / side,
        sx = atlas.width / sheet,
        sy = atlas.height / sheetH
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(rot)
      if (!inFront(catchId)) ctx.scale(-facing, 1)
      ctx.shadowColor = color
      ctx.shadowOffsetY = 11
      ctx.shadowBlur = 16
      ctx.drawImage(
        atlas,
        u0 * sx,
        v0 * sy,
        tw * sx,
        th * sy,
        -tw * ratio * 0.5,
        -th * ratio * 0.5,
        tw * ratio,
        th * ratio
      )
      ctx.restore()
    } else {
      swimmer(x, y, rot + (facing === 1 ? 0 : Math.PI), size / 40, 1, 0.95)
    }
    if (frostTime > 0 && d.motion) {
      const p = 1 - frostTime / 0.94
      ctx.save()
      ctx.translate(x, y)
      ctx.globalAlpha = 0.84 * (1 - p)
      const rad = size * 0.41 + 36 * p
      oval(
        0,
        0,
        rad,
        rad,
        glaze(0, 0, rad, ['rgba(130,237,255,0.071)', 'rgba(153,223,255,0.141)', 'rgba(189,251,255,0.753)'])
      )
      for (let j = 0; j < 8; j++) {
        ctx.rotate(tau / 8)
        const h = rad + 7 * Math.cos(3.13 * j)
        for (let k = 0; k < 3; k++) {
          ctx.save()
          ctx.translate(0, h)
          ctx.rotate((k * Math.PI) / 3 + 2 * p)
          line(-7, 0, 7, 0, 2.1, '#f2ffff')
          ctx.restore()
        }
      }
      ctx.restore()
    }
    if (shock > 0) {
      for (let i = 0; i < 9; i++) {
        const a = (i * tau) / 9 + t * 0.45
        const dx = Math.cos(a) * (size * 0.46 + 49 * (1 - shock)),
          dy = Math.sin(a) * (size * 0.42 + 36 * (1 - shock))
        if (scoreFx > 0.05) star(x + dx, y + dy, shock * 9 + 2)
        else drawBubble(x + dx, y + dy, ((i % 4) + 1) * 1.35, shock)
      }
    }
    if (moving) {
      const progressX = 195 - 81,
        progressY = 77
      const segColor = shake > 0.04 ? '#ff8058' : '#fff'
      ctx.save()
      ctx.beginPath()
      ctx.lineCap = 'round'
      line(progressX, progressY, progressX + 162, progressY, 10, 'rgba(12,54,94,0.459)')
      line(progressX, progressY, progressX + 162 * reelView, progressY, 6, segColor)
      for (let j = 0; j < barriers.length; j++) {
        const bx = progressX + 162 * barriers[j]
        ctx.save()
        ctx.translate(bx, progressY)
        ctx.rotate(Math.PI / 4)
        ctx.fillStyle = '#084567'
        ctx.fillRect(-6, -6, 12, 12)
        ctx.fillStyle = counter > j ? '#a2f5e8' : '#ffcd4d'
        ctx.fillRect(-4, -4, 8, 8)
        ctx.restore()
      }
      ctx.restore()
    }
    if (t < 0.33 && d.motion) {
      ctx.save()
      ctx.globalAlpha = 1 - t / 0.33
      for (let j = 0; j < 15; j++)
        drawBubble((37 * j + 15) % 369, 390 - j * 21 - t * 848, 11 + (j % 4) * 3, (1 - t / 0.33) * 0.68)
      ctx.restore()
    }
  }
  function driftWeather() {
    const p = d.place,
      t = ambient
    if (!d.motion || p < 3 || p > 5) return
    const { sin, cos, PI, hypot } = Math
    for (let i = 0; i < (p === 4 ? 25 : 10); i++) {
      const u = (t * (0.046 + (i % 5) * 0.008) + i * 0.38197) % 1,
        k = t * (0.85 + (i % 3) * 0.13) + i * 3.87
      let x = 18 + ((i * 139) % 354) + sin(k) * (p === 3 ? 19 : 8) + (u - 0.5) * (p === 3 ? -115 : 30),
        y = u * 342 + cos(k) * 4
      let a = sin(PI * u) ** 0.6
      if (p === 5) {
        x = 158 + ((i * 91) % 208) + cos(k) * 2
        y = 122 + ((i * 71) % 177) + sin(k) * 0.85
        a = ((1 + sin(k * 2.2)) * 0.5) ** 4
      }
      a *= clamp((hypot(x - lastPos.x, y - lastPos.y + 9) - 16) / 22)
      a *= clamp((hypot(x - 74, y - 219) - 81) / 50)
      if (a < 0.03) continue
      ctx.save()
      ctx.translate(x, y)
      ctx.globalAlpha = a * 0.92
      if (p === 3) {
        const s = 0.72 + (i % 3) * 0.18
        ctx.rotate(k * 0.54 + sin(k))
        ctx.scale(s, s * (0.69 + 0.31 * cos(k * 2)))
        ctx.beginPath()
        ctx.moveTo(-5, 0)
        ctx.bezierCurveTo(-2, -4.5, 5, -3.8, 5, -0.7)
        ctx.lineTo(3.5, 0.1)
        ctx.lineTo(5, 1)
        ctx.bezierCurveTo(3, 4, 0, 4, -5, 0)
        ctx.fillStyle = glaze(3, -1, 8, ['#fff3f6', '#ffb8d2', '#f4709c'])
        ctx.fill()
        line(-4, 0, 0, 0.1, 0.5, '#ff88a6')
      } else if (p === 4) {
        const r = 0.65 + (i % 5) * 0.25
        oval(0, 0, r, r, '#f4fdff')
        if (i % 6 === 0) {
          ctx.rotate(k * 0.42)
          for (let j = 0; j < 3; j++) {
            line(-3.2, 0, 3.2, 0, 0.87, '#f0ffff')
            ctx.rotate(PI / 3)
          }
        }
      } else {
        const r = 2 + a * 3
        oval(0, 0, 10, 2, 'rgba(255,254,215,0.278)')
        oval(0, 0, r, 0.88, '#fffddd')
        if (i % 2) oval(0, 0, 0.63, r * 0.79, '#fffffe')
      }
      ctx.restore()
    }
  }
  function line(x1, y1, x2, y2, w, col) {
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.lineWidth = w
    ctx.strokeStyle = col
    ctx.stroke()
  }
  function oval(x, y, a, b, col, w = 0) {
    ctx.beginPath()
    ellipse(x, y, a, b, 0, 0, tau)
    if (w) {
      ctx.strokeStyle = col
      ctx.lineWidth = w
      ctx.stroke()
    } else {
      ctx.fillStyle = col
      ctx.fill()
    }
  }
  function glaze(x, y, r, colors) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
    return g
  }
  function swimmer(x, y, angle, z, k, opacity) {
    const wag = Math.sin(ambient * (k ? 5.2 : 4.2) + k * 1.45) * 2.9
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale(z, z)
    ctx.globalAlpha = opacity
    ctx.beginPath()
    ctx.moveTo(15, 0)
    ctx.bezierCurveTo(15, -3, 9, -5.3, 5, -5.3)
    ctx.quadraticCurveTo(-2, -9, -4, -6)
    ctx.lineTo(-2, -4.7)
    ctx.quadraticCurveTo(-7, -4, -12, -1.5)
    ctx.bezierCurveTo(-15, -2, -16, -5 + wag, -20, -5 + wag)
    ctx.quadraticCurveTo(-18, 0 + wag, -20, 5 + wag)
    ctx.quadraticCurveTo(-18, 6 + wag, -12, 1.4)
    ctx.quadraticCurveTo(-7, 3, -2, 4.6)
    ctx.lineTo(-4, 6)
    ctx.quadraticCurveTo(-3, 7.3, 4, 5.1)
    ctx.bezierCurveTo(11, 5, 15, 2.5, 15, 0)
    ctx.fillStyle = ['#01799c', '#675594', '#67b6ff', '#147e80', '#0c5c94', '#007480'][d.place]
    ctx.fill()
    oval(6, -1.3, 5.6, 1.1, 'rgba(223,255,252,0.196)')
    ctx.restore()
  }
  function water(x, y) {
    const a = ambient
    if (d.motion) {
      const lights = [
        [164, 130],
        [80, 109],
        [326, 172],
        [196, 232],
        [322, 294],
        [244, 332],
      ]
      lights.forEach(([xx, yy], i) => {
        const f = (Math.sin(a * (1.6 + i * 0.07) + i * 5.42) + 1) * 0.5
        ctx.save()
        ctx.translate(xx + Math.sin(a * 0.46 + i) * 3, yy + 0.6 * Math.sin(a * 1.3 + i))
        ctx.scale(1, 0.18)
        ctx.globalAlpha = f * f * 0.72
        oval(0, 0, 12, 12, glaze(0, 0, 12, ['#ffffff', 'rgba(255,255,255,0.259)', 'rgba(255,255,255,0)']))
        oval(0, 0, 2.1 + f * 3, 0.56 + f * 1.3, '#fffef5')
        ctx.restore()
      })
    }
    schools(x, y)
  }
  function rings(x, y) {
    const hot = phase === 'bite' || phase === 'reel'
    const clock = hot ? age * 1.13 : ambient * 0.39
    ctx.save()
    for (let n = 0; n < 3; n++) {
      const f = (clock + 0.08 + n / 3) % 1,
        r = 9 + f * (hot ? 32 : 43)
      ctx.globalAlpha = Math.sin(Math.PI * f) ** 0.45 * (1 - f) * 0.96
      const arc = (dy, h, col, w, t0, t1) => {
        ctx.beginPath()
        ellipse(x, y + dy, r, r * h, 0, t0, t1)
        ctx.lineWidth = w
        ctx.strokeStyle = col
        ctx.stroke()
      }
      arc(1.35, 0.205, d.place === 1 ? 'rgba(116,110,162,0.408)' : 'rgba(0,109,156,0.459)', 1.35, n, n + 5.6)
      arc(0, 0.205, '#f4ffff', 0.55 + 1.1 * (1 - f), n, n + 5.56)
      arc(-0.25, 0.205, '#ffffff', 1.75, n + 1.4, n + 2.24)
    }
    ctx.restore()
  }
  function splash(x, y, j) {
    if (j <= 0 || j >= 1) return
    const life = Math.sin(j * Math.PI),
      r = 7 + j * 39
    ctx.save()
    ctx.globalAlpha = life
    oval(x, y, r, r * 0.19, '#fbffff', 1.75)
    for (let k = 0; k < 12; k++) {
      const spread = (Math.sin(2.28 * k) * 0.6 + Math.cos(k * 3.12) * 0.4) * 39
      const h = 12 + ((k * 11) % 27),
        yy = y - j * (1 - j) * 4 * h + Math.sin(k) * 3
      const w = 0.85 + (k % 3) * 0.51
      ctx.save()
      ctx.translate(x + spread * (0.18 + 0.82 * j), yy)
      ctx.rotate(spread * 0.016)
      oval(0, 0, w, 1.1 + w * (1.3 - j), glaze(-0.4, -0.7, w * 1.9, ['#ffffff', '#d2ffff', '#76cef4']))
      ctx.restore()
    }
    ctx.restore()
  }
  function rod(tx, ty, curve) {
    const c = ctx,
      i = liveRod
    const [edge, body, gleam, grip] = (coat ? (coat.index===1 ? '124176 15b6b3 b8ffff 063461' : '804616 f3b332 fffac9 233662') : [
      '905225 efa333 fff1c5 346fe2',
      '075273 15baa8 baffed 11718d',
      '7e2026 f54524 ffd495 9f1927',
      '932755 ff85a6 fff0f5 c44177',
      '255595 56c0ff faffff 284fba',
      '402470 9768e9 f4baff 503398',
      '5b2d1c b56432 ffd264 6e3529',
      '0a4c41 0c9963 b4ff9a 134738',
    ][i])
      .split(' ')
      .map((x) => '#' + x)
    const gold = ['#955123', '#ffc14a', '#fff5b7', '#ed9f28', '#9e5519']
    const ice = ['#28558d', '#a0e7ff', '#ffffff', '#96ddff', '#4c70ba']
    const shade = i === 4 || i === 1 ? ice : gold
    const pt = (t) => {
      const u = 1 - t,
        m = ty - 7,
        a = (curve - 125) * u + (tx - curve) * t,
        b = (m - 244) * u + 7 * t,
        l = Math.hypot(a, b)
      return [
        125 * u * u + 2 * curve * u * t + tx * t * t,
        244 * u * u + 2 * m * u * t + ty * t * t,
        -b / l,
        a / l,
      ]
    }
    function band(a, b, r, s, cols, n = 1) {
      const [x, y, u, v] = pt((a + b) / 2),
        w = (r + s) / 2
      const g = c.createLinearGradient(x - w * u, y - w * v, x + w * u, y + w * v),
        q = []
      cols.forEach((k, j) => g.addColorStop(j / (cols.length - 1), k))
      c.beginPath()
      for (let j = 0; j <= n; j++) {
        const f = j / n,
          [X, Y, U, V] = pt(mix(a, b, f)),
          R = mix(r, s, f)
        if (j) c.lineTo(X - R * U, Y - R * V)
        else c.moveTo(X - R * U, Y - R * V)
        q.push([X + R * U, Y + R * V])
      }
      while (q.length) c.lineTo(...q.pop())
      c.closePath()
      c.fillStyle = g
      c.fill()
    }
    c.save()
    c.beginPath()
    c.rect(0, 0, 390, 390)
    c.moveTo(128.6, 249)
    ellipse(117.8, 249, 10.8, 11.6, -0.25, 0, tau)
    c.clip('evenodd')
    const shaft = [edge, body, gleam, body, edge]
    band(0, 1, 4, 1, shaft, 42)
    for (let k = 0; k < 12; k++) band(k / 12, (k + 1) / 12, 4 - k / 4, 3.75 - k / 4, shaft, 5)
    band(0, 0.077, 4.5, 4.2, ['#182444', grip, i ? gleam : '#8fc5ff', grip, '#17264c'], 4)
    band(0.069, 0.084, 4.6, 4.6, shade)
    for (const t of [0.103, 0.255, 0.413, 0.576, 0.744, 0.896, 0.982]) {
      const r = 4.67 - 3 * t
      band(t - 0.006, t + 0.009, r, r, i ? shade : ['#643d22', '#ed9f48', '#7d3d18'])
      band(t - 0.0065, t - 0.002, r + 0.13, r + 0.13, i ? [edge, body, edge] : gold)
    }
    const metal = glaze(tx - 0.8, ty - 1, 3.2, [shade[2], shade[1], shade[0]])
    oval(tx, ty, 2.1, 2.1, metal)
    oval(tx + 0.4, ty + 0.2, 0.91, 0.91, edge)
    if (i) {
      const [x, y, u, v] = pt(0.128),
        r = i === 6 ? 10 : 8.7
      line(x, y, x + u * r, y + v * r, 4, shade[0])
      c.translate(x + u * r, y + v * r)
      const disk = (R, k) => oval(0, 0, R, R, k)
      const loops = (n, fn) => {
        c.save()
        for (let j = 0; j < n; j++) {
          fn()
          c.rotate(tau / n)
        }
        c.restore()
      }
      const shape = (col, X, Y, ...p) => {
        c.beginPath()
        c.moveTo(X, Y)
        for (let j = 0; j < p.length; j += 6) c.bezierCurveTo(...p.slice(j, j + 6))
        c.fillStyle = col
        c.fill()
      }
      const gem = (R, col) => disk(R, glaze(-0.4 * R, -0.44 * R, 1.65 * R, col))
      const shine = '#fff9bb'
      disk(r + 0.7, edge)
      gem(r, [shade[2], shade[1], shade[0]])
      disk(r - 2, edge)
      gem(r - 2.6, [body, grip, edge])
      if (i === 1) {
        shape('#e6ffff', -6, 2, -1, 3, -3, -7, 3, -4, 6, -3, 4, 1, 3, 0, 2, -4, -1, 8, -6, 2)
        oval(4, -6, 1, 1, '#f4ffff')
      }
      if (i === 2) {
        shape('#ff862d', -1, 6, -10, 2, 0, -4, -3, -12, 2, -9, 1, -5, 3, -3, 6, -7, 9, 5, -1, 6)
        shape(shine, 0, 6, -5, 5, 0, 1, 0, -4, 1, -1, 7, 5, 0, 6)
      }
      if (i === 3) {
        loops(5, () =>
          shape(
            glaze(-1, -7, 8, ['#fff2ee', '#ffadcb', '#fb5180']),
            0,
            1,
            -5,
            -4,
            -3,
            -10,
            0,
            -7,
            3,
            -10,
            5,
            -4,
            0,
            1
          )
        )
        disk(2, shine)
      }
      if (i === 4) {
        loops(6, () => {
          line(0, 0, 0, -8, 1.4, 'white')
          line(-1.7, -6, 0, -4, 1, 'white')
          line(1.7, -6, 0, -4, 1, 'white')
        })
        disk(1.9, gleam)
      }
      if (i === 5) {
        shape('#ffe780', 2, -5, -8, -7, -7, 8, 3, 5, -2, 5, -4, -3, 2, -5)
        for (const [a, b] of [
          [3, 0],
          [8, -7],
        ]) {
          oval(a, b, 1, 2.8, shine)
          oval(a, b, 2.6, 0.9, shine)
        }
      }
      if (i === 6) {
        loops(8, () => line(0, -5, 0, -9, 1.5, shine))
        line(0, 0, 11, 4, 3, gold[1])
        oval(11, 4, 2.5, 2.5, edge)
        disk(6, gold[1])
        gem(4.7, ['#ffc3c5', '#ee1e35', '#800829'])
      }
      if (i === 7) {
        for (const sign of [-1, 1]) {
          c.save()
          c.scale(sign, 1)
          shape(gold[1], 3, -2, 8, -5, 4, -9, 8, -14, 8, -8, 9, -7, 12, -11, 10, -3, 7, -4, 3, -2)
          line(5, -4, 7, -8, 1, shine)
          c.restore()
        }
        gem(4.7, ['#f0ffbe', '#49ef94', '#01594a'])
      }
    }
    c.restore()
  }
  function bobber(x, y, tilt, air, dip) {
    const i = liveRod,
      b = ['#fb442a', '#05b7a3', '#e2241c', '#ff679a', '#349bec', '#9355da', '#c71234', '#00a963'][i]
    const rim = [2, 5, 6, 7].includes(i) ? '#ffcf49' : '#fffde3'
    ctx.save()
    if (!air) {
      oval(x + 0.5, y + 2, 8.6, 1.8, 'rgba(24,68,151,0.29)')
      oval(x, y, 10, 2.4, 'rgba(243,255,255,0.741)', 0.84)
      oval(x, y + 4.4, 4.2, 0.68, b + '85')
      oval(x - 0.4, y + 6.25, 2.7, 0.5, 'rgba(255,253,239,0.51)')
      ctx.beginPath()
      ctx.rect(x - 17, y - 39, 34, 40)
      ctx.clip()
    }
    ctx.translate(x, y + dip)
    ctx.rotate(tilt)
    line(0, -10, 0, -19, 2.7, b)
    line(0, -15, 0, -17, 2.7, rim)
    oval(0, -19, 1.7, 1.7, b)
    oval(0, -5.4, 6.7, 7.6, glaze(-3, -8, 11, ['#fffdf3', '#fffef2', '#c9e6f5', '#7fb2d7']))
    ctx.beginPath()
    ctx.moveTo(-6.7, -5.4)
    ctx.bezierCurveTo(-6.7, -15.8, 6.7, -15.8, 6.7, -5.4)
    ctx.quadraticCurveTo(0, -3.48, -6.7, -5.4)
    ctx.fillStyle = glaze(-2.6, -10, 10.8, ['#ffd2c3', b, b, '#432544'])
    ctx.fill()
    if (i) {
      ctx.strokeStyle = rim
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(-6.2, -5.1)
      ctx.quadraticCurveTo(0, -3.2, 6.2, -5.1)
      ctx.stroke()
    }
    oval(-2.7, -10, 1.35, 1.04, '#fffde7')
    ctx.restore()
    if (!air) {
      ctx.save()
      oval(x + 0.5, y + 1, 7, 0.56, 'rgba(235,255,255,0.682)')
      ctx.restore()
    }
  }
  function draw() {
    ctx.clearRect(0, 0, 390, 390)
    if (coat?.img) require('../../utils/atelier-skins').scene(ctx,coat,0,0,390,390)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const sub = phase === 'reel' || phase === 'rush'
    if (sub) {
      underwater()
      return
    }
    let x = landing.x + Math.sin(ambient * 1.33) * 1.55,
      y = landing.y + Math.cos(ambient * 1.82) * 1.15
    let theta = 0.11 * Math.sin(ambient * 1.82),
      tx = 258 + 0.72 * Math.sin(ambient * 1.6),
      ty = 135 + 1.1 * Math.cos(ambient * 1.6),
      curve = 192,
      air = false,
      dip = 0
    if (phase === 'rest') {
      x = tx + 4 + Math.sin(ambient * 1.92) * 8
      y = ty + 69 + Math.sin(ambient * 2) * 2.5
      theta = -0.09 * Math.sin(ambient * 1.9)
      air = true
    }
    if (phase === 'charge' || phase === 'fly') {
      const f = phase === 'charge' ? ease(clamp(age / 0.57)) : ease(launchAngle) * (1 - ease(clamp(age / 0.36)))
      tx -= f * 72
      ty -= f * 56
      curve -= f * 29
      x = castPos.x
      y = castPos.y
      air = true
      if (phase === 'charge') {
        x = tx + 6 + Math.sin(age * 7.7) * 6
        y = ty + 66 + Math.sin(age * 4) * 2
      }
      if (phase === 'fly') {
        const j = clamp(age / 0.74),
          v = ease(j),
          rise = Math.sin(Math.PI * j)
        air = true
        tx += rise * 22
        ty += rise * 18
        curve += rise * 19
        x = mix(castPos.x, landing.x, v) - Math.sin(Math.PI * 2 * j) * 26
        y = mix(castPos.y, landing.y, v) - rise * 111
        theta = j * tau
      }
    }
    if (phase === 'bite' || phase === 'wait') {
      const nibble = castBait !== 4 && phase === 'wait' && age / wait > 0.47 && age / wait < 0.76
      dip = phase === 'bite' ? 10 + Math.sin(15 * age) * 3 : nibble ? 3.8 + Math.sin(23 * age) * 3 : 0
      theta = (phase === 'bite' ? 0.34 : nibble ? 0.16 : 0.045) * Math.sin(13 * age)
      ty += dip
      tx += dip * 0.49
    } else if (phase === 'land') {
      const v = clamp(age / 0.87)
      x = castPos.x + Math.sin(Math.PI * v) * 39
      y = castPos.y - Math.sin(Math.PI * v * 0.75) * 124
      air = true
      tx -= 24 + v * 14
      ty -= 19 + v * 10
    }
    lastPos.x = x
    lastPos.y = y
    water(x, y)
    driftWeather()
    if (!air) rings(x, y)
    if (phase === 'wait') splash(x, y, age * 1.9)
    if (phase === 'land') splash(castPos.x, castPos.y, age * 1.85)
    if (phase === 'bite' || (phase === 'wait' && question)) splash(x, y, (age * 1.8) % 1)
    const bx = phase === 'land' ? x : x + Math.sin(theta) * 19,
      by = phase === 'land' ? y : y + dip - Math.cos(theta) * 19
    const slack = phase === 'reel' || phase === 'land' ? 1 : air ? 11 : 4
    ctx.beginPath()
    ctx.moveTo(tx, ty)
    ctx.quadraticCurveTo((tx + bx) / 2 - slack, (ty + by) / 2 + slack, bx, by)
    ctx.lineWidth = 2.05
    ctx.strokeStyle = d.place === 1 ? 'rgba(103,67,112,0.447)' : 'rgba(8,72,120,0.396)'
    ctx.stroke()
    ctx.lineWidth = 1.14
    ctx.strokeStyle = '#fffef3'
    ctx.stroke()
    rod(tx, ty, curve)
    if (phase === 'bite' || question) signal(x, y)
    if (phase !== 'land') bobber(x, y, theta, air, dip)
    else {
      liftedFish(x, y, clamp(age / 0.87))
      for (let n = 0; n < 10; n++) {
        const t = (n * tau) / 10 + age * 0.61,
          r = 58 + 22 * Math.sin(age * 4.8)
        star(x + r * Math.cos(t), y + r * Math.sin(t), Math.sin((age / 0.87) * Math.PI) * (n % 2 ? 7.5 : 4.5))
      }
    }
  }

  draw()
}
module.exports = { paint }
