const { C, ink, white, blue, sun, cap } = require('./surface')
const { chartPoint, pinPoint, paintRoom } = require('../engine/index')
const { distance } = require('../expedition')

const types = ['建筑搜刮', '随机事件', '双人任务', '隐藏宝箱']
const point = (m) => chartPoint(m.x, m.y)
function city(p, r, s) {
  const a = s.atlas,
    radio = r.radio,
    list = radio ? s.stations : a.sites
  const id = radio ? r.station : r.selected,
    target = list[id],
    coords = radio ? point : pinPoint
  if (p.cacheRevision !== r.revision || p.lastRun !== r) {
    r.engine.brushMap(p.paper, s, target, radio)
    p.cacheRevision = r.revision
    p.lastRun = r
  }
  p.c.drawImage(p.paper, 0, 0, 390, 580)
  if (!p.guest) p.button(12, 13, 77, 38, '‹ 大厅', 'confirm', 'quit', 'dark', 15)
  if (!p.guest) p.button(297, 13, 81, 38, '换一局', 'confirm', 'reset', 'dark', 15)
  p.title(C.maps[r.config.map][0], 34, 31)
  p.ribbon('本局 · ' + C.bonusRule[a.rule], 195, 77, 181, 24, ink, '#fff4a1', 13)
  let [px, py] = chartPoint(s.playerX, s.playerY)
  for (let i = 0; i < list.length; i++) {
    const m = list[i],
      [x, y] = coords(m),
      selected = i === id
    const unknown = !radio && m.type === 3 && !a.clue,
      done = radio ? m.done : m.complete
    const icon = radio ? (i === 4 ? 24 : 21) : m.type === 3 ? (done ? 159 : 158) : m.art
    if (Math.abs(x - px) < 50 && Math.abs(y - py) < 56) {
      px = x - 39
      py = y - 21
    }
    const size = (radio || m.type ? 72 : 81) + (selected ? 10 : 0)
    p.ball(
      x,
      y + 10,
      selected ? 43 : 34,
      selected ? '#ffe937' : 'rgba(30,50,78,.32)',
      selected ? white : null,
      3,
      14
    )
    if (unknown) {
      p.ball(x, y - 9, 29, '#495d83', white, 3)
      p.text('?', x, y - 8, 37, white)
    } else p.sp(icon, x, y - 10 + (selected ? 3 * p.bob : 0), size)
    const label = radio ? m.code + ' ' + m.title : unknown ? '未知区域' : m.name
    const w = cap(label.length * 14 + (done ? 30 : 16), 67, 100)
    p.rect(
      x - w / 2,
      y + 25,
      w,
      25,
      10,
      selected ? '#ffda38' : done ? '#167964' : '#193a60',
      selected ? '#6b3808' : white,
      2
    )
    p.text((done ? '✓ ' : '') + label, x, y + 38, 14, selected ? '#5a2704' : white, 'center', w - 7)
    if (selected) p.text('▼', x, y - 54 + p.bob * 2, 19, sun, 'center', 22, 900, '#61340a')
    else if (!done && !unknown) {
      p.ball(
        x + 34,
        y - 39,
        14,
        radio ? '#236ce2' : ['#3083ee', '#f65334', '#8552db', '#ffad17'][m.type],
        white,
        2
      )
      p.text(radio ? m.code : ['⌖', '!', '2P', '★'][m.type], x + 34, y - 39, m.type === 2 ? 12 : 17, white)
    }
    p.zone(x - 51, y - 54, 102, 106, radio ? 'station' : 'point', i)
  }
  p.face(r.config.team[0].hero, cap(px, 19, 370), cap(py, 108, 494), 16)
  p.rect(12, 528, 214, 43, 22, '#153f6b', white)
  for (let i = 0; i < 2; i++) {
    const x = 16 + 103 * i
    if (i === Number(radio)) p.rect(x, 532, 103, 35, 19, white)
    p.text(i ? '电台撤离' : '街区探索', x + 51, 550, 15, i === Number(radio) ? blue : white)
    p.zone(x, 527, 103, 45, 'radio', i)
  }
  p.purse(a, 233, 529, 145)
  p.paperBase(581)
  const m = target,
    unknown = !radio && m.type === 3 && !a.clue,
    done = radio ? m.done : m.complete
  const disabled = radio ? m.done || (id === 4) !== (s.done === 2) : !!(m.type && m.complete)
  const icon = radio ? (id === 4 ? 24 : 21) : m.type === 3 ? (unknown ? 157 : done ? 159 : 158) : m.art
  const d = distance(s, m)
  p.sp(icon, 53, 606, 74)
  p.text(unknown ? '未知区域' : m.title || m.name, 100, 604, 21, ink, 'left', 166)
  p.ribbon(radio ? '电台 ' + s.done + '/2' : types[m.type], 318, 604, 91, 25, '#e1efff', '#1f65bf', 13)
  const tag = done ? '已完成' : unknown ? '寻找藏宝图' : d <= 9 ? '就在附近' : '距离 ' + d + ' m'
  p.text(
    tag +
      '   ·   ' +
      (radio
        ? '接通电台后撤离'
        : ['已搜 ' + m.picked + '/3', '选择事件走向', '协作补给', '稀有配件'][m.type]),
    100,
    632,
    14,
    '#546c8b',
    'left',
    260,
    600
  )
  let desc = m.blurb,
    label
  if (radio) {
    desc = s.done < 2 ? '接通任意两座电台，解锁撤离平台。' : '前往 H 点，呼叫直升机撤离。'
    if (r.config.duo && !s.exitReady && !disabled)
      desc += C.bossList[(r.config.map + s.done) % 3].name + '在附近出没！'
    label = m.done
      ? '已接通'
      : disabled
        ? id === 4
          ? '尚未解锁'
          : '电台已就绪'
        : id === 4
          ? '前往撤离点'
          : '前往电台'
  } else {
    if (done)
      desc = m.type ? '这里的任务已完成，继续探索其他街区吧。' : '暗格和三处物资都已搜完，试试背包里的强化。'
    else if (unknown) desc = '搜查任意屋内的两处家具，留意地面上的闪光。'
    else if (m.type === 3) desc = '藏宝图指向这里。挖开泥土，带走稀有配件与 3 个零件。'
    else if (!m.type && m.picked >= 2 && !m.opened[3])
      desc = '发现可疑的' + C.roomPoints[m.kind][3] + '，下面似乎藏了东西。'
    else if (!m.type && m.ambush && !m.alarmed)
      desc = '警报仍在运转。搜两处可以找到暗格，翻第三处会引来犬群。'
    label = unknown
      ? '寻找线索'
      : disabled
        ? '已完成'
        : [done ? '再去看看' : d <= 9 ? '进屋搜刮' : '前往搜刮', '前往调查', '前往协作', '前往挖宝'][m.type]
  }
  p.wrap(desc, 20, 662, 349, 15, 2)
  p.button(18, 708, 155, 55, '自由走位', 'street')
  p.button(
    187,
    708,
    185,
    55,
    label + (disabled ? '' : '  ›'),
    disabled ? '' : 'go',
    0,
    disabled ? 'off' : 'primary',
    19
  )
}

const spots = [
  [75, 118],
  [279, 119],
  [276, 276],
  [75, 282]
]
const feet = [
  [138, 164],
  [212, 164],
  [211, 268],
  [141, 265],
  [146, 217]
]
const guard = [
  [205, 223],
  [158, 225],
  [160, 209],
  [209, 207],
  [214, 207]
]
function room(p, r, s) {
  const m = r.site,
    a = s.atlas,
    opened = m.opened,
    secret = m.picked >= 2
  p.sky()
  if (!p.guest) p.button(13, 13, 77, 38, '‹ 地图', 'map', null, 'dark', 15)
  p.title(m.name, 34, 29)
  if (!p.guest) p.button(300, 13, 77, 38, '背包 ›', 'bag', null, 'dark', 15)
  p.text('屋内搜查', 20, 93, 18, white, 'left')
  p.purse(a, 222, 73, 148)
  const c = p.c
  c.save()
  c.translate(15, 121)
  paintRoom(c, m.kind, opened)
  const prev = r.slots[m.id] == null ? 4 : r.slots[m.id],
    t = r.scan ? 1 - r.scan / 24 : 0
  const x = t * t * (3 - 2 * t)
  function actor(i, points, sz) {
    const [a, b] = points[prev],
      [u, v] = points[r.scan ? r.slot : prev]
    p.sp(
      r.config.team[i].hero,
      a + (u - a) * x,
      b + (v - b) * x - 5 * Math.abs(Math.sin(t * Math.PI * 2)) + p.bob,
      sz,
      sz,
      !!i
    )
  }
  actor(0, feet, 67)
  if (r.config.duo) actor(1, guard, 59)
  spots.forEach(([x, y], i) => {
    if (i === 3 && !secret) return
    const used = opened[i]
    if (!used) {
      p.ball(x + 41, y - 36, 19 + p.bob * 3, 'rgba(255,226,70,.43)')
      p.ball(x + 41, y - 36, 12, '#ffb51b', white, 2)
      p.text('✦', x + 41, y - 36, 16, white)
    }
    p.ribbon(
      (used ? '✓ ' : '') + C.roomPoints[m.kind][i],
      x,
      y + 52,
      85,
      25,
      used ? '#247964' : i === 3 ? sun : ink,
      i === 3 && !used ? ink : white,
      14
    )
    if (!used) p.zone(x - 53 + 15, y - 55 + 121, 106, 121, 'search', i)
  })
  c.restore()
  const note = r.scan
    ? '正在搜查' + C.roomPoints[m.kind][r.slot] + '…'
    : r.msg || (m.complete ? '屋内已搜完' : secret && !opened[3] ? '✦ 发现了暗格！' : '点击闪光处搜索物资')
  p.ribbon(note, 195, 546, Math.min(344, note.length * 16 + 45), 39, ink, '#fff7bc', 15)
  p.paperBase(587)
  p.text('已搜 ' + m.picked + ' / 3', 22, 622, 22, ink, 'left')
  p.ribbon(
    m.alarmed ? '警报已响，小心犬群' : m.ambush ? '翻第三处会引来犬群' : '此处安全',
    289,
    620,
    158,
    30,
    m.ambush ? '#ffede5' : '#e0f9ec',
    m.ambush ? '#bb4020' : '#137455',
    14
  )
  const hint = !secret
    ? '再搜 ' + (2 - m.picked) + ' 处，拼出暗格线索'
    : !opened[3]
      ? '有风吹出来！翻开' + C.roomPoints[m.kind][3] + '看看'
      : m.complete
        ? '物资已收齐，去地图看看其他地点'
        : '暗格已打开，还剩一处物资'
  p.text(hint, 22, 670, 17, ink, 'left', 346, 600)
  p.button(18, 708, 155, 54, '回到街上', 'resume')
  const treasure = opened[3] && !a.sites[8].complete
  p.button(
    188,
    708,
    184,
    54,
    treasure ? '查看藏宝图 ›' : '探索地图 ›',
    'map',
    treasure ? 8 : null,
    'primary',
    19
  )
}
module.exports = { city, room }
