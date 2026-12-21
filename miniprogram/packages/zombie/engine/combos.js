'use strict'

const { recipes, weapons } = require('./catalog')

// 升级组合与专精的触发、目标选择和冷却。
module.exports = function installCombos(game) {
  const { math, mods, enemies, dist, p, TAU, blue, at, violet, gold, clamp, cyan, orange, c, white, red } =
    game
  const bondFX = [],
    bondCD = [],
    bond = (i) => mods[recipes[i][0]] && mods[recipes[i][1]]
  let bondAmmo = 0
  let bondSpin = 0
  function bondReady(i, delay) {
    if (!bond(i) || bondCD[i] > game.elapsed) return false
    bondCD[i] = game.elapsed + delay
    return true
  }
  function bondAim(a, r, heavy = false, ignore) {
    let target,
      best = Infinity
    for (const e of enemies) {
      if (e.hp <= 0 || e.alpha < 0.45 || ignore?.has(e)) continue
      const d = dist(a, e)
      if (d > r) continue
      const cost = heavy ? d * 0.001 - e.hp : d
      if (cost < best && game.clear(a, e)) {
        best = cost
        target = e
      }
    }
    return target
  }
  function bondFXAt(i, a, life, delay = 0, params = {}) {
    bondFX.push({ i, x: a.x, y: a.y, t: -delay, life, ...params })
  }
  function bondRockets() {
    const avoid = new Set()
    for (const side of mods.peak4 ? [-1, 1, -0.4, 0.4] : [-1, 1]) {
      const a = dist(game.drone, p) < 136 ? game.drone : p
      const target = bondAim(a, 296, false, avoid) || bondAim(a, 296)
      if (!target) break
      avoid.add(target)
      bondFXAt(4, a, 0.4, (side > 0 ? 0.1 : 0) + (Math.abs(side) < 1 ? 0.23 : 0), {
        target,
        side,
        ox: a.x,
        oy: a.y
      })
    }
  }
  function onBuildShot(e, from, id, seq, ang, base) {
    if (bondReady(0, 0.98)) {
      bondFXAt(0, e, 0.24, 0.12, { target: e })
      if (mods.peak0) bondFXAt(0, p, 0.24, 0.38, { seek: true })
    }
    if (bondReady(1, 1.16)) bondFXAt(1, e, 0.65, 0, { target: e, inferno: mods.peak1 })
    if (bondReady(2, 1.07)) {
      const hit = new Set()
      const n = mods.peak2 ? 16 : 8
      for (let j = 0; j < n; j++) bondFXAt(2, e, 0.34, 0.11, { angle: ang + (j * TAU) / n, hit })
    }
    if (bondReady(5, 0.8)) {
      const b = bondAim(p, 312, true) || e
      bondFXAt(5, b, 0.28, 0, {
        target: b,
        atk: (20 + Math.min(10, Math.round(base * 0.12))) * (mods.peak5 && b.hp / b.max < 0.5 ? 3 : 1)
      })
    }
    if (bondReady(6, 1.85)) bondFXAt(6, from, 0.01, 0.055, { seen: new Set(), count: mods.peak6 ? 6 : 3 })
    if (bondReady(10, mods.peak10 ? 0.77 : 1.55)) {
      game.saw(from.x, from.y, ang, 11, false, (b) => {
        game.effect('ring', b, blue, 0.38, { radius: 71 })
        game.eachIn(b, 71, (u) => {
          if (!(u.frost > game.elapsed + 0.84)) game.ice(u, 0.84, true)
        })
      })
      game.blades[game.blades.length - 1].rime = true
    }
    if (bond(11)) {
      bondAmmo += Math.min(4, 8 / weapons[id][4])
      if (bondAmmo >= 8 && bondReady(11, 0.95)) {
        bondAmmo = 0
        const spread = mods.peak11 ? 2 : 1
        for (let j = -spread; j <= spread; j++) {
          const point = at(e.x + j * 68 * math.cos(ang), e.y + j * 68 * math.sin(ang))
          bondFXAt(11, point, 0.34, 0.135 * (j + spread))
        }
      }
    }
  }
  function buildKO(e) {
    if (p.hp && bondReady(9, 0.75))
      bondFXAt(9, e, 0.01, 0.07, { seen: new Set(), count: mods.peak9 ? 5 : 2 })
  }
  function buildCast() {
    if (bond(0)) for (let j = 0; j < 3; j++) bondFXAt(0, p, 0.23, 0.34 + j * 0.285, { seek: true })
    if (bond(4)) bondRockets()
    if (bond(8)) {
      game.stepCD = 0
      game.effect('ring', p, violet, 0.36, { radius: 64 })
    }
  }
  function buildDash() {
    if (bond(3)) {
      const ang = math.atan2(game.rY, game.rX)
      for (const s of [-1, 1]) game.saw(p.x, p.y, ang + s * 0.29, 19)
    }
    if (bond(8)) {
      game.energy = Math.min(100, game.energy + (mods.peak8 ? 45 : 20))
      game.label(p, '闪充', violet)
      game.effect('ring', p, violet, 0.35, { radius: 81 })
    }
  }
  function bondBlades(fn) {
    const n = mods.peak3 ? 4 : 2
    for (let i = 0; i < n; i++) {
      const angle = bondSpin + (i * TAU) / n
      fn(at(p.x + 60 * math.cos(angle), p.y + 60 * math.sin(angle)), angle)
    }
  }
  function buildStep(dt) {
    if (p.hp) {
      if (bond(3)) {
        bondSpin += dt * 6.4
        bondBlades((a) =>
          game.eachIn(a, 30, (e) => {
            if (e.slicedUntil > game.elapsed) return
            e.slicedUntil = game.elapsed + 0.33
            game.damage(e, 13, 0, gold, 11, false, a)
          })
        )
      }
      if (bondReady(4, 1.37)) bondRockets()
      if (dist(p, game.drone) < 136 && bondReady(7, mods.peak7 ? 0.63 : 1.27)) {
        const e = bondAim(game.drone, 221)
        if (e) {
          const a = math.atan2(e.y - game.drone.y, e.x - game.drone.x),
            u = math.cos(a),
            v = math.sin(a)
          let r = 0
          while (r < 220 && !game.blocked(game.drone.x + u * (r + 10), game.drone.y + v * (r + 10), 3))
            r += 10
          game.launch(game.drone, at(game.drone.x + u * r, game.drone.y + v * r), 7)
          game.eachIn(game.drone, r + 15, (b) => {
            const x = b.x - game.drone.x,
              y = b.y - game.drone.y,
              d = u * x + v * y
            if (d < 0 || Math.abs(u * y - v * x) > 18 + d * 0.085) return
            b.burn = Math.max(b.burn || 0, game.elapsed + 0.85)
            b.burnFrom = at(game.drone.x, game.drone.y)
          })
        }
      }
    }
    for (let j = bondFX.length - 1; j >= 0; j--) {
      const o = bondFX[j],
        { i, life } = o
      o.t += dt
      if (o.t < 0) continue
      if (!bond(i)) {
        bondFX.splice(j, 1)
        continue
      }
      const t = clamp(o.t / life, 0, 1)
      if (i === 0 && !o.struck) {
        let b = o.target
        if (!b || b.hp <= 0) b = bondAim(o.seek ? p : o, o.seek ? 324 : 142)
        if (b) {
          o.x = b.x
          o.y = b.y
        } else if (o.seek) {
          bondFX.splice(j, 1)
          continue
        }
        o.struck = true
        game.effect('ring', o, cyan, 0.22, { radius: 55 })
        game.eachIn(o, 55, (u) => game.damage(u, 20, 0, cyan, 6, false, o))
      }
      if (i === 1) {
        if (!o.lit && o.target.hp > 0) {
          o.x = o.target.x
          o.y = o.target.y
        }
        if ((!o.lit && t > 0.34) || t >= 1) {
          const r = o.lit ? (o.inferno ? 124 : 76) : 51
          o.lit = true
          game.effect('ring', o, orange, 0.31, { radius: r })
          game.spark(o, orange, 5)
          game.eachIn(o, r, (b) => game.damage(b, r === 51 ? 12 : 16, 0, orange, 7, false, o))
        }
      }
      if (i === 2) {
        const d = dt * 425
        o.x += d * math.cos(o.angle)
        o.y += d * math.sin(o.angle)
        if (game.blocked(o.x, o.y, 2)) {
          bondFX.splice(j, 1)
          continue
        }
        game.eachIn(o, 21, (b) => {
          if (o.hit.has(b)) return
          o.hit.add(b)
          b.chill = Math.max(b.chill || 0, game.elapsed + 1.4)
          game.damage(b, 14, 0, blue, 8, false, o)
        })
      }
      if (i === 4) {
        if (!o.retarget && o.target.hp <= 0) {
          o.retarget = true
          o.target = bondAim(o.target, 136) || o.target
        }
        const x = o.target.x - o.ox,
          y = o.target.y - o.oy,
          d = Math.max(1, math.hypot(x, y))
        const bend = o.side * 4 * t * (1 - t) * 49
        const a = o.ox + t * x - (bend * y) / d,
          b = o.oy + t * y + (bend * x) / d
        o.angle = math.atan2(b - o.y, a - o.x)
        o.x = a
        o.y = b
        if (t >= 1) {
          game.effect('ring', o, gold, 0.29, { radius: 49 })
          game.spark(o, orange, 6)
          game.eachIn(o, 49, (e) => game.damage(e, 15, 0, orange, 5, false, o))
        }
      }
      if (i === 5) {
        if (o.target.hp <= 0) o.target = bondAim(p, 312, true) || o.target
        o.x = o.target.x
        o.y = o.target.y
        if (t >= 1 && o.target.hp > 0 && game.clear(p, o)) {
          const from = at(p.x, p.y - 9)
          game.launch(from, o.target, 4, () => game.damage(o.target, o.atk, 0, gold, 4, true, from))
        }
      }
      if (i === 6 || i === 9) {
        const b = bondAim(o, i === 6 && !o.seen.size ? 325 : 161, false, o.seen)
        if (b) {
          o.seen.add(b)
          game.launch(
            o,
            b,
            i === 6 ? 6 : 0,
            () => {
              if (i === 6 && !(b.frost > game.elapsed + 0.48)) game.ice(b, 0.48)
              game.damage(b, i === 6 ? 9 : 18, 0, i === 6 ? cyan : gold, i === 6 ? 6 : 0, i === 9, o)
              if (o.count > 1) bondFXAt(i, b, 0.01, 0.1, { seen: o.seen, count: o.count - 1 })
            },
            { bend: i === 9 ? 25 : 0, jump: 1 }
          )
        }
        bondFX.splice(j, 1)
        continue
      }
      if (i === 11 && t >= 1) {
        game.effect('ring', o, orange, 0.24, { radius: 48 })
        game.eachIn(o, 48, (b) => game.damage(b, 13, 0, orange, 5, false, o))
      }
      if (t >= 1) bondFX.splice(j, 1)
    }
  }
  function buildDraw() {
    c.save()
    c.lineCap = c.lineJoin = 'round'
    if (bond(3) && p.hp)
      bondBlades((a, ang) => {
        c.beginPath()
        c.arc(p.x, p.y, 60, ang - 1.18, ang)
        game.stroke('#ef8b2280', 7)
        game.stroke('#fff4ba', 2)
        c.save()
        c.translate(a.x, a.y)
        c.scale(0.8, 0.8)
        game.spinBlade(at(0, 0))
        c.restore()
      })
    if (bond(10))
      for (const b of game.blades)
        if (b.rime) {
          c.save()
          c.translate(b.x, b.y)
          c.rotate(game.elapsed * 7)
          c.beginPath()
          c.arc(0, 0, 20, 0, TAU)
          game.stroke('#1bbaff99', 6)
          game.stroke(white, 1.4)
          for (let j = 0; j < 6; j++) {
            c.rotate(TAU / 6)
            game.glint(20, 0, 6, blue)
            game.glint(20, 0, 4, white)
          }
          c.restore()
        }
    for (const b of bondFX) {
      if (b.t <= 0) continue
      const { i, x, y } = b,
        t = clamp(b.t / b.life, 0, 1)
      c.save()
      c.translate(x, y)
      if (i === 0) {
        c.globalAlpha = 1 - t * t
        c.beginPath()
        c.moveTo(0, 0)
        for (let j = 1; j < 11; j++)
          c.lineTo(j * 2 + (j % 2 ? -1 : 1) * (9 + 5 * math.sin(game.elapsed * 22 + j)), j * -14)
        game.stroke('#0087ef51', 17)
        game.stroke('#027bd2', 8)
        game.stroke(cyan, 6)
        game.stroke(white, 2.7)
        game.glint(0, 0, 30 * (1 - t), cyan, 7)
        game.glint(0, 0, 22 * (1 - t), white, 7)
      }
      if (i === 1) {
        c.rotate(game.elapsed * 6)
        const r = b.lit ? 42 - 28 * t : 19 + 17 * t
        for (let j = 0; j < 5; j++) {
          c.rotate(TAU / 5)
          game.bead(r, 0, 5, 8, '#ff6330', '#a62b13')
          game.bead(r, 2, 3, 5, '#fff153')
        }
        game.glint(0, 0, 14 + 4 * math.sin(t * 22), orange, 6)
        game.glint(0, 0, 10, white, 6)
      }
      if (i === 2) {
        c.rotate(b.angle)
        game.stitch(-27, 0, 0, 0, 4, '#d2ffffb5', null)
        game.crestPath([14, 0, -1, -6, -11, 0, -1, 6], '#54dcff', '#106aa7', 1.5)
        game.crestPath([-8, 0, -1, -4, 9, 0], white, null)
      }
      if (i === 4 || i === 11) {
        if (i === 11) {
          c.beginPath()
          c.arc(0, 0, 43 * t, 0, TAU)
          game.stroke('#ff952dcc', 2)
          c.translate(0, -180 * (1 - t))
          c.rotate(TAU / 4)
          c.scale(0.81, 0.81)
        } else c.rotate(b.angle || 0)
        game.stitch(-31, 0, -8, 0, 6, '#ffb223bc', null)
        game.stitch(-25, 0, -6, 0, 3, white, null)
        game.crestPath([-12, -9, 3, -3, 3, 3, -12, 9, -8, 0], '#ec4935', game.ink, 1.4)
        game.pill(-9, -5, 19, 10, 5, white, game.ink, 1.5)
        game.crestPath([4, -5, 14, 0, 4, 5], '#ff6942', game.ink, 1.4)
        game.bead(-1, 0, 2, 2, cyan, game.ink)
      }
      if (i === 5) {
        c.rotate(t * 1.56)
        const r = 39 - 19 * t
        for (let j = 0; j < 4; j++) {
          c.rotate(TAU / 4)
          c.beginPath()
          c.arc(0, 0, r, -0.45, 0.45)
          game.stroke('#952831', 5)
          game.stroke('#fff8d9', 2.5)
          game.stitch(r - 8, 0, r + 5, 0, 2.5, red, '#941d21', 1)
        }
        game.glint(0, 0, 5 + t * 5, '#ff5134')
      }
      c.restore()
    }
    c.restore()
  }

  Object.assign(game, { bondAim, onBuildShot, buildKO, buildCast, buildDash, buildStep, buildDraw })
}
