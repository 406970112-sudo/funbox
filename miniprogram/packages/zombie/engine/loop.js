'use strict'

const { perks, recipes } = require('./catalog')

// 战斗步进、绘制顺序、区域目标和界面状态。
module.exports = function installLoop(game) {
  const {
    math,
    duo,
    lab,
    trialDuo,
    p,
    q,
    camera,
    enemies,
    R,
    TAU,
    W,
    save,
    stations,
    atlas,
    mods,
    orange,
    hero,
    gold,
    sfx,
    at,
    dist,
    map,
    team,
    red,
    clamp,
    white,
    cyan,
    c,
    canvas,
    settings,
    deckStats,
    recordUpgrade,
    ownsArt,
    art,
    pi,
    previewLink,
    practiceIdx,
    roll
  } = game
  let frozen = true
  game.far = false
  game.nextPack = 1.85
  game.serial = 0
  let baseGate = 0
  let levelGate = duo ? 22 : 14
  let claims = 0
  game.cause = ''
  game.stepCD = 0
  game.rush = 0
  game.rX = 0
  game.rY = 0
  game.facingX = 0
  game.facingY = -1
  let wasAuto = false
  let queued = lab || trialDuo ? [] : ['开局补给']
  const startX = game.outing ? 1800 : 2000,
    startY = game.outing ? 2348 : 2400
  p.x = startX
  p.y = startY
  q.x = p.x + 86
  q.y = p.y - 9
  camera.x = startX
  camera.y = startY
  const pops = [4, 4, 5, 25, 4, 30, 6, 26, 5, 29, 4, 27, 4, 31, 5, 28, 6, 4, 30, 25, 29, 26]
  function addFoe(n, x, y) {
    if (enemies.length >= 80 && n !== 7 && n !== 32) return
    const spot = game.freePoint(x, y),
      e = game.makeFoe(n, spot.x, spot.y)
    if (game.intensity === 2) {
      e.hp = e.max = Math.round(e.max * (n === 7 || n === 32 ? 2 : 1.35))
      e.v *= 1.13
    }
    if (!lab && (n === 7 || n === 32 || (n >= 80 && game.wave > 1)))
      e.hp = e.max = Math.round(e.max * (n === 7 ? 2.15 : n === 32 ? 1.75 : 1.3))
    e.size *= n === 7 ? 1.15 : 1.13
    if (n >= 80) game.initElite(e)
    game.makePose(e)
    enemies.push(e)
    return e
  }
  function spawnGroup(count) {
    const base = math.atan2(game.dy, game.dx) + (R() - 0.5) * 1.3
    for (let j = 0; j < count; j++) {
      const ang = j < 2 && (game.dx || game.dy) ? base + j * 0.37 : R() * TAU
      const x = p.x + math.cos(ang) * (280 + R() * 105),
        y = p.y + math.sin(ang) * (343 + R() * 105)
      if (x < 27 || y < 27 || x > W - 27 || y > W - 27) continue
      addFoe(pops[game.serial++ % pops.length], x, y)
    }
  }
  function enter() {
    if (frozen) {
      frozen = false
      save()
    }
  }
  function select(i) {
    if (game.job || game.defense || game.raid) return
    game.stopTrip()
    if (
      (!game.battle || game.exitReady) &&
      i >= 0 &&
      i < 5 &&
      !stations[i].done &&
      ((game.done < 2 && i < 4) || (game.done === 2 && i === 4))
    ) {
      game.focus = i
      game.interact = 0
    }
    game.pilot = true
    enter()
  }
  function auto() {
    if (game.job || game.defense) return
    if (atlas.route) {
      game.stopTrip()
      return
    }
    enter()
    game.pilot = !game.pilot
  }
  function dash() {
    enter()
    if (game.locked(0) || game.stepCD > 0 || !p.hp || game.status !== 'run') return
    if (mods.dash) game.explode(p, 120, 48, orange, true)
    game.stepCD = (mods.dash ? 1.8 : 3.4) * (hero === 0 ? 0.8 : 1) * (mods.bunker ? 2 : 1)
    game.rush = 0.205
    p.ifr = Math.max(p.ifr, 0.34)
    const len = math.hypot(game.dx, game.dy)
    game.rX = len > 0.1 ? game.dx / len : game.facingX
    game.rY = len > 0.1 ? game.dy / len : game.facingY
    game.buildDash()
    game.tracks.length = 0
    game.tracks.push({ x: p.x, y: p.y + 5, t: 0 })
    for (let i = 0; i < 5; i++)
      game.steps.push({
        x: p.x - game.rY * (i - 2) * 6,
        y: p.y + 21 + game.rX * (i - 2) * 6,
        t: i * 0.023,
        ang: math.atan2(game.rY, game.rX) + (i - 2) * 0.29,
        left: i % 2 ? -1 : 1,
        who: p
      })
    game.effect('ring', p, gold, 0.24, { radius: 55 })
    sfx('tap')
  }
  function queueUpgrade(perkCause) {
    if (claims + queued.length < 13) queued.push(perkCause)
  }
  function canClaim() {
    return (
      queued.length > 0 &&
      game.status === 'run' &&
      !game.raid &&
      !game.job &&
      !game.defense &&
      !game.confirm &&
      game.fuseTime <= 0
    )
  }
  function claim() {
    if (!canClaim()) return false
    game.cause = queued.shift()
    game.status = 'pick'
    wasAuto = game.pilot
    game.pilot = false
    game.dx = game.dy = game.vx = game.vy = 0
    return true
  }
  function deferClaim() {
    if (game.status !== 'pick') return
    queued.unshift(game.cause)
    game.status = 'run'
    game.pilot = wasAuto
  }
  function incursion() {
    if (
      game.raid ||
      game.job ||
      game.defense ||
      !duo ||
      lab ||
      trialDuo ||
      game.battle ||
      game.status !== 'run'
    )
      return
    if (atlas.route) game.stopTrip()
    enter()
    game.battle = true
    game.interact = 0
    let atBoss = at(p.x + 12, p.y - 126),
      best = Infinity
    for (let j = 0; j < 22; j++) {
      const a = -Math.PI / 2 + (j % 2 === 0 ? -1 : 1) * Math.floor((j + 1) / 2) * 0.29
      const b = game.radPt(p, a, 129 + (j % 4) * 4)
      if (game.blocked(b.x, b.y, 36) || dist(q, b) < 92) continue
      const cost = (game.clear(p, b, 12) ? 0 : 100) + j + enemies.filter((v) => dist(b, v) < 49).length * 4
      if (cost < best) {
        atBoss = b
        best = cost
      }
    }
    game.raidBegin((map + game.done) % 3, atBoss)
  }
  function supply() {
    for (const m of game.items)
      if (
        !m.used &&
        team.some((a) => a.hp && !game.locked(a.team) && dist(a, m) < (mods.magnet ? 145 : 38))
      ) {
        if (m.n === 10 && team.every((t) => t.hp > 95)) continue
        m.used = true
        sfx('pickup')
        game.spark(m, gold, 9)
        if (m.n === 10) {
          for (const u of team) if (u.hp) game.restore(u, 32)
          game.message('拾取急救包  +32 HP')
        } else {
          game.energy = 100
          if (duo) game.mateEnergy = 100
          game.message('补给箱  ·  技能已充满')
        }
      }
  }
  function objective(dt) {
    if (!p.hp) return
    if ((!game.battle || game.exitReady) && game.done < 2)
      for (let i = 0; i < 4; i++)
        if (!stations[i].done && dist(p, stations[i]) < 66 && game.focus !== i) {
          game.focus = i
          game.interact = 0
        }
    const tar = game.beacon(),
      near = dist(p, tar)
    if (game.done < 2 && near < 335 && !tar.alert) {
      tar.alert = true
      addFoe(tar.n, tar.x - 55, tar.y + 20)
      addFoe(tar.n, tar.x + 61, tar.y - 42)
    }
    if (duo && !game.battle && near < 116) {
      incursion()
      return
    }
    if (!game.battle && near < 116 && (game.done === 1 || game.done === 2)) {
      game.battle = true
      game.interact = 0

      const bossType = game.done === 1 ? 32 : 7
      const angle = math.atan2(tar.y - p.y, tar.x - p.x)
      game.chief = addFoe(bossType, tar.x + math.cos(angle) * 72, tar.y + math.sin(angle) * 72)
      game.message(game.done === 1 ? '蘑菇女王出没  ·  躲开毒环' : '铁拳暴君出没  ·  躲开重砸', 1.7)
      spawnGroup(3)
    }
    if (game.chief && game.chief.hp > 0 && game.chief.hp < game.chief.max * 0.5 && !game.chief.angry) {
      game.chief.angry = true
      game.chief.v *= 1.4
      const volley = (game.chief.pose.volley = [])
      if (game.chief.n === 32) {
        game.message('蘑菇女王发怒，离开脚下毒池', 1.8)
        volley.push({ form: 'pool', at: game.elapsed, angle: game.bearing(game.chief, p), windup: 0.3, recovery: 0.3 })
        for (let i = -1; i <= 1; i++)
          game.threats.push({
            acid: true,
            x: p.x + i * 71,
            y: p.y,
            ox: game.chief.x,
            oy: game.chief.y,
            t: 2.48,
            tick: 0
          })
      } else {
        game.message('连环重拳！冲出红圈', 1.8)
        const interval = 0.37, recovery = 0.19
        for (let k = 0; k < 3; k++) {
          const target = {
            x: p.x + game.facingX * 73 * k,
            y: p.y + game.facingY * 73 * k,
            t: 0.9 + k * interval
          }
          smashes.push(target)
          volley.push({
            form: 'cone', at: game.elapsed + target.t, angle: game.bearing(game.chief, target),
            side: k === 1 ? -1 : 1, windup: k ? interval - recovery : target.t, recovery
          })
        }
      }
    }
    if (game.battle && game.chief && game.chief.hp <= 0) {
      game.chief = null
      game.exitReady = true
      game.message(game.done === 1 ? '蘑菇女王已击杀，靠近电台' : '铁拳暴君已击杀，进入停机坪')
    }
    if ((!game.battle || game.exitReady) && near <= 69) {
      game.interact = Math.min(1, game.interact + dt / (game.done === 2 ? 1.4 : 0.95))
      if (game.interact >= 1) {
        if (game.done === 2) {
          game.status = 'win'
          return
        }
        tar.done = true
        game.done++
        game.wave = game.done + 1
        game.interact = 0
        game.exitReady = false
        game.battle = false
        for (const u of team) {
          game.restore(u, 20)
          u.ifr = 2
        }
        game.focus =
          game.done === 2
            ? 4
            : stations.reduce(
                (best, m, i) =>
                  i !== 4 && !m.done && (best < 0 || dist(p, m) < dist(p, stations[best])) ? i : best,
                -1
              )
        queueUpgrade(tar.title + '已接通')
      }
    } else game.interact = 0
  }
  const smashes = []
  function slam(dt, paint) {
    for (let j = smashes.length - 1; j >= 0; j--) {
      const b = smashes[j]
      if (paint) {
        game.disco(b, 65, red)
        game.disco(b, 65 * clamp(1 - b.t / 1.3, 0.12, 1), red)
        game.text('!', b.x, b.y + 5, white)
      } else if ((b.t -= dt) <= 0) {
        for (const a of team) if (dist(a, b) < 65) game.hurt(a, 11 + map + game.intensity)
        game.effect('ring', b, red, 0.33, { radius: 67 })
        game.spark(b, orange, 9)
        sfx('boom')
        smashes.splice(j, 1)
      }
    }
  }
  function step(dt) {
    if (!Number.isFinite(dt)) return
    if (game.status !== 'run' || frozen || dt <= 0 || atlas.waiting) return
    if (game.raidCut(dt)) return
    game.elapsed += dt
    game.nextPack -= dt
    game.bolt -= dt
    game.med -= dt
    game.chipTime -= dt
    game.shake = Math.max(0, game.shake - dt * 23)
    game.stepCD = Math.max(0, game.stepCD - dt)
    game.interception()
    game.impactStep(dt)
    if (game.raid) game.raidProgress(dt)
    if (lab) game.rangeStep(dt)
    else if (!game.caravanStep(dt)) game.hordeStep(dt)
    if (game.med <= 0) {
      game.med = 3
      const healers = team.filter((u) => u.n === 3 && u.hp).length
      if (healers || game.hasRelic(4))
        for (const a of team) if (a.hp) game.restore(a, 3 * healers + (game.hasRelic(4) ? 4 : 0))
    }
    game.walk(dt)
    if (lab) game.keepInside(p)
    game.abilityStep(dt)
    game.buildStep(dt)
    game.teamStep(dt)
    if (mods.drone) {
      game.drone.cd -= dt
      game.shoot(game.drone)
    }
    for (const a of team) {
      a.cd -= dt
      a.hit -= dt
      a.ifr -= dt
      if (a.hp) {
        if (!game.locked(a.team)) game.shoot(a)
      } else if (duo && (a === p ? q : p).hp > 0) {
        a.rescue = dist(p, q) < 66 ? a.rescue + dt : 0
        if (a.rescue > 0.78) {
          game.restore(a, 50)
          a.rescue = 0
          game.unionGain('互救', a)
          sfx('pickup')
        }
      }
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i],
        a = game.aim(e, team)
      if (e.hp <= 0 || !a) continue
      e.hit -= dt
      e.zap -= dt
      if (e.hit < -0.16) e.trailLife = e.hp
      game.statusFX(e)
      if (e.hp <= 0) continue
      if (
        !(game.raid && e === game.chief) &&
        !(e.stopAt > game.elapsed) &&
        (!(e.frost > game.elapsed) || e === game.chief)
      )
        (e === game.runner ? game.fleeCarrier : game.brain)(
          e,
          a,
          dt * (e.chill > game.elapsed || e.frost > game.elapsed ? 0.42 : 1)
        )
      if (!(game.raid && e === game.chief)) game.separate(e, i, dt)
      if (lab) game.keepInside(e)
      if (duo && !game.locked(0) && !game.locked(1) && p.hp && q.hp && e.zap <= 0) {
        const x = q.x - p.x,
          y = q.y - p.y,
          u = clamp(((e.x - p.x) * x + (e.y - p.y) * y) / (x * x + y * y || 1), 0, 1)
        if (math.hypot(e.x - p.x - x * u, e.y - p.y - y * u) < e.size * 0.46 + (mods.grid ? 55 : 0)) {
          if (mods.grid) game.effect('arc', e, cyan, 0.22, { to: at(p.x + x * u, p.y + y * u) })
          if (game.netTimer <= 0) {
            game.netTimer = 0.68
            game.unionGain('电网', e)
          }
          game.damage(e, mods.pair ? 44 : 21, 0, cyan)
          e.zap = 0.33
        }
      }
    }
    game.eliteStep(dt)
    game.dangers(dt)
    slam(dt, false)
    game.advance(dt)
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i]
      if (e.hp <= 0 || (e !== game.chief && dist(e, p) > 555 && (!duo || dist(e, q) > 555)))
        enemies.splice(i, 1)
    }
    for (let i = game.fx.length - 1; i >= 0; i--)
      if ((game.fx[i].age += dt) >= game.fx[i].life) game.fx.splice(i, 1)
    if (!team.some((a) => a.hp)) {
      game.status = 'lose'
      return
    }
    if (lab || trialDuo) return
    supply()
    if (game.raid) {
      game.raidAfter()
      return
    }
    if (!game.expeditionStep(dt)) objective(dt)
    if (game.status === 'run' && game.kills >= levelGate && claims + queued.length < 13) {
      baseGate = levelGate
      levelGate += Math.ceil((duo ? 1 : 0.72) * (25 + 8 * (claims + queued.length)))
      queueUpgrade('击杀奖励')
    }
  }
  function trail() {
    const m = atlas.route || game.beacon(),
      d = dist(p, m)
    if (d < 100 || !p.hp) return
    const angle = game.navAngle
    c.save()
    c.translate(p.x, p.y)
    c.rotate(angle)
    for (let i = 0; i < 3; i++) {
      const x = 88 + math.sin(game.runTime * 5) * 3 + i * 10
      c.beginPath()
      c.moveTo(x, -9)
      c.lineTo(x + 8, 0)
      c.lineTo(x, 9)
      c.lineJoin = 'round'
      game.stroke('#472912d9', 6)
      game.stroke(i === Math.floor(game.runTime * 5) % 3 ? '#fffac0' : gold, 3)
    }
    c.restore()
  }
  function render(seat) {
    if (seat !== 1 || !duo || !game.together || lab || trialDuo || game.raid?.mode) return paint()
    const { x, y, s } = camera
    // 并肩时共用构图。按屏幕距离平滑过渡，分散时让 2P 居中，给上下操作区留白。
    const t = clamp((Math.hypot(q.x - x, q.y - y) * s - 68) / 200, 0, 1)
    if (!t) return paint()
    const weight = t * t * (3 - 2 * t)
    camera.x = x + (q.x - x) * weight
    camera.y = y + (q.y - y) * weight
    try {
      // 地形、敌人裁剪和屏外标记共用本次视口。雷达和下一步模拟仍用原镜头。
      paint()
    } finally {
      camera.x = x
      camera.y = y
    }
  }
  function paint() {
    if (game.status === 'stop') return
    const scale = canvas.width / 390 || 2
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.clearRect(0, 0, 390, 780)
    c.imageSmoothingEnabled = true
    c.save()
    c.translate(195, lab ? 316 : 393)
    c.scale(camera.s, camera.s)
    c.translate(-camera.x, -camera.y)
    if (game.shake && settings.shake)
      c.translate(
        math.sin(game.elapsed * 125) * 0.26 * game.shake,
        math.cos(game.elapsed * 107) * 0.39 * game.shake
      )
    if (settings.shake && game.shakeMag > 0.04)
      c.translate(
        math.sin(game.elapsed * 89) * game.shakeMag,
        math.cos(game.elapsed * 117) * game.shakeMag * 0.68
      )
    if (lab) game.rangeGround()
    else game.ground()
    game.outingArt()
    game.zones()
    game.drawSteps()
    game.drawDanger()
    game.eliteGround()
    slam(0, true)
    if (!lab && !trialDuo && !game.raid && !game.job && !game.defense) trail()
    if (duo) game.fuseUnder()
    if (game.raid && !game.raid.mode) game.kingFloor()
    game.fireStreams(true)
    for (const o of game.ghosts) game.fallen(o)
    if (duo) {
      if (p.hp && q.hp && !game.locked(0) && !game.locked(1)) game.arc(p, q)
      game.teamDraw()
    }
    for (const e of enemies.filter((e) => e.hp > 0 && game.visible(e, 68)).sort((a, b) => a.y - b.y)) {
      if (game.raid && e === game.chief) game.kingBody()
      else {
        game.draw(e)
        game.showStatus(e)
        game.hordeMark(e)
        game.carrierArt(e)
      }
    }
    const coat = require('../../../utils/atelier-skins').skin(canvas)
    if (coat && p.hp > 0) {
      const fire=coat.index===1
      c.save();c.translate(p.x,p.y+5);c.scale(1,.58)
      c.lineWidth=1.5;c.lineCap='round'
      for(let i=0;i<3;i++) {
        const a=game.elapsed*1.9+i*2.094
        c.beginPath();c.arc(0,0,23,a,a+1.39)
        c.strokeStyle=fire?'#ff8a28':'#56eeff';c.stroke()
        c.beginPath();c.arc(23*math.cos(a),23*math.sin(a),2,0,6.284);c.fillStyle='#fff7ca';c.fill()
      }
      c.restore()
    }
    if (duo) game.draw(q)
    game.draw(p)
    if (mods.drone && p.hp) game.sprite(11, game.drone.x, game.drone.y, 32)
    if (game.bolt > 0.34) game.rect(p.x - 420, p.y - 800, 840, 1600, '#75faff21')
    game.eliteFront()
    game.showPowers()
    game.buildDraw()
    if (duo) {
      game.crossDraw()
      game.relayDraw()
    }
    game.effects()
    c.globalAlpha = 1
    if (duo) game.fuseOver()
    for (const o of game.bursts) game.strikeInk(o)
    game.drawPopups()
    if (game.raid && !game.raid.mode) game.kingFront()
    for (const a of team) {
      if (!lab && (!game.raid || (game.raid.caught !== a.team && game.raid.warning !== a.team)))
        game.nameplate(a)
      game.emote(a)
    }
    c.restore()
    game.woundTint()
    if (duo && !game.raid?.mode) {
      for (const a of team) {
        const dx = (a.x - camera.x) * camera.s,
          dy = (a.y - camera.y) * camera.s
        const edge = Math.max(Math.abs(dx) / 161, Math.abs(dy) / 136)
        if (edge < 1.21) continue
        const x = 195 + dx / edge,
          y = 393 + dy / edge,
          l = a.hp ? (a.team ? cyan : gold) : '#ff627a'
        c.save()
        c.translate(x, y)
        c.rotate(math.atan2(dy, dx))
        game.crestPath([10, -10, 24, 0, 10, 10], l, '#12294e', 3)
        c.restore()
        game.oval(x, y, 17, 17, l, '#152751', 2)
        game.sprite(60 + a.n, x, y, 31)
        game.pill(x - 13, y + 11, 26, 14, 5, '#0e2248', null)
        c.textAlign = 'center'
        c.font = '900 11px system-ui'
        c.fillStyle = l
        c.fillText(a.hp ? 1 + a.team + 'P' : '救援', x, y + 22)
      }
    }
    if (game.raid) {
      if (game.raid.mode) {
        if (!game.raid.choice) game.raidShow(game.raid.mode, game.raid.mt)
      } else {
        const u = (game.chief.x - camera.x) * camera.s,
          v = (game.chief.y - camera.y) * camera.s
        const k = Math.max(Math.abs(u) / 165, Math.abs(v) / 165)
        if (k > 1.2) {
          const x = 195 + u / k,
            y = 393 + v / k
          c.save()
          c.translate(x, y)
          c.rotate(math.atan2(v, u))
          game.crestPath([9, -11, 26, 0, 9, 11], '#ff6254', '#471835', 3)
          c.restore()
          game.oval(x, y, 16, 16, '#ffdb61', '#471835', 2)
          game.sprite(140 + game.raid.id, x, y, 35)
        }
      }
    }
  }
  function stats() {
    return {
      ...deckStats(),
      guard: p.guard,
      friendGuard: q.guard,
      friendX: q.x,
      friendY: q.y,
      atlas,
      intercept: game.chaseText(),
      nearby: game.nearby(),
      mission: game.jobSummary(),
      raid: game.raid,
      raidLast: game.raidLast,
      ...(duo ? game.pairStats() : {}),
      level: claims,
      expNow: game.kills - baseGate,
      expNeed: levelGate - baseGate,
      evolved: game.isEvolved(),
      friendEvolved: !!mods['amplify' + game.teamGun],
      canClaim: canClaim(),
      mood: game.expression(p),
      mood2: duo ? game.expression(q) : 0,
      wave: game.wave,
      available: queued.length,
      horde: game.hordeName(),
      active: enemies.length,
      streak: game.streak,
      heat: game.heat,
      elapsed: game.elapsed,
      kills: game.kills,
      mine: game.mine,
      hp: p.hp,
      friend: duo ? q.hp : 0,
      energy: game.energy,
      casts: game.casts,
      status: game.status,
      chip: game.chipTime > 0 ? game.chip : '',
      distRun: Math.floor(game.distRun / 6),
      boss: game.chief && game.chief.hp > 0 ? Math.ceil((100 * game.chief.hp) / game.chief.max) : -1,
      bossName: game.raid ? game.raid.name : game.chief?.n === 32 ? '蘑菇女王' : '铁拳暴君',
      done: game.done,
      stations,
      focus: game.focus,
      pilot: game.pilot,
      frozen,
      far: game.far,
      interact: game.interact,
      battle: game.battle,
      exitReady: game.exitReady,
      cause: game.cause,
      stepCD: game.stepCD,
      distance: Math.ceil(dist(p, game.beacon()) / 6),
      playerX: p.x,
      playerY: p.y,
      progress: game.done * 50
    }
  }
  function upgrade(key) {
    if (game.status !== 'pick' || !Object.prototype.hasOwnProperty.call(perks, key) || mods[key])
      return false
    recordUpgrade(key)
    if (key === 'shield') for (const a of team) a.guard = 3
    if (key === 'heal') for (const a of team) game.restore(a, 50)
    if (key === 'magnet') game.energy = 100
    claims++
    if (key.startsWith('evo')) {
      game.burst = 0
      p.cd = 0.035
      game.effect('ring', p, gold, 0.55, { radius: 140 })
      p.ifr = Math.max(p.ifr, 0.7)
    }
    mods[key] = true
    game.pilot = wasAuto
    game.move(0, 0)
    game.status = 'run'
    game.chipTime = 0
    return true
  }
  function toggleZoom() {
    game.far = !game.far
  }
  function stop() {
    enemies.length = 0
    game.fx.length = 0
    game.chief = null
    game.status = 'stop'
    game.freeTerrain()
    game.freeRadar()
    game.freeRange()
    if (ownsArt) art.dispose()
  }
  Object.assign(game, { pops, addFoe, enter })
  for (const a of [
    [4, -133, 29],
    [5, 127, 60],
    [6, 183, 25],
    [25, -25, -161],
    [26, -157, -103],
    [30, -53, 143],
    [31, 86, 175],
    [27, 121, -171],
    [4, 17, -282],
    [4, 71, -216],
    [5, -96, 212],
    [29, 136, 250],
    [4, 38, 278],
    [28, -190, 83],
    [4, -187, 140],
    [4, -50, -273]
  ])
    addFoe(a[0], p.x + a[1], p.y + a[2])
  if (!duo) enemies.splice(11)
  for (const [x, y] of [
    [-61, 27],
    [-149, -15],
    [44, -103],
    [141, 122],
    [-39, 219],
    [173, 249],
    [122, -261],
    [80, 294],
    [-51, -222],
    [-175, 166],
    [-108, 284],
    [9, 170]
  ])
    addFoe(4, p.x + x, p.y + y)
  if (!duo) enemies.splice(18)
  if (game.intensity === 0) enemies.splice(duo ? 16 : 11)
  p.face = -1
  if (duo) q.face = 1
  camera.s = 0.87
  for (const a of team) game.makePose(a)
  p.pose.look = p.pose.aim = pi - 0.14
  q.pose && (q.pose.look = q.pose.aim = 0.15)
  if (trialDuo) {
    camera.x = 2050
    camera.s = 0.96
  }
  if (lab) {
    if (previewLink >= 0) for (const k of recipes[previewLink].slice(0, 2)) mods[k] = true
    enemies.length = 0
    p.x = 1936
    p.y = 2412
    p.face = 1
    game.makePose(p)
    camera.x = 2000
    camera.y = 2400
    camera.s = 1.29
    game.facingX = 1
    game.facingY = 0
    frozen = false
    game.rangeStep(0)
  } else {
    const startElite = game.freePoint(1900, 2310)
    for (let j = enemies.length - 1; j >= 0; j--)
      if (dist(enemies[j], startElite) < 55) enemies.splice(j, 1)
    addFoe(80 + practiceIdx, startElite.x, startElite.y)
  }

  return {
    ...game.fieldOps,
    roll,
    deferClaim,
    incursion,
    raidAction: game.raidAction,
    raidTake: game.raidTake,
    raidSkip: game.raidSkip,
    step,
    claim,
    equip: game.equip,
    setDuo: game.setDuo,
    moveMate: game.moveMate,
    formation: game.formation,
    mateCast: game.mateCast,
    switchLine: game.switchLine,
    ultimate: game.ultimate,
    animateRest: game.animateRest,
    render,
    move: game.move,
    power: game.power,
    upgrade,
    stats,
    stop,
    select,
    drawMap: game.drawMap,
    auto,
    enter,
    dash,
    toggleZoom
  }
}
