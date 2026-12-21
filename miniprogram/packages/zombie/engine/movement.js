'use strict'

// 角色移动、跟随、寻路、姿态与镜头跟踪。
module.exports = function installMovement(game) {
  const {
    math,
    p,
    dist,
    q,
    mods,
    at,
    clamp,
    TAU,
    duo,
    enemies,
    lab,
    trialDuo,
    camera,
    W,
    atlas,
    hero,
    team,
    c,
    N
  } = game
  const mix = (a, b, t) => a + (b - a) * t,
    damp = (rate, dt) => 1 - math.exp(-rate * dt),
    turn = (a, b) => math.atan2(math.sin(b - a), math.cos(b - a)),
    cool = (x, y) => math.hypot(x, y),
    pi = Math.PI
  const steps = [],
    tracks = []
  game.vx = 0
  game.vy = 0
  let lookX = 0
  let lookY = 0
  let camVx = 0
  let camVy = 0
  game.runTime = 0
  game.navAngle = -pi / 2
  const dashing = () => game.rush > 0
  function makePose(a) {
    const hero = a.team != null
    return (a.pose = {
      x: a.x,
      y: a.y,
      cad: hero ? 0 : a.phase,
      gait: 0,
      vx: 0,
      vy: 0,
      hx: 0,
      hy: 0,
      ux: a.face,
      uy: 0,
      look: a.face < 0 ? pi : 0,
      aim: a.face < 0 ? pi : 0,
      side: a.face,
      headSide: a.face,
      shot: -2,
      focus: null,
      pending: null,
      tagDX: 0,
      tagDir: 1,
      gunShift: a.face,
      cloth: -a.face * 0.55,
      stepX: a.face,
      stepY: 0,
      glide: 0,
      tilt: 0,
      hurt: 0,
      heat: 0,
      foot: -1,
      cycle: 0,
      still: 0,
      style: 1,
      flip: 0,
      gunFace: a.face,
      arrive: game.elapsed
    })
  }
  function smoothGoal(pt, list) {
    let candidate = game.aim(pt, list),
      s = pt.pose || makePose(pt)
    if (!candidate) return
    if (game.raid && pt === p && list.includes(game.chief)) {
      if (candidate !== game.chief && dist(pt, candidate) < 68 && !game.raid.stun) return candidate
      if (game.raid.tank === 1 || game.raid.stun || dist(pt, candidate) > 103) return game.chief
    }
    if (
      s.focus &&
      s.focus.hp > 0 &&
      list.includes(s.focus) &&
      dist(pt, s.focus) < dist(pt, candidate) * 1.24 + 19
    )
      return s.focus
    return candidate
  }
  function lineUp(a, e) {
    if (a === game.drone) return true
    const s = a.pose
    if (s.pending !== e) {
      s.pending = e
      s.lockedAt = game.elapsed
    }
    s.focus = e
    s.tracking = game.elapsed
    const error = turn(s.aim, math.atan2(e.y - a.y, e.x - a.x))
    return a.cd <= 0 && (Math.abs(error) < 0.24 || game.elapsed - s.lockedAt > 0.13)
  }
  function holdOffset(s, uy) {
    return s.gunShift * uy * uy * (uy < 0 ? 19 : 7)
  }
  function barrel(a, angle) {
    const s = a.pose || makePose(a),
      n = a === p ? game.gun : a === q ? game.teamGun : a.n
    const ux = math.cos(angle),
      uy = math.sin(angle),
      reach =
        ((a === p ? game.isEvolved() : mods['amplify' + n])
          ? n === 4
            ? 47
            : 45
          : n === 4
            ? 41
            : n === 2
              ? 39
              : 37) *
        (1 - 0.21 * Math.max(0, uy))
    return at(a.x + ux * reach + holdOffset(s, uy), a.y + uy * reach + 5 - s.gait * 2)
  }
  function fireToward(a, e, theta) {
    if (a === game.drone) return at(a.x, a.y)
    const s = a.pose || makePose(a)
    const ang = theta ?? math.atan2(e.y - a.y, e.x - a.x)
    s.focus = e
    s.aim += turn(s.aim, ang)
    s.shot = game.elapsed
    s.pending = null
    s.heat =
      a === p
        ? [0.55, 0.96, 0.52, 0.38, 1, 0.95, 0.4, 0.18, 0.55, 0.6, 0.15, 0.64][game.gun] *
          (game.isEvolved() ? 1.2 : 1)
        : [0.55, 0.96, 0.52, 0.38, 1, 0.95, 0.4, 0.18, 0.55, 0.6, 0.15, 0.64][game.teamGun] || 0.64
    return barrel(a, ang)
  }
  function poseStep(a, dt) {
    const s = a.pose || makePose(a),
      friend = a.team != null,
      main = a === p,
      dash = main && dashing()
    const delta = cool(a.x - s.x, a.y - s.y),
      L = delta > 50 ? 0 : delta
    const fresh = damp(friend ? 27 : 16, dt)
    s.vx = mix(s.vx, L ? (a.x - s.x) / dt : 0, fresh)
    s.vy = mix(s.vy, L ? (a.y - s.y) / dt : 0, fresh)
    s.x = a.x
    s.y = a.y
    const speed = cool(s.vx, s.vy),
      frozenIce = a.frost > game.elapsed
    if (!frozenIce) s.cycle += dt
    if (speed > 7) {
      s.ux = s.vx / speed
      s.uy = s.vy / speed
      s.still = 0
    } else s.still += dt
    const gait =
      a.hp && !frozenIce
        ? friend
          ? clamp((speed - 4) / 31, 0, 1) * (0.41 + 0.59 * clamp(speed / 170, 0, 1))
          : clamp((speed - 5) / Math.max(28, a.v * 0.77), 0, 1)
        : 0
    s.gait = mix(s.gait, gait, damp(gait > s.gait ? 24 : 28, dt))
    s.hx = mix(s.hx, clamp(s.vx / (friend ? 200 : 93), -1, 1), damp(13, dt))
    s.hy = mix(s.hy, clamp(s.vy / (friend ? 200 : 93), -1, 1), damp(13, dt))
    s.glide = mix(s.glide, dash ? 1 : 0, damp(dash ? 34 : 24, dt))
    s.stepX = mix(s.stepX, s.ux, damp(32, dt))
    s.stepY = mix(s.stepY, s.uy, damp(32, dt))
    if (friend) {
      const wind = -s.hx * 0.94 - (1 - s.gait) * s.side * 0.62
      s.cloth = mix(s.cloth, wind, damp(10, dt))
    }
    const stride = friend ? 77 * clamp(s.gait, 0.56, 1) : a.size * (a.n === 5 || a.n === 30 ? 1.24 : 0.94)
    if (!frozenIce && L > 0) s.cad += (Math.min(L, dt * (friend ? 272 : 180)) * TAU) / stride
    const phase = Math.floor((s.cad + 0.48) / pi)
    if (friend && s.gait > 0.47 && phase !== s.foot && s.foot >= 0 && a.hp > 0 && !dash) {
      const l = phase % 2 ? -1 : 1,
        side = s.uy * l * 6
      steps.push({
        x: a.x - s.ux * 9 - side,
        y: a.y + 24 - s.uy * 6 + s.ux * l * 5,
        t: 0,
        ang: math.atan2(s.uy, s.ux),
        left: l,
        who: a
      })
    }
    s.foot = phase
    const tracking = game.elapsed - s.tracking < 0.042 && s.focus?.hp > 0
    const shooting = game.elapsed - s.shot < 0.29 || tracking,
      run = math.atan2(s.uy, s.ux)
    if (friend) {
      if (shooting && s.focus?.hp > 0) {
        const delta = turn(s.aim, math.atan2(s.focus.y - a.y, s.focus.x - a.x))
        s.aim += clamp(delta * damp(37, dt), -dt * 25, dt * 25)
      } else if (!shooting && speed > 22) s.aim += turn(s.aim, run) * damp(16, dt)
      const intent = dash ? math.atan2(game.rY, game.rX) : s.aim
      s.look += turn(s.look, intent) * damp(shooting ? 19 : 14, dt)
      s.flip = Math.max(0, s.flip - dt)
      if (math.cos(s.look) * s.side < -0.23 && s.flip <= 0) {
        s.side *= -1
        s.flip = 0.1
      }
      const v = math.sin(s.look)
      if (v > 0.86 || (s.style === 0 && v > 0.7)) s.style = 0
      else if (v < -0.92 || (s.style === 3 && v < -0.8)) s.style = 3
      else if (v < -0.39 || (s.style === 2 && v < -0.18)) s.style = 2
      else s.style = 1
      if (math.cos(s.aim) * s.gunFace < -0.12) s.gunFace *= -1
      s.gunShift = mix(s.gunShift, s.gunFace, damp(19, dt))
    } else {
      if (!frozenIce && a.face !== s.side && (speed < 7 || Math.abs(s.ux) > 0.25 || a.cast || a.dash))
        s.side = a.face
    }
    if (duo && friend) {
      const other = main ? q : p,
        x = a.x - other.x,
        y = a.y - other.y
      if (Math.abs(x) > 20) s.tagDir = Math.sign(x)
      const near = clamp((y - 16) / 23, 0, 1) * clamp((124 - y) / 19, 0, 1)
      const wanted = near * Math.max(0, 49 - x * s.tagDir) * s.tagDir
      s.tagDX = mix(s.tagDX, Math.abs(x) < 55 ? wanted : 0, damp(24, dt))
    }
    if (main && dash) {
      const tail = tracks[tracks.length - 1]
      if (!tail || cool(tail.x - a.x, tail.y - a.y) > 4) tracks.push({ x: a.x, y: a.y + 5, t: 0 })
    }
  }
  function advance(dt) {
    game.runTime += dt
    for (const series of [steps, tracks]) {
      for (const a of series) a.t += dt
      const max = series === tracks ? 0.26 : 0.44
      while (series.length && series[0].t >= max) series.shift()
    }
    poseStep(p, dt)
    if (duo) poseStep(q, dt)
    for (const e of enemies) if (e.hp > 0) poseStep(e, dt)
    updateCamera(dt)
  }
  function updateCamera(dt) {
    if (lab) return
    const s = p.pose,
      zoom = game.far
        ? 0.6
        : game.raid
          ? clamp(284 / Math.max(280, dist(p, q), dist(p, game.chief) * 0.93), 0.62, 0.91)
          : duo
            ? game.together
              ? 0.8
              : trialDuo
                ? 0.96
                : 0.86
            : 0.87
    camera.s = mix(camera.s, zoom, damp(12, dt))
    if (Math.abs(camera.s - zoom) < 0.0004) camera.s = zoom
    const lead =
      (game.pilot ? 0.129 : 0.106) * Math.min(1, cool(game.vx, game.vy) / Math.max(1, cool(s.vx, s.vy)))
    const pan = damp(cool(game.vx, game.vy) < 42 ? 10.2 : 6.8, dt)
    lookX = mix(lookX, clamp(s.vx * lead, -38, 38), pan)
    lookY = mix(lookY, clamp(s.vy * lead, -38, 38), pan)
    const k = 25 + 14 * s.glide,
      m = math.exp(-dt * k)
    const spring = (x, v, to) => {
      const d = x - to,
        h = v + k * d
      return [to + (d + dt * h) * m, (v - dt * k * h) * m]
    }
    const width = 194 / camera.s,
      height = 390 / camera.s
    ;[camera.x, camVx] = spring(
      camera.x,
      camVx,
      clamp(
        p.x +
          lookX +
          (game.raid
            ? clamp((q.x - p.x) * 0.32 + (game.chief.x - p.x) * 0.26, -97, 97)
            : duo
              ? clamp((q.x - p.x) * 0.46, -90, 90)
              : 0),
        width - 128,
        W - width + 128
      )
    )
    ;[camera.y, camVy] = spring(
      camera.y,
      camVy,
      clamp(
        p.y +
          lookY +
          (game.raid
            ? clamp((q.y - p.y) * 0.26 + (game.chief.y - p.y) * 0.28, -102, 102)
            : duo
              ? clamp((q.y - p.y) * 0.45, -98, 98)
              : 0),
        height - 205,
        W - height + 210
      )
    )
    const b = game.steer(p, atlas.route || game.beacon())
    game.navAngle += turn(game.navAngle, math.atan2(b.y - p.y, b.x - p.x)) * damp(9, dt)
  }
  function slide(x, y) {
    const count = Math.ceil(cool(x, y) / 3.6)
    for (let j = 0; j < count; j++) {
      const a = p.x,
        b = p.y
      const h = x / count,
        k = y / count
      if (!game.blocked(a + h, b + k, 12)) {
        p.x += h
        p.y += k
        continue
      }
      game.travel(p, h, k)
      if (game.pilot) continue
      const onX = p.x === a && Math.abs(h) > 0.05
      const onY = p.y === b && Math.abs(k) > 0.05
      const l = cool(h, k)
      if (onX && !onY && Math.abs(h) > Math.abs(k) * 1.1) {
        const dir =
          Math.abs(k) > 0.075 * l
            ? Math.sign(k)
            : !game.blocked(a + h, b + 24, 12)
              ? 1
              : !game.blocked(a + h, b - 24, 12)
                ? -1
                : 0
        if (dir) {
          const glide = !game.blocked(a + h, b + dir * 24, 12)
            ? 0.82
            : Math.min(0.76, Math.abs(k / l) * 2.2)
          game.travel(p, 0, dir * l * glide - k)
        }
      } else if (onY && !onX && Math.abs(k) > Math.abs(h) * 1.1) {
        const dir =
          Math.abs(h) > 0.075 * l
            ? Math.sign(h)
            : !game.blocked(a + 24, b + k, 12)
              ? 1
              : !game.blocked(a - 24, b + k, 12)
                ? -1
                : 0
        if (dir) {
          const glide = !game.blocked(a + dir * 24, b + k, 12)
            ? 0.82
            : Math.min(0.76, Math.abs(h / l) * 2.2)
          game.travel(p, dir * l * glide - h, 0)
        }
      }
    }
  }
  function walk(dt) {
    const oldX = p.x,
      oldY = p.y
    let mx = game.dx,
      my = game.dy
    if (game.job) [mx, my] = game.jobVector(0, dt) || [game.dx, game.dy]
    else if (game.raid && game.raid.auto === 0) [mx, my] = game.raidPilot(0)
    else if (game.pilot) [mx, my] = pilotVector(dt, p, atlas.route || game.beacon())
    const d = cool(mx, my)
    if (d > 0.05) {
      game.facingX = mx / d
      game.facingY = my / d
    }
    if (p.hp && !game.locked(0)) {
      const v =
        [205, 202, 182, 216][hero] *
        (game.hasRelic(3) ? 1.16 : 1) *
        (atlas.route && game.pilot ? 1.45 : 1) *
        (mods.boot ? 1.22 : 1) *
        (mods.heavy ? 0.8 : 1)
      const rate = d < 0.05 ? 35 : game.vx * mx + game.vy * my < 0 ? 34 : game.pilot ? 25 : 24
      game.vx = mix(game.vx, mx * v, damp(rate, dt))
      game.vy = mix(game.vy, my * v, damp(rate, dt))
      if (d < 0.05 && cool(game.vx, game.vy) < 4) game.vx = game.vy = 0
      if (game.rush > 0) {
        const t = game.rush / 0.205
        game.rush = Math.max(0, game.rush - dt)
        const ds = 128 * (math.pow(t, 1.6) - math.pow(game.rush / 0.205, 1.6))
        slide(game.rX * ds, game.rY * ds)
      } else slide(game.vx * dt, game.vy * dt)
      const l = cool(p.x - oldX, p.y - oldY)
      game.moving = l > dt * 6
      game.distRun += l
    } else {
      game.vx = game.vy = 0
      game.moving = false
    }
    if (duo && q.hp) {
      if (game.raid) game.raidBuddy(dt)
      else if (game.job) game.secondWalk(dt)
      else if (game.together) game.secondWalk(dt)
      else followBuddy(dt)
    }
    if (game.raid) game.keepRaid()
    game.drone.x = p.x + 44 * math.cos(game.elapsed * 2.5)
    game.drone.y = p.y - 37 + 16 * math.sin(game.elapsed * 2.5)
  }
  function animateRest(dt) {
    game.runTime += dt
    for (const a of team) a.pose.cycle += dt
    for (const e of enemies) e.pose.cycle += dt
    updateCamera(dt)
  }
  function drawSteps() {
    c.save()
    for (const s of steps) {
      const t = s.t / 0.44
      c.save()
      c.translate(s.x, s.y)
      c.rotate(s.ang)
      c.globalAlpha = 0.24 * (1 - t)
      game.oval(0, 0, 5, 2.8, '#846337')
      c.globalAlpha = 0.64 * (1 - t) * (1 - t)
      for (let i = 0; i < 3; i++)
        game.oval(
          -t * (13 + i * 8),
          s.left * (i - 1) * t * 12 - 2,
          3 + 4 * t - i * 0.5,
          2.8 + 3 * t,
          '#fffcee'
        )
      c.restore()
    }
    if (tracks.length) {
      const tail = tracks[tracks.length - 1],
        A = clamp(1 - tail.t / 0.245, 0, 1) ** 1.4
      c.save()
      c.lineJoin = c.lineCap = 'round'
      c.globalAlpha = A
      for (const k of [-1, 0, 1]) {
        c.beginPath()
        let count = 0
        for (const v of tracks) {
          const w = (1 - v.t / 0.26) * 12.5
          const x = v.x - k * game.rY * w,
            y = v.y + k * game.rX * w
          if (!count++) c.moveTo(x, y)
          else c.lineTo(x, y)
        }
        if (!k) {
          game.stroke('#ffad2d45', 31 * A)
          game.stroke('#ffdd4ca8', 18 * A)
        }
        game.stroke('#fffde3', k ? 2.9 : 4.9)
      }
      for (let j = 0; j < tracks.length - 1; j += 2) {
        const v = tracks[j],
          w = v.t / 0.26,
          side = j % 4 === 0 ? 1 : -1
        const x = v.x - game.rY * side * (10 + 21 * w),
          y = v.y + game.rX * side * (10 + 21 * w)
        c.globalAlpha = A * (1 - w)
        game.stitch(
          x,
          y,
          x + game.rX * 13 * (1 - w),
          y + game.rY * 13 * (1 - w),
          2.4,
          '#fff9b5',
          '#ffa528',
          1
        )
      }
      c.restore()
    }
    c.restore()
  }

  function pilotVector(dt, a = p, b = game.beacon()) {
    const state = a.route || (a.route = {}),
      range = dist(a, b)
    if (range < 17) return [0, 0]
    const sight = (v, pad = 14) => {
      const n = Math.ceil(dist(a, v) / 5)
      for (let i = 1; i < n; i++)
        if (game.blocked(a.x + ((v.x - a.x) * i) / n, a.y + ((v.y - a.y) * i) / n, i > 2 ? pad : 12))
          return false
      return true
    }
    if (state.mark !== b || !state.pos || dist(a, state.pos) > 20) {
      state.aim = null
      state.still = 0
      state.mark = b
    } else state.still = dist(a, state.pos) < dt * 16 ? state.still + dt : 0
    state.pos = { x: a.x, y: a.y }
    let goal = state.aim
    if (range < 450 && sight(b, 13)) goal = b
    else if (!goal || state.life <= 0 || dist(a, goal) < 21 || !sight(goal, 12) || state.still > 0.1) {
      const grid = game.flood(b)
      let k = game.closestCell(a),
        best = game.center(k)
      if (state.still > 0.1 || !sight(best, 12) || grid[k] < 0) {
        let low = Infinity
        for (let y = -2; y <= 2; y++)
          for (let x = -2; x <= 2; x++) {
            const m = k + x + y * N
            if (!(grid[m] >= 0)) continue
            const v = game.center(m),
              cost = dist(v, b) + dist(v, a) * 0.48
            if (cost < low && sight(v, 12)) {
              best = v
              low = cost
            }
          }
        k = game.closestCell(best)
        state.still = 0
      }
      goal = best
      for (let j = 0; j < 30 && grid[k] >= 0 && grid[k] !== k; j++) {
        k = grid[k]
        const v = game.center(k)
        if (sight(v, 16) || (dist(a, goal) < 18 && sight(v, 12))) goal = v
      }
      state.life = 0.22
    }
    state.aim = goal
    state.life -= dt
    const n = Math.max(1, dist(a, goal)),
      speed = goal === b ? clamp((range - 14) / 46, 0, 1) : 1
    return [((goal.x - a.x) * speed) / n, ((goal.y - a.y) * speed) / n]
  }
  function followBuddy(dt) {
    const st = q.follow || (q.follow = { path: [], x: p.x, y: p.y, u: 0, v: 0 })
    const path = st.path,
      range = dist(p, q),
      travelled = math.hypot(p.x - st.x, p.y - st.y)
    st.x = p.x
    st.y = p.y
    if (!path.length || dist(p, path[path.length - 1]) > 3) {
      path.push({ x: p.x, y: p.y })
      if (path.length > 105) path.shift()
    }
    const sight = (v) => {
      const n = Math.ceil(dist(q, v) / 4)
      for (let i = 1; i < n; i++)
        if (game.blocked(q.x + ((v.x - q.x) * i) / n, q.y + ((v.y - q.y) * i) / n, 12.3)) return false
      return true
    }
    const direct = sight(p)
    let u = 0,
      v = 0
    const cap = clamp(
      [295, 288, 260, 312][q.n] * (game.hasRelic(3) ? 1.16 : 1) + (range - 135) * 1.6,
      295,
      485
    )
    if (!p.hp && range < 56) {
      st.u = st.v = 0
      return
    }
    if (direct) {
      path.length = 0
      path.push({ x: p.x, y: p.y })
      const gap = game.standClose ? 71 : 147,
        delta = range - (p.hp ? gap : 38)
      let speed = delta > 3 ? Math.min(cap, (delta - 3) * 11) : 0
      if (p.hp && travelled < 0.02 && range < gap + 4) speed = 0
      if (
        p.hp &&
        range < gap - 7 &&
        !game.blocked(q.x + (19 * (q.x - p.x)) / (range || 1), q.y + (19 * (q.y - p.y)) / (range || 1), 13)
      )
        speed = Math.max(-198, (range - gap + 7) * 10)
      const r = Math.max(1, range)
      u = ((p.x - q.x) / r) * speed
      v = ((p.y - q.y) / r) * speed
      if (range < 1 && p.hp) u = 164
      if (p.hp && range < gap - 4 && travelled > dt * 50) {
        const side = (q.x - p.x) * game.facingY - (q.y - p.y) * game.facingX > 0 ? 1 : -1
        const sidestep = side * clamp((gap - range) * 7, 0, 140)
        u += game.facingY * sidestep
        v -= game.facingX * sidestep
      }
    } else {
      let dest = null
      for (let i = path.length - 1; i >= 0; i--) {
        if (sight(path[i])) {
          dest = path[i]
          path.splice(0, i)
          break
        }
      }
      if (!p.hp && range < 160) {
        let best = Infinity
        for (let i = 0; i < 24; i++) {
          const a = (i * TAU) / 24,
            w = { x: p.x + 50 * math.cos(a), y: p.y + 50 * math.sin(a) }
          if (!game.blocked(w.x, w.y, 13) && dist(q, w) < best && sight(w)) {
            best = dist(q, w)
            dest = w
          }
        }
      }
      if (dest && dist(q, dest) > 2 && (!p.hp || (st.still || 0) < 0.14)) {
        const s = Math.min(24, cap / dist(q, dest))
        u = (dest.x - q.x) * s
        v = (dest.y - q.y) * s
      } else {
        const [vx, vy] = pilotVector(dt, q, p)
        u = vx * cap
        v = vy * cap
      }
    }
    const ease = 1 - math.exp(-dt / 0.054)
    st.u += (u - st.u) * ease
    st.v += (v - st.v) * ease
    const oldX = q.x,
      oldY = q.y,
      steps = Math.ceil((math.hypot(st.u, st.v) * dt) / 4)
    for (let i = 0; i < steps; i++) game.travel(q, (st.u * dt) / steps, (st.v * dt) / steps)
    st.still = math.hypot(q.x - oldX, q.y - oldY) < dt * 10 ? (st.still || 0) + dt : 0
    if (st.still > 0.15) path.length = 0
  }

  Object.assign(game, {
    mix,
    damp,
    turn,
    cool,
    pi,
    steps,
    tracks,
    makePose,
    smoothGoal,
    lineUp,
    holdOffset,
    barrel,
    fireToward,
    advance,
    walk,
    animateRest,
    drawSteps,
    pilotVector
  })
}
