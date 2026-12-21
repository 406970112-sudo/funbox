const { C, ink, white, sun, blue } = require('./surface')
const { clock, distance } = require('../expedition')
const { tactics } = require('../loadout')

function health(p, r, s) {
  const team = r.config.team
  p.rect(9, 10, 372, 54, 20, 'rgba(255,255,255,.95)', '#e0ebfd')
  const members = r.config.duo ? 2 : 1
  for (let i = 0; i < members; i++) {
    const hp = i ? s.friend : s.hp,
      guard = i ? s.friendGuard : s.guard
    const x = 36 + i * 155,
      n = team[i].hero
    p.face(n, x, 37, 21, i ? s.mood2 : s.mood)
    p.text(C.heroes[n][0], x + 27, 29, 14, ink, 'left', 49)
    p.text(
      hp ? (guard ? '盾' + guard + '  ' : '') + hp : '倒地',
      x + 121,
      29,
      13,
      hp ? ink : '#b92827',
      'right',
      65
    )
    p.bar(x + 27, 43, 96, 7, hp / 100, i ? '#2684f5' : '#ffa310')
  }
  if (!r.config.duo) p.text('单人行动', 239, 36, 16, blue)
  p.button(332, 15, 42, 40, 'Ⅱ', 'pause', null, 'blue', 17)
}
function mission(p, s) {
  const m = s.mission
  p.rect(11, 78, 368, m.defense ? 59 : 113, 17, 'rgba(20,39,72,.94)')
  p.text(m.title, 24, 101, 16, sun, 'left')
  p.text(m.desc, 365, 101, 14, white, 'right', 254)
  p.bar(23, 121, 344, 6, m.progress, sun, '#435877')
  if (m.defense) return
  for (let i = 0; i < 2; i++) {
    const auto = m['auto' + i]
    const mine = p.role == null || p.role === i
    p.button(
      23 + 176 * i,
      138,
      166,
      39,
      i + 1 + 'P ' + (auto ? '自动中' : mine ? '自动就位' : '手动中'),
      mine ? 'assist' : null,
      i,
      auto ? (i ? 'blue' : 'primary') : 'paper',
      15
    )
  }
}
function fieldInfo(p, r, s) {
  const route = s.atlas.route,
    tar = route || s.stations[s.focus],
    boss = s.boss >= 0
  if (!boss && (p.lastRadar < 0 || s.elapsed < p.lastRadar || s.elapsed - p.lastRadar > 0.13)) {
    r.engine.drawMap(p.radar)
    p.lastRadar = s.elapsed
  }
  p.ribbon(
    C.maps[r.config.map][0] + '    ' + clock(s.elapsed) + '    击杀 ' + s.kills,
    125,
    89,
    225,
    29,
    ink,
    white,
    14
  )
  if (boss) {
    p.text(s.bossName, 24, 126, 17, white, 'left', 120, 900, ink)
    p.bar(124, 121, 240, 10, s.boss / 100, '#fc474a', ink)
    return
  }
  p.rect(278, 73, 101, 109, 15, white)
  p.c.drawImage(p.radar, 283, 78, 91, 91)
  p.ribbon(p.guest ? '小队位置' : '探索地图  ›', 328, 170, 97, 27, blue, white, 13)
  if (!p.guest) p.zone(279, 73, 100, 111, 'map')
  const title = route
    ? '探索中 · ' + tar.name
    : s.interact > 0
      ? '接通中 ' + Math.floor(s.interact * 100) + '%'
      : s.done === 2
        ? '前往停机坪'
        : '接通电台 ' + s.done + '/2'
  p.rect(12, 111, 158, 56, 13, white, '#d9eaff')
  p.text(title, 23, 127, 15, blue, 'left', 139)
  p.text(
    (route ? '★ 自动前往' : tar.code + ' ' + tar.title) + '  ' + distance(s, tar) + ' m',
    23,
    151,
    13,
    ink,
    'left',
    139
  )
  if (!p.guest) p.zone(12, 111, 158, 56, 'map')
  if (!p.guest && !route && s.done === 0 && r.config.duo && !s.battle) {
    p.button(12, 178, 154, 37, C.bossList[r.config.map].name + ' · 引来首领', 'incursion', 0, 'paper', 13)
  } else p.ribbon(s.horde + '  ' + s.active + ' 只', 88, 190, 151, 28, '#fdf5e0', '#a63920', 14)
  if (s.streak >= 3)
    p.text(
      s.streak + ' 连击' + (s.heat ? ' · 加速' : ''),
      20,
      239,
      17,
      '#ffda3b',
      'left',
      177,
      800,
      '#532015'
    )
  if (!p.guest && s.nearby && !route) {
    const n = s.nearby
    p.button(106, 452, 178, 42, (n.type === 0 ? '进入' : '') + n.name + '  ›', 'near', 0, 'primary', 16)
  }
  if (!p.guest) p.button(316, 195, 61, 40, s.far ? '拉近' : '拉远', 'zoom', 0, 'paper', 14)
}
function bossInfo(p, s) {
  const r = s.raid,
    spec = C.bossList[r.id]
  p.rect(10, 72, 370, 107, 17, 'rgba(26,36,60,.95)')
  p.text(r.name + '  ·  阶段 ' + (r.phase + 1), 24, 95, 17, sun, 'left')
  p.text('尸群 ' + Math.max(0, s.active - 1) + '   ' + s.boss + '%', 365, 95, 14, white, 'right')
  p.bar(24, 113, 342, 9, s.boss / 100, '#ff6653', '#514c69')
  let text = r.tank + 1 + 'P 拉仇恨 · ' + (2 - r.tank) + 'P 绕后打' + spec.weak
  let call = '转移仇恨',
    color = 'blue'
  if (!r.phase && r.seal) text += '  ' + r.cracks + '/4'
  if (r.warning >= 0) text = r.warning + 1 + 'P 将被抓 · 另一人准备救援'
  if (r.hintTime > 0) text = r.hint
  if (r.stun > 0) text = '首领眩晕！集中火力 ' + r.stun.toFixed(1) + 's'
  if (r.phase === 2 && r.seal) {
    text =
      ['各踩一块踏板', '双人连线穿过寄生花', '一起进入避雷罩'][r.id] + ' · ' + r.timeLeft.toFixed(1) + 's'
    call = '协作破盾'
    color = 'primary'
  }
  if (r.caught >= 0) {
    text = r.caught + 1 + 'P 被抓 · ' + (2 - r.caught) + 'P 解救 ' + r.deadline.toFixed(1) + 's'
    color = 'red'
    call = '冲刺救援'
    p.bar(24, 166, 342, 5, r.rescue / r.aid, sun, '#546171')
  }
  if (!s.friend || !s.hp) {
    text = '队友倒地，靠近队友或点击救援'
    call = '紧急救援'
    color = 'red'
  }
  p.text(text, 195, 146, 16, white, 'center', 340)
  p.button(254, 190, 124, 45, call, 'tactic', 0, color)
  if (r.cast) p.ribbon(r.act + ' · ' + spec.moves[r.phase][3], 195, 263, 330, 32, '#a13128', white, 14)
}
function joystick(p, x, y, dir, seat) {
  const v = dir || [0, 0]
  p.ball(x, y, 55, 'rgba(22,43,77,.34)', 'rgba(255,255,255,.93)', 2.5)
  p.ball(x, y, 41, 'rgba(240,248,255,.14)', 'rgba(255,255,255,.53)', 1.4)
  p.ball(
    x + v[0] * 31,
    y + v[1] * 31,
    24,
    p.gradient(y - 20, 56, white, seat ? '#a5dbff' : '#ffdf73'),
    '#fff',
    2
  )
  p.text(seat ? '2P' : '1P', x + v[0] * 31, y + v[1] * 31, 14, seat ? blue : '#834609')
}
function ability(p, x, y, n, v, cmd, slug) {
  const [name, icon] = C.skills[n]
  const ready = v >= 100
  p.ball(x, y, 33, ready ? '#ffe34b' : '#213d69', white, 2.5)
  p.sp(icon, x, y, 51)
  if (!ready) {
    p.ball(x, y, 31, 'rgba(17,45,79,.61)')
    p.text(Math.floor(v) + '%', x, y, 16, white)
  }
  p.ribbon(slug || name, x, y + 31, 84, 21, ready ? '#ffd531' : ink, ready ? '#502911' : white, 12.5)
  p.zone(x - 36, y - 32, 72, 75, cmd)
}
function controls(p, r, s, sticks) {
  const { team, duo, twin, online, lab, trialDuo } = r.config
  const both = twin && !online,
    guest = p.guest
  const g = team[guest ? 1 : 0].gun,
    evolved = guest ? s.friendEvolved : s.evolved
  if (!lab && !trialDuo) {
    const icon = evolved ? 100 + g : 43 + g
    p.rect(12, 511, 154, 46, 13, white)
    p.sp(icon, 37, 533, 44)
    p.text((evolved ? C.supers : C.weapons)[g][0], 64, 526, 14, ink, 'left', 95)
    p.text('Lv.' + s.level + ' · 暂停', 64, 545, 12, blue, 'left')
    p.bar(17, 555, 144, 4, s.expNow / s.expNeed, '#fcac1f')
    p.zone(12, 511, 154, 47, 'pause')
    if (!guest && s.available && !s.raid && !s.mission && !s.confirm && !s.fuseTime)
      p.button(174, 512, 92, 41, '强化 ×' + s.available, 'claim', 0, 'primary', 15)
    if (!guest && !s.raid && !s.mission)
      p.button(282, 512, 96, 41, s.pilot ? '停下' : '自动寻路', 'auto', 0, s.pilot ? 'paper' : 'blue', 15)
    if (s.comboMsg && !s.raid && !s.mission)
      p.ribbon(s.comboMsg, 195, 281, 172, 30, 'rgba(23,53,84,.87)', sun, 14)
  }
  const coop = duo && s.confirm > 0
  if (duo) {
    p.button(
      12,
      574,
      76,
      41,
      !s.friend || !s.hp ? '救援' : s.swapWait > 0 ? s.swapWait.toFixed(1) + 's' : '换位',
      'swap',
      0,
      'blue',
      15
    )
    const label = coop
      ? twin
        ? '2P 确认'
        : '合体中'
      : s.fuseTime > 0
        ? '合体爆发'
        : s.faith >= 100
          ? tactics(team).ult
          : '默契 ' + s.faith + '%'
    if (online && (guest ? !coop : coop))
      p.ribbon(guest && s.faith >= 100 ? '等待队长发起' : label, 161, 594, 123, 48, ink, white, 14)
    else
      p.button(
        100,
        570,
        123,
        48,
        label,
        coop && twin ? 'cast2' : 'ultimate',
        0,
        coop || s.faith >= 100 ? 'primary' : 'dark',
        15
      )
    p.bar(114, 609, 94, 4, s.fuseTime > 0 ? s.fuseTime / 3.6 : s.faith / 100, '#ffe237', '#6983a2')
    if (!s.raid && !s.mission && !twin)
      p.button(18, 453, 74, 43, s.standClose ? '拉开' : '集合', 'formation', 0, 'dark', 14)
  }
  if (!guest)
    p.button(duo ? 234 : 190, 574, 57, 41, s.stepCD > 0 ? s.stepCD.toFixed(1) : '冲刺', 'dash', 0, 'blue', 14)
  joystick(p, 75, 686, sticks[guest ? 1 : 0], guest)
  if (both) joystick(p, 316, 686, sticks[1], true)
  if (!guest)
    ability(
      p,
      both ? 194 : 327,
      685,
      team[0].skill,
      s.energy,
      'cast',
      s.response > 0 && s.lastPlayer === 2 ? '1P 接招' : null
    )
  if (duo && (!online || guest))
    ability(
      p,
      339,
      guest ? 680 : 593,
      team[1].skill,
      s.mateEnergy,
      'cast2',
      coop
        ? '确认合体'
        : s.response > 0 && s.lastPlayer === 1
          ? '2P 接招'
          : '2P ' + C.skills[team[1].skill][0]
    )
  let hint = both
    ? '左侧 1P  ·  右侧 2P  ·  拖动走位'
    : online
      ? guest
        ? '你是 2P  ·  拖动走位，配合队长'
        : '你是 1P  ·  选择路线，带领小队'
      : '拖动走位  ·  自动射击'
  if (!guest && s.pilot) hint = '自动寻路中  ·  拖动摇杆可接管'
  if (s.mission) hint = s.mission.defense ? '至少一人守在蓝圈内坚持 6 秒' : '拖动走位或点上方按钮自动就位'
  p.ribbon(
    r.msg || s.intercept || s.chip || hint,
    195,
    759,
    349,
    27,
    'rgba(16,39,73,.88)',
    s.intercept ? sun : white,
    13.5
  )
}
function field(p, r, s, sticks) {
  r.engine.render(p.role)
  p.begin(p.t, p.role, r)
  if (s.raid && s.raid.mode) {
    if (!p.guest) p.button(286, 18, 87, 39, '跳过 ›', 'skip', 0, 'dark', 15)
    return
  }
  const cfg = r.config
  if (cfg.lab || cfg.trialDuo) {
    p.button(12, 18, 91, 41, '‹ 配装', 'practice', 0, 'dark', 15)
    p.title(cfg.lab ? '实战试枪' : '合击演练', 42, 27)
    if (cfg.lab) {
      p.button(276, 17, 101, 42, cfg.evo ? '原型武器' : '进化武器', 'evo', 0, 'primary', 15)
      p.button(16, 84, 175, 42, '换靶 · ' + C.eliteBook[cfg.practiceIdx || 0][0], 'target', 0, 'blue', 15)
      p.ribbon((cfg.evo ? C.supers : C.weapons)[cfg.team[0].gun][0], 291, 105, 151)
    } else
      p.ribbon(
        '枪械联动 ' + s.bothShots + '  ·  接力 ' + s.bothCasts + '  ·  合体 ' + s.bothUlts,
        195,
        106,
        325,
        36
      )
  } else {
    health(p, r, s)
    if (s.raid) bossInfo(p, s)
    else if (s.mission) mission(p, s)
    else fieldInfo(p, r, s)
  }
  controls(p, r, s, sticks)
}
module.exports = { field }
