'use strict'

const { eliteBook } = require('./catalog')

// 动态尸潮、精英增援和难度。
module.exports = function installWaves(game) {
  const { math, lab, team, gold, dist, p, c, white, clamp, enemies, R, TAU, duo, q, map } = game
  game.intensity = 1
  let raidIndex = 0
  let raidAt = 4.35
  let raidUntil = 0
  let raidText = ''
  let hordeId = 0
  const raids = ['犬群突袭', '装甲纵队', '感染暴走', '酸雨封路']
  const walkers = [4, 4, 5, 4, 4, 6, 4, 5, 4, 4, 4, 4, 5, 4, 4]
  const oddities = [25, 30, 26, 28, 29, 31, 27]
  function hordeName() {
    if (game.raid) return game.raid.name
    if (game.chief && game.chief.hp > 0) return game.chief.n === 32 ? '蘑菇女王出没' : '铁拳暴君降临'
    return game.elapsed < raidUntil ? raidText : ['街区尸群', '尸潮逼近', '感染狂潮'][game.intensity]
  }
  function eliteDeath(e) {
    if (!e.elite) return
    e.elite = false
    e.cast = null
    for (let i = game.acts.length - 1; i >= 0; i--) if (game.acts[i].e === e) game.acts.splice(i, 1)
    if (lab) return
    game.items.push({ x: e.x, y: e.y, n: team.some((a) => a.hp < 83) ? 10 : 15 })
    game.spark(e, gold, 17)
    game.effect('ring', e, gold, 0.43, { radius: 116 })
    if (!game.battle && dist(e, p) < 300) game.message(eliteBook[e.n - 80][0] + '已击败  ·  掉落补给', 1.35)
  }
  function hordeMark(e) {
    if (e.elite) {
      c.save()
      c.translate(e.x, e.y - e.size * 0.58 - 13 + 1.1 * math.sin(game.elapsed * 4 + e.phase))
      c.lineJoin = 'round'
      if (e.cast && e.alpha > 0.2 && !lab) game.text(eliteBook[e.n - 80][1], 0, -15, white)
      c.globalAlpha *= e.alpha * (e.pose?.arrive ? clamp((game.elapsed - e.pose.arrive) / 0.2, 0, 1) : 1)
      game.crestPath([-12, -5, -6, 0, 0, -9, 6, 0, 12, -5, 9, 7, -9, 7], gold, '#612c19', 2.4)
      for (const j of [-1, 0, 1]) game.oval(j * 12, j ? -5 : -9, 2.3, 2.3, '#fff392', '#612c19', 1.4)
      game.pill(-10, 4, 20, 4, 2, '#ffa326', '#79361d', 1.4)
      game.crestPath([0, -3, 3, 1, 0, 5, -3, 1], '#fb345b', '#9f3932', 1.2)
      game.crestStar(8, -2, 3 + 1.5 * math.sin(game.elapsed * 5), white)
      c.restore()
    } else if (e.frenzy > game.elapsed) {
      const x = e.x,
        y = e.y - e.size * 0.49 - 7
      game.rect(x - 5, y, 10, 3, '#ff5b31')
      game.rect(x - 2, y - 3, 4, 4, '#ffb34d')
    }
  }
  let nextElite = 5.45
  let elitePool = Array.from({ length: 11 }, (_, i) => 81 + i)
  function waveElite() {
    if (game.elapsed < nextElite) return
    nextElite = game.elapsed + 0.28
    if (enemies.length >= 79 || enemies.filter((u) => u.elite && dist(u, p) < 340).length >= 3) return
    const a = game.aim(p, team) || p,
      g = math.atan2(game.facingY, game.facingX)
    for (let i = 0; i < 23; i++) {
      const angle = g + (i < 10 ? (R() - 0.5) * 1.8 : R() * TAU),
        len = 181 + R() * 48
      const x = a.x + len * math.cos(angle),
        y = a.y + len * math.sin(angle)
      if (
        game.blocked(x, y, 18) ||
        (i < 18 && !game.clear(a, { x, y }, 12)) ||
        (duo && dist(q, { x, y }) < 104)
      )
        continue
      if (enemies.some((b) => dist(b, { x, y }) < 38)) continue
      const j = Math.floor(R() * elitePool.length),
        e = game.addFoe(elitePool[j], x, y)
      if (!e) return
      elitePool.splice(j, 1)
      if (!elitePool.length) elitePool = Array.from({ length: 12 }, (_, i) => 80 + i)
      nextElite = game.elapsed + 5.1 + R() * 1.2
      game.effect('ring', e, game.paints[e.n - 80], 0.4, { radius: 48 })
      return
    }
  }
  function hordeStep(dt) {
    if (!game.raid) waveElite()
    for (const e of enemies)
      if (e.frenzy && e.frenzy <= game.elapsed) {
        e.frenzy = 0
        e.v = e.calmV
      }
    if (game.nextPack > 0) return
    if (game.raid) {
      const low = team.some((a) => a.hp < 29)
      const z = low ? 0 : game.intensity
      game.nextPack = [1.52, 1.07, 0.94][z]
      const cnt = Math.min([4, 7, 10][z], [14, 23, 34][z] - enemies.length)
      const lead = R() * TAU
      for (let j = 0; j < cnt; j++) {
        let point
        for (let t = 0; t < 6; t++) {
          const spot = game.radPt(
            team[(hordeId + j) % 2],
            lead + (TAU * j) / cnt + t * 0.65,
            197 + R() * 74
          )
          if (
            !game.blocked(spot.x, spot.y, 16) &&
            team.every((a) => dist(spot, a) > 128) &&
            !enemies.some((e) => dist(spot, e) < 33)
          ) {
            point = spot
            break
          }
        }
        if (!point) continue
        const type =
          hordeId++ % 6 === 5
            ? [30, 25, 26, 29][Math.floor(hordeId / 8) % 4]
            : walkers[hordeId % walkers.length]
        const e = game.addFoe(type, point.x, point.y)
        if (e) {
          if (type === 4 || type === 5) e.hp = e.max = 21 + z * 4
          e.v *= 1.05
        }
      }
      return
    }
    const z = game.intensity,
      cap = [31, 54, 76][z],
      medic = p.hp < 30 || (duo && q.hp < 30)
    const slow = game.chief || game.battle || medic
    game.nextPack = ([1.1, 0.86, 0.72][z] - 0.03 * map) * (slow ? 1.27 : 1)
    const event = game.elapsed >= raidAt && !game.battle && !medic && enemies.length < cap - 1
    const kind = raidIndex % raids.length
    if (event) {
      raidAt = game.elapsed + 8.4
      raidUntil = game.elapsed + 4.6
      raidText = raids[kind]
      raidIndex++
      if (game.chipTime <= 0) game.message(raidText + '  ·  击杀金冠掉落补给', 1.7)
    }
    const lead = math.atan2(game.facingY, game.facingX),
      side = R() > 0.5 ? 1 : -1,
      reserve = !event && raidAt - game.elapsed < 1.6 ? [3, 5, 7][z] : 0,
      base = lead + (R() - 0.5) * 0.84,
      limit = Math.min(
        cap - enemies.length - reserve,
        Math.round(([5, 10, 15][z] + (duo ? 3 : 0) + (game.wave - 1) + map) * (slow ? 0.62 : 1)) +
          (event ? 3 : 0)
      )
    for (let j = 0; j < limit; j++) {
      const special = event && j < [3, 5, 7][z]
      let n = walkers[hordeId % walkers.length]
      if (!slow && hordeId % 7 === 2) n = oddities[Math.floor(hordeId / 7) % oddities.length]
      if (special)
        n =
          kind === 0
            ? j < 2 + z
              ? 30
              : 5
            : kind === 1
              ? j < 2 + z
                ? 31
                : 4
              : kind === 2
                ? 5
                : j < 2 + Math.floor(z / 2)
                  ? 25
                  : 4
      hordeId++
      let placeAt
      for (let t = 0; t < 8; t++) {
        const front = special || j % 4 < 2
        const a =
          t > 4
            ? R() * TAU
            : front
              ? base + (R() - 0.5) * (0.91 + t * 0.2)
              : base + side * (j % 4 === 2 ? 1.2 : -1.8) + R() * 0.74
        const d = 263 + R() * 112
        let x = p.x + math.cos(a) * d,
          y = p.y + math.sin(a) * d
        if (special && t < 2) {
          const off = Math.ceil(j / 2) * (j % 2 ? 1 : -1) * 49
          x = p.x + math.cos(lead) * 304 - math.sin(lead) * off
          y = p.y + math.sin(lead) * 304 + math.cos(lead) * off
        }
        if (game.blocked(x, y, 17) || (duo && dist(q, { x, y }) < 133)) continue
        if (enemies.some((e) => Math.abs(e.x - x) < 28 && Math.abs(e.y - y) < 28)) continue
        placeAt = { x, y }
        break
      }
      if (!placeAt) continue
      const e = game.addFoe(n, placeAt.x, placeAt.y)
      if (!e) break
      if (z === 2) e.v *= 1.16
      if (n === 4 || n === 5) {
        e.hp = e.max = (n === 4 ? 17 : 14) + (z === 2 ? 6 : 0)
        if (special && kind === 2) {
          e.calmV = e.v
          e.v *= 1.6
          e.frenzy = game.elapsed + 3
        }
      }
      if (special) e.skill += j * 0.17
    }
  }

  Object.assign(game, { hordeName, eliteDeath, hordeMark, hordeStep })
}
