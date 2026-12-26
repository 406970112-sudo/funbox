// Physics runs on the original 240 × 458 playing field, independently of screen pixels.
const { abs, floor, round, min, max, PI, sin, cos } = Math
const clamp = (n, lower, upper) => max(lower, min(upper, n))
const limits = { edge: 15, ceiling: 80, bottom: 394 },
  step = 1 / 120
const bullseye = (s, p) => p.kind === 'grass' && p.f > s.level && abs(s.x - (p.x + p.w * 0.5)) <= 9
function emitPlay(s, type, value) {
  s.events.push({ type, value })
}
function giveLoot(s, id) {
  if (!Object.prototype.hasOwnProperty.call(s.buffs, id)) return
  s.buffs[id] = id === 'magnet' || id === 'star' ? 8 : id === 'clock' ? 6 : 1
  emitPlay(s, 'loot', id)
}
function levelPlan() {
  const list = [],
    pool = ['shield', 'magnet', 'star', 'clock', 'wing']
  const rnd = (a, b) => a + floor(Math.random() * (b - a + 1))
  const choose = (a) => a[rnd(0, a.length - 1)]
  function add(f, center, w, kind = 'grass', money = 0, id = '') {
    const y = 145 + (f - 1) * 56,
      x = round(center - w / 2),
      cx = x + w / 2
    const reward = f % 10 === 0 && f < 100
    if (reward) money = 2
    const spacing = id || reward ? min(24, w * 0.36) : 0
    const coins = Array.from({ length: money }, (_, i) => ({
      x: cx + (spacing ? (i ? spacing : -spacing) : (i - (money - 1) / 2) * 15),
      y: y - 16,
      used: false,
    }))
    const p = { f, x, w, y, kind, dir: cx < 120 ? 1 : -1, coins, gone: false, timer: -1, pulse: 0 }
    if (id) p.loot = { id, x: cx, y: y - 17, used: false }
    list.push(p)
  }
  add(1, 120, 88)
  add(2, 49, 78, 'grass', 2, 'magnet')
  add(2, 191, 78, 'grass', 2, 'shield')
  add(3, 120, 94, 'grass', 3)
  add(4, 47, 77, 'belt', 2, 'clock')
  add(4, 190, 74, 'grass', 2, 'star')
  add(5, 101, 82, 'grass', 2)
  add(5, 201, 51, 'spike')
  add(6, 50, 73, 'crumble', 2)
  add(6, 193, 73, 'grass', 2, 'wing')
  // A central landing connects every pair of split rows. The inner edge
  // of either side always lies within one fall of the central platform.
  let nextDrop = rnd(9, 11),
    lastDrop = 'wing',
    lastRisk = '',
    lastCentral = ''
  for (let f = 7; f < 100; f++) {
    const stage = floor(f / 20),
      chest = f % 10 === 0
    let id = ''
    if (f >= nextDrop && !chest) {
      id = choose(pool.filter((key) => key !== lastDrop))
      lastDrop = id
      nextDrop = f + rnd(4, 6)
    }
    if (f % 2 === 0) {
      const w = 73 - 4 * stage,
        side = rnd(0, 1)
      const hazard = choose(['crumble', 'belt', 'spring', 'spike'].filter((key) => key !== lastRisk))
      if (!chest) lastRisk = hazard
      const safe = chest || f < 20 || id || rnd(0, 3) ? 'grass' : 'belt'
      for (let i = 0; i < 2; i++) {
        const kind = i === side ? safe : chest ? 'grass' : hazard
        const width = w + rnd(-4, 4) + (chest ? 5 : 0)
        const center = max(Math.ceil(width / 2) + 2, rnd(39, 54))
        const item = i === side ? id : ''
        add(f, i ? 240 - center : center, width, kind, kind === 'spike' ? 0 : item ? 2 : rnd(1, 2), item)
      }
    } else {
      const shift = 10 + stage,
        mid = 120 + rnd(-shift, shift)
      let kind = 'grass'
      if (!id && lastCentral === 'grass' && f % 10 !== 9 && rnd(0, 9) < 4 + stage) {
        kind = choose(['belt', 'crumble', 'spring'])
      }
      lastCentral = kind
      add(f, mid, 90 - 4 * stage + rnd(-5, 4), kind, id ? 2 : rnd(1, 3), id)
    }
  }
  add(100, 120, 226, 'goal', 5)
  return list
}
function fresh(starter = '') {
  const boards = levelPlan()
  const s = {
    boards,
    origin: 0,
    slot: 0,
    x: 120,
    y: 145,
    vy: 0,
    dir: 1,
    standing: boards[0],
    level: 1,
    hp: 5,
    coins: 0,
    t: 0,
    cam: 0,
    immune: 0,
    flash: 0,
    buffs: { magnet: 0, star: 0, shield: 0, clock: 0, wing: 0 },
    picked: 0,
    events: [],
    combo: 0,
    maxCombo: 0,
    perfect: 0,
    chest: 0,
    lastChest: 0,
    jumpFrom: 145,
    grace: null,
    graceUntil: 0,
    brief: 0,
    walk: 0,
    dust: [],
    pickups: [],
    landing: 0,
    kick: 0,
    lean: 0,
    waiting: true,
    reason: '',
    done: false,
  }
  if (starter) giveLoot(s, starter)
  return s
}
function burst(s, x, y, style, n = 6) {
  for (let i = 0; i < n && s.dust.length < 42; i++) {
    const side = i % 2 ? 1 : -1,
      u = floor(i / 2),
      a = (PI * 2 * i) / n - 0.38,
      r = 24 + ((i * 17) % 26)
    let dx = cos(a) * r,
      dy = sin(a) * r - 17,
      length = 0.28 + 0.036 * u,
      spread = 0,
      size = 1.45 + ((i * 11) % 5) * 0.21
    if (style === 'cloud' || style === 'spring') {
      spread = side * (4 + u * 2)
      dx = side * (22 + u * 17)
      dy = -22 - u * 9
      length = 0.22 + 0.039 * u
      size = 2.7 - 0.56 * u
    } else if (style === 'crumb') {
      spread = (i / n - 0.5) * 54
      dx = side * (4 + u * 4)
      dy = -9 - ((i * 7) % 24)
      size = 2.5
    } else if (style === 'coin') {
      length = 0.23 + 0.02 * u
      size = 2.2
    } else if (style === 'hit') {
      size = 2.8
    }
    s.dust.push({ style, x: x + spread, y, dx, dy, size, length, life: length, phase: a })
  }
}
function takeCoin(s, a) {
  emitPlay(s, 'money')
  a.used = true
  s.picked++
  s.coins += s.buffs.star ? 2 : 1
  const y = a.y - s.cam
  const side = a.x < 140 ? -1 : 1
  const bend = side * min(35, side < 0 ? a.x * 0.72 : (240 - a.x) * 0.72)
  const pull = s.buffs.magnet && Math.hypot(a.x - s.x, a.y - s.y + 14) > 21 ? 0.19 : 0
  s.pickups.push({ x: a.x, y, bend, age: 0, pull, length: 0.32 + y * 0.00048 + pull })
  burst(s, a.x, a.y, 'coin', 4)
  if (s.picked % 5 === 0 && s.hp < 5) {
    s.hp++
    s.brief = 0.7
    emitPlay(s, 'heal')
  }
}
function harm(s, points) {
  if (s.immune > 0) return
  s.immune = 1.05
  if (s.buffs.shield) {
    s.buffs.shield = 0
    emitPlay(s, 'blocked')
    burst(s, s.x, s.y - 14, 'spring', 6)
    return
  }
  const loss = min(s.hp, points)
  s.hp -= loss
  s.combo = 0
  s.flash = 0.24
  emitPlay(s, 'hurt', loss)
  burst(s, s.x, s.y - 14, 'hit', 8)
  if (!s.hp) {
    s.done = true
    s.reason = '爱心用完了'
  }
}
function wingSave(s) {
  let safe = null,
    score = Infinity
  for (let i = s.slot; i < s.boards.length; i++) {
    const p = s.boards[i],
      y = p.y - s.cam
    if (y > 346) break
    if (y < 116 || p.gone || (p.kind !== 'grass' && p.kind !== 'belt')) continue
    const cost =
      abs(227 - y) +
      abs(s.x - p.x - p.w / 2) * 0.24 +
      (p.f > s.level ? 100 : 0) +
      (p.kind === 'belt' ? 24 : 0)
    if (cost < score) {
      safe = p
      score = cost
    }
  }
  if (!safe) return false
  s.buffs.wing = 0
  s.x = safe.x + safe.w / 2
  s.y = safe.y
  s.standing = safe
  s.jumpFrom = s.y
  s.immune = 0.92
  s.kick = 0
  s.lean = 0
  s.vy = 0
  s.landing = 0.22
  s.grace = null
  s.nudgeUntil = 0
  s.nudge = 0
  burst(s, s.x, s.y - 2, 'spring', 6)
  emitPlay(s, 'saved')
  return true
}
function touchBoard(s, p) {
  emitPlay(s, 'step', { kind: p.kind, speed: s.vy })
  const isNew = p.f > s.level,
    hp = s.hp,
    centered = bullseye(s, p)
  s.y = p.y
  s.jumpFrom = p.y
  s.vy = 0
  s.standing = p
  s.level = max(s.level, p.f)
  s.landing = 0.24
  s.grace = null
  if (p.kind !== 'spike') burst(s, s.x, p.y - 1, p.kind === 'spring' ? 'spring' : 'cloud')
  if (p.kind === 'crumble') p.timer = 0.79
  if (p.kind === 'spike') harm(s, 1)
  if (p.kind === 'spring') {
    p.pulse = 0.29
    s.kick = 0.37
    s.vy = -149
    s.standing = null
  }
  if (s.done) return
  if (isNew && hp === s.hp) {
    s.combo++
    s.maxCombo = max(s.maxCombo, s.combo)
    if (centered) {
      s.perfect++
      s.coins++
      burst(s, s.x, s.y - 3, 'coin', 8)
      emitPlay(s, 'perfect', s.perfect)
    }
    if (s.combo % 5 === 0) {
      s.coins += 3
      emitPlay(s, 'combo', s.combo)
    }
  }
  if (p.kind === 'goal') {
    s.done = true
    s.reason = '抵达第 100 层'
  }
  if (isNew && p.f < 100 && p.f % 10 === 0 && p.f > s.lastChest && p.kind === 'grass') {
    s.lastChest = s.chest = p.f
    emitPlay(s, 'chest', s.chest)
  }
}
const hit = (x, p) => x > p.x - 4 && x < p.x + p.w + 4
function tick(s, dir, h) {
  if (s.waiting || s.done || s.chest) return
  s.t += h
  for (const k of ['immune', 'flash', 'brief', 'landing', 'kick']) s[k] = max(s[k] - h, 0)
  for (const k of ['magnet', 'star', 'clock']) {
    const remain = s.buffs[k] - h
    s.buffs[k] = remain > 1e-8 ? remain : 0
  }
  const rel = s.y - s.cam,
    base = 22 + min(27, (s.level - 1) * 0.29)
  const slow = s.buffs.clock ? 1 - 0.48 * clamp((264 - rel) / 70, 0, 1) : 1
  const track = base * slow + clamp((rel - 217) * 0.8, 0, 62)
  // Preserve the next landing when the player descends quickly.
  // Following ends after two gaps so falling off-screen is still possible.
  const follow = s.y - s.jumpFrom <= 112 ? max(0, s.vy) * 0.89 * clamp((rel - 302) / 51, 0, 1) : 0
  s.cam += h * max(track, follow)
  while (s.boards[s.slot] && s.boards[s.slot].y - s.cam < 10) s.slot++
  const initial = s.standing
  if (dir) s.dir = dir
  s.lean += (dir - s.lean) * min(1, h * 19)
  if (dir && initial) s.walk += h
  const shift = initial && initial.kind === 'belt' ? initial.dir * 51 : 0
  s.x = clamp(s.x + (dir * 124 + shift) * h, limits.edge, 240 - limits.edge)
  if (initial && !hit(s.x, initial)) {
    s.standing = null
    emitPlay(s, 'drop')
  }
  const previous = s.y
  if (!s.standing) {
    s.vy = min(258, s.vy + h * 410)
    s.y += s.vy * h
  }
  if (s.grace && s.t > s.graceUntil) s.grace = null
  for (let i = s.slot; i < s.boards.length; i++) {
    const p = s.boards[i]
    if (p.y > s.cam + 488) break
    if (p.gone) continue
    p.pulse = max(0, p.pulse - h)
    if (p.timer >= 0) {
      p.timer -= h
      if (p.timer <= 0) {
        p.gone = true
        emitPlay(s, 'break')
        burst(s, p.x + p.w / 2, p.y, 'crumb', 10)
        if (p === s.standing) s.standing = null
        continue
      }
    }
    const crossing = !s.standing && s.vy > 0 && previous <= p.y && s.y >= p.y
    const lands = (crossing || p === s.grace) && hit(s.x, p)
    if (crossing && !lands && p.kind !== 'spike' && abs(s.x - p.x - p.w / 2) < p.w / 2 + 13) {
      s.grace = p
      s.graceUntil = s.t + 0.069
    }
    if (p.loot && !p.loot.used && (lands || (abs(s.x - p.loot.x) < 15 && abs(s.y - 14 - p.loot.y) < 17))) {
      p.loot.used = true
      giveLoot(s, p.loot.id)
      burst(s, p.loot.x, p.loot.y, 'spring', 5)
    }
    for (const item of p.coins) {
      if (item.used) continue
      const dx = s.x - item.x,
        dy = s.y - 14 - item.y
      if ((abs(dx) < 12 && abs(dy) < 16) || (s.buffs.magnet && dx * dx + dy * dy <= 95 * 95))
        takeCoin(s, item)
    }
    if (lands) {
      touchBoard(s, p)
      if (s.done || s.chest) break
    }
  }
  if (s.y - s.cam < limits.ceiling && !s.done) {
    harm(s, 2)
    s.standing = null
    s.vy = 92
    s.y = s.cam + limits.ceiling + 2
    s.grace = null
  }
  if (s.y - s.cam > limits.bottom && !s.done) {
    s.combo = 0
    if (!s.buffs.wing || !wingSave(s)) {
      s.done = true
      s.reason = '掉出了云海'
    }
  }
  for (const d of s.dust) {
    d.life -= h
    d.dy += h * 110
    d.y += h * d.dy
    d.x += h * d.dx
  }
  for (let i = s.dust.length - 1; i >= 0; i--) if (s.dust[i].life <= 0) s.dust.splice(i, 1)
  for (let i = s.pickups.length - 1; i >= 0; i--) {
    const a = s.pickups[i]
    a.age += h
    if (a.age >= a.length) s.pickups.splice(i, 1)
  }
}

function sceneAt(game, level = game.level) {
  return (game.origin + clamp(floor((level - 1) / 10), 0, 9)) % 10
}

function offers(game) {
  if (!game.chest) return []
  if (!game.offers) {
    const ids = Object.keys(game.buffs).filter((id) => !game.buffs[id] || !['shield', 'wing'].includes(id))
    for (let n = ids.length - 1; n > 0; n--) {
      const k = floor(Math.random() * (n + 1))
      const tmp = ids[k]
      ids[k] = ids[n]
      ids[n] = tmp
    }
    ids.sort((a, b) => Number(!!game.buffs[a]) - Number(!!game.buffs[b]))
    game.offers = ids.slice(0, 3)
  }
  return game.offers
}

function claim(game, id) {
  if (!game.chest || !game.offers?.includes(id)) return false
  giveLoot(game, id)
  game.chest = 0
  game.offers = null
  game.waiting = true
  game.nudgeUntil = 0
  return true
}

module.exports = { fresh, step, tick, sceneAt, offers, claim, hit, bullseye }
