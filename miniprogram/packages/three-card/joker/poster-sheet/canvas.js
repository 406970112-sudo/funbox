// Palette and Canvas helpers adapted from the FunBox score poster.
const THEMES = {
  blue: { stops: ['#254df5', '#1d39b8', '#12247a'], gold: '#ffdf71', bar: '#3963fa' },
  gold: { stops: ['#432818', '#7c3f14', '#b45309'], gold: '#fff1a3', bar: '#d16a21' },
  dark: { stops: ['#111827', '#262253', '#0f172a'], gold: '#83f6ff', bar: '#7956df' }
}

function buildPosterModel({room, settlementRows, anonymous}) {
  const max = Math.max(1, ...settlementRows.map(row => row.total))
  let rank = 1
  const rows = settlementRows.map((row, i) => {
    if (!room.friends || !i || settlementRows[i - 1].total !== row.total) rank = i + 1
    const name = anonymous && room.friends ? '玩家 ' + (i + 1) : row.name
    return { rank:row.rank || rank, name: name + (row.mine ? '（我）' : ''), total: row.total, ratio: row.total / max }
  })
  return { ...room, name: anonymous ? '小玩家' : room.name, rows, width: 750, height: 640 + rows.length * 64 }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  // 部分真机 Canvas 会把变体选择符画成方框，测宽和绘制都用去掉它们的文本。
  const str = String(text || "").replace(/[\uFE0E\uFE0F]/g, "");
  if (!ctx || typeof ctx.measureText !== "function") return str;
  if (ctx.measureText(str).width <= maxWidth) return str;
  let out = "";
  for (const ch of Array.from(str)) {
    if (ctx.measureText(`${out}${ch}…`).width > maxWidth) break;
    out += ch;
  }
  return `${out}…`;
}

function drawPosterOnCanvas(ctx, model, themeKey = 'blue', logoImage) {
  const theme = THEMES[themeKey] || THEMES.blue
  const { width, height, rows } = model
  function box(x, y, w, h, r, color) {
    roundRectPath(ctx, x, y, w, h, r)
    ctx.fillStyle = color
    ctx.fill()
  }
  function text(value, x, y, size, color, align = 'left', maxWidth = width) {
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    ctx.font = 'bold ' + size + 'px -apple-system, PingFang SC, sans-serif'
    ctx.fillStyle = color
    ctx.fillText(truncateText(ctx, String(value), maxWidth), x, y)
  }
  function dot(x, y, r, color) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()
  }

  const gradient = ctx.createLinearGradient(0, 0, width * 0.4, height)
  theme.stops.forEach((color, i) => gradient.addColorStop(i / 2, color))
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)
  const glow = ctx.createRadialGradient(554, 200, 10, 554, 200, 335)
  glow.addColorStop(0, 'rgba(255,255,255,.33)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, height)

  const sub = 'rgba(255,255,255,.83)'
  box(34, 32, 238, 48, 24, 'rgba(255,255,255,.18)')
  text('小丑牌 · ' + model.mode, 153, 56, 24, '#fff', 'center', 212)
  text(model.date, 716, 56, 23, sub, 'right', 328)
  text(model.title, 38, 134, 45, '#fff')
  text(model.name, 40, 193, 29, sub, 'left', 327)
  text(model.total + ' 分', 35, 257, 66, theme.gold, 'left', 360)
  text('最高一手  ' + model.hand + '  ' + model.best + ' 分', 40, 312, 23, sub, 'left', 355)

  // A small card fan with a three-bell jester cap, drawn in the poster's own scale.
  for (const [x, y, angle, rank, suit] of [[477,216,-.29,'A','♥'], [627,216,.29,'K','♠'], [552,195,0,'J','']]) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    box(-66, -87, 132, 190, 16, 'rgba(0,0,40,.2)')
    box(-66, -95, 132, 190, 16, '#fff9ec')
    const ink = suit === '♥' ? '#e44950' : '#193567'
    text(rank, suit === '♠' ? 41 : -41, -63, 34, ink, 'center')
    if (suit) text(suit, suit === '♠' ? 41 : -41, -26, 32, ink, 'center')
    else {
      for (const [side, color] of [[-1, '#f24d56'], [1, '#3260f1']]) {
        ctx.beginPath()
        ctx.moveTo(0, -23)
        ctx.quadraticCurveTo(side * 55, -70, side * 53, 5)
        ctx.lineTo(side * 35, -7)
        ctx.lineTo(side * 30, 25)
        ctx.lineTo(0, 25)
        ctx.fillStyle = color
        ctx.fill()
        dot(side * 52, 5, 8, '#ffb62d')
      }
      dot(0, -28, 9, '#ffb62d')
      box(-35, 19, 70, 14, 7, '#ffc242')
      text('JOKER', 0, 63, 23, ink, 'center')
    }
    ctx.restore()
  }
  for (const [x,y,r] of [[408,117,24], [681,104,35], [404,302,33], [547,319,19], [704,268,22]]) {
    text('✦', x, y, r, theme.gold, 'center')
  }

  box(34, 360, 682, height - 484, 28, '#fff')
  text(model.friends ? '同牌排名' : '分幕得分', 61, 406, 28, '#172139')
  text(model.friends ? model.mode : '本场巡演', 690, 406, 22, '#677591', 'right')
  rows.forEach((row, i) => {
    const y = 474 + 64 * i
    const leader = row.rank === 1 && model.friends
    dot(82, y, 21, leader ? '#fff0c2' : '#eef2ff')
    text(row.rank, 82, y, 23, leader ? '#ab550a' : '#526caa', 'center')
    text(row.name, 118, y, 25, '#192848', 'left', 185)
    box(317, y - 7, 202, 14, 7, '#edf1fa')
    if (row.ratio) box(317, y - 7, Math.max(8, row.ratio * 202), 14, 7, theme.bar)
    text(row.total + ' 分', 688, y, 27, theme.bar, 'right', 154)
  })
  box(61, height - 205, 626, 1, 0, '#e6ebf4')
  text('巡演伙伴', 61, height - 164, 23, '#677591')
  text(model.team, 688, height - 164, 25, '#16284d', 'right', 475)

  const footer = height - 63
  box(38, footer - 30, 60, 60, 14, '#3866f9')
  if (logoImage) ctx.drawImage(logoImage, 38, footer - 30, 60, 60)
  else text('盒', 68, footer, 32, '#fff', 'center')
  text('你的功能盒', 116, footer, 26, '#fff')
  text('小丑牌 · 巡演战报', 712, footer, 23, sub, 'right')
}

module.exports = { buildPosterModel, drawPosterOnCanvas }
