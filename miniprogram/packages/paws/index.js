const { withTemplate } = require('../../utils/template-host')
const { separateCanvas } = require('../../utils/canvas-layer')
const { withPlacement } = require('../../utils/template-share')
const { getAccessToken, getStoredUser } = require('../../utils/auth')
const { subscribeAssets } = require('../../utils/online-assets')
const {
  scenes,
  gear,
  outfits,
  obstacles,
  tabs,
  samples,
  clock,
  restore,
  record,
  dress,
} = require('./catalog')
const { fresh, offers, claim, sceneAt } = require('./engine')
const { icons } = require('./sprites')
const { stage } = require('./stage')
const { createPawsAudio } = require('./audio')

function storageKey() {
  try {
    if (!getAccessToken()) return 'paws.v1.guest'
    const id = getStoredUser()?.id
    return id ? 'paws.v1.user:' + id : ''
  } catch {
    return ''
  }
}
function readProfile(key) {
  try {
    return restore(key && wx.getStorageSync(key))
  } catch {
    return restore()
  }
}
function fitting(profile, id) {
  const { cost } = outfits[id]
  const need = profile.owned[id] ? 0 : cost - profile.wallet
  const label = profile.owned[id]
    ? profile.look === id
      ? '完成'
      : '穿上这套'
    : need > 0
      ? '还差 ' + need + ' 枚金币'
      : '用 ' + cost + ' 金币解锁并穿戴'
  return { lookId: id, wearText: label, locked: need > 0 }
}
function snapshot(g) {
  return {
    level: g.level,
    coins: g.coins,
    time: clock(g.t),
    maxCombo: g.maxCombo,
    perfect: g.perfect,
    reason: g.reason,
  }
}

Page(
  withTemplate('game.paws', {
    ...stage,
    data: {
      separateCanvas: separateCanvas(wx),
      box: { top: 44, bar: 32, width: 375, height: 700, inset: 0 },
      icons,
      scenes,
      gear,
      outfits,
      obstacles,
      tabs,
      samples,
      profile: restore(),
      pawsActive: false,
      endScreen: false,
      canvasError: false,
      artError: false,
      scene: 0,
      dir: 0,
      hud: {},
      feedback: '',
      sheet: '',
      rule: 0,
      soundTab: 0,
      preview: false,
      pure: false,
      audition: 0,
      sample: '',
      audioError: '',
      buses: ['music', 'amb', 'fx'],
      elapsed: '00:00',
      total: '',
      percent: 0,
      selection: 'wing',
      lookId: 0,
      picks: [],
      stats: {},
      records: [],
      nextLook: null,
    },
    onLoad() {
      this.measurement = 0
      this.time = 0
      this.greetAt = -1
      this.dir = 0
      this.game = null
      this.audio = createPawsAudio({
        onError: (message) => {
          if (this.visible && this.data.sheet === 'sound') this.setData({ audioError: message })
        },
      })
      this.network = (e) => {
        if (e.isConnected) this.reloadArt()
      }
      wx.onNetworkStatusChange?.(this.network)
      this.unsubscribe = subscribeAssets(() => this.reloadArt())
    },
    onShow() {
      this.visible = true
      const key = storageKey()
      if (this.key !== key) {
        this.key = key
        this.profile = readProfile(key)
        this.game = null
        this.setData({
          profile: this.profile,
          scene: this.profile.scene,
          sheet: '',
          pawsActive: false,
          endScreen: false,
          preview: false,
          feedback: '',
        })
      }
      this.syncSound()
      this.audio.show()
      if (this.data.artError) this.reloadArt()
      this.resize()
    },
    onReady() {
      this.ready = true
      this.measureCanvas()
    },
    onResize() {
      this.clearInput()
      if (this.data.pawsActive && !this.data.sheet) this.panel('pause')
      this.resize()
    },
    onHide() {
      this.visible = false
      this.pendingStart = false
      this.clearInput()
      this.cancelFrames()
      this.clearPreview()
      this.audio.hide()
      if (this._tplDisposed) return
      const { sheet, pawsActive } = this.data
      if (pawsActive && (!sheet || sheet === 'sound'))
        this.setData({ sheet: 'pause', stats: snapshot(this.game), preview: false })
      else if (sheet === 'sound') this.setData({ sheet: '', preview: false })
    },
    onAccessRevoked(status) {
      if (status === 'rechecking') return
      this.game = null
      this.profile = null
      this.key = undefined
      this.setData({ sheet: '', pawsActive: false, profile: restore(), records: [], stats: {} })
    },
    onUnload() {
      this.visible = false
      this.cancelFrames()
      this.clearPreview()
      this.audio.destroy()
      this.painter?.destroy()
      this.unsubscribe()
      wx.offNetworkStatusChange?.(this.network)
      this.canvas = this.painter = this.ctx = this.game = null
    },
    onShareAppMessage() {
      return {
        title: this.data.tpl.sections.intro.title,
        path: withPlacement('/packages/paws/index', this._tplPlacement),
      }
    },
    save() {
      this.setData({ profile: this.profile })
      try {
        if (this.key && storageKey() === this.key) wx.setStorageSync(this.key, this.profile)
      } catch {
        wx.showToast({ title: '存储空间不足，进度仅本次有效', icon: 'none' })
      }
    },
    back() {
      if (this.data.tplReady) {
        if (this.data.sheet === 'chest') return
        if (this.data.sheet) return this.dismiss()
        if (this.data.pawsActive) return this.panel('pause')
      }
      if (getCurrentPages().length > 1) wx.navigateBack()
      else wx.switchTab({ url: '/pages/discover/index' })
    },
    syncSound() {
      const { sheet, scene, pawsActive, preview, pure, audition } = this.data
      const radio = sheet === 'sound'
      const mode = radio
        ? preview
          ? 'preview'
          : 'silent'
        : sheet === 'chest'
          ? 'chest'
          : pawsActive
            ? sheet
              ? 'pause'
              : 'play'
            : this.game?.done
              ? 'silent'
              : 'menu'
      this.audio.sync({ scene: radio ? audition : scene, mode, pure: radio && pure, mix: this.profile.mix })
    },
    clearPreview() {
      clearInterval(this.meter)
      clearTimeout(this.sampleTimer)
      this.meter = null
    },
    progress() {
      const p = this.audio.progress()
      const seconds = p?.time || 0,
        duration = p?.duration || scenes[this.data.audition].duration
      this.setData({
        elapsed: clock(seconds),
        total: clock(Math.round(duration)),
        percent: Math.min(100, (seconds / duration) * 100),
      })
    },
    listen(patch) {
      this.clearPreview()
      const preview = (patch.preview ?? this.data.preview) && this.profile.mix.on
      this.setData({ sample: '', audioError: '', ...patch, preview })
      this.syncSound()
      this.progress()
      if (preview) this.meter = setInterval(() => this.progress(), 400)
    },
    mixChange(e) {
      if (!this.visible || this.data.sheet !== 'sound') return
      const bus = e.currentTarget.dataset.bus
      if (!this.data.buses.includes(bus)) return
      this.profile.mix[bus] = Math.min(100, Math.max(0, Math.round(e.detail.value)))
      this.audio.sync({ mix: this.profile.mix })
      if (e.type === 'change') {
        this.save()
        if (bus === 'fx') this.audio.cue('coin')
      }
    },
    panel(sheet, patch = {}) {
      this.clearInput()
      this.clearPreview()
      if (sheet) this.cancelFrames()
      if (sheet === 'pause') patch.stats = snapshot(this.game)
      if (sheet === 'finish')
        patch.nextLook = outfits.find((o) => !this.profile.owned[o.id]) || null
      if (sheet === 'rules') patch.rule = 0
      if (sheet === 'gear') patch.selection = this.profile.starter
      if (sheet === 'scores')
        patch.records = this.profile.runs.map((r, id) => ({ ...r, id, time: clock(r.time) }))
      if (sheet === 'closet') Object.assign(patch, fitting(this.profile, patch.lookId ?? this.profile.look))
      this.setData({ sheet, preview: false, ...patch })
      if (sheet === 'sound') {
        this.listen({ soundTab: 0, preview: true, pure: false, audition: this.data.scene })
      } else this.syncSound()
      if (!sheet) {
        if (!this.canvas || this.data.canvasError) this.measureCanvas()
        else this.startFrames()
      }
    },
    dismiss() {
      const sheet = this.data.sheet
      if (sheet === 'chest') return
      if (sheet === 'finish') return this.menu()
      if (sheet === 'pause') return this.panel('')
      if (this.game?.done) return this.panel('finish')
      this.panel(this.data.pawsActive ? 'pause' : '')
    },
    cycle(offset) {
      if (this.data.sheet === 'sound')
        return this.listen({ audition: (this.data.audition + offset + 10) % 10, preview: true })
      this.chooseScene((this.data.scene + offset + 10) % 10)
    },
    chooseScene(id) {
      if (!scenes[id]) return
      if (this.data.pawsActive) {
        this.game.origin = (id + 10 - Math.floor((this.game.level - 1) / 10)) % 10
      } else {
        this.profile.scene = id
        this.save()
      }
      this.setData({ scene: id })
      this.paint()
      this.dismiss()
      this.audio.cue('change')
    },
    start() {
      if (!this.visible || !this.data.tplReady || !this.canStartGame()) return
      if (this.data.canvasError || !this.canvas) {
        this.pendingStart = true
        return this.measureCanvas()
      }
      this.pendingStart = false
      this.game = fresh(this.profile.starter)
      this.game.origin = this.profile.scene
      this.game.events.length = 0
      this.carry = 0
      this.hudKey = ''
      this.updateHud()
      this.panel('', {
        pawsActive: true,
        scene: this.profile.scene,
        feedback: '',
        reward: '',
        endScreen: false,
      })
      this.paint()
      this.audio.cue('launch')
    },
    openChest() {
      const g = this.game
      this.panel('chest', {
        picks: offers(g).map((id) => ({ ...gear.find((a) => a.id === id), refresh: !!g.buffs[id] })),
        nextScene: sceneAt(g, g.level + 1),
        feedback: '',
      })
    },
    collect(id) {
      if (this.data.sheet !== 'chest' || !claim(this.game, id)) return
      this.game.events.length = 0
      this.updateHud()
      this.panel('', { reward: gear.find((a) => a.id === id).name + '已就绪，按住任一侧继续' })
      this.audio.cue(id)
    },
    finish() {
      const g = this.game
      if (!this.data.pawsActive || !g?.done) return
      const high = g.level > this.profile.best && this.profile.best > 0
      record(this.profile, g)
      this.save()
      this.panel('finish', { pawsActive: false, stats: snapshot(g), high, endScreen: true })
      this.finishGameSession()
      if (this.visible && this.data.tplReady) this.audio.cue(g.level === 100 ? 'win' : 'lose')
    },
    menu() {
      this.game = null
      this.setData({ pawsActive: false })
      this.finishGameSession()
      if (!this.visible || !this.data.tplReady) return
      this.panel('', { scene: this.profile.scene, feedback: '', endScreen: false })
      this.paint()
    },
    act(e) {
      if (!this.visible || !this.data.tplReady) return
      const { go, id } = e.currentTarget.dataset
      const n = Number(id),
        sheet = this.data.sheet
      if (sheet === 'chest' && go !== 'claim') return
      switch (go) {
        case 'sound':
          return this.panel('sound')
        case 'prev':
        case 'next':
          return this.cycle(go === 'prev' ? -1 : 1)
        case 'place':
          return this.chooseScene(n)
        case 'start':
          return this.start()
        case 'resume':
          return this.panel('')
        case 'menu':
          return this.data.pawsActive ? this.panel('leave') : this.menu()
        case 'leave':
          return this.menu()
        case 'dismiss':
          return this.dismiss()
        case 'claim':
          return this.collect(id)
        case 'rule':
          this.setData({ rule: n })
          break
        case 'item':
          this.setData({ selection: id })
          return this.audio.cue(id)
        case 'pack':
          this.profile.starter = this.data.selection
          this.save()
          return this.start()
        case 'look':
          this.setData(fitting(this.profile, n))
          return this.audio.cue('dress')
        case 'wear':
          if (!dress(this.profile, this.data.lookId)) return
          this.save()
          this.dismiss()
          this.greetAt = this.time
          return this.audio.cue('meow')
        case 'all':
          this.profile.mix.on = !this.profile.mix.on
          this.save()
          return this.listen({ preview: !this.data.soundTab })
        case 'soundTab':
          return this.listen({ soundTab: n, preview: !n })
        case 'play':
          return this.listen({ preview: !this.data.preview })
        case 'pure':
          return this.listen({ pure: !this.data.pure })
        case 'demo':
          if (!this.profile.mix.on || !this.profile.mix.fx)
            return wx.showToast({ title: '请先打开游戏音效', icon: 'none' })
          clearTimeout(this.sampleTimer)
          this.setData({ sample: id, audioError: '' })
          this.audio.cue(id, { demo: true })
          this.sampleTimer = setTimeout(() => this.setData({ sample: '' }), 760)
          return
        case 'pause':
        case 'rules':
        case 'gear':
        case 'atlas':
        case 'closet':
        case 'scores':
          this.panel(go, go === 'closet' && Number.isInteger(n) ? { lookId: n } : {})
          break
        default:
          return
      }
      this.audio.cue('ui')
    },
  }),
)
