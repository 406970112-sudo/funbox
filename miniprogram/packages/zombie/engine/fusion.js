'use strict'

const { ellipsePath } = require('./canvas')

// 六种合体技能与地面、前景分层绘制。
module.exports = function installFusion(game) {
  const { math, p, q, at, enemies, dist, mix, clamp, c, white, blue, orange, cyan, gold, TAU, pi } = game
  game.fuseTime = 0
  const fusion = (() => {
    const hues = ['#65ebff', '#fc692e', '#ff60bf', '#934afa', '#3deda7', '#ffac18'],
      ids = [6, 7, 10, 11, 8, 5]
    const heroes = [p, q],
      cos = math.cos,
      sin = math.sin,
      polar = (o, a, r) => at(o.x + cos(a) * r, o.y + sin(a) * r)
    let g, t, h, core, lens, tip, next, n, ledger, shots, boom
    function hit(e, v, o) {
      if (e.hp <= 0) return
      const i = ledger[0] > ledger[1] ? 1 : 0
      ledger[i] += Math.min(e.hp, e.frost > game.elapsed ? Math.round(1.4 * v) : v)
      game.damage(e, v, i, h, ids[g], false, o)
    }
    function pick(j) {
      const pool = enemies.filter((e) => e.hp > 0 && Math.abs(e.x - p.x) < 214 && dist(core, e) < 250)
      return pool.length ? pool[j % pool.length] : polar(core, 2.4 * j, 99)
    }
    function start(i) {
      g = i
      t = 0
      game.fuseTime = 3.6
      h = hues[g]
      shots = []
      next = 0.23
      n = 0
      boom = false
      ledger = [0, 0]
      core = at((p.x + q.x) * 0.5, (p.y + q.y) * 0.5)
      lens = at(core.x, core.y - 68)
      tip = polar(core, -1, 103)
      if (g === 4)
        for (const a of heroes) {
          game.restore(a, 55)
          a.guard = Math.min((a.guard || 0) + 3, 6)
          a.ifr = Math.max(a.ifr, 1.1)
        }
    }
    function dronePos(j) {
      const a = heroes[j % 2],
        k = Math.floor(j / 2) - 1
      return at(a.x + 34 * k + 9 * cos(3 * t + j), a.y - 83 + 16 * k * k + 7 * sin(t * 5 + j))
    }
    function blade(j) {
      const a = heroes[j % 2],
        w = t * 8 * (j % 2 ? 1 : -1) + 2.0944 * Math.floor(j / 2)
      return polar(a, w, 74 + 11 * sin(4 * t + j))
    }
    function step(dt) {
      if (!game.fuseTime) return
      game.fuseTime = Math.max(0, game.fuseTime - dt)
      t = 3.6 - game.fuseTime
      if (g !== 1 || t < 1.97) {
        core.x = (p.x + q.x) * 0.5
        core.y = (p.y + q.y) * 0.5
      }
      if (g === 0 || g === 5) {
        const rain = g === 5
        if (t >= next && n < (rain ? 18 : 6)) {
          const b = pick(n * 5),
            a = rain ? dronePos(n % 6) : heroes[n % 2]
          shots.push({
            x: b.x,
            y: b.y,
            b,
            from: at(a.x, a.y),
            age: 0,
            side: n % 2 ? 1 : -1,
            span: rain ? 0.43 : 0.21
          })
          next += rain ? 0.149 : 0.49
          n++
        }
        for (let i = shots.length - 1; i >= 0; i--) {
          const o = shots[i]
          o.age += dt
          if (o.age < o.span && o.b.hp > 0) {
            o.x = o.b.x
            o.y = o.b.y
          }
          if (!o.landed && o.age >= o.span) {
            o.landed = true
            game.eachIn(o, rain ? 56 : 83, (e) => hit(e, rain ? 42 : 74, o))
          }
          if (o.age > o.span + 0.36) shots.splice(i, 1)
        }
        if (!rain && t < 3) {
          game.eachIn(core, 238, (e) => {
            if (
              Math.min(dist(p, e), dist(q, e)) < Math.min(160, t * 525) &&
              !(e.frost > game.elapsed + 0.12)
            )
              game.ice(e, 0.73)
          })
        }
      }
      if (g === 1) {
        if (t < 2.64) {
          game.eachIn(core, 243, (e) => {
            if (e !== game.chief) game.push(e, core, -Math.min(dist(e, core) * 0.27, dt * 166))
            if (t >= next) hit(e, 9, core)
          })
          if (t >= next) next += 0.38
        } else if (!boom) {
          boom = true
          game.eachIn(core, 188, (e) => {
            hit(e, 246, core)
            if (e.hp > 0 && e !== game.chief) game.push(e, core, 24)
          })
        }
      }
      if (g === 2) {
        lens = at(core.x + 15 * sin(4 * t), core.y - 70 + 6 * cos(7 * t))
        let b = game.aim(
          core,
          enemies.filter((e) => dist(e, core) < 237)
        )
        if (!b) b = polar(core, 3 * t, 122)
        tip.x = mix(tip.x, b.x, 1 - math.exp(-dt * 14))
        tip.y = mix(tip.y, b.y, 1 - math.exp(-dt * 14))
        if (t >= next) {
          const x = tip.x - lens.x,
            y = tip.y - lens.y
          game.eachIn(core, 302, (e) => {
            const u = clamp(((e.x - lens.x) * x + (e.y - lens.y) * y) / (x * x + y * y || 1), 0, 1)
            if (math.hypot(e.x - lens.x - u * x, e.y - lens.y - u * y) < 38 || dist(tip, e) < 61)
              hit(e, 37, lens)
          })
          next += 0.144
        }
      }
      if (g === 3) {
        game.eachIn(core, 236, (e) => {
          const a = dist(p, e) < dist(q, e) ? p : q,
            d = dist(a, e)
          if (d < 158 && d > 72 && e !== game.chief) game.push(e, a, -dt * 105)
          if (e.twirl > game.elapsed) return
          for (let j = 0; j < 6; j++) {
            const v = blade(j)
            if (dist(v, e) < 39 || d < 44) {
              e.twirl = game.elapsed + 0.183
              hit(e, 38, v)
              break
            }
          }
        })
      }
      if (g === 4 && t >= next) {
        for (const a of heroes) game.restore(a, 6)
        game.eachIn(core, 240, (e) => {
          if (Math.min(dist(e, p), dist(e, q)) > 154) return
          if (!(e.frost > game.elapsed + 0.95)) game.ice(e, 0.95)
          hit(e, 33, core)
        })
        next += 0.86
      }
    }
    function crystal(x, y, k) {
      c.save()
      c.translate(x, y)
      c.scale(k, k)
      game.crestPath([-7, 4, -5, -8, 1, -19, 7, -4, 5, 5, -1, 9], '#7cdfff', '#166cc4', 1.8)
      game.crestPath([-6, 3, 1, -17, 0, 0], white, null)
      game.crestPath([0, 0, 6, -4, -1, 8], '#219aea', null)
      c.restore()
    }
    function ribbon(a, b, i, w) {
      const x = (a.x + b.x) * 0.5,
        y = (a.y + b.y) * 0.5 + sin(7 * t + i) * 17
      c.beginPath()
      c.moveTo(a.x, a.y)
      c.quadraticCurveTo(x, y, b.x, b.y)
      game.stroke(i ? blue : orange, w + 2)
      game.stroke(i ? cyan : gold, w)
      game.stroke(white, w * 0.4)
    }
    function coin(o, r, shade, k = 1) {
      game.bead(o.x, o.y, r, r * k, shade + '18', shade)
      game.halo(o.x, o.y, r - 3, white, 1.6, (r - 3) * k)
    }
    function blast(o, r, c1, c2, u) {
      const l = r * (1 - (1 - u) ** 3)
      c.save()
      c.translate(o.x, o.y)
      c.globalAlpha *= 1 - u
      game.halo(0, 0, l, c1, 6)
      game.halo(0, 0, l, c2, 2)
      for (let i = 0; i < 9; i++) {
        c.rotate(TAU / 9)
        game.novaLine(0.41 * l, 0, l * 1.23 + 5, 0, 4, c1, c2)
      }
      game.glint(0, 0, l * 0.58, c1, 8)
      game.glint(0, 0, l * 0.38, c2, 7)
      c.restore()
    }
    function storm(o) {
      const k = o.age - o.span
      if (k < 0) {
        ribbon(o.from, o, o.side > 0 ? 0 : 1, 3)
        crystal(o.x, o.y - 33 + 18 * k, 0.9)
        return
      }
      const u = k / 0.36
      blast(o, 69, '#32adff', white, u)
      c.save()
      c.globalAlpha *= 1 - u
      c.translate(o.x, o.y)
      c.beginPath()
      c.moveTo(0, 0)
      for (let j = 1; j <= 10; j++)
        c.lineTo(j * 5 * o.side + (j % 2 ? 1 : -1) * (9 + sin(j * 2 + t * 34) * 5), -28 * j)
      game.stroke('#296bf9', 16)
      game.stroke(cyan, 11)
      game.stroke(white, 6)
      game.stroke('#ffcb1b', 2)
      for (let j = 0; j < 7; j++) {
        c.rotate(TAU / 7)
        crystal(41 + 41 * u, 0, 1 - u * 0.73)
      }
      c.restore()
    }
    function well(front) {
      if (t >= 2.64) {
        if (front) {
          const v = (t - 2.64) / 0.96
          blast(core, 176, orange, '#ffef6d', v)
          c.globalAlpha *= 1 - v
          for (let i = 0; i < 15; i++) {
            const a = polar(core, i * 2.4, (91 + i * 5) * Math.sqrt(v))
            a.y -= 124 * v * (1 - v)
            game.bead(a.x, a.y, 8, 7, '#4e203a', orange)
            game.glint(a.x, a.y, 5, gold)
          }
        }
        return
      }
      if (!front) {
        for (let j = 0; j < 2; j++) ribbon(heroes[j], core, j, 5)
        c.translate(core.x, core.y)
        c.rotate(-t * 4.3)
        const r = 38 + 9 * t
        game.bead(0, 0, r, r, '#321441', '#ca52ff')
        game.halo(0, 0, r + 6, '#ff6839', 6)
        game.halo(0, 0, r + 6, '#ffe765', 2)
        for (let j = 0; j < 5; j++) {
          c.rotate(TAU / 5)
          c.beginPath()
          c.moveTo(r, 0)
          c.bezierCurveTo(r, -87, 1, -98, -69, -126)
          game.stroke('#8124b38a', 15)
          game.stroke(j % 2 ? orange : '#dd90ff', 5)
          game.stroke('#ffdfa3', 1.8)
          game.glint(-39, -113, 7, gold)
        }
        game.bead(0, 0, r * 0.78, r * 0.78, '#160d2b')
        return
      }
      if (t < 1.92) return
      const k = (2.64 - t) / 0.72
      c.translate(core.x + 108 * k, core.y - 328 * k)
      c.rotate(0.31)
      game.crestPath([-38, 0, -19, -69, -9, -42, 7, -142, 13, -74, 28, -99, 35, -4], '#ff501a', '#b23722')
      game.crestPath([-25, -3, -9, -48, 4, -87, 10, -32, 24, -54, 19, 0], '#ffe054', null)
      c.rotate(t * 5)
      game.bead(0, 0, 39, 39, '#582334', gold)
      game.halo(0, 0, 41, orange, 4)
      for (let i = 0; i < 5; i++) {
        c.rotate(TAU / 5)
        game.crestPath([2, -8, 19, -19, 32, -11, 38, 1, 24, 12, 16, 3], '#87364a', '#ff7935')
      }
    }
    function rail(front) {
      if (front) {
        for (let j = 0; j < 2; j++) {
          const a = dronePos(j + 2)
          ribbon(at(heroes[j].x, heroes[j].y - 24), a, j, 3)
          ribbon(a, lens, j, 7)
          game.sprite(11, a.x, a.y, 41)
        }
        game.novaLine(lens.x, lens.y, tip.x, tip.y, 19, '#aa1cdf88', '#ff4dc0')
        game.novaLine(lens.x, lens.y, tip.x, tip.y, 9, '#ff6fd6')
        game.glint(lens.x, lens.y, 22, '#a032dd', 6)
        game.glint(lens.x, lens.y, 16, white, 6)
        for (let i = 0; i < 3; i++) {
          const u = ((i + t * 6) % 3) / 3
          game.halo(mix(lens.x, tip.x, u), mix(lens.y, tip.y, u), 9, white, 2)
        }
        game.glint(tip.x, tip.y, 19 + 6 * sin(41 * t), gold, 6)
      } else {
        coin(tip, 48, h)
        game.halo(tip.x, tip.y, 41, '#b634dd', 3)
        for (let i = 0; i < 4; i++) {
          const v = polar(tip, t * 4 + (i * pi) / 2, 44)
          game.novaLine(v.x, v.y, mix(v.x, tip.x, 0.45), mix(v.y, tip.y, 0.45), 4, h)
        }
      }
    }
    function rings(a, j, front) {
      const mint = g === 4,
        spin = g === 3,
        l = mint ? 154 : spin ? 87 : 143
      if (!front) {
        const r = Math.max(7, l * Math.min(1, t * 3.7))
        coin(a, r, h, spin ? 0.84 : 1)
        if (!spin) {
          const w = ((t * 1.17) % 1) * r
          game.halo(a.x, a.y, w, h, 6)
          game.halo(a.x, a.y, w, white, 2)
          for (let i = 0; i < 10; i++) {
            const v = polar(a, t * (j ? -0.49 : 0.49) + (i * TAU) / 10, r)
            crystal(v.x, v.y, mint ? 0.68 : 0.94)
          }
        }
      }
      if (mint && front) {
        const x = a.x,
          y = a.y
        game.bead(x, y, 40, 44, '#12f4b317', '#09ab88')
        game.halo(x, y, 37, '#c2ffed', 2, 41)
        for (let i = 0; i < 3; i++) {
          const u = (i * 0.32 + t * 0.93) % 1,
            X = x + cos(i * 4.1 + j) * 34,
            Y = y + 16 - u * 85
          game.novaLine(X - 6, Y, X + 6, Y, 7, '#07975f')
          game.novaLine(X, Y - 6, X, Y + 6, 7, '#07975f')
        }
        c.save()
        c.translate(x, y + 32)
        game.crestPath([-15, -6, 0, -10, 15, -6, 13, 7, 0, 16, -13, 7], '#0acf89', '#ffed94')
        game.novaLine(-7, 1, 7, 1, 5, white)
        game.novaLine(0, -5, 0, 8, 5, white)
        c.restore()
      }
      if (!spin) return
      for (let i = 0; i < 4; i++) {
        const r = 31 + i * 18,
          b = front ? 0 : pi
        c.beginPath()
        ellipsePath(c, a.x, a.y + 36 - i * 26, r, r * 0.42, j ? 0.11 : -0.11, b, b + pi)
        game.stroke('#7138df4d', 9)
        game.stroke('#6c31e89c', 4)
        game.stroke('#f3deff', 2)
        const u = b + ((t * 6 + i) % pi)
        game.glint(a.x + cos(u) * r, a.y + 36 - i * 26 + sin(u) * r * 0.42, 5, gold)
      }
      for (let k = j; k < 6; k += 2) {
        const v = blade(k)
        if (v.y >= a.y !== front) continue
        c.save()
        c.translate(v.x, v.y)
        c.scale(1.23, 1.23)
        c.lineJoin = 'round'
        game.moonBlade({ eclipse: 1 })
        c.restore()
      }
    }
    function drone(o, front) {
      const u = Math.min(1, o.age / o.span),
        v = (o.age - o.span) / 0.36
      if (!front) {
        if (v < 0) game.halo(o.x, o.y, 22 - 10 * u, '#f56113', 2)
        return
      }
      if (v >= 0) {
        blast(o, 47, orange, '#fffc8b', v)
        return
      }
      const curve = (m) =>
        at(mix(o.from.x, o.x, m) + o.side * 108 * m * (1 - m), mix(o.from.y, o.y, m) - 194 * m * (1 - m))
      const head = curve(u),
        tail = curve(Math.max(0, u - 0.056))
      c.beginPath()
      for (let i = 0; i < 8; i++) {
        const a = curve(Math.max(0, u - i * 0.046))
        c.lineTo(a.x, a.y)
      }
      game.stroke('#d8670577', 7)
      game.stroke('#fff3bf', 3)
      c.save()
      c.translate(head.x, head.y)
      c.rotate(math.atan2(head.y - tail.y, head.x - tail.x))
      game.crestPath([-6, 0, -19, -4, -14, 0, -19, 5], gold, orange)
      game.crestPath([-9, -4, 4, -4, 12, 0, 4, 4, -9, 4], white, '#412a47')
      game.crestPath([3, -4, 12, 0, 3, 4], '#fe5635', null)
      c.restore()
    }
    function draw(front) {
      if (!game.fuseTime) return
      c.save()
      c.globalAlpha = Math.min(1, 0.13 + t * 6, game.fuseTime * 4)
      c.lineJoin = c.lineCap = 'round'
      if (g === 1) well(front)
      else if (g === 2) rail(front)
      else if (g === 5) {
        for (const s of shots) drone(s, front)
        if (front)
          for (let j = 0; j < 6; j++) {
            const a = dronePos(j)
            game.sprite(11, a.x, a.y, 34)
            game.bead(a.x, a.y + 5, 4, 2, j % 2 ? cyan : gold)
            for (const k of [-1, 1]) game.halo(a.x + 10 * k, a.y - 5, 9, white, 1, 2 + sin(52 * t))
          }
      } else {
        for (let j = 0; j < 2; j++) rings(heroes[j], j, front)
        if (g === 0 && front) for (const s of shots) storm(s)
      }
      c.restore()
    }
    return { start, step, draw }
  })()
  function fuseStart(i) {
    fusion.start(i)
  }
  function fuseStep(dt) {
    fusion.step(dt)
  }
  function fuseUnder() {
    fusion.draw(false)
  }
  function fuseOver() {
    fusion.draw(true)
  }

  Object.assign(game, { fuseStart, fuseStep, fuseUnder, fuseOver })
}
