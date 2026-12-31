const { createPainter } = require('./paint')
const { revealControls } = require('../../utils/canvas-layer')
const { tick, step, sceneAt } = require('./engine')
const { scenes, gear } = require('./catalog')

function layout(hasNotice) {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  const button = wx.getMenuButtonBoundingClientRect?.()
  const top = button?.top || (info.statusBarHeight || 0) + 6,
    bar = button?.height || 32
  const inset = Math.max(
    0,
    (info.screenHeight || info.windowHeight) - (info.safeArea?.bottom || info.windowHeight),
  )
  // 仅在全宽且高度差吻合上一页的原生导航栏时恢复全屏高度，分屏仍用窗口高度。
  const staleHeight =
    (!info.screenWidth || info.screenWidth === info.windowWidth) &&
    info.safeArea?.bottom > info.windowHeight &&
    Math.abs(info.screenHeight - info.windowHeight - info.statusBarHeight - 44) <= 1
  const height = staleHeight ? info.screenHeight : info.windowHeight
  const h = height - top - bar - 8 - inset - (hasNotice ? 32 : 0)
  const width = Math.min(info.windowWidth, Math.max(260, Math.round(h / 1.62)), 520)
  return {
    top,
    bar,
    width,
    height: Math.min(h, Math.round((width * 458) / 240)),
    inset,
    dpr: Math.min(3, info.pixelRatio || 1),
  }
}

function hud(g) {
  const active = gear
    .filter((a) => g.buffs[a.id] > 0)
    .map((a) => ({
      icon: a.icon,
      id: a.id,
      alt: a.name[0],
      seconds: ['wing', 'shield'].includes(a.id) ? '' : Math.ceil(g.buffs[a.id]),
    }))
  return {
    hp: g.hp,
    level: g.level,
    coins: g.coins,
    waiting: g.waiting,
    combo: g.combo,
    chain: g.combo % 5 || (g.combo ? 5 : 0),
    active,
  }
}

const stage = {
  resize() {
    this.cancelFrames()
    const hasNotice = this.data.tpl.layout.some((r) => r.type === 'notice')
    this.setData({ hasNotice, box: layout(hasNotice) }, () => this.measureCanvas())
  },
  measureCanvas() {
    if (!this.visible || !this.ready || !this.data.tplReady) return
    const ticket = ++this.measurement
    wx.createSelectorQuery()
      .in(this)
      .select('#paws')
      .fields({ node: true, size: true, rect: true })
      .exec((results) => {
        if (ticket !== this.measurement || !this.visible || !this.data.tplReady) return
        const rect = results?.[0]
        if (!rect?.node || !rect.width || !rect.height) {
          this.setData({ canvasError: true })
          return
        }
        this.cancelFrames()
        this.controlMask = null
        const canvas = rect.node
        this.bounds = rect
        if (this.canvas !== canvas) {
          this.painter?.destroy()
          this.canvas = canvas
          require("../../utils/atelier-skins").bindCanvas(this)
          this.painter = createPainter(canvas, {
            invalidate: () => {
              if (this.visible && this.data.tplReady && this.data.sheet && canvas === this.canvas)
                this.paint()
            },
            onError: () => {
              if (this.visible && !this.data.artError) this.setData({ artError: true })
            },
          })
        }
        canvas.width = Math.round(rect.width * this.data.box.dpr)
        canvas.height = Math.round(rect.height * this.data.box.dpr)
        this.ctx = canvas.getContext('2d')
        const x = canvas.width / 240,
          y = canvas.height / 458
        if (this.ctx.setTransform) this.ctx.setTransform(x, 0, 0, y, 0, 0)
        else this.ctx.scale(x, y)
        this.setData({ canvasError: false })
        if (this.pendingStart) {
          this.pendingStart = false
          this.start()
        }
        this.paint()
        this.startFrames()
      })
  },
  reloadArt() {
    if (!this.visible || !this.data.tplReady) return
    if (this.data.artError) this.setData({ artError: false })
    this.painter?.refresh()
  },
  cancelFrames() {
    this.measurement++
    if (this.frame != null) this.canvas.cancelAnimationFrame(this.frame)
    this.frame = null
    this.carry = 0
  },
  running() {
    return this.visible && this.data.tplReady && !this.data.sheet && this.canvas && !this.data.canvasError
  },
  startFrames() {
    if (!this.running() || this.frame != null) return
    let last = 0
    const canvas = this.canvas
    const frame = () => {
      this.frame = null
      if (!this.running() || canvas !== this.canvas) return
      const now = Date.now()
      if (now < last) last = 0
      if (now - last >= (this.game ? 14 : 39)) {
        const dt = last ? Math.min(0.07, (now - last) / 1000) : 0
        last = now
        this.time += dt
        if (this.game && !this.game.waiting) this.advance(dt)
        if (!this.visible || !this.data.tplReady) return
        this.paint()
      }
      if (this.running()) this.frame = canvas.requestAnimationFrame(frame)
    }
    this.frame = canvas.requestAnimationFrame(frame)
  },
  paint() {
    if (!this.painter || !this.ctx) return
    this.painter.draw(this.ctx, {
      scene: this.data.scene,
      look: this.profile.look,
      time: this.time,
      game: this.game,
      dir: this.dir,
      greet: this.time - this.greetAt,
    })
    if (this.data.separateCanvas && !this.data.sheet) {
      const { pawsActive, hud, feedback, artError } = this.data
      revealControls(this, '#paws', '.browse,.account,.start,.dock,.hud,.controls,.tip,.buff,.art-retry',
        [pawsActive, hud.waiting, hud.active?.length, feedback, artError])
    }
  },
  advance(dt) {
    const g = this.game
    this.carry += dt
    while (this.carry >= step && !g.chest && !g.done) {
      tick(g, this.dir || (g.t < g.nudgeUntil ? g.nudge : 0), step)
      this.carry -= step
    }
    const events = g.events.splice(0)
    const scene = sceneAt(g)
    if (scene !== this.data.scene) {
      this.setData({ scene })
      this.syncSound()
      this.audio.cue('change')
      this.feedback(scenes[scene].name)
    }
    if (events.length) {
      this.audio.dispatch(g, events)
      const messages = {
        hurt: '爱心 −',
        blocked: '护盾抵挡',
        saved: '翅膀救回',
        combo: '连击奖励 +3',
        heal: '爱心 +1',
        perfect: '正中 +1',
      }
      const reward =
        events.find((e) => ['hurt', 'blocked', 'saved', 'combo', 'heal'].includes(e.type)) ||
        events.find((e) => e.type === 'loot' || e.type === 'perfect')
      if (reward) {
        const text =
          reward.type === 'loot' ? gear.find((a) => a.id === reward.value).effect : messages[reward.type]
        this.feedback(text + (reward.type === 'hurt' ? reward.value : ''))
      }
    }
    if (this.data.feedback && g.t >= this.feedbackEnd) this.setData({ feedback: '' })
    this.updateHud()
    if (g.done) this.finish()
    else if (g.chest) this.openChest()
  },
  feedback(text) {
    this.feedbackEnd = this.game.t + 0.86
    this.setData({ feedback: text })
  },
  updateHud() {
    const g = this.game
    // Compare just the numbers visible on screen. Never send the level plan over setData.
    const id = [
      g.level,
      g.coins,
      g.hp,
      g.waiting,
      g.combo,
      ...gear.map((a) => Math.ceil(g.buffs[a.id])),
    ].join('/')
    if (this.hudKey === id) return
    this.hudKey = id
    this.setData({ hud: hud(g) })
  },
  steer(touch) {
    if (!this.running() || !this.data.pawsActive || !touch || !this.bounds) return
    const g = this.game,
      b = this.bounds
    const dir = touch.clientX < b.left + b.width / 2 ? -1 : 1
    if (g.waiting) {
      g.waiting = false
      this.updateHud()
    }
    if (dir === this.dir) return
    this.dir = g.nudge = dir
    g.nudgeUntil = g.t + 0.085
    this.setData({ dir })
  },
  press(e) {
    const p = e.changedTouches?.[0] || e.touches[0]
    if (!p) return
    this.touch = p.identifier
    this.steer(p)
  },
  move(e) {
    this.steer(e.touches.find((t) => t.identifier === this.touch))
  },
  release(e) {
    const p = e.touches.find((t) => t.identifier === this.touch) || e.touches[0]
    if (p) {
      this.touch = p.identifier
      this.steer(p)
    } else this.clearInput(true)
  },
  clearInput(keepTap = false) {
    this.touch = null
    if (!this.dir && keepTap === true) return
    this.dir = 0
    if (keepTap !== true && this.game) this.game.nudgeUntil = 0
    if (this.data.dir) this.setData({ dir: 0 })
  },
  swipeStart(e) {
    this.swipe = e.touches[0]
  },
  swipeEnd(e) {
    const p = e.changedTouches[0],
      from = this.swipe
    this.swipe = null
    if (!this.running() || !from || !p || this.game) return
    const dx = p.clientX - from.clientX
    if (Math.abs(dx) > 40) this.cycle(dx < 0 ? 1 : -1)
    else if (Math.abs(p.clientY - from.clientY) < 16 && Math.abs(dx) < 16) {
      this.greetAt = this.time
      this.audio.cue('meow')
    }
  },
}
module.exports = { stage, layout, hud }
