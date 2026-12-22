'use strict'

const { roundPath, ellipsePath, drawFrame } = require('./canvas')
const { drawBoss, soloMotion } = require('./boss-motion')
const { enemyMotion, enemyGesture } = require('./enemy-motion')

// 角色骨架、枪械朝向、怪物动作与名牌。
module.exports = function installCharacters(game) {
  const { c, TAU, pi, clamp, mix, white, p, mods, sprites, faceFrame, cyan, red, q } = game
  const ink = '#202035',
    skins = ['#ffca90', '#ffe1b3', '#f3a973', '#ffd6ae'],
    jerseys = ['#ffcb1a', '#19c5bb', '#ef5440', '#f9fcf1'],
    darkTop = ['#d98a0d', '#146e80', '#b32e21', '#68ada1'],
    shoeColors = ['#2652ae', '#d32a56', '#8b421d', '#08af9e']
  function oval(x, y, w, h, fill, out = null, weight = 1.7) {
    c.beginPath()
    ellipsePath(c, x, y, w, h, 0, 0, TAU)
    c.fillStyle = fill
    c.fill()
    if (out) game.stroke(out, weight)
  }
  function pill(x, y, w, h, r, fill, out = ink, sz = 1.7) {
    c.beginPath()
    roundPath(c, x, y, w, h, r)
    c.fillStyle = fill
    c.fill()
    if (out) game.stroke(out, sz)
  }
  function stitch(a, b, x, y, diam, color, edge = ink, w = 1.55) {
    c.beginPath()
    c.moveTo(a, b)
    c.lineTo(x, y)
    if (edge) game.stroke(edge, diam + w * 2)
    game.stroke(color, diam)
  }
  function shoe(x, y, angle, fill, lace, facing, depth = 0) {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.scale(facing, 1)
    if (Math.abs(depth) > 0.69) {
      const retreat = depth < 0
      pill(-5.9, -4.9, 11.8, 10.1, 4.2, fill)
      pill(-5.4, 1.8, 10.8, 2.4, 1.2, lace, null)
      if (!retreat) {
        stitch(-2, -1.7, 2, -1.7, 1.3, lace, null)
        stitch(-1.6, 0.2, 1.6, 0.2, 1.2, lace, null)
      } else pill(-2.2, -4, 4.4, 2.1, 0.8, lace, null)
      c.restore()
      return
    }
    c.beginPath()
    c.moveTo(-5, -3.6)
    c.quadraticCurveTo(-1, -6, 3, -3.4)
    c.lineTo(4, -2.5)
    c.quadraticCurveTo(9.8, -2.3, 9.4, 2.1)
    c.quadraticCurveTo(8.8, 4.3, 5, 4.2)
    c.lineTo(-4.6, 4.2)
    c.quadraticCurveTo(-7, 3, -5, -3.6)
    c.fillStyle = fill
    c.fill()
    game.stroke(ink, 1.75)
    stitch(-4, 2.25, 7.5, 2.25, 2.15, lace, null)
    stitch(1.5, -2, 3, -0.8, 1.35, lace, null)
    c.restore()
  }
  function limb(a, b, x, y, length, side, wide, high, low) {
    const dx = x - a,
      dy = y - b,
      d = Math.max(1, game.cool(dx, dy))
    const k = Math.sqrt(Math.max(0, length * length - d * d * 0.25)) * side
    const m = (a + x) * 0.5 + (dy / d) * k,
      n = (b + y) * 0.5 - (dx / d) * k
    c.beginPath()
    c.moveTo(a, b)
    c.lineTo(m, n)
    c.lineTo(x, y)
    game.stroke(ink, wide + 3)
    stitch(m, n, x, y, wide - 0.5, low, null)
    stitch(a, b, m, n, wide, high, null)
    return [m, n]
  }
  function humanLeg(a, side, hip, lift) {
    const s = a.pose,
      n = a.n,
      amp = s.gait,
      t = s.cad + (side === 1 ? 0 : pi),
      glide = s.glide
    const sn = Math.sin(t),
      stride = -sn * (0.825 + 0.175 * sn * sn) * amp
    const high = clamp((0.37 - Math.cos(t - 0.28)) / 1.37, 0, 1) * amp
    const dx = s.stepX,
      dy = s.stepY,
      dir = Math.abs(dx) > 0.23 ? Math.sign(dx) : s.side
    const lean = side * (5.55 + 1.42 * Math.abs(dy) * amp - 2.6 * Math.abs(dx) * amp)
    const from = side * 4.3 + hip,
      ax = lean + stride * dx * 14.6 - 11 * glide * dx
    const ay =
      22.7 +
      side * 1.35 * (1 - Math.abs(dy)) +
      stride * dy * 7.8 -
      high * (10 - 3 * Math.abs(dy)) -
      5 * glide
    const dark = side === s.side
    const jean = n === 2 ? '#2f72b6' : n === 3 ? '#169279' : '#35486c'
    const bend = dx + side * (1 - Math.abs(dx)) * 0.36
    const leg = limb(
      from,
      7 - lift,
      ax,
      ay,
      10.4,
      bend,
      8.1,
      dark ? '#293656' : jean,
      n === 2 ? jean : skins[n]
    )
    if (n !== 2) stitch(mix(leg[0], ax, 0.72), mix(leg[1], ay, 0.72), ax, ay, 7.5, '#f8f7ff', null)
    const roll = dx * (high * 0.86 - stride * 0.24 + glide * 0.4) + side * dy * high * 0.14
    shoe(ax, ay, roll, dark ? '#253659' : shoeColors[n], n === 2 ? '#e5a462' : '#fffceb', dir, dy)
  }
  function rucksack(n, y, side) {
    c.save()
    c.translate(-9 * side, y)
    const tint = ['#ce7436', '#f96896', '#246094', '#ef4855'][n]
    pill(-8, -7, 15, 19, 4, tint)
    pill(-6, 1, 11, 8, 3, tint)
    if (n === 3) {
      stitch(0, 1, 0, 8, 2.6, white, null)
      stitch(-3, 4, 3, 4, 2.6, white, null)
    } else {
      stitch(-4, 3, 3, 3, 1.6, '#ffd482', null)
      oval(2, 5, 1, 1, '#ffe8b4')
    }
    c.restore()
  }
  function wearGun(a, gunId, bodyY) {
    const asc = a === p ? game.isEvolved() : !!mods['amplify' + gunId],
      gunArt = (asc ? 100 : 43) + gunId
    const s = a.pose,
      dir = s.gunFace,
      n = a.n,
      angle = Math.atan2(Math.sin(s.aim), Math.abs(Math.cos(s.aim)))
    const age = game.elapsed - s.shot,
      recoil = (age < 0.16 ? Math.pow(1 - age / 0.16, 3) : 0) * s.heat
    const alpha = angle - 0.148 * recoil,
      foreshorten = 1 - 0.21 * Math.max(0, Math.sin(angle)),
      r = (asc ? 20.8 : 18.6) * foreshorten - recoil * 6.1
    const fired = age < 0.16,
      yy = bodyY + 2.4,
      H = Math.cos(alpha),
      V = Math.sin(alpha)
    c.save()
    c.translate(0, yy)
    c.scale(dir, 1)
    const slide = dir * game.holdOffset(s, V),
      x = r * H + slide,
      y = r * V
    const wristX = (r - 5) * H - 4 * V + slide,
      wristY = (r - 5) * V + 4.3 * H
    const shoulderY = -3.2 + 2.4 * Math.max(0, V)
    stitch(7, shoulderY, x + 2 * H, y + 2 * V, 6, skins[n])
    c.save()
    c.translate(x, y)
    c.rotate(alpha + 0.38)
    const len = (asc ? (gunId === 4 ? 58 : 52) : gunId === 4 ? 48 : gunId === 2 ? 44 : 40) * foreshorten
    if (asc) {
      const bright = game.aura[gunId]
      const haze = c.createRadialGradient(0, 0, 2, 0, 0, len * 0.68)
      haze.addColorStop(0, '#ffff9cbb')
      haze.addColorStop(0.46, bright + '77')
      haze.addColorStop(1, bright + '00')
      c.fillStyle = haze
      c.fillRect(-len, -len, len * 2, len * 2)
      for (let j = 0; j < 3; j++) {
        const t = game.elapsed * 3.5 + (j * TAU) / 3,
          h = 1.75 + 0.8 * Math.sin(2 * t)
        c.save()
        c.translate(Math.cos(t) * len * 0.53, Math.sin(t) * len * 0.41)
        c.rotate(t + 0.785)
        c.fillStyle = white
        c.fillRect(-h, -h, h * 2, h * 2)
        c.restore()
      }
    }
    if (sprites[gunArt]) drawFrame(c, sprites[gunArt], -len / 2, -len / 2, len, len)
    c.restore()
    const shoulder = -8.2
    const elbowX = shoulder + (wristX - shoulder) * 0.4 - 2,
      elbowY = 1 + wristY * 0.5
    stitch(shoulder, shoulderY, elbowX, elbowY, 8.2, jerseys[n])
    stitch(elbowX, elbowY, wristX, wristY, 6.6, n === 0 ? '#ffce30' : skins[n])
    oval(wristX, wristY, 4.8, 4.2, skins[n], ink, 1.45)
    if (fired) {
      c.save()
      c.translate(slide, 0)
      c.rotate(alpha)
      c.translate(r + len * 0.46, 0)
      game.muzzleFX(gunId, age, s.heat, asc)
      c.restore()
    }
    c.restore()
  }
  function human(a) {
    const s = a.pose,
      g = a === p ? game.gun : game.teamGun,
      n = a.n,
      dir = s.side,
      walk = s.gait,
      t = s.cad
    const glide = s.glide,
      near = s.style <= 1,
      gunFront = Math.sin(s.aim) > -0.34
    const bob = 3.1 * walk * Math.sin(t - 0.19) ** 2,
      air = glide * 4.5,
      lift = bob + air + 0.7 * (1 - walk) * Math.sin(s.cycle * 3.1 + n)
    const base = 2 - lift,
      hip = s.hx * 1.3 - 1.35 * Math.sin(t) * walk
    const kick = Math.max(0, 1 - (game.elapsed - s.shot) * 8) * s.heat
    c.save()
    c.lineJoin = c.lineCap = 'round'
    if (a.hp <= 0) {
      c.translate(0, 13)
      c.rotate(-0.72 * dir)
      c.globalAlpha *= 0.7
    }
    if (!gunFront) wearGun(a, g, base)
    humanLeg(a, dir, hip, lift)
    humanLeg(a, -dir, hip, lift)
    c.save()
    c.translate(hip, base)
    const lean = s.hx * 0.167 + glide * 0.31 * s.ux + 0.045 * Math.sin(t) * walk - kick * 0.09 * s.gunFace
    c.rotate(lean)
    const rhythm = 0.85 * Math.sin(s.cycle * 3.1 + n) + walk * Math.sin(t - 0.45) * 1.45
    if (near) rucksack(n, rhythm * 0.9 - 2, dir)
    const width = n === 2 ? 13 : 10.7
    pill(-width, -12, width * 2, 20, 6, jerseys[n], ink, 2)
    pill(-width + 1.3, 1, width * 2 - 2.6, 5.8, 2.4, darkTop[n], null)
    stitch(-2, -3, 1, 3.7, 1.2, '#ffefa2', null)
    if (n === 2) pill(-10, -4, 20, 12, 3, '#3878ac')
    if (near && s.style === 1) {
      stitch(-7 * dir, -10, -6 * dir, 4, 2.8, '#70402b')
      oval(-6 * dir, -1, 2.4, 2.4, '#ffca2e', ink, 1)
    }
    if (!near) rucksack(n, rhythm * 0.8 - 0.3, s.style === 3 ? 0 : dir * 0.56)
    c.restore()
    const swing = 0.065 * walk * Math.sin(t - 0.62)
    const headX = hip + s.hx * 3.4 + glide * s.ux * 7 - kick * dir * 1.4
    if (n === 0 || n === 1) {
      const col = n === 0 ? '#ff542c' : '#fff086',
        len = 11 + 17 * walk
      const dx = s.cloth * len,
        dy = 9 - 5 * walk - 6 * s.hy,
        lip = (0.94 + walk * 1.36) * Math.sin(9 * game.runTime + t * 0.37)
      c.save()
      c.translate(headX, base - 7)
      c.beginPath()
      c.moveTo(-dir * 4, 0)
      c.quadraticCurveTo(dx * 0.57, dy * 0.26 + lip, dx, dy - 3.2 - lip)
      c.lineTo(dx * 0.84, dy + 0.8 - lip)
      c.lineTo(dx * 1.08, dy + 4 - lip)
      c.quadraticCurveTo(dx * 0.46, dy + lip, -dir * 4, 6)
      c.closePath()
      c.fillStyle = col
      c.fill()
      game.stroke(ink, 1.35)
      c.restore()
    }
    c.save()
    c.translate(headX, base - 22.8 + walk * 0.56 * Math.sin(2 * t - 0.64) - glide * 2)
    c.rotate(swing + s.hx * 0.089 + s.ux * glide * 0.19 + Math.sin(s.look) * dir * 0.05 - kick * 0.04 * dir)
    c.scale(dir, 1)
    const head = faceFrame(n, s.style, game.expression(a)),
      size = n === 2 ? 51 : n === 1 ? 49 : 47
    if (head) drawFrame(c, head, -size * 0.5, -size * 0.5, size, size)
    c.restore()
    if (gunFront) wearGun(a, g, base)
    c.restore()
  }
  function bodyFX(a, who) {
    const sz = a.size
    if (who && a.guard > 0) {
      c.beginPath()
      ellipsePath(c, 0, -3, sz * 0.56, sz * 0.61, 0, 0, TAU)
      game.stroke('#1784d89f', 3.8)
      game.stroke('#f0ffff', 1.45)
      for (let i = 0; i < a.guard; i++)
        oval((i - (a.guard - 1) / 2) * 6, sz * 0.49, 2.4, 2.4, cyan, '#045986', 1.3)
    }
    if (a.hit > 0 && who) oval(0, -8, 24, 31, '#ff5c3f20')
  }
  function walker(e) {
    if ((e.n === 7 || e.n === 32) && sprites[e.n === 7 ? 140 : 141]) {
      const action = soloMotion(e, game.elapsed)
      const dir = Math.cos(action.angle ?? Math.PI / 2)
      const facing = Math.abs(dir) > 0.14 ? -Math.sign(dir) : -e.pose.side
      drawBoss(game, e.n === 7 ? 0 : 1, e, e.size, facing, action, e.fallen, e.pose.cycle)
      return
    }
    const s = e.pose,
      sz = e.size,
      n = e.n,
      k = s.cad,
      w = s.gait,
      dir = s.side,
      dog = n === 30,
      fly = n === 32
    const lift = fly ? 3 + Math.sin(s.cycle * 3) * 4 : Math.abs(Math.sin(k)) * w * 3.3
    const hurt = e.hit > 0 ? e.hit / 0.11 : 0
    const motion = enemyMotion(e, game.elapsed)
    const hip = motion?.hip || 0,
      sink = motion?.sink || 0
    const sway = fly ? 0.06 * Math.sin(s.cycle * 2) : Math.sin(k) * w * (n === 4 ? 0.11 : 0.065)
    const knock = Math.cos(e.hitAngle || 0) * dir * hurt
    const lean = (motion?.lean || 0) + knock * 0.19 + sway
    const upper = n >= 80 || [4, 5, 6, 7, 25, 26, 27, 28, 29, 31].includes(n)
    const edge =
      n >= 80
        ? [0.791, 0.8, 0.79, 0.8, 0.79, 0.78, 0.807, 0.785, 0.77, 0.765, 0.79, 0.78][n - 80]
        : n === 6
          ? 0.88
          : n === 7
            ? 0.817
            : n === 4
              ? 0.713
              : n === 31
                ? 0.73
                : n === 29
                  ? 0.767
                  : n === 25
                    ? 0.758
                    : 0.718
    c.save()
    c.scale((sz / 50) * dir, sz / 50)
    c.lineJoin = c.lineCap = 'round'
    if (upper || dog) {
      const count = dog ? 4 : 2
      for (let i = 0; i < count; i++) {
        const back = i % 2 === 0,
          leg = k + (back ? 0 : pi) + (i >= 2 ? pi : 0),
          d = dog ? (i < 2 ? -11 : 9) : back ? -5.25 : 5.25
        const high = Math.max(0, -Math.cos(leg)) * w
        const kick = back ? 0 : motion?.kick || 0
        const x = d + kick - Math.sin(leg) * w * (n === 6 ? 5 : 9) * (0.32 + 0.68 * Math.abs(s.stepX)),
          y = 19.5 - Math.abs(kick) * 0.68 - high * 7 + (back ? -0.7 : 1) - s.stepY * Math.sin(leg) * w * 3
        const trousers =
          n >= 80
            ? [
                '#1199bc',
                '#d6f4ff',
                '#5e4b8c',
                '#d8342a',
                '#1c6add',
                '#1e8843',
                '#724627',
                '#792c91',
                '#2569b3',
                '#ffe6dc',
                '#fcce49',
                '#542b74'
              ][n - 80]
            : n === 4
              ? '#906348'
              : n === 7
                ? '#474364'
                : n === 5
                  ? '#2b6599'
                  : n === 31
                    ? '#5d6784'
                    : n === 26
                      ? '#536789'
                      : '#7c4e79'
        const sock =
          n === 4
            ? '#78df91'
            : n === 25 || dog
              ? '#abdf3f'
              : n === 6
                ? '#9fdf6b'
                : n === 7
                  ? '#855ba5'
                  : n === 31
                    ? '#343a51'
                    : '#6bcab4'
        const foot =
          n >= 80
            ? n === 81
              ? '#bfdfff'
              : n === 89
                ? '#ff726c'
                : '#44363c'
            : n === 5 || n === 26
              ? '#d84c4a'
              : n === 7 || n === 31
                ? '#684b3e'
                : sock
        const y0 = (dog ? 0.63 : edge) * 50 - 30 - lift + sink
        const joint = dog ? (i < 2 ? -12 : 1) : d * 0.91
        limb(joint + hip, y0, x, y, 8.25, 1, n === 6 ? 8 : dog ? 4.6 : 6.3, dog ? sock : trousers, sock)
        if (n >= 80) {
          c.save()
          c.translate(x, y)
          c.rotate(0.49 * high - 0.13 * Math.sin(leg) * w)
          pill(-4.6, -3.7, 9.6, 7.1, 2.1, foot, ink, 1.25)
          pill(-4.4, -1.7, 11.8, 5.3, 2.2, foot, ink, 1.4)
          stitch(-3, 2.2, 6, 2.2, 1.25, n === 81 ? '#769de8' : '#edc995', null)
          stitch(-1, -2, 1.4, -2, 1, white, null)
          c.restore()
          continue
        }
        c.save()
        c.translate(x, y)
        c.rotate(0.5 * high)
        oval(1, 1, n === 6 ? 7 : 5.1, n === 6 ? 3.8 : 3.15, foot, ink, 1.35)
        if (n === 5 || n === 26 || n === 7) stitch(-2, 2.4, 4.2, 2.4, 1.25, white, null)
        c.restore()
      }
    }
    c.translate(
      knock * 3 + hip,
      -lift - 0.1 - 1.3 * hurt + sink + Math.sin(s.cycle * 3 + e.phase) * 0.7
    )
    c.rotate(lean)
    const icon = sprites[n],
      h = dog ? 0.675 : upper ? edge : 1
    if (icon) {
      // 四足前扑时腹部随肩胯扭转，补齐裁掉原腿后露出的腹线与铃铛。
      if (dog) {
        oval(-6.6, 6.6, 10.3, 5.9, '#b9eb45', ink, 1.25)
        oval(5.9 - lean * 4, 11.3, 2.7, 2.8, '#ffc324', ink, 1.2)
      }
      if (upper && n < 80 && n !== 6 && n !== 7 && n !== 25) {
        const jacket =
          n === 5
            ? '#d84137'
            : n === 26
              ? '#308087'
              : n === 31
                ? '#3a4868'
                : n === 4
                  ? '#705193'
                  : '#64537b'
        pill(-9.8, h * 50 - 31, 17, 7, 2.7, jacket, ink, 1.2)
      }
      if (n >= 80 || hurt > 0.28) c.save()
      if (n >= 80) {
        const v = -25 + h * 50
        c.beginPath()
        c.moveTo(-26, -26)
        c.lineTo(26, -26)
        c.lineTo(26, v - 4)
        c.quadraticCurveTo(10, v + 1.4, 0, v)
        c.quadraticCurveTo(-13, v + 1, -26, v - 3)
        c.closePath()
        c.clip()
      }
      const crop = n >= 80 ? 1 : h
      drawFrame(c, icon, -25, -25, 50, 50 * crop, crop)
      if (e.fallen) game.crossEyes(n)
      else if (n >= 80 && n !== 87 && hurt > 0.1) game.flinch(n)
      if (hurt > 0.28) {
        c.globalCompositeOperation = 'lighter'
        c.globalAlpha *= Math.min(0.91, 0.64 * hurt * hurt)
        drawFrame(c, icon, -25, -25, 50, 50 * crop, crop)
      }
      if (n >= 80 || hurt > 0.28) c.restore()
      if (motion) enemyGesture(game, e, motion)
    }
    c.restore()
  }
  function tinyBar(a, w, y, col, h = 4) {
    pill(-w / 2 - 1, y - 1, w + 2, h + 2, h / 2 + 1, '#142843', null)
    if (a.hp > 0) pill(-w / 2, y, Math.max(1, w * (a.hp / (a.max || 100))), h, h / 2, col, null)
  }
  function draw(a) {
    const h = a.team != null,
      s = a.pose || game.makePose(a),
      sz = a.size
    c.save()
    c.translate(a.x, a.y)
    if (!h) {
      if (s.arrive > 0) c.globalAlpha = clamp((game.elapsed - s.arrive) / 0.19, 0, 1)
      c.globalAlpha *= a.alpha || 1
    }
    const y = h ? 26 : sz * 0.421
    oval(0, y + 2, sz * (h ? 0.323 : 0.334), sz * 0.092, '#30402845')
    if (h) {
      oval(0, y, 25, 9, a === p ? '#ffb71144' : '#1a8df02a', a === p ? '#e69411' : '#1d77d3', 3)
      if (a === p && s.gait > 0.2) {
        c.save()
        c.translate(0, y)
        c.rotate(Math.atan2(s.vy, s.vx))
        c.globalAlpha *= s.gait
        c.beginPath()
        c.moveTo(31, -5)
        c.lineTo(40, 0)
        c.lineTo(31, 5)
        c.lineTo(33, 0)
        c.closePath()
        c.fillStyle = '#ffa110'
        c.fill()
        game.stroke('#733a10', 1.8)
        c.restore()
      }
      c.save()
      if (a.hit > 0) c.translate(-s.side * 3.5 * Math.sin((pi * a.hit) / 0.19), 2)
      human(a)
      c.restore()
    } else {
      const k = clamp(a.hit / 0.13, 0, 1)
      c.save()
      if (k > 0) {
        const j = Math.sin(k * pi) * Math.min(a.snap || 1, 1.7)
        c.translate(3 * j * Math.cos(a.hitAngle || 0), 3 * j * Math.sin(a.hitAngle || 0) - j * 1.35)
        c.scale(1 + 0.08 * j, 1 - 0.074 * j)
      }
      walker(a)
      c.restore()
    }
    bodyFX(a, h)
    if (!h && a !== game.chief && (a.hp < a.max || a.elite)) {
      const w = a.elite ? 45 : 26,
        y = -sz * 0.57
      tinyBar(a, w, y, a.elite ? '#ff8127' : red, a.elite ? 4 : 3)
      if (a.trailLife > a.hp && a.hit > -0.16) {
        c.fillStyle = '#fff7b1'
        c.fillRect(
          -w / 2 + (w * a.hp) / a.max,
          y,
          ((w * (a.trailLife - a.hp)) / a.max) * clamp((a.hit + 0.16) / 0.22, 0, 1),
          a.elite ? 4 : 3
        )
      }
    }
    c.restore()
  }
  function nameplate(a) {
    const co = a === p ? '#ffda42' : '#75eaff'
    c.save()
    c.translate(a.x + a.pose.tagDX, a.y - 61 + Math.abs(a.pose.tagDX) * 0.35)
    if (a.hp) {
      pill(-13, -12, 26, 14, 5, '#163252', null)
      c.font = '900 11px system-ui'
      c.textAlign = 'center'
      c.fillStyle = co
      c.fillText(a === p ? '1P' : '2P', 0, -1)
      tinyBar(a, 35, 3, co, 3.7)
    } else {
      game.text(a.rescue ? '救援中' : a === q ? '靠近救援' : '等待救援', 0, 0, red)
      pill(-20, 6, 40, 4, 2, '#173153', null)
      if (a.rescue) pill(-20, 6, (40 * a.rescue) / 0.8, 4, 2, cyan, null)
    }
    c.restore()
  }

  Object.assign(game, { ink, oval, pill, stitch, walker, draw, nameplate })
}
