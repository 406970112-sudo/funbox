const { API_BASE_URL } = require('../../config/index')
const { featureHeaders } = require('../../utils/feature-version')
const { getAccessToken } = require('../../utils/auth')

const endpoint = API_BASE_URL.replace(/^http/i, 'ws') + '/miniprogram/hotstreet/ws'
const validKey = (key) => typeof key === 'string' && /^[A-Za-z0-9_-]{32}$/.test(key)

function close(task) {
  try {
    task?.close({ code: 1000 })
  } catch {}
}

// The invitation only identifies a room. The private seat secret is scoped to
// this page, and only sent to the server inside a resume message.
class FriendRoom {
  constructor(from, invite, events) {
    this.from = from
    this.invite = invite
    this.events = events
    this.account = getAccessToken()
    this.side = -1
    this.tries = 0
    this.serial = 0
    this.token = ''
  }
  connect() {
    if (this.closed || this.task || this.hidden) return
    if (this.account !== getAccessToken()) return this.end('登录状态变化，请重新约战')
    if (this.invite && !validKey(this.invite)) return this.end('邀请无效，请好友重新分享')
    if (!['discover', 'recent', 'home'].includes(this.from)) return this.end('入口无效')
    clearTimeout(this.retry)
    const header = { Origin: API_BASE_URL.split('/').slice(0, 3).join('/'), ...featureHeaders() }
    if (this.account) header.Authorization = 'Bearer ' + this.account
    if (this.token) header['X-Hotstreet-Resume'] = '1'
    let task
    const current = () => !this.closed && this.task === task
    const lost = () => {
      if (current()) this.lost()
    }
    try {
      task = wx.connectSocket({
        url: endpoint + '?from=' + this.from,
        header,
        timeout: 9000,
        fail: () => Promise.resolve().then(lost),
      })
      this.task = task
      task.onClose(lost)
      task.onError(lost)
      this.timer = setTimeout(lost, 11000)
      task.onOpen(() => {
        if (!current()) return
        const hello = this.token
          ? {
              type: 'resume',
              token: this.token,
              invite: this.invite,
              serial: this.serial,
              frame: this.events.frame(),
            }
          : this.invite
            ? { type: 'join', invite: this.invite }
            : { type: 'create', value: this.events.hero, stage: this.events.stage }
        try {
          task.send({ data: JSON.stringify({ ...hello, protocol: 1 }), fail: lost })
        } catch {
          lost()
        }
      })
      task.onMessage(({ data }) => {
        if (!current()) return
        let msg
        try {
          msg = JSON.parse(data)
        } catch {
          return this.end('无法读取房间信息')
        }
        if (msg.type === 'error' || msg.type === 'end') return this.end(msg.message || '对战已结束')
        if (msg.type === 'welcome') {
          if (
            !validKey(msg.invite) ||
            !validKey(msg.token) ||
            ![0, 1].includes(msg.side) ||
            (this.token && (this.token !== msg.token || this.side !== msg.side)) ||
            (this.invite && this.invite !== msg.invite)
          )
            return this.end('席位校验失败')
          this.token = msg.token
          this.invite = msg.invite
          this.side = msg.side
          this.connected = true
          this.tries = 0
          this.retryUntil = 0
          clearTimeout(this.timer)
          return
        }
        if (!this.connected) return
        if (msg.type === 'state') this.serial = msg.serial
        if (msg.type === 'tick' || msg.type === 'state') {
          this.last = Date.now()
          if (!this.watchdog)
            this.watchdog = setInterval(() => {
              if (!current() || !this.live) return
              if (Date.now() - this.last > 3500) return lost()
              this.send({ type: 'heartbeat' })
            }, 1000)
          if (msg.type === 'state') this.live = msg.phase === 'play' && msg.online.every(Boolean)
        }
        try {
          this.events.message(msg)
        } catch (error) {
          console.error(error)
          this.end('对战同步中断，请重新约战')
        }
      })
    } catch {
      this.lost()
    }
  }
  send(data) {
    if (!this.connected) return false
    const task = this.task
    const fail = () => {
      if (task === this.task) this.lost()
    }
    try {
      task.send({ data: JSON.stringify({ ...data, serial: this.serial }), fail })
      return true
    } catch {
      fail()
      return false
    }
  }
  reset() {
    clearTimeout(this.timer)
    clearTimeout(this.retry)
    clearInterval(this.watchdog)
    this.watchdog = null
    this.live = false
    this.connected = false
    const task = this.task
    this.task = null
    return task
  }
  lost() {
    if (this.closed) return
    close(this.reset())
    const now = Date.now()
    if (!this.retryUntil) this.retryUntil = now + 60000
    if (!this.token || now >= this.retryUntil) return this.end('无法连接好友房间，请检查网络后重试')
    this.events.wait('连接中断，正在重连…')
    const delay = [400, 800, 1500, 2500, 4000][this.tries++] || 5000
    this.retry = setTimeout(() => this.connect(), Math.min(delay, this.retryUntil - now))
  }
  hide() {
    this.hidden = true
    close(this.reset())
  }
  show() {
    if (!this.hidden || this.closed) return
    this.hidden = false
    if (this.token) this.events.wait('正在回到房间…')
    this.connect()
  }
  end(reason) {
    if (this.closed) return
    this.closed = true
    close(this.reset())
    this.events.end(reason)
  }
  leave() {
    if (this.closed) return
    this.closed = true
    const connected = this.connected
    const task = this.reset()
    if (!connected) return close(task)
    const timer = setTimeout(() => close(task), 600)
    try {
      task.send({
        data: JSON.stringify({ type: 'leave' }),
        complete: () => {
          clearTimeout(timer)
          close(task)
        },
      })
    } catch {
      clearTimeout(timer)
      close(task)
    }
  }
}
module.exports = { FriendRoom, validKey }
