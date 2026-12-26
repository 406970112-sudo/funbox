// 三根竹子，每根分左右两侧。位置以 216 宽场地计，时间以秒计。
const { ratio, topY, floorY, pole, side, bugX, anchorX, clamp, saturate, mix, sweep, span } = require('./paint-tools')
const lastGrip = floorY - 31
function createEngine({ audio, reducedMotion = false } = {}) {
  let intro = 0,
    cheer = 0,
    started = false,
    freeze = 0,
    impact = 0
  let game,
    mode = 'ready',
    held = '',
    repeated = 0,
    clock = 0,
    pressed = [],
    gesture = null
  const waiting = [],
    contacts = new Map()
  const allowedAnim = () => !reducedMotion
  const playFx = (kind, x, to) => audio?.play(kind, x, to)
  const endRub = () => audio?.endRub()
  function rubBamboo(m, from, y, dt) {
    const x = bugX(m.l),
      speed = saturate((y - from) / (dt * 510)),
      progress = motionStage(m)
    audio?.rub(speed, x, progress)
    const index = Math.floor(m.l / 2),
      r = 11.4 / 32,
      offset = 352 + [49, 136, -10][index] * r
    const nodeAt = (v) => Math.floor(((v - topY) * ratio + 34 - offset) / (179 * r))
    if (nodeAt(y) > nodeAt(from) && progress < 0.955) playFx('ridge', x)
  }
  function fresh() {
    endRub()
    intro = 0
    cheer = 0
    started = false
    freeze = 0
    impact = 0
    game = {
      lane: 2,
      y: 132,
      life: 3,
      time: 60,
      score: 0,
      bounces: 0,
      age: 0,
      chain: 0,
      expire: 0,
      guard: 0,
      next: 2.2,
      spawnNo: 0,
      watchIn: 12,
      bugs: [
        { l: 0, y: 154, v: 14, t: 0 },
        { l: 1, y: 246, v: 18, t: 1 },
        { l: 2, y: 199, v: 14, t: 0 },
        { l: 4, y: 242, v: 16, t: 0 },
        { l: 3, y: floorY - 32, v: 17, t: 0 },
      ],
      pickup: { l: 5, y: 127 },
      effects: [],
      motion: null,
    }
    mode = 'ready'
    game.fired = -1
    clearHeld()
  }
  function start() {
    fresh()
    intro = allowedAnim() ? 0 : 1
    mode = 'play'
    playFx('on')
  }
  function clearHeld() {
    held = ''
    contacts.clear()
    waiting.length = 0
    repeated = 0
    rolls.clear()
    chords.clear()
    gesture = null
    pressed = []
  }
  function finish(reason) {
    game.reason = reason
    mode = 'done'
    clearHeld()
    endRub()
    playFx('end')
  }
  function move(key) {
    if (mode !== 'play') return

    if (!started) {
      started = true
      intro = 1
    }
    const a = game
    let blendIn = null
    const previous = a.motion
    const horizontal = key === 'right' || key === 'left'
    if (previous?.pose === 'jump' && isVertical(key)) {
      const run = previous.run
      if (run?.key === key && run.hold && held === key) return
      const at = run ? travelState(run, run.elapsed) : null
      previous.run = beginClimb(key, at, null, previous.rail)
      previous.aligned = false
      return
    }
    // Keep the vertical clock running when a lateral move starts.
    if (horizontal && previous?.pose === 'climb') {
      const next = a.lane + (key === 'right' ? 1 : -1)
      if (next < 0 || next > 5) return
      a.motion = null
    }
    if (previous?.pose === 'climb' && isVertical(key) && !waiting.length && key !== previous.key) {
      const at = travelState(previous, previous.elapsed)
      const carry =
        previous.settling && previous.elapsed < 0.128 ? climbCycle(previous, motionStage(previous)) : null
      a.motion = beginClimb(key, at, carry)
      return
    }
    if (key === 'hit' && previous?.pose === 'climb') {
      const at = travelState(previous, previous.elapsed)
      blendIn = { ...at, pose: climbCycle(previous, motionStage(previous)) }
      a.motion = null
      for (let i = waiting.length - 1; i >= 0; i--)
        if (waiting[i] === 'up' || waiting[i] === 'down') waiting.splice(i, 1)
    }
    if (a.motion) {
      // A queued change of side followed by a jump must survive a quick slam.
      if (
        waiting.length < 2 ||
        (waiting.length === 2 && key === 'hit' && waiting.every((k) => k === 'left' || k === 'right'))
      )
        waiting.push(key)
      else waiting[waiting.length - 1] = key
      return
    }
    const l = a.lane,
      y = a.y
    const hor = key === 'right' || key === 'left',
      hit = key === 'hit'
    const target = hor ? clamp(0, l + (key === 'right' ? 1 : -1), 5) : l
    if (hor && target === l) return
    for (const e of a.effects) if (e.b !== null && e.leave == null) e.leave = e.age
    if (isVertical(key)) {
      a.motion = beginClimb(key)
      return
    }
    const ty = hor ? y : Math.min(lastGrip, y + 78)
    const vy = blendIn?.vy || 0
    const prep = !hit ? 0 : blendIn ? Math.max(0, -vy / 1310) : allowedAnim() ? 0.058 : 0
    const wrap = hor && pole(l) === pole(target)
    const dur = hor ? (wrap ? 0.232 : 0.298) : prep + 0.101 + (0.182 * (ty - y)) / 78
    if (hit) a.fired = a.age
    a.motion = { l, target, y, ty, prep, dur, elapsed: 0, wrap, blendIn, pose: hor ? 'jump' : 'slide' }
    if (hor) {
      const run = previous?.pose === 'climb' ? previous : null
      Object.assign(a.motion, { rail: y, run, diagonal: !!run, aligned: false })
    }
  }
  const rolls = new Map(),
    chords = new Set()
  function checkButtons() {
    const active = [...contacts.values()]
    const vertical = active.filter(isVertical).pop()
    if (vertical) for (const [id, k] of contacts) if (k === 'left' || k === 'right') chords.add(id)
    let dir = vertical || ''
    if (!dir) for (const [id, k] of contacts) if (k !== 'hit' && !chords.has(id)) dir = k
    if (dir !== held) {
      held = dir
      repeated = 0
    }
    for (const roll of rolls.values()) if (roll.side) active.push(roll.side)
    pressed = active
  }
  function press(key, id = 'key:' + key) {
    if (mode !== 'play' || contacts.get(id) === key) return
    contacts.delete(id)
    contacts.set(id, key)
    checkButtons()
    move(key)
  }
  function release(id) {
    rolls.delete(id)
    chords.delete(id)
    if (contacts.delete(id)) checkButtons()
  }
  function motionStage(m) {
    return saturate((m.elapsed - m.prep) / (m.dur - m.prep))
  }
  const isVertical = (k) => k === 'up' || k === 'down'
  const climbSpeed = 66,
    accel = 1120,
    decel = 900,
    period = 18.6,
    contact = 0.405
  // A hold has just one acceleration and one stop, no matter how many
  // times the paws trade places. Times are solved analytically.
  function setCourse(m, length) {
    const v0 = m.entry,
      peak = Math.min(climbSpeed, Math.sqrt((2 * length + (v0 * v0) / accel) / (1 / accel + 1 / decel)))
    m.peak = peak
    m.ramp = (peak - v0) / accel
    m.stop = peak / decel
    const run = Math.max(0, length - (v0 + peak) * m.ramp * 0.5 - peak * m.stop * 0.5)
    m.dur = m.ramp + run / peak + m.stop
    m.ty = m.y + m.dir * length
    m.fade = Math.max(m.elapsed, m.dur - Math.min(0.112, m.dur * 0.48))
  }
  function beginClimb(key, carried = null, settling = null, y = game.y) {
    const l = game.lane,
      dir = key === 'up' ? -1 : 1
    const range = dir < 0 ? y - 98 : lastGrip - y
    if (range < 0.0001) return null
    const hold = held === key
    const m = {
      l,
      target: l,
      pose: 'climb',
      key,
      dir,
      y,
      hold,
      prep: 0,
      elapsed: 0,
      entry: Math.min((carried?.vy || 0) * dir, Math.sqrt(2 * decel * range)),
      phase0: carried?.track ?? (dir > 0 ? 0.48 : 0),
      weight: carried?.weight || 0,
      gaze: carried?.gaze || 0,
      settling,
    }
    setCourse(m, hold ? range : Math.min(17, range))
    return m
  }
  function travelState(m, t) {
    t = clamp(0, t, m.dur)
    const remain = m.dur - t
    let v, d
    if (t < m.ramp) {
      v = m.entry + accel * t
      d = (v + m.entry) * t * 0.5
    } else if (remain < m.stop) {
      v = decel * remain
      d = (m.ty - m.y) * m.dir - v * remain * 0.5
    } else {
      v = m.peak
      d = (m.entry + v) * m.ramp * 0.5 + v * (t - m.ramp)
    }
    const easeIn = span(t, 0, Math.min(0.103, m.dur * 0.44))
    const easeOut = 1 - span(t, m.fade, m.dur)
    const weight = mix(m.weight, 1, easeIn) * easeOut
    const gaze = mix(m.gaze, m.dir, span(t, 0, Math.min(0.143, m.dur * 0.54))) * easeOut
    return { y: m.y + d * m.dir, vy: v * m.dir, weight, gaze, track: m.phase0 - (d * m.dir) / period }
  }
  function coast(m, transferring = false) {
    m.hold = false
    if (m.dur - m.elapsed <= m.stop + 0.0001) return
    const v = travelState(m, m.elapsed).vy * m.dir
    const dist = (travelState(m, m.elapsed).y - m.y) * m.dir + Math.max(0, v) ** 2 / (2 * decel)
    const limit = (m.ty - m.y) * m.dir
    const target = Math.min(
      limit,
      Math.max(transferring ? 1 : waiting.length && !isVertical(waiting[0]) ? 1 : 17, dist),
    )
    if (target < limit - 0.00001) setCourse(m, target)
  }
  // During contact the vertical distance gained by the torso is exactly
  // cancelled at the paw. The return arc has a matching tangent at both ends.
  function pawArc(track, offset) {
    const p = track + offset - Math.floor(track + offset)
    const r = saturate((p - contact) / (1 - contact))
    return { y: ((p - 0.5 * contact - sweep(r)) * period * ratio) / 0.303, lift: Math.sin(Math.PI * r) ** 2 }
  }
  function pawCycle({ track, weight: w, gaze }) {
    const a = pawArc(track, 0.744),
      b = pawArc(track, 0.244)
    const c = pawArc(track, 0.141),
      d = pawArc(track, 0.641)
    const angle = track * 2 * Math.PI,
      turn = Math.cos(angle - 2.45)
    const swing = w * Math.sin(angle - 1.13)
    const handY = w * (a.y - 15.8),
      footY = w * (c.y + 12.6)
    return {
      active: w,
      release: w * a.lift,
      fold: w * c.lift,
      swing,
      gaze,
      handY,
      footY,
      otherHand: w * (b.y - 8),
      otherFoot: w * (d.y + 8),
      backPalm: w * b.lift,
      backHeel: w * d.lift,
      handX: w * (3.8 - 19 * a.lift),
      footX: w * (4 - 20 * c.lift),
      nod: w * (2.6 * Math.cos(angle - 0.88) - 1.1 * Math.sin(2 * angle + 0.67)),
      shift: w * (3.6 + 1.25 * turn),
      tilt: w * (-0.027 - 0.041 * Math.sin(angle - 0.26)),
      squash: (handY - footY) * 0.00056 + 0.009 * w,
    }
  }
  function climbCycle(m, u) {
    const at = travelState(m, u * m.dur)
    const pose = pawCycle(at)
    if (m.settling && m.elapsed < 0.128) {
      const from = m.settling,
        k = 1 - span(m.elapsed, 0, 0.128)
      for (const id of ['handX', 'handY', 'footX', 'footY', 'nod', 'shift', 'tilt', 'squash'])
        pose[id] = mix(pose[id], from[id], k)
      for (const id of ['glide', 'flutter', 'brake', 'focus']) pose[id] = (from[id] || 0) * k
    }
    return pose
  }
  function downhill(m, u) {
    const ready = m.prep ? sweep(m.elapsed / m.prep) : 1
    const at = m.blendIn,
      down = at?.vy > 0
    const coil = (at ? (down ? 0.12 : 0.31) : 1) * ready * (1 - span(u, 0, 0.28))
    const glide = span(u, 0, at ? 0.35 : 0.46),
      flutter = Math.sin(94 * m.elapsed + 0.43 * Math.sin(u * 14))
    const press = span(u, 0.39, 0.95)
    const slip = {
      focus: mix(at?.pose.focus || 0, 1, span(m.elapsed, 0, 0.092)),
      glide,
      flutter,
      brake: coil,
      tilt: -0.077 * coil + 0.135 * glide + 0.015 * flutter * glide,
      squash: 0.104 * coil - 0.068 * glide + 0.013 * glide * flutter,
      nod: 7 * coil + glide * (3 + 1.9 * flutter),
      shift: -2.8 * coil + 7.2 * glide + press * 1.7,
      handX: coil * 1.5 + glide * 8,
      handY: -coil * 8 - glide * (38 + flutter * 3),
      footX: coil * 3 + glide * (5 + 4 * press),
      footY: -12 * coil + glide * (23 + 4 * press + 2 * flutter),
    }
    if (at && m.elapsed < 0.166) {
      // Keep the planted paw still while the other finishes its arc.
      // The shoulder transfers the load before the knees ease out.
      const t = m.elapsed,
        tail = 1 - span(t, 0, 0.166)
      const hand = span(t, 0, 0.114),
        leg = span(t, 0.026, 0.166),
        chest = span(t, 0, 0.145)
      const track = at.track - (at.vy * 0.042 * (1 - Math.exp(-t / 0.042))) / period
      const next = pawCycle({ ...at, track }),
        old = pawCycle(at)
      const shape = (slip.gait = {})
      for (const key of Object.keys(next)) shape[key] = (at.pose[key] + next[key] - old[key]) * tail
      for (const k of ['handX', 'handY', 'footX', 'footY', 'nod', 'shift', 'tilt', 'squash']) {
        const blend = k.startsWith('hand') ? hand : k.startsWith('foot') ? leg : chest
        slip[k] = mix(at.pose[k] + next[k] - old[k], slip[k], blend)
      }
      slip.glide = mix(at.pose.glide || 0, glide, chest)
      slip.flutter = mix(at.pose.flutter || 0, flutter, chest)
      slip.brake = mix(at.pose.brake || 0, coil, chest)
    }
    return slip
  }
  function regrip(m, u) {
    const p = m.touch,
      d = m.win ? 1 - span(u, 0.018, 0.34) : 1 - span(u, 0, 1)
    const brake = Math.sin(Math.PI * span(u, 0, m.win ? 0.27 : 1))
    const gait = p.gait ? Object.fromEntries(Object.entries(p.gait).map(([k, v]) => [k, v * d])) : null
    const reach = m.win ? span(u, 0.49, 0.79) * (1 - span(u, 0.79, 1)) : 0
    return {
      gait,
      glide: p.glide * d,
      flutter: p.flutter * d,
      shift: p.shift * d + reach * 2.3,
      focus: mix(p.focus, m.win ? 1 : 0, span(u, 0, 0.17)) * (1 - span(u, 0.14, 0.44)),
      handY: p.handY * d - 19 * reach,
      handX: p.handX * d,
      footY: p.footY * d - brake * 7 + 9 * reach,
      footX: p.footX * d,
      brake,
      nod: d * p.nod + brake * 6,
      tilt: p.tilt * d,
      squash: p.squash * d + brake * 0.114,
    }
  }
  function crossClimb(m, u, dt) {
    const run = m.run
    if (!run) return
    if (run.hold && held !== run.key) coast(run, true)
    run.elapsed = Math.min(run.dur, run.elapsed + dt)
    const grab = m.wrap ? 0.728 : 0.691
    if (!m.aligned && u >= 0.355 && u <= 0.51) {
      // Rephase only in the air. The leading paw will have zero ground
      // velocity when it meets the stalk, in both climbing directions.
      const at = travelState(run, run.elapsed + grab * m.dur - m.elapsed)
      const phase = (run.dir < 0 ? 0 : contact) - 0.744
      run.phase0 += phase - at.track + Math.round(at.track - phase)
      m.aligned = true
    }
    m.rail = travelState(run, run.elapsed).y
    if (run.elapsed >= run.dur) {
      m.rail = run.ty
      m.run = null
    }
  }
  function crossingPose(m, u) {
    if (!m.run) return null
    const leave = 1 - span(u, 0.012, 0.267),
      arrive = span(u, 0.515, 0.93)
    const weight = leave + arrive
    const gait = climbCycle(m.run, motionStage(m.run))
    const reach = 1 - span(u, 0.017, 0.235) + span(u, 0.52, m.wrap ? 0.744 : 0.69)
    const push = 1 - span(u, 0.084, 0.316) + span(u, 0.678, m.wrap ? 0.939 : 0.902)
    if (weight + reach + push < 0.00001) return null
    for (const k of Object.keys(gait)) {
      const hand = k === 'handX' || k === 'handY' || k === 'release'
      const leg = k === 'footX' || k === 'footY' || k === 'fold'
      gait[k] *= hand ? reach : leg ? push : weight
    }
    return gait
  }
  function transfer(m, u) {
    const a = m.l,
      b = m.target,
      dir = b - a,
      from = -side(a),
      toward = -side(b),
      wrap = m.wrap
    const v = saturate((u - 0.125) / 0.67),
      travel = span(u, m.diagonal ? 0.039 : 0.093, m.diagonal ? 0.772 : 0.825)
    const spring = Math.sin(Math.PI * span(u, 0.686, 1))
    const preload = Math.sin(Math.PI * span(u, 0, 0.218))
    const peak = Math.sin(Math.PI * v)
    const depth = wrap ? Math.sin(travel * Math.PI) : 0
    const x =
      mix(anchorX(a), anchorX(b), travel) +
      dir * ((wrap ? -0.95 : -2.8) * preload + (wrap ? 0.85 : 2.5) * spring)
    const rise = Math.min(m.y - 94, wrap ? 4.7 : 16.3)
    const rail = m.rail ?? m.y
    const arc = Math.sin(Math.PI * saturate(u / (wrap ? 0.728 : 0.691))) ** 2
    const riseOffset = m.diagonal
      ? -(wrap ? 0.95 : 2.73) * arc
      : (wrap ? 1 : 2.55) * preload - rise * 4 * v * (1 - v) + (wrap ? 1.05 : 2.5) * spring
    const y = clamp(94, rail + riseOffset, lastGrip)
    const arm =
      from * (1 - span(u, wrap ? 0.13 : 0.04, wrap ? 0.515 : 0.33)) +
      toward * span(u, wrap ? 0.48 : 0.405, wrap ? 0.86 : 0.71)
    const leg =
      from * (1 - span(u, wrap ? 0.185 : 0.14, wrap ? 0.57 : 0.44)) +
      toward * span(u, wrap ? 0.57 : 0.553, wrap ? 0.941 : 0.886)
    const yaw = mix(from, toward, span(u, 0.143, 0.704))
    const trail = mix(from, toward, wrap ? span(u, 0.32, 0.97) : span(u, 0.026, 0.576))
    const look = mix(from, dir, span(u, 0, 0.23)) * (1 - span(u, 0.61, 0.96)) + toward * span(u, 0.61, 0.96)
    const tilt = dir * ((wrap ? 0.105 : 0.172) * peak - (wrap ? 0.048 : 0.092) * spring - 0.072 * preload)
    const squash =
      (wrap ? 0.042 : 0.086) * preload - (wrap ? 0.013 : 0.063) * peak + (wrap ? 0.036 : 0.097) * spring
    const closeness = 1 + 0.108 * depth + 0.044 * peak * (wrap ? 0 : 1)
    const wind = dir * peak * (wrap ? 0.5 : 1)
    const tuck = peak * (wrap ? 0.18 : 1)
    const nod = preload * 4.8 + spring * 4
    const open = 1 - (Math.abs(arm) + Math.abs(leg)) * 0.5
    return {
      u,
      wrap,
      dir,
      x,
      y,
      depth,
      arm,
      leg,
      yaw,
      trail,
      look,
      wind,
      tuck,
      nod,
      tilt,
      squash,
      closeness,
      turn: depth,
      peak,
      open,
    }
  }
  function movementCues(m, start, end) {
    const passed = (p) => start < p && end >= p
    const x = bugX(m.l),
      to = bugX(m.target)
    if (m.pose === 'jump') {
      if (m.wrap) {
        if (passed(0.095)) playFx('wrap', x, to)
        if (passed(0.728)) playFx('grip', to)
      } else {
        if (passed(0.117)) playFx('push', x)
        if (passed(0.245)) playFx('sail', x, to)
        if (passed(0.691)) playFx('catch', to)
        if (passed(0.885)) playFx('set', to)
      }
    } else if (m.pose === 'climb' && Math.abs(m.ty - m.y) > 2) {
      const last = travelState(m, start * m.dur),
        cur = travelState(m, end * m.dur)
      const up = cur.track > last.track
      const crosses = (offset) =>
        up
          ? Math.floor(last.track + offset) < Math.floor(cur.track + offset)
          : Math.ceil(last.track + offset - contact) > Math.ceil(cur.track + offset - contact)
      if (crosses(0.744)) playFx('palm', x)
      if (crosses(0.141)) playFx('sole', x)
      if (!up && crosses(0.215)) playFx('scuff', x)
    } else if (m.pose === 'recoil' && m.win && passed(0.85)) playFx('grip', x)
  }
  function motionStep(dt) {
    const a = game,
      m = a.motion
    if (!m) {
      if (waiting.length) move(waiting.shift())
      return
    }
    if (m.pose === 'climb' && m.hold && (held !== m.key || waiting.length)) coast(m)
    const before = motionStage(m)
    m.elapsed += dt
    const u = motionStage(m)
    movementCues(m, before, u)
    if (m.pose === 'jump') {
      crossClimb(m, u, dt)
      const traj = transfer(m, u)
      a.lane = u < 0.51 ? m.l : m.target
      a.y = traj.y
      if (m.caught == null && u >= (m.wrap ? 0.728 : 0.691)) m.caught = m.rail
    } else if (m.pose === 'slide') {
      const from = a.y
      const vy = m.blendIn?.vy || 0
      const up = m.blendIn ? -vy * m.prep * 0.5 : m.prep ? Math.min(7, Math.max(0, m.y - 94)) : 0
      if (m.elapsed < m.prep) {
        const q = m.elapsed / m.prep
        a.y = m.y - up * (m.blendIn ? q * (2 - q) : sweep(q))
      } else {
        const dist = m.ty - m.y + up,
          spanTime = m.dur - m.prep
        const launch = m.blendIn ? clamp(0, (vy * spanTime) / Math.max(0.001, dist), 1) : 0.215
        const exit = clamp(0, (climbSpeed * spanTime) / Math.max(0.001, dist), 1)
        const tail = saturate((u - 0.76) / 0.24)
        const path = launch * u + (1 - launch) * u * u + 0.24 * (2 - launch - exit) * tail * tail * (1 - tail)
        a.y = mix(m.y - up, m.ty, path)
      }
      if (u > 0 && a.y > from) rubBamboo(m, from, a.y, dt)
    } else if (m.pose === 'recoil') {
      const height = m.win ? (m.gold ? 30 : 24) : 3
      const ease = saturate((u - 0.73) / 0.27)
      const v = u + 0.27 * ease * ease * (1 - ease)
      const lift = height * 4 * v * (1 - v) * (1.26 - 0.82 * v)
      a.y = Math.max(98, mix(m.y, m.ty, 1 - (1 - v) ** 3) - lift)
    } else a.y = travelState(m, m.elapsed).y
  }
  function bounce(a, win, gold = false) {
    const y = a.y,
      l = a.lane,
      up = win ? 11 : 4
    const touch = downhill(a.motion, motionStage(a.motion))
    endRub()
    if (!win) {
      playFx('brake', bugX(l))
      const key = waiting[0] || held
      if (isVertical(key) && (key === 'up' ? y > 98 : y < lastGrip)) {
        if (waiting.length) waiting.shift()
        a.motion = beginClimb(key, { vy: key === 'down' ? climbSpeed : 0 }, touch)
        return
      }
    }
    a.motion = {
      l,
      target: l,
      y,
      ty: Math.max(98, y - up),
      prep: 0,
      dur: win ? (gold ? 0.282 : 0.25) : 0.139,
      elapsed: 0,
      pose: 'recoil',
      win,
      gold,
      touch,
    }
  }
  function poof(x, y, num, b) {
    const s = x < 108 ? 1 : -1,
      far = s > 0 ? 234 - x : x + 18
    const cap = Math.max(22, y - 87)
    const height = Math.min(cap, (b === 1 ? 88 : 69) + Math.min(game.chain, 4) * 2)
    const life = 0.65 + Math.min(0.13, (far - 120) / 600)
    game.effects.push({
      x,
      y,
      num,
      b,
      age: 0,
      s,
      far,
      height,
      life,
      hold: b === 1 ? 0.102 : 0.078,
      seed: game.bounces * 1.731 + game.age,
    })
  }
  function spawn() {
    const a = game,
      candidates = []
    for (let l = 0; l < 6; l++) {
      if (!a.bugs.some((b) => b.l === l && b.y > floorY - 96) && !(a.y > floorY - 59 && a.lane === l))
        candidates.push(l)
    }
    if (!candidates.length) return
    const near = candidates.filter((l) => Math.abs(l - a.lane) < 2)
    const opts = near.length && Math.random() < 0.68 ? near : candidates
    const l = opts[Math.floor(Math.random() * opts.length)],
      t = ++a.spawnNo % 5 === 0 ? 1 : 0
    a.bugs.push({ l, t, y: floorY, v: Math.min(35, 16 + Math.random() * 6 + a.age * 0.25 + t * 3) })
  }
  function tick(dt) {
    const a = game
    for (const e of a.effects) e.age += dt
    if (a.effects.length) a.effects = a.effects.filter((e) => e.age < 1.04)
    impact = Math.max(0, impact - dt)
    if (freeze > 0) {
      freeze = Math.max(0, freeze - dt)
      return
    }
    a.time = Math.max(0, a.time - dt)
    a.age += dt
    a.guard = Math.max(0, a.guard - dt)

    if (a.time === 0) {
      finish('time')
      return
    }
    if (held) {
      repeated += dt
      if ((isVertical(held) || repeated > 0.29) && !a.motion && !waiting.length) move(held)
    }
    motionStep(dt)
    a.next -= dt
    if (a.next <= 0) {
      if (a.bugs.length < 8) spawn()
      a.next = Math.max(0.8, 1.68 - a.age * 0.014)
    }
    if (a.pickup) {
      const p = a.pickup
      p.y += dt * 17
      if (Math.abs(a.y - p.y) < 22 && p.l === a.lane) {
        a.time = Math.min(99, a.time + 5)
        poof(bugX(p.l), p.y, '+5', null)
        playFx('pickup', bugX(p.l))
        a.pickup = null
      } else if (p.y > floorY - 3) a.pickup = null
    } else if ((a.watchIn -= dt) <= 0) {
      a.pickup = { l: clamp(0, a.lane + (a.lane > 2 ? -1 : 1), 5), y: 80 }
      a.watchIn = 8
    }
    for (const b of a.bugs) {
      b.y -= b.v * dt
      if (b.l !== a.lane || b.y < 74) continue
      const dy = b.y - a.y
      if (a.motion?.pose === 'slide' && dy >= -3 && dy <= 25 && a.motion.elapsed >= a.motion.prep) {
        a.y = clamp(98, a.y + clamp(-2, b.y - a.y - 23, 3), lastGrip)
        bounce(a, true, !!b.t)
        playFx(b.t ? 'gold' : 'hit', bugX(b.l))
        if (allowedAnim()) {
          impact = 0.33
          freeze = b.t ? 0.102 : 0.078
        }
        a.chain = a.age < a.expire ? a.chain + 1 : 1
        a.expire = a.age + 3.1
        const bonus = (10 + Math.min(4, a.chain - 1) * 5) * (b.t ? 2 : 1)
        a.score += bonus
        a.bounces++
        poof(bugX(b.l), b.y, '+' + bonus, b.t)
        b.off = true
      } else if (Math.abs(dy) < 20 && !a.guard && a.motion?.pose !== 'jump' && a.motion?.pose !== 'slide') {
        playFx('hurt', bugX(b.l))
        a.life--
        b.off = true
        a.guard = 1.45
        a.chain = 0
        a.expire = 0
        poof(bugX(b.l), b.y, '', null)

        if (a.life === 0) {
          finish('loss')
          return
        }
      }
    }

    a.bugs = a.bugs.filter((b) => b.y > 72 && !b.off)
    if (a.motion && a.motion.elapsed >= a.motion.dur) {
      const m = a.motion
      a.y = m.pose === 'jump' ? m.rail : m.ty
      a.lane = m.target
      if (m.pose === 'slide') bounce(a, false)
      else {
        a.motion = m.run || null
        if (a.motion) a.motion.l = a.motion.target = m.target
        if (waiting.length) move(waiting.shift())
        else if (!a.motion && (m.pose === 'recoil' || m.pose === 'jump') && isVertical(held)) move(held)
      }
    }
  }
  // 坐标相对方向盘中心归一化到 [-.5, .5]，拇指压住上下键时可以左右摆动。
  function pad(id, x, y, initial = false, key = '') {
    if (mode !== 'play') return
    const r = rolls.get(id)
    if (!initial && r) {
      if (Math.abs(x) > 0.66 || Math.abs(y) > 0.73) return release(id)
      if (Math.abs(x) > 0.204 && Math.abs(x - r.start) > 0.115) {
        const dir = x < 0 ? 'left' : 'right'
        if (r.side !== dir) {
          r.side = dir
          checkButtons()
          move(dir)
        }
      } else if (Math.abs(x) < 0.134) {
        if (r.side) {
          r.side = ''
          checkButtons()
        }
        if (Math.abs(y) > 0.159) {
          r.start = x
          press(y < 0 ? 'up' : 'down', id)
        }
      }
      return
    }
    const prev = contacts.get(id)
    const cross = prev === 'right' || prev === 'left'
    if (Math.abs(x) > 0.55 || Math.abs(y) > 0.55) return release(id)
    if (!key) {
      if (Math.abs(x) > (cross ? 0.157 : 0.183)) key = x < 0 ? 'left' : 'right'
      else if (!initial && Math.abs(y) < 0.13) {
        if (!cross && prev && Math.abs(y) > 0.055) return
        return release(id)
      } else key = y < 0 ? 'up' : 'down'
    }
    if (isVertical(key)) rolls.set(id, { start: x, side: '' })
    press(key, id)
  }
  // 仅在场地内起手的手势参与识别，方向盘和坐击键使用独立触点。
  function field(type, id, x, y, height) {
    if (mode !== 'play') return
    if (type === 'start') {
      if (!gesture) gesture = { id, x, y, local: (y * 790) / height / ratio + topY, wait: 0.245 }
      return
    }
    if (gesture?.id !== id) return
    const dx = x - gesture.x,
      dy = y - gesture.y
    if (type !== 'cancel') {
      if (gesture.climbing && !gesture.fired) {
        if (Math.abs(dx) < 11) gesture.side = ''
        if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy) * 1.22) {
          const dir = dx < 0 ? 'left' : 'right'
          if (gesture.side !== dir) {
            gesture.side = dir
            move(dir)
          }
        } else if (!gesture.side && dy >= 29 && dy >= Math.abs(dx) * 1.18) {
          gesture.fired = true
          release('climb')
          move('hit')
        }
      } else if (Math.hypot(dx, dy) > 10) gesture.wait = null
      if (type === 'move') return
      if (!gesture.climbing) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 11) move('up')
        else if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left')
        else move(dy > 0 ? 'hit' : 'up')
      }
    }
    release('climb')
    gesture = null
  }
  function advance(seconds) {
    let dt = clamp(0, seconds, 0.12)
    if (allowedAnim()) clock += dt
    cheer = Math.max(0, cheer - dt * 1.38)
    if (mode !== 'play') return
    if (gesture && gesture.wait != null && (gesture.wait -= dt) <= 0) {
      gesture.wait = null
      gesture.climbing = true
      press(gesture.local < game.y ? 'up' : 'down', 'climb')
    }
    if (intro < 1) intro = Math.min(1, intro + dt / 0.59)
    // 碰撞和踩中竹节按 10ms 以内的步长判定，掉帧也不会直接穿过虫子。
    else if (started)
      while (dt > 0 && mode === 'play') {
        const step = Math.min(dt, 0.01)
        tick(step)
        dt -= step
      }
  }
  fresh()
  return {
    get game() {
      return game
    },
    get mode() {
      return mode
    },
    get clock() {
      return clock
    },
    get started() {
      return started
    },
    get intro() {
      return intro
    },
    get impact() {
      return impact
    },
    get cheer() {
      return cheer
    },
    get pressed() {
      return pressed
    },
    reducedMotion,
    allowedAnim,
    motionStage,
    transfer,
    climbCycle,
    crossingPose,
    downhill,
    regrip,
    fresh,
    start,
    advance,
    press,
    release,
    move,
    pad,
    field,
    clearHeld,
    greet() {
      if (mode === 'ready') cheer = 1
    },
  }
}
module.exports = { createEngine }
