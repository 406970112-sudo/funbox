'use strict'

// 特殊武器组合攻击。
module.exports = function installDuetShots(game) {
  const { math, cyan, TAU, at, q, p, orange, gold, team, dist, enemies, clamp, c, white } = game
  const volley = []
  function mixShot(k, e) {
    const o = {
      x: e.x,
      y: e.y,
      k,
      d: [0.82, 1.68, 1, 1.2, 1.15, 1.5][k - 6],
      t: 0,
      next: 0,
      n: 0,
      eyes: [],
      links: []
    }
    if (k === 6) {
      game.eachIn(o, 100, (b) => {
        if (!(b.frost > game.elapsed + 0.55)) game.ice(b, 0.56)
      })
      for (let i = 0; i < 8; i++) game.effect('iceShard', o, cyan, 0.32, { ang: (TAU * i) / 8 })
    }
    if (k === 7) {
      let a = o
      const used = new Set()
      for (let i = 0; i < 5; i++) {
        const b = game.bondAim(a, 171, false, used)
        if (!b) break
        used.add(b)
        const u = at(b.x, b.y)
        o.links.push([a, u])
        a = u
      }
      if (!o.links.length) o.links.push([at(q.x, q.y), at(o.x, o.y)])
    }
    if (k === 8) o.angles = [p, q].map((u) => math.atan2(e.y - u.y, e.x - u.x))
    if (k === 10) o.prey = game.bondAim(o, 198, true) || e
    volley.push(o)
  }
  function mixStep(dt) {
    for (let j = volley.length - 1; j >= 0; j--) {
      const o = volley[j],
        k = o.k
      o.t += dt
      if (o.t >= o.d) {
        volley.splice(j, 1)
        continue
      }
      const v = o.t / o.d
      if (k === 6) {
        if (o.n || o.t < 0.43) continue
        o.n = 1
        game.effect('ring', o, orange, 0.36, { radius: 115 })
        game.spark(o, gold, 14)
        game.eachIn(o, 115, (e) => {
          if (!e.elite && e !== game.chief) game.push(e, o, 21)
          game.damage(e, 52, 1, orange, undefined, true, o)
        })
        continue
      }
      if (k === 9) {
        if (o.n || o.t < 0.47) continue
        o.n = 1
        game.effect('ring', o, gold, 0.4, { radius: 96 })
        game.eachIn(o, 88, (e) => game.damage(e, 36, 1, gold))
        for (let i = 0; i < 6; i++) game.saw(o.x, o.y, (i * TAU) / 6, 22)
        continue
      }
      if (k === 10) {
        if (o.prey.hp <= 0) o.prey = game.bondAim(o, 208, true) || o.prey
        o.x = o.prey.x
        o.y = o.prey.y
      }
      if (o.t < o.next) continue
      o.next += k === 7 ? 0.29 : k === 10 ? 0.38 : 0.11
      const n = o.n++
      if (k === 7) {
        for (const [from, u] of o.links) {
          if (n === 0) game.effect('arc', u, '#b6ff53', 0.38, { to: from })
          game.eachIn(u, 50, (e) => {
            e.chill = game.elapsed + 0.52
            game.damage(e, 8, n % 2, '#91f735')
          })
        }
      } else if (k === 10 && o.prey.hp > 0) {
        const u = n % 2 ? q : p
        game.launch(u, o.prey, 4, () => game.damage(o.prey, 42, n % 2, '#a0ff64', undefined, true, u))
        for (const a of team)
          if (a.hp) {
            game.restore(a, 3)
            game.effect('shard', o, '#88ff9a', 0.5, { to: a })
          }
      } else if (k === 8 || k === 11) {
        for (let i = 0; i < (k === 8 ? 2 : 1); i++) {
          const a = i ? q : p,
            ang =
              k === 11 ? math.atan2(q.y - p.y, q.x - p.x) : o.angles[i] + (i ? -1 : 1) * (v - 0.5) * 1.37
          const l = k === 11 ? dist(p, q) : 280,
            x = math.cos(ang),
            y = math.sin(ang)
          o.eyes[i] = [at(a.x, a.y), at(a.x + x * l, a.y + y * l)]
          for (const b of enemies)
            if (b.hp > 0) {
              const dx = b.x - a.x,
                dy = b.y - a.y,
                d = clamp(dx * x + dy * y, 0, l),
                r = at(a.x + d * x, a.y + d * y),
                f = dist(r, b)
              if (k === 11 && f < 135 && f > 4 && b !== game.chief && !b.elite)
                game.travel(b, (r.x - b.x) * 0.2, (r.y - b.y) * 0.2)
              if (f <= 35) {
                if (k === 8) b.qBurn = game.elapsed + 1.25
                game.damage(b, k === 8 ? 19 : 14, i, k === 8 ? orange : cyan)
              }
            }
        }
      }
    }
  }
  function mixDraw() {
    for (const o of volley) {
      const k = o.k,
        t = o.t
      c.save()
      c.globalAlpha = clamp(5 * (o.d - t), 0, 1)
      if (k === 7) {
        for (const [, u] of o.links) {
          game.bead(u.x, u.y, 49, 37, '#35bb4267', '#adfd68')
          for (let i = 0; i < 4; i++)
            game.bead(
              u.x + 32 * math.cos(3 * t + i * 2),
              u.y + 26 * math.sin(3 * t + i * 2),
              5,
              5,
              '#a9fa28',
              '#408701'
            )
        }
      } else if (k === 8 || k === 11) {
        for (const [a, b] of o.eyes) {
          const h = k === 8 ? '#ff6439' : '#462cfa'
          c.beginPath()
          c.moveTo(a.x, a.y)
          c.lineTo(b.x, b.y)
          game.stroke(h + '6e', 21 + 6 * math.cos(t * 39))
          game.stroke(h, 11)
          game.stroke(k === 8 ? '#ffe564' : '#00edff', 6)
          game.stroke(white, 2)
          if (k === 11)
            for (const side of [-1, 1])
              for (let i = 0; i < 3; i++) {
                const u = 0.2 + 0.3 * i,
                  x = a.x + (b.x - a.x) * u,
                  y = a.y + (b.y - a.y) * u
                c.save()
                c.translate(x, y)
                c.rotate(math.atan2(b.y - a.y, b.x - a.x))
                const m = side * (68 - ((t * 134) % 60))
                c.beginPath()
                c.moveTo(-7, m)
                c.lineTo(0, m - side * 7)
                c.lineTo(7, m)
                game.stroke('#12296e', 5)
                game.stroke('#65ffff', 2.7)
                c.restore()
              }
        }
      } else {
        c.translate(o.x, o.y)
        if (k === 9 && !o.n) {
          game.sprite(123, 0, -18 * (1 - t / 0.47), 51)
          game.bead(0, 0, 60, 42, '#ff8b1e42', orange)
        }
        if (k === 6 && o.n) game.sprite(13, 0, -12, 68)
        c.rotate(t * (k === 10 ? -7 : 6))
        for (let j = 0; j < 6; j++) {
          c.rotate(TAU / 6)
          const r = k === 10 ? 31 : k === 9 ? 50 : 63
          c.beginPath()
          c.arc(0, 0, r, 0, 0.72)
          game.stroke(game.ink, 5)
          game.stroke(k === 10 ? '#b4ff21' : j % 2 ? cyan : orange, 3)
          if (k === 6 && !o.n) game.glint(r, 0, 7, j % 2 ? cyan : gold)
        }
      }
      c.restore()
    }
  }

  Object.assign(game, { mixShot, mixStep, mixDraw })
}
