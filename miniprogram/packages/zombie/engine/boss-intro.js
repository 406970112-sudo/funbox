'use strict'

const { drawBoss, bossMotion } = require('./boss-motion')

// 首领入场、转阶段和击退动画。
module.exports = function installBossIntro(game) {
  const { settings, c, TAU } = game
  function raidShow(mode, t) {
    const { id, phase, name, title } = game.raid,
      open = mode === 'intro',
      ko = mode === 'death'
    const end = open ? 3.25 : ko ? 1.85 : 1.6,
      hit = open ? 0.92 : ko ? 0.52 : 0.29,
      exit = open ? 2.58 : ko ? 1.33 : 1.09
    const [night, base, lit, ice] = [
      ['#401b35', '#fe552a', '#ffca25', '#fff5ad'],
      ['#471653', '#ef3886', '#ff93dd', '#fff5ae'],
      ['#142774', '#4561ee', '#36dffd', '#eaffff']
    ][id]
    const navy = '#101e42',
      paper = '#fffbea',
      { sin, cos } = Math
    const unit = (x) => Math.max(0, Math.min(1, x)),
      at = (s, d) => unit((t - s) / d),
      ease = (a) => a * a * (3 - 2 * a),
      go = (s, d) => ease(at(s, d)),
      fly = (a) => 1 - (1 - a) ** 3
    const up = go(0, open ? 0.24 : 0.15),
      fall = go(exit, end - exit - 0.09),
      live = up * (1 - fall),
      age = t - hit
    const cut = open ? go(0.54, 0.41) : 1,
      force = age > 0 ? Math.exp(-age * 8) : 0,
      front = go(hit - 0.2, 0.23) * (1 - go(exit, 0.23))
    const soft = settings.shake === false ? 0 : 1
    function board(x, y, r = 0, z = 1) {
      c.save()
      c.translate(x, y)
      c.rotate(r)
      c.scale(z, z)
    }
    function wash(a) {
      c.save()
      c.globalAlpha *= unit(a)
    }
    function ring(x, y, r, w, col, a = 0, b = TAU) {
      c.beginPath()
      c.arc(x, y, r, a, b)
      game.stroke(col, w)
    }
    function pop(n, r, inner, col, edge = null, w = 2) {
      c.beginPath()
      for (let i = 0; i < n * 2; i++) {
        const a = (i * Math.PI) / n - 0.5 * Math.PI,
          l = i % 2 ? inner : r * (n === 5 ? 1 : 0.94 + 0.06 * sin(18 * i))
        c.lineTo(l * cos(a), l * sin(a))
      }
      c.closePath()
      game.leadInk(col, edge)
      if (edge && w > 1.5) game.stroke(edge, w)
    }
    function word(txt, y, s, w, col, back, outline) {
      c.font = '1000 ' + s + 'px "PingFang SC","Microsoft YaHei",system-ui,sans-serif'
      const size = Math.max(1, s * 0.13)
      if (outline) {
        c.strokeStyle = ice
        c.lineWidth = size * 2.35
        c.strokeText(txt, 0, y + 4, w)
        c.strokeStyle = navy
        c.lineWidth = size * 1.96
        c.strokeText(txt, 0, y + 4, w)
      }
      c.strokeStyle = back
      c.lineWidth = size * 1.53
      c.strokeText(txt, 0, y, w)
      c.fillStyle = col
      c.fillText(txt, 0, y, w)
      c.strokeStyle = col
      c.lineWidth = Math.max(0.6, size * 0.18)
      c.strokeText(txt, 0, y, w)
    }
    function flower(x, y, s, r) {
      board(x, y, r, s)
      for (let j = 0; j < 5; j++) {
        c.rotate(TAU / 5)
        game.oval(0, -9, 7, 10, j % 2 ? '#ffb8e4' : '#ff759e', '#882463', 1.6)
      }
      game.oval(0, 0, 7, 7, '#ffe665', '#b32c6c', 1.3)
      game.oval(-1, -2, 2.8, 2, paper)
      c.restore()
    }
    function zap(x, y, b, h, z, seed) {
      c.beginPath()
      c.moveTo(x, y)
      for (let j = 1; j < 13; j++) {
        const k = j / 13,
          offset = sin(j * 28 + seed + 15 * t) * 13 + cos(7 * t + seed) * 7
        c.lineTo(x + (b - x) * k + offset, y + (h - y) * k + sin(j * 1.6 + seed) * 10)
      }
      c.lineTo(b, h)
      game.stroke('#287eff4f', z * 4)
      game.stroke('#2dd5fd', z * 1.8)
      game.stroke('#e9ffff', z * 0.62)
    }
    function fist() {
      game.pill(-46, 19, 92, 51, 15, '#ed4922', navy, 4)
      game.pill(-48, 40, 96, 20, 7, '#ffa524', navy, 4)
      for (let i = -1; i < 2; i++) game.stitch(i * 23, 45, i * 23 - 7, 55, 7, navy, null)
      game.pill(-60, -49, 118, 89, 26, '#ed4116', navy, 4)
      for (let j = 0; j < 4; j++) {
        const x = 27 * j - 56,
          y = -55 + Math.abs(j - 1) * 3
        game.pill(x, y, 30, 55, 13, '#ff9013', '#862b26', 3)
        game.pill(x + 6, y + 5, 17, 9, 5, '#ffde59', null)
      }
      board(-14, 17, -0.17)
      game.pill(-42, -14, 84, 29, 14, '#ff7823', navy, 4)
      game.stitch(-30, -5, 16, -5, 6, '#ffc83f', null)
      c.restore()
      game.glint(34, -43, 13, paper)
    }
    function punch() {
      if (age > -0.55 && age < 0.39) {
        const drive = go(hit - 0.31, 0.31),
          clear = go(hit + 0.055, 0.29),
          size = (0.48 + 0.82 * drive) * (1 - clear)
        if (size > 0.01)
          for (const side of [-1, 1]) {
            board(
              side * (240 - 116 * drive),
              -189 + 244 * drive + 95 * clear,
              side * (0.21 + 0.67 * (1 - drive)),
              size
            )
            c.scale(side, 1)
            for (let j = 0; j < 3; j++)
              game.stitch(-43 + j * 34, -44, -64 + j * 34, -130 - j * 26, 8, ice, base, 2)
            fist()
            c.restore()
          }
      }
    }
    function signature() {
      if (!id) {
        for (const side of [-1, 1]) {
          board(0, 101, 0.16 * side)
          for (let j = 0; j < 4; j++) {
            const z = go(hit - 0.05 + j * 0.045, 0.29),
              x = side * (61 + j * 37)
            game.crestPath(
              [x, 6, x + side * 19, -z * (54 + 31 * j), x + side * 31, 6],
              j % 2 ? lit : base,
              night,
              3
            )
          }
          c.restore()
        }
      } else if (id === 1) {
        for (const side of [-1, 1]) {
          c.save()
          c.scale(side, 1)
          const count = go(open ? 0.13 : 0, open ? 0.91 : 0.4) * 14
          let x = 37,
            y = 186
          c.beginPath()
          c.moveTo(x, y)
          for (let j = 1; j <= 14; j++) {
            const v = Math.min(j, count),
              a = v * 0.72 + sin(t * 3) * 0.46
            x = 38 + Math.min(104, v * 28) - cos(a) * 29
            y = 186 - 31 * v + 13 * sin(a)
            c.lineTo(x, y)
          }
          game.stroke('#29254e', 20)
          game.stroke('#2eab80', 14)
          game.stroke('#90ea86', 4)
          for (let j = 4; j < count; j += 2) {
            const a = j * 0.72 + sin(t * 3) * 0.46
            board(142 - cos(a) * 29, 186 - 31 * j + 13 * sin(a), j % 4 ? 0.73 : -0.83, 0.88)
            game.oval(0, -15, 11, 22, '#63db72', navy, 2)
            game.stitch(1, 1, 0, -27, 2, '#168961', null)
            c.restore()
          }
          if (count > 2) flower(x, y, 1.52, side * t * 2)
          c.restore()
        }
      } else {
        board(0, -28, t * 0.4)
        for (let j = 0; j < 8; j++) {
          c.rotate(TAU / 8)
          const r = 163 + sin(8 * t) * 7
          ring(0, 0, r, 12, '#0c2e80', 0.05, 0.63)
          ring(0, 0, r, 6, lit, 0.05, 0.63)
          ring(0, 0, r + 14, 3, ice, 0.18, 0.31)
          if (j % 2) zap(r, 0, r + 117, -12, 3, j)
          game.oval(r, 0, 8, 8, paper, navy, 3)
        }
        c.restore()
        if (age > -0.58 && age < 0.36)
          for (const side of [-1, 1]) zap(side * 142, -305, side * 74, -62, 6, side)
      }
    }
    function confetti(n, a, x, y, h, large) {
      if (a <= 0 || a >= 1) return
      wash(1 - goFraction(a, 0.58))
      for (let j = 0; j < n; j++) {
        const u = j * 2.4 + 0.3,
          r = (80 + (137 * (j % 7)) / 6) * fly(a)
        board(
          x + cos(u) * r,
          y + sin(u) * r * 0.81 - h * a * (1 - a) + 146 * a * a,
          u + 5 * a,
          (large ? 1 : 0.65) * (0.6 + (j % 4) * 0.19)
        )
        if (j % 3 === 0) pop(5, 14, 7, '#ffdc40', navy)
        else if (id === 1) game.oval(0, 0, 5, 12, j % 2 ? lit : paper, '#941658')
        else if (id === 2)
          game.crestPath([-1, -15, -8, 3, -1, 2, -4, 13, 8, -4, 2, -3, 5, -15], ice, lit, 2)
        else
          game.crestPath(
            [-8, -3, -4, -11, 6, -8, 10, 2, 1, 10, -9, 8],
            j % 2 ? '#9a5861' : '#ff953e',
            navy,
            2
          )
        c.restore()
      }
      c.restore()
    }
    function goFraction(x, a) {
      return ease(unit((x - a) / (1 - a)))
    }
    c.save()
    c.translate(195, 162)
    c.scale(0.56, 0.56)
    c.lineJoin = c.lineCap = 'round'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.globalAlpha = 1
    wash(live)
    game.rect(-360, -318, 720, 605, '#10133412')
    const band = ko ? 190 : open ? 88 + 78 * cut : 146
    board(0, -27, id === 1 ? 0.12 : -0.12)
    const h = band * up
    if (h > 1) {
      game.rect(-394, -h - 8, 788, 2 * h + 16, night)
      game.rect(-394, -h - 3, 788, 2 * h + 6, lit)
      c.beginPath()
      c.rect(-395, -h, 790, 2 * h)
      c.clip()
      const gradient = c.createRadialGradient(0, 0, 21, 0, 0, 316)
      gradient.addColorStop(0, lit)
      gradient.addColorStop(0.56, base)
      gradient.addColorStop(1, night)
      game.rect(-395, -h, 790, 2 * h, gradient)
      for (let j = 0; j < 32; j++) {
        c.rotate(TAU / 32)
        const r = 76 + cos(j * 37 - t * 6) * 39
        game.crestPath([r, 0, 410, -9, 410, 14 + (j % 5) * 7], j % 2 ? '#ffffff2e' : '#13053636', null)
      }
      for (const s of [-1, 1]) {
        board(0, s * h)
        c.scale(1, -s)
        c.beginPath()
        for (let j = 0; j < 40; j++)
          for (let k = 0; k < 3; k++) {
            const x = j * 12 - 234 + (k % 2) * 6,
              y = k * 10 + 5,
              r = 3 - k * 0.75
            c.moveTo(x + r, y)
            c.arc(x, y, r, 0, TAU)
          }
        c.fillStyle = '#1118355c'
        c.fill()
        if (!id)
          for (let j = 0; j < 20; j++) {
            const x = j * 26 - 275 + ((t * 54) % 26)
            game.crestPath([x, 0, x + 13, 0, x + 22, 13, x + 9, 13], navy, null)
          }
        c.restore()
      }
    }
    c.restore()
    if (live && !ko) signature()
    c.restore()
    const arrive = fly(at(0, open ? 0.34 : 0.29)),
      land = go(exit, end - exit - 0.2)
    const rise = sin(land * Math.PI)
    let size = 104 + arrive * (open ? 432 - 211 * cut : 114),
      x = 0,
      y = open ? arrive * (82 - 127 * cut) : -17 * arrive,
      r = 0
    if (ko) {
      const lift = go(0.06, 0.38),
        out = at(hit, 0.63)
      x = (id === 1 ? -1 : 1) * out * 265 + sin(t * 39) * 5 * soft * lift
      y = -49 * lift - 154 * sin(out * Math.PI) + 202 * out * out
      size = 104 + lift * 101 - 161 * out
      r = -0.16 * lift + out * 5.7
      if (id === 1) {
        x = -208 * out + 57 * sin(8 * out)
        y = -49 * lift - 289 * out - 38 * sin(out * Math.PI * 2)
        r = 0.17 * lift - 3.4 * out
      }
      if (id === 2) {
        x = sin(t * 27) * (lift * 14 + out * 66)
        y = -49 * lift - 376 * out * out
        r = -0.18 * lift + out * 2
        if (t < 1 && lift) {
          wash(lift * (1 - go(0.78, 0.22)))
          for (const a of [-1, 1]) zap(a * 159, -160 + sin(t * 17) * 27, x, y, 4 * lift + 0.1, a)
          c.restore()
        }
      }
    } else {
      const bob = arrive * (1 - land)
      x = sin(t * 3.5) * (id === 1 ? 16 : 4) * bob
      r = (id === 1 ? 0.087 * sin(t * 4) : id === 0 ? -0.065 + 0.022 * cos(8 * t) : 0.05 * cos(4 * t)) * bob
      if (id === 0) y += bob * (force * 26 - 53 * sin(cut * Math.PI))
      if (id === 1) y += bob * (16 * cos(t * 4) + 86 * (1 - cut))
      if (id === 2) y += bob * (11 * sin(7 * t) - 45 * (1 - cut))
      y = y * (1 - land) - rise * (id === 0 ? 82 : id === 1 ? 15 : 41)
      size += (104 - size) * land
      x += sin(74 * t) * force * 6 * soft * (1 - land)
      if (id === 2 && rise > 0.05) {
        wash(rise * 0.42)
        zap(67, -344, 0, 40, 9, 2)
        c.restore()
      }
      if (open && cut < 1) {
        const aperture = 108 + 194 * cut
        c.save()
        c.rotate(id === 1 ? 0.12 : -0.12)
        c.beginPath()
        c.rect(-300, -27 - aperture, 600, 2 * aperture)
        c.clip()
        c.rotate(id === 1 ? -0.12 : 0.12)
      }
    }
    if (!ko || age < 0.63) {
      board(x, y, r)
      const motion = bossMotion(['ring', 'spores', 'bolt'][id], age, hit, { hold: 0.14, recovery: 0.52 })
      drawBoss(game, id, game.chief, size, 1, motion, ko && age > 0, t)
      c.restore()
    }
    if (open && cut < 1) c.restore()
    if (!ko && !id && live) {
      wash(live)
      punch()
      c.restore()
    }
    if (ko && age > -0.27 && age < 0.84) {
      const u = at(hit, 0.84)
      wash(go(hit - 0.27, 0.22) * (1 - u * u))
      board(0, -39, -0.16)
      if (!id) {
        for (const side of [-1, 1]) {
          const z = go(hit - 0.18, 0.18),
            v = go(hit, 0.44)
          board(side * (224 - 180 * z + 183 * v), v * 118, -side * (1.57 - v * 3), 0.78)
          fist()
          c.restore()
        }
      } else if (id === 1) {
        for (let j = 0; j < 9; j++) {
          c.rotate(TAU / 9)
          flower(103 + 129 * fly(u), -104 * u, 1 + 0.42 * cos(j * 2 + u * 4), t * 5)
        }
      } else {
        for (let j = 0; j < 8; j++) {
          c.rotate(TAU / 8)
          const r = 122 + 124 * u
          ring(0, 0, r, 8, base, 0.03, 0.64)
          ring(0, 0, r, 3, ice, 0.04, 0.61)
          zap(r, 0, r + 66, 26, 2, j)
        }
      }
      c.restore()
      c.restore()
    }
    if (!ko && age > 0) {
      const k = unit(age / 0.58)
      wash((1 - k) * live)
      board(0, id === 0 ? 82 : -40)
      if (!id) c.scale(1, 0.34)
      ring(0, 0, 66 + 220 * fly(k), 8, lit)
      ring(0, 0, 59 + 220 * fly(k), 3, paper)
      c.restore()
      c.restore()
    }
    confetti(ko ? 26 : 16, age / (ko ? 1.21 : 0.78), 0, !id && !ko ? 79 : -20, !id ? 359 : 146, ko)
    if (!ko && front > 0) {
      wash(front)
      board(0, open ? -234 : -213, 0, 1)
      const h = open ? '街区首领来袭' : '第 ' + (phase + 1) + ' 阶段'
      game.pill(-62, -15, 124, 30, 15, navy, lit, 2)
      word(h, 0, 21, 112, paper, navy)
      for (let j = 0; j < 3; j++)
        for (const s of [-1, 1]) {
          const x = s * (78 + j * 14 + 4 * sin(t * 7))
          game.stitch(x, -6, x - s * 6, 0, 4, j === 2 ? base : lit, null)
          game.stitch(x, 6, x - s * 6, 0, 4, j === 2 ? base : lit, null)
        }
      c.restore()
      c.restore()
    }
    const state = go(hit - 0.04, 0.19) * (1 - go(exit, 0.27))
    if (state > 0) {
      wash(state)
      const rebound = sin(Math.min(1, Math.max(0, age) * 3.2) * Math.PI) * 0.1
      board((1 - state) * (age < 0.2 ? 195 : -195), ko ? 7 : open ? 173 : 127, -0.088, state + rebound)
      if (ko) {
        pop(15, 159, 96, '#ff7526', navy, 6)
        pop(15, 139, 80, '#ffde3e', paper, 3)
      } else {
        game.crestPath(
          [-220, 49, -168, 4, -226, -27, -111, -24, -76, -49, 212, -35, 156, 9, 226, 25, 113, 27, 73, 45],
          navy,
          night,
          4
        )
        for (const s of [-1, 1]) game.stitch(83 * s, -42, 180 * s, -42, 4, lit, null)
      }
      c.transform(1, 0, -0.1, 1, 0, 0)
      const gr = c.createLinearGradient(0, -20, 0, 26)
      gr.addColorStop(0, paper)
      gr.addColorStop(0.61, ko ? '#ffe46c' : ice)
      gr.addColorStop(1, ko ? '#ff8e12' : lit)
      word(ko ? '击破' : open ? name : title, 0, ko ? 83 : open ? 66 : 52, 307, gr, navy, true)
      if (open) {
        game.pill(-91, 52, 182, 33, 15, lit, navy, 3)
        word(title, 69, 23, 160, navy, lit)
      }
      for (const s of [-1, 1]) {
        const z = 10 + 5 * cos(9 * t + s)
        game.glint(153 * s, -24 * s, z * 1.3, lit)
        game.glint(153 * s, -24 * s, z, paper)
      }
      c.restore()
      c.restore()
    }
    if (!ko && land === 1) {
      const u = at(end - 0.2, 0.2)
      wash(1 - u)
      board(0, 42)
      c.scale(1, 0.31)
      ring(0, 0, 40 + u * 64, 6, lit)
      ring(0, 0, 36 + u * 64, 2, paper)
      c.restore()
      c.restore()
    }
    c.restore()
  }

  Object.assign(game, { raidShow })
}
