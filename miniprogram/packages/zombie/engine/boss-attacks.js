'use strict'

const { roundPath, dashPath } = require('./canvas')
const { bossMotion } = require('./boss-motion')

// 播种先甩手再抛射，落地和伤害仍取原预警结束的时刻。
const toss = 0.32

// 三位首领的九种定向攻击、预警与碰撞。
module.exports = function installBossAttacks(game) {
  const { math, clamp, at, team, p, pi, dist, TAU, sfx, c, white, mix, W } = game
  const raidAttacks = (() => {
    const titles = [
      '裂地重拳',
      '左右开弓',
      '震荡三连',
      '毒荚播种',
      '荆棘封路',
      '孢子狂潮',
      '十字电轨',
      '回旋光刃',
      '连锁雷暴'
    ]
    const sin = math.sin,
      cos = math.cos,
      cl = (n) => clamp(n, 0, 1),
      pt = (a) => at(a.x, a.y)
    const angle = (a, b) => math.atan2(b.y - a.y, b.x - a.x)
    const offset = (a, r, d) => at(a.x + r * cos(d), a.y + r * sin(d))
    const palette = [
      ['#c03e21', '#ff6d1f', '#ffec70'],
      ['#96266d', '#f54298', '#faffa0'],
      ['#4332b3', '#4271ff', '#70fbff']
    ]
    let active = [],
      kind = -1,
      clock = 0,
      start,
      lock,
      main,
      base,
      hot,
      light
    function clearAll() {
      if (kind >= 0 && game.raid && game.raid.act === titles[kind]) {
        game.raid.cast = 0
        game.raid.act = ''
      }
      active.length = 0
      kind = -1
    }
    function fire(k) {
      clearAll()
      if (!game.chief || !game.raid) return
      kind = game.raid.id * 3 + k
      ;[base, hot, light] = palette[game.raid.id]
      main = game.raid.tank || 0
      const tank = team[main] || p
      start = pt(game.chief)
      lock = angle(start, tank)
      game.raid.a = lock
      game.raid.act = titles[kind]
      clock = 0
      let recovered = 0
      const add = (delay, warn, duration, power, params) => {
        const release = delay + (params.form === 'pool' ? toss : warn)
        const hold = params.form === 'spin' ? duration : 0
        const recovery = params.form === 'pool' ? 0.12 : 0.29
        active.push({
          release, hold, recovery, windup: release - Math.max(delay, recovered),
          side: active.length % 2 ? -1 : 1,
          delay,
          warn,
          duration,
          power,
          a: lock,
          x: start.x,
          y: start.y,
          t: -warn,
          hit: new Set(),
          ...params
        })
        recovered = release + hold + recovery
      }
      if (kind === 0) add(0, 1.04, 0.17, 16, { form: 'cone', r: 282, w: 0.61 })
      if (kind === 1)
        for (let j = 0; j < 3; j++)
          add(0.73 * j, 0.87, 0.11, 13, { form: 'punch', r: 59, aim: j % 2, side: j % 2 ? -1 : 1 })
      if (kind === 2)
        for (let j = 0; j < 3; j++)
          add(j * 0.72, 0.99, 0.13, 14, { form: 'ring', r: [86, 164, 250][j], inner: [0, 86, 164][j] })
      if (kind === 3)
        for (let j of [0, -1, 1]) {
          const a = game.raidOpen(offset(tank, 85 * j, lock + pi / 2), 14)
          add(j === 0 ? 0 : j < 0 ? 0.24 : 0.48, 0.97, 1.68, 10, { form: 'pool', r: 42, ...a })
        }
      if (kind === 4)
        for (let j = 0; j < 2; j++)
          add(j * 1.17, 1.06, 0.68, 13, {
            form: 'vine',
            r: 24,
            len: 445,
            ...pt(tank),
            a: lock + pi * (j ? 0.25 : -0.25)
          })
      if (kind === 5)
        for (let j = 0; j < 2; j++)
          add(j * 0.92, 0.78, 1.54, 11, { form: 'spores', r: 15, aim: j, balls: [], delta: j ? 0.18 : 0 })
      if (kind === 6)
        for (let j = 0; j < 2; j++)
          add(j * 0.79, 0.98, 0.36, 15, {
            form: 'rail',
            r: 26,
            len: 510,
            ...pt(tank),
            a: lock + pi * 0.5 * j
          })
      if (kind === 7) add(0, 1.1, 1.97, 14, { form: 'spin', r: 18, len: 408 })
      if (kind === 8) {
        for (let j = 0; j < 2; j++) add(j * 0.77, 0.89, 0.17, 13, { form: 'bolt', r: 54, aim: j })
        add(1.58, 0.98, 0.3, 15, { form: 'chain', r: 23 })
      }
      game.raid.cast = Math.max(...active.map((o) => o.delay + o.warn + o.duration))
      step(0)
    }
    // 连招中下一轮预警可能先亮起。上一击收势后再交棒，不能用整段 cast 倒计时。
    function motion() {
      for (const o of active) {
        const age = clock - o.release
        if (!o.ready || age < -o.windup || age > o.hold + o.recovery) continue
        // 藤墙和交叉电轨的轴线不是施法者的朝向。
        return bossMotion(o.form, age, o.windup, {
          side: o.side, hold: o.hold, recovery: o.recovery,
          angle: o.form === 'spin' ? o.a : o.aimAngle ?? lock
        })
      }
    }
    function ray(o, a, len, pad = 3) {
      const x = cos(a),
        y = sin(a)
      for (let d = 5; d <= len; d += 5) if (game.blocked(o.x + x * d, o.y + y * d, pad)) return d - 5
      return len
    }
    function span(o, origin, a, len) {
      const l = ray(origin, a + pi, len),
        r = ray(origin, a, len)
      o.x = origin.x + cos(a) * (r - l) * 0.5
      o.y = origin.y + sin(a) * (r - l) * 0.5
      o.len = (l + r) * 0.5
      o.a = a
    }
    function snapshot(o) {
      o.ready = true
      if (o.aim != null) {
        const a = team[(main + o.aim) % team.length],
          v = a.hp ? a : team.find((b) => b.hp) || p
        game.raid.a = angle(start, v)
        o.aimAngle = game.raid.a
        if (o.form === 'spores') o.a = game.raid.a + o.delta
        else {
          const landing = dist(start, v) < 580 ? v : game.raidOpen(offset(start, 560, game.raid.a))
          o.x = landing.x
          o.y = landing.y
        }
      }
      if (o.form === 'chain') {
        const a = team[1] || game.chief
        const ang = angle(p, a),
          l = ray(p, ang, Math.min(dist(p, a), 590))
        o.len = l * 0.5
        o.a = ang
        o.x = p.x + o.len * cos(ang)
        o.y = p.y + o.len * sin(ang)
      }
      if (o.len != null && o.form !== 'chain') span(o, pt(o), o.a, o.len)
      if (o.form === 'spores')
        o.reach = Array.from({ length: 7 }, (_, i) => ray(o, o.a + (i - 3) * 0.39, 305, 6))
      if (o.form === 'ring' || o.form === 'cone' || o.form === 'pool') {
        o.clip = []
        for (let i = 0; i < 120; i++) {
          const a = (TAU * i) / 120
          o.clip.push(offset(o, ray(o, a, o.r + 14), a))
        }
      }
    }
    function enters(o, a) {
      const x = a.x - o.x,
        y = a.y - o.y,
        v = x * cos(o.a) + y * sin(o.a),
        w = Math.abs(y * cos(o.a) - x * sin(o.a)),
        r = math.hypot(x, y)
      if (o.clip && !game.clear(o, a, 2)) return false
      switch (o.form) {
        case 'cone':
          return r < o.r && v >= r * cos(o.w)
        case 'ring':
          return r <= o.r && r >= o.inner
        case 'spores':
          return o.balls.some((b) => dist(a, b) < o.r)
        case 'chain':
          return math.hypot(Math.max(0, Math.abs(v) - o.len), w) < o.r
        default:
          return o.len != null ? w < o.r && Math.abs(v) < o.len : r < o.r
      }
    }
    function step(dt) {
      if (kind < 0) return
      if (!game.raid || !game.chief || game.chief.hp <= 0) {
        clearAll()
        return
      }
      clock += dt
      for (let i = active.length - 1; i >= 0; i--) {
        const o = active[i]
        if (clock < o.delay) continue
        if (!o.ready) snapshot(o)
        o.t = clock - o.delay - o.warn
        if (o.t < 0) continue
        if (o.t > o.duration + 0.24) {
          active.splice(i, 1)
          continue
        }
        if (!o.fired) {
          o.fired = true
          sfx(kind < 3 ? 'smash' : kind < 6 ? 'pop' : 'iceKO')
          if (kind < 3) game.shakeMag = Math.max(game.shakeMag, 3.6)
        }
        if (o.t > o.duration) continue
        if (o.form === 'spin') span(o, game.chief, (game.raid.a = lock + o.t * 0.79), 408)
        if (o.form === 'spores') {
          o.balls.length = 0
          for (let j = -3; j <= 3; j++) {
            const r = 29 + o.t * 176
            if (r < o.reach[j + 3]) o.balls.push(offset(o, r, o.a + j * 0.39))
          }
        }
        if (o.form === 'pool' && o.t > 0.86 && !o.bloom) {
          o.bloom = true
          o.hit.clear()
        }
        for (const a of team)
          if (a.hp > 0 && !o.hit.has(a) && enters(o, a)) {
            o.hit.add(a)
            game.hurt(a, o.power)
          }
      }
    }
    function contour(o, now) {
      const r = o.r
      c.beginPath()
      if (o.form === 'cone') {
        c.moveTo(0, 0)
        c.arc(0, 0, r, -o.w, o.w)
        c.closePath()
      } else if (o.form === 'ring') {
        c.arc(0, 0, r, 0, TAU)
        if (o.inner) {
          c.moveTo(o.inner, 0)
          c.arc(0, 0, o.inner, 0, TAU, true)
        }
      } else if (o.len != null) {
        if (o.form === 'chain') roundPath(c, -o.len - r, -r, (o.len + r) * 2, 2 * r, r)
        else c.rect(-o.len, -r, 2 * o.len, r * 2)
      } else c.arc(0, 0, r, 0, TAU)
      const k = cl(1 + o.t / o.warn)
      c.fillStyle = hot + (now ? '66' : k > 0.8 ? '5c' : '36')
      c.fill()
      game.stroke(base, now ? 6 : 4)
      game.stroke(now ? light : '#fff5c6', now ? 3 : 1.9)
      if (!now) {
        c.save()
        c.clip()
        c.globalAlpha *= 0.19 + 0.1 * k
        c.beginPath()
        const d = o.len || r
        for (let x = -d - r; x < d + r; x += 21) {
          c.moveTo(x + r, -r)
          c.lineTo(x - r, r)
        }
        game.stroke(hot, 7)
        c.restore()
        dashPath(c, [13, 10])
        c.lineDashOffset = -clock * 33
        c.beginPath()
        if (o.len != null) {
          c.moveTo(-o.len, 0)
          c.lineTo(o.len, 0)
        } else if (o.form === 'cone') c.arc(0, 0, r * k, -o.w, o.w)
        else c.arc(0, 0, (o.inner || 0) + (r - (o.inner || 0)) * k, 0, TAU)
        game.stroke(base, 4)
        game.stroke(light, 2)
        dashPath(c, [])
      }
    }
    function bullseye(x, y, r) {
      game.halo(x, y, r, base, 4)
      game.halo(x, y, r, light, 2)
      for (let j = 0; j < 4; j++) {
        const w = (j * pi) / 2
        game.novaLine(
          x + (r - 4) * cos(w),
          y + (r - 4) * sin(w),
          x + (r + 6) * cos(w),
          y + (r + 6) * sin(w),
          4,
          base,
          light
        )
      }
    }
    function sparkles(o, r, n) {
      const k = cl(o.t / 0.38)
      c.save()
      c.globalAlpha *= 1 - k
      for (let i = 0; i < n; i++) {
        c.rotate(TAU / n)
        const x = r * (0.52 + 0.55 * k)
        game.novaLine(x, 0, x + 9 + 4 * (i % 3), 0, 5, base, light)
        game.glint(x - 9, 5, 6, white)
      }
      c.restore()
    }
    function cracks(o, front) {
      const cone = o.form === 'cone',
        n = cone ? 5 : 14,
        r = o.r
      const k = cl(o.t / 0.3),
        inner = o.inner || 0
      for (let i = 0; i < n; i++) {
        const a = cone ? (i - 2) * 0.258 : (TAU * i) / n
        c.save()
        c.rotate(a)
        const x = inner + (r - inner) * (0.72 + 0.24 * sin(i * 7))
        if (!front) {
          c.beginPath()
          c.moveTo(inner, 0)
          c.lineTo(inner + 0.32 * (r - inner), -5)
          c.lineTo(x - 7, 7)
          c.lineTo(x, 0)
          c.lineTo(0.96 * r, -3)
          game.stroke('#a73820', 8)
          game.stroke('#ff9f13', 5)
          game.stroke('#ffff86', 1.8)
        } else {
          c.translate(x + 20 * k, -14 * sin(k * pi))
          c.rotate(i + k * 5)
          game.crestPath([-5, 0, -3, -6, 3, -4, 6, 4, -3, 5], '#bd6034', '#632e25', 1.7)
          game.novaLine(-3, -3, 3, -1, 1.8, '#ffcb61', null)
        }
        c.restore()
      }
      if (!front && o.form === 'ring') game.halo(0, 0, inner + (r - inner) * k, '#ffdf59', 6)
    }
    function glove(o) {
      const z = cl(-o.t / 0.38)
      c.save()
      c.translate(o.side * z * 30, -z * z * 119)
      c.scale(o.side, 1)
      c.rotate(0.21 * z - 0.16)
      if (z > 0) c.globalAlpha *= 1 - z
      for (let i = 0; i < 3; i++) game.novaLine(-16 + i * 14, -5, -14 + i * 14, -42 - z * 32, 4, '#ff8925')
      game.crestPath([-24, -7, -24, -25, 19, -25, 23, -6], '#d4420b', '#77351e', 2.6)
      game.bead(0, 0, 30, 22, '#ff8420', '#712e1b')
      for (let j = 0; j < 4; j++) game.bead(-20 + j * 13, 8, 8.7, 14, '#ff971a', '#8d310d')
      game.bead(22, -2, 13, 10, '#ff6519', '#712e1b')
      game.novaLine(-15, -9, 7, -11, 5, '#ffed76', null)
      c.restore()
    }
    function sprout(x, y, r) {
      c.save()
      c.translate(x, y)
      c.scale(r, r)
      game.crestPath(
        [-6, -1, -14, -11, -11, -18, -2, -14, 0, -7, 10, -18, 14, -17, 14, -9, 4, -1],
        '#a5ed39',
        '#5f7c24'
      )
      game.bead(0, 0, 11, 11, '#ef4aab', '#752060')
      game.bead(-4, -4, 3.5, 2.8, '#fff8f7')
      game.bead(4, 3, 2.5, 2.5, '#b3186c')
      c.restore()
    }
    function toxic(o, front) {
      if (o.t < 0 && front) {
        if (clock < o.release) return
        const k = cl(1 + o.t / (o.warn - toss)),
          a = mix(start.x + cos(lock) * 48, o.x, k) - o.x,
          b = mix(start.y - 30, o.y, k) - o.y - 238 * k * (1 - k)
        sprout(a, b, 1.33)
      } else if (o.t >= 0 && !front) {
        game.bead(0, 0, 39, 39, '#b020a970', base)
        for (let i = 0; i < 12; i++) {
          const m = i * 3.83,
            r = 12 + 17 * sin(i * 1.6 + clock),
            size = 3 + 2.6 * sin(6 * clock + i)
          game.bead(r * cos(m), r * sin(m), size, size, '#cbff57', '#994863')
        }
      }
    }
    function vines(o, front) {
      if (front || o.t < 0) return
      c.beginPath()
      for (let i = -o.len; i <= o.len; i += 6) c.lineTo(i, 9 * sin(i * 0.08 + clock * 5))
      game.stroke('#632355', 19)
      game.stroke('#63ac31', 15)
      game.stroke('#cff35d', 5)
      for (let i = -o.len; i < o.len; i += 28) {
        const j = i % 56 < 0 ? -1 : 1
        game.crestPath([i - 6, 0, i + 7, j * 22, i + 5, 0], hot, base)
      }
      for (let i = -o.len; i < o.len; i += 87) sprout(i, 0, 0.77)
    }
    function cloud(o, front) {
      for (let i = -3; i <= 3; i++) {
        if (o.t < 0 && !front) {
          c.save()
          c.rotate(o.a + 0.39 * i)
          c.beginPath()
          c.moveTo(Math.min(35, o.reach[i + 3]), 0)
          c.lineTo(o.reach[i + 3], 0)
          game.stroke('#f542984d', 20)
          dashPath(c, [7, 9])
          game.stroke(base, 3)
          c.restore()
        }
        if (o.t >= 0 && front) {
          const b = o.balls[i + 3]
          if (!b) continue
          const x = b.x - o.x,
            y = b.y - o.y
          game.novaLine(x, y, x - 16 * cos(o.a + i * 0.39), y - 16 * sin(o.a + i * 0.39), 8, hot, light)
          sprout(x, y, 1.06)
        }
      }
    }
    function electric(o, front) {
      if (o.t < 0) {
        if (!front && o.form === 'spin')
          for (let j = 0; j < 2; j++) {
            c.rotate(pi)
            for (let r = 76; r <= 206; r += 59) {
              c.beginPath()
              c.arc(0, 0, r, 0.22, 0.79)
              game.stroke(base, 5)
              game.stroke(light, 2)
              c.save()
              c.rotate(0.8)
              game.crestPath([r - 6, -4, r + 6, -4, r, 9], light, base, 2)
              c.restore()
            }
          }
        if (o.form === 'chain' && front) for (let j of [-1, 1]) bullseye(j * o.len, 0, 13)
        return
      }
      const l = o.len
      if (!front) {
        game.novaLine(-l, 0, l, 0, o.r * 1.6, '#4735dba0', hot)
        if (o.form === 'spin') {
          c.rotate(0.21)
          c.beginPath()
          c.moveTo(-l, 0)
          c.lineTo(l, 0)
          dashPath(c, [8, 12])
          game.stroke(base, 2)
        }
        return
      }
      c.beginPath()
      c.moveTo(-l, 0)
      for (let i = -l + 14; i < l; i += 14) c.lineTo(i, math.sin(i * 3.7 + clock * 36) * 8)
      c.lineTo(l, 0)
      game.stroke('#402494', 8)
      game.stroke('#6cccff', 5)
      game.stroke('#ffffff', 2)
      for (let x = -l + ((clock * 157) % 79); x < l; x += 79) game.glint(x, 0, 9, white)
      if (o.form === 'chain') for (let x of [-l, l]) game.glint(x, 0, 16, light, 6)
    }
    function draw(front) {
      if (kind < 0 || !active.length || !game.raid) return
      c.save()
      c.lineJoin = c.lineCap = 'round'
      c.beginPath()
      c.rect(8, 8, W - 16, W - 16)
      c.clip()
      for (const o of active) {
        if (!o.ready) continue
        const k = o.form,
          live = o.t >= 0
        c.save()
        if (o.clip && (!front || k !== 'pool')) {
          c.beginPath()
          for (const b of o.clip) c.lineTo(b.x, b.y)
          c.closePath()
          c.clip()
        }
        c.translate(o.x, o.y)
        c.globalAlpha = live ? cl(1 - (o.t - o.duration) / 0.24) : 0.8 + 0.17 * sin(16 * clock)
        if (k === 'spores') {
          cloud(o, front)
          c.restore()
          continue
        }
        if (k === 'cone' || o.len != null) c.rotate(o.a)
        if (!front) contour(o, live)
        if (!live && !front && ['bolt', 'punch', 'pool'].includes(k)) bullseye(0, 0, 16)
        if (k === 'ring' || k === 'cone') {
          if (live) cracks(o, front)
        } else if (k === 'punch') {
          if (front) {
            glove(o)
            if (live) sparkles(o, 56, 8)
          }
        } else if (k === 'pool') toxic(o, front)
        else if (k === 'vine') vines(o, front)
        else if (k === 'bolt') {
          if (live && front) {
            c.beginPath()
            c.moveTo(0, 0)
            for (let j = 1; j <= 15; j++) c.lineTo(7 * j + 12 * sin(j * 3.43 + clock * 24), -j * 22)
            game.stroke(base, 16)
            game.stroke(light, 10)
            game.stroke(white, 4)
            game.glint(0, 0, 28, white, 6)
            sparkles(o, 55, 7)
          }
        } else electric(o, front)
        c.restore()
      }
      c.restore()
    }
    return { fire, step, draw, clearAll, motion }
  })()
  function raidFire(k) {
    raidAttacks.fire(k)
  }
  function raidHazardsStep(dt) {
    raidAttacks.step(dt)
  }
  function raidHazardsDraw(front) {
    raidAttacks.draw(front)
  }
  function raidHazardsClear() {
    raidAttacks.clearAll()
  }

  Object.assign(game, { raidFire, raidHazardsStep, raidHazardsDraw, raidHazardsClear, raidMotion: raidAttacks.motion })
}
