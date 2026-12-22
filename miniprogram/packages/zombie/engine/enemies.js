'use strict'

// 普通敌人行为、弹道预警、群体追踪和分离。
module.exports = function installEnemies(game) {
  const { math, duo, map, p, R, TAU, dist, team, sfx, red, c, white, enemies, clamp, N } = game
  const foeTraits = {
      4: [26, 39, 41, 4],
      5: [19, 99, 39, 4],
      6: [74, 32, 54, 8],
      7: [duo ? 940 : 565, 57, 92, 9],
      25: [43, 43, 45, 3],
      26: [82, 61, 58, 6],
      27: [45, 47, 46, 3],
      28: [59, 104, 44, 5],
      29: [44, 91, 44, 0],
      30: [29, 119, 38, 4],
      31: [66, 46, 52, 7],
      32: [duo ? 435 : 260, 50, 76, 7]
    },
    threats = [],
    acidTint = '#affb4c',
    rushTint = '#ff992c',
    howlTint = '#da8aff'
  let spawnId = 0
  function makeFoe(n, x, y) {
    const [base, speed, size] = n >= 80 ? [390, 52, 64, 6] : foeTraits[n],
      hp = Math.round(base * (1 + 0.1 * map))
    return {
      x,
      y,
      n,
      size,
      spawnId: spawnId++,
      hp,
      max: hp,
      face: x > p.x ? -1 : 1,
      hit: 0,
      cd: 0,
      zap: 0,
      v: speed * (1 + 0.08 * map + 0.05 * (game.wave - 1) + R() * 0.08),
      alpha: n === 28 ? 0.32 : 1,
      skill: 0.1 + R() * 0.25,
      rest: 0,
      turn: 0,
      shieldDir: math.atan2(p.y - y, p.x - x),
      phase: R() * TAU,
      burst: 0
    }
  }
  function armor(e, a) {
    const front =
      e.n === 31 && (a.x - e.x) * math.cos(e.shieldDir) + (a.y - e.y) * math.sin(e.shieldDir) > 0
    return front ? 0.4 : 1
  }
  // 只记录已实际打出的动作。冰冻、击退等也会写 rest，不能靠它判断是否出招。
  function attackPose(e, attack, angle) {
    e.pose.shot = game.elapsed
    e.pose.attack = attack
    e.pose.aim = angle
  }
  function brain(e, a, dt) {
    if (e.elite) return game.eliteBrain(e, a, dt)
    const n = e.n,
      d = dist(e, a),
      ang = math.atan2(a.y - e.y, a.x - e.x),
      m = e.size * 0.4 + 11
    e.skill -= dt
    e.cd -= dt
    e.rest -= dt
    e.turn -= dt
    if (n === 31 && e.turn <= 0) {
      e.turn = 1.9
      e.shieldDir = ang
    }
    if (!e.cast && !e.dash) e.face = math.cos(n === 31 ? e.shieldDir : ang) < 0 ? -1 : 1
    if (e.dash) {
      const b = e.dash,
        k = Math.min(b.left, dt * b.v)
      game.travel(e, k * math.cos(b.angle), k * math.sin(b.angle))
      b.left -= k
      for (const u of team)
        if (u.hp > 0 && dist(u, e) < b.r && !b.caught.has(u)) {
          b.caught.add(u)
          game.hurt(u, b.atk + map)
          game.spark(e, rushTint, 5)
        }
      if (b.left <= 0) {
        attackPose(e, 'land', b.angle)
        e.dash = null
        e.rest = 0.5
        e.cd = 0.7
      }
      return
    }
    if (e.cast) {
      const b = e.cast
      b.t -= dt
      if (b.t > 0) return
      attackPose(e, b.form || 'skill', b.angle)
      e.cast = null
      e.rest = 0.45
      e.cd = 0.6
      if (b.length) {
        e.dash = { ...b, left: b.length, caught: new Set() }
        game.spark(e, b.col, 5)
      } else if (b.form === 'fan') {
        for (let i = -3; i <= 3; i++) {
          const t = b.angle + i * 0.25
          threats.push({
            x: b.x,
            y: b.y,
            n: -1,
            size: 10,
            t: 1.78,
            vx: 194 * math.cos(t),
            vy: 194 * math.sin(t)
          })
        }
      } else {
        for (const u of team)
          if (u.hp > 0 && dist(u, b) <= b.r && dist(u, b) >= b.inner && b.atk) game.hurt(u, b.atk + map)
        if (n === 27 || n === 32)
          for (const k of [-1, 1]) {
            const t = b.angle + k * 1.25
            game.addFoe(n === 27 ? 4 : 30, b.x + math.cos(t) * 47, b.y + math.sin(t) * 47)
          }
        if (n === 29) game.damage(e, e.hp, 0, rushTint)
        if (n === 29 || n === 7) sfx('boom')
        game.spark(b, b.col, 14)
        game.effect('ring', b, b.col, 0.36, { radius: b.r })
      }
      return
    }
    if (e.rest > 0) return
    const warn = (t, r, col, atk, cd, opts = {}) => {
      e.cast = { x: e.x, y: e.y, t, total: t, r, col, atk, inner: 0, angle: ang, ...opts }
      e.skill = cd + t
    }
    if (n === 28) e.alpha = d > 115 && e.hit <= 0 ? 0.31 + 0.07 * math.sin(game.elapsed * 5) : 1
    if (e.skill <= 0) {
      if (n === 25 && d < 249) {
        attackPose(e, 'spit', ang)
        threats.push({ acid: true, x: a.x, y: a.y, ox: e.x, oy: e.y, t: 2.48, tick: 0 })
        e.skill = 3.65
        e.rest = 0.43
        return
      }
      if (n === 7 && d < 255) {
        if (e.burst++ % 2) return warn(0.72, 244, red, 8, 2, { form: 'fan' })
        return warn(1.05, 74, red, 14, 1.8, { x: a.x, y: a.y, form: 'cone' })
      }
      if (n === 26 && d < 228) return warn(0.77, 30, rushTint, 10, 3.2, { length: 240, v: 452 })
      if (n === 27 && d < 255) return warn(0.67, 61, howlTint, 0, 5.3)
      if (n === 28 && d < 110) return warn(0.35, 24, howlTint, 7, 2.55, { length: 127, v: 360 })
      if (n === 29 && d < 64) return warn(0.85, 74, red, 13, 2)
      if (n === 30 && d < 203) return warn(0.42, 24, rushTint, 6, 2.4, { length: 218, v: 505 })
      if (n === 32 && d < 207) return warn(1.06, 145, acidTint, 10, 3.7, { inner: 64, form: 'spores' })
    }
    const range = n === 25 ? 165 : n === 27 ? 142 : m
    if (d > range + 0.8) {
      chase(e, a, dt, ang, d, range)
    } else if (d <= m + 0.8 && e.cd <= 0 && n !== 29) {
      attackPose(e, n === 32 ? 'vine' : 'punch', ang)
      game.hurt(a, foeTraits[n][3] + map)
      e.cd = 1.15
    }
  }
  function dangers(dt) {
    for (let i = threats.length - 1; i >= 0; i--) {
      const b = threats[i]
      b.t -= dt
      if (b.acid) {
        if (b.t < 1.66) {
          if (!b.splash) {
            b.splash = true
            game.spark(b, acidTint, 8)
          }
          b.tick -= dt
          if (b.tick <= 0) {
            for (const a of team) if (a.hp > 0 && dist(a, b) < 42) game.hurt(a, 4 + map)
            b.tick = 0.86
          }
        }
      } else {
        const x = b.x,
          y = b.y
        game.travel(b, b.vx * dt, b.vy * dt)
        if (math.hypot(b.x - x - b.vx * dt, b.y - y - b.vy * dt) > 0.1) b.t = 0
        if (b.t > 0)
          for (const a of team)
            if (a.hp > 0 && dist(a, b) < 20) {
              game.hurt(a, 8 + map)
              game.spark(b, red, 4)
              b.t = 0
              break
            }
      }
      if (b.t <= 0) threats.splice(i, 1)
    }
  }
  function drawDanger() {
    function disk(x, y, r, col, f, inner = 0) {
      c.beginPath()
      c.arc(x, y, r, 0, TAU)
      if (inner) {
        c.moveTo(x + inner, y)
        c.arc(x, y, inner, 0, TAU, true)
      }
      c.fillStyle = col + (f >= 1 ? '60' : '27')
      c.fill()
      game.stroke('#15151ca0', 4)
      game.stroke(col + 'b8', 1.5)
      c.beginPath()
      c.arc(x, y, r, -TAU / 4, TAU * (f - 0.25))
      game.stroke(col, 3.4)
      if (f < 1) {
        c.beginPath()
        c.arc(x, y, inner + f * (r - inner), 0, TAU)
        game.stroke(col + '94', 2)
      }
    }
    function pellet(x, y, col, s) {
      game.rect(x - s, y - s, 2 * s, 2 * s, '#08100c')
      game.rect(x - s + 1, y - s + 1, 2 * s - 2, 2 * s - 2, col)
      game.rect(x - 2, y - 3, 4, 4, white)
    }
    c.save()
    for (const e of enemies) {
      if (e.hp <= 0) continue
      if (e.n === 31) {
        c.beginPath()
        c.arc(e.x, e.y, 30, e.shieldDir - 1.5, e.shieldDir + 1.5)
        game.stroke('#0b192c', 6)
        game.stroke('#7ccaff', 3.5)
        game.stroke(white, 1)
      }
      const b = e.cast
      if (!b || e.elite) continue
      const f = clamp(1 - b.t / b.total, 0, 1)
      if (b.form === 'fan' || b.length) {
        c.save()
        c.translate(b.x, b.y)
        c.rotate(b.angle)
        if (b.form === 'fan') {
          c.beginPath()
          c.moveTo(0, 0)
          c.arc(0, 0, b.r, -0.75, 0.75)
          c.closePath()
          c.fillStyle = red + '19'
          c.fill()
          for (let i = -3; i <= 3; i++) {
            c.beginPath()
            c.moveTo(0, 0)
            c.lineTo(b.r * math.cos(i * 0.25), b.r * math.sin(i * 0.25))
            game.stroke(red + 'aa', 1.5)
          }
        } else {
          const w = b.r,
            L = b.length
          c.fillStyle = b.col + '22'
          c.fillRect(0, -w, L, 2 * w)
          c.fillStyle = b.col + '47'
          c.fillRect(0, -w, L * f, 2 * w)
          c.beginPath()
          c.rect(0, -w, L, 2 * w)
          game.stroke(b.col, 1.5)
          c.beginPath()
          for (let x = 34; x < L - 14; x += 36) {
            c.moveTo(x, -8)
            c.lineTo(x + 8, 0)
            c.lineTo(x, 8)
          }
          game.stroke(b.col + 'ce', 3)
        }
        c.restore()
      } else {
        disk(b.x, b.y, b.r, b.col, f, b.inner)
        if (e.n === 27 || e.n === 32) {
          for (const side of [-1, 1]) {
            const t = b.angle + side * 1.25,
              x = b.x + math.cos(t) * 47,
              y = b.y + math.sin(t) * 47
            c.beginPath()
            c.arc(x, y, 9 + f * 5, 0, TAU)
            game.stroke(howlTint, 2)
            game.rect(x - 6, y - 1, 12, 3, white)
            game.rect(x - 1, y - 6, 3, 12, white)
          }
        } else {
          for (let i = 0; i < 4; i++) {
            const a = (i * TAU) / 4,
              r = b.r - 6
            game.rect(b.x + r * math.cos(a) - 2, b.y + r * math.sin(a) - 2, 5, 5, white)
          }
        }
      }
    }
    for (const b of threats) {
      if (b.acid) {
        const f = clamp((2.48 - b.t) / 0.82, 0, 1)
        disk(b.x, b.y, 42, acidTint, f)
        if (f < 1)
          pellet(b.ox + (b.x - b.ox) * f, b.oy + (b.y - b.oy) * f - 53 * math.sin(f * Math.PI), acidTint, 6)
        else
          for (let i = 0; i < 9; i++) {
            const h = i * 2.4 + game.elapsed * 0.5
            game.rect(b.x + math.cos(h) * (13 + i * 2), b.y + math.sin(h) * (13 + i * 2), 4, 4, acidTint)
          }
      } else {
        c.beginPath()
        c.moveTo(b.x, b.y)
        c.lineTo(b.x - b.vx * 0.09, b.y - b.vy * 0.09)
        game.stroke(red + 'bc', 5)
        pellet(b.x, b.y, red, 6)
      }
    }
    c.restore()
  }

  function chase(e, a, dt, ang, d, range) {
    const r = Math.min(15, e.size * 0.24),
      n = e.n,
      phase = e.phase
    const gap = game.elapsed - (e.walkT ?? -1)
    e.walkT = game.elapsed
    if (gap > 0.16) {
      e.pace = 0.38
      e.course = ang
      e.reroute = 0
      e.jam = 0
    }
    if (game.elapsed >= e.reroute || e.goal !== a || (e.via && dist(e, e.via) < 9)) {
      e.reroute = game.elapsed + 0.12 + 0.016 * phase
      e.goal = a
      e.via = null
      if (!game.clear(e, a, r + 1.3) || e.jam > 0.08) {
        let mark = a.scent
        if (!mark || game.elapsed >= mark.until) {
          mark = a.scent = mark || {}
          mark.x = a.x
          mark.y = a.y
          mark.until = game.elapsed + 0.18
        }
        const grid = game.flood(mark)
        let k = game.closestCell(e)
        if (grid[k] < 0 || e.jam > 0.08 || !game.clear(e, game.center(k), r)) {
          let cost = Infinity
          const span = grid[k] < 0 ? 5 : 2
          for (let j = -span; j <= span; j++)
            for (let i = -span; i <= span; i++) {
              let m = k + j * N + i
              if (!(grid[m] >= 0)) continue
              const pt = game.center(m),
                v = dist(pt, e)
              if (v < 7 || v > span * 31 || game.blocked(pt.x, pt.y, r) || !game.clear(e, pt, r)) continue
              const w = v * 0.36 + dist(pt, mark)
              if (w < cost) {
                cost = w
                e.via = pt
              }
            }
          if (e.via) k = game.closestCell(e.via)
        }
        for (let j = 0; j < 7; j++) {
          const m = grid[k]
          if (m < 0 || m === k) break
          const t = game.center(m)
          if (game.blocked(t.x, t.y, r) || !game.clear(e, t, r + 0.3)) break
          e.via = t
          k = m
        }
        if (!e.via) e.via = game.center(k)
        e.jam = 0
      }
    }
    const beside = e.via,
      fast = n === 5 || n === 28 || n === 30
    let heading = ang
    if (beside) heading = math.atan2(beside.y - e.y, beside.x - e.x)
    else if (d > 64) {
      const sway = n === 28 ? 0.55 : n === 5 ? 0.31 : n === 4 ? 0.14 : 0.075
      heading += Math.min(1, (d - 64) / 76) * sway * math.sin(game.elapsed * (fast ? 3 : 1.68) + phase)
    }
    const delta = heading - e.course
    e.course +=
      math.atan2(math.sin(delta), math.cos(delta)) *
      Math.min(1, dt * (beside || d < 76 ? 23 : fast ? 13 : 9))
    e.pace = Math.min(1, e.pace + dt * (fast ? 6 : 3.4))
    const step =
      (n === 4 ? 0.14 : fast ? 0.08 : 0.11) * math.sin(phase + game.elapsed * clamp(e.v * 0.23, 10, 28))
    const speed = e.v * (e.hit > 0 && n !== 7 && n !== 32 ? 0.74 : 1)
    const len = Math.min(d - range, dt * speed * e.pace * (1 + step))
    const x = e.x,
      y = e.y,
      ux = math.cos(e.course),
      uy = math.sin(e.course)
    game.travel(e, len * ux, len * uy)
    if (math.hypot(e.x - x, e.y - y) < len * 0.32) {
      e.jam += dt
      if (e.jam > 0.08) e.reroute = 0
    } else e.jam = 0
    if (n !== 31 && Math.abs(ux) > 0.2) e.face = ux < 0 ? -1 : 1
  }
  function separate(e, i, dt) {
    if (e.dash || e.cast || e.frost > game.elapsed) return
    let fx = 0,
      fy = 0
    for (let j = 0; j < enemies.length; j++) {
      const b = enemies[j]
      if (j === i || b.hp <= 0) continue
      const gap = (b.size + e.size) * 0.407,
        dx = e.x - b.x,
        dy = e.y - b.y
      if (Math.abs(dx) > gap || Math.abs(dy) > gap) continue
      const r2 = dx * dx + dy * dy
      if (r2 >= gap * gap) continue
      const d = Math.sqrt(r2),
        force = (gap - d) * (b === game.chief || b.cast || b.frost > game.elapsed ? 11 : 7)
      if (d > 0.1) {
        fx += (dx * force) / d
        fy += (dy * force) / d
      } else {
        fx += (j < i ? 1 : -1) * force
        fy += math.sin(e.phase) * force
      }
    }
    for (const u of team)
      if (u.hp > 0) {
        const dx = e.x - u.x,
          dy = e.y - u.y,
          d = Math.sqrt(dx * dx + dy * dy),
          len = e.size * 0.4 + 9
        if (d < len && d > 0.01) {
          fx += (dx * (len - d) * 20) / d
          fy += (dy * (len - d) * 20) / d
        }
      }
    if (fx || fy) {
      const speed = e === game.chief ? 22 : Math.min(88, e.v * 0.62 + 31)
      const t = dt * Math.min(1, speed / math.hypot(fx, fy))
      game.travel(e, fx * t, fy * t)
    }
  }

  Object.assign(game, { threats, makeFoe, attackPose, armor, brain, dangers, drawDanger, chase, separate })
}
