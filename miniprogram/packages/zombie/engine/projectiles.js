'use strict'

const { ellipsePath } = require('./canvas')
const { weapons } = require('./catalog')

// 枪口、弹壳、曳光和飞行结束时的伤害回调。
module.exports = function installProjectiles(game) {
  const { math, c, TAU, white, inkRandom, dist, clamp, at, p } = game
  const flying = [],
    casings = [],
    smokePops = []
  const contours = [
    '#c56308',
    '#d74b1d',
    '#9e370a',
    '#217d91',
    '#ae253e',
    '#8e3d28',
    '#205ed6',
    '#d42f10',
    '#108cb8',
    '#507d16',
    '#802ac7',
    '#a34f0c'
  ]
  function leadInk(col, r) {
    c.fillStyle = col
    c.fill()
    if (r) game.stroke(r, 1.5)
  }
  function bead(x, y, rx, ry, col, rim) {
    c.beginPath()
    ellipsePath(c, x, y, rx, ry, 0, 0, TAU)
    leadInk(col, rim)
  }
  function glint(x, y, s, color, n = 4) {
    c.beginPath()
    for (let i = 0; i < n * 2; i++) {
      const a = (i * game.pi) / n,
        l = (i % 2 ? 0.28 : 1) * s
      c.lineTo(x + math.cos(a) * l, y + math.sin(a) * l)
    }
    c.closePath()
    leadInk(color)
  }
  function muzzleFX(id, age, h, asc = false) {
    if (asc) return game.ascMuzzle(id, age)
    const t = age / [0.083, 0.126, 0.062, 0.066, 0.133, 0.15, 0.109, 0.13, 0.13, 0.14, 0.105, 0.108][id]
    if (!(t >= 0 && t < 1)) return
    const col = weapons[id][6],
      rim = contours[id],
      a = 1 - t
    c.save()
    c.globalAlpha *= Math.min(1, a * 1.63)
    const s = (0.77 + 0.32 * (h || 0.4)) * (0.79 + 0.31 * a)
    c.scale(s, s)
    c.lineJoin = c.lineCap = 'round'
    bead(2, 0, 16, 12, col + '40')
    if (id === 6 || id >= 8) {
      bead(4, 0, 7 + 2 * t, 7 + 2 * t, col, rim)
      c.save()
      c.translate(4, 0)
      c.rotate(t * 2.4)
      glint(0, 0, id === 6 ? 14 : 9, white, id === 8 ? 6 : 4)
      c.restore()
      if (id === 10 || id === 11) {
        c.beginPath()
        ellipsePath(c, 4 + 17 * t, 0, 3, 6 + 8 * t, 0, 0, TAU)
        game.stroke(col, 3)
        game.stroke(white, 1)
      }
      if (id === 9)
        for (let i = -1; i <= 1; i++) bead(7 + t * (12 + 5 * i), i * 11 * t, 2, 2, '#baff39', rim)
    } else {
      const len = [24, 26, 19, 15, 40, 22, 0, 21][id]
      const fan = [0.8, 1.35, 0.8, 0.6, 1.25, 1.15, 0, 0.67][id]
      for (let k = 0; k < 2; k++) {
        c.save()
        c.scale(k ? 0.59 : 1, fan * (k ? 0.61 : 1))
        c.beginPath()
        c.moveTo(-2, 0)
        c.lineTo(6, -7)
        c.lineTo(5, -3)
        c.lineTo(12, -10)
        c.lineTo(9, -3.6)
        c.lineTo(len, 0)
        c.lineTo(9, 3)
        c.lineTo(14, 8)
        c.lineTo(6, 4)
        c.lineTo(7, 7)
        c.closePath()
        leadInk(k ? white : id === 3 ? '#69fafd' : '#ffb416', k ? null : rim)
        c.restore()
      }
      if (id === 1 || id === 4 || id === 5) {
        for (const j of [-1, 1]) {
          bead(12 + t * 9, j * (9 + 3 * t), 3, 1.35, white)
          bead(16 + t * 11, j * (10 + 5 * t), 1.6, 1.6, col)
        }
      }
    }
    c.restore()
  }
  function ejectShell(f, id, ang) {
    if (id > 5) return
    const side = math.cos(ang) > 0 ? 1 : -1
    for (let i = 0; i < (id === 1 ? 2 : 1); i++) {
      casings.push({
        x: f.x - math.cos(ang) * 17,
        y: f.y - math.sin(ang) * 17,
        age: 0,
        u: -side * (51 + inkRandom() * 43 + i * 30),
        v: 84 + inkRandom() * 72,
        rot: side * (10 + inkRandom() * 14),
        id
      })
    }
  }
  function launch(from, to, id, onHit, opts = {}) {
    const d = dist(from, to),
      speed = [1400, 1150, 1540, 1460, 3200, 654, Infinity, 765, 940, 780, Infinity, 740][id]
    let life = id === 5 ? clamp(0.06 + d / speed, 0.094, 0.33) : d < 30 ? 0 : Math.min(0.225, d / speed)
    const f = {
      x: from.x,
      y: from.y,
      tx: to.x,
      ty: to.y,
      to,
      id,
      life,
      onHit,
      t: -(opts.delay || 0),
      after: [0.066, 0.068, 0.054, 0.055, 0.18, 0.026, 0.152, 0.12, 0.072, 0.067, 0.103, 0.1][id],
      ...opts
    }
    if (!f.life && !f.delay) {
      if (onHit) onHit(at(f.tx, f.ty))
      f.onHit = null
    }
    if (!f.hidden || f.onHit) flying.push(f)
  }
  function allyTrace(from, e, id, onHit) {
    if (!Number.isInteger(id) || id < 0 || id > 3) id = 3
    launch(from, e, id, onHit, { ally: true })
    if (id === 1) {
      const a = math.atan2(e.y - from.y, e.x - from.x),
        r = dist(from, e)
      for (const k of [-1, 1])
        launch(
          from,
          at(from.x + r * math.cos(a + k * 0.235), from.y + r * math.sin(a + k * 0.235)),
          1,
          null,
          { ally: true }
        )
    }
  }
  function burstCloud(pt) {
    smokePops.push({ x: pt.x, y: pt.y, t: 0 })
  }
  function tickBallistics(dt) {
    for (const arr of [casings, smokePops])
      for (let i = arr.length - 1; i >= 0; i--) {
        const o = arr[i],
          shell = arr === casings
        if ((shell ? (o.age += dt) : (o.t += dt)) > (shell ? 0.52 : 0.385)) arr.splice(i, 1)
      }
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]
      f.t += dt
      if (f.t < 0) continue
      if (f.id === 10 && !f.split && game.gun === 10 && p.hp) {
        const m = game.barrel(p, p.pose.aim)
        f.x = m.x
        f.y = m.y
      }
      if (
        f.id !== 5 &&
        f.to.hp > 0 &&
        (f.t <= f.life + dt || f.id === 10) &&
        math.hypot(f.to.x - f.tx, f.to.y - f.ty) < 26
      ) {
        f.tx = f.to.x
        f.ty = f.to.y
      }
      if (f.t >= f.life && f.onHit) {
        const fn = f.onHit
        f.onHit = null
        fn(at(f.tx, f.ty))
      }
      if (f.t >= f.life + f.after || (f.hidden && !f.onHit)) flying.splice(i, 1)
    }
  }
  function paintShell(o) {
    const t = o.age,
      x = o.x + o.u * t,
      y = o.y + 52 * t,
      k = t - o.v / 370,
      z = k < 0 ? t * (o.v - 370 * t) : Math.max(0, k * (0.38 * o.v - 370 * k))
    const r = o.id === 1 ? 4.9 : o.id === 4 || o.id === 5 ? 4.4 : 3.2
    c.save()
    c.globalAlpha = clamp((0.52 - t) * 8, 0, 1)
    bead(x, y + 4, r + 1, 1.6, '#6d523950')
    c.translate(x, y - z)
    c.rotate(t * o.rot)
    c.beginPath()
    c.rect(-r, -r * 0.53, 2 * r, r * 1.06)
    leadInk(o.id === 1 ? '#ec4d25' : '#ffca34', '#784627')
    game.rect(-r, -r * 0.5, 1.8, r, white)
    game.rect(-r * 0.3, -r * 0.5, r, 1, '#fff494')
    c.restore()
  }
  function fireStreams(behind) {
    c.save()
    c.lineCap = c.lineJoin = 'round'
    let dragon = null
    for (const f of flying)
      if (f.id === 7 && f.asc && !f.hidden && f.t >= 0 && (!dragon || dragon.t > dragon.life + 0.032))
        dragon = f
    for (const f of flying)
      if (f.id === 7 && !f.hidden && f.t >= 0) {
        const w = math.atan2(f.ty - f.y, f.tx - f.x),
          len = Math.max(1, math.hypot(f.ty - f.y, f.tx - f.x))
        const t = Math.min(1, f.t / (f.life || 0.01)),
          u = clamp((f.t - f.life) / f.after, 0, 1)
        const head = len * t,
          tail = len * Math.max(0, t - 0.83 + u * 0.83)
        c.save()
        c.translate(f.x, f.y)
        c.rotate(w)
        c.globalAlpha = (1 - u) * (behind ? 0.85 : 0.92)
        if (f.asc) {
          if (f === dragon || (behind && f.t < f.life)) game.dragonBreath(head, tail, behind)
          c.restore()
          continue
        }
        for (let i = 0; i < 8; i++) {
          const m = (i + 1) / 8
          const a = tail + (head - tail) * m
          const r = 3 + Math.min(24, a * 0.26) * (1 - u * 0.32)
          const b = math.sin(game.elapsed * 16 - i * 1.53) * r * 0.36
          if (behind) {
            bead(a, b, r * 1.38, r * 0.94, '#ff6619d6')
            bead(a - r * 0.27, b - 0.7, r * 1.15, r * 0.67, '#ffb019')
            bead(a - r * 0.51, b, r * 0.75, r * 0.4, '#fff0a0')
            if (i % 2)
              for (const v of [-1, 1]) {
                const y = b + v * r * 0.82
                game.crestPath(
                  [a - r, y, a + r * 1.65, y + v * r * 0.54, a + r * 0.46, y - 0.42 * v * r],
                  '#ff7522d6',
                  null
                )
              }
          } else if (a < 48) bead(a, b, r * 1.05, r * 0.34, '#fffbd6')
          else if (i % 2) {
            glint(a - 6, b - r, 4.8, '#ff7731')
            glint(a - 6, b - r, 3.5, '#fff68d')
          }
        }
        c.restore()
      }
    c.restore()
  }
  function drawBallistics() {
    fireStreams(false)
    c.save()
    c.lineCap = c.lineJoin = 'round'
    for (const o of casings) paintShell(o)
    const coat = require('../../../utils/atelier-skins').skin(game.canvas)
    for (const f of flying) {
      if (f.t < 0 || f.hidden || f.id === 7) continue
      const g = f.id,
        col = f.ally ? '#61f9fe' : coat ? (coat.index===1?'#ff9931':'#8bfbff') : weapons[g][6],
        rim = f.ally ? '#247599' : contours[g],
        t = f.life ? Math.min(f.t / f.life, 1) : 1,
        u = clamp((f.t - f.life) / f.after, 0, 1),
        x = f.tx - f.x,
        y = f.ty - f.y,
        r = Math.max(1, math.hypot(x, y)),
        angle = math.atan2(y, x),
        age = f.t / (f.life + f.after)
      c.save()
      c.globalAlpha = (1 - u) * (f.ally ? 0.8 : 1)
      c.translate(f.x, f.y)
      if (coat && !f.ally && !f.asc && g!==5) {
        c.save(); c.rotate(angle); c.translate(r*t,0)
        const colors=coat.index===1?['#ff733b','#ffdd62']:['#427dff','#b0feff']
        for(let j=0;j<2;j++){
          c.strokeStyle=colors[j]; c.lineWidth=j?1.25:3
          c.beginPath(); c.moveTo(0,0); c.lineTo(-Math.min(r*t,26-j*6),0); c.stroke()
        }
        if (u>0) for(let i=0;i<6;i++){
          c.rotate(1.047);c.fillStyle=colors[i%2];c.fillRect(3+u*12,0,5*(1-u),1.6)
        }
        c.restore()
      }
      if (f.asc) {
        game.ascTrail(f, x, y, r, angle, t, u)
        c.restore()
        continue
      }
      if (g === 5) {
        const height = clamp(0.38 * r, 14, 63),
          lift = 4 * height * t * (1 - t)
        bead(t * x, t * y + 3, 8, 3.5, '#453a5266')
        c.beginPath()
        for (let k = 0; k <= 8; k++) {
          const h = Math.max(0, t - k * 0.044)
          c.lineTo(x * h, y * h - 4 * height * h * (1 - h))
        }
        game.stroke('#bc520899', 8)
        game.stroke('#ffaf2d', 5)
        game.stroke('#fff7bc', 2)
        c.translate(t * x, t * y - lift)
        c.rotate(11 * t)
        bead(0, 0, 9, 9, '#51677a', '#272236')
        bead(-2, -3, 3, 2, white)
        game.rect(5, -3, 5, 6, '#ffb225')
        glint(11, 0, 7, '#ff6419')
        glint(11, 0, 4, white)
        c.restore()
        continue
      }
      c.rotate(angle)
      const end = r * t
      if (g === 10) {
        const w = 4.5 + 3 * f.boost
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(r, 0)
        game.stroke('#bd37ff4d', w + 9)
        game.stroke('#8c26bd', w + 1.7)
        game.stroke('#fa6bff', w)
        game.stroke(white, w * 0.44)
        for (let i = 0; i < 3; i++) {
          const h = (age + i) / 3
          c.beginPath()
          ellipsePath(c, r * h, 0, 2.2, w * 0.95, 0, 0, TAU)
          game.stroke('#ec8bff', 3)
          game.stroke(white, 1)
        }
        glint(r, 0, 10, white)
      } else if (g === 6) {
        const m = Math.max(3, Math.round(r / 14)),
          w = f.jump ? 3.5 : 5
        c.beginPath()
        c.moveTo(0, 0)
        for (let i = 1; i < m; i++)
          c.lineTo((i * r) / m, (i % 2 ? 1 : -1) * (3.5 + math.sin(16 * age + i) * 3))
        c.lineTo(r, 0)
        game.stroke('#1b78ff54', 12)
        game.stroke('#1672dd', w + 2)
        game.stroke('#50e9ff', w)
        game.stroke('#f1ffff', w * 0.45)
        glint(r, 0, 12 * (1 - age), white, 5)
      } else if (g === 4) {
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(end, 0)
        game.stroke('#ff30484d', 12)
        game.stroke(rim, 5)
        game.stroke('#ff9562', 3.5)
        game.stroke(white, 1.8)
        for (let i = 24; i < end; i += 41) {
          c.beginPath()
          ellipsePath(c, i, 0, 3.2, 4 + u * 8, 0, 0, TAU)
          game.stroke('#ff8c5e', 2.5)
          game.stroke('#ffefe0', 1.2)
        }
        glint(end, 0, 6, white)
      } else {
        const bend = f.bend || 0,
          w = (g === 1 ? 1.6 : g === 2 ? 2.6 : g === 3 ? 1.85 : 3) * (f.ally ? 0.78 : 1)
        const tr =
          (g === 8 || g === 9 ? 43 : g === 1 ? 24 : g === 2 ? 50 : g === 3 ? 25 : 39) * (1 - u * 0.68)
        const tail = Math.max(0, end - tr)
        c.beginPath()
        for (let i = 0; i <= 6; i++) {
          const h = (tail + ((end - tail) * i) / 6) / r
          c.lineTo(r * h, bend * 4 * h * (1 - h))
        }
        game.stroke(rim + 'ac', 2 * w + 1.6)
        game.stroke(col, w * 1.55)
        game.stroke(white, 0.69 * w)
        c.translate(end, bend * 4 * t * (1 - t))
        if (g === 8) {
          c.beginPath()
          c.moveTo(10, 0)
          c.lineTo(0, 6)
          c.lineTo(-12, 0)
          c.lineTo(0, -6)
          c.closePath()
          leadInk('#7dedff', rim)
          c.beginPath()
          c.moveTo(7, 0)
          c.lineTo(-8, 0)
          c.lineTo(0, -4)
          leadInk(white)
          glint(-8, -6, 4, white)
        } else if (g === 9) {
          bead(-14, 5, 3, 3, '#bbff52', rim)
          bead(-20, -5, 2, 2, '#77e931', rim)
          bead(0, 0, 9, 7, '#81e036', rim)
          bead(1, -2, 6, 4, '#bfff3e')
          bead(2, -3, 2, 1.5, white)
        } else {
          bead(0, 0, w * 1.68, w, col, rim)
          bead(0, 0, w * 1.13, w * 0.57, white)
          if (g === 2 || g === 3) {
            c.beginPath()
            c.moveTo(-5, -w - 2)
            c.lineTo(-16, -w - 2)
            game.stroke(col, 1.7)
          }
        }
      }
      c.restore()
    }
    for (const f of smokePops) {
      const t = f.t / 0.385,
        r = 1 - (1 - t) ** 3
      c.save()
      c.translate(f.x, f.y)
      c.globalAlpha = 1 - t
      c.beginPath()
      c.arc(0, 0, 85 * r, 0, TAU)
      game.stroke('#ff7032', 7)
      game.stroke('#ffdd92', 3)
      for (let i = 0; i < 8; i++) {
        c.rotate(TAU / 8)
        const w = 9 + 13 * math.sin(t * game.pi)
        bead(42 * r, 0, w, w * 0.91, '#f26b38', '#863934')
        bead(38 * r, -2, w * 0.8, w * 0.7, '#ffbb31')
        bead(78 * r, 0, 9, 2.8, '#ffe378', '#ef7814')
      }
      glint(0, 0, 54, '#ffdd38', 9)
      glint(0, 0, 36, white, 8)
      c.restore()
    }
    c.restore()
  }
  function spinBlade(o) {
    c.save()
    c.translate(o.x, o.y)
    c.lineJoin = 'round'
    if (o.eclipse) {
      game.moonBlade(o)
      c.restore()
      return
    }
    if (o.hits) {
      c.save()
      c.rotate(o.ang)
      for (const k of [-1, 1]) {
        c.beginPath()
        c.moveTo(1, k * 16)
        c.quadraticCurveTo(-16, k * 16, -42, k * 10)
        game.stroke(o.returning ? '#20cfff99' : '#ff990879', 6)
        game.stroke(white, 1.7)
      }
      c.restore()
    }
    c.rotate(29 * game.elapsed)
    c.beginPath()
    for (let i = 0; i < 10; i++) {
      c.rotate(TAU / 10)
      c.lineTo(14, -4)
      c.lineTo(21, -1)
      c.lineTo(15, 3.8)
    }
    c.closePath()
    leadInk('#f5ffff', '#2a4865')
    bead(0, 0, 13, 13, '#8abddd', '#4a6888')
    for (let i = 0; i < 4; i++) {
      c.rotate(TAU / 4)
      bead(10, 0, 1.9, 2.3, '#375672')
    }
    bead(0, 0, 7.5, 7.5, o.returning ? '#61f9fe' : '#ffb827', '#344263')
    bead(0, 0, 3, 3, '#244567')
    c.restore()
  }

  Object.assign(game, {
    contours,
    leadInk,
    bead,
    glint,
    muzzleFX,
    ejectShell,
    launch,
    allyTrace,
    burstCloud,
    tickBallistics,
    fireStreams,
    drawBallistics,
    spinBlade
  })
}
