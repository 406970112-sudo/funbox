const Drama = require('./core/chronicle')
const Teams = require('./core/relay')
const { friendControls } = require('./friends')
const hud = require('./ui/tools')
const engine = require('./core/combat')
const { withTemplate } = require('../../utils/template-host')
const { withPlacement } = require('../../utils/template-share')
const { returnToTab } = require('../../utils/tab-navigation')
const { Duel: D } = engine
const list = engine.people.map((name, id) => {
  const t = engine.styles[id],
    m = engine.moves[id],
    r = D.routes[id],
    h = engine.hand(id)
  return {
    id,
    name,
    l: -(id % 4) * 100,
    t: -Math.floor(id / 4) * 100,
    eye: Math.round(engine.inkCrop[id][1] * 1000) / 10,
    style: t[1],
    job: t[0],
    trait: engine.traits[id],
    table: [
      [engine.skillTag[id], m[0], t[2]],
      [
        '长按' + h,
        D.normals[id]
          .map((n) => n.name)
          .slice(0, 3)
          .join(' · '),
        '三连后接技',
      ],
      ['踢 › 踢', D.normals[id][3].name + ' · ' + D.normals[id][4].name, '连踢'],
      ['冲刺＋技', r.rush, r.desc],
      ['跳跃＋技', r.air, r.airDesc],
      ['下＋技', D.variants[id].name, '耗气 25%'],
      ['必杀', m[1], t[3]],
      ['下＋必杀', D.apexes[id].name, '满气并消耗爆气'],
      ['技 › 追击', D.extras[id].name, D.extras[id].detail + '，耗气 50%', 3],
      ['命中＋爆气', D.driveMoves[id].name, '普攻命中后追身，再接角色技', 5],
      ['防 › 反', D.answers[id].name, '防住滑向' + h + '，耗气 50%', null, 0],
      ['瞬防 › 反', '反击追打', '反击命中后再点' + h, null, 2],
      ['闪 › 回身', D.returns[id].name, '擦身前闪后按踢', null, 3],
      ['防＋' + h, D.holds[id], '贴身投技'],
      ['防＋踢', D.intercepts[id].name, '对空，拦截跳攻'],
      ['前＋踢', D.hatchets[id].name, '中段破蹲防'],
      ['后＋踢', D.rails[id].name, '击壁后按' + h + '追身', 4],
      ['空中下＋踢', D.plunges[id].name, '朝地面俯冲'],
      ['跳＋踢', D.jumpNormals[id].leap.name, '命中后落地接' + h],
    ],
  }
})
for (const entry of list) {
  const rows = entry.table
  entry.table = [rows[0], rows[5], rows[6], rows[7], ...rows.slice(1, 5), ...rows.slice(8)]
}
const common = [
  ['搓招', '↓ ↘ → ＋ 拳', '角色技，换踢出突进技'],
  ['反摇', '↓ ↙ ← ＋ 拳', '强化技，消耗 25% 战气'],
  ['空中', '跳起再正摇＋拳', '使出空中技'],
  ['双摇', '连续正摇两次＋拳', '满气时发动必杀'],
  ['换边', '始终朝对手正摇', '拳键依角色显示为掌、剑或袖'],
  ['摇杆', '轻点斜上小跳', '按住斜上普通跳'],
  ['摇杆', '双击前方向冲刺', '第二次按住持续跑'],
  ['摇杆', '下滑到前上方', '迅速松手冲刺小跳，按住冲刺大跳'],
  ['闪', '贴地闪避', '空中按闪投，被抓按闪拆投'],
  ['瞬防', '快打中时点防', '弹开后可滑向反击'],
  ['拆投', '被抓时点闪', '看到拆投亮起立刻按闪'],
  ['防', '按住站防', '下＋防挡扫腿，落地前点防受身'],
  ['爆气', '普攻后抢攻', '挨打时震开对手，每回合一次'],
  ['滑键', '拳脚滑向技能', '命中可接必杀'],
  ['练习', '自动回气', '停手后恢复血量'],
]
function laurels(history, winner) {
  const ids = {}
  for (const row of history)
    for (let i = 0; i < 2; i++) {
      if (winner >= 0 && winner !== i) continue
      const id = row.line[i]
      if (!ids[id]) ids[id] = { id, name: list[id].name, record: 0, total: 0, combo: 0 }
      const f = ids[id]
      if (row.winner === i) f.record++
      f.total += row.lost[1 - i]
      f.combo = Math.max(f.combo, row.hits[i])
    }
  return Object.values(ids).sort((a, b) => b.record - a.record || b.total - a.total || b.combo - a.combo)[0]
}
function geometry() {
  const w = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync(),
    a = w.safeArea || {},
    cap = wx.getMenuButtonBoundingClientRect?.() || {}
  return {
    left: Math.max(0, a.left || 0),
    right: Math.max(0, w.windowWidth - (a.right || w.windowWidth)),
    bottom: Math.max(0, w.windowHeight - (a.bottom || w.windowHeight)),
    cap: Math.max(3, cap.top || 4),
  }
}
function sizeStage(canvas, ctx, scale) {
  canvas.width = 1280 * scale
  canvas.height = 600 * scale
  if (ctx.setTransform) ctx.setTransform(scale, 0, 0, scale, 0, 0)
  else ctx.scale(scale, scale)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = scale > 1 ? 'high' : 'medium'
}
Page(
  withTemplate('game.hotstreet', {
    ...friendControls(engine, list, laurels),
    data: {
      friends: false,
      net: null,
      netWait: '',
      paired: false,
      seated: false,
      hotstreetActive: false,
      featured: false,
      held: false,
      waitHit: false,
      countering: false,
      drilling: false,
      team: false,
      teams: Teams.fill([0, 1]),
      slots: [0, 0],
      history: [],
      onTeam: false,
      phase: 'lobby',
      list,
      pair: [list[0], list[1]],
      side: 0,
      sky: 5,
      level: 1,
      levelName: engine.levels[1],
      arena: engine.arenas[5],
      stageName: engine.stageNames[5],
      sheet: '',
      failure: '',
      common,
      sound: true,
      shake: true,
      progress: 0,
      guideSide: 0,
    },
    onLoad(options = {}) {
      this.invited = options.duel
      this.token = 0
    },
    onShareAppMessage() {
      const invitation = this.shareFriend()
      if (invitation) return invitation
      return {
        title: this.data.tpl.sections.roster.title,
        path: withPlacement('/packages/hotstreet/index', this._tplPlacement),
      }
    },
    exitPage() {
      if (this.room) return this.confirmFriendExit()
      const fallback = () => returnToTab('/pages/discover/index')
      if (getCurrentPages().length > 1) wx.navigateBack({ fail: fallback })
      else fallback()
    },
    onAccessRevoked() {
      this.books = null
      if (this.room) return this.exitFriend()
      if (this.data.phase !== 'lobby' || this.data.sheet || this.data.failure) this.lobby()
    },
    onHide() {
      this.away = true
      if (this.room) {
        if (this._tplDisposed) this.room.leave()
        else {
          this.waitFriend('等待重新连接…')
          this.room.hide()
        }
        return
      }
      if (!this._tplDisposed && this.data.phase === 'load' && !this.data.hotstreetActive) this.lobby()
      if (this.data.phase === 'play' && !this.data.sheet && !this._tplDisposed) this.pause()
      this.stop()
    },
    onShow() {
      this.away = false
      this.setData(geometry())
      if (this.room) return this.room.show()
      if (this.invited) {
        const invite = this.invited
        this.invited = null
        return this.enterFriend(invite)
      }
      if (this.data.phase === 'play' && !this.data.sheet) this.loop()
    },
    onUnload() {
      this.room?.leave()
      this.room = this.duel = null
      this.dispose()
    },
    onResize() {
      this.setData(geometry())
      if (this.room) {
        if (this.canvas) this.position()
        return
      }
      if (this.canvas && !this.data.sheet && this.data.phase === 'play') this.pause()
    },
    prevent() {},
    retry() {
      if (!this.data.failure || !this.lastFight) return
      this.fight({ currentTarget: { dataset: this.lastFight } })
    },
    level() {
      const level = (this.data.level + 1) % 3
      this.setData({ level, levelName: engine.levels[level] })
    },
    stage(e) {
      const sky = (this.data.sky + Number(e.currentTarget.dataset.step) + 6) % 6
      if (this.room) return this.friendChoice('stage', sky)
      this.setData({ sky, stageName: engine.stageNames[sky], arena: engine.arenas[sky] })
    },
    toggleTeam(e) {
      if (this.room) return
      const d = this.data
      if (
        e.target &&
        e.target.dataset &&
        e.target.dataset.team != null &&
        Number(e.target.dataset.team) === Number(d.team)
      )
        return
      if (d.team) {
        this.setData({ team: false, pair: d.teams.map((t) => list[t[0]]), side: 0 })
        return
      }
      const teams = Teams.fill(
        d.pair.map((p) => p.id),
        d.teams,
      )
      this.setData(Object.assign({ team: true }, Teams.view(teams, [0, 0], 0, list)))
    },
    seat(e) {
      const { side, seat } = e.currentTarget.dataset
      const slots = this.data.slots.slice()
      slots[+side] = +seat
      this.setData(Teams.view(this.data.teams, slots, +side, list))
    },
    side(e) {
      this.setData({ side: Number(e.currentTarget.dataset.side) })
    },
    pick(e) {
      if (this.room) return this.friendChoice('pick', Number(e.currentTarget.dataset.i))
      const id = Number(e.currentTarget.dataset.i),
        side = this.data.side,
        pair = this.data.pair.slice()
      if (this.data.team) {
        const d = this.data,
          teams = Teams.put(d.teams, side, d.slots[side], id)
        this.setData(Teams.view(teams, d.slots, side, list))
        return
      }
      if (pair[1 - side].id === id) pair.reverse()
      else pair[side] = list[id]
      this.setData({ pair })
    },
    openArc(e) {
      const d = this.data,
        id = d.pair[Number(e.currentTarget.dataset.side)].id
      this.beforeArc = { pair: d.pair.slice(), arena: d.arena, stageName: d.stageName, sky: d.sky }
      const shelf = Drama.shelfKey()
      if (!this.books || this.shelf !== shelf) {
        this.shelf = shelf
        this.books = Drama.load(shelf)
      }
      this.arc = Drama.fresh(id, d.level, this.books)
      this.showArc('cover')
    },
    showArc(screen) {
      if (!this.arc) return
      const tale = Drama.plan(this.arc, list, engine, this.books)
      this.setData({
        hotstreetActive: false,
        tale,
        screen,
        phase: 'lobby',
        sheet: 'novel',
        story: true,
        mode: '',
        failure: '',
        showing: false,
        clean: false,
        inspect: false,
        freeze: false,
        onTeam: false,
        countering: false,
        drilling: false,
        coach: false,
        lesson: false,
        stageHidden: false,
        guideSide: 0,
        arena: engine.arenas[tale.sky],
        stageName: tale.place,
        sky: tale.sky,
        pair: [list[tale.hero], list[tale.target]],
      })
      this.finishGameSession()
    },
    turnArc(e) {
      if (!this.arc) return
      const step = Number(e.currentTarget.dataset.step)
      this.arc = Drama.fresh((this.arc.id + step + 16) % 16, this.arc.level, this.books)
      this.showArc('cover')
    },
    arcBack() {
      if (this.data.screen === 'meet') this.arcCover()
      else this.lobby()
    },
    arcCover() {
      this.showArc('cover')
    },
    endButton() {
      if (this.arc.next === 3) this.arcReplay()
      else this.arcCover()
    },
    selectChallenger(e) {
      const i = Number(e.currentTarget.dataset.which)
      if (i === this.arc.next) return this.arcMeet()
      const { name } = this.data.tale.rivals[i]
      wx.showToast({
        title: name + (i < this.arc.next ? '  已战胜' : '  第' + (i + 1) + '战登场'),
        icon: 'none',
        duration: 950,
      })
    },
    arcMeet() {
      this.showArc('meet')
    },
    arcEnd() {
      if (this.arc && this.arc.cleared) this.showArc('end')
    },
    arcReplay() {
      if (!this.arc) return
      this.arc = Drama.fresh(this.arc.id, this.arc.level, this.books)
      this.arc.next = 0
      this.showArc('cover')
    },
    arcBout(msg) {
      if (!this.arc || this.data.phase !== 'play' || !Drama.settle(this.arc, msg, this.books, this.shelf))
        return
      this.dispose()
      this.showArc(this.arc.next === 3 ? 'end' : this.arc.loss ? 'meet' : 'cover')
    },
    arcExit() {
      this.dispose()
      this.showArc('cover')
    },
    moves(e) {
      if (this.data.sheet !== 'moves') this.prevSheet = this.data.sheet
      if (this.data.phase === 'play') {
        engine.action('pause')
        this.stop()
      }
      const side = Number(e.currentTarget.dataset.side) || 0
      this.setData({
        sheet: 'moves',
        profile: this.data.pair[side],
        guideSide: side,
        general: false,
        scroll: this.data.scroll ? 0 : 1,
      })
    },
    bookTab() {
      this.setData({ general: !this.data.general, scroll: this.data.scroll ? 0 : 1 })
    },
    premiere(e) {
      const d = this.data
      if (d.phase !== 'lobby' || d.sheet || this.reelHome || !this.canStartGame()) return
      this.reelHome = { pair: d.pair.slice(), sky: d.sky, arena: d.arena, stageName: d.stageName, side: d.side }
      this.present(d.pair[Number(e.currentTarget.dataset.side)].id, 2)
    },
    present(id, slot) {
      if (this.data.phase === 'load' || this.switching || !this.canStartGame()) return
      this.switching = true
      const sky = [5, 3, 2, 2, 0, 1, 3, 4][id >> 1]
      this.stop()
      this.setData(
        { sky, stageName: engine.stageNames[sky], arena: engine.arenas[sky], pair: [list[id], list[id ^ 1]] },
        () => {
          this.switching = false
          if (this.reelHome)
            this.fight({ currentTarget: { dataset: { mode: 'practice', preview: slot, featured: true } } })
        },
      )
    },
    command(e) {
      const k = e.currentTarget.dataset.k
      if (k === 'prevActor' || k === 'nextActor') {
        if (this.reelHome && this.data.showing)
          this.present((this.data.pair[0].id + (k === 'prevActor' ? 15 : 1)) % 16, this.data.slotMove)
        return
      }
      engine.action(k)
      if (['standing', 'dummy', 'refill', 'free'].includes(k)) this.setData({ guarding: k === 'standing' })
    },
    toggle(e) {
      const key = e.currentTarget.dataset.opt
      this.setData({ [key]: !this.data[key] })
      engine.options(this.data)
    },
    close() {
      if (this.data.sheet === 'moves' && this.prevSheet) {
        this.setData({ sheet: this.prevSheet })
        return
      }
      this.setData({ sheet: '' }, () => {
        if (this.data.phase === 'play') {
          engine.action('resume')
          this.position()
          this.loop()
        }
      })
    },
    pause() {
      this.stop()
      engine.action('pause')
      this.setData({ sheet: 'pause' })
    },
    leave() {
      if (
        (this.data.showing || this.data.countering || this.data.drilling || this.data.coach) &&
        this.returnToBook
      ) {
        const { side } = this.returnToBook
        this.lobby()
        this.moves({ currentTarget: { dataset: { side } } })
        return
      }
      if (this.data.mode === 'practice' || this.data.mode === 'jump') return this.lobby()
      this.stop()
      engine.action('pause')
      this.setData({ sheet: 'exit' })
    },
    stop() {
      if (this.raf != null && this.canvas) this.canvas.cancelAnimationFrame(this.raf)
      this.raf = null
      this.last = 0
    },
    dispose() {
      this.stop()
      this.token++
      engine.detach()
      this.canvas = null
      this.rect = null
      this.ctx = null
      this.mask = null
      this.zones = null
    },
    lobby() {
      if (this.room) return this.confirmFriendExit()
      this.dispose()
      this.run = this.lastFight = null
      this.switching = false
      this.restoreLobby()
      this.finishGameSession()
    },
    restoreLobby() {
      this.setData({ hotstreetActive: false })
      if (this.reelHome) {
        const saved = this.reelHome
        this.reelHome = null
        this.returnToBook = null
        this.setData(
          Object.assign(
            {
              phase: 'lobby',
              mode: '',
              sheet: '',
              failure: '',
              onTeam: false,
              showing: false,
              featured: false,
              held: false,
              waitHit: false,
              clean: false,
              inspect: false,
              freeze: false,
              drilling: false,
              countering: false,
              coach: false,
              lesson: false,
              guarding: false,
            },
            saved,
          ),
        )
        return
      }
      if (this.beforeArc) {
        const prev = this.beforeArc
        this.arc = this.beforeArc = null
        this.returnToBook = null
        this.setData(
          Object.assign(
            {
              sheet: '',
              phase: 'lobby',
              story: false,
              onTeam: false,
              history: [],
              mode: '',
              showing: false,
              clean: false,
              inspect: false,
              freeze: false,
              countering: false,
              drilling: false,
              coach: false,
              lesson: false,
              failure: '',
              tale: null,
              screen: '',
            },
            prev,
          ),
        )
        return
      }
      const d = this.data,
        pair = d.team
          ? Teams.view(d.teams, d.slots, d.side, list).pair
          : this.returnToBook
            ? this.returnToBook.pair
            : d.pair
      this.returnToBook = null
      this.setData({
        pair,
        onTeam: false,
        history: [],
        round: 0,
        sheet: '',
        failure: '',
        phase: 'lobby',
        showing: false,
        clean: false,
        inspect: false,
        freeze: false,
        countering: false,
        drilling: false,
        coach: false,
        lesson: false,
        mode: '',
        automatic: false,
        guarding: false,
      })
    },
    position() {
      const token = this.token
      this.createSelectorQuery()
        .select('#stage')
        .boundingClientRect((r) => {
          if (token === this.token && r?.width && r.height) this.rect = r
        })
        .exec()
    },
    watch(e) {
      if (this.data.phase !== 'lobby' || this.data.general || !this.canStartGame()) return
      const slot = Number(e.currentTarget.dataset.preview)
      if (!Number.isInteger(slot) || slot < 0) return
      const row = this.data.profile.table[slot],
        lesson = row && row[3],
        defense = row && row[4]
      if (slot > 5 && !Number.isInteger(lesson) && !Number.isInteger(defense)) return
      this.returnToBook = { pair: this.data.pair.slice(), side: this.data.guideSide }
      this.fight({ currentTarget: { dataset: { mode: 'practice', preview: slot, combo: lesson, defense } } })
    },
    // Only an admitted round and its settlement survive a change to the entry policy.
    fight(e) {
      const online = e.currentTarget.dataset.mode === 'local'
      if (online) {
        if (!this.room || this.data.net?.phase !== 'load') return
      } else if (this.room || !this.canStartGame()) return
      const mode = e.currentTarget.dataset.mode,
        story = !!this.arc && mode === 'cpu'
      if ((this.arc && !story) || this.data.phase === 'load') return
      const pair = this.data.pair.slice()
      const featured = !!e.currentTarget.dataset.featured,
        preview = e.currentTarget.dataset.preview,
        combo = e.currentTarget.dataset.combo,
        drill = e.currentTarget.dataset.drill === 'yes'
      const defense = e.currentTarget.dataset.defense === 'start' ? 0 : e.currentTarget.dataset.defense
      if ((drill || Number.isInteger(defense)) && this.data.phase === 'lobby')
        this.returnToBook = { pair: this.data.pair.slice(), side: this.data.guideSide }
      if (this.data.showing && this.data.sheet === 'pause' && mode === 'practice') {
        engine.action('watchAgain')
        this.close()
        return
      }
      if (this.data.sheet === 'moves' && this.data.guideSide) pair.reverse()
      this.lastFight = { ...e.currentTarget.dataset }
      this.dispose()
      const token = this.token
      const onTeam = !story && this.data.team && (mode === 'cpu' || mode === 'demo')
      this.run = onTeam ? Teams.create(this.data.teams) : null
      if (onTeam) {
        pair[0] = list[this.run.teams[0][0]]
        pair[1] = list[this.run.teams[1][0]]
      }
      this.setData({
        hotstreetActive: online,
        onTeam,
        stageHidden: false,
        round: 1,
        history: [],
        score: '',
        champ: null,
        outcome: '',
        carry: '',
        health: [100, 100],
      })
      this.setData(
        {
          mode,
          pair,
          featured,
          held: false,
          waitHit: false,
          showing: false,
          clean: false,
          inspect: false,
          freeze: false,
          phase: 'load',
          failure: '',
          progress: 0,
          sheet: '',
          countering: false,
          drilling: false,
          coach: false,
          lesson: false,
          guarding: false,
        },
        () => {
          if (this.token !== token) return
          this.createSelectorQuery()
            .select('#stage')
            .fields({ node: true, size: true, rect: true })
            .exec(async (result) => {
              if (this.token !== token) return
              const data = result?.[0]
              if (!data?.node || !data.width || !data.height) {
                this.fail('未获得横屏 2D 画布')
                return
              }
              if (onTeam) this.setData({ stageHidden: true })
              this.rect = data
              const canvas = (this.canvas = data.node)
              this.mask = new Set()
              try {
                this.ctx = canvas.getContext('2d')
                // Size the raster to physical pixels while retaining 1280 x 600 input units.
                const native = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2
                const scale = Math.min(1.5, Math.max(1, Math.ceil((data.width * (native || 2)) / 320) / 4))
                sizeStage(canvas, this.ctx, scale)
                const safe = (Math.max(this.data.left, this.data.right) / Math.max(1, data.width)) * 1280
                engine.setupCanvas(canvas, safe, (msg) => {
                  if (token !== this.token) return
                  if (msg.error) {
                    this.fail(msg.error)
                    return
                  }
                  if (msg.bout && story) {
                    this.arcBout(msg)
                    return
                  }
                  if (msg.bout) {
                    this.relayBout(token, msg)
                    return
                  }
                  if (msg.finish) {
                    this.stop()
                    this.setData({
                      sheet: 'end',
                      history: msg.records,
                      champ: laurels(msg.records, msg.winner),
                      score: msg.score,
                      outcome: msg.winner < 0 ? '平局' : pair[msg.winner].name + ' 获胜',
                    })
                    return
                  }
                  if (msg.takeover) return this.setData({ mode: 'cpu' })
                  this.setData(msg)
                })
                await Promise.all([
                  engine.launch({
                    mode,
                    preview,
                    featured,
                    drill,
                    combo,
                    defense,
                    relay: story
                      ? Drama.bout(this.arc, this.data.tale)
                      : this.run
                        ? Teams.current(this.run)
                        : null,
                    hero: pair[0].id,
                    rival: pair[1].id,
                    sky: this.data.sky,
                    level: this.data.level,
                    shake: this.data.shake,
                    sound: this.data.sound,
                  }),
                  onTeam ? new Promise((resolve) => setTimeout(resolve, 1360)) : Promise.resolve(),
                ])
                if (token !== this.token || this.data.failure) return
                if (online) {
                  this.loaded = true
                  this.setData({ stageHidden: true })
                  this.room.send({ type: 'loaded' })
                  return
                }
                this.setData({ phase: 'play', hotstreetActive: true }, () => {
                  if (token === this.token) this.loop()
                })
              } catch (err) {
                if (token === this.token) this.fail(err.message || '加载失败')
              }
            })
        },
      )
    },
    async relayBout(token, msg) {
      if (!this.run || token !== this.token) return
      const result = Teams.settle(this.run, msg)
      if (!result) return
      this.stop()
      const d = this.data,
        played = d.pair.map((t) => t.name)
      const history = d.history.concat(msg.card)
      if (result.finished) {
        const outcome = result.winner < 0 ? '双方战平' : result.winner === 0 ? '红队胜出' : '青队胜出'
        this.setData({
          sheet: 'end',
          history,
          champ: laurels(history, result.winner),
          score: result.score,
          outcome,
        })
        return
      }
      const w = msg.winner,
        relay = result.next,
        pair = relay.line.map((id) => list[id])
      const carry =
        w < 0
          ? '双倒 · 双方换人'
          : played[w] +
            ' 留场' +
            (result.gain[w] ? '  回血 +' + result.gain[w] : '') +
            '　·　' +
            pair[1 - w].name +
            ' 接战'
      this.setData({ phase: 'load', pair, round: relay.round, carry, health: relay.hp, progress: 0, history })
      try {
        await Promise.all([
          engine.launch({
            mode: d.mode,
            relay,
            hero: relay.line[0],
            rival: relay.line[1],
            sky: d.sky,
            level: d.level,
            shake: d.shake,
            sound: d.sound,
          }),
          new Promise((resolve) => setTimeout(resolve, 1950)),
        ])
        if (token !== this.token || this.data.failure) return
        this.setData({ phase: 'play' }, () => {
          if (this.token !== token) return
          if (this.away) this.pause()
          else this.loop()
        })
      } catch (err) {
        if (token === this.token) this.fail(err.message || '接战加载失败')
      }
    },
    fail(note) {
      if (this.room) {
        this.exitFriend()
        wx.showToast({ title: '对战加载失败，请检查网络后重新约战', icon: 'none' })
        return
      }
      this.dispose()
      this.setData({
        hotstreetActive: false,
        phase: 'lobby',
        sheet: '',
        failure:
          note === '未获得横屏 2D 画布' ? '画布暂时不可用，请重试。' : '未能载入对战，请检查网络后重试。',
      })
      this.finishGameSession()
    },
    loop() {
      this.stop()
      const canvas = this.canvas
      if (!canvas || this.away || this.data.sheet || this.data.netWait) return
      let slowFrames = 0
      const frame = (time) => {
        this.raf = null
        if (canvas !== this.canvas || this.data.sheet || this.away || this.data.failure) return
        const t = time || Date.now(),
          dt = this.last ? Math.max(0, (t - this.last) / 1000) : 1 / 60
        this.last = t
        try {
          // Shed fill cost once per fight on sustained drops below 40 FPS.
          // Input and simulation always use 1280 x 600 stage coordinates.
          if (canvas.width > 1280) {
            slowFrames = dt > .025 ? slowFrames + 1 : Math.max(0, slowFrames - 1)
            if (slowFrames >= 12) sizeStage(canvas, this.ctx, 1)
          }
          engine.render(dt)
          if (canvas !== this.canvas || !this.rect) return
          const { width, height } = this.rect
          this.zones = hud.layout(this.data, width, height)
          hud.draw(this.ctx, this.zones)
        } catch (err) {
          console.error(err)
          this.fail(err.message)
          return
        }
        if (!this.data.sheet && this.data.phase === 'play') this.raf = canvas.requestAnimationFrame(frame)
      }
      this.raf = canvas.requestAnimationFrame(frame)
    },
    pad(e) {
      const r = this.rect
      if (
        this.away ||
        this.data.netWait ||
        this.data.phase !== 'play' ||
        this.data.sheet ||
        !r?.width ||
        !r.height
      )
        return
      const input = Array.from(e.changedTouches || []).map((t) => ({
        id: t.identifier,
        x: 1280 * ((t.clientX != null ? t.clientX - (r.left || 0) : t.x) / r.width),
        y: 600 * ((t.clientY != null ? t.clientY - (r.top || 0) : t.y) / r.height),
      }))
      const type = e.type.replace('touch', '')
      if (type === 'cancel' && !input.length) {
        this.mask.clear()
        engine.touch(type, [])
        return
      }
      const rest = []
      for (const point of input) {
        if (type === 'start') {
          const name = hud.hit(this.zones || [], point)
          if (name) {
            this.mask.add(point.id)
            if (this.room) {
              if (name === 'leave') this.confirmFriendExit()
              else if (name === 'sound') this.toggle({ currentTarget: { dataset: { opt: 'sound' } } })
              return
            }
            if (name === 'leave') return this.leave()
            if (name === 'pause') return this.pause()
            if (name === 'guide') return this.moves({ currentTarget: { dataset: { side: 0 } } })
            this.command({ currentTarget: { dataset: { k: name } } })
            continue
          }
          this.mask.delete(point.id)
        }
        if (this.mask.has(point.id)) {
          if (type === 'end' || type === 'cancel') this.mask.delete(point.id)
          continue
        }
        rest.push(point)
      }
      if (rest.length) engine.touch(type, rest)
    },
  }),
)
