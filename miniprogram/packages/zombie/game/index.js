const { withTemplate } = require('../../../utils/template-host')
const { getStoredUser } = require('../../../utils/auth')
const { loadAsset } = require('../../../utils/online-assets')
const { images } = require('../media-manifest')
const { loadMedia, Mixer } = require('../media')
const { prepareSprites } = require('../engine/index')
const { Display } = require('../ui/index')
const { Expedition, runConfig, fixedStep } = require('../expedition')
const { profile, lobby, editor, fields, manual, number } = require('../loadout')
const { idle, partyMethods } = require('./party')

function storageKey() {
  return 'zombieKit.v1.' + ((getStoredUser() || {}).id || 'guest')
}
function eventIndex(e, key = 'i') {
  return Number(e.currentTarget.dataset[key])
}
function measure() {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  const { windowWidth: w, windowHeight: h, screenHeight, safeArea } = info
  const bottom = safeArea ? Math.max(0, screenHeight - safeArea.bottom) : 0
  const width = Math.floor(Math.min(w, (h - bottom) / 1.82))
  return { w: width, h: Math.floor(Math.min(width * 2, h - bottom)), bottom }
}

Page(
  withTemplate('game.zombie', {
    ...partyMethods,
    data: {
      ...idle,
      scene: 'lobby',
      sheet: '',
      box: { w: 360, h: 720, bottom: 0 },
      loading: 0,
      loaded: false,
      error: '',
      image: {},
      seats: [],
      links: []
    },
    onLoad(options) {
      this.mixer = new Mixer()
      this.pendingInvite = options.invite
      this.generation = 0
      this.paths = {}
      this.role = null
    },
    onShow() {
      this.visible = true
      const key = storageKey()
      if (key !== this.key) {
        if (this.key) this.leaveRoom()
        this.key = key
        this.pref = profile(wx.getStorageSync(key) || {})
        this.refreshLobby()
      }
      this.configureAudio()
      if (this.ready) this.measureCanvas()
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
      this.selectComponent?.('#roomTalk')?.suspendTalk?.()
      this.stopFrames()
      this.configureAudio()
      if (this.display) this.display.cancel()
      if (this.room) {
        if (this.link) this.link.presence(false)
        if (this._tplDisposed) this.room.leave()
        else {
          this.suspended = true
          this.room.suspend()
        }
      } else if (this.run) {
        this.run.halt()
        if (this.run.screen === 'field' && !this.run.config.lab && !this.run.config.trialDuo)
          this.run.command('pause')
      }
    },
    onUnload() {
      if (this.room) this.room.leave()
      this.releaseCanvas()
      this.mixer.dispose()
    },
    measureCanvas() {
      if (!this.visible || !this.ready) return
      const box = measure()
      this.setData({ box }, () => {
        if (!this.visible) return
        this.selectComponent?.('#roomTalk')?.pageResized?.()
        wx.createSelectorQuery()
          .in(this)
          .select('#street')
          .fields({ node: true, size: true, rect: true })
          .exec(([rect]) => {
            if (!this.visible) return
            if (!rect || !rect.node || !rect.width || !rect.height) {
              this.setData({ error: '无法打开画布，请更新微信后重试', loaded: false })
              return
            }
            this.bounds = rect
            if (this.art && this.data.error) this.setData({ loaded: true, error: '' })
            if (rect.node !== this.canvas) {
              // A blocked template removes the canvas node. Never keep a battle
              // tied to a detached native 2D context.
              if (this.canvas) {
                this.leaveRoom()
                this.releaseCanvas()
              }
              this.canvas = rect.node
              require("../../../utils/atelier-skins").bindCanvas(this)
              this.retryMedia()
            } else if (this.room && this.suspended) {
              this.resumeRoom()
            }
            this.enterIfReady()
          })
      })
    },
    releaseCanvas() {
      this.generation++
      this.stopGame()
      if (this.display) this.display.dispose()
      if (this.art) this.art.dispose()
      this.art = this.display = this.canvas = null
      this.paths = {}
    },
    async retryMedia() {
      if (!this.visible || this.run) return
      if (this.art) return this.measureCanvas()
      if (!this.canvas) return this.measureCanvas()
      const gen = ++this.generation
      const alive = () => this.generation === gen
      this.setData({ error: '', loading: 0, loaded: false })
      try {
        const data = await loadMedia(
          this.canvas,
          (done, total, paths) => {
            this.paths = paths
            this.setData({ loading: Math.round((done / total) * 100) })
            if (done <= 3) this.refreshLobby()
          },
          alive
        )
        if (!alive() || !data) return
        this.paths = data.paths
        this.art = prepareSprites(data.sprites)
        this.display = new Display(this.canvas, this.art)
        this.refreshLobby()
        if (this.data.sheet === 'loadout') this.updateDraft()
        if (this.data.sheet === 'book') this.openBook(this.data.book)
        this.setData({ loaded: true })
        loadAsset(images.share)
        this.enterIfReady()
      } catch (err) {
        if (!alive()) return
        this.generation++
        if (this.art) this.art.dispose()
        this.art = null
        this.setData({ error: err.message || '资源准备失败，请重试', loaded: false, sheet: '' })
      }
    },
    enterIfReady() {
      if (!this.art || !this.visible) return
      if (this.pendingInvite) {
        const invite = this.pendingInvite
        this.pendingInvite = ''
        this.connectParty(invite)
      }
      if (this.run) this.frames()
    },

    refreshLobby() {
      this.setData(lobby(this.party || this.pref, this.paths, this.role), () => this.talkReady())
    },
    save() {
      try {
        wx.setStorageSync(this.key, this.pref)
      } catch (_) {
        /* 保留本次选择 */
      }
      this.refreshLobby()
    },
    configureAudio() {
      this.mixer.configure(this.pref.sound, this.pref.music, this.visible && !this.talkMic)
    },
    toggleMusic() {
      this.pref.music = !this.pref.music
      if (this.party) this.party.music = this.pref.music
      this.save()
      this.configureAudio()
    },
    toggleSound() {
      this.pref.sound = !this.pref.sound
      if (this.party) this.party.sound = this.pref.sound
      this.save()
      this.configureAudio()
      this.mixer.play('tap')
    },
    editSeat(e) {
      this.seat = eventIndex(e, 'no')
      if (this.room && this.role !== this.seat) return
      if (this.role === 1 && this.data.partnerReady) {
        wx.showToast({ title: '请先取消准备再调整配装', icon: 'none' })
        return
      }
      this.draft = profile(this.party || this.pref).team
      this.updateDraft(0)
    },
    updateDraft(category = this.data.category) {
      this.setData(editor(this.draft, this.seat, category, this.paths))
    },
    selectCategory(e) {
      this.updateDraft(eventIndex(e, 'tab'))
    },
    choose(e) {
      this.draft[this.seat][fields[this.data.category]] = eventIndex(e)
      this.mixer.play('tap')
      this.updateDraft()
    },
    applyLoadout() {
      if (this.party) {
        this.party.team[this.role] = this.draft[this.role]
        this.pref.team[0] = this.draft[this.role]
        this.setData({ partnerReady: this.role === 0 && this.data.partnerReady })
        if (this.role === 1) this.setData({ roomHint: '已加入队伍' })
        this.sendKit()
      } else this.pref.team = this.draft
      this.save()
      this.dismiss()
    },
    maps() {
      if (this.room && this.role !== 0) return
      this.setData({ sheet: 'district', sheetTitle: '选择街区' })
    },
    selectMap(e) {
      this.setDistrict('map', e)
    },
    density(e) {
      this.setDistrict('density', e)
    },
    setDistrict(key, e) {
      if (this.room && this.role !== 0) return
      this.pref[key] = number(eventIndex(e), 3)
      if (this.party) this.party[key] = this.pref[key]
      this.save()
      this.sendKit()
    },
    guide(e) {
      this.openBook(eventIndex(e, 'tab'))
    },
    openBook(book) {
      this.setData({
        sheet: 'book',
        sheetTitle: '生存手册',
        book,
        manual: manual(book, this.paths),
        scrollTop: this.data.scrollTop === 0 ? 1 : 0
      })
    },
    dismiss() {
      this.draft = null
      this.setData({ sheet: '' })
    },
    seed() {
      return (Math.random() * 4294967296) >>> 0
    },
    practice(e) {
      if (!this.art || this.room || this.run) return
      const duo = eventIndex(e, 'duo') === 1
      const config = runConfig({ ...this.pref, team: this.draft }, this.seed(), duo)
      if (!duo && this.seat === 1) config.team.reverse()
      this.begin({ ...config, lab: !duo, trialDuo: duo, evo: false, practiceIdx: 0 })
    },
    startLocal(e) {
      if (!this.art || this.room || this.run) return
      this.begin(runConfig(this.pref, this.seed(), eventIndex(e, 'duo') === 1))
    },
    begin(config) {
      // 联机在队长发起和队员接收首帧时检查，后续同步不再重新准入。
      if (!config.online && !this.canStartGame()) return
      this.run = new Expedition(
        {
          canvas: this.canvas,
          art: this.art,
          dpr: 2,
          settings: { numbers: this.pref.numbers, shake: this.pref.shake },
          sfx: (key) => this.mixer.play(key)
        },
        config
      )
      this.lastDuo = config.duo
      this.mixer.warm(config.team[0].gun, config.team[1].gun)
      this.setData({ scene: 'play', sheet: '', partnerReady: false })
      this.display.cancel()
      this.display.paint.lastRadar = -1
      this.paint(0)
      this.frames()
      return this.run
    },
    stopFrames() {
      if (this.frame != null) this.canvas.cancelAnimationFrame(this.frame)
      this.frame = null
      this.lastTime = this.lastPaint = null
      this.elapsed = 0
    },
    stopGame() {
      this.stopFrames()
      if (this.display) {
        this.display.cancel()
        this.display.paint.run = this.display.paint.lastRun = null
      }
      if (this.link) this.link.dispose()
      else if (this.run) this.run.dispose()
      this.run = this.link = null
    },
    paint(seconds) {
      if (this.revision !== this.run.revision) {
        this.display.cancel()
        this.revision = this.run.revision
      }
      this.display.render(this.run, this.role, seconds)
    },
    frames() {
      if (!this.run || !this.visible || this.frame != null) return
      this.frame = this.canvas.requestAnimationFrame((t) => {
        this.frame = null
        if (!this.run || !this.visible) return
        const now = Number.isFinite(t) ? t : Date.now()
        const dt = this.lastTime == null ? 0 : Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000))
        this.lastTime = now
        if (!this.data.networkError) {
          if (this.link) this.link.advance(dt)
          else if (this.run.active || this.run.messageTime > 0) {
            this.elapsed = (this.elapsed || 0) + dt
            while (this.elapsed >= fixedStep) {
              this.run.step()
              this.elapsed -= fixedStep
            }
          }
          if (this.run.end && (!this.link || this.link.finished)) return this.finish(this.run.end)
          // Keep input and network simulation at their original rate. Menus only
          // animate small accents, so they can redraw less frequently.
          if (
            this.run.active ||
            this.run.revision !== this.revision ||
            this.lastPaint == null ||
            now - this.lastPaint >= 33
          ) {
            this.paint(now / 1000)
            this.lastPaint = now
          }
        }
        this.frames()
      })
    },
    finish(end) {
      this.stopGame()
      if (end === 'practice') {
        this.setData({ scene: 'lobby' })
        this.updateDraft()
        this.finishGameSession()
      } else if (end === 'home') this.returnHome()
      else this.setData({ scene: 'result', result: end })
    },
    again() {
      if (this.room) return this.returnHome()
      this.begin(runConfig(this.pref, this.seed(), this.lastDuo))
    },
    returnHome() {
      this.setData({
        scene: this.room ? 'party' : 'lobby',
        sheet: '',
        roomHint: this.data.partnerReady ? '准备就绪' : this.role === 0 ? '等待好友准备' : '已加入队伍'
      })
      this.refreshLobby()
      this.sendKit()
      this.finishGameSession()
    },
    handleTouch(kind, e) {
      if (!this.run || !this.visible || this.data.networkError || this.run.end) return
      const { left, top, width, height } = this.bounds
      const touches = Array.from(e.changedTouches || []).map((t) => ({
        id: t.identifier,
        x: ((t.x == null ? t.clientX - left : t.x) * 390) / width,
        y: ((t.y == null ? t.clientY - top : t.y) * 780) / height
      }))
      this.display.touch(kind, touches, this.run, this.role, (cmd, v, y) => {
        // Visual preferences belong to this device, even in a shared run.
        if (cmd === 'numbers' || cmd === 'shake') {
          this.pref[cmd] = !this.pref[cmd]
          this.run.options.settings[cmd] = this.pref[cmd]
          this.save()
          return
        }
        if (cmd === 'leave') {
          const room = this.room
          wx.showModal({
            title: '离开小队？',
            content: '双方本局会结束，已选配装会保留。',
            confirmText: '离开',
            success: ({ confirm }) => {
              if (confirm && this.visible && this.room === room) this.leaveRoom()
            }
          })
          return
        }
        if (cmd === 'yes') {
          if (this.run.confirm === 'reset' && !this.canStartGame()) return
          v = this.seed()
        }
        if (this.link) this.link.input(cmd, v, y)
        else this.run.command(cmd, v, y)
      })
    },
    touchStart(e) {
      this.handleTouch('start', e)
    },
    touchMove(e) {
      this.handleTouch('move', e)
    },
    touchEnd(e) {
      this.handleTouch('end', e)
    },
    touchCancel(e) {
      this.handleTouch('cancel', e)
    }
  })
)
