'use strict'

const STEP = 1 / 60
// 16 ms 定时器通常每两次合并一包，给服务端的频率上限留出余量。
const SEND_INTERVAL = 1 / 32
const MAX_LEAD = 90
const MAX_ACTIONS = 8
const IN_FLIGHT = 32
const uint = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff
const index = (v, count) => uint(v) && v < count
const axis = (v) => Number.isFinite(v) && Math.abs(v) <= 1
const plain = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
const exact = (v, fields) =>
  plain(v) &&
  Object.keys(v).length === fields.length &&
  fields.every((k) => Object.prototype.hasOwnProperty.call(v, k))

function player(p) {
  return exact(p, ['hero', 'gun', 'skill']) && index(p.hero, 4) && index(p.gun, 12) && index(p.skill, 8)
}
function configOK(c) {
  return (
    exact(c, ['team', 'map', 'density', 'twin', 'duo', 'online', 'seed']) &&
    c.duo === true &&
    c.online === true &&
    c.twin === true &&
    uint(c.seed) &&
    index(c.map, 3) &&
    index(c.density, 3) &&
    Array.isArray(c.team) &&
    c.team.length === 2 &&
    player(c.team[0]) &&
    player(c.team[1])
  )
}
function copyConfig(c) {
  return { ...c, team: c.team.map((p) => ({ ...p })) }
}

const buttons = new Set([
  'street',
  'go',
  'near',
  'pause',
  'resume',
  'bag',
  'return',
  'more',
  'open',
  'later',
  'cancel',
  'build',
  'reroll',
  'auto',
  'incursion',
  'dash',
  'cast',
  'cast2',
  'ultimate',
  'swap',
  'formation',
  'tactic',
  'zoom',
  'claim',
  'skip'
])
const guestKeys = new Set(['move2', 'cast2', 'assist', 'swap', 'tactic', 'pause', 'resume'])
const limits = new Map([
  ['point', 9],
  ['station', 5],
  ['search', 4],
  ['choose', 2],
  ['assist', 2],
  ['pick', 3],
  ['bossPerk', 3],
  ['craft', 4],
  ['track', 12],
  ['page', 2],
  ['radio', 2]
])
const motion = (key) => key === 'move' || key === 'move2'

// 线上指令只有固定的短数组。控制键不要带 UI 的额外字段。
function allowed(op, guest) {
  if (!Array.isArray(op) || !op.length || op.length > 3) return false
  const [cmd, v, y] = op
  if (typeof cmd !== 'string' || (guest && !guestKeys.has(cmd))) return false
  if (motion(cmd)) return op.length === 3 && axis(v) && axis(y)
  if (buttons.has(cmd)) return op.length === 1
  if (cmd === 'map') return op.length === 1 || (op.length === 2 && v === 8)
  if (op.length !== 2) return false
  if (cmd === 'confirm') return v === 'quit' || v === 'reset' || v === 'mission'
  if (cmd === 'yes') return uint(v)
  if (cmd === 'prize') return v === -1 || index(v, 6)
  if (guest && cmd === 'assist') return v === 1
  return limits.has(cmd) && index(v, limits.get(cmd))
}
function local(cmd, v, y, guest) {
  if (motion(cmd)) {
    if (!axis(v) || !axis(y)) return null
    v = Math.round(v * 1024) / 1024 || 0
    y = Math.round(y * 1024) / 1024 || 0
  } else {
    if (y != null) return null
    if (v === 0 && (buttons.has(cmd) || cmd === 'map')) v = undefined
    if (cmd === 'radio' && typeof v === 'boolean') v = Number(v)
    if (cmd === 'yes' && v == null) v = Date.now() >>> 0
  }
  const op = motion(cmd) ? [cmd, v, y] : v == null ? [cmd] : [cmd, v]
  return allowed(op, guest) ? op : null
}

const frameKeys = ['id', 'base', 'tick', 'ack', 'events', 'end', 'config']
const actionKeys = ['id', 'tick', 'first', 'actions']
function validFrame(data) {
  if (
    !exact(data, frameKeys) ||
    !uint(data.id) ||
    !uint(data.base) ||
    !uint(data.tick) ||
    !uint(data.ack) ||
    typeof data.end !== 'boolean' ||
    data.base > data.tick ||
    data.tick - data.base > MAX_LEAD ||
    (data.config !== null && (data.base !== 0 || !configOK(data.config))) ||
    !Array.isArray(data.events) ||
    data.events.length > (data.tick - data.base) * MAX_ACTIONS * 2
  )
    return false
  let prev = data.base,
    count = 0
  for (const record of data.events) {
    if (!Array.isArray(record) || record.length !== 2) return false
    const [tick, op] = record
    if (!uint(tick) || tick <= data.base || tick < prev || tick > data.tick || !allowed(op, false))
      return false
    count = tick === prev ? count + 1 : 1
    if (count > MAX_ACTIONS * 2) return false
    prev = tick
  }
  return true
}
function validAction(data) {
  if (
    !exact(data, actionKeys) ||
    !uint(data.id) ||
    !uint(data.tick) ||
    !uint(data.first) ||
    !data.first ||
    !Array.isArray(data.actions) ||
    data.actions.length > IN_FLIGHT
  )
    return false
  for (const op of data.actions) if (!allowed(op, true)) return false
  return true
}

// 帧号是已经完成的 step 次数。房主保留客端尚未确认的指令，空帧只需要末帧号。
// 客端累计确认已执行的帧，房主累计确认已经消费的客端输入。掉包和重连复用同一路径。
let nextId = Date.now() >>> 0
class Link {
  constructor({ role, send, begin, fault = () => {} }) {
    if (role !== 0 && role !== 1) throw new TypeError('无效席位')
    this.role = role
    this.send = send
    this.begin = begin
    this.fault = fault
    this.run = null
    this.finished = false
    this.online = true
    this.disposed = false
    this.failed = false
    this.id = null
    this.tick = 0
    this.elapsed = 0
    this.cooldown = 0
    this.pending = []
    this.actions = []
    this.ack = 0
    this.confirmed = 0
    this.sentThrough = -1
    this.ready = false
    this.events = []
    this.frame = null
    this.dirty = false
  }
  _begin(id, config) {
    this.id = id
    this.config = copyConfig(config)
    // Expedition.reset 会修改 seed，重传开局数据时仍需使用原始配置。
    this.run = this.begin(copyConfig(config))
  }
  start(config, id = ++nextId >>> 0) {
    if (this.role !== 0 || this.disposed || !this.online || this.run || !uint(id) || !configOK(config))
      return false
    this._begin(id, config)
    this._sendFrame()
    return true
  }
  input(cmd, v, y) {
    if (!this.online || this.disposed || this.failed || !this.run || this.run.end) return false
    const op = local(cmd, v, y, this.role === 1)
    if (!op) return false
    const n = this.pending.length
    if (motion(cmd) && n && this.pending[n - 1][0] === cmd) this.pending[n - 1] = op
    else {
      if (n >= MAX_ACTIONS) return false
      this.pending.push(op)
    }
    return true
  }
  receive(type, data) {
    if (this.disposed || this.failed || !this.online) return false
    if (this.role === 0) {
      if (
        type !== 'action' ||
        !this.run ||
        !validAction(data) ||
        data.id !== this.id ||
        data.tick > this.sentThrough ||
        data.first > this.ack + this.actions.length + 1
      )
        return false
      const offset = this.ack + this.actions.length + 1 - data.first
      if (this.actions.length + Math.max(0, data.actions.length - offset) > IN_FLIGHT) return false
      for (let i = offset; i < data.actions.length; i++) this.actions.push(data.actions[i].slice())
      this.ready = true
      if (data.tick > this.confirmed) {
        this.confirmed = data.tick
        this.events = this.events.filter((record) => record[0] > this.confirmed)
      }
      if (this.run.end && this.confirmed === this.tick) this.finished = true
      return true
    }
    if (
      type !== 'frame' ||
      !validFrame(data) ||
      (this.run && data.id !== this.id) ||
      data.base > this.tick ||
      data.tick < this.tick ||
      data.ack > this.ack + this.actions.length
    )
      return false
    if (!this.run) {
      if (!data.config) return false
      this._begin(data.id, data.config)
    }
    if (data.ack > this.ack) {
      this.actions.splice(0, data.ack - this.ack)
      this.ack = data.ack
    }
    if (!this.frame || data.tick >= this.frame.tick) {
      this.frame = { tick: data.tick, end: data.end, events: data.events.map(([t, op]) => [t, op.slice()]) }
    }
    this.dirty = true
    return true
  }
  _sendFrame() {
    this.cooldown = SEND_INTERVAL
    const sent = this.send('frame', {
      id: this.id,
      base: this.confirmed,
      tick: this.tick,
      ack: this.ack,
      events: this.events.slice(),
      end: !!this.run.end,
      config: this.ready ? null : this.config
    })
    // 回执不能跳过还没发出的本地帧，尤其是刚刚出现结算的那一步。
    if (sent) this.sentThrough = this.tick
  }
  _sendActions() {
    const left = IN_FLIGHT - this.actions.length
    if (left) this.actions.push(...this.pending.splice(0, left))
    this.cooldown = SEND_INTERVAL
    const sent = this.send('action', {
      id: this.id,
      tick: this.tick,
      first: this.ack + 1,
      actions: this.actions.slice()
    })
    if (sent) {
      this.dirty = false
      if (this.run.end) this.finished = true
    }
  }
  _hostTick() {
    ++this.tick
    const localOps = this.pending.splice(0)
    const remoteOps = this.actions.splice(0, MAX_ACTIONS)
    this.ack += remoteOps.length
    for (const op of localOps) this._record(op)
    for (const op of remoteOps) {
      // 2P 可暂停或继续战斗，不能用继续键绕开队长的探索和强化选择。
      if (op[0] === 'resume' ? !['pause', 'mission'].includes(this.run.screen) : this.run.screen !== 'field')
        continue
      this._record(op)
    }
    this.run.step()
  }
  _record(op) {
    if (this.run.end) return
    this.events.push([this.tick, op])
    this.run.command(...op)
  }
  _replay() {
    const frame = this.frame
    if (!frame) return
    let i = 0
    while (i < frame.events.length && frame.events[i][0] <= this.tick) i++
    // 一次最多追赶 12 步，给恢复网络后的界面绘制留出时间。
    const limit = Math.min(frame.tick, this.tick + 12)
    while (this.tick < limit && !this.run.end) {
      ++this.tick
      while (i < frame.events.length && frame.events[i][0] === this.tick) {
        this.run.command(...frame.events[i++][1])
      }
      this.run.step()
    }
    if (this.tick === frame.tick) this.frame = null
    if (
      (this.run.end && this.tick < frame.tick) ||
      (this.tick === frame.tick && !!this.run.end !== frame.end)
    ) {
      this.failed = true
      this.fault('战斗进度不一致，请重新组队')
    }
  }
  advance(seconds) {
    if (
      !this.online ||
      this.disposed ||
      this.failed ||
      !this.run ||
      !Number.isFinite(seconds) ||
      seconds <= 0
    )
      return
    const dt = Math.min(0.1, seconds)
    this.cooldown = Math.max(0, this.cooldown - dt)
    if (this.role === 0) {
      if (this.finished) return
      this.elapsed += dt
      while (this.elapsed + 1e-10 >= STEP && !this.run.end && this.tick - this.confirmed < MAX_LEAD) {
        this.elapsed -= STEP
        this._hostTick()
      }
      if (this.run.end || this.tick - this.confirmed >= MAX_LEAD) this.elapsed = 0
      if (this.cooldown <= 1e-9) this._sendFrame()
    } else {
      this._replay()
      if (!this.failed && this.cooldown <= 1e-9 && (this.dirty || this.pending.length || this.actions.length))
        this._sendActions()
    }
  }
  presence(online) {
    if (this.disposed || typeof online !== 'boolean' || online === this.online) return
    this.online = online
    this.elapsed = 0
    if (!this.run || this.run.end) return
    if (!online) {
      // 释放拖动，双方恢复后通过同一条指令流归零。
      this.pending = [[this.role ? 'move2' : 'move', 0, 0]]
    } else this.dirty = true
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.run) this.run.dispose()
    this.run = this.frame = null
    this.events.length = this.pending.length = this.actions.length = 0
  }
}
module.exports = { Link }
