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
    twin: options.twin === true,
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
  const { team, map, density, twin, music, sound } = profile
  const combo = tactics(team)
  return {
    map,
    density,
    twin,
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
    solo: slice(paths, 21),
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
  [15, '街区探索', '找暗格', '选中建筑后赶去搜物资。翻两处，留心地板。部分建筑搜第三处会引来犬群。'],
  [16, '物资背包', '进化', '消耗 5 个零件可直接进化主武器。金箱僵尸会逃跑，限时截获能多拿 2 个零件。'],
  [21, '撤离', '接通两座电台', '探索图切换到电台撤离，接通两座电台再去 H 点。双人会依次遭遇三位首领。'],
  [
    14,
    '双人合作',
    '同屏或微信好友',
    '左侧拖动控制 1P，同屏右侧控制 2P。好友联机各自拖动，队长选路线和强化。靠近倒地的搭档救援。'
  ],
  [55, '接力与合体', '双人搭配', '先放一个人的技能，另一人在倒计时内接招。默契满后，1P 发起合体，2P 确认。'],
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
    '击杀僵尸获得经验，配对强化解锁流派，积累进化石。选择稍后强化可以暂时保留选项。'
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
