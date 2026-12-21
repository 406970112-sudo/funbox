'use strict'

const { bossList } = require('./catalog')

// 野外首领追击、仇恨、救援、协作破盾和战术选择。
module.exports = function installBoss(game) {
  const {
    math,
    at,
    clamp,
    W,
    unit,
    N,
    map,
    p,
    q,
    enemies,
    team,
    sfx,
    mods,
    gold,
    dist,
    cyan,
    orange,
    pi,
    mix,
    white,
    red
  } = game
  game.raidLast = null
  const locked = (i) => !!game.raid && (game.raid.mode !== '' || game.raid.caught === i)
  const bearing = (a, b) => math.atan2(b.y - a.y, b.x - a.x)
  const radPt = (a, t, d) => at(a.x + d * math.cos(t), a.y + d * math.sin(t))

  function raidOpen(v, pad = 18, avoid = 0) {
    const x = clamp(v.x, pad + 11, W - pad - 11),
      y = clamp(v.y, pad + 11, W - pad - 11)
    const ok = (a, b) =>
      !game.blocked(a, b, pad) &&
      !game.nav[Math.floor(b / unit) * N + Math.floor(a / unit)] &&
      (!avoid || !game.chief || math.hypot(a - game.chief.x, b - game.chief.y) >= avoid)
    if (ok(x, y)) return at(x, y)
    let best = null,
      score = Infinity
    const k = game.closestCell({ x, y })
    for (let j = -8; j <= 8; j++)
      for (let i = -8; i <= 8; i++) {
        const m = k + i + N * j
        if (game.nav[m] !== 0) continue
        const pt = game.center(m),
          d = math.hypot(pt.x - x, pt.y - y)
        if (d < score && ok(pt.x, pt.y)) {
          score = d
          best = pt
        }
      }
    return best || game.center(k)
  }
  function raidBegin(id, spot) {
    if (game.raid) return
    const spec = bossList[id],
      v = raidOpen(spot, 23)
    const life = Math.round(3100 * (1 + 0.048 * map + 0.034 * game.intensity))
    game.raid = {
      id,
      name: spec.name,
      spec,
      phase: 0,
      back: { pilot: game.pilot },
      x: v.x,
      y: v.y,
      tank: 0,
      life,
      backHits: 0,
      freed: 0,
      success: 0,
      taunts: 0,
      damage: [0, 0],
      duration: 0,
      damageTaken: 0,
      helpOrder: 0,
      fail: 0,
      skills: [],
      choice: false,
      aid: 0.85,
      pos: [at(p.x, p.y), at(q.x, q.y)],
      core: at(v.x, v.y),
      caught: -1,
      mode: '',
      cast: 0
    }
    game.pilot = false
    game.exitReady = false
    game.chief = game.makeFoe(id === 1 ? 32 : 7, v.x, v.y)
    Object.assign(game.chief, { size: 116, hp: life * 3, max: life * 3, trailLife: life * 3 })
    game.makePose(game.chief)
    enemies.push(game.chief)
    raidNext('intro')
  }
  function raidNext(mode) {
    const r = game.raid
    game.raidHazardsClear()
    game.chief.hp = (3 - r.phase) * r.life
    game.chief.trailLife = game.chief.hp
    if (r.phase === 2) raidPlaceMarks()
    Object.assign(r, {
      mode,
      mt: 0,
      act: '',
      cast: 0,
      a: bearing(game.chief, team[r.tank]),
      clock: 0,
      sw: 0,
      times: 0,
      seal: r.phase !== 1,
      stun: 0,
      cracks: 0,
      armor: 0,
      open: 0,
      hold: 0,
      hint: '',
      hintTime: 0,
      caught: -1,
      warning: -1,
      deadline: 0,
      rescue: 0,
      nextGrab: r.phase === 1 ? 0.65 : 23,
      nextFire: r.phase === 1 ? 2.88 : 1.05,
      auto: -1,
      facing: 1,
      dip: 0,
      hitBeat: 0,
      extra: 0,
      nextHit: 0,
      impact: 0,
      assist: 0,
      relief: 0,
      timeLeft: 12,
      active: 0,
      moveWait: 0,
      bust: false,
      title: r.spec.moves[r.phase][0]
    })
    r.routes = []
    r.formation = null
    r.goNext = false
    r.delta = 0.016
    r.steps = [{}, {}]
    if (mode === 'change') {
      for (const u of team) if (u.hp) game.restore(u, 13)
      game.energy = game.mateEnergy = 100
    }
    r.choice = mode === 'change'
    sfx(r.choice ? 'pickup' : mode === 'intro' ? 'entry' + r.id : 'phase')
  }
  function raidTake(k) {
    if (
      !Number.isInteger(k) ||
      !game.raid?.choice ||
      k < 3 * (game.raid.phase - 1) ||
      k >= 3 * game.raid.phase
    )
      return
    const r = game.raid
    if (k === 0) r.aid = 0.35
    if (k === 1) for (const u of team) game.restore(u, 45)
    if (k === 3) for (const u of team) u.guard = Math.min(8, u.guard + 4)
    if (k === 5) {
      if (game.isEvolved()) p.guard += 3
      mods['evo' + game.gun] = true
      mods['amplify' + game.teamGun] = true
      game.burst = 0
    }
    r.skills.push(k)
    r.choice = false
    sfx('phase')
  }
  function raidCut(dt) {
    const r = game.raid
    if (!r || !r.mode) return false
    if (r.choice) return true
    const old = r.mt
    const max = r.mode === 'death' ? 1.85 : r.mode === 'intro' ? 3.25 : 1.6
    r.mt += dt * 2
    const beat = r.mode === 'intro' ? 0.92 : r.mode === 'change' ? 0.29 : 0.52
    if (old < beat && r.mt >= beat) sfx(r.mode === 'death' ? 'boom' : 'smash')
    if (old < max - 0.2 && r.mt >= max - 0.2 && r.mode !== 'death') sfx('boom')
    if (r.mt < max) return true
    if (r.mode !== 'death') {
      r.mode = ''
      r.mt = 0
      r.moveWait = 0
      sfx('pickup')
      return true
    }

    game.raidHazardsClear()
    const dead = enemies.indexOf(game.chief)
    if (dead >= 0) enemies.splice(dead, 1)
    game.raidLast = r
    game.raid = null
    game.chief = null
    game.exitReady = true
    game.pilot = r.back.pilot
    game.message(r.name + '已击破 · ' + (game.done < 2 ? '接通电台' : '前往撤离圈'))
  }
  function raidSkip() {
    if (game.raid?.mode && !game.raid.choice) {
      game.raid.mt = 10
      raidCut(0)
    }
  }
  function raidMsg(title, time = 1.45) {
    game.raid.hint = title
    game.raid.hintTime = time
  }
  function crackArmor(note, dur) {
    const r = game.raid
    game.raidHazardsClear()
    if (r.skills.includes(4)) {
      dur = 6
      game.faith = 100
    }
    r.seal = false
    r.stun = dur
    r.bust = true
    r.active = 1
    r.success++
    r.auto = -1
    raidMsg(note + ' · 全力输出', dur)
    if (!game.fuseTime) game.faith = Math.min(100, game.faith + 32)
    game.stepCD = game.swapWait = 0
    sfx('smash')
    game.shake = 6
    game.effect('ring', game.chief, gold, 0.48, { radius: 147 })
    game.spark(game.chief, gold, 23)
    for (const u of team) if (u.hp) game.feeling(u, 4, 0.8)
  }
  function isRear(u) {
    return math.cos(bearing(game.chief, u) - game.raid.a) < -0.5 && dist(game.chief, u) > 43
  }
  function raidHarm(n, who, id, src) {
    const r = game.raid,
      i = who ? 1 : 0,
      u = team[i]
    if (r.mode || r.goNext || r.caught === i || !u.hp) return 0
    if (n > 380) n = Math.min(380, Math.round(273 + n * 0.025))
    const back = i !== r.tank && isRear(u)
    if (back && id != null && src && r.nextHit <= 0 && !game.ignoreCross) {
      r.backHits++
      r.nextHit = 0.26
      r.impact = 0.18
      if (r.seal && !r.phase && ++r.cracks >= 4) crackArmor('背甲击碎', 2.65)
      if (!game.fuseTime) game.faith = Math.min(100, game.faith + (r.skills.includes(2) ? 14 : 4))
    }
    let mod = r.stun > 0 ? 1.42 : back ? 1.38 : 0.86
    if (r.seal) mod = r.phase === 0 && back ? 0.68 : 0.14
    if (r.warning >= 0 || r.caught !== -1) mod *= 0.2
    if (game.fuseTime > 0) mod *= 1.22
    if (r.phase === 1 && !r.bust && r.nextGrab < 1.5) mod *= 0.42
    let dmg = Math.max(1, Math.round(n * mod))
    if (r.armor > 420) dmg = Math.max(1, Math.round(dmg * (r.armor > 760 ? 0.12 : 0.43)))
    r.armor += dmg
    const margin = (2 - r.phase) * r.life
    const cap = Math.max(0, game.chief.hp - margin)
    dmg = Math.min(cap, dmg)
    r.damage[i] += dmg
    if (dmg > 0) r.lastShooter = i
    if (dmg >= cap) r.goNext = true
    return dmg
  }
  function raidAfter() {
    const r = game.raid
    if (!r?.goNext) return
    r.goNext = false
    if (r.caught >= 0) raidRelease(true)
    if (r.phase < 2) {
      r.phase++
      raidNext('change')
    } else {
      game.raidHazardsClear()
      game.chief.hp = 0
      game.kills++
      if (r.lastShooter === 0) game.mine++
      r.mode = 'death'
      r.mt = 0
      sfx('smash')
    }
  }
  function raidAction() {
    const r = game.raid
    if (!r || r.mode || game.status !== 'run') return
    if (!p.hp || !q.hp) {
      game.switchLine()
      return
    }
    const g = raidGoal()
    if (g) {
      if (!game.together && r.caught === 0) r.assist = 1
      r.auto = g.i
      game.effect('ring', team[g.i], cyan, 0.35, { radius: 54 })
      sfx('tap')
      return
    }
    if (r.sw > 0) return
    r.sw = 1.25
    r.taunts++
    r.tank = 1 - r.tank
    r.auto = -1
    const u = team[r.tank]
    r.relief = 0.67
    if (!r.cast) r.a = bearing(game.chief, u)
    game.feeling(u, 4, 0.65)
    u.ifr = Math.max(0.46, u.ifr)
    game.spark(u, orange, 7)
    raidMsg(1 + r.tank + 'P 接过仇恨 · ' + (2 - r.tank) + 'P 绕后')
    if (!game.fuseTime) game.faith = Math.min(100, game.faith + 3)
  }
  function raidPlaceMarks() {
    const r = game.raid
    let score = Infinity
    const paths = team.map((a) => {
      const initial = game.closestCell(a),
        length = new Uint16Array(N * N)
      let head = 0,
        tail = 0
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const m = initial + j * N + i,
            v = game.center(m)
          if (game.nav[m] === 0 && dist(v, game.chief) > 61 && game.clear(a, v, 12)) {
            length[m] = 1
            game.queue[tail++] = m
          }
        }
      while (head < tail) {
        const m = game.queue[head++]
        if (length[m] > 56) break
        for (const step of game.dirs) {
          const n = m + step
          if (game.nav[n] !== 0 || length[n] || dist(game.center(n), game.chief) < 61) continue
          length[n] = length[m] + 1
          game.queue[tail++] = n
        }
      }
      return (v) => length[game.closestCell(v)] * 25 || 2100
    })
    const mid = at((p.x + q.x) * 0.5, (p.y + q.y) * 0.5)
    for (let i = 0; i < 42; i++) {
      const c0 = raidOpen(
        radPt(game.chief, bearing(game.chief, mid) + i * 2.4, 126 + (i % 4) * 31),
        23,
        112
      )
      for (let j = 0; j < 8; j++) {
        const a = bearing(q, p) + (j * pi) / 4,
          w = r.id === 2 ? 23 : r.id ? 82 : 100
        const v = radPt(c0, a, w),
          z = radPt(c0, a + pi, w)
        if (
          game.blocked(v.x, v.y, 18) ||
          game.blocked(z.x, z.y, 18) ||
          dist(v, game.chief) < 89 ||
          dist(z, game.chief) < 89 ||
          !game.clear(v, z, 15)
        )
          continue
        if (
          game.nav[Math.floor(v.y / unit) * N + Math.floor(v.x / unit)] ||
          game.nav[Math.floor(z.y / unit) * N + Math.floor(z.x / unit)]
        )
          continue
        let cost =
          dist(v, p) +
          dist(z, q) +
          dist(c0, mid) * 0.42 +
          dist(c0, game.chief) * 0.35 +
          paths[0](v) +
          paths[1](z)
        if (!game.clear(v, p, 12)) cost += 115
        if (!game.clear(z, q, 12)) cost += 115
        if (cost < score) {
          r.pos = [v, z]
          r.core = c0
          score = cost
        }
      }
    }
    if (!isFinite(score)) {
      const b = raidOpen(radPt(game.chief, bearing(game.chief, p), 149), 23, 105)
      r.core = b
      r.pos = [raidOpen(radPt(b, 0, 41), 16, 76), raidOpen(radPt(b, pi, 41), 16, 76)]
    }
  }
  function raidGoal() {
    const r = game.raid
    if (!r) return
    if (r.caught !== -1) {
      const i = 1 - r.caught,
        u = team[r.caught],
        v = team[i]
      if (!r.rescuePt) {
        let low = Infinity
        for (let k = 0; k < 18; k++) {
          const a = radPt(u, bearing(u, v) + k * 2.4, k < 9 ? 40 : 23)
          if (game.blocked(a.x, a.y, 14) || dist(game.chief, a) < 63 || !game.clear(a, u, 2)) continue
          const cost = dist(a, v) + (game.clear(v, a, 12) ? 0 : 76)
          if (cost < low) {
            low = cost
            r.rescuePt = a
          }
        }
      }
      return { i, to: r.rescuePt || u }
    }
    if (r.phase === 2 && r.seal) return { i: 0, to: raidSpot(0) }
  }
  function raidSpot(i) {
    const r = game.raid
    if (i === 1 && r.id === 1 && r.auto !== 0 && dist(p, r.core) < 170) {
      for (const d of [82, 56, 35])
        for (const a of [0, 0.2, -0.2]) {
          const b = radPt(r.core, bearing(r.core, p) + pi + a, d)
          if (!game.blocked(b.x, b.y, 16) && dist(game.chief, b) > 74 && game.clear(r.core, b, 12)) return b
        }
    }
    return r.pos[i]
  }
  const huntGrid = new Int32Array(N * N)
  function raidWay(a, b, slot) {
    const r = game.raid,
      king = slot === 2,
      pad = king ? 22 : 12
    const near = dist(a, game.chief),
      radius = king ? 0 : Math.min(61, near - 0.1)
    const free = (x, y) =>
      !game.blocked(x, y, pad) && (!radius || math.hypot(x - game.chief.x, y - game.chief.y) >= radius)
    const visible = (v) => {
      const l = Math.ceil(dist(a, v) / 5)
      for (let i = 1; i <= l; i++) if (!free(mix(a.x, v.x, i / l), mix(a.y, v.y, i / l))) return false
      return true
    }
    if (dist(a, b) < 480 && visible(b)) {
      r.routes[slot] = null
      return b
    }
    let path = r.routes[slot]
    if (!path || path.until < r.clock || dist(b, path) > 52 || !path.pts.length || !visible(path.pts[0])) {
      const origin = game.closestCell(a),
        target = game.closestCell(b)
      let low = Infinity,
        k = -1
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++) {
          const m = origin + i + j * N
          if (game.nav[m] !== 0) continue
          const v = game.center(m),
            d = dist(a, v)
          if (d < low && visible(v)) {
            k = m
            low = d
          }
        }
      if (k < 0) return game.steer(a, b)
      const key = k
      huntGrid.fill(-1)
      huntGrid[k] = k
      let first = 0,
        last = 1,
        best = k,
        least = dist(game.center(k), b)
      game.queue[0] = k
      while (first < last && last < 14000) {
        const u = game.queue[first++]
        if (u === target || least < 13) break
        for (const step of game.dirs) {
          const m = u + step
          if (game.nav[m] !== 0 || huntGrid[m] !== -1) continue
          const v = game.center(m)
          if (!free(v.x, v.y)) continue
          huntGrid[m] = u
          game.queue[last++] = m
          const d = dist(b, v)
          if (d < least) {
            best = m
            least = d
          }
        }
      }
      const pts = []
      for (let m = best; m !== key; m = huntGrid[m]) pts.push(game.center(m))
      pts.push(game.center(key))
      pts.reverse()
      path = r.routes[slot] = { x: b.x, y: b.y, until: r.clock + 0.39, pts }
    }
    const pts = path.pts
    for (let i = Math.min(pts.length - 1, 16); i > 0; i--)
      if (visible(pts[i])) {
        pts.splice(0, i)
        break
      }
    return pts[0]
  }
  function raidChase(dt) {
    const r = game.raid,
      a = team[r.tank],
      l = dist(a, game.chief),
      look = bearing(game.chief, a)
    if (!r.cast) r.a += clamp(game.turn(r.a, look), -dt * 4.2, dt * 4.2)
    const fixed = r.phase === 2 && r.seal
    const close = game.clear(game.chief, a, 10) && l <= [100, 143, 128][r.id]
    if (fixed || (r.cast > 0 && l < 301)) return
    let dest = a
    if (close) {
      const drift = look + math.sin(r.clock * 1.16) * 0.42
      dest = radPt(a, drift + pi, [91, 127, 109][r.id])
      if (game.blocked(dest.x, dest.y, 22) || !game.clear(game.chief, dest, 22)) return
    }
    const to = raidWay(game.chief, dest, 2),
      d = dist(game.chief, to)
    if (d < 1.4) return
    const speed = close ? 53 : l > 500 ? 406 : l > 335 ? 323 : l > 216 ? 201 : [117, 102, 124][r.id]
    const step = Math.min(d, dt * speed),
      n = Math.ceil(step / 4)
    const ax = ((to.x - game.chief.x) * step) / (n * d),
      ay = ((to.y - game.chief.y) * step) / (n * d)
    const X = game.chief.x,
      Y = game.chief.y
    for (let j = 0; j < n; j++) {
      if (!game.blocked(game.chief.x + ax, game.chief.y + ay, 22)) {
        game.chief.x += ax
        game.chief.y += ay
      } else {
        if (!game.blocked(game.chief.x + ax, game.chief.y, 22)) game.chief.x += ax
        if (!game.blocked(game.chief.x, game.chief.y + ay, 22)) game.chief.y += ay
      }
    }
    r.dip += math.hypot(game.chief.x - X, game.chief.y - Y) * 0.102
  }
  function raidFlank() {
    const r = game.raid,
      want = r.tank ? bearing(game.chief, p) + pi : r.a + pi
    const d = dist(p, game.chief)
    if (d > 310) return p
    if (
      r.formation &&
      r.planAt > r.clock &&
      dist(r.formation, game.chief) > 77 &&
      Math.abs(game.turn(bearing(game.chief, r.formation), want)) < 0.84
    )
      return r.formation
    let best = null,
      score = Infinity
    for (let j = 0; j < 13; j++)
      for (const radius of [106, 82, 139]) {
        const offset = (j % 2 ? 1 : -1) * Math.ceil(j / 2) * 0.215
        const v = radPt(game.chief, want + offset, radius)
        if (game.blocked(v.x, v.y, 16) || !game.clear(game.chief, v, 3)) continue
        const cost =
          dist(v, q) * 0.45 +
          Math.abs(offset) * 121 +
          Math.abs(radius - 106) +
          Math.max(0, dist(v, p) - 254)
        if (cost < score) {
          score = cost
          best = v
        }
      }
    r.planAt = r.clock + 0.52
    return (r.formation = best || raidOpen(radPt(game.chief, want, 110), 18, 79))
  }
  function raidDetour(a, dest, body) {
    const side = 81,
      start = 3280,
      dirs = [1, -1, side, -side]
    const coord = (m) => at(a.x + ((m % side) - 40) * 9, a.y + (Math.floor(m / side) - 40) * 9)
    const radius = Math.min(body, dist(a, game.chief) - 0.1)
    let low = dist(a, dest),
      near = start,
      head = 0,
      tail = 1
    game.queue[0] = start
    huntGrid.fill(-1, 0, side * side)
    huntGrid[start] = start
    while (head < tail && low > 8) {
      const k = game.queue[head++]
      for (const i of dirs) {
        const j = k + i
        if (j < side || j >= side * (side - 1) || j % side === 0 || j % side === 80 || huntGrid[j] !== -1)
          continue
        const v = coord(j)
        if (game.blocked(v.x, v.y, 12.1) || dist(v, game.chief) < radius) continue
        huntGrid[j] = k
        game.queue[tail++] = j
        const d = dist(v, dest)
        if (d < low) {
          near = j
          low = d
        }
      }
    }
    const pts = []
    for (let m = near; m !== start; m = huntGrid[m]) pts.push(coord(m))
    return pts
  }
  function raidPilot(i) {
    const r = game.raid,
      u = team[i],
      v = team[1 - i],
      g = raidGoal()
    let dest,
      fast = false
    if (!v.hp) dest = v
    else if (g && g.i === i) {
      if (r.caught !== -1 && dist(u, v) < 57 && game.clear(u, v, 1)) return [0, 0]
      dest = g.to
      fast = r.auto === i || !!r.assist
    } else if (i === 1 && !game.together) {
      if (r.phase === 2 && r.seal) dest = raidSpot(1)
      else dest = raidFlank()
    }
    if (!dest) return [0, 0]
    const gap = dist(u, dest)
    if (gap < 8) return [0, 0]
    const s = r.steps[i]
    if (s.x == null || r.clock - s.t > 0.34) {
      if (s.x != null && math.hypot(u.x - s.x, u.y - s.y) < 19) {
        r.routes[i] = null
        s.path = raidDetour(u, dest, 59)
        s.until = r.clock + 1.6
        s.dest = at(dest.x, dest.y)
        if (!s.path.length || dist(dest, s.path[0]) > 25) {
          s.squeeze = s.until
          s.path = raidDetour(u, dest, 41)
        }
      }
      s.x = u.x
      s.y = u.y
      s.t = r.clock
    }
    if (s.path?.length && s.until > r.clock && dist(s.dest, dest) < 48) {
      while (s.path.length && dist(s.path[s.path.length - 1], u) < 7) s.path.pop()
      if (s.path.length) {
        const k = s.path.length - 1,
          w = s.path[k],
          v = s.path[Math.max(0, k - 1)]
        const aim = game.clear(u, v, 13) && dist(v, game.chief) >= 60 ? v : w,
          d = Math.max(12, dist(aim, u))
        return [(aim.x - u.x) / d, (aim.y - u.y) / d]
      }
    }
    const b = raidWay(u, dest, i),
      d = dist(u, b)
    if (d < 2) return game.pilotVector(r.delta, u, dest)
    const speed = Math.min(1, gap / 29) * (fast ? 1.45 : i === 1 && dist(p, q) > 286 ? 1.56 : 1)
    return [((b.x - u.x) / d) * speed, ((b.y - u.y) / d) * speed]
  }
  function raidBuddy(dt) {
    if (locked(1)) return
    if (game.together && game.raid.auto !== 1) {
      game.secondWalk(dt)
      return
    }
    const [x, y] = raidPilot(1)
    const speed = [221, 217, 198, 230][q.n] || 217
    game.qu += (x * speed - game.qu) * game.damp(27, dt)
    game.qv += (y * speed - game.qv) * game.damp(27, dt)
    const n = Math.ceil((math.hypot(game.qu, game.qv) * dt) / 4)
    for (let j = 0; j < n; j++) game.travel(q, (game.qu * dt) / n, (game.qv * dt) / n)
  }
  function keepRaid() {
    for (const u of team) {
      if (!u.hp || game.raid.caught === u.team) continue
      const d = dist(u, game.chief)
      const radius = game.raid.steps[u.team].squeeze > game.raid.clock ? 40 : 58
      if (d >= radius) continue
      const a = bearing(game.chief, u),
        l = radius - d,
        n = Math.ceil(l / 3)
      for (let j = 0; j < n; j++) game.travel(u, (math.cos(a) * l) / n, (math.sin(a) * l) / n)
    }
  }
  function raidRelease(ok) {
    const r = game.raid,
      u = team[r.caught]
    r.caught = -1
    r.rescue = 0
    r.auto = -1
    r.assist = 0
    r.bust = true
    r.nextGrab = r.clock + 11.5
    r.deadline = 0
    if (ok) {
      game.raidHazardsClear()
      r.freed++
      r.stun = 2.15
      if (r.skills.includes(0)) for (const v of team) v.guard = Math.min(8, v.guard + 2)
      u.ifr = 1.8
      for (const t of team) {
        game.feeling(t, 4, 0.68)
        if (t.hp) game.restore(t, 12)
      }
      game.faith = Math.min(100, game.faith + 29)
      game.swapWait = 0
      raidMsg('救援成功 · ' + ['冲刺刷新', '打断汲取', '两人回能'][r.id], 2.15)
      if (!r.id) game.stepCD = 0
      if (r.id === 2) game.energy = game.mateEnergy = 100
      sfx('pickup')
      game.effect('ring', u, cyan, 0.34, { radius: 93 })
      game.spark(u, white, 13)
    } else {
      r.fail++
      u.ifr = 0
      game.hurt(u, 27)
      raidMsg('救援超时 · 队友受伤')
      game.effect('ring', u, red, 0.32, { radius: 75 })
    }
  }
  function raidProgress(dt) {
    const r = game.raid
    r.clock += dt
    r.duration += dt
    r.armor = Math.max(0, r.armor - dt * 520)
    for (const key of ['sw', 'cast', 'impact', 'relief', 'stun', 'nextHit', 'hintTime', 'active'])
      r[key] = Math.max(0, r[key] - dt)
    game.energy = Math.min(100, game.energy + dt * 8.65)
    game.mateEnergy = Math.min(100, game.mateEnergy + dt * 8.65)
    if (!team[r.tank].hp) r.tank = 1 - r.tank
    r.hitBeat = Math.max(0, r.hitBeat - dt)
    r.delta = dt
    if (r.stun <= 0 && r.warning < 0 && r.caught < 0) raidChase(dt)
    r.x = game.chief.x
    r.y = game.chief.y
    if (Math.abs(math.cos(r.a)) > 0.14) r.facing = math.cos(r.a) > 0.14 ? -1 : 1
    if (r.phase === 1) {
      if (
        r.clock >= r.nextGrab &&
        r.caught < 0 &&
        r.warning < 0 &&
        q.hp &&
        p.hp &&
        !r.cast &&
        !game.fuseTime &&
        dist(p, q) < 360 &&
        dist(team[r.times % 2 ? 0 : 1], game.chief) < 400 &&
        game.clear(game.chief, team[r.times % 2 ? 0 : 1], 2)
      ) {
        r.warning = r.times++ % 2 ? 0 : 1
        r.deadline = 1.18
        r.hintTime = 0
        sfx('snare')
      }
      if (r.warning >= 0 && (r.deadline -= dt) <= 0) {
        const k = r.warning,
          u = team[k]
        r.warning = -1
        if (u.hp && team[1 - k].hp) {
          r.caught = k
          r.deadline = 7
          r.rescue = 0
          r.rescuePt = null
          u.ifr = 7.1
          u.hit = 0.19
          r.extra = r.clock + 0.45
          r.tank = 1 - k
          if (k === 0) game.vx = game.vy = game.rush = 0
          else game.qu = game.qv = 0
          game.response = game.lastPlayer = game.answerIn = game.confirm = 0
          game.feeling(u, 2, 6.8)
          game.spark(u, '#ff536a', 15)
          game.shake = 4
          sfx('smash')
        } else r.nextGrab = r.clock + 4
      }
      if (r.caught >= 0) {
        const v = team[1 - r.caught],
          u = team[r.caught]
        r.deadline = Math.max(0, r.deadline - dt)
        if (!v.hp) {
          raidRelease(false)
          return
        }
        if (dist(u, v) < 77 && game.clear(u, v, 1)) r.rescue += dt
        else r.rescue = Math.max(0, r.rescue - 1.6 * dt)
        if (r.id === 1 && r.clock >= r.extra) {
          r.extra = r.clock + 0.85
          game.chief.hp = Math.min(2 * r.life, game.chief.hp + 36)
          game.effect('shard', u, '#87ff8f', 0.45, { to: game.chief })
          game.label(game.chief, '汲取', '#84ff90')
        }
        if (r.rescue >= r.aid) raidRelease(true)
        else if (r.deadline <= 0) raidRelease(false)
      }
    }
    if (r.phase === 0 && r.seal && (r.timeLeft -= dt) <= 0) {
      r.seal = false
      r.fail++
      raidMsg('背甲超载 · 暴露核心')
      for (const u of team) game.hurt(u, 14)
    }
    if (r.phase === 2 && r.seal) {
      const ok = raidChecks()
      r.hold = ok[0] && ok[1] ? r.hold + dt : Math.max(0, r.hold - dt * 0.75)
      r.timeLeft -= dt
      if (r.hold >= 1.05) {
        crackArmor(['熔炉已关闭', '寄生花断开', '过载已反弹'][r.id], 3.25)
        game.energy = game.mateEnergy = 100
      } else if (r.timeLeft <= 0) {
        r.seal = false
        r.fail++
        r.auto = -1
        raidMsg('超载爆炸 · 护盾碎裂')
        for (const u of team) game.hurt(u, 25)
        game.effect('ring', r, red, 0.64, { radius: 310 })
        sfx('boom')
        game.shake = 6
      }
    }
    if (
      r.clock >= r.nextFire &&
      r.stun <= 0 &&
      r.warning < 0 &&
      r.caught < 0 &&
      dist(game.chief, team[r.tank]) < 272 &&
      game.clear(game.chief, team[r.tank], 3)
    ) {
      game.raidFire(r.phase)
      r.nextFire = r.clock + Math.max(4, r.cast + 1.45)
    }
    game.raidHazardsStep(dt)
  }
  function raidChecks() {
    const r = game.raid,
      b = r.core
    if (r.id === 0) return [dist(p, r.pos[0]) <= 48 && !!p.hp, dist(q, r.pos[1]) <= 48 && !!q.hp]
    if (r.id === 2) return [dist(p, b) <= 68 && !!p.hp, dist(q, b) <= 68 && !!q.hp]
    const vx = q.x - p.x,
      vy = q.y - p.y,
      a = clamp(((b.x - p.x) * vx + (b.y - p.y) * vy) / (vx * vx + vy * vy || 1), 0, 1)
    const ok =
      dist(p, b) < 190 &&
      dist(q, b) < 190 &&
      dist(p, b) > 19 &&
      dist(q, b) > 19 &&
      a > 0.08 &&
      a < 0.92 &&
      math.hypot(p.x + a * vx - b.x, p.y + a * vy - b.y) < 31
    return [ok && !!p.hp, ok && !!q.hp]
  }

  Object.assign(game, {
    locked,
    bearing,
    radPt,
    raidOpen,
    raidBegin,
    raidTake,
    raidCut,
    raidSkip,
    isRear,
    raidHarm,
    raidAfter,
    raidAction,
    raidPilot,
    raidBuddy,
    keepRaid,
    raidProgress,
    raidChecks
  })
}
