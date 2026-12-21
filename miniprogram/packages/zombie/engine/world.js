'use strict'

const { plotSites } = require('./catalog')

// 街区布局、碰撞盒和基于可达网格的导航。
module.exports = function installWorld(game) {
  const { map, questSeed, trialDuo, lab, duo, clamp, dist } = game
  const W = 4000,
    N = 160,
    unit = 25,
    props = [],
    sectors = [],
    boxes = Array.from({ length: 400 }, () => []),
    nav = new Uint8Array(N * N)
  const stations = [
    { x: 2000, y: 1200, code: 'A', title: '北区医院', n: 25 },
    { x: 3200, y: 2400, code: 'B', title: '东港仓库', n: 26 },
    { x: 800, y: 2000, code: 'C', title: '西区警署', n: 31 },
    { x: 1600, y: 3600, code: 'D', title: '南郊营地', n: 27 },
    { x: 3200, y: 400, code: 'H', title: '撤离平台', n: 7 }
  ]
  let seed = 512 + map * 673 + questSeed * 1777
  game.focus = 0
  game.pilot = false
  game.interact = 0
  game.battle = false
  game.exitReady = false
  game.done = 0
  game.distRun = 0
  game.chip = '未启动'
  game.chipTime = 0
  const dice = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const outing = !trialDuo && !lab,
    atlas = plotSites(dice, duo, questSeed),
    sites = outing ? atlas.sites : []
  const items = []
  const beacon = () => stations[game.focus],
    message = (txt, duration = 2.2) => {
      game.chip = txt
      game.chipTime = duration
    }
  function place(n, x, y, s, rotation = 0) {
    const dims = [
      [0.37, 0.39],
      [0.37, 0.39],
      [0.38, 0.39],
      [0.22, 0.4],
      [0.24, 0.42],
      [0.37, 0.3],
      [0.22, 0.24],
      [0.42, 0.15],
      [0.29, 0.2]
    ][n - 34]
    let [w, h] = dims.map((v) => v * s)
    if (rotation) [w, h] = [h, w]
    const ob = { n, x, y, w, h, s, rotation }
    props.push(ob)
    for (
      let i = clamp(Math.floor((x - w - 26) / 200), 0, 19);
      i <= Math.min(19, Math.floor((x + w + 26) / 200));
      i++
    )
      for (
        let j = clamp(Math.floor((y - h - 26) / 200), 0, 19);
        j <= Math.min(19, Math.floor((y + h + 26) / 200));
        j++
      )
        boxes[j * 20 + i].push(ob)
  }
  for (let j = 0; j < 10; j++)
    for (let i = 0; i < 10; i++) {
      const x = i * 400 + 200,
        y = j * 400 + 200,
        k = j * 10 + i
      let kind = j >= 7 && i <= 5 ? 2 : i >= 6 ? 3 : 1
      if (i === 5 && j === 5) kind = 2
      const cell = { x, y, i, j, kind, k, litter: [] }
      sectors.push(cell)
      for (let b = 0; b < 32; b++)
        cell.litter.push([
          Math.floor(dice() * 398),
          Math.floor(dice() * 398),
          2 + Math.floor(dice() * 6),
          dice()
        ])
      const house = sites.find((l) => !l.type && l.block === k)
      if (house) {
        cell.kind = 1
        place(34, x, y, 213)
        props[props.length - 1].house = house
        continue
      }
      if (kind === 2) {
        for (let a = -1; a <= 1; a += 2)
          for (let b = -1; b <= 1; b += 2) place(40, x + a * 57, y + b * 55, 96 + dice() * 40)
        if (dice() < 0.5) place(42, x, y, 68)
      } else if (kind === 3) {
        if (dice() < 0.39) place(36, x, y, 214)
        else {
          place(38, x - 56, y, 149)
          place(39, x + 57, y - 36, 118)
          place(39, x + 55, y + 62, 83)
        }
      } else if (dice() < 0.32) {
        place(39, x - 45, y - 40, 113)
        place(41, x - 10, y + 60, 115)
        place(40, x + 66, y - 15, 100)
      } else place([34, 36, 35, 36][(i + j * 3) % 4], x, y, 209)
      if (dice() < 0.56 && j > 0) place(dice() < 0.68 ? 37 : 41, x, y - 119, 96, 1)
      if (dice() < 0.51 && i > 0) place(dice() < 0.7 ? 37 : 38, x - 122, y, 93)
      if (dice() < 0.39) place(42, x + 113, y + 107, 56)
      if (dice() < 0.52) items.push({ x: x + 142, y: y + 30, n: dice() < 0.48 ? 10 : 15 })
    }
  if (!outing) place(37, 1914, 2232, 111)
  if (!outing) place(42, 1900, 2185, 64)
  if (!outing) place(41, 2158, 2316, 97)
  if (!outing) place(39, 1818, 2488, 88)
  place(42, 2190, 2511, 75)
  items.push({ x: 2042, y: 2210, n: 15 }, { x: 1933, y: 2596, n: 10 })
  function blocked(x, y, pad = 13) {
    if (lab && Math.abs(x - 2000) < 175 && Math.abs(y - 2400) < 150) return false
    if (x < pad + 10 || y < pad + 10 || x > W - 10 - pad || y > W - 10 - pad) return true
    for (const o of boxes[Math.floor(y / 200) * 20 + Math.floor(x / 200)])
      if (Math.abs(x - o.x) < o.w + pad && Math.abs(y - o.y) < o.h + pad) return true
    return false
  }
  for (let i = 0; i < N * N; i++)
    nav[i] = +blocked(((i % N) + 0.5) * unit, (Math.floor(i / N) + 0.5) * unit, 14)
  function clear(a, b, pad = 1) {
    const t = Math.ceil(dist(a, b) / 13)
    for (let i = 1; i < t; i++)
      if (blocked(a.x + ((b.x - a.x) * i) / t, a.y + ((b.y - a.y) * i) / t, pad)) return false
    return true
  }
  function travel(a, x, y) {
    const r = a.n === -1 ? 3 : a.team != null ? 12 : Math.min(15, a.size * 0.24)
    if (!blocked(a.x + x, a.y, r)) a.x += x
    if (!blocked(a.x, a.y + y, r)) a.y += y
  }
  function closestCell(a) {
    const k = clamp(Math.floor(a.y / unit), 0, N - 1) * N + clamp(Math.floor(a.x / unit), 0, N - 1)
    if (!nav[k]) return k
    for (let r = 1; r < 10; r++)
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          const m = k + j * N + i
          if (nav[m] === 0 && Math.abs((m % N) - (k % N)) <= r) return m
        }
    return k
  }
  function center(k) {
    return { x: ((k % N) + 0.5) * unit, y: (Math.floor(k / N) + 0.5) * unit }
  }
  function freePoint(x, y) {
    x = clamp(x, 35, W - 35)
    y = clamp(y, 35, W - 35)
    return blocked(x, y, 18) || nav[Math.floor(y / unit) * N + Math.floor(x / unit)]
      ? center(closestCell({ x, y }))
      : { x, y }
  }
  for (const m of items)
    if (blocked(m.x, m.y, 21)) {
      const v = freePoint(m.x, m.y + 36)
      m.x = v.x
      m.y = v.y
    }
  const dirs = [-N, 1, N, -1],
    queue = new Int32Array(N * N)
  // 寻路网格只供内部计算，不能挂在站点上进入界面快照。
  const fields = new WeakMap()
  function flood(b) {
    const from = closestCell(b)
    const old = fields.get(b)
    if (old && old.tile === from) return old.grid
    const grid = old ? old.grid : new Int32Array(N * N)
    fields.set(b, { tile: from, grid })
    grid.fill(-1)
    grid[from] = from
    queue[0] = from
    let head = 0,
      tail = 1
    while (head < tail) {
      const k = queue[head++]
      for (let a = 0; a < 4; a++) {
        const m = k + dirs[a]
        if (!nav[m] && grid[m] === -1) {
          queue[tail++] = m
          grid[m] = k
        }
      }
    }
    return grid
  }
  const cityAccess = flood(stations[0])
  for (let i = 0; i < N * N; i++) if (cityAccess[i] < 0) nav[i] = 1
  function steer(a, b) {
    if (dist(a, b) < 420 && clear(a, b, 14)) return b
    const grid = flood(b)
    let k = closestCell(a),
      next = center(k)
    for (let j = 0; j < 10; j++) {
      const m = grid[k]
      if (k === m || m < 0) break
      const t = center(m)
      if (j && !clear(a, t, 14)) break
      next = t
      k = m
    }
    return next
  }
  Object.assign(game, {
    W,
    N,
    unit,
    props,
    sectors,
    nav,
    stations,
    outing,
    atlas,
    sites,
    items,
    beacon,
    message,
    blocked,
    clear,
    travel,
    closestCell,
    center,
    freePoint,
    dirs,
    queue,
    flood,
    steer
  })
}
