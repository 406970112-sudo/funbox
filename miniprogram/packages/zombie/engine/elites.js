'use strict'

const { dashPath } = require('./canvas')

// 十二种精英怪的技能、场地效果与预警。
module.exports = function installElites(game) {
  const { math, duo, dist, R, TAU, lab, map, enemies, team, clamp, c, white, gold, red } = game
  const acts = [],
    paints = [
      '#459aff',
      '#65eaff',
      '#cf7aff',
      '#ff482b',
      '#faffed',
      '#93e733',
      '#e1964e',
      '#fa52fd',
      '#ffbb44',
      '#ff5c95',
      '#ffda32',
      '#ff8523'
    ]
  function initElite(e) {
    e.elite = true
    e.skill = 0.14
    if (duo) e.hp = e.max = Math.round(e.hp * 1.18)
  }
  function eliteBrain(e, a, dt) {
    const d = dist(e, a),
      g = math.atan2(a.y - e.y, a.x - e.x),
      k = e.n - 80
    e.cd -= dt
    e.skill -= dt
    e.rest -= dt
    if (e.cast || e.rest > 0) return
    e.face = a.x < e.x ? -1 : 1
    if (d < 270 && e.skill <= 0) {
      const t = k === 6 ? 0.92 : k === 9 ? 0.8 : 0.73
      const lock = (e.cast = { t, total: t })
      e.skill = 5.3 + R() * 1.1
      const add = (p, r, dur, v = 0, ang = g, extra = 0) =>
        acts.push({
          e,
          k,
          lock,
          x: p.x,
          y: p.y,
          r,
          dur,
          v,
          ang,
          t: -t - extra,
          delay: t + extra,
          hit: new Set(),
          col: paints[k]
        })
      const offset = (b, f, l) => ({ x: b.x + f * math.cos(l), y: b.y + f * math.sin(l) })
      if (k === 0) add(a, 19, 0.28)
      if (k === 1) for (let i = -2; i <= 2; i++) add(e, 16, 1.6, 220, g + i * 0.36)
      if (k === 2)
        for (const s of [-1, 1]) {
          const u = g + (s * TAU) / 4
          add(offset(a, -136, u), 23, 0.9, 303, u)
        }
      if (k === 3) add(e, 270, 0.85)
      if (k === 4) add(e, 20, 2.3, 310)
      if (k === 5) for (let i = -1; i <= 2; i++) add(offset(a, i * 66, g), 39, 0.75, 0, g, 0.19 * (i + 1))
      if (k === 6) {
        add(game.freePoint(a.x, a.y), 57, 0.34)
        e.alpha = 0.16
      }
      if (k === 7) add(e, 18, 1.68, 178)
      if (k === 8) add(e, 16, 1.92)
      if (k === 9) add(e, 157, 0.32)
      if (k === 10) add(e, 29, 2.8, 141)
      if (k === 11)
        for (let i = -1; i <= 1; i++) add(offset(a, i * 105, g + 1.57), 49, 0.3, 0, g, 0.16 * Math.abs(i))
      return
    }
    if (d > (lab ? 126 : 41)) game.chase(e, a, dt, g, d, lab ? 125 : 40)
    else if (lab && d > 43) return
    else if (e.cd <= 0) {
      game.attackPose(e, 'punch', g)
      game.hurt(a, 6 + map)
      e.cd = 1.16
    }
  }
  function eliteStep(dt) {
    for (let i = acts.length - 1; i >= 0; i--) {
      const b = acts[i],
        { k, e, lock, r, col } = b
      const t = (b.t += dt)
      if (
        !e.elite ||
        e.hp <= 0 ||
        t > b.dur ||
        (lock && !lock.fired && e.cast !== lock) ||
        !enemies.includes(e)
      ) {
        if (k === 6) e.alpha = 1
        acts.splice(i, 1)
        continue
      }
      if (lock && !lock.fired) {
        lock.t = Math.max(0, lock.total - b.delay - t)
        if (lock.t > 1e-6) continue
        lock.fired = true
        game.attackPose(e, 'skill', b.ang)
        e.cast = null
        e.rest = k === 3 ? 0.82 : 0.32
        e.cd = 0.67
        game.spark(k === 0 || k === 6 ? b : e, col, 7)
      }
      if (t < 0) continue
      if (!b.started) {
        b.started = true
        if (k === 6) {
          e.alpha = 1
          e.x = b.x
          e.y = b.y
        }
        if (k === 9)
          game.eachIn(b, r, (u) => {
            if (u !== e && u !== game.chief && u.hp < u.max) {
              u.hp = Math.min(u.max, u.hp + 55)
              game.spark(u, col, 5)
            }
          })
        if ([5, 6, 9, 11].includes(k)) {
          game.effect('ring', b, col, 0.28, { radius: r })
          game.spark(b, col, 8)
        }
      }
      const a = game.aim(b, team)
      if (a && (k === 8 || k === 10)) {
        const g = math.atan2(a.y - b.y, a.x - b.x),
          h = g - b.ang
        b.ang += k === 8 ? h : clamp(math.atan2(math.sin(h), math.cos(h)), -dt * 2, dt * 2)
        if (k === 8) {
          if (t >= (b.next || 0.18)) {
            b.next = t + 0.67
            acts.push({
              x: b.x,
              y: b.y,
              k: 12,
              t: 0,
              e,
              col,
              ang: b.ang,
              v: 262,
              dur: 1.23,
              r: 16,
              hit: new Set()
            })
          }
          continue
        }
      }
      if (b.v && k !== 7) {
        let x = math.cos(b.ang) * dt * b.v,
          y = math.sin(b.ang) * dt * b.v
        if (k === 4) {
          if (game.blocked(b.x + x, b.y, 8) || (lab && Math.abs(b.x + x - 2000) > 131)) x = -x
          if (game.blocked(b.x, b.y + y, 8) || (lab && Math.abs(b.y + y - 2400) > 86)) y = -y
          b.ang = math.atan2(y, x)
        }
        b.x += x
        b.y += y
        if ((k === 12 || k === 1) && game.blocked(b.x, b.y, 3)) {
          acts.splice(i, 1)
          continue
        }
      }
      for (const u of team) {
        if (!u.hp || b.hit.has(u)) continue
        const d = dist(b, u),
          x = Math.abs(b.x - u.x),
          y = Math.abs(b.y - u.y)
        const ok =
          k === 0
            ? Math.min(x, y) < r && Math.max(x, y) < 139
            : k === 3
              ? d < r && math.cos(math.atan2(u.y - b.y, u.x - b.x) - b.ang) > math.cos(0.43)
              : k === 7
                ? Math.abs(d - 17 - t * b.v) < r
                : d < r
        if (ok) {
          b.hit.add(u)
          game.hurt(u, (k === 6 || k === 11 ? 10 : k === 12 ? 4 : 7) + map)
        }
      }
    }
  }
  function crestPath(points, color, border = game.ink, w = 2) {
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
    c.closePath()
    c.fillStyle = color
    c.fill()
    if (border) game.stroke(border, w)
  }
  function crestStar(x, y, s, col) {
    c.save()
    c.translate(x, y)
    c.scale(s, s)
    crestPath(
      [0, -1, 0.23, -0.26, 0.84, 0, 0.23, 0.26, 0, 1, -0.23, 0.26, -0.84, 0, -0.23, -0.26],
      col,
      null
    )
    c.restore()
  }
  function eliteGround() {
    for (const b of acts) {
      if (!b.e.elite || b.e.hp <= 0) continue
      const { k, x, y, t, r, col, ang } = b,
        w = t < 0,
        f = w ? 1 + t / b.delay : 1
      c.save()
      c.translate(x, y)
      c.lineCap = c.lineJoin = 'round'
      function warn(a, z) {
        c.save()
        c.rotate(a)
        game.pill(0, -r, z, 2 * r, 7, col + '35', game.ink + '76', 3.6)
        game.pill(0, -r, Math.max(2, z * f), 2 * r, 7, col + '4e', col, 2)
        for (let i = 33; i < z - 8; i += 45) {
          c.beginPath()
          c.moveTo(i - 6, -6)
          c.lineTo(i, 0)
          c.lineTo(i - 6, 6)
          game.stroke(game.ink + '88', 4)
          game.stroke(white, 2)
        }
        c.restore()
      }
      if (k === 0) {
        for (let a = 0; a < 4; a++) {
          warn((a * TAU) / 4, 139)
          if (!w) {
            c.save()
            c.rotate((a * TAU) / 4)
            c.beginPath()
            c.moveTo(0, 0)
            for (let i = 1; i <= 12; i++) c.lineTo(i * 11.5, 10 * math.sin(i * 2 + game.elapsed * 34))
            game.stroke(col, 10)
            game.stroke(white, 4)
            c.restore()
          }
        }
        game.oval(0, 0, 14, 14, col, game.ink)
        crestPath([-3, -11, 7, -11, 1, -2, 8, -2, -7, 12, -2, 2, -8, 2], gold, game.ink, 1.5)
      } else if (k === 3) {
        c.rotate(ang)
        c.beginPath()
        c.moveTo(0, 0)
        c.arc(0, 0, r, -0.43, 0.43)
        c.closePath()
        c.fillStyle = w ? col + '3c' : col + '79'
        c.fill()
        game.stroke(game.ink + 'ad', 4)
        game.stroke(col, 2.3)
        c.beginPath()
        c.arc(0, 0, r * f, -0.43, 0.43)
        game.stroke(gold, 4)
        if (!w)
          for (let i = 0; i < 24; i++) {
            const d = 30 + ((game.elapsed * 332 + i * 83.3) % 215),
              z = ((i % 6) - 2.5) * 0.124
            game.oval(d, d * z, 22, 12, col, '#be3614')
            game.oval(d - 5, d * z, 14, 8, gold)
            game.oval(d - 10, d * z, 7, 4, white)
          }
      } else if ([1, 2, 4].includes(k)) {
        if (w) warn(ang, k === 2 ? 272 : k === 1 ? 244 : 302)
      } else if ([5, 6, 7, 9, 11].includes(k)) {
        const radius = k === 7 ? (w ? 42 : 17 + t * b.v) : r
        if (k === 7 && !w) {
          c.beginPath()
          c.arc(0, 0, radius, 0, TAU)
          game.stroke(col + '55', 34)
          game.stroke(game.ink + 'bb', 8)
          game.stroke(col, 5)
          game.stroke(white, 1.6)
          for (let j = 0; j < 12; j++) {
            c.rotate(TAU / 12)
            game.oval(radius, 0, 5 + 3 * math.sin(j * 3 + t * 20), 2.6, white, game.ink, 1)
          }
        } else {
          game.oval(0, 0, radius, radius, col + (w ? '31' : '70'), game.ink + 'a0', 4)
          game.stroke(col, 2.1)
          c.beginPath()
          c.arc(0, 0, radius, -TAU / 4, (f - 0.25) * TAU)
          game.stroke(white, 3)
          if (w) {
            c.beginPath()
            c.arc(0, 0, radius * f, 0, TAU)
            game.stroke(col, 3)
          }
          for (let j = 0; j < 8; j++) {
            c.rotate(TAU / 8)
            if (k === 9) {
              const d = radius * (0.53 + 0.37 * f)
              game.stitch(d, -7, d, 7, 5, white, col, 2)
              game.stitch(d - 7, 0, d + 7, 0, 5, white, col, 1)
            } else if (k === 5 && !w) {
              crestPath([19, 0, 44, -6, 31, 5, 29, 11], col, '#225740')
              game.oval(26, -5, 5, 3, '#c4ff57', '#225740')
            } else if (k === 6) game.oval(radius * 0.74, 0, 5 + f * 4, 6, col, '#733d25')
            else crestStar(radius - 7, 0, 5, white)
          }
        }
      }
      c.restore()
    }
  }
  function eliteFront() {
    for (const b of acts) {
      if (!b.e.elite || b.e.hp <= 0) continue
      const { k, e, x, y, t, col, ang } = b,
        w = t < 0,
        f = w ? 1 + t / b.delay : 1
      c.save()
      c.translate(x, y)
      c.lineCap = c.lineJoin = 'round'
      if (k === 10 && w) {
        for (let j = 0; j < 3; j++) {
          c.rotate(TAU / 3)
          c.save()
          c.rotate(f * 3)
          game.oval(34, -6, 5, 5, white, game.ink, 1.2)
          game.oval(34, 0, 8, 6, col, game.ink)
          game.stitch(32, -4, 32, 4, 3, game.ink, null)
          game.oval(38, -1, 1.8, 1.8, game.ink)
          c.restore()
        }
      }
      if (k === 11 && w) {
        c.translate((e.x - x) * (1 - f), (e.y - y) * (1 - f) - 66 * math.sin(f * Math.PI))
        c.rotate(math.sin(f * 8) * 0.35)
        game.stitch(0, -7, 5, -17, 5, '#71cf46')
        game.oval(0, 0, 15, 12, col, game.ink)
        game.oval(0, 0, 8, 12, '#ffac21', '#c25122')
        for (const i of [-1, 1]) game.oval(6 * i, -2, 2.7, 3, game.ink)
        crestPath([-7, 3, 0, 6, 7, 3, 3, 9, -4, 8], game.ink, null)
        crestStar(7, -20, 6, white)
      }
      if (k === 2) {
        c.globalAlpha = w ? 0.38 + f * 0.38 : 0.75
        game.oval(0, 17, 21, 6, col + '7e', col)
        game.sprite(82, 0, -7, 56)
        for (let j = 0; j < 5; j++)
          crestStar(
            25 * math.cos(j * 2.51 + game.elapsed * 4),
            -12 + 20 * math.sin(j * 2.51 + game.elapsed * 4),
            6,
            white
          )
      }
      if (k === 8) {
        c.rotate(ang)
        if (t < 1.52) {
          dashPath(c, [10, 9])
          game.stitch(0, 0, 218, 0, 2, '#ff4538cc', null)
          dashPath(c, [])
        }
        game.oval(0, 0, 19, 19, '#606a88', game.ink, 3)
        game.oval(0, 0, 13, 13, col, game.ink)
        game.pill(3, -7, 23, 14, 4, '#a9bfe1')
        game.pill(21, -9, 8, 18, 3, '#667092')
        game.oval(0, 0, 6, 6, red, game.ink)
        game.oval(-2, -2, 2, 2, white)
      }
      if ((k === 1 || k === 4 || k === 10 || k === 12) && !w) {
        c.rotate(ang)
        game.stitch(-26, 0, 0, 0, 9, col + '89', null)
        game.stitch(-16, 0, 0, 0, 3, white, null)
        if (k === 1) {
          crestPath([-13, 0, -4, -9, 17, 0, -4, 9], col)
          crestPath([-10, -1, -4, -7, 10, -1], white, null)
        } else if (k === 4) {
          c.rotate(game.elapsed * 10)
          game.oval(0, 0, 14, 14, white, game.ink, 2)
          for (let j = 0; j < 5; j++) {
            c.rotate(TAU / 5)
            game.oval(12, 0, 2, 4, game.ink)
            game.stitch(4, 0, 12, 0, 1, game.ink, null)
          }
          game.oval(0, 0, 5, 5, game.ink)
        } else if (k === 10) {
          for (let j = 0; j < 3; j++) {
            c.save()
            c.translate(j === 1 ? 7 : -9, 14 * (j - 1) + 3 * math.sin(j + game.elapsed * 12))
            game.oval(-3, -7, 5, 4 + 3 * math.sin(game.elapsed * 44), white, game.ink, 1.3)
            game.oval(0, 0, 9, 6, col, game.ink)
            game.stitch(-3, -4, -3, 4, 4, game.ink, null)
            game.oval(5, -1, 2, 2, game.ink)
            c.restore()
          }
        } else {
          game.oval(0, 0, 9, 9, col, game.ink)
          game.oval(2, -2, 4, 4, white)
        }
      }
      c.restore()
    }
  }

  Object.assign(game, {
    acts,
    paints,
    initElite,
    eliteBrain,
    eliteStep,
    crestPath,
    crestStar,
    eliteGround,
    eliteFront
  })
}
