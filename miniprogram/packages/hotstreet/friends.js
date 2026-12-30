const { FriendRoom } = require('./room')
const { withPlacement } = require('../../utils/template-share')
const toast = (title) => wx.showToast({ title, icon: 'none', duration: 2400 })

function friendControls(engine, list, laurels) {
  return {
    createFriend() {
      this.enterFriend('')
    },
    enterFriend(invite) {
      if (
        this.room ||
        !this.canStartGame() ||
        this.data.phase !== 'lobby' ||
        this.data.story ||
        this.data.sheet
      )
        return
      const d = this.data
      this.beforeRoom = {
        team: d.team,
        pair: d.pair,
        side: d.side,
        sky: d.sky,
        arena: d.arena,
        stageName: d.stageName,
      }
      const room = new FriendRoom(this._tplPlacement, invite, {
        hero: d.pair[0].id,
        stage: d.sky,
        frame: () => this.duel?.frame || 0,
        wait: (message) => this.waitFriend(message),
        message: (msg) => this.receiveFriend(msg),
        end: (reason) => {
          if (this.room === room) {
            this.exitFriend()
            toast(reason)
          }
        },
      })
      this.room = room
      this.setData({
        friends: true,
        team: false,
        side: invite ? 1 : 0,
        netWait: '正在连接房间…',
        net: { phase: 'connecting', online: [false, false], ready: [false, false] },
        paired: false,
        seated: false,
      })
      room.connect()
    },
    shareFriend() {
      const room = this.room
      if (room?.side === 0 && room.invite && this.data.net?.phase === 'pick' && !this.data.seated) {
        return {
          title: '热斗街区 · 来一场 1V1 好友对战',
          path: withPlacement('/packages/hotstreet/index?duel=' + room.invite, this._tplPlacement),
        }
      }
    },
    friendChoice(type, value) {
      if (!this.room || this.data.netWait || !this.data.net) return
      if (type === 'ready') {
        if (!this.canStartGame() || !this.data.paired) return
        value = this.data.net.ready[this.room.side] ? 0 : 1
      } else {
        if (this.data.net.phase !== 'pick' || this.data.net.ready[this.room.side]) return
        if (type === 'stage' && this.room.side !== 0) return toast('由房主选择场地')
      }
      this.room.send({ type, value })
    },
    friendReady() {
      this.friendChoice('ready')
    },
    waitFriend(message) {
      if (!this.room) return
      engine.networkPause()
      this.stop()
      this.setData({ netWait: message, paired: false })
    },
    receiveFriend(msg) {
      if (msg.type === 'notice') return toast(msg.message)
      if (msg.type === 'tick') return this.duel?.tick(msg)
      if (msg.type === 'replay') {
        for (const packet of msg.frames) this.duel?.tick(packet, true)
        return
      }
      if (msg.type !== 'state') return
      const room = this.room
      const paired = msg.online.every(Boolean)
      const side = room.side
      const seated = msg.occupied
      const sky = msg.stage
      const pair = msg.players.map((id) => list[id])
      const patch = {
        net: msg,
        side,
        paired,
        seated,
        netWait: '',
        pair,
        sky,
        arena: engine.arenas[sky],
        stageName: engine.stageNames[sky],
      }
      if (msg.phase === 'pick') {
        if (this.duel) {
          this.dispose()
          this.duel = null
          this.loaded = false
        }
        this.setData({
          ...patch,
          phase: 'lobby',
          mode: '',
          sheet: '',
          hotstreetActive: false,
          history: [],
          failure: '',
        })
        this.finishGameSession()
        return
      }
      this.setData(patch)
      if (msg.phase === 'load') {
        if (this.loaded && !msg.ready[side]) room.send({ type: 'loaded' })
        else if (this.data.phase === 'lobby') this.fight({ currentTarget: { dataset: { mode: 'local' } } })
        return
      }
      if (msg.phase === 'end') {
        this.stop()
        const history = msg.records.map((record, index) => ({
          round: index + 1,
          line: msg.players,
          left: pair[0].name,
          right: pair[1].name,
          winner: record.winner,
          lost: record.hp.map((v) => 100 - v),
          hits: record.hits,
        }))
        const winner = msg.wins[0] === msg.wins[1] ? -1 : msg.wins[0] > msg.wins[1] ? 0 : 1
        this.setData({
          sheet: 'end',
          history,
          champ: laurels(history, winner),
          score: msg.wins.join('  /  '),
          outcome: winner < 0 ? '平局' : winner === side ? '你赢了' : '好友获胜',
        })
        return
      }
      if (msg.phase !== 'play' || !this.loaded) throw Error('未完成对战加载')
      if (this.duel?.serial !== msg.serial) {
        this.duel = engine.networkRound({
          serial: msg.serial,
          side,
          wins: msg.wins,
          round: (msg.records?.length || 0) + 1,
          send: (data) => room.send(data),
        })
      }
      if (!paired) return this.waitFriend('好友暂时离线，等待重连…')
      this.duel.resume()
      this.setData({ phase: 'play', hotstreetActive: true, sheet: '', netWait: '' }, () => {
        if (this.room === room && !this.away) {
          this.position()
          this.loop()
        }
      })
    },
    confirmFriendExit() {
      const room = this.room
      if (!room) return
      if (this.data.net?.phase !== 'play') return this.exitFriend()
      wx.showModal({
        title: '退出好友对战？',
        content: '本场对战会结束，不计胜负。',
        confirmText: '退出对战',
        success: ({ confirm }) => {
          if (confirm && room === this.room) this.exitFriend()
        },
      })
    },
    exitFriend() {
      const saved = this.beforeRoom
      this.room?.leave()
      this.room = this.beforeRoom = this.duel = null
      this.loaded = false
      this.dispose()
      this.setData({
        ...saved,
        friends: false,
        net: null,
        netWait: '',
        seated: false,
        paired: false,
        phase: 'lobby',
        sheet: '',
        mode: '',
        history: [],
        failure: '',
        hotstreetActive: false,
      })
      this.finishGameSession()
    },
  }
}
module.exports = { friendControls }
