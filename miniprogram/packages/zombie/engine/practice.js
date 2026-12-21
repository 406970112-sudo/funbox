'use strict'

const { roundPath, ellipsePath, drawFrame, release } = require('./canvas')

// 试枪场与精英怪训练。
module.exports = function installPractice(game) {
  const { clamp, previewLink, enemies, p, targetID, c, createCanvas, TAU, sprites } = game
  let rangeTimer = 0
  let refill = 0
  let roundRobin = 0
  let meadow = null
  function freeRange() {
    release(meadow)
    meadow = null
  }
  function keepInside(a) {
    a.x = clamp(a.x, 1881, 2119)
    a.y = clamp(a.y, 2324, 2482)
  }
  function rangeStep(dt) {
    refill -= dt
    rangeTimer -= dt
    if (previewLink >= 0) game.energy = Math.min(100, game.energy + dt * 18)
    const boss = enemies.find((e) => e.elite && e.hp > 0)
    if (boss) rangeTimer = 0.76
    if (!boss && rangeTimer <= 0) {
      const sign = p.x > 2000 ? -1 : 1
      const e = game.addFoe(80 + targetID, p.x + sign * 148, clamp(p.y - 16, 2350, 2446))
      keepInside(e)
      e.face = -sign
      e.pose.side = -sign
      e.max = e.hp = targetID === 6 ? 315 : 345
      e.skill = 0.44
      e.pose.arrive = game.elapsed
      rangeTimer = 1
    }
    if (refill <= 0 && enemies.filter((v) => v.hp > 0 && !v.elite).length < 3) {
      const i = roundRobin++ % 6,
        sign = p.x > 2000 ? -1 : 1
      let e = game.addFoe(
        [4, 5, 4, 6, 4, 4][i],
        2000 + sign * [94, 113, 38, 120, 84, 120][i],
        2400 + [-79, 76, 84, -64, -80, 63][i]
      )
      e.v *= 0.76
      e.hp = e.max = e.n === 6 ? 46 : 18
      refill = game.elapsed < 1 ? 0.42 : 1.08
    }
  }
  function rangeGround() {
    // 镜头锚点在屏幕 y=316，1.29 倍下可见区约为场地 y=-245 到 360。
    // 上下分别留出震屏余量，操控区下方也要有完整的草地。
    const left = -200,
      top = -270,
      width = 400,
      height = 660
    c.save()
    c.translate(2000, 2400)
    if (!meadow) {
      meadow = createCanvas(width * 2, height * 2)
      const m = meadow.getContext('2d')
      m.scale(2, 2)
      m.translate(-left, -top)
      m.fillStyle = '#a9d865'
      m.fillRect(left, top, width, height)
      const lawn = game.asphalt(game.sectors[44])
      const pix = lawn.width / 400
      function grass(y, h) {
        m.drawImage(
          lawn.image,
          lawn.x + 62 * pix,
          lawn.y + 62 * pix,
          275 * pix,
          h * 0.55 * pix,
          left,
          y,
          width,
          h
        )
      }
      grass(-250, 500)
      grass(162, top + height - 162)
      const hedge = (n, x, y, size, angle = 0) => {
        m.save()
        m.translate(x, y)
        m.rotate(angle)
        m.fillStyle = '#245a3655'
        m.beginPath()
        ellipsePath(m, 2, size * 0.24, size * 0.37, size * 0.106, 0, 0, TAU)
        m.fill()
        if (sprites[n]) drawFrame(m, sprites[n], -size * 0.5, -size * 0.5, size, size)
        m.restore()
      }
      const ring = (x, y, r, color) => {
        m.strokeStyle = color
        m.lineWidth = 2
        m.beginPath()
        m.arc(x, y, r, 0, TAU)
        m.stroke()
      }
      m.fillStyle = '#eaff9b36'
      m.fillRect(left, top, width, height)
      const shade = m.createLinearGradient(0, 210, 0, 365)
      shade.addColorStop(0, '#1d704000')
      shade.addColorStop(1, '#1d704080')
      m.fillStyle = shade
      m.fillRect(left, 210, width, 180)
      m.strokeStyle = '#eaffc587'
      m.lineWidth = 2
      m.beginPath()
      roundPath(m, -134, -97, 268, 193, 30)
      m.stroke()
      m.beginPath()
      m.moveTo(0, -97)
      m.lineTo(0, 97)
      m.stroke()
      ring(0, 0, 39, '#eaffc587')
      ring(0, 0, 3, '#eaffc587')
      for (let i = -3; i <= 3; i++) {
        hedge(40, i * 51, -211, 122)
        hedge(40, i * 52, -151 + (i % 2) * 4, 111)
        hedge(40, i * 57, 162, 141)
      }
      for (let k of [-1, 1]) {
        hedge(42, k * 124, 215, 53)
        hedge(42, k * 52, 321, 43)
        hedge(40, k * 162, 270, 102)
        hedge(40, k * 143, 345, 123)
        for (let j = 0; j < 6; j++) {
          hedge(42, 152 * k, j * 47 - 120, 48 + 7 * (j % 2))
        }
        hedge(40, k * 146, -107, 88)
        hedge(39, k * 137, 89, 50)
        hedge(40, k * 148, 131, 86)
      }
      for (let i = -2; i <= 2; i++) {
        hedge(41, i * 67, -120, 74)
        hedge(41, i * 67, 117, 74)
      }
      for (let i = 0; i < 9; i++) hedge(42, -157 + (i % 2) * 9 + 39 * i, i % 2 ? 117 : -113, 40)
    }
    c.drawImage(meadow, left, top, width, height)
    c.restore()
  }

  Object.assign(game, { freeRange, keepInside, rangeStep, rangeGround })
}
