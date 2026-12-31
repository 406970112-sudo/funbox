const { withTemplate } = require('../../utils/template-host')
const { withPlacement } = require('../../utils/template-share')
const { getAccessToken, getStoredUser } = require('../../utils/auth')
const { returnToTab } = require('../../utils/tab-navigation')
const { reduceMotionEnabled } = require('../../utils/ui-motion')
const { createEngine } = require('./engine')
const { createAudio } = require('./audio')
const { createPainter, drawPanda, drawBug, drawClock, drawPrize } = require('./paint')
const { layout, drawControls } = require('./controls')
const { separateCanvas, revealControls } = require('../../utils/canvas-layer')

const settingsKey = 'panda.sound.v1'
function bestKey() {
  try {
    if (!getAccessToken()) return 'panda.best.v1.guest'
    const id = getStoredUser()?.id
    if (id) return 'panda.best.v1.user:' + id
  } catch {}
  return ''
}
function read(key) {
  try {
    if (key) return wx.getStorageSync(key)
  } catch {}
}
function store(key, value) {
  try {
    if (key) wx.setStorageSync(key, value)
  } catch {
    /* 存储空间不足时仍可以完成本局。 */
  }
}
function measure() {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  let capsule
  try {
    capsule = wx.getMenuButtonBoundingClientRect?.()
  } catch {}
  return layout(info, capsule)
}
const miniatures = {
  prize: [30, drawPrize],
  mascot: [46, (c, done) => drawPanda(c, 38, 23, -1, 1, done ? 'jump' : 'idle')],
  bug: [24, (c) => drawBug(c, 12, 12, 1, 1)],
  alarm: [24, (c) => drawClock(c, 12, 12, 0.5)],
}

Page(
  withTemplate('game.panda', {
    data: {
      separateCanvas: separateCanvas(wx),
      pandaActive: false,
      loaded: false,
      canvasError: false,
      sheet: '',
      previous: '',
      music: true,
      effects: true,
      best: 0,
      score: 0,
      life: 3,
      seconds: 60,
      bounces: 0,
      combo: 0,
      started: false,
      landed: false,
      hit: false,
      fired: false,
    },
    onLoad() {
      this.generation = 0
      this.audio = createAudio(wx)
      const saved = read(settingsKey)
      const options = { music: saved?.music !== false, effects: saved?.effects !== false }
      const quiet = reduceMotionEnabled()
      this.setData({ ...options, quiet })
      this.audio.setOptions(options)
      this.engine = createEngine({ audio: this.audio, reducedMotion: quiet })
    },
    onShow() {
      this.visible = true
      const key = bestKey()
      if (this.key !== key) {
        this.key = key
        const best = read(key)
        this.engine.fresh()
        this.setData({
          sheet: '',
          previous: '',
          pandaActive: false,
          best: Number.isSafeInteger(best) && best > 0 ? best : 0,
        })
        this.syncHud()
      }
      if (this.ready) this.mount()
    },
    onReady() {
      this.ready = true
      this.mount()
    },
    onResize() {
      if (this.ready && this.visible) {
        this.engine.clearHeld()
        this.mount()
      }
    },
    onHide() {
      this.visible = false
      this.saveRecord()
      this.engine.clearHeld()
      if (this.engine.mode === 'play' && !this.data.sheet) this.setData({ sheet: 'pause', previous: '' })
      this.unmount()
      this.audio.pause()
    },
    onUnload() {
      this.unmount()
      this.audio.destroy()
    },
    saveRecord() {
      const score = this.engine.game.score
      if (score > this.data.best) {
        this.setData({ best: score })
        store(this.key, score)
      }
    },
    mount() {
      this.unmount()
      const generation = this.generation
      const geo = measure()
      this.setData({ geo, loaded: false, canvasError: false }, () => {
        if (!this.visible || generation !== this.generation) return
        wx.createSelectorQuery()
          .in(this)
          .select('#forest')
          .fields({ node: true, size: true })
          .exec(([view]) => {
            if (!this.visible || generation !== this.generation) return
            const canvas = view?.node
            try {
              if (!canvas) throw Error('画布未就绪')
              canvas.width = Math.round(geo.width * geo.ratio)
              canvas.height = Math.round(geo.height * geo.ratio)
              this.canvas = canvas
              require("../../utils/atelier-skins").bindCanvas(this)
              this.painter = createPainter(canvas, this.engine, {
                native: wx,
                title: this.data.tpl.sections.intro.title,
              })
              this.paint()
            } catch {
              this.canvasFailed()
              return
            }
            this.setData({ loaded: true }, () => this.drawIcons())
            if (!this.data.sheet || this.engine.mode !== 'play') this.audio.start()
            this.schedule()
          })
      })
    },
    unmount() {
      this.generation++
      this.stopFrame()
      this.painter?.destroy()
      this.painter = null
      this.controlMask = null
      this.canvas = null
    },
    canvasFailed() {
      this.unmount()
      this.audio.pause()
      this.engine.clearHeld()
      this.setData({ loaded: false, canvasError: true })
    },
    drawIcons() {
      if (!this.visible || !this.canvas) return
      const generation = this.generation
      wx.createSelectorQuery()
        .in(this)
        .selectAll('.art')
        .fields({ node: true, id: true })
        .exec(([icons]) => {
          if (generation !== this.generation) return
          for (const { id, node } of icons || []) {
            if (!node || !miniatures[id]) continue
            const [size, draw] = miniatures[id]
            node.width = node.height = size * 3
            const c = node.getContext('2d')
            if (!c) continue
            c.scale(3, 3)
            draw(c, this.engine.mode === 'done')
          }
        })
    },
    paint() {
      this.painter.paint()
      if (this.data.separateCanvas && this.data.loaded && !this.data.sheet) {
        revealControls(this, '#forest', '.round,.nav-title,.dock,.hud,.attack,.combo,.bulletins',
          [this.data.pandaActive, this.data.combo])
      }
      if (this.engine.mode !== 'ready') drawControls(this.canvas, this.data.geo, this.engine)
    },
    stopFrame() {
      if (this.frameId != null) {
        if (this.fallback) clearTimeout(this.frameId)
        else this.canvas?.cancelAnimationFrame?.(this.frameId)
      }
      this.frameId = null
      this.last = null
    },
    schedule() {
      if (!this.visible || !this.canvas || this.data.sheet || this.frameId != null) return
      const generation = this.generation
      const run = () => {
        if (!this.visible || generation !== this.generation || this.data.sheet) return
        this.frameId = null
        const now = Date.now()
        const engine = this.engine
        const delta = now - (this.last ?? now)
        if (
          this.last == null ||
          engine.started ||
          (engine.mode === 'play' && engine.intro < 1) ||
          delta >= 31
        ) {
          this.last = now
          engine.advance(delta / 1000)
          try {
            this.paint()
          } catch {
            this.canvasFailed()
            return
          }
          if (engine.mode !== 'ready') this.syncHud()
          if (engine.mode === 'done') {
            this.saveRecord()
            this.openSheet(engine.game.reason)
            return
          }
        }
        this.schedule()
      }
      this.fallback = !this.canvas.requestAnimationFrame
      this.frameId = this.fallback ? setTimeout(run, 16) : this.canvas.requestAnimationFrame(run)
    },
    syncHud() {
      const e = this.engine,
        g = e.game
      const values = {
        seconds: Math.ceil(g.time),
        life: g.life,
        score: g.score,
        bounces: g.bounces,
        started: e.started,
        combo: g.chain > 1 && g.age < g.expire - 1.75 ? g.chain : 0,
        landed: e.impact > 0,
        hit: e.pressed.includes('hit'),
        fired: g.age - g.fired < 0.25,
      }
      const patch = {}
      for (const key of Object.keys(values)) if (this.data[key] !== values[key]) patch[key] = values[key]
      if (Object.keys(patch).length) this.setData(patch)
    },
    start() {
      if (!this.visible || !this.canvas || !this.canStartGame()) return
      this.saveRecord()
      this.audio.start()
      this.engine.start()
      this.syncHud()
      this.setData({ sheet: '', previous: '', pandaActive: true })
      this.schedule()
    },
    home() {
      this.saveRecord()
      this.engine.fresh()
      this.syncHud()
      this.setData({ sheet: '', previous: '', pandaActive: false }, () => this.drawIcons())
      this.finishGameSession()
      if (!this.visible || !this.data.tplReady) return
      this.audio.resume()
      this.schedule()
    },
    back() {
      if (this.engine.mode === 'play') {
        if (!this.engine.started) return this.home()
        return this.openSheet('quit')
      }
      if (this.engine.mode === 'done') return this.home()
      this.leave()
    },
    leave() {
      const fallback = () => returnToTab('/pages/discover/index')
      if (getCurrentPages().length > 1) wx.navigateBack({ fail: fallback })
      else fallback()
    },
    openSheet(which) {
      this.stopFrame()
      this.engine.clearHeld()
      if (this.engine.mode === 'play') this.audio.pause()
      this.setData({ sheet: which, previous: this.data.sheet }, () => this.drawIcons())
    },
    showPanel(event) {
      this.openSheet(event.currentTarget.dataset.panel)
    },
    closePanel() {
      const { sheet, previous } = this.data
      if (sheet === 'time' || sheet === 'loss') return
      const next = sheet === 'quit' ? '' : previous
      this.setData({ sheet: next, previous: '' }, () => this.drawIcons())
      if (!next && this.visible) {
        if (this.engine.mode === 'play') this.audio.resume()
        this.schedule()
      }
    },
    soundChange(event) {
      const key = event.currentTarget.dataset.option
      const value = !!event.detail.value
      this.setData({ [key]: value })
      const options = { music: this.data.music, effects: this.data.effects }
      store(settingsKey, options)
      this.audio.setOptions(options)
      if (key === 'effects' && value) this.audio.play('on')
    },
    touch(event) {
      if (!this.visible || !this.canvas || this.data.sheet || this.engine.mode !== 'play') return
      const type = event.type.slice(5)
      const area = event.currentTarget.dataset.area,
        geo = this.data.geo
      for (const t of event.changedTouches || []) {
        const id = t.identifier,
          x = t.clientX ?? t.pageX,
          y = t.clientY ?? t.pageY
        if (area === 'field') this.engine.field(type, id, x - geo.left, y - geo.top, geo.height)
        else if (type === 'end' || type === 'cancel') this.engine.release(id)
        else if (area === 'hit') {
          if (type === 'start') this.engine.press('hit', id)
        } else {
          const initial = type === 'start'
          this.engine.pad(
            id,
            (x - geo.padX) / (185 * geo.zoom) - 0.5,
            (y - geo.padY) / (96 * geo.zoom) - 0.5,
            initial,
            initial ? event.target?.dataset?.key : '',
          )
        }
      }
      this.syncHud()
    },
    greet() {
      this.engine.greet()
    },
    noop() {},
    onShareAppMessage() {
      return {
        title: this.data.tpl.sections.intro.title,
        path: withPlacement('/packages/panda/index', this._tplPlacement),
      }
    },
  }),
)
