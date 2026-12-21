'use strict'

const { gunStyle, weapons } = require('./catalog')

// 队友武器和交叉火力。
module.exports = function installCrossfire(game) {
  const {
    math,
    duo,
    p,
    q,
    dist,
    enemies,
    mods,
    R,
    sfx,
    at,
    gold,
    cyan,
    orange,
    TAU,
    team,
    c,
    clamp,
    pi,
    white
  } = game
  const joint = [],
    tags = [],
    tints = ['#4defff', '#ff7015', '#fa60dc', '#ffcf38', '#a4f249', '#69cfff']
  let shareAt = 0
  let qSeq = 0
  let qGun = -1
  let qLast
  function jointFx(k, b, life, more) {
    joint.push({ x: b.x, y: b.y, k, t: 0, life, next: 0, count: 0, ...more })
  }
  function crossHit(e, who) {
    if (
      !duo ||
      !p.hp ||
      !q.hp ||
      !e ||
      e.hp <= 0 ||
      (who !== 0 && who !== 1) ||
      game.elapsed < shareAt - 0.6
    )
      return
    const prev = tags.find(
      (a) => a.who !== who && game.elapsed - a.t <= 1.35 && (a.e === e || dist(e, a) < 135)
    )
    if (prev && game.elapsed >= shareAt) {
      shareAt = game.elapsed + 2.1
      tags.length = 0
      const k = gunStyle(game.gun, game.teamGun)
      if (k >= 6) {
        game.mixShot(k, e)
        game.unionGain('枪械', e)
        return
      }
      jointFx(k, e, [0.62, 1.85, 0.81, 1.15, 1.98, 0.65][k], { target: e })
      game.effect('ring', e, tints[k], 0.4, { radius: 85 })
      game.unionGain('枪械', e)
      return
    }
    const old = tags.findIndex((v) => v.e === e && v.who === who)
    if (old >= 0) tags.splice(old, 1)
    tags.unshift({ x: e.x, y: e.y, t: game.elapsed, e, who })
    if (tags.length > 32) tags.pop()
  }
  function qShoot() {
    if (!duo || !q.hp) return
    const id = game.teamGun,
      [, , , atk, rate, range, col] = weapons[id]
    if (id !== qGun) {
      qGun = id
      qSeq = 0
      q.cd = 0.05
    }
    if (q.cd > 0.12) return
    const pool = enemies.filter((b) => b.hp > 0 && b.alpha > 0.45 && dist(q, b) < range && game.clear(q, b))
    const near = p.pose.focus?.hp > 0 ? p.pose.focus : tags.find((t) => !t.who)
    let e,
      cost = Infinity
    for (const b of pool) {
      const s =
        dist(q, b) -
        (b === game.chief ? 210 : b.elite ? 152 : 0) -
        (b === near ? 116 : near && dist(near, b) < 131 ? 73 : 0) -
        (q.pose.focus === b ? 29 : 0)
      if (s < cost) {
        cost = s
        e = b
      }
    }
    if (!e || !game.lineUp(q, e)) return
    if (q.cd < -0.36 || (id === 10 && qLast !== e)) qSeq = 0
    qLast = e
    const seq = ++qSeq,
      a = math.atan2(e.y - q.y, e.x - q.x),
      x = math.cos(a),
      y = math.sin(a),
      from = game.fireToward(q, e, a)
    q.face = x < 0 ? -1 : 1
    q.cd =
      Math.max(-0.015, q.cd) +
      1 /
        (game.hasRelic(1) ? 1.2 : 1) /
        (id === 2 ? Math.min(20, rate + 0.8 * seq) : rate) /
        (mods['amplify' + game.teamGun] ? 1.45 : 1)
    const crit = R() < 0.08,
      boost = Math.min(1, seq / 8)
    const hit = (b, r = 1, src = from) =>
      game.damage(
        b,
        Math.max(
          1,
          Math.round(
            atk *
              0.79 *
              (q.n === 1 && dist(q, b) < 120 ? 1.25 : 1) *
              r *
              (crit ? 2 : 1) *
              (id === 4 ? 1 : game.armor(b, src))
          )
        ),
        1,
        col,
        id,
        crit,
        src
      )
    const cast = (b, fn, o) =>
      game.launch(from, b, id, fn, {
        asc: !!mods['amplify' + game.teamGun],
        ally: id <= 3,
        boost,
        split: id === 10,
        ...o
      })
    sfx('gun' + id)
    game.ejectShell(from, id, a)
    if (id === 1 || id === 4 || id === 7) {
      for (let i = id === 1 ? -3 : 0; i <= (id === 1 ? 3 : 0); i++) {
        const u = math.cos(a + i * 0.16),
          v = math.sin(a + i * 0.16)
        let d = 0
        while (d + 8 <= range && !game.blocked(q.x + (d + 8) * u, q.y + (d + 8) * v, 1)) d += 8
        cast(at(q.x + u * d, q.y + v * d))
      }
      for (const b of pool) {
        const u = b.x - q.x,
          v = b.y - q.y,
          d = u * x + v * y
        if (
          b !== e &&
          (d < 0 ||
            Math.abs(u * y - v * x) > (id === 4 ? b.size * 0.46 : 17 + d * (id === 1 ? 0.52 : 0.26)))
        )
          continue
        cast(
          b,
          () => {
            hit(b, id === 1 && dist(b, from) < 66 ? 2 : 1)
            if (id === 1 && b !== game.chief && b.hp > 0) game.push(b, from, 16)
            if (id === 7) b.qBurn = game.elapsed + 1.3
          },
          { hidden: true }
        )
      }
    } else if (id === 5)
      cast(e, (pt) => {
        game.burstCloud(pt)
        game.eachIn(pt, 84, (b) => {
          hit(b)
          if (b !== game.chief && b.hp > 0) game.push(b, pt, 13)
        })
      })
    else if (id === 6) {
      const used = new Set()
      let to = e,
        src = from
      for (let i = 0; to && i < 5; i++) {
        const b = to,
          f = src
        used.add(b)
        game.launch(f, b, id, () => hit(b, math.pow(0.84, i), f), { jump: i, delay: 0.026 * i })
        src = at(b.x, b.y)
        to = game.aim(
          b,
          enemies.filter((z) => !used.has(z) && dist(z, b) < 123 && game.clear(b, z))
        )
      }
    } else if (id === 11) jointFx(11, from, 1.26, { ang: a, hit, hits: new Set() })
    else {
      cast(e, (pt) => {
        hit(e, id === 10 ? 1 + boost : 1)
        if (id === 9) jointFx(9, pt, 2)
        if (id === 8) {
          game.effect('ring', pt, col, 0.23, { radius: 56 })
          game.eachIn(pt, 56, (b) => {
            if (b !== e) hit(b, 0.56)
            b.chill = game.elapsed + 1.5
            b.cold = (b.cold || 0) + 1
            if (b.cold % 3 === 0 && !(b.frost > game.elapsed + 1.4)) game.ice(b, 1.4)
          })
        }
      })
      if ((id === 0 && seq % 3 === 0) || (id === 3 && q.pose.gait > 0.19)) {
        const b =
          game.aim(
            q,
            pool.filter((v) => v !== e)
          ) || e
        cast(b, () => hit(b, 0.72), { bend: 21, delay: 0.025 })
        if (id === 0) cast(e, () => hit(e, 0.72), { bend: -21, delay: 0.04 })
      }
    }
  }
  function jointRay(o, u, snipe, a) {
    if (!u.hp) return
    const g = math.atan2(o.y - u.y, o.x - u.x) + a,
      x = math.cos(g),
      y = math.sin(g)
    const f = dist(u, o) < 42 ? at(u.x, u.y) : game.barrel(u, g),
      l = dist(f, o) + 78
    game.launch(f, at(f.x + l * x, f.y + l * y), snipe ? 4 : 2, null, { ally: u === q })
    for (const b of enemies) {
      const dx = b.x - f.x,
        dy = b.y - f.y,
        d = dx * x + dy * y
      if (
        b.hp > 0 &&
        ((snipe && b === o.target) || (d > 0 && d < l && Math.abs(dx * y - dy * x) < b.size * 0.36 + 6)) &&
        game.clear(f, b)
      )
        game.damage(b, snipe ? 23 : 8, u.team, snipe ? gold : cyan, undefined, snipe, f)
    }
  }
  function crossStep(dt) {
    if (!duo) return
    while (tags.length && game.elapsed - tags[tags.length - 1].t > 1.35) tags.pop()
    for (const b of enemies)
      if (b.qBurn > game.elapsed && b.hp > 0 && !(b.nextBurn > game.elapsed)) {
        b.nextBurn = game.elapsed + 0.35
        game.damage(b, 5, 1, orange)
      }
    for (let j = joint.length - 1; j >= 0; j--) {
      const o = joint[j],
        { k } = o,
        t = (o.t += dt)
      if (t > o.life) {
        joint.splice(j, 1)
        continue
      }
      if (k === 11) {
        if (t > 0.39) {
          if (!o.returning) {
            o.returning = true
            o.hits.clear()
          }
          if (dist(o, q) < 27) {
            joint.splice(j, 1)
            continue
          }
          o.ang = math.atan2(q.y - o.y, q.x - o.x)
        }
        const l = dt * (o.returning ? 740 : 656),
          n = Math.ceil(l / 11)
        for (let i = 0; i < n; i++) {
          o.x += (math.cos(o.ang) * l) / n
          o.y += (math.sin(o.ang) * l) / n
          game.eachIn(o, 32, (b) => {
            if (o.hits.has(b)) return
            o.hits.add(b)
            o.hit(b, 1, o)
          })
        }
        continue
      }
      if (k === 2) {
        if (o.target.hp <= 0) {
          o.target =
            enemies
              .filter((b) => b.hp > 0 && dist(o, b) < 194)
              .sort((a, b) => b.hp - a.hp || a.spawnId - b.spawnId)[0] || o.target
        }
        if (o.target.hp > 0) {
          o.x = o.target.x
          o.y = o.target.y
        }
      }
      if (t < o.next) continue
      const i = o.count++
      o.next += [1, 0.4, 0.29, 0.34, 0.45, 0.14, 0, 0, 0, 0.35][k]
      if (k === 0) {
        for (let j = 0; j < 6; j++) game.effect('iceShard', o, cyan, 0.29, { ang: (TAU * j) / 6 })
        game.eachIn(o, 76, (b) => {
          if (!(b.frost > game.elapsed + 1.15)) game.ice(b, 1.15)
        })
        let a = o
        const used = new Set()
        for (let m = 0; m < 6; m++) {
          const b = game.aim(
            a,
            enemies.filter((b) => !used.has(b) && dist(b, a) < 144)
          )
          if (!b) break
          used.add(b)
          const f = m ? at(a.x, a.y) : at(a.x + 28, a.y - 102)
          game.launch(f, b, 6, () => game.damage(b, 18, 1, cyan, undefined, false, f), {
            delay: m * 0.052,
            jump: m
          })
          a = b
        }
      } else if (k === 2) jointRay(o, i % 2 ? p : q, true, 0)
      else if (k === 3) {
        if (i === 0 || i === 2)
          for (let h = 0; h < 9; h++) {
            const a = (h * TAU) / 9 + i * 0.19
            game.launch(o, at(o.x + math.cos(a) * 124, o.y + math.sin(a) * 124), 1, null, { life: 0.15 })
          }
        game.eachIn(o, i % 2 ? 69 : 124, (b) => game.damage(b, 12, 1, gold, undefined, false, o))
      } else if (k === 5) {
        const a = (i - 2) * 0.104
        jointRay(o, p, false, a)
        jointRay(o, q, false, -a)
      } else {
        let fed = false
        game.eachIn(o, k === 9 ? 54 : 95, (b) => {
          fed = true
          game.damage(
            b,
            k === 1 ? 12 : k === 9 ? 6 : 8,
            1,
            k === 1 ? orange : '#9cee4f',
            k === 9 ? 9 : undefined,
            false,
            o
          )
        })
        if (k === 4 && fed)
          for (const u of team)
            if (u.hp && u.hp < 100) {
              game.restore(u, 2)
              game.effect('shard', o, '#92ff63', 0.38, { to: u })
            }
      }
    }
  }
  function crossDraw() {
    if (!duo) return
    c.save()
    c.lineCap = c.lineJoin = 'round'
    for (const b of enemies)
      if (b.qBurn > game.elapsed && b.hp > 0 && !(b.burn > game.elapsed))
        game.sprite(13, b.x, b.y - b.size * 0.45, 18)
    for (const { e, t, who } of tags.slice(0, 4))
      if (e.hp > 0) {
        c.save()
        c.translate(e.x, e.y)
        c.globalAlpha = clamp((1.35 + t - game.elapsed) * 2, 0, 1)
        c.rotate(who ? 0 : pi)
        const r = e.size * 0.49
        c.beginPath()
        c.arc(0, 0, r, -0.73, 0.73)
        game.stroke(game.ink, 4.6)
        game.stroke(who ? cyan : gold, 2.3)
        game.crestPath([r - 5, 0, r + 3, -5, r + 3, 5], who ? cyan : gold, game.ink, 1.25)
        c.restore()
      }
    for (const o of joint) {
      const { k, x, y, t, life } = o
      if (k === 11) {
        game.spinBlade(o)
        continue
      }
      c.save()
      c.translate(x, y)
      c.globalAlpha = clamp((life - t) * 5, 0, 1)
      if (k === 1 || k === 4 || k === 9) {
        const r = k === 9 ? 54 : 95,
          col = k === 1 ? orange : '#94f342'
        game.bead(0, 0, r, r, col + '22', col + 'a6')
        for (let j = 0; j < (k === 9 ? 6 : 12); j++) {
          const a = t * 2 + j * 2.4,
            d = r * (k === 1 ? 0.9 : 0.7 + 0.22 * math.sin(5 * t + j))
          const u = math.cos(a) * d,
            v = math.sin(a) * d
          if (k === 1) game.sprite(13, u, v, 22 + 5 * math.cos(9 * t + j))
          else {
            game.bead(u, v, 6, 6, col + '91', '#4678179a')
            if (k === 4 && j % 3 === 0) {
              game.stitch(u - 5, v, u + 5, v, 3, white, null)
              game.stitch(u, v - 5, u, v + 5, 3, white, null)
            } else game.bead(u - 2, v - 2, 2, 2, white)
          }
        }
      } else if (k === 2) {
        c.rotate(t * 5)
        for (let i = 0; i < 4; i++) {
          c.rotate(pi / 2)
          c.beginPath()
          c.arc(0, 0, 29, -0.47, 0.47)
          game.stroke('#8d1b61', 5)
          game.stroke('#ff7fed', 2.5)
          game.stitch(17, 0, 35, 0, 2, white, '#a7246a', 1.5)
        }
      } else if (k === 3) {
        for (let h = 0; h < 3; h++) {
          const a = t * 7 + (h * TAU) / 3
          game.spinBlade(at(53 * math.cos(a), 53 * math.sin(a)))
        }
      } else {
        c.rotate(t * 3)
        for (let h = 0; h < 6; h++) {
          c.rotate(TAU / 6)
          game.glint(52, 0, 8, h % 2 || !k ? cyan : gold, 5)
          game.glint(52, 0, 4, white)
        }
      }
      if (k !== 9 && t < 0.42) {
        c.rotate(1 - t * 3)
        for (const d of [-1, 1]) {
          c.beginPath()
          c.arc(0, 0, 15 + t * 108, 0, 2.55)
          game.stroke(game.ink + 'ad', 5)
          game.stroke(d === 1 ? gold : cyan, 3)
          c.rotate(pi)
        }
      }
      c.restore()
    }
    c.restore()
  }

  Object.assign(game, { tags, crossHit, qShoot, crossStep, crossDraw })
}
