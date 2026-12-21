'use strict'

const { weapons, linked, skills } = require('./catalog')

// 武器主循环、主动技能、元素和持续伤害。
module.exports = function installCombat(game) {
  const {
    math,
    lab,
    previewEvo,
    mods,
    p,
    labGun,
    kit,
    enemies,
    dist,
    gold,
    team,
    TAU,
    at,
    R,
    hero,
    cyan,
    sfx,
    duo,
    clamp,
    c,
    white
  } = game
  game.gun = 0
  game.skill = 0
  game.burst = 0
  let lastHit = null
  game.streak = 0
  game.heat = 0
  let streakTimer = 0
  game.moving = false
  let passiveCD = 0
  const bolts = [],
    areas = [],
    orbit = [],
    blades = [],
    blue = '#35ceff',
    orange = '#ff7015',
    violet = '#a354ff'
  function isEvolved() {
    return lab ? previewEvo : !!mods['evo' + game.gun]
  }
  function equip(g = game.gun, s = game.skill, d = game.intensity) {
    if (
      !Number.isInteger(g) ||
      g < 0 ||
      g >= 12 ||
      !Number.isInteger(s) ||
      s < 0 ||
      s >= 8 ||
      !Number.isInteger(d) ||
      d < 0 ||
      d >= 3
    )
      return false
    if (g !== game.gun) {
      game.burst = 0
      lastHit = null
      p.cd = 0.08
    }
    game.gun = g
    game.skill = s
    game.intensity = d
  }
  equip(lab ? labGun : kit.gun, kit.skill, kit.density)
  function eachIn(pt, r, fn) {
    for (const e of enemies) if (e.hp > 0 && Math.abs(e.x - pt.x) < r && dist(e, pt) <= r) fn(e)
  }
  function explode(pt, r, n, col, shove = false) {
    game.effect('ring', pt, col, 0.32, { radius: r })
    game.spark(pt, col, 12)
    eachIn(pt, r, (b) => {
      game.damage(b, n, 0, col)
      if (shove && b !== game.chief) push(b, pt, 18)
    })
  }
  function push(a, b, s) {
    const d = Math.max(1, dist(a, b))
    game.travel(a, ((a.x - b.x) * s) / d, ((a.y - b.y) * s) / d)
  }
  function ice(e, t, shatter = false) {
    if (e.hp <= 0) return
    e.frost = game.elapsed + t
    e.shatter = shatter || mods.shatter
    if (e !== game.chief) {
      e.cast = null
      e.dash = null
      e.alpha = 1
      e.rest = 0.28
    }
  }
  function onKO(e) {
    game.buildKO(e)
    game.eliteDeath(e)
    streakTimer = 2
    game.streak++
    if (game.streak % 10 === 0) {
      game.heat = 3
      game.effect('ring', p, gold, 0.39, { radius: 80 })
      if (mods.life) for (const a of team) if (a.hp) game.restore(a, 8)
    }
    if (e.frost > game.elapsed && e.shatter) {
      explode(e, mods.shatter ? 92 : 72, mods.shatter ? 53 : 30, blue)
      for (let i = 0; i < 6; i++) game.effect('iceShard', e, blue, 0.28, { ang: (i * TAU) / 6 })
    }
    if (mods.echo && game.kills % 7 === 0) explode(e, 88, 44, orange, true)
  }
  function area(type, b, r, dur, col, n, linked = false) {
    const a = { type, x: b.x, y: b.y, r, dur, left: dur, col, n, linked, cd: 0 }
    areas.push(a)
    return a
  }
  function meteor(b, delay, isFire, link, amount) {
    bolts.push({
      x: b.x,
      y: b.y,
      delay,
      fire: isFire,
      from: at(p.x, p.y),
      link,
      amount,
      life: isFire ? 0.53 : 0.255
    })
  }
  function saw(x, y, ang, hit, crit = false, proc = null, eclipse = 0) {
    blades.push({ x, y, ang, hit, s: 0, hits: new Set(), crit, proc, eclipse })
  }
  function shoot(a) {
    if (a !== p) {
      game.allyFire(a)
      return
    }
    if (a.cd > 0.115 || a.hp <= 0) return
    const [, , , atk, rate, rawRange, col] = weapons[game.gun],
      range = rawRange * (mods.berserk ? 0.75 : 1)
    const candidates = enemies.filter(
      (e) => e.hp > 0 && e.alpha > 0.45 && dist(a, e) < range && game.clear(a, e)
    )
    const e = game.smoothGoal(a, candidates)
    if (!e || !game.lineUp(a, e)) return
    if (a.cd < -0.36 || (game.gun === 10 && lastHit !== e)) game.burst = 0
    game.burst++
    lastHit = e
    const ang = math.atan2(e.y - a.y, e.x - a.x),
      ox = math.cos(ang),
      oy = math.sin(ang),
      from = game.fireToward(a, e, ang),
      d = dist(a, e)
    a.face = ox < 0 ? -1 : 1
    a.cd =
      Math.max(-0.015, a.cd) +
      1 /
        (game.hasRelic(1) ? 1.2 : 1) /
        ((game.gun === 2 ? Math.min(20, rate + 0.8 * game.burst) : rate) *
          (mods.speed ? 1.5 : 1) *
          (mods.heavy ? 1.65 : 1) *
          (game.heat > 0 ? 1.25 : 1))

    const id = game.gun,
      crit = R() < (mods.crit ? 0.3 : 0.08) + (mods.berserk ? 0.55 : 0),
      seq = game.burst
    const base = Math.round(
      atk *
        (hero === 1 && d < 120 ? 1.25 : 1) *
        (mods.damage ? 1.6 : 1) *
        (mods.glass ? 2 : 1) *
        (crit ? 2 : 1) *
        (id === 10 ? 1 + Math.min(seq / 8, 1) : 1)
    )
    game.onBuildShot(e, from, id, seq, ang, base)
    const up = isEvolved(),
      cast = (f, t, g, fn, opt) => game.launch(f, t, g, fn, { asc: up, ...opt })
    const hit = (b, n = base, src = from) => {
      if (b.hp <= 0) return
      game.damage(
        b,
        Math.max(1, Math.round(n * (id === 4 ? 1 : game.armor(b, src)))),
        0,
        crit ? gold : col,
        id,
        crit,
        src
      )
    }
    const proc = (b) => {
      if (up) game.ascContact(id, b, from, ang, hit, base, seq)
      if (mods.fire) explode(b, 61, Math.max(7, Math.round(base * 0.52)), orange)
      if (mods.ice && seq % 4 === 0) eachIn(b, 62, (v) => ice(v, 1.3))
      if (mods.arc && seq % 3 === 0) {
        const t = game.aim(
          b,
          enemies.filter((v) => v !== b && dist(v, b) < 142)
        )
        if (t) {
          game.effect('arc', b, cyan, 0.21, { to: t })
          game.damage(t, 33, 0, cyan, 6, false, at(b.x, b.y))
        }
      }
    }
    const forward = (theta) => {
      const x = math.cos(theta),
        y = math.sin(theta)
      let l = 0
      while (l < range && !game.blocked(p.x + (l + 8) * x, p.y + (l + 8) * y, 2)) l += 8
      return at(p.x + x * l, p.y + y * l)
    }
    sfx('gun' + id)
    game.ejectShell(from, id, ang)
    if (up) game.ascFire(id, e, from, ang, hit, base, seq, crit, candidates, forward)
    if (id === 1 || id === 7) {
      const fire = id === 7
      if (fire) cast(from, forward(ang), id)
      else
        for (let i = -3; i <= 3; i++)
          cast(from, forward(ang + i * 0.17 + (R() - 0.5) * 0.04), id, null, { pellet: i })
      for (const b of candidates) {
        const z = dist(b, p)
        if (b !== e && z > 44 && (b.x - p.x) * ox + (b.y - p.y) * oy < z * 0.84) continue
        cast(
          from,
          b,
          id,
          () => {
            hit(b, base * (z < 90 && !fire ? 2 : 1))
            if (b === e) proc(b)
            if (fire) {
              b.burn = game.elapsed + 1.4
              b.burnFrom = from
            } else if (b !== game.chief && b.hp > 0) push(b, from, 22)
          },
          { hidden: true }
        )
      }
    } else if (id === 4) {
      const to = forward(ang)
      cast(from, to, id)
      for (const b of candidates) {
        const x = b.x - p.x,
          y = b.y - p.y
        if (
          b === e ||
          (Math.abs(x * oy - y * ox) < b.size * 0.47 &&
            x * ox + y * oy > 0 &&
            dist(p, b) < dist(p, to) + 12)
        )
          cast(
            from,
            b,
            id,
            () => {
              hit(b)
              if (b === e) proc(e)
            },
            { hidden: true }
          )
      }
    } else if (id === 5) {
      cast(from, e, id, (pt) => {
        if (!up) game.burstCloud(pt)
        eachIn(pt, 85, (v) => {
          hit(v)
          if (!up && v !== game.chief && v.hp > 0) push(v, pt, 17)
        })
        proc(pt)
      })
    } else if (id === 6) {
      const used = new Set()
      let next = e,
        prev = from
      for (let i = 0; i < 5 && next; i++) {
        const b = next,
          src = at(prev.x, prev.y)
        used.add(b)
        cast(
          src,
          b,
          id,
          () => {
            hit(b, base * math.pow(0.84, i), src)
            if (!i) proc(b)
          },
          { delay: i * 0.026, jump: i }
        )
        prev = b
        next = game.aim(
          prev,
          enemies.filter((v) => !used.has(v) && dist(v, prev) < 123 && game.clear(prev, v))
        )
      }
    } else if (id === 11) saw(from.x, from.y, ang, base, crit, proc, up ? 1 : 0)
    else {
      cast(
        from,
        e,
        id,
        (pt) => {
          hit(e)
          proc(pt)
          if (id === 9) area('pool', pt, 54, 2, col, 9).from = from
          if (id === 8) {
            game.effect('ring', pt, col, 0.2, { radius: 58 })
            for (let i = 0; i < 5; i++) game.effect('iceShard', pt, col, 0.22, { ang: (i * TAU) / 5 })
            eachIn(pt, 58, (b) => {
              if (b !== e) hit(b, base * 0.56)
              b.chill = game.elapsed + 1.5
              b.cold = (b.cold || 0) + 1
              if (b.cold % 3 === 0) ice(b, 1.4)
            })
          }
        },
        { boost: Math.min(seq / 8, 1), bend: up && id === 3 ? 20 : 0 }
      )
      if ((id === 0 && seq % 3 === 0) || (id === 3 && game.moving)) {
        const target =
          game.aim(
            p,
            candidates.filter((b) => b !== e)
          ) || e
        for (let j = 0; j < (id === 0 ? 2 : 1); j++) {
          const b = j === 0 ? target : e.hp > 0 ? e : game.aim(p, candidates) || target
          cast(from, b, id, () => hit(b, base * 0.72), {
            bend: id === 3 ? 17 : j ? -32 : 32,
            delay: 0.018 + j * 0.016
          })
        }
      }
    }
    if (mods.side && game.burst % 4 === 0) for (const side of [-1, 1]) saw(p.x, p.y, ang + side * 0.46, 24)
  }
  function lightning(n) {
    for (const u of team) if (u.hp) game.effect('ring', u, cyan, 0.48, { radius: 365 })
    eachIn(p, 360, (e) => {
      game.effect('arc', e, cyan, 0.32, { to: at(e.x + 37, e.y - 330) })
      if (e !== game.chief) {
        e.cast = null
        e.dash = null
        e.rest = 0.48
      }
      game.damage(e, e === game.chief ? Math.floor((e.max * n) / 360) : n, 0, cyan)
    })
    game.bolt = 0.48
  }
  function power() {
    if (game.locked(0) || game.status !== 'run' || game.energy < 100 || !p.hp) return false
    const amp = linked(game.gun, game.skill),
      s = skills[game.skill],
      near =
        game.aim(
          p,
          enemies.filter((e) => dist(e, p) < 293)
        ) || p
    game.casts++
    game.energy = 0
    game.feeling(p, 4, 0.95)
    game.shake = 5
    sfx('boom')
    game.effect('ring', p, s[2], 0.33, { radius: 101 })
    game.message((amp ? '联动 · ' : '释放 · ') + s[0], 1.5)
    if (game.skill === 0) {
      lightning(89)
      if (amp) area('pulse', p, 0, 2.2, cyan, 46).cd = 1
    }
    if (game.skill === 1) {
      const targets = enemies
        .filter((e) => e.hp > 0 && dist(p, e) < 350)
        .sort((a, b) => dist(a, p) - dist(b, p) || a.spawnId - b.spawnId)
      for (let i = 0; i < 9; i++) meteor(targets[i % targets.length] || p, i * 0.21, true, amp, 93)
    }
    if (game.skill === 2) {
      eachIn(p, 308, (e) => {
        ice(e, 4, amp)
        game.damage(e, 17, 0, blue)
      })
      game.effect('ring', p, blue, 0.62, { radius: 316 })
    }
    if (game.skill === 3) {
      const a = area('hole', near, 234, 4, violet, 13, amp)
      game.effect('ring', a, violet, 0.3, { radius: 230 })
    }
    if (game.skill === 4 || game.skill === 5) {
      const num = amp ? (game.skill === 4 ? 6 : 5) : 3
      for (let i = 0; i < num; i++)
        orbit.push({
          x: p.x,
          y: p.y,
          blade: game.skill === 4,
          phase: (i * TAU) / num,
          end: game.elapsed + (game.skill === 4 ? 6 : 7),
          cd: 0
        })
    }
    if (game.skill === 6)
      for (const a of team) {
        game.restore(a, 45)
        a.guard = Math.min(5, a.guard + 2)
        a.ifr = Math.max(a.ifr, amp ? 4 : 0.8)
        game.effect('ring', a, '#42f694', 0.58, { radius: 140 })
      }
    if (game.skill === 7)
      for (let i = 0; i < (amp ? 2 : 1); i++) area('beam', near, 58, 5, violet, 27).rank = i
    if (mods.rescue)
      for (const a of team) {
        if (a.hp) game.restore(a, 14)
        a.guard = Math.min(5, a.guard + 1)
      }
    game.buildCast()
    game.energy = Math.min(game.energy, 36)
    if (duo) game.noteCast(1)
    return true
  }
  function abilityStep(dt) {
    game.tickBallistics(dt)
    game.ascStep(dt)
    game.heat -= dt
    streakTimer -= dt
    if (streakTimer <= 0) game.streak = 0
    passiveCD -= dt
    if (passiveCD <= 0 && mods.bomb) {
      passiveCD = 2.2
      for (const e of enemies.filter((e) => e.hp > 0 && dist(e, p) < 300).slice(0, 3))
        meteor(e, R() * 0.5, true, false, 67)
    }
    for (let i = bolts.length - 1; i >= 0; i--) {
      const m = bolts[i]
      m.delay -= dt
      if (m.delay <= -m.life) {
        explode(m, m.fire ? 87 : 85, m.amount, orange, true)
        if (m.link) area('burn', m, 72, 3, orange, 15)
        bolts.splice(i, 1)
      }
    }
    for (let i = areas.length - 1; i >= 0; i--) {
      const a = areas[i]
      a.left -= dt
      a.cd -= dt
      if (a.type === 'beam') {
        const goals = enemies
          .filter((e) => e.hp > 0 && dist(e, p) < 335)
          .sort((u, v) => v.hp - u.hp || u.spawnId - v.spawnId)
        const to = goals[a.rank] || goals[0] || p
        a.x += (to.x - a.x) * Math.min(1, dt * 12)
        a.y += (to.y - a.y) * Math.min(1, dt * 12)
      }
      if (a.type === 'hole')
        eachIn(a, a.r, (e) => {
          if (e !== game.chief) {
            push(e, a, -Math.min(dt * 247, dist(e, a)))
            e.chill = game.elapsed + 0.35
          }
        })
      if (a.cd <= 0) {
        a.cd += a.type === 'beam' ? 0.145 : 0.32
        if (a.type === 'pulse') {
          lightning(a.n)
          a.cd = 1
        } else
          eachIn(a, a.type === 'hole' ? 109 : a.r, (e) =>
            game.damage(e, a.n, 0, a.col, a.type === 'pool' ? 9 : undefined, false, a.from || a)
          )
      }
      if (a.left <= 0) {
        if (a.linked) explode(a, 207, 140, violet, true)
        areas.splice(i, 1)
      }
    }
    for (let i = blades.length - 1; i >= 0; i--) {
      const b = blades[i]
      b.s += dt
      if (b.s > 0.39) {
        if (!b.returning) {
          b.returning = true
          b.hits.clear()
        }
        const ang = math.atan2(p.y - b.y, p.x - b.x)
        b.ang = ang
        if (dist(b, p) < 25 || b.s > 1.25) {
          blades.splice(i, 1)
          continue
        }
      }
      const dx = math.cos(b.ang),
        dy = math.sin(b.ang),
        r = dt * (b.returning ? 758 : 739 * clamp((0.41 - b.s) * 12, 0.2, 1))
      const n = Math.ceil(r / 12)
      for (let j = 0; j < n; j++) {
        b.x += (dx * r) / n
        b.y += (dy * r) / n
        eachIn(b, 33, (e) => {
          if (b.hits.has(e)) return
          b.hits.add(e)
          if (b.eclipse) game.ascMark(11, e, 17, 0.18)
          game.damage(e, b.hit, 0, gold, 11, b.crit, at(b.x - dx * 26, b.y - dy * 26))
          if (b.proc) {
            b.proc(e)
            b.proc = null
          }
        })
      }
    }
    for (let i = orbit.length - 1; i >= 0; i--) {
      const o = orbit[i]
      o.cd -= dt
      if (o.end <= game.elapsed) {
        orbit.splice(i, 1)
        continue
      }
      const a = o.phase + game.elapsed * (o.blade ? 5.7 : 2.7)
      o.x = p.x + math.cos(a) * (o.blade ? 83 : 58)
      o.y = p.y + math.sin(a) * (o.blade ? 83 : 48) - (o.blade ? 0 : 28)
      if (o.cd > 0) continue
      if (o.blade) {
        eachIn(o, 37, (e) => game.damage(e, 36, 0, gold))
        o.cd = 0.065
      } else {
        const e = game.aim(
          o,
          enemies.filter((b) => b.hp > 0 && dist(o, b) < 273 && game.clear(o, b))
        )
        if (e) {
          game.allyTrace(at(o.x, o.y), e, 3, () => game.damage(e, 18, 0, blue))
          o.cd = 0.25
        }
      }
    }
  }
  function statusFX(e) {
    if (e.burn > game.elapsed && (!e.scorch || e.scorch <= game.elapsed)) {
      e.scorch = game.elapsed + 0.33
      game.damage(e, 8, 0, orange, 7, false, e.burnFrom)
    }
  }
  function disco(a, r, col) {
    c.beginPath()
    c.arc(a.x, a.y, r, 0, TAU)
    c.fillStyle = col + '3b'
    c.fill()
    game.stroke(col, 2)
  }
  function zones() {
    for (const a of areas) {
      if (a.type === 'pulse') continue
      const x = a.x,
        y = a.y
      if (a.type === 'hole') {
        const r = Math.min(1, a.left * 3) * 92
        game.glow(x, y, r + 44, '#520897ed')
        c.save()
        c.translate(x, y)
        c.rotate(-game.elapsed * 4.3)
        game.sprite(58, 0, 0, r * 1.9)
        for (let i = 0; i < 3; i++) {
          c.rotate(TAU / 3)
          c.beginPath()
          c.arc(0, 0, r * 1.04 + math.sin(5 * game.elapsed) * 10, 0.3, 1.85)
          game.stroke('#cb9eff', 5)
          game.stroke(white, 1.5)
        }
        c.restore()
      } else {
        disco(a, a.r, a.col)
        if (a.type === 'beam') {
          game.glow(x, y, 74, '#bb3affcc')
          continue
        }
        for (let k = 0; k < 13; k++) {
          const b = game.elapsed * 2 + k * 3.73,
            u = x + math.cos(b) * (10 + k * 3),
            v = y + math.sin(b) * (10 + k * 3)
          if (a.type === 'burn') game.sprite(13, u, v, 22)
          else {
            c.beginPath()
            c.arc(u, v, 3 + (k % 5), 0, TAU)
            c.fillStyle = '#92e529'
            c.fill()
            game.stroke('#427904', 1)
          }
        }
      }
    }
  }
  function showPowers() {
    game.drawBallistics()
    game.ascDraw()
    for (const b of bolts)
      if (b.delay <= 0) {
        const k = -b.delay / b.life,
          x = b.x,
          y = b.y
        if (b.fire) {
          disco(b, 80 * k, orange)
          game.sprite(56, x + 145 * (1 - k), y - 354 * (1 - k), 69)
        } else {
          const a = at(b.from.x + (x - b.from.x) * k, b.from.y + (y - b.from.y) * k - 178 * k * (1 - k))
          disco(a, 11, orange)
          game.glow(a.x, a.y, 21, '#ff911ffc')
        }
      }
    for (const o of orbit)
      if (o.blade) game.spinBlade(o)
      else game.sprite(11, o.x, o.y, 40)
    for (const b of blades) game.spinBlade(b)
    for (const a of areas)
      if (a.type === 'beam') {
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(a.x + 100, a.y - 825)
        game.stroke('#9731f866', 40)
        game.stroke('#a730ff', 18)
        game.stroke('#fef8ff', 8)
        sparkAt(a)
      }
  }
  function sparkAt(a) {
    for (let i = 0; i < 7; i++) {
      const t = game.elapsed * 4 + (i * TAU) / 7,
        d = 20 + i * 4
      game.rect(a.x + math.cos(t) * d, a.y + math.sin(t) * d - 7, 4, 4, white)
    }
  }
  function showStatus(e) {
    if (e.frost > game.elapsed) {
      disco(e, e.size * 0.55, blue)
      game.sprite(57, e.x, e.y - e.size * 0.47, 21)
    } else if (e.burn > game.elapsed) game.sprite(13, e.x, e.y - e.size * 0.46, 20)
    else if (e.chill > game.elapsed) game.sprite(57, e.x, e.y - e.size * 0.46, 14)
  }
  function shotFX(f) {
    if (f.k === 'iceShard') {
      const r = f.age * 246
      c.save()
      c.translate(f.x + math.cos(f.ang) * r, f.y + math.sin(f.ang) * r)
      c.rotate(f.ang)
      c.beginPath()
      c.moveTo(11, 0)
      c.lineTo(-3, 4)
      c.lineTo(-7, 0)
      c.lineTo(-3, -4)
      c.closePath()
      c.fillStyle = white
      c.fill()
      game.stroke('#00b9ff', 2)
      c.restore()
    }
  }

  Object.assign(game, {
    blades,
    blue,
    orange,
    violet,
    isEvolved,
    equip,
    eachIn,
    explode,
    push,
    ice,
    onKO,
    saw,
    shoot,
    power,
    abilityStep,
    statusFX,
    disco,
    zones,
    showPowers,
    showStatus,
    shotFX
  })
}
