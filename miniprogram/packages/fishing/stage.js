const { clamp } = require('./game')
const { paint } = require('./paint')
const { frameData } = require('./sprites')
const { specimen } = require('./catalog')
const { loadAsset, assetUrl } = require('../../utils/online-assets')

// Only optical effects and the moving fish need per-frame drawing.
// Static scenery and the touch targets remain native WXML.
const stage = {
  playingView() {
    return this.visible && this.ready && this.data.tplReady && this.data.tab === 'play' && !this.data.sheet
  },
  measureCanvas() {
    if (!this.playingView()) return
    const version = ++this.measurement
    // 全局查询再绑定页面时，开发者工具可能忽略整次查询，导致抛竿一直无响应。
    const query = this.createSelectorQuery?.() || wx.createSelectorQuery().in(this)
    query
      .select('#lake')
      .fields({ node: true, size: true, rect: true })
      .exec((results) => {
        if (version !== this.measurement || !this.playingView()) return
        const rect = results?.[0]
        if (!rect?.node || !rect.width || !rect.height) {
          this.setData({ canvasError: true })
          return
        }
        const canvas = rect.node
        this.stopFrames()
        this.bounds = rect
        if (this.canvas !== canvas) {
          this.images = {}
          this.requests = {}
        }
        this.canvas = canvas
        require("../../utils/atelier-skins").bindCanvas(this)
        const { pixelRatio } = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const side = Math.round(rect.width * Math.min(3, pixelRatio || 1))
        canvas.width = side
        canvas.height = side
        this.ctx = canvas.getContext('2d')
        const scale = side / 390
        if (this.ctx.setTransform) this.ctx.setTransform(scale, 0, 0, scale, 0, 0)
        else this.ctx.scale(scale, scale)
        if (this.data.canvasError) this.setData({ canvasError: false })
        this.preloadFish()
        this.startFrames()
      })
  },
  preloadFish() {
    if (!this.canvas || !this.visible) return
    const { place, bait } = this.d
    const frame = this.game.frame()
    const ids = this.game.active() ? [frame.catchId] : [0, 1, 2].map((lane) => specimen(place, bait, lane))
    const canvas = this.canvas,
      requests = this.requests
    for (const i of ids) {
      const { key } = frameData(i),
        url = assetUrl(key)
      if (!url || requests[key] === url) continue
      requests[key] = url
      loadAsset(key)
        .then((path) => {
          if (this.canvas !== canvas || requests[key] !== url) return
          if (!path) {
            delete requests[key]
            return
          }
          const image = canvas.createImage()
          image.onload = () => {
            if (this.canvas === canvas && requests[key] === url) this.images[key] = image
          }
          image.onerror = () => {
            if (requests[key] === url) delete requests[key]
          }
          image.src = path
        })
        .catch(() => {
          if (requests[key] === url) delete requests[key]
        })
    }
  },
  stopFrames() {
    this.measurement++
    if (this.frameId != null && this.canvas) this.canvas.cancelAnimationFrame(this.frameId)
    this.frameId = null
  },
  startFrames() {
    if (!this.canvas || !this.playingView() || this.frameId != null) return
    const canvas = this.canvas
    let prior = 0,
      updated = 0
    const render = () => {
      this.frameId = null
      if (!this.playingView() || canvas !== this.canvas) return
      const now = Date.now(),
        elapsed = now - prior
      const rest = this.data.hud.phase === 'rest'
      if (elapsed >= (rest ? (this.d.motion ? 32 : 150) : 15)) {
        this.game.tick(prior ? clamp(elapsed / 1000, 0, 0.06) : 0)
        prior = now
        if (!this.playingView()) return
        paint(this.ctx, this.game.frame(), this.images, require('../../utils/atelier-skins').skin(canvas))
        if (!rest && (now - updated > 46 || this.game.audio().phase !== this.data.hud.phase)) {
          this.updateHud()
          updated = now
        }
      }
      if (this.playingView()) this.frameId = canvas.requestAnimationFrame(render)
    }
    render()
  },
  updateHud() {
    const hud = this.game.hud()
    if (this.contact?.phase === 'rush' && hud.phase !== 'rush') this.contact = null
    if (Object.keys(hud).some((key) => this.data.hud[key] !== hud[key])) {
      this.setData({ hud, fishingActive: this.game.active() })
    }
  },
  cancelInput() {
    this.contact = null
    if (this.game?.hud().phase === 'charge') {
      this.game.release(true)
      this.updateHud()
    }
  },
  startCast(at) {
    if (this.d.basket.length >= 60) {
      this.switchTab('basket')
      this.toast('鱼篓满了，先卖出鱼获吧')
      return false
    }
    if (!this.canStartGame()) return false
    this.game.press(at)
    this.updateHud()
    return true
  },
  releaseCast(cancel) {
    if (!cancel && !this.canStartGame()) cancel = true
    this.game.release(cancel)
    if (!cancel) {
      this.persist()
      this.preloadFish()
    }
    this.updateHud()
  },
  waterPoint(point) {
    const b = this.bounds
    const x = ((point.x ?? point.clientX - b.left) * 390) / b.width
    const y = ((point.y ?? point.clientY - b.top) * 390) / b.height
    return { x: clamp(x, 184, 352), y: clamp(y, 116, x > 277 ? 300 : 318) }
  },
  touchStart(e) {
    if (this.contact || !this.playingView() || !this.canvas || this.data.canvasError) return
    const p = e.touches[0]
    if (!p) return
    const { phase } = this.game.hud(),
      water = e.currentTarget.id === 'lake'
    this.contact = {
      id: p.identifier,
      phase,
      x: p.clientX ?? p.x,
      y: p.clientY ?? p.y,
      water,
      dir: Number(e.currentTarget.dataset.dir || 0),
    }
    if (phase === 'rest') {
      if (!this.startCast(water ? this.waterPoint(p) : null)) this.contact = null
    } else if (phase !== 'rush') {
      // A reel tap can replace the button with the two pull controls before touchend.
      this.contact = null
      this.game.press()
      this.updateHud()
    }
  },
  touchMove(e) {
    const start = this.contact
    if (!start || !this.playingView()) return
    const p = e.touches.find((t) => t.identifier === start.id)
    if (!p) return
    if (start.phase === 'rest' && start.water) this.game.move(this.waterPoint(p))
    if (start.phase === 'rush') {
      const dx = (p.clientX ?? p.x) - start.x,
        dy = (p.clientY ?? p.y) - start.y
      if (Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 0.72) {
        this.contact = null
        this.game.counterPull(Math.sign(dx))
        this.updateHud()
      }
    }
  },
  touchEnd(e) {
    const start = this.contact
    if (!start || !this.playingView()) return
    const p = e.changedTouches.find((t) => t.identifier === start.id)
    if (!p) return
    this.contact = null
    if (start.phase === 'rest') this.releaseCast(false)
    else if (start.phase === 'rush') {
      const dx = (p.clientX ?? p.x) - start.x
      const choice = Math.abs(dx) > 20 ? Math.sign(dx) : start.dir
      if (choice) this.game.counterPull(choice)
      this.updateHud()
    }
  },
}
module.exports = { stage }
