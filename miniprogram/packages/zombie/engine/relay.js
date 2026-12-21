'use strict'

const { skills } = require('./catalog')

// 双人技能接力。
module.exports = function installRelay(game) {
  const { math, q, at, p, cyan, orange, gold, blue, enemies, dist, TAU, team, clamp, c, white, pi } = game
  const relays = []
  function relayCast() {
    relayStart(game.teamSkill)
  }
  function jointCast(i) {
    relayStart(i + 8)
  }
  function relayStart(k) {
    const m = k < 8 ? q : at((p.x + q.x) / 2, (p.y + q.y) / 2),
      a = game.bondAim(m, 296, true) || m
    const col = k < 8 ? skills[k][2] : [cyan, orange, '#fb64f1', gold, '#63ffcb', orange][k - 8]
    const add = (b, t, lag = 0, extra = {}) =>
      relays.push({ k, x: b.x, y: b.y, col, t: -lag, d: t, cd: 0, ...extra })
    game.effect('ring', m, col, 0.36, { radius: 98 })
    if (k === 0 || k === 2 || k === 8) {
      const r = k === 0 ? 360 : 308
      game.effect('ring', m, col, 0.59, { radius: r })
      game.eachIn(m, r, (e) => {
        if (k === 0) {
          game.effect('arc', e, col, 0.32, { to: at(e.x - 60, e.y - 310) })
          if (e !== game.chief) {
            e.cast = e.dash = null
            e.rest = 0.48
          }
          game.damage(e, e === game.chief ? Math.floor(e.max * 0.24) : 89, 1, cyan, 6)
        } else {
          game.ice(e, Math.max((e.frost || 0) - game.elapsed, k === 2 ? 4 : 1.9), e.shatter)
          if (k === 2) game.damage(e, 17, 1, blue, 8)
        }
      })
      if (k === 8) add(m, 1.49, 0.19)
    }
    if (k === 1) {
      const list = enemies.filter((e) => e.hp > 0 && dist(e, q) < 350)
      for (let i = 0; i < 9; i++) add(list[i % list.length] || q, 0.5, i * 0.21)
    }
    if (k === 3 || k === 7 || k === 9 || k === 10 || k === 11) add(a, k === 3 ? 4 : k === 7 ? 5 : 1.8)
    if (k === 4 || k === 5) for (let j = 0; j < 3; j++) add(q, k + 2, 0, { phase: (j * TAU) / 3 })
    if (k === 6 || k === 12)
      for (const u of team) {
        game.restore(u, k === 6 ? 45 : 24)
        u.guard = Math.min(5, (u.guard || 0) + (k === 6 ? 2 : 1))
        u.ifr = Math.max(u.ifr || 0, k === 6 ? 0.8 : 2)
        add(u, k === 6 ? 0.8 : 2, 0, { u })
      }
    if (k === 13) for (let i = 0; i < 6; i++) add(i % 2 ? p : q, 0.34, i * 0.29, { from: i % 2 ? p : q })
  }
  function relayStep(dt) {
    for (let i = relays.length - 1; i >= 0; i--) {
      const o = relays[i],
        { k, col, d } = o,
        t = (o.t += dt)
      if (t < 0) continue
      const end = t >= d - 1e-7,
        pulse = !end && (o.cd -= dt) < 1e-7
      const blast = (r, n, id) =>
        game.eachIn(o, r, (e) => game.damage(e, n, o.from === p ? 0 : 1, col, id, false, o))
      if (k === 1 || k === 13) {
        if (k === 13) {
          if (!o.target || o.target.hp <= 0) o.target = game.bondAim(o, 380, true)
          const a = o.target || o
          o.x += (a.x - o.x) * Math.min(1, dt / Math.max(0.001, d - t + dt))
          o.y += (a.y - o.y) * Math.min(1, dt / Math.max(0.001, d - t + dt))
        }
        if (end) {
          const r = k === 1 ? 87 : 63
          game.effect('ring', o, orange, 0.3, { radius: r })
          game.burstCloud(o)
          blast(r, k === 1 ? 93 : 44, 5)
        }
      }
      if (k === 3 || k === 9 || k === 11) {
        if (pulse) {
          o.cd += 0.3
          blast(109, k === 3 ? 13 : 22, k === 9 ? 7 : k === 11 ? 11 : 10)
        }
        game.eachIn(o, k === 3 ? 234 : 185, (e) => {
          if (e === game.chief || (k === 9 && t > 1)) return
          game.push(e, o, -Math.min(dt * 250, dist(e, o)))
          if (k === 11) {
            e.cast = e.dash = null
            e.stopAt = game.elapsed + 0.11
          }
        })
      }
      if (k === 4 || k === 5) {
        const b = k === 4,
          a = o.phase + t * (b ? 5.7 : 2.7)
        o.x = q.x + (b ? 83 : 56) * math.cos(a)
        o.y = q.y + (b ? 83 : 46) * math.sin(a) - (b ? 0 : 27)
        if (pulse) {
          o.cd += b ? 0.085 : 0.25
          if (b) blast(37, 36, 11)
          else {
            const e = game.bondAim(o, 273)
            if (e) game.allyTrace(o, e, 3, () => game.damage(e, 18, 1, blue, 3))
          }
        }
      }
      if (k === 7 || k === 10) {
        const a = game.bondAim(q, 350, true) || q
        o.x += (a.x - o.x) * Math.min(1, dt * 13)
        o.y += (a.y - o.y) * Math.min(1, dt * 13)
        if (pulse) {
          o.cd += 0.15
          if (k === 7) blast(58, 27, 10)
          else
            for (const u of team) {
              const x = o.x - u.x,
                y = o.y - u.y
              game.eachIn(o, dist(o, u) + 60, (e) => {
                const v = clamp(((e.x - o.x) * x + (e.y - o.y) * y) / (x * x + y * y || 1), -1, 1)
                if (math.hypot(e.x - o.x - x * v, e.y - o.y - y * v) < e.size * 0.37 + 7)
                  game.damage(e, 10, u === q ? 1 : 0, col, 10, false, u)
              })
            }
        }
      }
      if (k === 8 && pulse) {
        o.cd += 0.56
        game.eachIn(o, 338, (e) => {
          if (e.frost > game.elapsed) {
            game.effect('arc', e, cyan, 0.18, { to: at(e.x + 21, e.y - 118) })
            game.damage(e, 32, 1, cyan, 6)
          }
        })
      }
      if (end) relays.splice(i, 1)
    }
  }
  function relayDraw() {
    for (const o of relays) {
      const { k, x, y, t, col, u } = o
      if (t < 0) continue
      c.save()
      c.translate(x, y)
      c.lineCap = 'round'
      const beam = (a, b, z, h, r) => {
        game.stitch(a, b, z, h, 9, r, null)
        game.stitch(a, b, z, h, 3, white, null)
      }
      if (k === 1) {
        game.disco(at(0, 0), 68 * t * 2, orange)
        game.sprite(56, (t - 0.5) * 264, (t - 0.5) * 630, 62)
      }
      if (k === 4 || k === 5) {
        game.disco(at(0, 0), 20, blue)
        if (k === 4) game.spinBlade({ x: 0, y: 0, returning: true })
        else game.sprite(11, 0, 0, 39)
      }
      if (k === 3 || k === 9 || k === 11 || k === 8) {
        c.rotate(t * 5)
        if (k === 3) game.sprite(58, 0, 0, 118)
        if (k === 9) {
          game.disco(at(0, 0), 109, orange)
          game.sprite(13, 0, 0, 58)
        }
        for (let j = 0; j < 4; j++) {
          c.rotate(TAU / 4)
          c.beginPath()
          c.arc(0, 0, 77, -1.1, 0)
          game.stroke(col + '9c', 8)
          game.stroke(white, 2)
          if (k === 11) game.spinBlade(at(77, 0))
          else game.sprite(k === 3 ? 55 : k === 9 ? 13 : 57, 77, 0, k === 9 ? 43 : 22)
        }
      }
      if (k === 7) {
        beam(-114, -630, 0, 0, col)
        game.disco(at(0, 0), 58, col)
      }
      if (k === 10)
        for (const a of team) {
          const r = a === q ? cyan : col
          beam(a.x - x, a.y - y, x - a.x, y - a.y, r)
          game.glint(0, 0, 23 + 6 * math.sin(t * 34), white)
        }
      if (u) {
        c.translate(u.x - x, u.y - y)
        game.disco(at(0, 0), 42, col)
        for (let j = 0; j < 5; j++) {
          const a = t * 4 + (j * TAU) / 5
          game.glint(41 * math.cos(a), 41 * math.sin(a), 8, white)
        }
        game.sprite(k === 6 ? 10 : 57, 0, -40, 24)
      }
      if (k === 13) {
        c.translate(0, -64 * math.sin((pi * t) / 0.34))
        game.glint(0, 0, 28, orange, 7)
        game.sprite(13, 0, 0, 32)
      }
      c.restore()
    }
  }

  Object.assign(game, { relayCast, jointCast, relayStep, relayDraw })
}
