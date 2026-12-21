const { roundPath, ellipsePath, createSurface, release } = require('../engine/canvas')
const { catalog } = require('../engine/index')

const ink = '#183456',
  blue = '#245ce6',
  white = '#ffffff',
  sun = '#ffe24a'
const colors = {
  primary: ['#ffe976', '#ffb814', '#c36b0b', '#5a2c07'],
  blue: ['#649dff', '#225dec', '#193db2', white],
  paper: [white, '#e7f2ff', '#aac4eb', '#1b56ae'],
  dark: ['#294c75', '#183555', '#0e2544', white],
  red: ['#ff8560', '#dc3d32', '#9b251c', white],
  off: ['#e4ebf4', '#c8d7e4', '#a0b3ca', '#637893'],
  mint: ['#50e3bc', '#0eab82', '#0d7c6b', white]
}
const cap = (x, min, max) => Math.min(max, Math.max(min, x))

class Surface {
  constructor(canvas, art, create = createSurface) {
    this.canvas = canvas
    this.c = canvas.getContext('2d')
    this.art = art
    this.targets = []
    this.create = create
    this.radar = create(192, 192)
    this.paper = create(1, 1)
    this.cacheRevision = -1
    this.lastRadar = -1
  }
  dispose() {
    release(this.paper)
    release(this.radar)
  }
  begin(time, role, run) {
    const c = this.c
    c.setTransform(this.canvas.width / 390, 0, 0, this.canvas.height / 780, 0, 0)
    c.globalAlpha = 1
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.lineJoin = 'round'
    this.t = time
    this.role = role
    this.run = run
    this.targets.length = 0
    this.guest = role === 1
    this.bob = Math.sin(time * 4)
  }
  zone(x, y, w, h, cmd, v) {
    if (!cmd) return
    this.targets.push({ x, y, w, h, cmd, v })
  }
  hit(x, y) {
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const b = this.targets[i]
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b
    }
  }
  gradient(y, h, a, b) {
    const g = this.c.createLinearGradient(0, y, 0, y + h)
    g.addColorStop(0, a)
    g.addColorStop(1, b)
    return g
  }
  rect(x, y, w, h, r, fill, border, lw = 1.6) {
    const c = this.c
    if (w <= 0 || h <= 0) return
    c.beginPath()
    roundPath(c, x, y, w, h, Math.min(r, w * 0.5, h * 0.5))
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (border) {
      c.lineWidth = lw
      c.strokeStyle = border
      c.stroke()
    }
  }
  ball(x, y, r, fill, border, lw, h = r) {
    const c = this.c
    c.beginPath()
    ellipsePath(c, x, y, r, h, 0, 0, Math.PI * 2)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (border) {
      c.lineWidth = lw || 2
      c.strokeStyle = border
      c.stroke()
    }
  }
  text(str, x, y, size = 16, color = ink, align = 'center', max = 385, weight = 800, edge) {
    const c = this.c
    c.font = weight + ' ' + size + 'px sans-serif'
    c.textAlign = align
    c.textBaseline = 'middle'
    if (edge) {
      c.lineWidth = size * 0.21
      c.strokeStyle = edge
      c.strokeText(String(str), x, y, max)
    }
    c.fillStyle = color
    c.fillText(String(str), x, y, max)
  }
  wrap(
    value,
    x,
    y,
    width,
    size = 15,
    lines = 2,
    color = '#3b5374',
    align = 'left',
    lineHeight = size * 1.45
  ) {
    const c = this.c
    c.font = '500 ' + size + 'px sans-serif'
    const rows = []
    let row = ''
    for (const ch of String(value)) {
      if (c.measureText(row + ch).width > width && rows.length + 1 < lines) {
        rows.push(row)
        row = ''
      }
      row += ch
    }
    if (rows.length && row.length <= 2) rows[rows.length - 1] += row
    else rows.push(row)
    rows.forEach((line, i) => this.text(line, x, y + i * lineHeight, size, color, align, width, 500))
  }
  sp(id, x, y, w, h = w, flip = false) {
    const c = this.c
    if (flip) {
      c.save()
      c.translate(x, y)
      c.scale(-1, 1)
      x = 0
      y = 0
    }
    this.art.drawSprite(c, id, x - w / 2, y - h / 2, w, h)
    if (flip) c.restore()
  }
  face(n, x, y, r, mood = 0) {
    this.ball(x, y, r, '#ffe492', white, 2)
    const c = this.c
    c.save()
    c.beginPath()
    c.arc(x, y, r - 1, 0, Math.PI * 2)
    c.clip()
    this.art.drawFace(c, n, 0, mood, x - r, y - r, 2 * r, 2 * r)
    c.restore()
  }
  button(x, y, w, h, label, cmd, v, theme = 'blue', size = 17) {
    const [a, b, edge, color] = colors[theme] || colors.blue
    const r = Math.min(16, h * 0.34)
    this.rect(x, y + 3, w, h, r, edge)
    this.rect(x, y, w, h, r, this.gradient(y, h, a, b), edge, 1.1)
    this.rect(x + 5, y + 2, w - 10, Math.max(2, h * 0.05), 3, 'rgba(255,255,255,.37)')
    this.text(label, x + w / 2, y + h / 2, size, color, 'center', w - 14, 900)
    this.zone(x, y, w, h + 2, cmd, v)
  }
  ribbon(text, x, y, w, h = 26, color = ink, fg = white, size = 14) {
    this.rect(x - w / 2, y - h / 2, w, h, 9, color)
    this.text(text, x, y, size, fg, 'center', w - 6)
  }
  bar(x, y, w, h, t, color, bg = '#e5edf7') {
    this.rect(x, y, w, h, h / 2, bg)
    this.rect(x, y, w * cap(t, 0, 1), h, h / 2, color)
  }
  sky(start = '#52cce9', end = '#204eaf') {
    const c = this.c
    c.fillStyle = this.gradient(0, 780, start, end)
    c.fillRect(0, 0, 390, 780)
    c.save()
    c.translate(195, 202)
    c.rotate(this.t * 0.09)
    c.fillStyle = 'rgba(255,255,255,.075)'
    for (let j = 0; j < 19; j++) {
      c.rotate((Math.PI * 2) / 19)
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(-42, 730)
      c.lineTo(42, 730)
      c.fill()
    }
    c.restore()
  }
  paperBase(top) {
    this.rect(0, top - 4, 390, 815 - top, 26, 'rgba(13,55,81,.2)')
    this.rect(0, top, 390, 811 - top, 26, this.gradient(top, 780 - top, white, '#edf7ff'))
  }
  title(name, y = 36, size = 29) {
    const c = this.c
    c.save()
    c.translate(195, y)
    c.rotate(-0.044)
    const left = String(name).slice(0, 2),
      right = String(name).slice(2)
    if (!right) {
      this.text(left, 0, 0, size, white, 'center', 196, 900, ink)
    } else {
      const pivot = (left.length - right.length) * size * 0.5
      this.text(left, pivot - 1, 0, size, white, 'right', size * 2, 900, ink)
      this.text(right, pivot, 0, size, sun, 'left', size * right.length, 900, ink)
    }
    c.restore()
  }
  purse(a, x, y, w, cmd = 'bag') {
    this.rect(x, y, w, 40, 20, '#173c67', white, 1.6)
    this.text('背包', x + 23, y + 20, 13, white)
    this.sp(163, x + w - 85, y + 20, 26)
    this.text(a.parts, x + w - 63, y + 20, 15, white)
    this.sp(10, x + w - 37, y + 20, 26)
    this.text(a.med, x + w - 15, y + 20, 15, white)
    this.zone(x, y - 2, w, 44, cmd)
  }
  option(y, id, name, desc, cmd, v, special = false, h = 85) {
    this.rect(20, y + 3, 350, h, 16, special ? '#df9629' : '#bad5fb')
    this.rect(
      20,
      y,
      350,
      h,
      16,
      this.gradient(y, h, white, special ? '#fff0c1' : '#edf5ff'),
      special ? '#ffc241' : '#bbd9ff'
    )
    this.sp(id, 58, y + h / 2, Math.min(h - 8, 60))
    this.text(name, 97, y + h * 0.3, 18, ink, 'left', 244)
    this.wrap(desc, 97, y + (h > 110 ? 61 : h * 0.61), 239, 13.5, 2, '#405879', 'left', 17)
    if (cmd) this.text('›', 351, y + h / 2, 25, blue)
    this.zone(20, y, 350, h, cmd, v)
  }
  toast(msg) {
    const w = cap(msg.length * 15 + 38, 136, 360)
    this.ribbon(msg, 195, 211, w, 43, 'rgba(17,39,71,.96)', white, 15)
  }
}
module.exports = { Surface, cap, ink, blue, white, sun, C: catalog }
