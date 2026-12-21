const { C, ink, white, sun, blue } = require('./surface')
const { clock } = require('../expedition')
const eventIcons = {
  scrap: 163,
  gift: 10,
  buy: 131,
  heal: 10,
  red: 160,
  dogs: 30,
  hold: 154,
  charge: 55,
  metal: 163,
  guard: 133,
  save: 161,
  drone: 11,
  map: 157
}

function header(p, icon, tag, title, desc, h = 290, treasure = false) {
  if (treasure) p.sky('#fbb344', '#893baf')
  else p.sky()
  p.sp(icon, 195, h * 0.51 + 4 * p.bob, h * 0.61)
  for (let i = 0; i < 4; i++)
    p.text(
      '✦',
      [79, 317, 100, 277][i],
      [0.38, 0.61, 0.74, 0.24][i] * h,
      21 + (i % 2 ? 1 : -1) * p.bob * 4,
      '#fff9c4'
    )
  p.paperBase(h)
  p.ribbon(tag, 195, h, 150, 40, '#b75f11')
  p.ribbon(tag, 195, h - 3, 150, 40, sun, '#6b350c', 18)
  p.text(title, 195, h + 61, 27, ink, 'center', 350, 900)
  p.wrap(desc, 195, h + 103, 338, 16, 3, '#3c5472', 'center', 23)
}
function loot(p, r, s) {
  const m = r.site,
    a = s.atlas,
    view = r.screen
  if (view === 'reward') {
    const ids = r.picks()
    const reason = ['暗格宝箱', '奇遇奖励', '协作成功', '隐藏金箱'][m.type]
    const hint = !m.type
      ? a.sites[8].complete
        ? '找到一只暗格宝箱。'
        : '藏宝图已标记街区金箱。'
      : m.type === 3
        ? '附赠 3 个零件。'
        : m.type === 2
          ? '零件 +' + (a.rule === 3 ? 5 : 2) + '，合体能量充满。'
          : '奇遇已完成。'
    header(
      p,
      159,
      reason,
      ids[0] === -1 ? '配件已集齐' : '选取一件配件',
      hint + '配件本局持续生效。',
      266,
      true
    )
    ids.forEach((id, i) => {
      const [art, name, desc] = id === -1 ? [163, '拆解配件', '零件 +4'] : C.trinkets[id]
      p.option(437 + i * 102, art, name, desc, 'prize', id)
    })
    return
  }
  if (view === 'story') {
    const [art, name, desc, ...choices] = C.stories[m.kind]
    header(p, art, '街头奇遇', name, desc, 315)
    p.purse(a, 222, 18, 150)
    choices.forEach(([label, copy, code], i) => {
      const duplicate = code === 'red' && a.relics.includes(0)
      p.option(
        510 + i * 111,
        eventIcons[code],
        label,
        duplicate ? '每人损失 15 生命，重复配件折成 3 零件' : copy,
        'choose',
        i,
        i === 1,
        94
      )
    })
  } else if (view === 'dig') {
    header(
      p,
      158,
      '藏宝图 · 红叉处',
      m.name,
      '扒开箱盖上的泥土，锁扣弹开了。里面藏着 3 个零件和稀有配件。',
      350,
      true
    )
    p.button(22, 618, 150, 56, '稍后再来', 'map')
    p.button(185, 618, 182, 56, '开启宝箱', 'open', 0, 'primary', 20)
  } else {
    const { title, text, art } = r.prize
    header(p, art, '已收入背包', title, text, 323)
    p.purse(a, 115, 528, 160)
    const treasure = a.clue && !a.sites[8].complete
    p.button(21, 642, 157, 56, !m.type ? '继续搜屋' : '回到街上', !m.type ? 'more' : 'resume')
    p.button(
      193,
      642,
      176,
      56,
      treasure ? '查看藏宝图' : '探索地图',
      'map',
      treasure ? 8 : null,
      'primary',
      19
    )
  }
  if (!p.guest) p.button(16, 17, 77, 39, '‹ 地图', 'map', 0, 'dark', 15)
}
function bag(p, r, s) {
  const a = s.atlas
  p.sky()
  p.title('物资背包')
  if (!p.guest) p.button(14, 14, 74, 38, '‹ 返回', 'return', 0, 'dark', 15)
  p.paperBase(84)
  p.text('零件 ' + a.parts + '     急救包 ' + a.med, 195, 121, 19)
  p.sp(163, 70, 119, 39)
  p.sp(10, 319, 119, 39)
  p.text(
    '宝箱 ' + a.chests + '    奇遇 ' + a.events + '    协作 ' + a.jobs + '    截获 ' + a.hauls,
    195,
    157,
    15,
    blue
  )
  const gun = r.config.team[0].gun
  ;[
    [10, '全队治疗', '消耗 1 急救包 · 回复 45 生命'],
    [133, '加固护甲', '消耗 2 零件 · 每人护盾 +2'],
    [
      s.evolved ? 100 + gun : 43 + gun,
      s.evolved ? '主武器已进化' : '进化主武器',
      '消耗 5 零件 · ' + C.supers[gun][0]
    ],
    [55, '能量补给', '消耗 3 零件 · 技能和合体充满']
  ].forEach(([id, name, desc], i) =>
    p.option(182 + i * 86, id, name, desc, i === 2 && s.evolved ? '' : 'craft', i, i === 2 && !s.evolved, 74)
  )
  p.text('本局配件  ' + a.relics.length + ' / 6', 23, 555, 18, ink, 'left')
  p.text(a.clue ? '已获得藏宝图' : '寻找地面暗格', 366, 555, 14, blue, 'right')
  if (!a.relics.length) p.text('开宝箱或完成任务，获得全队增益', 195, 604, 15, '#506b87')
  a.relics.forEach((id, i) => {
    const [art, name, desc] = C.trinkets[id],
      x = 37 + (i % 2) * 179,
      y = 598 + Math.floor(i / 2) * 50
    p.sp(art, x, y, 38)
    p.text(name, x + 22, y - 9, 14, ink, 'left')
    p.text(desc, x + 22, y + 10, 12, '#456489', 'left', 126, 500)
  })
  p.button(22, 726, 346, 39, '收起背包', 'return', 0, 'blue', 16)
}
function upgrade(p, r, s) {
  const boss = r.screen === 'bossPick',
    first = !s.built.length
  const list = boss
    ? C.raidSkills.slice((s.raid.phase - 1) * 3, s.raid.phase * 3)
    : s.offers.map((k) => C.perks[k])
  const evo = !boss && s.offers.some((k) => k.startsWith('evo'))
  p.sky(evo ? '#f59d2d' : '#4568c8', '#172956')
  p.sp(boss ? 140 + s.raid.id : evo ? 113 : 112, 195, 81 + p.bob * 4, 114)
  p.title(boss ? '协同强化' : (first ? '补给' : evo ? '进化' : '升级') + '三选一', 167, 33)
  if (!boss && !p.guest) p.button(15, 15, 99, 37, '‹ 稍后选择', 'later', 0, 'dark', 14)
  const help = boss
    ? s.raid.name + ' · 即将进入第 ' + (s.raid.phase + 1) + ' 阶段'
    : evo
      ? '消耗进化石，保留已激活流派'
      : '选取本局强化，集齐组合解锁进化石'
  p.text(help, 195, 216, 15, white)
  const have = [...s.built, ...s.bonusArms]
  list.forEach(([id, name, desc, type], i) => {
    const key = s.offers[i],
      rare = !boss && (key.startsWith('evo') || key.startsWith('peak'))
    const matches = C.recipes.filter((x) => x[0] === key || x[1] === key)
    const pair = (x) => (x[0] === key ? x[1] : x[0])
    const combo = matches.find((x) => have.includes(pair(x))) || matches[0]
    const y = 247 + i * 140
    p.option(y, id, name, desc, boss ? 'bossPerk' : 'pick', i, rare, 121)
    if (type)
      p.ribbon(type, 286, y + 35, 80, 24, rare ? '#ffe392' : '#e3ecff', rare ? '#853d0a' : '#255bb6', 13)
    if (combo && !boss) {
      const k = pair(combo)
      p.text(
        (have.includes(k) ? '激活 ' : '搭配 ' + C.perks[k][1] + ' → ') + combo[2],
        97,
        y + 104,
        13,
        blue,
        'left',
        229
      )
    }
  })
  if (boss) p.text('两人的选择共享，持续到本次首领战结束', 195, 700, 15, white)
  else {
    p.text('Lv.' + (s.level + 1) + '   进化石 ×' + s.gems, 101, 705, 15, white)
    p.button(
      194,
      677,
      172,
      54,
      s.reroll ? '换一批  1/1' : '已刷新  0/1',
      s.reroll ? 'reroll' : '',
      0,
      s.reroll ? 'primary' : 'off'
    )
  }
}
function builds(p, r, s) {
  p.sky()
  if (!p.guest) p.button(14, 14, 73, 39, '‹ 返回', 'return', 0, 'dark', 15)
  p.title('流派图鉴')
  p.paperBase(87)
  const have = [...s.built, ...s.bonusArms]
  p.text('追踪一组组合，强化时优先推荐所需技能', 195, 124, 15, '#386299')
  C.recipes.slice(r.page * 6, r.page * 6 + 6).forEach(([a, b, name, d, id], i) => {
    const n = i + 6 * r.page,
      owned = (k) => (have.includes(k) ? '✓ ' : '') + C.perks[k][1]
    const t = have.includes(a) && have.includes(b) ? '已激活' : r.focusLink === n ? '追踪中' : ''
    p.option(148 + i * 88, id, name + (t ? ' · ' + t : ''), owned(a) + ' + ' + owned(b), 'track', n, !!t, 76)
  })
  p.button(22, 698, 160, 48, '基础组合', 'page', 0, r.page ? 'paper' : 'blue')
  p.button(206, 698, 160, 48, '进阶组合', 'page', 1, r.page ? 'blue' : 'paper')
}
function visualSwitch(p, x, label, option) {
  const on = p.run.options.settings?.[option] !== false
  p.text(label, x + 10, 623, 15, ink, 'left')
  p.rect(x + 101, 611, 45, 24, 12, on ? blue : '#92a3bc')
  p.ball(x + (on ? 134 : 113), 623, 9, white)
  p.zone(x, 600, 162, 46, option)
}
function pause(p, r, s) {
  p.sky()
  const mission = r.screen === 'mission',
    confirm = r.screen === 'confirm'
  const exit = r.confirm === 'quit',
    reset = r.confirm === 'reset'
  const title = confirm
    ? exit
      ? '退出本局'
      : reset
        ? '重新出发'
        : '放弃任务'
    : mission
      ? s.mission.title
      : '行动暂停'
  if (confirm) {
    p.sp(21, 195, 111 + p.bob * 4, 136)
    p.title(title, 222, 32)
    p.paperBase(278)
    const text =
      exit || reset ? '本局物资、探索进度和强化会清空，小队配装保留。' : '本次任务进度会清空，之后可以重试。'
    p.wrap(text, 195, 362, 325, 18, 3, ink, 'center', 29)
    p.button(32, 480, 326, 56, '继续本局', 'cancel', 0, 'primary', 19)
    p.button(32, 561, 326, 56, exit ? '确认退出' : reset ? '换一局' : '退出任务', 'yes', null, 'paper', 18)
    return
  }
  const { team, map, duo, online } = r.config
  const gun = team[p.guest ? 1 : 0].gun
  const evolved = p.guest ? s.friendEvolved : s.evolved
  p.title(title, 56, 34)
  p.text(C.maps[map][0] + '   ·   ' + clock(s.elapsed) + '   ·   击杀 ' + s.kills, 195, 111, 17, white)
  p.paperBase(145)
  p.sp((evolved ? 100 : 43) + gun, 65, 207, 74)
  p.text((evolved ? C.supers : C.weapons)[gun][0], 116, 186, 20, ink, 'left', 164)
  p.text('强化 ' + s.level + ' 次', 354, 186, 15, blue, 'right')
  p.bar(116, 206, 238, 7, s.expNow / s.expNeed, '#ffb425')
  p.text('连击 ' + s.streak + '    ·    当前尸群 ' + s.active, 116, 233, 14, '#546887', 'left')
  p.wrap(
    mission
      ? s.mission.desc
      : '电台 ' + s.done + '/2   ·   宝箱 ' + s.atlas.chests + '   ·   待强化 ' + s.available,
    195,
    269,
    326,
    15,
    2,
    '#536886',
    'center'
  )
  p.button(27, 316, 336, 54, mission ? '继续任务' : '继续战斗', 'resume', 0, 'primary', 19)
  visualSwitch(p, 27, '伤害数字', 'numbers')
  visualSwitch(p, 201, '屏幕震动', 'shake')
  if (p.guest) {
    p.text('队长可查看物资、切换路线或结束战斗', 195, 454, 15, ink)
    p.button(27, 673, 336, 46, '离开小队', 'leave', null, 'paper')
    return
  }
  const actions = [['物资背包', 'bag']]
  if (mission) actions.push(['放弃任务', 'confirm', 'mission'])
  else {
    actions.push(['流派图鉴', 'build'], [s.far ? '拉近视野' : '拉远视野', 'zoom'])
    if (duo && !online && !s.raid) actions.push([s.standClose ? '分散队形' : '集合队形', 'formation'])
    if (!s.raid && (!s.battle || s.exitReady)) actions.push(['探索地图', 'map'])
    if (duo && !s.battle && !s.done && !s.raid && !s.atlas.route) actions.push(['引来首领', 'incursion'])
  }
  actions.forEach(([label, cmd, value], i) => {
    const wide = i % 2 === 0 && i === actions.length - 1
    p.button(
      27 + (i % 2) * 174,
      396 + Math.floor(i / 2) * 65,
      wide ? 336 : 162,
      47,
      label,
      cmd,
      value,
      'paper'
    )
  })
  p.button(27, 673, 336, 46, '退出本局', 'confirm', 'quit', 'paper')
}
module.exports = { loot, bag, upgrade, builds, pause }
