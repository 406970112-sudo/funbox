const { makeBattle, catalog: C } = require('./engine/index')
const { profile, number } = require('./loadout')

const fixedStep = 1 / 60
const clock = (seconds) =>
  [Math.floor(seconds / 60), Math.floor(seconds) % 60].map((x) => String(x).padStart(2, '0')).join(':')
const distance = (s, m) => Math.round(Math.hypot(s.playerX - m.x, s.playerY - m.y) / 6)
const validIndex = (n, length) => number(n, length, -1) >= 0

function runConfig(pref, seed, duo, online = false) {
  const { team, map, density } = profile(pref)
  const config = { team, map, density, duo: !!duo, online, seed: seed >>> 0 }
  // 联机开局协议仍要求 twin 字段，表示队友由另一台设备操控。
  if (online) config.twin = true
  return config
}

function summary(s, { duo, map }) {
  const a = s.atlas
  const stats = {
    击杀: s.kills,
    搜查: a.containers,
    宝箱: a.chests,
    奇遇: a.events,
    [duo ? '双人任务' : '截获']: duo ? a.jobs : a.hauls,
    [duo ? '合体' : '技能']: duo ? s.bothUlts : s.casts
  }
  return {
    win: s.status === 'win',
    mapName: C.maps[map][0],
    time: clock(s.elapsed),
    dist: s.distRun,
    rows: Object.keys(stats).map((title) => ({ title, n: stats[title] })),
    summary: '接通电台 ' + s.done + '/2 · 本局配件 ' + a.relics.length + ' · 强化 ' + s.built.length + ' 次'
  }
}

// Commands are the only path from controls to the simulation. Both clients apply
// them on the same fixed tick. Animation and sounds never drive game decisions.
class Expedition {
  constructor(options, config) {
    this.options = options
    this.config = config
    this.sound = options.sfx || (() => {})
    this.reset(config.seed)
  }
  reset(seed) {
    if (this.engine) this.engine.stop()
    const { team, map, online, duo, density, lab, evo, practiceIdx, trialDuo, previewLink } = this.config
    this.config.seed = seed >>> 0
    this.engine = makeBattle({
      ...this.options,
      duo,
      map,
      hero: team[0].hero,
      allyHero: team[1].hero,
      together: online,
      kit: { ...team[0], density },
      mateKit: team[1],
      lab,
      trialDuo,
      targetID: practiceIdx,
      previewEvo: evo,
      previewLink,
      questSeed: this.config.seed,
      syncSeed: this.config.seed
    })
    this.screen = lab || trialDuo ? 'field' : 'atlas'
    this.end = null
    this.here = this.selected = this.station = 0
    this.radio = false
    this.scan = this.messageTime = 0
    this.slots = {}
    this.focusLink = -1
    this.note = ''
    this.source = ''
    this.revision = (this.revision || 0) + 1
    if (lab || trialDuo) this.engine.enter()
  }
  get active() {
    return !this.end && (this.screen === 'field' || this.scan > 0)
  }
  get state() {
    return this.engine.stats()
  }
  get site() {
    return this.state.atlas.sites[this.here]
  }
  get msg() {
    return this.messageTime > 0 ? this.note : ''
  }
  notify(text, seconds = 2) {
    this.note = text
    this.messageTime = seconds
  }
  transition(screen) {
    if (this.screen === 'field' && screen !== 'field') this.halt()
    this.screen = screen
    this.note = ''
    this.messageTime = 0
    this.revision++
  }
  halt() {
    this.engine.move(0, 0)
    if (this.config.online) this.engine.moveMate(0, 0)
  }
  resume() {
    this.engine.enter()
    this.transition('field')
  }
  atlas(id = this.selected) {
    const s = this.state
    if (s.raid || (s.battle && !s.exitReady)) return this.transition('pause')
    if (s.mission) return this.transition('mission')
    this.selected = id
    this.radio = false
    this.transition('atlas')
  }
  travel(i) {
    if (!this.engine.pathTo(i)) return
    if (!this.arrive()) this.resume()
  }
  arrive() {
    const m = this.engine.acceptArrival()
    if (!m) return false
    this.selected = this.here = m.id
    this.sound('pickup')
    this.transition(m.reward ? 'reward' : m.type === 0 ? 'inside' : m.type === 1 ? 'story' : 'dig')
    return true
  }
  picks() {
    const a = this.state.atlas
    const keys = a.sites[this.here].offers.filter((id) => !a.relics.includes(id)).slice(0, 3)
    return keys.length ? keys : [-1]
  }
  result(title, text, art) {
    this.prize = { title, text, art }
    this.transition('found')
    this.sound('win')
  }
  claim() {
    if (!this.engine.claim()) return
    this.engine.roll(false, this.focusLink)
    this.transition('upgrade')
    this.sound('upgrade')
  }
  step() {
    if (this.end) return
    if (this.messageTime > 0) this.messageTime -= fixedStep
    if (this.scan) {
      if (--this.scan) return
      const m = this.site
      const log = this.engine.scavenge(m, this.slot)
      this.slots[m.id] = this.slot
      this.sound('pickup')
      if (m.reward) this.transition('reward')
      else if (log) this.notify(log)
      return
    }
    if (this.screen !== 'field') return
    this.engine.step(fixedStep)
    const s = this.state
    if (s.status === 'win' || s.status === 'lose') {
      this.end = summary(s, this.config)
      this.sound(this.end.win ? 'win' : 'lose')
    } else if (s.raid && s.raid.choice) this.transition('bossPick')
    else if (s.atlas.waiting) this.arrive()
  }
  command(cmd, v, y) {
    if (this.end || this.scan) return
    const e = this.engine,
      s = this.state,
      a = s.atlas,
      m = a.sites[this.here],
      screen = this.screen
    if (screen === 'field') return this.field(cmd, v, y, s)
    if (screen === 'pause') {
      if (cmd === 'zoom') return e.toggleZoom()
      if (cmd === 'formation' && this.config.duo && !this.config.online) return e.formation()
      if (cmd === 'incursion' && this.config.duo && !s.battle && !s.done && !s.raid && !a.route) {
        this.resume()
        return e.incursion()
      }
    }
    if (screen === 'upgrade') {
      if (cmd === 'later') {
        e.deferClaim()
        this.resume()
        this.notify('强化已保留，可随时再选')
      }
      if (cmd === 'reroll' && s.reroll) {
        e.roll(true, this.focusLink)
        this.sound('pickup')
      }
      if (cmd === 'pick' && validIndex(v, s.offers.length)) {
        const key = s.offers[v]
        e.upgrade(key)
        this.resume()
        this.sound('upgrade')
        this.notify(C.perks[key][1] + ' · 已激活')
      }
      return
    }
    if (screen === 'bossPick') {
      if (cmd === 'bossPerk' && validIndex(v, 3)) {
        e.raidTake((s.raid.phase - 1) * 3 + v)
        this.resume()
      }
      return
    }
    if (screen === 'reward') {
      if (cmd !== 'prize' || !this.picks().includes(v)) return
      const got = e.takeFind(m, v)
      if (!got) return
      let text = v < 0 ? '多余配件已拆解。' : C.trinkets[v][2] + '，本局持续生效。'
      if (!m.type && !a.sites[8].complete) text += '藏宝图已标记金箱。'
      if (m.type === 3) text += '额外获得 3 个零件。'
      if ((!m.type || m.type === 3) && a.rule === 2) text += '护盾 +2。'
      this.result(got, text, v < 0 ? 163 : C.trinkets[v][0])
      return
    }
    if (screen === 'confirm') {
      if (cmd === 'cancel') this.transition(this.from)
      if (cmd === 'yes') {
        if (this.confirm === 'reset') this.reset(v)
        else if (this.confirm === 'quit') this.end = 'home'
        else {
          e.streetQuit()
          this.atlas()
        }
      }
      return
    }
    if (cmd === 'confirm' && ['reset', 'quit', 'mission'].includes(v)) {
      if (v === 'quit' && !a.containers && !s.elapsed) {
        this.end = 'home'
        return
      }
      this.from = screen
      this.confirm = v
      this.transition('confirm')
      return
    }
    if (cmd === 'map') {
      this.atlas(v === 8 && a.clue ? 8 : this.selected)
      return
    }
    if (cmd === 'resume') {
      this.resume()
      return
    }
    if (cmd === 'bag') {
      this.source = screen
      this.transition('bag')
      return
    }
    if (cmd === 'return') {
      this.transition(this.source || 'atlas')
      return
    }
    if (screen === 'atlas') {
      if (cmd === 'street') {
        e.stopTrip()
        this.resume()
      }
      if (cmd === 'point' && validIndex(v, 9)) {
        this.selected = v
        this.radio = false
        this.revision++
      }
      if (cmd === 'radio') {
        this.radio = !!v
        this.station = s.focus
        this.revision++
      }
      if (cmd === 'station' && validIndex(v, 5)) {
        this.station = v
        this.revision++
      }
      if (cmd === 'go') {
        if (this.radio) {
          if (s.stations[this.station].done || (this.station === 4) !== (s.done === 2)) return
          e.select(this.station)
          this.resume()
        } else if (this.selected === 8 && !a.clue) {
          this.selected = a.sites.slice(0, 4).sort((a, b) => distance(s, a) - distance(s, b))[0].id
          this.revision++
          this.notify('先搜两处家具，再找地面暗格')
        } else this.travel(this.selected)
      }
    } else if (
      screen === 'inside' &&
      cmd === 'search' &&
      validIndex(v, 4) &&
      !m.opened[v] &&
      (v < 3 || m.picked >= 2)
    ) {
      this.slot = v
      this.scan = 24
      this.sound('tap')
    } else if (screen === 'dig' && cmd === 'open') {
      if (e.openCache(m)) this.transition('reward')
    } else if (screen === 'story' && cmd === 'choose' && validIndex(v, 2)) {
      const [label, desc, code] = C.stories[m.kind][3 + v]
      if (code === 'drone' && [...s.built, ...s.bonusArms].includes('drone'))
        return this.notify('无人机已部署')
      if (!e.discover(m, code))
        return this.notify(
          code === 'red' ? '队员生命过低' : code === 'map' ? '需要 1 个急救包' : '零件不足，先去搜屋'
        )
      if (this.state.mission) this.resume()
      else if (m.reward) this.transition('reward')
      else this.result(label, desc + (a.rule === 1 ? '。奇遇加成 +2 零件。' : ''), m.art)
    } else if (screen === 'found' && cmd === 'more' && !m.type) this.transition('inside')
    else if (screen === 'bag' && cmd === 'craft' && validIndex(v, 4)) {
      if (e.craft(v)) {
        this.sound('upgrade')
        this.notify(a.loot[0])
      } else this.notify(v === 0 && a.med ? '全队生命已满' : s.evolved && v === 2 ? '武器已进化' : '物资不足')
    } else if (screen === 'pause' && cmd === 'build') {
      this.source = screen
      this.page = 0
      this.transition('build')
    } else if (screen === 'build') {
      if (cmd === 'page') this.page = v
      if (cmd === 'track') this.focusLink = this.focusLink === v ? -1 : v
    }
  }
  field(cmd, v, y, s) {
    const e = this.engine,
      r = s.raid
    if (cmd === 'pause') {
      this.transition(s.mission ? 'mission' : 'pause')
      return
    }
    // Cutscenes freeze combat, but a touch release or network suspension
    // must still clear the direction held before the cutscene started.
    const released = (cmd === 'move' || cmd === 'move2') && v === 0 && y === 0
    if (r && r.mode && !released) {
      if (cmd === 'skip') e.raidSkip()
      return
    }
    switch (cmd) {
      case 'move':
        e.move(v, y)
        break
      case 'move2':
        if (this.config.online) e.moveMate(v, y)
        break
      case 'map':
        this.atlas((s.atlas.route || s.nearby || { id: this.selected }).id)
        break
      case 'near':
        if (s.nearby) this.travel(s.nearby.id)
        break
      case 'assist':
        if (s.mission && !s.mission.defense && validIndex(v, 2)) e.jobControl(v)
        break
      case 'auto':
        e.auto()
        break
      case 'incursion':
        e.incursion()
        break
      case 'dash':
        e.dash()
        break
      case 'cast':
        if (!e.power()) this.notify('击杀僵尸为技能充能')
        break
      case 'cast2':
        s.confirm > 0 ? e.ultimate(true) : e.mateCast()
        break
      case 'ultimate':
        if (!e.ultimate(false)) this.notify('并肩战斗，攒满默契再合体')
        break
      case 'swap':
        e.switchLine()
        break
      case 'formation':
        e.formation()
        break
      case 'tactic':
        e.raidAction()
        break
      case 'zoom':
        e.toggleZoom()
        break
      case 'claim':
        this.claim()
        break
      case 'practice':
        this.end = 'practice'
        break
      case 'evo':
        this.config.evo = !this.config.evo
        this.reset(this.config.seed)
        break
      case 'target':
        this.config.practiceIdx = ((this.config.practiceIdx || 0) + 1) % 12
        this.reset(this.config.seed)
        break
    }
  }
  dispose() {
    this.halt()
    this.engine.stop()
  }
}
module.exports = { Expedition, runConfig, fixedStep, distance, clock }
