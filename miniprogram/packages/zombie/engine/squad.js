'use strict'

const { ellipsePath } = require('./canvas')
const { gunStyle, skillStyle, sameTone, plans, duets } = require('./catalog')

// 双人控制、默契、互换位置和训练模式。
module.exports = function installSquad(game) {
  const {
    math,
    friendGun,
    friendSkill,
    trialDuo,
    mods,
    p,
    team,
    q,
    sfx,
    duo,
    gold,
    white,
    at,
    cyan,
    enemies,
    clamp,
    dist,
    TAU,
    R,
    c
  } = game
  game.teamGun = friendGun
  game.teamSkill = friendSkill
  game.mateEnergy = 100
  game.faith = trialDuo ? 100 : 20
  let bothShots = 0
  let bothCasts = 0
  let bothUlts = 0
  let protectedTimes = 0
  game.ignoreCross = false
  game.swapWait = 0
  let switchPair = null
  game.lastPlayer = 0
  game.response = 0
  game.answerIn = 0
  game.confirm = 0
  game.standClose = false
  game.netTimer = 0
  let bonusMsg = ''
  let msgTime = 0
  let activeUlt = 0
  let qdx = 0
  let qdy = 0
  game.qu = 0
  game.qv = 0
  function setDuo(g = game.teamGun, s = game.teamSkill, t = game.together) {
    if (!Number.isInteger(g) || g < 0 || g >= 12 || !Number.isInteger(s) || s < 0 || s >= 8) return false
    if (game.teamGun !== g || game.teamSkill !== s || game.together !== t) {
      game.response = game.lastPlayer = game.answerIn = game.confirm = 0
      game.tags.length = 0
    }
    game.teamGun = g
    game.teamSkill = s
    game.together = t
    qdx = qdy = game.qu = game.qv = 0
  }
  function unionGain(kind, e) {
    const h = gunStyle(game.gun, game.teamGun),
      j = skillStyle(game.skill, game.teamSkill),
      bonus = sameTone(h, j) ? 1.25 : 1
    const n = Math.round(
      (kind === '枪械' ? 13 : kind === '技能' ? 34 : kind === '互救' ? 32 : kind === '换位' ? 12 : 6) *
        bonus *
        (mods.oath ? 1.5 : 1)
    )
    if (kind === '枪械') bothShots++
    if (kind === '技能') bothCasts++
    if (kind === '互救') protectedTimes++
    const gain = Math.min(100 - game.faith, n)
    if (game.fuseTime <= 0) game.faith += gain
    if (kind === '技能' || kind === '枪械' || kind === '互救') {
      const name = kind === '枪械' ? plans[h][5] : kind === '技能' ? duets[j][7] : '救援成功'
      if (msgTime <= 0 || kind !== '枪械') {
        msgTime = kind === '枪械' ? 1.25 : 1.7
        bonusMsg = name + (gain > 0 && !game.fuseTime ? '  +' + gain : '')
      }
    }
  }
  function noteCast(who) {
    if (game.response > 0 && game.lastPlayer && game.lastPlayer !== who) {
      const precise =
        !game.answerIn && (game.together || game.lastPlayer === 2) && game.response >= (mods.baton ? 4 : 2)
      game.answerIn = game.response = game.lastPlayer = 0
      game.jointCast(skillStyle(game.skill, game.teamSkill))
      unionGain('技能', p)
      if (precise) {
        game.faith = Math.min(100, game.faith + 20)
        game.stepCD = 0
        game.swapWait = 0
        bonusMsg = '完美接力 · 冲刺换位重置'
        msgTime = 1.8
      }
      if (mods.fountain)
        for (const a of team)
          if (a.hp) {
            game.restore(a, 15)
            a.guard = Math.min(6, a.guard + 1)
          }
      game.feeling(p, 4, 0.88)
      game.feeling(q, 4, 0.88)
      sfx('pickup')
      return
    }
    game.lastPlayer = who
    game.response = mods.baton ? 5 : 3
    if (who === 1 && !game.together && q.hp) game.answerIn = 0.54
  }
  function mateCast() {
    if (game.locked(1) || game.mateEnergy < 100 || !q.hp || !duo || game.status !== 'run') return false
    game.enter()
    game.mateEnergy = 0
    game.feeling(q, 4, 0.8)
    sfx('boom')
    game.relayCast()
    noteCast(2)
    return true
  }
  function ultimate(second = false) {
    if (
      game.locked(0) ||
      game.locked(1) ||
      !duo ||
      !p.hp ||
      !q.hp ||
      game.status !== 'run' ||
      game.faith < 100 ||
      game.fuseTime > 0
    )
      return false
    game.enter()
    if (!game.confirm) {
      game.confirm = game.together ? 3 : 0.48
      game.feeling(p, 4, 0.55)
      return true
    }
    if (!second) return false
    game.confirm = 0
    game.faith = 0
    bothUlts++
    activeUlt = skillStyle(game.skill, game.teamSkill)
    if (trialDuo) practiceMob(true)
    for (const a of team) {
      game.feeling(a, 4, 1.56)
      a.ifr = Math.max(a.ifr, mods.bastion ? 4 : 1.1)
      game.effect('ring', a, gold, 0.5, { radius: 130 })
      game.spark(a, white, 9)
    }
    game.shake = 6
    sfx('boom')
    game.fuseStart(activeUlt)
    if (mods.baton) game.energy = game.mateEnergy = 100
    return true
  }
  function switchLine() {
    if (
      game.locked(0) ||
      game.locked(1) ||
      !duo ||
      game.swapWait > 0 ||
      (!p.hp && !q.hp) ||
      game.status !== 'run'
    )
      return false
    game.enter()
    if (!p.hp || !q.hp) {
      const u = p.hp ? p : q,
        v = p.hp ? q : p
      const spot = game.freePoint(u.x + 25, u.y + 13)
      v.x = spot.x
      v.y = spot.y
      v.pose = game.makePose(v)
      game.restore(v, 42)
      v.ifr = 2
      u.ifr = 1.4
      game.swapWait = 9
      unionGain('互救', v)
      game.effect('ring', u, '#65ffb9', 0.54, { radius: 115 })
      sfx('pickup')
      return true
    }
    const a = at(p.x, p.y),
      b = at(q.x, q.y),
      x = b.x - a.x,
      y = b.y - a.y
    switchPair = { a, b, t: 0 }
    p.x = b.x
    p.y = b.y
    q.x = a.x
    q.y = a.y
    p.route = null
    q.follow = null
    q.route = null
    game.swapWait = (mods.express ? 2.4 : 5.5) * (q.n === 0 ? 0.8 : 1)
    for (const u of team) {
      u.ifr = Math.max(0.56, u.ifr)
      game.effect('ring', u, cyan, 0.32, { radius: 69 })
      u.pose.gait = 0.86
    }
    for (const e of enemies) {
      const d = clamp(((e.x - a.x) * x + (e.y - a.y) * y) / (x * x + y * y || 1), 0, 1)
      if (math.hypot(a.x + x * d - e.x, a.y + y * d - e.y) < 59) {
        e.stopAt = game.elapsed + 0.55
        game.damage(e, mods.express ? 115 : 68, d > 0.5 ? 1 : 0, cyan)
      }
    }
    unionGain('换位', p)
    sfx('boom')
    return true
  }
  function formation() {
    if (game.together || !duo) return
    game.standClose = !game.standClose
    game.effect('ring', q, game.standClose ? '#4fffcd' : cyan, 0.32, { radius: 72 })
  }
  function moveMate(x = 0, y = 0) {
    if (!duo || !Number.isFinite(x) || !Number.isFinite(y)) return false
    const r = Math.max(1, math.hypot(x, y))
    qdx = x / r
    qdy = y / r
    if (x || y) {
      if (game.job) game.jobManual(1)
      if (game.raid?.auto === 1) game.raid.auto = -1
      game.enter()
    }
  }
  function secondWalk(dt) {
    const gap = dist(p, q)
    const f = game.damp(22, dt)
    let [x, y] = game.jobVector(1, dt) || [qdx, qdy]
    if (!game.job && !game.raid && gap > 211 && p.hp) {
      const t = clamp((gap - 211) / 47, 0, 1)
      const a = game.pilotVector(dt, q, p)
      x = x * (1 - t) + a[0] * t * 1.32
      y = y * (1 - t) + a[1] * t * 1.32
    }
    const walkSpeed = [205, 202, 182, 216][q.n] * (game.hasRelic(3) ? 1.16 : 1)
    game.qu += f * (x * walkSpeed - game.qu)
    game.qv += f * (y * walkSpeed - game.qv)
    const n = Math.ceil((math.hypot(game.qu, game.qv) * dt) / 3.75)
    for (let i = 0; i < n; i++) game.travel(q, (game.qu * dt) / n, (game.qv * dt) / n)
  }
  let mobDelay = 1.5
  function practiceMob(mass = false) {
    const ox = (p.x + q.x) * 0.5,
      oy = (p.y + q.y) * 0.5,
      n = mass ? 16 : 7
    for (let i = 0; i < n && enemies.length < 58; i++) {
      const theta = TAU * (i / n + game.elapsed * 0.2),
        r = 158 + R() * 71
      const e = game.addFoe(
        game.pops[game.serial++ % game.pops.length],
        ox + r * math.cos(theta),
        oy + r * math.sin(theta)
      )
      if (e) {
        e.hp = e.max = Math.ceil(e.hp * 1.7)
        e.v *= 1.1
      }
    }
  }
  function teamStep(dt) {
    if (!duo) return
    game.swapWait = Math.max(0, game.swapWait - dt)
    game.netTimer -= dt
    msgTime -= dt
    if (switchPair && (switchPair.t += dt) > 0.48) switchPair = null
    if (trialDuo) {
      if ((mobDelay -= dt) <= 0) {
        if (enemies.length < 20) practiceMob()
        mobDelay = 0.94
      }
      if (!game.fuseTime && !game.confirm) game.faith = Math.min(100, game.faith + dt * 23)
      game.energy = Math.min(100, game.energy + dt * 16)
      game.mateEnergy = Math.min(100, game.mateEnergy + dt * 16)
    }
    if (game.response > 0 && (game.response -= dt) <= 0) game.lastPlayer = 0
    if (
      game.answerIn > 0 &&
      (game.answerIn -= dt) <= 0 &&
      game.lastPlayer === 1 &&
      game.response > 0 &&
      !game.together
    )
      mateCast()
    if (game.confirm > 0) {
      if (!p.hp || !q.hp) game.confirm = 0
      else if (game.confirm > dt) game.confirm -= dt
      else if (game.together) game.confirm = 0
      else ultimate(true)
    }
    game.ignoreCross = true
    game.relayStep(dt)
    game.fuseStep(dt)
    game.mixStep(dt)
    game.ignoreCross = false
    game.crossStep(dt)
  }
  function teamDraw() {
    game.mixDraw()
    c.save()
    if (p.hp && q.hp && dist(p, q) < 91) {
      for (const u of team) {
        c.beginPath()
        ellipsePath(c, u.x, u.y + 21, 31, 11, 0, 0, TAU)
        game.stroke('#aaffda99', 5)
        game.stroke('#18eb9a', 2.3)
      }
    }
    if (game.confirm > 0 || switchPair) {
      const t = game.elapsed * 5,
        mid = at((p.x + q.x) / 2, (p.y + q.y) / 2)
      for (const u of team) {
        const a = math.atan2(mid.y - u.y, mid.x - u.x)
        c.save()
        c.translate(mid.x, mid.y)
        c.rotate(a)
        c.beginPath()
        c.moveTo(-dist(mid, u), 1)
        c.quadraticCurveTo(-dist(mid, u) * 0.5, 26 * math.sin(t), 0, 0)
        game.stroke('#fd7a3390', 15)
        game.stroke('#ffcf30', 8)
        game.stroke(white, 3)
        c.restore()
      }
      game.crestStar(mid.x, mid.y, 9 + math.sin(t) * 3, '#ffeb83')
    }
    if (switchPair) {
      const { a, b, t } = switchPair
      c.globalAlpha = clamp(1 - t / 0.45, 0, 1)
      const d = t / 0.48
      for (let i = 0; i < 5; i++) {
        const k = clamp(d * 1.7 - i * 0.08, 0, 1)
        c.beginPath()
        c.moveTo(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + i * 6 - 12)
        c.lineTo(b.x - (b.x - a.x) * k, b.y - (b.y - a.y) * k + i * 6 - 12)
        game.stroke(i % 2 ? gold : white, 3)
      }
    }
    c.restore()
  }
  function pairStats() {
    return {
      trialDuo,
      together: game.together,
      teamGun: game.teamGun,
      teamSkill: game.teamSkill,
      faith: Math.floor(game.faith),
      mateEnergy: Math.floor(game.mateEnergy),
      bothShots,
      bothCasts,
      bothUlts,
      protectedTimes,
      comboMsg: msgTime > 0 ? bonusMsg : '',
      response: Math.max(0, game.response),
      lastPlayer: game.lastPlayer,
      standClose: game.standClose,
      confirm: game.confirm,
      fuseTime: game.fuseTime,
      activeUlt,
      swapWait: game.swapWait,
      covered: dist(p, q) < 91
    }
  }

  Object.assign(game, {
    setDuo,
    unionGain,
    noteCast,
    mateCast,
    ultimate,
    switchLine,
    formation,
    moveMate,
    secondWalk,
    teamStep,
    teamDraw,
    pairStats
  })
}
