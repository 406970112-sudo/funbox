'use strict'

const { ellipsePath } = require('./canvas')

// 十二把进化武器的专属攻击与命中特效。
module.exports = function installEvolution(game) {
  const { math, enemies, dist, at, TAU, white, c, violet, gold, cyan, clamp } = game
  const nova = [],
    aura = [
      '#ffb30a',
      '#ff4725',
      '#ffd41a',
      '#25edff',
      '#ff6aa4',
      '#aa67ff',
      '#3a9eff',
      '#ff4e19',
      '#7befff',
      '#93f518',
      '#ff60db',
      '#ac5dff'
    ]
  function ascMark(g, b, r, s = 0.23, fn = null, delay = 0) {
    const v = { g, x: b.x, y: b.y, r, s, t: -delay, fn }
    if (nova.length < 64 || fn) nova.push(v)
  }
  function ascFire(id, e, from, ang, hit, base, seq, crit, list, forward) {
    if (id === 11)
      for (const k of [-1, 1])
        game.saw(from.x, from.y, ang + k * 0.33, Math.ceil(base * 0.6), crit, null, 2)
    if (id === 0 || (id === 2 && seq % 5 === 1) || id === 3) {
      const n = id === 2 ? 3 : id === 0 ? 2 : 1
      for (let i = 0; i < n; i++) {
        const b = list[(i + 1) % list.length] || e,
          k = i % 2 ? 1 : -1
        game.launch(
          from,
          b,
          id,
          (pt) => {
            const victim =
              b.hp > 0
                ? b
                : game.aim(
                    pt,
                    enemies.filter((v) => dist(v, pt) < 65)
                  )
            if (victim) hit(victim, base * (id === 2 ? 1.31 : id === 0 ? 0.48 : 0.83))
            ascMark(id, pt, 12, 0.132)
          },
          {
            asc: true,
            pet: true,
            bend: k * (id === 3 ? 22 : 35 + 10 * i),
            delay: i * 0.018,
            life: id === 2 ? 0.24 : id === 0 ? 0.16 : 0.085
          }
        )
      }
    }
    if (id === 4) {
      const end = forward(ang)
      for (let i = 1; i <= 4; i++) {
        const k = i * 0.24
        ascMark(
          4,
          at(game.mix(from.x, end.x, k), game.mix(from.y, end.y, k)),
          44,
          0.23,
          (o, t, last) => {
            if (t) game.eachIn(o, 44, (v) => hit(v, base * 0.33))
          },
          0.07 * i
        )
      }
    }
    if (id === 8) {
      for (const k of [-2, -1, 1, 2]) {
        const tip = forward(ang + k * 0.22)
        game.launch(from, tip, 8, null, { asc: true, shard: k })
        const x = tip.x - from.x,
          y = tip.y - from.y,
          r = math.hypot(x, y) || 1
        for (const b of list) {
          const u = b.x - from.x,
            v = b.y - from.y
          if (b !== e && u * x + v * y > 0 && Math.abs(u * y - v * x) < r * 20)
            game.launch(
              from,
              b,
              8,
              () => {
                hit(b, base * 0.54)
                if (!(b.frost > game.elapsed + 1.2)) game.ice(b, 1.2)
              },
              { hidden: true }
            )
        }
      }
      game.launch(
        from,
        e,
        id,
        () => {
          if (!(e.frost > game.elapsed + 0.45)) game.ice(e, 0.45)
        },
        { hidden: true }
      )
    }
  }
  function ascContact(id, b, from, ang, hit, base, seq) {
    const splash = (pt, r, k) => game.eachIn(pt, r, (v) => hit(v, k * base, pt))
    if (id === 5) {
      ascMark(5, b, 99, 0.54, (o, start, last, dt) => {
        game.eachIn(o, 119, (v) => {
          if (v !== game.chief) game.push(v, o, -Math.min(dt * 167, dist(o, v)))
        })
        if (last) {
          splash(o, 104, 0.78)
          ascMark(5, o, 88, 0.18)
        }
      })
    } else if (id === 1) {
      ascMark(id, b, 72, 0.25)
      splash(b, 72, 0.93)
    } else if (id === 6) {
      ascMark(
        6,
        b,
        55,
        0.22,
        (o, start) => {
          if (start) splash(o, 55, 0.82)
        },
        0.105
      )
    } else if (id === 7) {
      if (seq % 4 === 1)
        ascMark(7, b, 45, 0.82, (o, start, last, dt) => {
          o.cd = (o.cd || 0) - dt
          if (o.cd <= 0) {
            splash(o, 45, 0.46)
            o.cd = 0.24
          }
        })
    } else if (id === 9 || id === 10) {
      const near = enemies.filter((v) => v !== b && v.hp > 0 && dist(v, b) < 150)
      for (let k = 0; k < (id === 9 ? 3 : 2); k++) {
        const a = ang + (id === 9 ? (k * TAU) / 3 : k ? 0.85 : -0.85),
          r = id === 9 ? 48 : 98
        const to = near[k] || at(b.x + math.cos(a) * r, b.y + math.sin(a) * r)
        game.launch(
          b,
          to,
          id,
          (pt) => {
            if (id === 9) {
              splash(pt, 53, 0.63)
              ascMark(9, pt, 35)
            } else {
              if (to.hp > 0) hit(to, base * 0.58, b)
              ascMark(10, pt, 12, 0.15)
            }
          },
          { asc: true, split: k + 1, bend: id === 9 ? 13 : 0, life: id === 9 ? 0.163 : 0 }
        )
      }
    } else if (id !== 11 && (id !== 2 || seq % 3 === 1)) ascMark(id, b, id === 8 ? 31 : 17, 0.16)
  }
  function ascStep(dt) {
    for (let i = nova.length - 1; i >= 0; i--) {
      const o = nova[i]
      o.t += dt
      if (o.t < 0) continue
      if (o.fn) o.fn(o, o.t < dt, o.t >= o.s, dt)
      if (o.t >= o.s) nova.splice(i, 1)
    }
  }
  function novaLine(x, y, X, Y, w, col, inner = white) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(X, Y)
    game.stroke(col, w)
    if (inner) game.stroke(inner, w * 0.38)
  }
  function halo(x, y, r, col, w = 2, h = r) {
    c.beginPath()
    ellipsePath(c, x, y, r, h, 0, 0, TAU)
    game.stroke(col, w)
  }
  function ascMuzzle(id, age) {
    const t = age / [0.14, 0.16, 0.084, 0.087, 0.24, 0.22, 0.16, 0.13, 0.15, 0.16, 0.11, 0.19][id]
    if (!(t >= 0 && t < 1)) return
    const col = aura[id],
      a = 1 - t
    c.save()
    c.globalAlpha *= Math.min(1, a * 1.8)
    c.lineCap = c.lineJoin = 'round'
    game.bead(5, 0, 21, 14, col + '4d')
    halo(4 + 14 * t, 0, 4, id === 2 ? '#382a25' : col, 4, 7 + 12 * t)
    halo(4 + 14 * t, 0, 4, white, 1, 7 + 12 * t)
    if (id === 0 || id === 3 || id === 8) {
      for (const k of [-1, 1])
        game.crestPath(
          [0, k * 2, 3, k * 13, 20, k * 18, 12, k * 10, 19, k * 8],
          k < 0 && id === 3 ? '#bb6eff' : col,
          white,
          1.5
        )
    }
    if (id === 4 || id === 10 || id === 11 || id === 5) {
      c.translate(6, 0)
      c.rotate(t * game.pi)
      game.glint(0, 0, 17, col, id === 10 ? 3 : 6)
      game.glint(0, 0, 10, white)
      if (id === 5) game.bead(0, 0, 7, 7, '#201139', violet)
    } else {
      c.scale(0.65 + 0.45 * a, 1)
      game.crestPath(
        [-1, 0, 9, -11, 8, -4, 30, 0, 8, 5, 11, 12],
        id === 6 ? gold : col,
        game.contours[id],
        1.6
      )
      game.glint(7, 0, 9, white)
    }
    c.restore()
  }
  function ascTrail(f, x, y, r, a, t, u) {
    const g = f.id,
      k = f.bend || 0,
      col = g === 3 && k < 0 ? '#b862ff' : aura[g],
      end = r * t
    if (g === 5) {
      const h = 4 * t * (1 - t) * Math.min(0.39 * r, 63)
      c.beginPath()
      c.moveTo(0, 0)
      c.quadraticCurveTo(x * t * 0.5, y * t * 0.5 - 2 * t * Math.min(0.39 * r, 63), x * t, y * t - h)
      game.stroke('#331153bb', 11)
      game.stroke('#be63ff', 6)
      game.stroke(white, 2)
      c.translate(x * t, y * t - h)
      c.rotate(-6 * t)
      game.bead(0, 0, 14, 14, '#220e3e', '#f389ff')
      halo(0, 0, 21, '#612ab3', 5, 6)
      halo(0, 0, 21, '#ffcbff', 2, 6)
      game.glint(14, -4, 6, white)
      return
    }
    c.rotate(a)
    if (g === 10) {
      const colors = ['#ff3769', '#ffaf18', '#50fa7d', '#00dfff', '#9c46ff']
      if (f.split) novaLine(0, 0, r, 0, 5, colors[f.split * 2])
      else {
        novaLine(0, 0, r, 0, 14, '#57218e98', null)
        for (let i = 0; i < 5; i++) novaLine(0, (i - 2) * 1.9, r, (i - 2) * 2.6, 3, colors[i], null)
        novaLine(0, 0, r, 0, 2.3, white, null)
        game.crestPath([r - 14, 0, r, -12, r + 10, 0, r, 12], '#fffaff94', white, 2)
      }
      game.glint(r, 0, 10, white)
      return
    }
    if (g === 6) {
      for (let j = f.jump ? 0 : -1; j <= (f.jump ? 0 : 1); j++) {
        c.beginPath()
        c.moveTo(0, 0)
        for (let i = 1; i < 9; i++)
          c.lineTo(
            (r * i) / 9,
            j * 20 * math.sin((i * game.pi) / 9) + (i % 2 ? -1 : 1) * (3 + math.cos(i + u * 16) * 2)
          )
        c.lineTo(r, 0)
        game.stroke('#1760d9', 6)
        game.stroke(j ? gold : cyan, 4)
        game.stroke(white, 1.4)
      }
      game.glint(r, 0, 13, gold)
      game.glint(r, 0, 7, white)
      return
    }
    if (g === 4) {
      novaLine(0, 0, end, 0, 15, '#fc247b70', '#fff9fb')
      for (const s of [-1, 1]) {
        c.beginPath()
        for (let i = 0; i <= 28; i++) {
          const q = (end * i) / 28
          c.lineTo(q, math.sin(q * 0.057 - u * 3) * s * 12)
        }
        game.stroke('#db2769', 4)
        game.stroke('#ffd8ee', 2)
      }
      game.glint(end, 0, 23, white, 6)
      return
    }
    const tail = Math.max(0, t - (g === 2 ? 0.41 : 0.72) * (1 - u))
    c.beginPath()
    for (let i = 0; i <= 8; i++) {
      const h = game.mix(tail, t, i / 8)
      c.lineTo(h * r, 4 * k * h * (1 - h))
    }
    const w = g === 1 ? 5 : g === 2 ? 4 : g === 8 ? 8 : 6
    game.stroke(g === 2 ? '#302134' : g === 3 ? '#3923a3aa' : game.contours[g] + 'bf', w + 2)
    game.stroke(col, w)
    game.stroke(white, w * 0.39)
    c.translate(end, 4 * k * t * (1 - t))
    c.rotate(math.atan2(k * 4 * (1 - 2 * t), r))
    if (g === 0) {
      game.crestPath(
        [10, 0, -5, -6, -15, -5, -11, -2, -19, 1, -10, 2, -16, 6, -5, 5],
        '#ffcf22',
        '#a85100',
        1.5
      )
      novaLine(-12, 0, 7, 0, 1.9, white, null)
    } else if (g === 1) {
      game.crestPath([8, 0, 3, -6, -7, -5, -10, 0, -6, 6, 4, 5], '#ae2024', '#ffb326')
      game.glint(0, 0, 6, '#fff394')
    } else if (g === 2) {
      if (f.pet) for (let j of [-1, 1]) game.bead(-4, 6 * j, 6, 4, '#dcfaff', '#4287b7')
      game.bead(0, 0, 8, 5, col, '#402512')
      game.rect(-3, -5, 3, 10, '#271d2d')
      game.rect(3, -3, 2, 3, '#33223f')
    } else if (g === 3) {
      c.rotate(t * 3)
      game.glint(0, 0, 12, col)
      game.glint(0, 0, 7, white)
    } else if (g === 8) {
      game.crestPath([13, 0, -3, -6, -13, 0, -3, 6], col, '#246ce1')
      game.crestPath([10, 0, -2, -4, -7, 0], white, null)
    } else if (g === 9) {
      const l = f.split ? 7 : 13
      game.bead(0, 0, l, l, '#7ad817bb', '#447315')
      halo(0, 0, l - 2, '#deff3e')
      game.bead(2, -3, l * 0.35, l * 0.26, white)
      if (!f.split)
        game.crestPath([-8, -10, -11, -20, -4, -15, 0, -23, 4, -15, 11, -20, 8, -10], gold, '#ac640d')
    }
  }
  function ascDraw() {
    c.save()
    c.lineCap = c.lineJoin = 'round'
    for (const o of nova) {
      if (o.t < 0) continue
      const t = o.t / o.s,
        g = o.g,
        r = o.r * (1 - (1 - t) ** 3),
        col = aura[g]
      c.save()
      c.translate(o.x, o.y)
      c.globalAlpha = Math.min(1, 1.65 * (1 - t))
      if (g === 5 && o.fn) {
        c.rotate(-t * 6)
        game.bead(0, 0, 32, 32, '#250c4bbd', col)
        for (let i = 0; i < 3; i++) {
          c.rotate(TAU / 3)
          c.beginPath()
          c.moveTo(17, 0)
          c.quadraticCurveTo(62, 11, 16, 60)
          game.stroke('#7c38eead', 11)
          game.stroke('#ffbaff', 2)
        }
        halo(0, 0, 30, white, 1.6)
      } else if (g === 6) {
        game.crestPath(
          [
            -18, -167, 22, -167, -3, -98, 16, -101, -4, -53, 10, -55, -5, 2, -6, -35, -24, -32, -10, -77,
            -28, -76
          ],
          gold,
          '#2272d2',
          4
        )
        novaLine(-2, -160, -8, -84, 5, white, null)
        game.glint(0, 0, 29, white, 6)
        halo(0, 0, r, col, 4, r * 0.4)
      } else if (g === 7 || g === 1) {
        const l = g === 7 ? o.r : r
        game.bead(0, 0, l, l * 0.65, '#ff612030', col)
        halo(0, 0, l, gold, 3, l * 0.65)
        for (let i = 0; i < 8; i++) {
          const x = math.sin((i * TAU) / 8) * l * 0.82,
            y = math.cos((i * TAU) / 8) * l * 0.54,
            h = 13 + 6 * math.sin(i + t * 21)
          game.crestPath([x - 6, y, x + 4, y - h, x + 7, y, x, y + 5], col, '#ffcb25')
        }
        if (g === 1) game.glint(0, 0, 30, white, 7)
      } else {
        halo(0, 0, r, col, 3)
        for (let i = 0; i < 5; i++) {
          c.rotate(TAU / 5)
          if (g === 9) game.bead(r, 0, 5, 5, '#aaff25', '#629417')
          else if (g === 4 || g === 0) {
            game.glint(r, 0, 9, col)
            game.glint(r, 0, 6, white)
          } else novaLine(0.68 * r, 0, r + 4, 0, 4, col)
        }
        if (g === 4) {
          game.glint(0, 0, 33, col, 5)
          game.glint(0, 0, 23, white, 5)
        }
      }
      c.restore()
    }
    c.restore()
  }
  function dragonBreath(head, tail, behind) {
    const s = clamp(head / 80, 0.28, 1)
    if (behind) {
      for (let i = 0; i < 7; i++) {
        const x = game.mix(tail, head, i / 6),
          w = 5 + Math.min(24, x * 0.27)
        const y = w * 0.32 * math.sin(game.elapsed * 26 - i)
        game.bead(x, y, 1.35 * w, w, '#e6351e')
        game.bead(x, y, 1.15 * w, w * 0.72, '#ff9e0e')
        game.bead(x, y, w * 0.95, w * 0.44, '#ffe36c')
      }
      return
    }
    c.translate(head, 0)
    c.scale(s, s)
    for (const j of [-1, 1]) {
      c.save()
      c.scale(1, j)
      game.crestPath([-2, -7, -34, -28, -16, -26, -26, -34, 2, -17], gold, '#ab3216')
      game.crestPath(
        [-15, -12, -28, -15, -9, -23, 7, -18, 14, -10, 25, -8, 29, -2, 8, -4, -1, -1],
        '#ef4120',
        '#9e220c'
      )
      game.crestPath([-9, -18, 8, -12, 1, -8, -4, -9], '#fff3a4', '#ffbf18')
      game.bead(1, -12, 2, 3, '#65163f')
      game.crestPath([15, -6, 23, -5, 17, 2], white, null)
      c.restore()
    }
  }
  function moonBlade(o) {
    const r = o.eclipse === 1 ? 1 : 0.72
    c.rotate(game.elapsed * 16)
    c.scale(r, r)
    for (let i = 0; i < 3; i++) {
      c.rotate(TAU / 3)
      c.beginPath()
      c.moveTo(-4, -11)
      c.quadraticCurveTo(5, -31, 28, -17)
      c.quadraticCurveTo(11, -18, 10, 3)
      c.closePath()
      game.leadInk(gold, '#7727c3')
      novaLine(4, -13, 13, -19, 2, white, null)
    }
    game.bead(0, 0, 13, 13, '#54269e', '#e0a1ff')
    halo(0, 0, 10, gold)
    game.bead(0, 0, 6, 6, white)
    game.bead(2, -2, 5, 5, '#702cbe')
  }

  Object.assign(game, {
    aura,
    ascMark,
    ascFire,
    ascContact,
    ascStep,
    novaLine,
    halo,
    ascMuzzle,
    ascTrail,
    ascDraw,
    dragonBreath,
    moonBlade
  })
}
