const { C, ink, white, sun, cap } = require('./surface')
const { distance } = require('../expedition')
const { tactics } = require('../loadout')
const { pad } = require('./pad')

const glass = 'rgba(15,36,62,.81)'
const rim = 'rgba(255,255,255,.72)'
const gold = '#ffcf42'
const sky = '#55c5ff'
const red = '#bb3040'

// Keep the painted controls small without shrinking their touch targets.
function chip(p, x, y, width, label, cmd, fill = glass, color = white, value, size = 13) {
  p.rect(x, y - 14, width, 28, 14, fill, rim, 1.2)
  p.text(label, x + width / 2, y, size, color, 'center', width - 10)
  p.zone(x, y - 22, width, 44, cmd, value)
}

function health(p, r, s) {
  for (let i = 0; i < (r.config.duo ? 2 : 1); i++) {
    const hp = i ? s.friend : s.hp
    const guard = i ? s.friendGuard : s.guard
    const x = 12 + 128 * i
    const tint = hp <= 25 ? '#ff6c60' : i ? sky : gold
    p.rect(x + 6, 13, 116, 28, 14, glass)
    p.face(r.config.team[i].hero, x + 16, 27, 16, i ? s.mood2 : s.mood)
    p.bar(x + 38, guard ? 20 : 23, 51, 8, hp / 100, tint, '#52647a')
    p.text(hp || '倒地', x + 115, 27, 13, hp <= 25 ? '#ffb2a1' : white, 'right', 25)
    for (let j = 0; j < Math.min(guard, 6); j++) p.rect(x + 38 + j * 9, 32, 7, 3, 1, '#87f7ff')
  }
  if (!p.guest && s.canClaim) chip(p, 269, 27, 63, '强化 ' + s.available, 'claim', gold, '#542a04')
  p.ball(360, 27, 17, glass, rim, 1.3)
  for (const x of [353, 362]) p.rect(x, 20, 5, 14, 1.6, white)
  p.zone(337, 4, 46, 46, 'pause')
}

function mission(p, s) {
  const m = s.mission
  p.rect(12, 52, 366, 33, 12, glass)
  p.text(m.title, 24, 66, 13, sun, 'left', 67)
  p.text(m.desc, 365, 66, 13, white, 'right', 269)
  p.bar(22, 77, 346, 4, m.progress, sun, '#637289')
  if (m.defense) return
  for (let i = 0; i < 2; i++) {
    if (p.role != null && p.role !== i) continue
    const auto = m['auto' + i]
    const x = p.role != null ? 287 : 191 + i * 96
    const title = (p.role == null ? i + 1 + 'P ' : '') + (auto ? '自动中' : '就位')
    chip(p, x, 110, 90, title, 'assist', auto ? (i ? sky : gold) : glass, auto ? ink : white, i)
  }
}

function radar(p, r, s) {
  if (p.lastRadar < 0 || s.elapsed < p.lastRadar || s.elapsed - p.lastRadar > 0.15) {
    r.engine.drawMap(p.radar)
    p.lastRadar = s.elapsed
  }
  const c = p.c
  p.rect(318, 56, 59, 59, 15, glass, white, 1.8)
  c.save()
  p.rect(320, 58, 55, 55, 13)
  c.clip()
  c.drawImage(p.radar, 320, 58, 55, 55)
  c.restore()
  if (!p.guest) p.zone(315, 53, 65, 65, 'map')
}

function fieldInfo(p, r, s) {
  if (s.boss >= 0) {
    bossMeter(p, s.bossName, s.boss)
    return
  }
  radar(p, r, s)
  const route = s.atlas.route,
    tar = route || s.stations[s.focus]
  const moving = s.pilot || !!route
  const action = moving ? '停止' : '导航'
  const info = route ? tar.name : s.done === 2 ? '停机坪' : '电台 ' + s.done + '/2 · ' + tar.title
  const text =
    s.interact > 0 ? '接通中 ' + Math.floor(s.interact * 100) + '%' : info + ' ' + distance(s, tar) + 'm'
  p.rect(12, 54, p.guest ? 169 : 218, 28, 14, glass)
  p.text(text, 23, 68, 13, white, 'left', 150)
  if (!p.guest) {
    p.text(action + ' ›', 220, 68, 13, moving ? sun : '#99e1ff', 'right', 42)
    p.zone(12, 47, 218, 44, 'auto')
  }
  if (!p.guest && s.nearby && !route) {
    const n = s.nearby
    const name = (n.type === 0 ? '进入' : '') + n.name + ' ›'
    const w = cap(name.length * 14 + 25, 97, 158)
    chip(p, 195 - w / 2, 617, w, name, 'near', gold, '#592f0b', null, 14)
  }
}

function bossMeter(p, name, percent, hasAction = false) {
  const width = hasAction ? 279 : 366
  p.rect(12, 58, width, 28, 14, glass)
  p.text(name, 24, 72, 13, '#ffe07e', 'left', 94)
  p.bar(120, 68, width - 159, 8, percent / 100, '#ff655c', '#685063')
  p.text(percent + '%', width + 2, 72, 13, white, 'right', 37)
}

// At most one instruction below the status strip. An urgent rescue or dodge
// takes precedence over a combo, a loot notification or the normal role hint.
function bossInfo(p, s) {
  const r = s.raid,
    spec = C.bossList[r.id]
  const down = !s.friend || !s.hp
  const caught = r.caught >= 0
  const seal = r.phase === 2 && r.seal
  const rescue = down || caught
  bossMeter(p, r.name + '  ' + (r.phase + 1) + '/3', s.boss, !rescue)
  if (!rescue) {
    const action = seal ? '协作破盾' : r.sw > 0 ? '冷却 ' + r.sw.toFixed(1) + 's' : '转移仇恨'
    chip(p, 298, 72, 80, action, 'tactic', seal ? gold : glass, seal ? ink : white)
  }

  let label = '',
    urgent = false
  if (down) {
    label = downHint(s)
    urgent = true
  } else if (caught) {
    label = r.caught + 1 + 'P 被抓 · ' + (2 - r.caught) + 'P 点十字救援 ' + r.deadline.toFixed(1) + 's'
    urgent = true
  } else if (r.warning >= 0) {
    label = r.warning + 1 + 'P 即将被抓 · ' + (2 - r.warning) + 'P 准备救援'
    urgent = true
  } else if (r.cast) {
    label = r.act + ' · ' + spec.moves[r.phase][3]
    urgent = true
  } else if (seal) {
    label =
      ['各踩一块踏板', '双人连线穿过寄生花', '一起进入避雷罩'][r.id] + ' · ' + r.timeLeft.toFixed(1) + 's'
    urgent = r.timeLeft < 4
  } else if (r.stun > 0) label = '眩晕 · 集火 ' + r.stun.toFixed(1) + 's'
  else if (r.hintTime > 0) label = r.hint
  else if (!r.phase && r.seal)
    label = r.tank + 1 + 'P 牵制 · ' + (2 - r.tank) + 'P 打' + spec.weak + ' ' + r.cracks + '/4'
  if (label) notice(p, label, urgent)
  if (caught && !down) p.bar(143, 116, 104, 4, r.rescue / r.aid, sun, ink)
}

function downHint(s) {
  const who = s.hp ? '2P' : '1P'
  return who + ' 倒地 · ' + (s.swapWait > 0 ? '靠近队友救援' : '靠近或点十字救援')
}

function notice(p, text, urgent = false) {
  const w = cap(text.length * 13 + 28, 90, 295)
  p.ribbon(text, 195, 103, w, 23, urgent ? 'rgba(172,33,43,.95)' : glass, urgent ? white : '#ffefaf', 13)
}

function joystick(p, dir) {
  const { x, y } = pad
  const [dx, dy] = dir || [0, 0]
  const active = !!dir
  p.ball(x, y, 42, active ? 'rgba(15,36,62,.29)' : 'rgba(15,36,62,.14)', active ? white : rim, 1.6)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    p.ball(x + 34 * Math.cos(a), y + 34 * Math.sin(a), 1.8, rim)
  }
  const cx = x + dx * 25,
    cy = y + dy * 25
  p.ball(cx, cy, 16, active ? (p.guest ? '#aeeaff' : '#ffde81') : 'rgba(255,255,255,.67)', white, 1.6)
}

function arc(p, x, y, r, progress, color) {
  if (!(progress > 0)) return
  const c = p.c
  c.beginPath()
  c.arc(x, y, r, -Math.PI / 2, Math.PI * (cap(progress, 0, 1) * 2 - 0.5))
  c.strokeStyle = color
  c.lineWidth = 3
  c.stroke()
}

function ability(p, x, y, r, skill, energy, seat, action, caption, tag) {
  const ready = energy >= 100 || caption === '确认'
  const color = seat ? sky : gold
  p.ball(x, y, r + 1, glass, white, 1.5)
  const base = ready
    ? p.gradient(y - r, 2 * r, seat ? '#bff7ff' : '#fff2a3', seat ? '#4cbaff' : '#ffb427')
    : '#b0bfcc'
  p.ball(x, y, r - 3, base)
  p.sp(C.skills[skill][1], x, y, r * 1.55)
  if (!ready) {
    p.ball(x, y, r - 2, 'rgba(13,35,70,.62)')
    arc(p, x, y, r - 1, energy / 100, color)
    p.text(Math.floor(energy) + '%', x, y, 13, white)
  }
  if (tag) {
    p.ball(x + r * 0.68, y - r * 0.7, 8, color, white, 1)
    p.text(seat ? '2' : '1', x + r * 0.68, y - r * 0.7, 11, ink)
  }
  if (caption && ready) p.ribbon(caption, x, y + r - 2, 49, 18, color, ink, 12)
  const touch = Math.max(27, r + 3)
  p.zone(x - touch, y - touch, touch * 2, touch * 2, action)
}

function utility(p, x, y, key, remaining, rescue = false) {
  p.ball(x, y, 21, rescue ? red : glass, rim, 1.5)
  if (remaining > 0) {
    p.text(remaining.toFixed(1), x, y, 14, white)
  } else if (rescue) {
    p.rect(x - 3, y - 10, 6, 20, 1, white)
    p.rect(x - 10, y - 3, 20, 6, 1, white)
  } else {
    const c = p.c
    c.save()
    c.translate(x, y)
    c.lineCap = 'round'
    c.strokeStyle = white
    c.lineWidth = 2.8
    c.beginPath()
    for (let i = 0; i < 2; i++) {
      if (key === 'dash') {
        const a = i ? 1 : -8
        c.moveTo(a, -7)
        c.lineTo(a + 6, 0)
        c.lineTo(a, 7)
      } else {
        const k = i ? 1 : -1
        c.moveTo(-9 * k, -4 * k)
        c.lineTo(9 * k, -4 * k)
        c.lineTo(4 * k, -9 * k)
      }
    }
    c.stroke()
    c.restore()
  }
  p.zone(x - 25, y - 25, 50, 50, key)
}

function fusion(p, r, s) {
  const x = 191,
    y = 737
  const active = s.fuseTime > 0,
    waiting = s.confirm > 0
  if (active || waiting || s.faith < 100 || p.guest) {
    const progress = active ? s.fuseTime / 3.6 : waiting ? s.confirm / 3 : s.faith / 100
    let title = s.comboMsg || '合体 ' + Math.floor(s.faith) + '%'
    if (s.faith >= 100) title = '等待队长'
    if (active || waiting) title = waiting && r.config.online ? '待 2P 确认' : '合体中'
    p.rect(x - 39, y - 13, 78, 26, 13, glass)
    p.text(title, x, y - 3, 11.5, white, 'center', 70)
    p.bar(x - 27, y + 5, 54, 3, progress, gold, '#6e7e93')
    return
  }
  chip(p, x - 40, y, 80, tactics(r.config.team).ult, 'ultimate', gold, ink, 0, 14)
}

function controls(p, r, s, stick) {
  const { team, duo, online } = r.config
  const guest = p.guest
  const down = duo && (!s.hp || !s.friend)
  joystick(p, stick)
  if (duo) {
    fusion(p, r, s)
    // A grab disables swapping. Put rescue under that same thumb instead.
    const caught = s.raid?.caught >= 0
    const rescue = down || caught
    utility(p, 275, 668, rescue && s.raid ? 'tactic' : 'swap', caught && !down ? 0 : s.swapWait, rescue)
  }
  if (!guest) {
    utility(p, 275, 731, 'dash', s.stepCD)
    const caption = s.response > 0 && s.lastPlayer === 2 ? '接招' : ''
    ability(p, 343, 711, 28, team[0].skill, s.energy, 0, 'cast', caption, false)
  }
  if (duo && (!online || guest)) {
    const caption = s.confirm > 0 && online ? '确认' : s.response > 0 && s.lastPlayer === 1 ? '接招' : ''
    ability(
      p,
      343,
      guest ? 711 : 642,
      online ? 28 : 24,
      team[1].skill,
      s.mateEnergy,
      1,
      'cast2',
      caption,
      !online
    )
  }
}

function field(p, r, s, stick) {
  r.engine.render(p.role)
  p.begin(p.t, p.role, r)
  if (s.raid && s.raid.mode) {
    if (!p.guest) chip(p, 307, 28, 70, '跳过 ›', 'skip')
    return
  }
  const cfg = r.config
  if (cfg.lab || cfg.trialDuo) {
    chip(p, 12, 28, 74, '‹ 配装', 'practice')
    if (cfg.lab) {
      chip(p, 263, 28, 115, cfg.evo ? '切回原型' : '进化武器', 'evo', gold, ink)
      chip(p, 12, 75, 146, '换靶 · ' + C.eliteBook[cfg.practiceIdx || 0][0], 'target')
      p.ribbon((cfg.evo ? C.supers : C.weapons)[cfg.team[0].gun][0], 176, 28, 140, 28, glass, white, 14)
    } else {
      p.ribbon(
        '枪械联动 ' + s.bothShots + '  ·  接力 ' + s.bothCasts + '  ·  合体 ' + s.bothUlts,
        237,
        28,
        267,
        28,
        glass,
        white,
        13
      )
    }
  } else {
    health(p, r, s)
    if (s.raid) bossInfo(p, s)
    else if (s.mission) mission(p, s)
    else {
      fieldInfo(p, r, s)
      const info = r.msg || s.intercept || s.chip
      if (cfg.duo && (!s.hp || !s.friend)) notice(p, downHint(s), true)
      else if (info) {
        const w = cap(info.length * 13 + 20, 86, 283)
        p.ribbon(info, 12 + w / 2, 105, w, 22, glass, sun, 12.5)
      }
    }
  }
  controls(p, r, s, stick)
}
module.exports = { field }
