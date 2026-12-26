// Kept separate from the atlas renderer so the first frame works even
// before the online asset manifest, downloads or image decoding finish.
const palettes = [
  ['#75b7ff', '#a8dfff', '#e2f7ff', '#92cf39'],
  ['#f698c0', '#ffd7da', '#fff5d6', '#ff729a'],
  ['#8e87fa', '#d9bcfc', '#ffe9f4', '#ce80fa'],
  ['#ee8156', '#ffb558', '#ffedaf', '#f7cb62'],
  ['#563f7e', '#d16371', '#ffb481', '#f09856'],
  ['#28afe0', '#75eff0', '#ffe8b3', '#6de03b'],
  ['#089bd5', '#0088c4', '#24539e', '#56ecda'],
  ['#292863', '#475bb3', '#6bbbcf', '#a1ed9b'],
  ['#215591', '#59c5d0', '#d7f6ff', '#a7e8ff'],
  ['#26255f', '#5849b8', '#b281e9', '#c28fff'],
]
const labels = {
  'loot-shield': ['盾', '#298bec'],
  'loot-magnet': ['磁', '#e6515b'],
  'loot-clock': ['缓', '#9263e1'],
  'loot-star': ['倍', '#eb8e24'],
  'loot-wing': ['翼', '#29b9cb'],
  chest: ['宝', '#db7827'],
  cup: ['杯', '#efa332'],
  hp: ['♥', '#ee4b72'],
  star: ['★', '#efad30'],
}
function roundBox(g, x, y, w, h, r, color) {
  g.fillStyle = color
  g.beginPath()
  g.moveTo(x + r, y)
  g.lineTo(x + w - r, y)
  g.quadraticCurveTo(x + w, y, x + w, y + r)
  g.lineTo(x + w, y + h - r)
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  g.lineTo(x + r, y + h)
  g.quadraticCurveTo(x, y + h, x, y + h - r)
  g.lineTo(x, y + r)
  g.quadraticCurveTo(x, y, x + r, y)
  g.fill()
}
function disc(g, x, y, r, c) {
  g.fillStyle = c
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
}
function cat(g, look) {
  const fur = ['#ffab51', '#c0c6db', '#ca906c', '#5b6183'][look]
  const band = ['#e53046', '#7f71ee', '#ef7c98', '#3bcfa5'][look]
  const cream = '#fff7ee'
  roundBox(g, 28, 48, 45, 44, 20, '#eedcd9')
  roundBox(g, 30, 47, 42, 40, 19, cream)
  for (const x of [29, 71]) {
    disc(g, x, 85, 10, '#efd8cc')
    disc(g, x, 83, 10, cream)
    g.save()
    g.translate(x, 21)
    g.rotate(x < 50 ? -0.55 : 0.55)
    roundBox(g, -11, -15, 22, 36, 11, cream)
    roundBox(g, -7, -10, 14, 27, 7, '#ffada4')
    g.restore()
  }
  roundBox(g, 15, 13, 70, 52, 27, fur)
  roundBox(g, 16, 27, 68, 39, 19, cream)
  roundBox(g, 25, 62, 50, 8, 4, band)
  disc(g, 50, 71, 5, '#e79e24')
  disc(g, 49, 70, 4, '#ffd652')
  roundBox(g, 14, 22, 72, 7, 3, '#724947')
  for (const x of [35, 65]) {
    disc(g, x, 24, 13, '#b86b33')
    disc(g, x, 23, 12, '#ffc855')
    disc(g, x, 23, 9, '#426bad')
    disc(g, x, 21, 7, '#5ecdf1')
    disc(g, x - 3, 19, 2, '#fff')
    disc(g, x, 46, 5.5, '#44324c')
    disc(g, x - 1.5, 44, 2, '#fff')
    disc(g, x < 50 ? 26 : 74, 54, 4, '#ffb5a4')
  }
  g.beginPath()
  g.strokeStyle = '#692f34'
  g.lineWidth = 1.8
  g.moveTo(43, 51)
  g.quadraticCurveTo(46, 57, 50, 51)
  g.quadraticCurveTo(54, 57, 57, 51)
  g.stroke()
  disc(g, 50, 50, 2.5, '#eb867b')
}
function drawTitle(g, x, y, w, h) {
  g.save()
  g.translate(x + w * 0.5, y + h * 0.5)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.font = 'bold ' + Math.round(w * 0.183) + 'px sans-serif'
  g.strokeStyle = '#fff'
  g.lineWidth = 0.038 * w
  g.strokeText('下100层', 0, 0)
  g.fillStyle = '#ff7640'
  g.fillText('下100层', 0, 0)
  g.restore()
}
function backdrop(g, scene, x, y, w, h) {
  const sky = g.createLinearGradient(0, y, 0, y + h)
  const colors = palettes[scene]
  sky.addColorStop(0, colors[0])
  sky.addColorStop(0.5, colors[1])
  sky.addColorStop(1, colors[2])
  g.fillStyle = sky
  g.fillRect(x, y, w, h)
}
function fallback(g, key, x, y, w, h, look) {
  if (key.startsWith('sky')) return backdrop(g, Number(key.slice(-1)), x, y, w, h)
  if (key === 'home') {
    backdrop(g, 0, x, y, w, h)
    return drawTitle(g, 12, -4, 843, 412)
  }
  if (key === 'title') return drawTitle(g, x, y, w, h)
  g.save()
  g.translate(x, y)
  g.scale(w / 100, h / 100)
  if (/^(fly|smile|blink|glide|run|idle)/.test(key)) cat(g, look)
  else if (key === 'coin' || key === 'brightCoin') {
    disc(g, 50, 52, 43, '#de811a')
    disc(g, 50, 46, 41, '#ffd547')
    disc(g, 50, 47, 32, '#f8a115')
    roundBox(g, 44, 26, 12, 41, 5, '#fff0ac')
  } else if (labels[key]) {
    const [label, color] = labels[key]
    disc(g, 50, 50, 46, '#fff4d6')
    disc(g, 50, 50, 40, color)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'bold 52px sans-serif'
    g.fillStyle = '#fff'
    g.fillText(label, 50, 51)
  } else if (key.startsWith('board')) {
    roundBox(g, 3, 17, 94, 73, 15, '#aa633e')
    roundBox(g, 2, 11, 96, 45, 11, palettes[Number(key.slice(-1))][3])
    roundBox(g, 8, 17, 82, 7, 3, '#fff3cb')
  } else if (key === 'belt' || key === 'rail') {
    roundBox(g, 0, 5, 100, 90, 12, key === 'belt' ? '#248bd8' : '#d73957')
  } else if (key === 'arrow') {
    g.strokeStyle = '#fff'
    g.lineWidth = 26
    g.beginPath()
    g.moveTo(18, 5)
    g.lineTo(86, 50)
    g.lineTo(18, 96)
    g.stroke()
  } else if (key === 'spike' || key === 'top') {
    g.fillStyle = key === 'spike' ? '#f42d51' : '#6d6ba5'
    g.beginPath()
    g.moveTo(50, 2)
    g.lineTo(0, 98)
    g.lineTo(100, 98)
    g.fill()
  } else if (key === 'spring') {
    for (let i = 0; i < 4; i++) roundBox(g, 9 + i * 24, 18, 10, 76, 4, '#9d78db')
    roundBox(g, 0, 3, 100, 39, 7, '#ff6b97')
    roundBox(g, 0, 78, 100, 18, 7, '#7656b5')
  } else if (key === 'crumble') {
    roundBox(g, 3, 8, 94, 86, 13, '#d9803c')
    roundBox(g, 7, 14, 86, 35, 10, '#fdb157')
    g.strokeStyle = '#914520'
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(47, 8)
    g.lineTo(34, 44)
    g.lineTo(65, 54)
    g.lineTo(50, 94)
    g.stroke()
  } else if (key === 'cloud') {
    roundBox(g, 6, 34, 88, 55, 25, '#fff')
    disc(g, 52, 34, 29, '#fff')
  }
  g.restore()
}

module.exports = { fallback }
