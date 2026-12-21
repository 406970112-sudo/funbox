const {
  heroes,
  weapons,
  skills,
  modeNames,
  maps,
  bossList,
  plans,
  duets,
  gunStyle,
  skillStyle,
  eliteBook,
  foes,
  recipes,
  perks,
  supers
} = require('./engine/catalog')
const { images } = require('./media-manifest')
const { slice } = require('./media')
const number = (v, max, otherwise = 0) => (Number.isInteger(v) && v >= 0 && v < max ? v : otherwise)
const defaults = [
  { hero: 0, gun: 2, skill: 5 },
  { hero: 2, gun: 6, skill: 0 }
]
function player(input, seat = 0) {
  const p = input || {},
    d = defaults[seat]
  return {
    hero: number(p.hero, 4, d.hero),
    gun: number(p.gun, 12, d.gun),
    skill: number(p.skill, 8, d.skill)
  }
}
function profile(options = {}) {
  const team = options.team || []
  return {
    team: [player(team[0]), player(team[1], 1)],
    map: number(options.map, 3),
    density: number(options.density, 3, 1),
    numbers: options.numbers !== false,
    shake: options.shake !== false,
    sound: options.sound === true,
    music: options.music === true
  }
}
function tactics([a, b]) {
  const g = plans[gunStyle(a.gun, b.gun)],
    s = duets[skillStyle(a.skill, b.skill)]
  return { gun: g[5], effect: g[6], skill: s[7], cast: s[8], ult: s[9], finish: s[10] }
}
function lobby(profile, paths, role) {
  const { team, map, density, music, sound } = profile
  const combo = tactics(team)
  return {
    map,
    density,
    music,
    sound,
    level: maps[map][1] + ' · ' + modeNames[density],
    mapName: maps[map][0],
    bossName: bossList[map].name,
    rule: '搜物资，接电台撤离',
    synergy: combo.gun + ' · ' + combo.ult,
    image: {
      logo: paths[images.logo] || '',
      home: paths[images.home] || '',
      map: paths[images['map' + map]] || ''
    },
    seats: team.map(({ hero, gun, skill }, index) => ({
      ...slice(paths, 60 + hero),
      index,
      name: heroes[hero][0],
      mine: role === index,
      gun: weapons[gun][0],
      skill: skills[skill][0]
    })),
    links: ['玩法指南', '武器库', '僵尸图鉴', '首领情报'].map((name, i) => ({
      name,
      ...slice(paths, [15, 43 + team[0].gun, 81, 140 + map][i])
    })),
    modes: modeNames,
    districts: maps.map((m, i) => ({
      src: paths[images['map' + i]] || '',
      name: m[0],
      level: m[1],
      text: m[3]
    }))
  }
}
const categories = ['选择身份', '主武器', '主动技能']
const fields = ['hero', 'gun', 'skill']
function editor(team, seat, category, paths) {
  const list = [heroes, weapons, skills][category]
  const cards = list.map((item, i) => {
    const glyph = [i, 43 + i, item[1]][category]
    return {
      ...slice(paths, glyph),
      name: item[0],
      active: team[seat][fields[category]] === i,
      tag: [i % 2 ? '女 · ' + item[1] : '男 · ' + item[1], item[1], '蓄能释放'][category],
      text: category === 1 ? item[2] + ' 进化为「' + supers[i][0] + '」。' : item[3]
    }
  })
  return {
    sheet: 'loadout',
    sheetTitle: seat + 1 + 'P 配装',
    category,
    categories,
    focus: cards.find((c) => c.active),
    choices: cards,
    combo: tactics(team)
  }
}
const guide = [
  [
    21,
    '战斗操作',
    '走位与闪避',
    '拖动走位，自动开火。双箭头冲刺，反向箭头和队友换位。右上暂停可调整视野、队形和引来首领。'
  ],
  [15, '街区探索', '找暗格', '选中建筑后赶去搜物资。翻两处，留心地板。部分建筑搜第三处会引来犬群。'],
  [16, '物资背包', '进化', '消耗 5 个零件可直接进化主武器。金箱僵尸会逃跑，限时截获能多拿 2 个零件。'],
  [21, '撤离', '接通两座电台', '探索图切换到电台撤离，接通两座电台再去 H 点。双人会依次遭遇三位首领。'],
  [
    14,
    '双人合作',
    'AI 陪练或好友组队',
    'AI 陪练时搭档自动跟随，可在暂停页切换队形。好友组队时各自走位，队长选路线和强化。靠近倒地的搭档即可救援。'
  ],
  [55, '接力与合体', '双人搭配', '一人释放技能，另一人在倒计时内接招。默契满后，队长发起合体，好友点确认，AI 会自动回应。'],
  [
    21,
    '双人任务',
    '先站位再防守',
    '找到紫色 2P 标记。可亲自走位，也可让指定队员自动就位，任务奖励双方共享。'
  ],
  [
    126,
    '升级三选一',
    '组合技能',
    '击杀僵尸获得经验。强化次数可以积攒，点顶部的强化再做选择。搭配技能可解锁流派，积累进化石。'
  ]
]
function manual(book, paths) {
  const items = [
    guide,
    weapons
      .map((w, i) => [43 + i, w[0], w[1], w[2] + ' 进化「' + supers[i][0] + '」' + supers[i][1] + '。'])
      .concat(
        recipes.map(([a, b, n, d, id]) => [
          id,
          n,
          '技能组合',
          perks[a][1] + ' + ' + perks[b][1] + '。' + d + '。'
        ])
      ),
    eliteBook
      .map(([n, t, d], i) => [80 + i, n, '精英 · ' + t, d])
      .concat(foes.map(([n, t, d], i) => [[4, 5, 6, 25, 26, 27, 28, 29, 30, 31, 32, 7][i], n, t, d])),
    bossList.map((b, i) => [
      140 + i,
      b.name,
      '弱点 · ' + b.weak,
      b.moves.map(([a, , hint], j) => j + 1 + ' ' + a + '，' + hint + '。').join('')
    ])
  ][book]
  return items.map(([id, name, tag, text]) => ({ name, tag, text, ...slice(paths, id) }))
}
module.exports = { profile, player, editor, lobby, manual, tactics, fields, number }
