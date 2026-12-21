'use strict'

// 本局独有的角色、敌人和战斗计数。
module.exports = function installState(game) {
  const { math, hero, duo, allyHero } = game
  const TAU = Math.PI * 2,
    clamp = (n, l, h) => Math.max(l, Math.min(h, n)),
    dist = (a, b) => math.hypot(a.x - b.x, a.y - b.y),
    cyan = '#4defff',
    gold = '#ffcf38',
    red = '#ff5048',
    white = '#fffbea',
    guy = (n, x, y, team) => ({
      x,
      y,
      n,
      team,
      hp: 100,
      guard: 0,
      face: team ? -1 : 1,
      size: 63,
      cd: 0.3,
      hit: 0,
      ifr: 0,
      rescue: 0
    }),
    p = guy(hero, duo ? 136 : 195, 390, 0),
    q = guy(allyHero, 256, 366, 1),
    team = duo ? [p, q] : [p],
    mods = {},
    enemies = [],
    fx = [],
    drone = { hp: 1, n: 11, x: 195, y: 300, cd: 0 },
    at = (x, y) => ({ x, y })
  game.wave = 1
  game.elapsed = 0
  game.kills = 0
  game.mine = 0
  game.energy = 100
  game.casts = 0
  game.status = 'run'
  game.dx = 0
  game.dy = 0
  game.shake = 0
  game.bolt = 0
  game.chief = null
  game.med = 3

  game.raid = null
  Object.assign(game, {
    TAU,
    clamp,
    dist,
    cyan,
    gold,
    red,
    white,
    p,
    q,
    team,
    mods,
    enemies,
    fx,
    drone,
    at
  })
}
