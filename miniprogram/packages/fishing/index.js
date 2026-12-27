const { withTemplate } = require('../../utils/template-host')
const { separateCanvas } = require('../../utils/canvas-layer')
const { withPlacement } = require('../../utils/template-share')
const { getAccessToken, getStoredUser } = require('../../utils/auth')
const { subscribeAssets } = require('../../utils/online-assets')
const { restore, lakes, rare, slots, library, fittingBait } = require('./catalog')
const { icons } = require('./sprites')
const { stage } = require('./stage')
const { createGame } = require('./game')
const { createFishingAudio } = require('./audio')
const screens = require('./screens')

const tabs = ['places', 'play', 'kit', 'basket', 'book']
function storageKey() {
  try {
    if (!getAccessToken()) return 'fishing.v1.guest'
    const id = getStoredUser()?.id
    return id ? 'fishing.v1.user:' + id : ''
  } catch {
    return ''
  }
}
function savedData(key) {
  try {
    return restore(key && wx.getStorageSync(key))
  } catch {
    return restore()
  }
}

Page(
  withTemplate('game.fishing', {
    ...stage,
    data: {
      separateCanvas: separateCanvas(wx),
      tab: 'play',
      tabs,
      icons,
      rare,
      sounds: screens.sounds,
      spots: screens.spots,
      sheet: '',
      hud: { phase: 'rest' },
      fishingActive: false,
      canvasError: false,
      sample: '',
      mix: [54, 38, 72],
      playing: true,
    },
    onLoad() {
      this.measurement = 0
      this.audio = createFishingAudio({
        onError: (msg) => {
          if (this.visible && this.data.tab === 'radio') this.toast(msg)
        },
      })
      this.unsubscribe = subscribeAssets(() => {
        if (this.playingView()) this.preloadFish()
      })
    },
    onShow() {
      this.visible = true
      wx.setNavigationBarTitle?.({ title: this.data.tpl.sections.intro.title })
      const key = storageKey()
      if (key !== this.key) {
        this.key = key
        this.d = savedData(key)
        this.viewed = this.room = this.d.place
        this.memory = this.d.mix.map((v, i) => v || [54, 38, 72][i])
        this.game = createGame(this.d, {
          sound: (state) => this.audio.sync(state),
          cue: (kind, state) => {
            this.audio.sync(state)
            this.audio.fx(kind)
          },
          finish: (event) => this.complete(event),
        })
        this.setData({
          sheet: '',
          tab: 'play',
          fishingActive: false,
          hud: this.game.hud(),
          result: null,
          record: null,
          creel: null,
          album: [],
          visit: null,
        })
      }
      this.renderView({ sample: '' })
      this.audio.show()
    },
    onReady() {
      this.ready = true
      this.measureCanvas()
    },
    onResize() {
      this.measureCanvas()
    },
    onHide() {
      this.visible = false
      this.stopFrames()
      this.cancelInput()
      this.audio.hide()
      this.clearSamples()
    },
    onAccessRevoked(status) {
      if (status === 'rechecking') return
      this.key = null
    },
    onUnload() {
      this.unsubscribe?.()
      this.audio.destroy()
      this.canvas = this.ctx = this.images = this.requests = this.bounds = null
    },
    onShareAppMessage() {
      return {
        title: this.data.tpl.sections.intro.title,
        path: withPlacement('/packages/fishing/index', this._tplPlacement),
      }
    },
    toast(title) {
      wx.showToast({ title, icon: 'none' })
    },
    persist() {
      if (!this.key || storageKey() !== this.key) return
      try {
        wx.setStorageSync(this.key, this.d)
      } catch {
        this.toast('本机存储不足，进度暂未保存')
      }
    },
    syncAudio() {
      const { sheet, tab, visit } = this.data,
        radio = tab === 'radio'
      this.audio.sync({
        ...this.game.audio(),
        place: radio ? this.room : sheet === 'visit' ? visit.i : this.d.place,
        playing: this.d.playing,
        mix: this.d.mix,
        panel: !!sheet || (!radio && tab !== 'play'),
        listening: radio,
      })
    },
    renderView(patch = {}) {
      const d = this.d,
        tab = patch.tab || this.data.tab
      const data = {
        ...screens.summary(d),
        ...patch,
        hud: this.game.hud(),
        fishingActive: this.game.active(),
        playing: d.playing,
      }
      if (tab === 'kit') Object.assign(data, screens.kit(d))
      if (tab === 'places') data.places = screens.places(d)
      if (tab === 'basket') data.creel = screens.basket(d)
      if (tab === 'book') {
        data.viewed = this.viewed
        data.album = screens.book(d, this.viewed)
      }
      if (tab === 'radio') Object.assign(data, screens.radio(d, this.room))
      this.setData(data, () => {
        if (this.playingView()) this.measureCanvas()
      })
      this.syncAudio()
    },
    switchTab(tab) {
      if (!this.visible || !this.data.tplReady) return
      this.cancelInput()
      this.stopFrames()
      this.clearSamples()
      if (tab === 'radio') {
        if (this.data.tab !== 'radio') this.returnTab = this.data.tab
        this.room = this.d.place
      } else if (tab === 'book' && this.data.tab !== 'book') this.viewed = this.d.place
      this.renderView({ tab, sheet: '', sample: '' })
    },
    openSheet(sheet, patch = {}) {
      this.cancelInput()
      this.stopFrames()
      this.setData({ sheet, ...patch })
      this.syncAudio()
    },
    dismiss() {
      this.setData({ sheet: '' }, () => {
        if (this.playingView()) this.measureCanvas()
      })
      this.syncAudio()
    },
    noop() {},
    complete(event) {
      this.contact = null
      this.persist()
      this.setData({ fishingActive: false })
      this.finishGameSession()
      if (!this.data.tplReady || !this.visible) return
      this.stopFrames()
      this.renderView({ sheet: 'result', result: screens.catchResult(event) })
      if (event.kind === 'reward') this.audio.fx(event.fresh || event.best ? 'new' : 'got')
    },
    showFish(i, pref = this.d.bait) {
      this.openSheet('detail', { record: screens.detail(this.d, i, pref) })
    },
    flip(delta) {
      if (this.data.sheet === 'detail') {
        const { spot, i } = this.data.record,
          list = library[spot]
        this.showFish(list[(list.indexOf(i) + delta + list.length) % list.length])
      } else if (this.data.tab === 'book' && !this.data.sheet) {
        this.viewed = (this.viewed + delta + lakes.length) % lakes.length
        this.renderView()
      }
    },
    swipeStart(e) {
      this.swipe = e.touches[0]
    },
    swipeEnd(e) {
      if (!this.swipe) return
      const { clientX, clientY } = e.changedTouches[0],
        dx = clientX - this.swipe.clientX
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(clientY - this.swipe.clientY) * 1.55)
        this.flip(dx < 0 ? 1 : -1)
      this.swipe = null
    },
    aimFor(i, bait) {
      const s = slots[i]
      if (!s) return
      if (this.game.active()) {
        this.game.reset()
        this.setData({ fishingActive: false })
        this.finishGameSession()
        if (!this.visible || !this.data.tplReady) return
      }
      this.d.place = this.viewed = s.spot
      this.d.bait = fittingBait(i, bait)
      this.d.lane = s.lane
      this.game.reset()
      this.persist()
      this.switchTab('play')
    },
    act(e) {
      if (!this.visible || !this.data.tplReady) return
      const { go, id } = e.currentTarget.dataset,
        i = Number(id),
        d = this.d
      if (tabs.includes(go) || go === 'radio') {
        this.switchTab(go)
        return
      }
      if (['settings', 'rules', 'wallet', 'lakePicker'].includes(go)) {
        this.openSheet(go)
        return
      }
      switch (go) {
        case 'visit':
          this.openSheet('visit', { visit: screens.visit(d, i, 0) })
          break
        case 'pick':
          this.openSheet('visit', { visit: screens.visit(d, this.data.visit.i, i) })
          break
        case 'region':
          this.viewed = i
          this.renderView({ tab: 'book', sheet: '' })
          break
        case 'detail':
          this.showFish(i)
          break
        case 'baitChoice':
          this.showFish(this.data.record.i, i)
          break
        case 'flip':
          this.flip(i)
          break
        case 'target':
          this.aimFor(i, this.data.sheet === 'detail' ? this.data.record.chosen : d.bait)
          break
        case 'rod':
        case 'bait':
        case 'lane':
        case 'place':
          if (go === 'place' && this.game.active()) return
          d[go] = i
          if (go === 'place') this.viewed = i
          if (!this.game.active()) this.game.reset()
          this.persist()
          this.renderView({ sheet: '' })
          this.audio.fx('gear')
          break
        case 'auto':
        case 'motion':
          d[go] = !d[go]
          this.persist()
          this.renderView()
          break
        case 'again':
          this.dismiss()
          if (this.startCast(null)) this.releaseCast(false)
          break
        case 'sell': {
          const value = screens.basket(d).total
          if (!value) return
          d.coins += value
          d.basket = []
          this.persist()
          this.renderView()
          this.audio.fx('sell')
          this.toast('卖出鱼获，获得 ' + value + ' 鱼币')
          break
        }
        case 'back':
          this.switchTab(this.returnTab || 'play')
          break
        case 'room':
          this.room = i
          d.playing = true
          if (!this.game.active()) {
            d.place = this.viewed = i
            this.game.reset()
          }
          this.clearSamples()
          this.persist()
          this.renderView({ sample: '' })
          this.audio.refresh()
          break
        case 'power':
          d.playing = !d.playing
          this.clearSamples()
          this.persist()
          this.renderView({ sample: '' })
          break
        case 'mute':
          this.setLevel(i, d.mix[i] ? 0 : this.memory[i], true)
          break
        case 'sample':
          this.listen(id)
          break
      }
    },
    setLevel(i, v, save) {
      if (!this.visible || this.data.tab !== 'radio') return
      this.d.mix[i] = v
      if (v) {
        this.memory[i] = v
        if (i < 2) this.d.playing = true
      }
      this.setData({ mix: this.d.mix.slice(), playing: this.d.playing })
      this.syncAudio()
      if (save) this.persist()
    },
    volume(e) {
      const i = Number(e.currentTarget.dataset.id),
        done = e.type === 'change'
      this.setLevel(i, e.detail.value, done)
      if (done && i === 2 && e.detail.value) this.listen('bite')
    },
    clearSamples() {
      clearTimeout(this.sampleTimer)
      this.audio.stopPreview()
    },
    listen(key) {
      if (!this.d.mix[2]) {
        this.toast('游戏音效已静音')
        return
      }
      this.clearSamples()
      this.setData({ sample: key })
      this.audio.preview(key)
      this.sampleTimer = setTimeout(() => {
        if (this.visible) this.setData({ sample: '' })
      }, { cast: 1350, bite: 1100, reel: 1150, land: 1940 }[key])
    },
  })
)
