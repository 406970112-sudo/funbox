'use strict'

// 双人供电、信号校准和换位守旗。
module.exports = function installMissions(game) {
  const { math, team, pi, at, unit, N, dist, q, clamp, sfx, cyan, p, c, mix, white, gold, TAU } = game
  game.job = null
  function cancelPairJob() {
    if (!game.job) return
    for (const a of team) if (a.route && game.job.points.includes(a.route.mark)) a.route = null
    game.job = null
  }
  function beginPairJob(site) {
    cancelPairJob()
    const kind = site.kind
    let best,
      score = Infinity
    const anchor = game.freePoint(site.x, site.y)
    for (const d of [80, 70, 90, 65]) {
      for (let j = 0; j < 4; j++) {
        const a = (j * pi) / 2
        const points = (
          kind === 1
            ? [
                [-d, 0],
                [d * 0.2, -d],
                [d * 0.2, d]
              ]
            : [
                [-d, 0],
                [d, 0]
              ]
        ).map(([x, y]) =>
          at(anchor.x + x * math.cos(a) - y * math.sin(a), anchor.y + x * math.sin(a) + y * math.cos(a))
        )
        if (
          points.some(
            (v) =>
              game.blocked(v.x, v.y, 22) ||
              game.nav[Math.floor(v.y / unit) * N + Math.floor(v.x / unit)] ||
              !game.clear(anchor, v, 15)
          )
        )
          continue
        if (kind === 1 && !game.clear(points[1], points[2], 14)) continue
        if (kind === 2 && !game.clear(points[0], points[1], 16)) continue
        const cost =
          Math.abs(d - 80) * 2 +
          dist(q, points[1]) * 0.27 +
          (j % 2 ? 10 : 0) +
          points.reduce((s, v) => s + (game.blocked(v.x, v.y, 31) ? 52 : 0), 0)
        if (cost < score) {
          score = cost
          best = points
        }
      }
    }
    if (!best)
      best = (
        kind === 1
          ? [
              [-74, 0],
              [0, -80],
              [0, 80]
            ]
          : [
              [-80, 0],
              [80, 0]
            ]
      ).map(([x, y]) => game.freePoint(anchor.x + x, anchor.y + y))
    game.job = {
      site,
      kind,
      points: best,
      anchor,
      auto: [false, !game.together],
      two: game.together,
      phase: 0,
      charge: 0,
      tracking: [{}, {}]
    }
  }
  function jobControl(i) {
    if (game.job && team[i]) {
      game.job.auto[i] = !game.job.auto[i]
      game.job.tracking[i] = {}
      team[i].route = null
    }
  }
  function jobManual(i) {
    if (game.job && game.job.auto[i]) jobControl(i)
  }
  function jobTarget(i) {
    return game.job.points[game.job.kind === 2 ? i ^ game.job.phase : i ? game.job.phase + 1 : 0]
  }
  function jobNear(i) {
    const a = team[i],
      b = jobTarget(i)
    return a.hp > 0 && dist(a, b) <= 32 && game.clear(a, b, 3)
  }
  function jobVector(i, dt) {
    if (!game.job || !team[i]) return null
    if (i === 1 && game.job.two !== game.together) {
      game.job.two = game.together
      game.job.auto[1] = !game.together
    }
    if (!game.job.auto[i]) return null
    const a = team[i],
      mate = team[1 - i]
    if (!a.hp) return [0, 0]
    let b = mate.hp ? jobTarget(i) : mate
    if (mate.hp && game.job.kind === 2 && game.job.phase && game.job.cross[i]) {
      const w = game.job.cross[i]
      if (dist(a, w) < 22 || dist(a, b) < dist(w, b) || !game.clear(a, w, 14)) game.job.cross[i] = null
      else b = w
    }
    const d = dist(a, b)
    if (d < (mate.hp ? 12 : 49)) return [0, 0]
    if (game.clear(a, b, 14) && d < 245) {
      const s = Math.max(39, d)
      return [(b.x - a.x) / s, (b.y - a.y) / s]
    }
    const state = game.job.tracking[i]
    if (!state.point || dist(a, state.point) > 11) {
      state.point = at(a.x, a.y)
      state.still = 0
    } else state.still += dt
    if (state.still > 0.42) {
      a.route = null
      state.via = game.job.anchor
      state.still = 0
    }
    if (state.via && dist(a, state.via) < 24) state.via = null
    return game.pilotVector(dt, a, state.via || b)
  }
  function jobStep(dt) {
    if (!game.job || dt <= 0) return
    const j = game.job,
      ready = jobNear(0) && jobNear(1)
    if (j.flip > 0) j.flip = Math.max(0, j.flip - dt)
    j.charge = clamp(j.charge + dt * (ready ? 1 / [2.2, 1.1, 1.3][j.kind] : j.kind ? -0.35 : -0.175), 0, 1)
    if (!ready || j.charge < 0.99999) return
    if (j.kind && j.phase === 0) {
      j.phase = 1
      j.charge = 0
      j.tracking[1] = {}
      if (j.kind === 2) {
        j.flip = 0.48
        j.tracking[0] = {}
        j.cross = j.points.map((o, i) => {
          team[i].route = null
          const v = j.points[1 - i],
            d = Math.max(1, dist(v, o))
          const w = at(
            (o.x + v.x) * 0.5 - ((v.y - o.y) * 36) / d,
            (o.y + v.y) * 0.5 + ((v.x - o.x) * 36) / d
          )
          game.effect('ring', o, i ? '#ff4c68' : '#389eff', 0.35, { radius: 54 })
          return !game.blocked(w.x, w.y, 17) && game.clear(o, w, 15) && game.clear(w, v, 15) ? w : null
        })
        sfx('pickup')
        return
      }
      const b = j.points[1]
      game.effect('ring', b, '#42ffae', 0.33, { radius: 48 })
      game.spark(b, cyan, 6)
      sfx('pickup')
      return
    }
    cancelPairJob()
    game.jobSuccess(j.site)
  }
  function jobInfo() {
    if (!game.job) return null
    const j = game.job
    const desc =
      !p.hp || !q.hp
        ? '先靠近倒地的队友救援'
        : !j.kind
          ? '两人各踩同色踏板，保持 2.2 秒'
          : j.kind === 1
            ? '1P 留在塔旁，2P 点亮中继器 ' + (j.phase ? 'B' : 'A')
            : j.phase
              ? '红蓝旗已互换，换位再守 1.3 秒'
              : '1P 守红旗，2P 守蓝旗，保持 1.3 秒'
    return {
      title: ['双人供电', '信号校准', '双人换位'][j.kind],
      desc,
      progress: j.kind ? (j.phase + j.charge) * 0.5 : j.charge,
      auto0: j.auto[0],
      auto1: j.auto[1]
    }
  }
  function jobPaint() {
    if (!game.job) return
    const j = game.job,
      [a, b, d] = j.points,
      dark = '#223454',
      mint = '#52f5ae',
      t = game.elapsed,
      bob = math.sin(t * 6) * 3
    c.save()
    c.lineCap = c.lineJoin = 'round'
    function wire(x, y, col) {
      game.novaLine(x.x, x.y, y.x, y.y, 8, dark, col)
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.84 + i / 3) % 1
        game.bead(mix(x.x, y.x, k), mix(x.y, y.y, k), 3.6, 3.6, white)
      }
    }
    const swap = j.kind === 2,
      flags = ['#ff5266', '#36a6ff']
    if (swap) {
      c.save()
      c.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5)
      c.rotate(math.atan2(b.y - a.y, b.x - a.x) + (j.phase ? pi : 0))
      for (let i = 0; i < 2; i++) {
        const w = dist(a, b) * 0.5 - 43,
          x = -7 + 17 * ((t * 1.7) % 1)
        c.beginPath()
        c.moveTo(w, -9)
        c.quadraticCurveTo(0, -27, -w, -9)
        game.stroke(dark, 6)
        game.stroke(flags[i], 3)
        game.crestPath([-w - 4, -8, -w + 4, -17, -w + 10, -6], flags[i], dark)
        game.bead(-x, -18, 2.5, 2.5, white)
        c.rotate(pi)
      }
      c.restore()
    } else wire(a, b, j.kind && j.phase ? mint : '#9cd3e8')
    if (d) wire(b, d, j.phase ? cyan : '#7789a0')
    for (let k = 0; k < j.points.length; k++) {
      const v = j.points[k],
        i = swap ? k ^ j.phase : k ? 1 : 0,
        tag = swap
          ? i
            ? '2P 蓝旗'
            : '1P 红旗'
          : k === 0
            ? '1P'
            : j.kind
              ? '2P ' + (k === 1 ? 'A' : 'B')
              : '2P'
      const done = !swap && k === 1 && j.phase === 1,
        later = k === 2 && j.phase === 0,
        on = done || (!later && jobNear(i))
      const col = swap ? flags[i] : on ? mint : later ? '#bfccd9' : i ? cyan : gold
      const lit = swap ? j.charge : done ? 1 : k ? j.charge : j.kind ? (j.phase + j.charge) * 0.5 : j.charge
      c.save()
      c.translate(v.x, v.y)
      game.bead(0, 5, 35, 34, '#16284155')
      game.bead(0, 3, 33, 33, '#40557a', dark)
      game.bead(0, 0, 32, 32, col, dark)
      game.bead(0, 0, 26, 26, on ? '#187c70' : '#294062', dark)
      for (let m = 0; m < 4; m++) {
        const a = (m * pi) / 2 + pi / 4
        game.bead(math.cos(a) * 29, math.sin(a) * 29, 2, 2, dark)
      }
      if (!on && !later) game.halo(0, 0, 38 + bob, col, 2.5)
      if (lit > 0 && !later) {
        c.beginPath()
        c.arc(0, 0, 35, -pi * 0.5, TAU * lit - pi * 0.5)
        game.stroke(dark, 7)
        game.stroke(mint, 4)
      }
      if (swap) {
        const w = j.points[1 - k],
          f = (j.flip || 0) / 0.48,
          dx = w.x - v.x,
          dy = w.y - v.y
        const glide = math.sin(pi * f) * 0.25
        c.save()
        c.translate(-10 + dx * f + dy * glide, dy * f - dx * glide)
        const wave = math.sin(t * 5 + i) * 3
        game.novaLine(0, 15, 0, -25, 5, dark)
        game.crestPath(
          [0, -23, 14, -25, 29, -21 + wave, 24, -12, 31, -4 + wave, 14, -6, 0, -3],
          col,
          white,
          2
        )
        game.crestPath([0, -3, 14, -6, 14, -10, 0, -7], '#18325548', null)
        game.glint(11, -15, 6, white, 5)
        game.bead(0, -26, 3.4, 3.4, gold, dark)
        c.restore()
      } else if (done) {
        game.novaLine(-12, -1, -3, 9, 6, white)
        game.novaLine(-3, 9, 13, -9, 6, white)
      } else if (!j.kind) {
        game.crestPath([1, -18, 12, -18, 5, -5, 15, -5, -7, 19, -3, 4, -14, 4], col, dark)
        game.novaLine(3, -13, -3, -4, 2, white, null)
      } else if (!k) {
        for (const n of [-1, 1]) {
          game.novaLine(0, -10, 11 * n, 15, 5, white, dark)
          for (const r of [10, 16]) {
            const x = n > 0 ? 0 : pi
            c.beginPath()
            c.arc(0, -9, r, x - 0.64, x + 0.64)
            game.stroke(col, 2.8)
          }
        }
        game.novaLine(-11, 15, 11, 15, 5, white)
        game.bead(0, -9, 5, 5, col, white)
      } else {
        game.crestPath([0, -17, 14, 0, 0, 17, -14, 0], col, white)
        game.crestPath([0, -14, 2, 0, -11, 0], white, null)
        game.crestPath([1, 0, 11, 0, 0, 14], '#235d9f', null)
      }
      const label = swap ? tag : done ? '已接通' : k ? tag : tag + (j.kind ? ' 信号塔' : '')
      game.text(label, 0, 53, swap ? (i ? '#8be6ff' : '#ffb0a8') : col)
      if (!on && !later) {
        c.translate(0, -43 + bob)
        game.crestPath([-10, -8, 0, -4, 10, -8, 0, 4], col, dark)
      }
      c.restore()
    }
    c.restore()
  }

  Object.assign(game, {
    cancelPairJob,
    beginPairJob,
    jobControl,
    jobManual,
    jobVector,
    jobStep,
    jobInfo,
    jobPaint
  })
}
