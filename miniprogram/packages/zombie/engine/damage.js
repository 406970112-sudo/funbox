'use strict'

// 伤害结算、救援、命中反馈和通用绘图。
module.exports = function installDamage(game) {
  const {
    math,
    white,
    inkRandom,
    gold,
    duo,
    mods,
    lab,
    cyan,
    q,
    p,
    sfx,
    map,
    dist,
    trialDuo,
    red,
    enemies,
    c,
    TAU,
    atlas
  } = game
  function effect(k, a, col, life, extra) {
    game.fx.push({ k, x: a.x, y: a.y, col, life, age: 0, ...extra })
  }
  function spark(a, col, n) {
    for (let i = 0; i < n; i++)
      effect('chip', a, i % 3 ? col : white, 0.18 + inkRandom() * 0.25, {
        vx: (inkRandom() - 0.5) * 215,
        vy: inkRandom() * 170 - 145
      })
  }
  function label(a, txt, col) {
    game.popup(a, txt, col)
  }
  function damage(e, n, who, col = gold, id, crit = false, source) {
    if (e.hp <= 0 || n <= 0) return
    if (game.hasRelic(0)) n = Math.max(1, Math.round(n * 1.18))
    if (e.frost > game.elapsed) n = Math.round(n * 1.4)
    if (game.raid && e === game.chief) {
      n = game.raidHarm(n, who, id, source)
      if (!n) return
    }
    if (duo && id != null && !game.ignoreCross) game.crossHit(e, who)
    e.hp -= n
    if (game.raid && e === game.chief && e.hp < 1) e.hp = 0.01
    game.strike(e, n, who, col, id, crit, source)
    if (e.hp > 0) return
    game.courierLoot(e)
    game.kills++
    if (!who) game.mine++
    if (game.hasRelic(5)) {
      game.energy = Math.min(100, game.energy + 2)
      if (duo) game.mateEnergy = Math.min(100, game.mateEnergy + 2)
    }
    if (duo) game.mateEnergy = Math.min(100, game.mateEnergy + (mods.power ? 6 : 3))
    game.energy = Math.min(100, game.energy + (duo ? 3 : 5) * (mods.power ? 2 : 1))
    game.onKO(e)
    if (!lab && game.kills % 3 === 0) effect('shard', e, cyan, 0.52, { to: duo && who ? q : p })
    if (e.n === 7 || e.n === 32) {
      sfx('boom')
      game.shake = 6
      spark(e, gold, 20)
    }
  }
  function hurt(a, n) {
    if (a.ifr > 0 || a.hp <= 0) return
    if (a.n === 2) n = Math.round(n * 0.7)
    if (game.hasRelic(2)) n = Math.max(1, Math.round(n * 0.82))
    if (a.guard > 0) {
      a.guard--
      a.ifr = 0.72
      effect('ring', a, cyan, 0.3, { radius: 46 })
      label(a, '格挡', cyan)
      return
    }
    if (!duo && !map) n = Math.round(n * 0.73)
    if (a === p) n = Math.max(1, Math.round(n * (mods.glass ? 2 : 1) * (mods.bunker ? 0.5 : 1)))
    if (duo && p.hp && q.hp && dist(p, q) < 91) n = Math.max(1, Math.round(n * (mods.cover ? 0.48 : 0.75)))
    if (game.raid) game.raid.damageTaken += n
    if (!lab && !trialDuo) a.hp = Math.max(0, a.hp - n)
    a.ifr = 0.72
    a.hit = 0.19
    game.shake = 3
    if (a === p) game.flashPain = 0.64
    game.feeling(a, 2, 0.64)
    sfx('hurt')
    label(a, '-' + n, red)
    spark(a, red, 6)
  }
  function aim(a, pool) {
    let target,
      d = Infinity
    for (let e of pool)
      if (e.hp > 0 && dist(a, e) < d) {
        target = e
        d = dist(a, e)
      }
    return target
  }
  function allyFire(a) {
    if (a === q) {
      game.qShoot()
      return
    }
    if (a.cd > (a === game.drone ? 0 : 0.12) || !a.hp || (a === game.drone && !p.hp)) return
    let e = game.smoothGoal(
      a,
      enemies.filter((b) => b.alpha >= 0.5 && dist(a, b) < 245 && game.clear(a, b))
    )
    if (!e || !game.lineUp(a, e)) return
    a.face = Math.sign(e.x - a.x) || 1
    const mine = a === p,
      isBot = a === game.drone,
      n = a.n,
      fire = mine && mods.fire,
      col = fire ? '#ff822c' : a === p ? gold : cyan,
      hit = Math.round((isBot ? 16 : [18, 38, 11, 12][n]) * (mine && mods.damage ? 1.6 : 1))
    a.cd =
      Math.max(a.cd, -0.016) +
      (isBot ? 0.34 : [0.187, 0.49, 0.101, 0.125][n]) / (mine && mods.speed ? 1.5 : 1)
    const from = game.fireToward(a, e)
    game.allyTrace(from, e, isBot ? 3 : n, () => {
      damage(e, Math.max(1, Math.round(hit * game.armor(e, a))), a.team, col, isBot ? 3 : n, false, from)
      if (n === 1 || fire) {
        const radius = fire ? 71 : 51
        if (fire) effect('ring', e, '#ff8b30', 0.24, { radius })
        for (const b of enemies)
          if (e !== b && dist(b, e) < radius)
            damage(b, Math.round(hit * (fire ? 0.6 : 0.43)), a.team, col, n, false, from)
      }
    })
  }
  function restore(a, hp) {
    let n = Math.min(hp, 100 - a.hp)
    if (!n) return
    if (!a.hp) {
      a.ifr = 2
      a.rescue = 0
    }
    a.hp += n
    label(a, '+' + n, '#76ffa1')
  }
  function rect(x, y, w, h, col) {
    c.fillStyle = col
    c.fillRect(Math.round(x), Math.round(y), w, h)
  }
  function stroke(col, w) {
    c.strokeStyle = col
    c.lineWidth = w
    c.stroke()
  }
  function text(s, x, y, col) {
    c.font = '900 15px system-ui'
    c.textAlign = 'center'
    c.lineJoin = 'round'
    c.lineWidth = 4
    c.strokeStyle = '#14335a'
    c.strokeText(s, x, y)
    c.fillStyle = col
    c.fillText(s, x, y)
  }
  function arc(a, b) {
    const m = Math.ceil(dist(a, b) / 11) || 1
    c.beginPath()
    c.moveTo(a.x, a.y)
    for (let i = 1; i < m; i++) {
      const j = (dist(a, b) > 118 ? 10 : 5) * math.sin(game.elapsed * 22 + i * 4.8)
      c.lineTo(a.x + ((b.x - a.x) * i) / m + j * 0.45, a.y + ((b.y - a.y) * i) / m + j * 0.52)
    }
    c.lineTo(b.x, b.y)
    const tied = dist(a, b) < 91
    stroke(tied ? '#01cf8255' : '#036dff55', 8)
    stroke(tied ? '#0cd389' : '#08a8ff', 3.45)
    stroke('#e4ffff', 1.35)
  }
  function effects() {
    for (let f of game.fx) {
      const { k, x, y, col, age, to } = f,
        u = age / f.life
      c.globalAlpha = Math.min(1, 2.2 * (1 - u))
      game.shotFX(f)
      if (k === 'shot') {
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(f.tx, f.ty)
        stroke(col + '90', 4)
        stroke(white, 1)
        rect(x - 7, y - 2, 14, 4, col)
        rect(x - 2, y - 6, 4, 12, white)
      }
      if (k === 'chip') rect(x + f.vx * age, y + f.vy * age + age * age * 245, 3, 3, col)
      if (k === 'label') text(f.txt, x, y - u * 28, col)
      if (k === 'ring') {
        c.beginPath()
        c.arc(x, y, f.radius * u, 0, TAU)
        stroke(col + '4d', 13)
        stroke(col, 3)
        stroke(white, 1)
      }
      if (k === 'shard') {
        const a = x + (to.x - x) * u * u,
          b = y + (to.y - y) * u * u - 30 * math.sin(u * Math.PI)
        rect(a - 3, b - 3, 6, 6, '#009ada')
        rect(a - 2, b - 2, 4, 4, col)
        rect(a - 1, b - 1, 2, 2, white)
      }
      if (k === 'arc') arc(f, to)
    }
  }
  function move(x = 0, y = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false
    if (x || y) {
      if (game.job) game.jobManual(0)
      if (atlas.route) game.stopTrip()
      if (game.raid?.auto === 0) game.raid.auto = -1
      game.pilot = false
      game.enter()
    }
    let d = Math.max(1, math.hypot(x, y))
    game.dx = x / d
    game.dy = y / d
  }

  Object.assign(game, {
    effect,
    spark,
    label,
    damage,
    hurt,
    aim,
    allyFire,
    restore,
    rect,
    stroke,
    text,
    arc,
    effects,
    move
  })
}
