'use strict'

const { roundPath, ellipsePath, dashPath, drawFrame, release } = require('./canvas')

// 区域雷达和全景地图共用一张静态底图。
module.exports = function installRadar(game) {
  const {
    W,
    clamp,
    p,
    createCanvas,
    map,
    sprites,
    TAU,
    camera,
    atlas,
    stations,
    enemies,
    duo,
    q,
    cyan,
    gold,
    dist
  } = game
  let mapPaper = null
  function freeRadar() {
    release(mapPaper)
    mapPaper = null
  }
  function drawMap(canvas, large = false, selected = game.focus) {
    const size = canvas.width,
      t = canvas.getContext('2d'),
      width = large ? W : 1560,
      sc = size / width
    const x0 = large ? 0 : clamp(p.x - width / 2, 0, W - width),
      y0 = large ? 0 : clamp(p.y - width / 2, 0, W - width)
    t.save()
    t.fillStyle = '#f4e1b5'
    t.fillRect(0, 0, size, size)
    t.scale(sc, sc)
    t.translate(-x0, -y0)
    if (!mapPaper) {
      mapPaper = createCanvas(896, 896)
      const z = mapPaper.getContext('2d')
      z.scale(mapPaper.width / W, mapPaper.height / W)
      z.imageSmoothingQuality = 'high'
      z.fillStyle = ['#f2dfbb', '#f6dbad', '#e2defd'][map]
      z.fillRect(0, 0, W, W)
      for (const b of game.sectors) {
        z.beginPath()
        roundPath(z, b.x - 154, b.y - 154, 308, 308, 48)
        z.fillStyle = '#fff8de'
        z.fill()
        z.lineWidth = 7
        z.strokeStyle = '#caad83'
        z.stroke()
        z.beginPath()
        roundPath(z, b.x - 138, b.y - 138, 276, 276, 35)
        z.fillStyle = b.kind === 2 ? '#9cdb71' : b.kind === 3 ? '#a0d8a8' : '#c4dc88'
        z.fill()
      }
      z.strokeStyle = '#fffcecef'
      z.lineWidth = 9
      dashPath(z, [24, 40])
      z.beginPath()
      for (let j = 400; j < 4000; j += 400) {
        z.moveTo(0, j)
        z.lineTo(4000, j)
        z.moveTo(j, 0)
        z.lineTo(j, 4000)
      }
      z.stroke()
      for (const o of game.streetProps) {
        const sz = o.s * 1.12
        if (!sprites[o.n]) continue
        z.save()
        z.translate(o.x, o.y)
        z.fillStyle = '#34533650'
        z.beginPath()
        ellipsePath(z, 8, sz * 0.24, sz * 0.4, sz * 0.17, 0, 0, TAU)
        z.fill()
        if (o.rotation) z.rotate(Math.PI * 0.5)
        drawFrame(z, sprites[o.house?.art || o.n], -sz / 2, -sz / 2, sz, sz)
        z.restore()
      }
    }
    t.imageSmoothingQuality = 'high'
    t.drawImage(mapPaper, 0, 0, W, W)
    const mark = (a, r, col) => {
      t.fillStyle = col
      t.beginPath()
      t.arc(a.x, a.y, r, 0, TAU)
      t.fill()
    }
    t.lineWidth = large ? 10 : 9
    t.strokeStyle = '#23577ca3'
    t.strokeRect(camera.x - 195 / camera.s, camera.y - 390 / camera.s, 390 / camera.s, 780 / camera.s)
    for (const item of game.items)
      if (!item.used) {
        t.fillStyle = '#04212f'
        t.fillRect(item.x - 29, item.y - 29, 58, 58)
        t.fillStyle = item.n === 10 ? '#74f8ab' : '#f4d099'
        t.fillRect(item.x - 21, item.y - 21, 42, 42)
      }
    const target = atlas.route || stations[selected]
    if (
      !game.job &&
      !game.raid &&
      !target.done &&
      (atlas.route || (game.done < 2 && selected < 4) || (game.done === 2 && selected === 4))
    ) {
      const route = game.flood(target)
      let k = game.closestCell(p)
      t.beginPath()
      t.moveTo(p.x, p.y)
      for (let j = 0; j < 420 && route[k] !== k && route[k] >= 0; j++) {
        k = route[k]
        const point = game.center(k)
        t.lineTo(point.x, point.y)
      }
      t.lineTo(target.x, target.y)
      t.strokeStyle = '#0a1828b8'
      t.lineWidth = 30
      t.stroke()
      dashPath(t, [55, 34])
      t.strokeStyle = '#ffcd46'
      t.lineWidth = 18
      t.stroke()
      dashPath(t, [])
    }
    if (!game.raid && !game.job)
      for (const s of game.sites)
        if (!s.complete && (s.type !== 3 || atlas.clue)) {
          const r = s === atlas.route ? 124 : 69
          mark(s, r, '#152752')
          mark(s, r - 13, ['#ffbc42', '#ff6d3f', '#55daff', '#ffde42'][s.type])
          if (sprites[s.art]) drawFrame(t, sprites[s.art], s.x - r, s.y - r, r * 2, r * 2)
        }
    for (const e of enemies)
      if (e.hp > 0) {
        mark(e, e === game.chief ? 49 : 23, '#9f3640')
        mark(e, e === game.chief ? 36 : 14, '#ff6361')
      }
    if (game.chief && game.chief.hp > 0) {
      const r = large ? 89 : 137
      mark(game.chief, r + 12, '#ffe399')
      mark(game.chief, r, '#83172e')
      mark(game.chief, r - 12, '#ff6751')
      if (game.raid && sprites[140 + game.raid.id])
        drawFrame(t, sprites[140 + game.raid.id], game.chief.x - r, game.chief.y - r, r * 2, r * 2)
    }
    if (duo) {
      mark(q, large ? 48 : 51, '#1e475a')
      mark(q, large ? 38 : 41, cyan)
    }
    mark(p, 57, '#090f20')
    mark(p, 40, gold)
    t.strokeStyle = gold
    t.lineWidth = 12
    t.beginPath()
    t.arc(p.x, p.y, 75, 0, TAU)
    t.stroke()
    if (!large)
      for (const m of stations) {
        if (dist(p, m) < 100) continue
        const col = m.done ? '#65ffbf' : m === target ? gold : '#d3e0f3'
        t.fillStyle = '#254260'
        t.fillRect(m.x - 66, m.y - 66, 132, 132)
        t.fillStyle = col
        t.fillRect(m.x - 58, m.y - 58, 116, 116)
        t.fillStyle = '#050e1c'
        t.font = '900 106px monospace'
        t.textAlign = 'center'
        t.fillText(m.code, m.x, m.y + 36)
      }
    t.restore()
  }

  Object.assign(game, { freeRadar, drawMap })
}
