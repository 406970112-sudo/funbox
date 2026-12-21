'use strict'

const { ellipsePath, dashPath } = require('./canvas')

// 首领动作、弱点和协作站位。
module.exports = function installBossArt(game) {
  const { team, c, TAU, white, pi, dist, cyan, clamp, gold } = game
  function kingFloor() {
    const r = game.raid,
      m = r.spec,
      g = team[r.tank],
      s = Math.sin(game.elapsed * 6),
      purple = '#333159'
    c.save()
    c.lineJoin = c.lineCap = 'round'
    const { x, y } = game.chief
    if (!r.stun) {
      const b = game.radPt(g, game.bearing(g, game.chief), 25),
        z = game.radPt(game.chief, game.bearing(game.chief, g), 44)
      c.beginPath()
      c.moveTo(b.x, b.y)
      c.lineTo(z.x, z.y)
      dashPath(c, [6, 9])
      c.lineDashOffset = game.elapsed * 36
      game.stroke('#842331af', 5)
      game.stroke('#ff7942', 3)
      dashPath(c, [])
      c.save()
      c.translate(g.x, g.y + 16)
      c.beginPath()
      ellipsePath(c, 0, 0, 31 + 2 * s, 14 + s, 0, 0, TAU)
      game.stroke('#92232e', 5)
      game.stroke('#ff594b', 3)
      c.restore()
    }
    game.raidHazardsDraw(false)
    if (r.phase === 2 && r.seal) {
      const ok = game.raidChecks()
      for (let j = 0; j < (r.id === 0 ? 2 : 1); j++) {
        const b = r.id === 0 ? r.pos[j] : r.core
        const radius = [48, 34, 68][r.id],
          hot = r.id ? ok.every(Boolean) : ok[j]
        const col = hot
          ? '#60ff9b'
          : r.id === 2
            ? '#7cffff'
            : r.id === 1
              ? '#fb90d7'
              : j
                ? '#55e1ff'
                : '#ffdb34'
        c.save()
        c.translate(b.x, b.y)
        game.bead(0, 0, radius, radius, purple + '55', '#fff')
        game.bead(0, 0, radius - 3, radius - 3, col + '66', purple)
        c.beginPath()
        c.arc(0, 0, radius - 2, 0, TAU)
        game.stroke(col, 4)
        c.beginPath()
        c.arc(0, 0, radius - 10, 0, TAU)
        dashPath(c, [5, 6])
        c.lineDashOffset = game.elapsed * -14
        game.stroke(white, 2)
        dashPath(c, [])
        if (r.id === 1) {
          for (let i = 0; i < 8; i++) {
            c.rotate(pi * 0.25)
            game.bead(18, 0, 10, 8, i % 2 ? '#f23188' : '#fe9cba', '#971854')
          }
          game.bead(0, 0, 12, 12, '#ffe64c', '#4b1032')
          game.glint(0, 0, 8, white)
        }
        if (r.id === 2) {
          game.glint(0, 0, 19, col)
          c.beginPath()
          ellipsePath(c, 0, 0, radius, radius * 1.15, 0, pi, TAU)
          game.stroke('#1884ff88', 7)
          game.stroke(col, 3)
        }
        game.text(
          hot ? '✓' : r.id === 2 ? '避雷罩' : r.id === 1 ? '寄生花' : j ? '2P' : '1P',
          0,
          r.id === 1 ? -37 : 6,
          hot ? col : white
        )
        c.restore()
      }
    }
    if (r.caught >= 0 || r.warning >= 0) {
      const v = team[Math.max(r.caught, r.warning)],
        h = r.caught >= 0
      const a = game.bearing(game.chief, v),
        d = dist(game.chief, v)
      c.save()
      c.translate(x, y)
      c.rotate(a)
      if (h)
        for (let j = 37; j < d - 17; j += 13) {
          if (r.id === 0) {
            game.bead(j, 0, 10, j % 2 ? 6 : 3, '#243853', '#ffb663')
            game.bead(j, 0, 5, 1.8, '#feba45')
          }
          if (r.id === 1) {
            const off = Math.sin(j * 0.1 + game.elapsed * 5) * 6
            game.bead(j, off, 12, 8, '#5e9920', '#315b14')
            game.bead(j - 2, off - 4, 9, 3, '#a7eb48')
          }
          if (r.id === 2) {
            c.beginPath()
            c.moveTo(j - 6, 0)
            c.lineTo(j, s * 8)
            c.lineTo(j + 9, 0)
            game.stroke('#2c5dff', 6)
            game.stroke(cyan, 2)
          }
        }
      c.restore()
      c.beginPath()
      c.arc(v.x, v.y, 76, 0, TAU)
      c.fillStyle = h ? '#47ecc444' : '#ff4b4263'
      c.fill()
      dashPath(c, [8, 5])
      game.stroke(h ? '#05825d' : '#dc1839', 4)
      game.stroke(h ? '#6cffb7' : white, 2)
      dashPath(c, [])
    }
    game.bead(x, y + 33, 53, 19, '#301c4459')
    if (r.seal) {
      c.beginPath()
      c.arc(x, y, 69 + 2 * s, 0, TAU)
      game.stroke(m.deep + '92', 9)
      game.stroke(m.sun, 3)
    }
    c.restore()
  }
  function kingBody() {
    const r = game.raid,
      m = r.spec,
      t = game.elapsed,
      s = Math.sin(t * 6),
      x = game.chief.x,
      y = game.chief.y
    const sh = clamp(game.chief.hit / 0.12, 0, 1),
      fire = r.cast > 0 && r.stun <= 0,
      ex = fire ? (r.id === 0 ? Math.sin(8 * t) * 0.35 : Math.sin(5 * t) * 0.16) : 0
    const a = r.a,
      ch = r.phase == 2
    c.save()
    c.translate(x, y - 8 + (r.id ? 5 : 2) * s + (r.stun ? 10 : 0))
    if (ch || fire)
      for (let j = 0; j < 11; j++) {
        const f = (t * 1.45 + j * 0.537) % 1
        const z = (j & 1 ? 1 : -1) * (37 + 19 * Math.sin(j * 43))
        game.glint(
          z + 4 * Math.cos(f * 8),
          40 - f * 91,
          (ch ? 7 : 4) * Math.sin(f * pi),
          j % 2 ? m.primary : m.sun
        )
      }
    const side = r.facing
    const kick = Math.sin((pi * r.hitBeat) / 0.39) * (r.id === 0 ? 21 : r.id === 1 ? 10 : 15),
      rise = 7 * Math.abs(Math.sin(r.dip))
    c.save()
    c.translate(Math.cos(a) * (kick + 9 * ex - 3 * sh), Math.sin(a) * (kick + 9 * ex) - (fire ? 0 : rise))
    c.rotate(r.stun ? 0.16 * Math.sin(t * 8) : 0.035 * Math.sin(t * 3.7) + ex * 0.24 + sh * 0.048)
    const z = (r.phase === 2 ? 1.09 : 1) * (1 + ex * 0.21)
    c.scale(side * z, z)
    game.sprite(140 + r.id, 0, 0, 124)
    if (sh > 0.76) {
      c.save()
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha = 0.24 * sh
      game.sprite(140 + r.id, 0, 0, 124)
      c.restore()
    }
    if (fire && r.id === 2) {
      c.beginPath()
      c.moveTo(-48, -36)
      for (let i = 0; i < 15; i++) c.lineTo(-45 + i * 6.4, -53 + Math.sin(i * t * 23) * 7)
      c.lineTo(46, -35)
      game.stroke('#288bff', 7)
      game.stroke(white, 2)
    }
    if (r.id === 1)
      for (let i = 0; i < 5; i++) {
        const w = t * 1.72 + (i * TAU) / 5,
          h = Math.cos(w)
        if (h > 0) game.bead(Math.sin(w) * 58, 25 + 6 * h + Math.sin(t * 3 + w) * 4, 5, 6, '#ff62ac', white)
      }
    c.restore()
    if (r.stun)
      for (let i = 0; i < 3; i++) {
        const b = t * 5 + (i * TAU) / 3
        game.glint(37 * Math.cos(b), -65 + 10 * Math.sin(b), 10, gold, 5)
        game.glint(37 * Math.cos(b), -65 + 10 * Math.sin(b), 5, white, 5)
      }
    if (!r.stun) {
      const l = r.seal ? 1.38 : 0.98
      c.beginPath()
      c.arc(0, 5, 60, a - l, a + l)
      game.stroke('#733338', 8)
      game.stroke('#ff8c50', 5)
      game.stroke(white, 1.5)
      c.rotate(a)
      game.crestPath([74, 0, 58, -8, 58, 8], '#ff5636', '#85232a', 2)
    }
    c.restore()
  }
  function kingFront() {
    const r = game.raid,
      s = Math.sin(game.elapsed * 6)
    game.raidHazardsDraw(true)
    c.save()
    c.lineCap = c.lineJoin = 'round'
    if (!(r.phase === 2 && r.seal) && !r.stun && r.caught < 0 && r.warning < 0) {
      const pt = game.radPt(game.chief, r.a + pi, 64),
        lit = game.isRear(team[1 - r.tank]),
        l = lit ? '#63ff9f' : '#ffde3b'
      c.save()
      c.translate(pt.x, pt.y - 3)
      const h = 15 + 1.7 * s + r.impact * 33
      game.bead(0, 0, h, h, '#142342ad', white)
      c.beginPath()
      c.arc(0, 0, h - 2, 0, TAU)
      game.stroke(l, 3)
      c.beginPath()
      for (let i = 0; i < 4; i++) {
        c.rotate(pi / 2)
        c.moveTo(h - 5, 0)
        c.lineTo(h + 3, 0)
      }
      game.stroke('#202942', 5)
      game.stroke(l, 3)
      game.glint(0, 0, 7 + r.impact * 22, l)
      if (r.phase === 0 && r.seal) {
        for (let j = 0; j < 4; j++) game.bead(j * 8 - 12, 24, 3.4, 3.4, j < r.cracks ? l : '#273052', white)
      }
      c.restore()
    }
    if (!r.stun && r.caught === -1) {
      const a = team[r.tank]
      c.save()
      c.translate(a.x, a.y - 79 + 1.8 * s)
      game.crestPath([0, 4, -9, -5, -9, -11, 0, -5, 9, -11, 9, -5], '#ff4e44', white, 2)
      c.restore()
    }
    if (r.warning >= 0 || r.caught >= 0) {
      const u = team[Math.max(r.warning, r.caught)]
      c.save()
      c.translate(u.x, u.y)
      if (r.caught >= 0) {
        const edge = ['#633419', '#255b32', '#273699'][r.id],
          shade = ['#ffb540', '#87d63d', '#86ffff'][r.id]
        for (let j = 0; j < 3; j++) {
          c.beginPath()
          ellipsePath(c, 0, j * 13 - 14, 33 - j * 1.4, 12, 0.19 * (j % 2 ? -1 : 1) + s * 0.12, 0, pi)
          game.stroke(edge, 11)
          game.stroke(shade, 6)
          game.stroke(white, 1.2)
          for (let i = -1; i <= 1; i += 2) game.bead(29 * i, j * 13 - 14, 5, 6, shade, edge)
        }
        game.pill(-12, 2, 24, 17, 4, '#ffcf38', edge)
        game.bead(0, 10, 3, 4, edge)
        c.beginPath()
        c.arc(0, -3, 39, -pi / 2, -pi / 2 + (TAU * r.rescue) / r.aid)
        game.stroke('#2effa4', 6)
        game.stroke(white, 1.5)
      } else {
        c.beginPath()
        c.arc(0, -3, 32, -pi / 2, -pi / 2 + (TAU * r.deadline) / 1.18)
        game.stroke('#ff3b42', 6)
        game.stroke(white, 1.5)
      }
      game.text(r.caught < 0 ? '抓取预警' : 1 + r.caught + 'P 被困', 0, -77, '#ffed66')
      c.restore()
    }
    c.restore()
  }

  Object.assign(game, { kingFloor, kingBody, kingFront })
}
