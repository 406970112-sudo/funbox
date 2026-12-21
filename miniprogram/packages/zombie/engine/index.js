'use strict'

const catalog = require('./catalog')
const { createSurface, resize } = require('./canvas')
const { prepareSprites } = require('./sprites')
const { makeSiteArt } = require('./site-art')
const { paintRoom } = require('./room-art')
const { brushMap, chartPoint, pinPoint } = require('./atlas-art')
const { randomStream } = require('./random')
const { lockstepMath } = require('./simulation')
const installDeck = require('./deck')
const installState = require('./state')
const installWorld = require('./world')
const installTerrain = require('./terrain')
const installRadar = require('./radar')
const installEnemies = require('./enemies')
const installElites = require('./elites')
const installWaves = require('./waves')
const installCombat = require('./combat')
const installProjectiles = require('./projectiles')
const installEvolution = require('./evolution')
const installCombos = require('./combos')
const installMovement = require('./movement')
const installCharacters = require('./characters')
const installImpacts = require('./impacts')
const installDamage = require('./damage')
const installPractice = require('./practice')
const installCrossfire = require('./crossfire')
const installRelay = require('./relay')
const installFusion = require('./fusion')
const installSquad = require('./squad')
const installDuetShots = require('./duet-shots')
const installBossIntro = require('./boss-intro')
const installBoss = require('./boss')
const installBossArt = require('./boss-art')
const installBossAttacks = require('./boss-attacks')
const installMissions = require('./missions')
const installExploration = require('./exploration')
const installLoop = require('./loop')

const noop = () => {}
const choice = (value, max, fallback) =>
  Number.isInteger(value) && value >= 0 && value < max ? value : fallback

// 每局使用独立状态。页面控制时钟、输入和暂停，联机双方传同一个 syncSeed 并按相同固定步长调用 step。
// 预热过的 art 由页面在最后一个实例停止后释放，否则每局自行管理离屏资源。
function makeBattle(options) {
  const { canvas, syncSeed } = options
  const dpr = Math.min(2, Math.max(1, Number(options.dpr) || 2))
  const createCanvas = options.createCanvas || createSurface
  const art = options.art || prepareSprites((options.sprites || []).slice(), createCanvas)
  const kit = options.kit || {},
    mate = options.mateKit || {}
  const primary = {
    gun: choice(kit.gun, 12, 2),
    skill: choice(kit.skill, 8, 5),
    density: choice(kit.density, 3, 1)
  }
  const seed = Number.isInteger(syncSeed) ? syncSeed : Date.now()
  resize(canvas, Math.round(390 * dpr), Math.round(780 * dpr))
  const game = {
    canvas,
    c: canvas.getContext('2d'),
    dpr,
    createCanvas,
    art,
    sprites: art.sprites,
    faceFrame: art.faceFrame,
    ownsArt: !options.art,
    hero: choice(options.hero, 4, 0),
    allyHero: choice(options.allyHero, 4, 2),
    map: choice(options.map, 3, 0),
    duo: !!options.duo,
    trialDuo: !!options.trialDuo,
    lab: !!options.lab,
    together: !!options.together,
    settings: options.settings || { numbers: true, shake: true },
    sfx: options.sfx || noop,
    save: options.save || noop,
    questSeed: Number.isInteger(options.questSeed) ? options.questSeed >>> 0 : 1,
    opening: options.opening || 1,
    kit: primary,
    friendGun: choice(options.friendGun, 12, choice(mate.gun, 12, 6)),
    friendSkill: choice(options.friendSkill, 8, choice(mate.skill, 8, 0)),
    practiceIdx: choice(options.practiceIdx, 12, 0),
    targetID: choice(options.targetID, 12, 0),
    previewLink: choice(options.previewLink, catalog.recipes.length, -1),
    previewEvo: !!options.previewEvo,
    labGun: choice(options.labGun, 12, primary.gun),
    math: Number.isInteger(syncSeed) ? lockstepMath : Math,
    R: randomStream(seed),
    inkRandom: randomStream(seed ^ 0xc3db9911),
    cardsRandom: randomStream(seed ^ 0x87d1ef6a)
  }
  // 先建立地图与角色，再挂载攻击、双人、探索体系。最后一层生成首批敌人并返回操作接口。
  installState(game)
  installWorld(game)
  installTerrain(game)
  installRadar(game)
  installEnemies(game)
  installElites(game)
  installWaves(game)
  installCombat(game)
  installProjectiles(game)
  installEvolution(game)
  installCombos(game)
  installMovement(game)
  installCharacters(game)
  installImpacts(game)
  installDamage(game)
  installPractice(game)
  installCrossfire(game)
  installRelay(game)
  installFusion(game)
  installSquad(game)
  installDuetShots(game)
  installBossIntro(game)
  installBoss(game)
  installBossArt(game)
  installBossAttacks(game)
  installMissions(game)
  installExploration(game)
  installDeck(game)
  const api = installLoop(game)
  return {
    ...api,
    drawSprite: art.drawSprite,
    drawFace: art.drawFace,
    faceFrame: art.faceFrame,
    brushMap: (paper, s = api.stats(), target, escape) =>
      brushMap(paper, s, target, escape, game.map, game.sprites, dpr)
  }
}
module.exports = { makeBattle, catalog, prepareSprites, makeSiteArt, paintRoom, chartPoint, pinPoint }
