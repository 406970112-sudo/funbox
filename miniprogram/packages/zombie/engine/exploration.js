'use strict'

const { dashPath } = require('./canvas')
const { trinkets, supers, stories } = require('./catalog')

// 探索路线、室内搜索、奇遇、宝藏与追击。
module.exports = function installExploration(game) {
  const {
    math,
    atlas,
    dist,
    p,
    team,
    sfx,
    gold,
    TAU,
    enemies,
    R,
    mods,
    c,
    white,
    questSeed,
    duo,
    q,
    clamp
  } = game
  game.defense = null
  let exitRush = 0
  function hasRelic(n) {
    return atlas.relics.includes(n)
  }
  function nearby() {
    if (!game.outing || game.raid || game.job || game.defense || (game.battle && !game.exitReady))
      return null
    let spot = null,
      d = 91
    for (const s of game.sites) {
      const l = dist(p, s)
      if (l < d && (s.type !== 3 || atlas.clue || l < 56) && (!s.complete || !s.type)) {
        spot = s
        d = l
      }
    }
    return spot
  }
  function stopTrip() {
    atlas.route = null
    game.pilot = false
    p.route = null
    game.interact = 0
  }
  function pathTo(k) {
    const s = game.sites[k]
    if (
      !s ||
      (s.type === 3 && !atlas.clue && dist(p, s) >= 56) ||
      (s.type && s.complete) ||
      game.job ||
      game.raid ||
      game.defense ||
      (game.battle && !game.exitReady)
    )
      return false
    atlas.track = k
    atlas.route = s
    game.pilot = true
    p.route = null
    game.interact = 0
    arrive()
    if (atlas.route) game.enter()
    return true
  }
  function arrive() {
    const s = atlas.route
    if (!s || !p.hp || dist(p, s) > (s.type === 2 ? 34 : 56) || !game.clear(p, s, 4)) return
    stopTrip()
    game.vx = game.vy = game.dx = game.dy = 0
    for (const u of team) u.ifr = Math.max(u.ifr, 1.45)
    if (s.type === 2) {
      game.enter()
      game.beginPairJob(s)
      sfx('pickup')
      for (const u of team) if (u.hp) u.guard += 2
    } else {
      if (s.type === 3) atlas.clue = true
      atlas.waiting = s
    }
  }
  function jobSuccess(s) {
    atlas.jobs++
    s.complete = s.reward = true
    atlas.waiting = s
    reward('parts', atlas.rule === 3 ? 5 : 2)
    for (const a of team) {
      if (!a.hp) game.restore(a, 35)
      a.ifr = 2
      game.effect('ring', a, gold, 0.47, { radius: 80 })
    }
    game.energy = game.mateEnergy = game.faith = 100
    sfx('win')
  }
  function expeditionStep(dt) {
    if (game.job) {
      game.jobStep(dt)
      return true
    }
    if (game.defense) {
      const t = game.defense
      t.inside = team.some((a) => a.hp && dist(a, t.site) < 115)
      if (t.inside) t.time += dt
      if (t.time >= 6) {
        t.site.complete = t.site.reward = true
        if (t.code === 'save') atlas.clue = true
        finishStory()
        atlas.waiting = t.site
        game.defense = null
        reward('parts', 2)
        for (const a of team) a.ifr = 1.5
        sfx('win')
      }
      return true
    }
    if (atlas.route) {
      arrive()
      return true
    }
    if (atlas.waiting) return true
    return false
  }
  function scramble(s) {
    if (!s.ambush || s.alarmed) return
    s.alarmed = true
    exitRush = 8
  }
  function caravanStep(dt) {
    if (exitRush) {
      for (let i = 0; i < exitRush; i++) {
        const v = game.radPt(p, (i * TAU) / exitRush, 144)
        game.addFoe(i % 2 ? 30 : 5, v.x, v.y)
      }
      exitRush = 0
      game.message('警报响了 · 犬群包围街口', 2)
    }
    if (!game.job && !game.defense) return false
    if (game.nextPack <= 0) {
      game.nextPack = 1.05
      const b = game.job ? game.job.site : game.defense.site
      for (let j = 0; j < 6 && enemies.length < 22; j++) {
        const a = game.radPt(b, TAU * (R() + j / 6), 200 + R() * 60)
        if (team.some((t) => dist(a, t) < 110)) continue
        const e = game.addFoe(game.defense?.code === 'dogs' ? 30 : j % 3 === 2 ? 5 : 4, a.x, a.y)
        if (e) e.hp = e.max = 22
      }
    }
    return true
  }
  function streetQuit() {
    if (game.job) game.cancelPairJob()
    game.defense = null
    stopTrip()
  }
  function reward(key, count = 1) {
    let log = ''
    if (key === 'parts') {
      atlas.parts += count
      log = '零件 +' + count
    }
    if (key === 'med') {
      atlas.med += count
      log = '急救包 +' + count
    }
    if (key === 'box') {
      atlas.med++
      atlas.parts++
      log = '零件 +1 · 急救包 +1'
    }
    if (key === 'shield') {
      for (const u of team) u.guard += count
      log = '全队护盾 +' + count
    }
    if (key === 'case') {
      atlas.parts += 2
      for (const u of team) u.guard++
      log = '零件 +2 · 护盾 +1'
    }
    if (key === 'cell') {
      atlas.parts++
      game.energy = game.mateEnergy = 100
      for (const u of team) u.guard++
      log = '零件 +1 · 护盾 +1 · 技能充满'
    }
    if (key === 'aid') {
      for (const u of team) game.restore(u, count)
      log = '全队生命 +' + count
    }
    if (key === 'relic') {
      if (hasRelic(count)) return reward('parts', 3)
      atlas.relics.push(count)
      log = trinkets[count][1]
    }
    if (log) {
      atlas.loot.unshift(log)
      atlas.loot.length = Math.min(6, atlas.loot.length)
    }
    return log
  }
  function craft(id) {
    if (id === 0 && atlas.med && team.some((a) => a.hp < 100)) {
      atlas.med--
      reward('aid', 45)
    } else if (id === 1 && atlas.parts >= 2) {
      atlas.parts -= 2
      reward('shield', 2)
    } else if (id === 2 && atlas.parts >= 5 && !game.isEvolved()) {
      atlas.parts -= 5
      mods['evo' + game.gun] = true
      game.burst = 0
      atlas.loot.unshift(supers[game.gun][0] + ' · 进化')
    } else if (id === 3 && atlas.parts >= 3) {
      atlas.parts -= 3
      game.energy = game.mateEnergy = game.faith = 100
      atlas.loot.unshift('技能充能完成')
    } else return false
    atlas.bagUsed++
    return true
  }
  // 两端只传场地编号，所有修改都落到本局实例的站点。
  function resolveSite(value) {
    const id = value && typeof value === 'object' ? value.id : value
    return Number.isInteger(id) ? game.sites[id] : null
  }
  function scavenge(site, i) {
    const s = resolveSite(site)
    if (!s) return false
    if (!Number.isInteger(i) || s.type !== 0 || s.opened[i] || i < 0 || i > 3 || (i === 3 && s.picked < 2))
      return false
    s.opened[i] = true
    atlas.containers++
    if (i === 3) {
      s.reward = true
      atlas.clue = true
      if (s.picked === 3) s.complete = true
      return true
    }
    s.picked++
    const amt = s.loot[i] === 'parts' ? 2 + Number(s.kind === 2) : 1
    const before = atlas.parts
    let log = reward(s.loot[i], amt)
    if (atlas.rule === 0 && atlas.parts > before) {
      const extra = atlas.parts - before
      atlas.parts += extra
      log = log.replace('零件 +' + extra, '零件 +' + extra * 2)
      atlas.loot[0] = log
    }
    if (s.picked === 3) {
      scramble(s)
      if (s.opened[3]) s.complete = true
    }
    return log
  }
  function finishStory() {
    atlas.events++
    if (atlas.rule === 1) reward('parts', 2)
  }
  function discover(site, code) {
    const s = resolveSite(site)
    if (!s) return false
    if (
      s.type !== 1 ||
      s.complete ||
      game.defense ||
      game.job ||
      game.raid ||
      !stories[s.kind].slice(3).some((option) => option[2] === code)
    )
      return false
    if (['hold', 'dogs', 'save'].includes(code)) {
      game.enter()
      stopTrip()
      game.defense = { site: s, code, time: 0, inside: true }
      game.nextPack = 0
      return true
    }
    if (
      (code === 'buy' && atlas.parts < 3) ||
      (code === 'map' && !atlas.med) ||
      (code === 'drone' && atlas.parts < 2) ||
      (code === 'red' && team.some((a) => a.hp <= 15))
    )
      return false
    if (code === 'scrap') {
      atlas.med++
      reward('parts', 2)
    }
    if (code === 'gift') reward('box')
    if (code === 'buy') {
      atlas.parts -= 3
      s.reward = true
    }
    if (code === 'metal') reward('parts', 4)
    if (code === 'drone') {
      atlas.parts -= 2
      mods.drone = true
      atlas.loot.unshift('武装无人机已上线')
    }
    if (code === 'map') {
      atlas.med--
      atlas.clue = true
      reward('parts', 3)
    }
    if (code === 'heal') {
      reward('aid', 35)
      reward('shield')
    }
    if (code === 'red') {
      for (const a of team) a.hp -= 15
      reward('relic', 0)
    }
    if (code === 'guard') reward('shield', 3)
    if (code === 'charge') {
      game.energy = game.mateEnergy = game.faith = 100
      reward('parts', 2)
    }
    s.complete = true
    finishStory()
    return true
  }
  function openCache(site = 8) {
    const s = resolveSite(site)
    if (!s || s.type !== 3 || !atlas.clue || s.complete || s.reward || dist(p, s) > 70) return false
    s.reward = true
    return true
  }
  function takeFind(site, id) {
    const s = resolveSite(site)
    if (!s) return false
    if (!s.reward || (!s.offers.includes(id) && id !== -1)) return false
    s.reward = false
    if (!s.type || s.type === 3) {
      atlas.chests++
      if (atlas.rule === 2) reward('shield', 2)
    }
    if (s.type === 3) {
      s.complete = true
      atlas.parts += 3
    }
    return id < 0 ? reward('parts', 4) : reward('relic', id)
  }
  function jobSummary() {
    return (
      game.jobInfo() ||
      (game.defense
        ? {
            title:
              game.defense.code === 'hold'
                ? '守住空投'
                : game.defense.code === 'save'
                  ? '掩护撤离'
                  : '击退犬群',
            desc: game.defense.inside ? '至少一人守在蓝圈内' : '进度暂停 · 回到蓝圈内',
            progress: game.defense.time / 6,
            defense: true
          }
        : null)
    )
  }
  function outingArt() {
    if (!game.outing || game.chief || game.raid) return
    if (game.job) return game.jobPaint()
    c.save()
    const t = game.elapsed,
      pulse = math.sin(t * 4)
    for (const s of game.sites) {
      if (
        (game.defense && s !== game.defense.site) ||
        !game.visible(s, 139) ||
        (s.type === 3 && !atlas.clue && dist(p, s) > 180) ||
        (s.type && s.complete)
      )
        continue
      const x = s.x,
        y = s.y,
        active = s === atlas.route
      if (s.type === 3 && !atlas.clue) {
        game.glint(x, y, 8 + pulse * 4, gold)
        game.glint(x + 13, y - 9, 4, white)
        continue
      }
      const r = s === game.defense?.site ? 115 : s.type === 2 ? 35 : 46
      c.save()
      c.translate(x, y)
      const col = game.defense ? '#64ddff' : ['#ffd83f', '#ff9163', '#7de6ff', '#ffd043'][s.type]
      game.oval(0, 0, r, r, game.defense ? '#0c90ff36' : '#177dcd30')
      dashPath(c, [9, 6])
      c.lineDashOffset = -t * 28
      c.beginPath()
      c.arc(0, 0, game.defense ? r : r + 2 * pulse, 0, TAU)
      game.stroke(game.defense ? '#134e90' : '#392d5680', 6)
      game.stroke(col, 3)
      dashPath(c, [])
      // The mission strip already names the drop. Keep the defense radius
      // clear so the defending player and incoming enemies stay visible.
      if (game.defense) {
        c.restore()
        continue
      }
      if (s.type) game.sprite(s.type === 3 ? 158 : s.art, 0, -42 + pulse * 4, 83)
      if (!s.complete && active) game.glint(9, -27, 7 + pulse * 3, white)
      const line = s.complete ? '已搜完' : s.name,
        half = line.length * 7 + 10,
        dy = s.type ? -104 : -179
      game.pill(-half, dy - 11, half * 2, 23, 8, active ? '#f78518' : '#173356', '#fff', 1.6)
      game.text(line, 0, dy + 4, white)
      c.restore()
    }
    c.restore()
  }
  function acceptArrival() {
    const site = atlas.waiting
    atlas.waiting = null
    return site
  }
  const fieldOps = {
    acceptArrival,
    openCache,
    pathTo,
    stopTrip,
    jobControl: game.jobControl,
    streetQuit,
    scavenge,
    discover,
    craft,
    takeFind
  }
  game.runner = null
  let crossingAt = 490 + (questSeed % 295)
  let notice = ''
  let until = 0
  function interception() {
    if (!game.outing) return
    if (game.runner) {
      if (
        game.runner.hp <= 0 ||
        !enemies.includes(game.runner) ||
        game.runner.deadline < game.elapsed ||
        game.raid ||
        game.job ||
        game.defense ||
        dist(game.runner, p) > 340
      ) {
        if (game.runner.hp > 0) {
          game.runner.hp = 0
          game.spark(game.runner, gold, 8)
        }
        game.runner = null
      }
      return
    }
    if (
      game.raid ||
      game.job ||
      game.defense ||
      game.battle ||
      !p.hp ||
      atlas.waiting ||
      game.distRun < crossingAt ||
      (atlas.route && dist(p, atlas.route) < 465)
    )
      return
    const base = math.atan2(game.vy, game.vx)
    for (const delta of [
      (R() > 0.5 ? 1 : -1) * (0.2 + R() * 0.35),
      -0.38,
      0.76,
      -0.81,
      0.04,
      1.34,
      -1.39
    ]) {
      const pt = game.radPt(p, base + delta, 143)
      if (game.blocked(pt.x, pt.y, 20) || !game.clear(p, pt, 10)) continue
      game.runner = game.addFoe(5, pt.x, pt.y)
      if (!game.runner) return
      game.runner.deadline = game.elapsed + 8
      game.runner.hp = game.runner.max = (duo ? 280 : 114) + 44 * game.done
      game.runner.size = 55
      game.runner.v = 134
      game.runner.escape = base
      game.runner.veer = 0
      crossingAt = game.distRun + 2150 + R() * 1900
      game.effect('ring', game.runner, gold, 0.46, { radius: 95 })
      sfx('pickup')
      break
    }
    if (!game.runner) crossingAt += 50
  }
  function fleeCarrier(e, a, dt) {
    if (e.veer <= game.elapsed) {
      const x = math.atan2(e.y - a.y, e.x - a.x)
      let score = -1e6,
        best = x
      for (let k = 0; k < 20; k++) {
        const angle = x + (TAU * k) / 20,
          t = game.radPt(e, angle, 74)
        if (game.blocked(t.x, t.y, 16) || !game.clear(e, t, 15)) continue
        const gap = duo && q.hp ? Math.min(dist(t, p), dist(t, q)) : dist(t, p)
        const rate =
          gap +
          37 * math.cos(angle - e.escape) -
          0.55 * Math.max(0, dist(t, p) - 214) +
          5 * math.sin(game.elapsed * 3 + k)
        if (rate > score) {
          best = angle
          score = rate
        }
      }
      e.veer = game.elapsed + 0.15
      e.escape = best
    }
    const heading = e.escape + math.sin(game.elapsed * 5) * 0.24
    if (Math.abs(math.cos(heading)) > 0.13) e.face = Math.sign(math.cos(heading))
    const speed = e.v * dt * (dist(e, p) > 226 ? 0.65 : 1)
    game.travel(e, math.cos(heading) * speed, math.sin(heading) * speed)
  }
  function courierLoot(e) {
    if (e !== game.runner) return
    game.runner = null
    atlas.hauls++
    reward('parts', 2)
    notice = '截获物资！零件 +2'
    until = game.elapsed + 2.4
    game.spark(e, gold, 18)
    sfx('win')
    game.effect('ring', e, gold, 0.42, { radius: 81 })
    game.effect('shard', e, gold, 0.56, { to: p })
    game.label(e, '零件 +2', gold)
  }
  function chaseText() {
    if (game.runner && game.runner.hp > 0)
      return '追击宝箱僵尸！' + Math.ceil(game.runner.deadline - game.elapsed) + ' 秒内击败得 2 零件'
    return game.elapsed < until ? notice : ''
  }
  function carrierArt(e) {
    if (e !== game.runner) return
    const t = game.elapsed,
      v = math.sin(t * 12)
    c.save()
    c.translate(e.x, e.y)
    game.oval(0, 24, 30, 9, '#ffee4466', '#ffe446', 2)
    game.sprite(158, -e.face * 19, -2 + 2 * v, 35)
    game.glint(16, -36, 6 + math.sin(t * 8) * 2, '#ffe73e')
    const name = '宝箱僵尸'
    game.text(name, 0, -47, '#ffec4d')
    game.pill(-24, -41, 48, 4, 2, '#19254e', null)
    game.pill(-24, -41, 48 * clamp(e.hp / e.max, 0, 1), 4, 2, '#ffce26', null)
    c.restore()
  }

  Object.assign(game, {
    hasRelic,
    nearby,
    stopTrip,
    jobSuccess,
    expeditionStep,
    caravanStep,
    jobSummary,
    outingArt,
    fieldOps,
    interception,
    fleeCarrier,
    courierLoot,
    chaseText,
    carrierArt
  })
}
