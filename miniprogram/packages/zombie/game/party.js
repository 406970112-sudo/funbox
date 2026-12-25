const { Room } = require('../room')
const { Link } = require('../sync')
const { runConfig } = require('../expedition')
const { player, profile, number } = require('../loadout')
const { shareImage } = require('../media')

// The guest assigns a new battle ID every time they ready up. A delayed start
// must never consume a later confirmation, even for the same loadout.
let nextReadyId = Date.now() >>> 0
// Older clients auto-pause on queued upgrades and would diverge mid-fight.
const kitVersion = 3
const idle = {
  host: false,
  talkEnabled: false,
  online: false,
  paired: false,
  partnerReady: false,
  roomHint: '',
  networkError: '',
  retryRoom: false,
  invite: ''
}
function samePlayer(a, b) {
  return a && a.hero === b.hero && a.gun === b.gun && a.skill === b.skill
}

const partyMethods = {
  talkReady() {
    const r = this.room
    if (!this.visible || !r?.talkId || !r.paired || this.data.networkError) return
    const talk = this.selectComponent?.('#roomTalk')
    if (!talk?.connectRoom) return
    talk.connectRoom(this, { storage: this.key, send: command => r.sendMedia(command) }, {
      game: 'zombie', code: r.talkId, me: this.role, epoch: 0, playing: this.data.scene === 'play',
      members: this.data.seats, ready: this.data.partnerReady
    })
  },
  createRoom() {
    this.connectParty('')
  },
  connectParty(invite) {
    if (!this.visible || this.room || !this.art || this.run) return
    if (!this.canStartGame()) return
    this.setData({ ...idle, scene: 'party', sheet: '', online: true, host: !invite, roomHint: '正在连接…' })
    const room = (this.room = new Room({
      from: this._tplPlacement,
      onWelcome: ({ role, invite, paired }) => {
        if (!this.party) {
          this.role = role
          this.party = profile(this.pref)
          if (role === 1) this.party.team.reverse()
        }
        this.setData({ host: role === 0, invite, talkEnabled: !!room.talkId })
        this.partnerPresence(paired)
      },
      onPresence: (paired) => this.partnerPresence(paired),
      onMessage: (type, data) => this.partyMessage(type, data),
      onLost: (message, retryRoom) => this.setData({ networkError: message, retryRoom }),
      onEnd: () => this.setData({ networkError: '好友已离开，小队已解散', retryRoom: false })
    }))
    room.onTalk = sequence => this.selectComponent?.('#roomTalk')?.sync?.(sequence)
    room.open(invite)
  },
  resumeRoom() {
    if (!this.room || !this.visible) return
    this.suspended = false
    this.setData({ networkError: '正在重新连接…', retryRoom: false })
    this.room.resume()
  },
  partnerPresence(paired) {
    this.display.cancel()
    if (this.link) this.link.presence(paired)
    const lost = !paired && (this.run || this.role === 1)
    this.setData({
      paired,
      partnerReady: this.role === 1 && this.data.partnerReady && !this.run,
      retryRoom: false,
      roomHint: paired ? '正在同步配装…' : '等待好友加入',
      networkError: lost ? '好友暂时离线，正在等候重连…' : ''
    })
    this.refreshLobby()
    if (paired && !this.run) this.sendKit()
  },
  sendKit() {
    if (!this.room || !this.party || !this.room.paired) return
    const { team, map, density } = this.party
    this.room.send('kit', {
      version: kitVersion,
      player: team[this.role],
      map,
      density,
      readyId: this.role === 1 && this.data.partnerReady ? this.readyId : null
    })
  },
  partyMessage(type, data) {
    if (!this.party) return
    if (type !== 'kit') {
      // A terminal acknowledgement can be lost on a network change. Repeat it
      // without reopening the result screen or simulating any more frames.
      if (type === 'frame' && this.lastAck && data.id === this.lastAck.id) {
        if (data.end && data.tick === this.lastAck.tick) this.room.send('action', this.lastAck)
        return
      }
      if (!this.link && this.role === 1 && type === 'frame' && this.data.partnerReady && data.config) {
        const c = data.config
        if (data.id !== this.readyId || !Array.isArray(c.team) || !samePlayer(c.team[1], this.party.team[1]))
          return
        // 只撤销尚未确认的开局，已连接的帧和终局回执照常处理。
        if (!this.canStartGame()) return this.readyUp()
        this.newLink()
      }
      if (this.link && !this.link.receive(type, data) && !this.link.run) {
        this.link.dispose()
        this.link = null
      }
      return
    }
    if (data.version !== kitVersion) {
      this.setData({ networkError: '双方游戏版本不同，请更新后重新组队', retryRoom: false })
      return
    }
    const other = 1 - this.role
    const remote = player(data.player, other)
    if (!samePlayer(data.player, remote)) return
    if (
      data.readyId !== null &&
      (!Number.isInteger(data.readyId) || data.readyId < 0 || data.readyId > 0xffffffff)
    )
      return
    if (this.run) {
      if (this.role === 0 && !this.link.ready && data.readyId !== this.link.id) {
        // Their cancellation crossed our first frame. Roll back only an
        // unacknowledged start and preserve both players' room credentials.
        this.stopGame()
        this.returnHome()
      } else if (!this.run.end) return
      // A peer may have returned to the lobby while the final acknowledgement
      // is still in transit. Store their next loadout outside the finished run.
    }
    this.party.team[other] = remote
    if (this.draft) this.draft[other] = remote
    if (this.role === 1) {
      this.party.map = number(data.map, 3)
      this.party.density = number(data.density, 3, 1)
    }
    if (this.role === 0) this.readyId = data.readyId
    const partnerReady = this.role === 0 ? this.readyId !== null : this.data.partnerReady
    this.setData({
      partnerReady,
      roomHint: partnerReady ? '准备就绪' : this.role === 0 ? '等待好友准备' : '已加入队伍'
    })
    this.refreshLobby()
    if (this.data.sheet === 'loadout') this.updateDraft()
  },
  readyUp() {
    if (!this.room || !this.room.paired || this.role !== 1 || this.run || this.data.sheet) return
    const partnerReady = !this.data.partnerReady
    if (partnerReady && !this.canStartGame()) return
    this.readyId = partnerReady ? ++nextReadyId >>> 0 : null
    this.setData({ partnerReady, roomHint: partnerReady ? '准备就绪' : '已加入队伍' })
    this.sendKit()
    this.talkReady()
  },
  newLink() {
    this.link = new Link({
      role: this.role,
      send: (type, data) => {
        if (type === 'action' && this.run && this.run.end) this.lastAck = data
        return this.room.send(type, data)
      },
      begin: (config) => this.begin(config),
      fault: (networkError) => this.setData({ networkError, retryRoom: false })
    })
  },
  startOnline() {
    if (this.role !== 0 || !this.room.paired || !this.data.partnerReady || this.run) return
    if (!this.canStartGame()) return
    this.newLink()
    this.link.start(runConfig(this.party, this.seed(), true, true), this.readyId)
  },
  leaveRoom() {
    this.selectComponent?.('#roomTalk')?.suspendTalk?.()
    this.stopGame()
    if (this.room) this.room.leave()
    this.suspended = false
    this.lastAck = this.readyId = this.role = this.room = this.party = this.draft = null
    this.setData({ ...idle, scene: 'lobby', sheet: '' })
    this.refreshLobby()
    this.finishGameSession()
  },
  onShareAppMessage(e) {
    const invite =
      e &&
      e.from === 'button' &&
      this.data.scene === 'party' &&
      this.role === 0 &&
      !this.data.paired &&
      this.data.invite
    const path = '/packages/zombie/game/index?from=' + this._tplPlacement
    return {
      title: invite ? '加入我的小队，一起搜物资、打僵尸！' : '僵尸大作战 · 单人出击或好友组队',
      path: invite ? path + '&invite=' + invite : path,
      imageUrl: shareImage()
    }
  }
}
module.exports = { idle, partyMethods }
