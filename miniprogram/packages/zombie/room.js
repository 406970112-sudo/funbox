const { API_BASE_URL } = require('../../config/index')
const { featureHeaders } = require('../../utils/feature-version')
const { getAccessToken, getStoredUser } = require('../../utils/auth')

const origin = API_BASE_URL.split('/').slice(0, 3).join('/')
const endpoint = API_BASE_URL.replace(/^http/i, 'ws') + '/miniprogram/zombie/ws'
const secret = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value)
const object = (value) => value && typeof value === 'object' && !Array.isArray(value)
const handles = (type, role) => type === 'kit' || type === (role === 0 ? 'frame' : 'action')
const noop = () => {}
const retries = [1000, 2000, 4000]

function identity() {
  const token = getAccessToken()
  const user = token && getStoredUser()
  return { token, id: !token ? 'guest' : user && user.id ? 'user:' + user.id : 'session:' + token }
}

// Only scan UTF-8 on unusually large messages. Native mini-program runtimes
// do not all provide TextEncoder.
function fits(text, limit) {
  if (text.length > limit) return false
  if (text.length * 3 <= limit) return true
  let bytes = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    bytes += cp <= 127 ? 1 : cp <= 2047 ? 2 : cp <= 65535 ? 3 : 4
    if (bytes > limit) return false
  }
  return true
}

function close(task) {
  if (!task) return
  try {
    task.close({ code: 1000 })
  } catch (_) {
    /* SocketTask may already be closed. */
  }
}

function connectionError(e) {
  const text = String((e && (e.errMsg || e.reason || e.message)) || '')
  const code = e && e.statusCode
  if (/domain list|not in domain|domain not configured/i.test(text))
    return '请检查微信小程序的 socket 合法域名'
  if (code === 401 || /\b401\b|unauthorized/i.test(text)) return '登录已过期，请重新登录'
  if (code === 403 || /\b403\b/.test(text)) return '暂时无法从此入口组队'
  if (code === 429 || /\b429\b/.test(text)) return '组队太频繁，请稍后再试'
  if (/ssl|tls|certificate/i.test(text)) return '组队服务证书不可用，请稍后再试'
  return ''
}

class Room {
  constructor({
    from = 'discover',
    onWelcome = noop,
    onPresence = noop,
    onMessage = noop,
    onLost = noop,
    onEnd = noop
  }) {
    this.from = from
    this.events = { onWelcome, onPresence, onMessage, onLost, onEnd }
    this._forget()
  }

  get canResume() {
    return !!this._token && (!this._expires || Date.now() < this._expires)
  }

  open(invite = '') {
    if (this._link || this.canResume) return false
    this._forget()
    if (!['home', 'discover', 'recent'].includes(this.from) || (invite !== '' && !secret(invite))) {
      this.events.onLost('小队邀请无效，请让好友重新分享', false)
      return false
    }
    return this._connect(invite ? { type: 'join', invite } : { type: 'create' })
  }

  resume() {
    if (this._link) return false
    if (!this.canResume) {
      this._forget()
      this.events.onLost('小队已失效，请重新组队', false)
      return false
    }
    this._tries = 0
    return this._rejoin()
  }

  _rejoin() {
    return this._connect({ type: 'resume', invite: this.invite, token: this._token })
  }

  _connect(hello) {
    clearTimeout(this._retry)
    const link = {}
    this._link = link
    const current = () => this._link === link
    const fail = (err) => {
      if (!current()) return
      const reason = connectionError(err)
      this._lost(reason || '小队连接已断开，请检查网络', !reason)
    }
    link.fail = fail
    try {
      const { id, token } = identity()
      if (this._id && id !== this._id) return this._lost('登录身份已变化，请重新组队')
      this._id = id
      const header = { Origin: origin, ...featureHeaders() }
      if (token) header.Authorization = 'Bearer ' + token
      if (hello.type === 'resume') header['X-Zombie-Resume'] = '1'
      // Only the placement goes into URLs. The private seat token never leaves
      // this instance except in the first message sent over the resumed socket.
      const task = wx.connectSocket({ url: endpoint + '?from=' + this.from, header, timeout: 10000, fail })
      if (!current()) {
        close(task)
        return false
      }
      link.task = task
      link.timer = setTimeout(fail, 12000)
      task.onError(fail)
      task.onClose(fail)
      task.onOpen(() => {
        if (!current()) return close(task)
        if (link.open) return
        link.open = true
        try {
          if (!this._matchesAccount()) return this._lost('登录身份已变化，请重新组队')
          task.send({ data: JSON.stringify(hello), fail })
        } catch (_) {
          fail()
        }
      })
      task.onMessage(({ data }) => {
        if (!current()) return
        let msg
        try {
          msg = JSON.parse(data)
        } catch (_) {
          return
        }
        if (!object(msg)) return
        this._receive(msg, link, hello)
      })
      if (wx.onNetworkStatusChange && wx.offNetworkStatusChange) {
        link.network = (e) => {
          if (!e.isConnected) fail()
        }
        wx.onNetworkStatusChange(link.network)
      }
      return true
    } catch (_) {
      fail()
      return false
    }
  }

  _matchesAccount() {
    try {
      return identity().id === this._id
    } catch (_) {
      return false
    }
  }

  _receive(msg, link, hello) {
    if (msg.type === 'error') {
      const text =
        typeof msg.message === 'string' && /^[\u3400-\u9fff，。！]{1,60}$/.test(msg.message)
          ? msg.message
          : '小队暂时不可用，请重新组队'
      return this._lost(text, text.includes('网络拥堵'))
    }
    if (msg.type === 'ended') {
      this.suspend()
      this._forget()
      return this.events.onEnd()
    }
    if (!link.ready) {
      const { role, invite, token, paired } = msg
      const expected = hello.type === 'resume' ? this.role : hello.type === 'join' ? 1 : 0
      if (
        !link.open ||
        msg.type !== 'welcome' ||
        !secret(invite) ||
        !secret(token) ||
        typeof paired !== 'boolean' ||
        role !== expected ||
        (hello.invite && invite !== hello.invite)
      )
        return this._lost('小队信息无效，请重新组队')
      if (!this._matchesAccount()) return this._lost('登录身份已变化，请重新组队')
      clearTimeout(link.timer)
      link.ready = true
      this.talkId = secret(msg.talkId) ? msg.talkId : ''
      this._expires = this._tries = 0
      this._token = token
      this.invite = invite
      this.role = role
      this.paired = paired
      return this.events.onWelcome({ role, invite, paired })
    }
    if (msg.type === 'media') {
      const job = link.pending?.get(msg.id)
      if (!job) return
      clearTimeout(job.timer)
      link.pending.delete(msg.id)
      if (msg.error) job.reject({ code: msg.error, statusCode: msg.error === 'media_failed' ? 503 : 400 })
      else job.resolve(msg)
      return
    }
    if (msg.type === 'chatChanged') return this.onTalk?.(msg.sequence)
    if (msg.type === 'presence' && typeof msg.paired === 'boolean') {
      this.paired = msg.paired
      this.events.onPresence(msg.paired)
    } else if (this.paired && handles(msg.type, 1 - this.role) && object(msg.data)) {
      this.events.onMessage(msg.type, msg.data)
    }
  }

  // Requests stay on the seat-authenticated socket. The reconnect token
  // and invitation are never copied into chat messages or page data here.
  sendMedia(command) {
    const link = this._link
    if (!link?.ready || !this.talkId || !this.paired || !this._matchesAccount())
      return Promise.reject({ isNetworkError: true })
    return new Promise((resolve, reject) => {
      const id = link.serial = (link.serial || 0) + 1
      if (!link.pending) link.pending = new Map()
      const fail = () => {
        clearTimeout(link.pending.get(id)?.timer)
        link.pending.delete(id)
        reject({ isNetworkError: true })
      }
      link.pending.set(id, { resolve, reject, timer: setTimeout(fail, 8000) })
      const { code, ...body } = command
      try {
        link.task.send({ data: JSON.stringify({ type: 'media', data: { id, command: body } }), fail })
      } catch (_) { fail() }
    })
  }

  send(type, data) {
    const link = this._link
    if (!link || !link.ready || !this.paired || !handles(type, this.role) || !object(data)) return false
    const limit = type === 'frame' ? 131072 : type === 'kit' ? 8192 : 4096
    let body
    try {
      body = JSON.stringify(data)
    } catch (_) {
      return false
    }
    if (!body || body[0] !== '{' || !fits(body, limit)) return false
    try {
      link.task.send({ data: '{"type":"' + type + '","data":' + body + '}', fail: link.fail })
      return link === this._link
    } catch (_) {
      link.fail()
      return false
    }
  }

  _reset() {
    clearTimeout(this._retry)
    const link = this._link
    this._link = null
    this.paired = false
    if (link) {
      link.pending?.forEach(job => {
        clearTimeout(job.timer)
        job.reject({ isNetworkError: true })
      })
      link.pending?.clear()
      clearTimeout(link.timer)
      if (link.network) wx.offNetworkStatusChange(link.network)
    }
    return link
  }

  _forget() {
    this._token = this.invite = this.talkId = this._id = ''
    this._tries = this._expires = 0
    this.role = -1
    this.paired = false
  }

  suspend() {
    const link = this._reset()
    if (this._token && !this._expires) this._expires = Date.now() + 90000
    if (link) close(link.task)
  }

  _lost(message, retry = false) {
    this.suspend()
    if (!retry || !this.canResume) this._forget()
    if (this.canResume && this._tries < retries.length) {
      this._retry = setTimeout(() => {
        if (this.canResume && !this._link) this._rejoin()
      }, retries[this._tries++])
    }
    this.events.onPresence(false)
    this.events.onLost(message, this.canResume)
    return false
  }

  leave() {
    const link = this._reset()
    this._forget()
    if (!link) return
    if (!link.ready) return close(link.task)
    // Wait for the native send queue before closing the underlying socket.
    const timer = setTimeout(() => close(link.task), 800)
    const complete = () => {
      clearTimeout(timer)
      close(link.task)
    }
    try {
      link.task.send({ data: '{"type":"leave"}', complete })
    } catch (_) {
      complete()
    }
  }
}

module.exports = { Room }
