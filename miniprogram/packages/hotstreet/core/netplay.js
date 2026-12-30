// One server tick carries four fixed 120 Hz steps. Only the confirmed simulation
// emits hits and reports results. The display may lead it by at most 83 ms.
const buttons = ['left', 'right', 'up', 'down', 'guard', 'punch', 'kick', 'skill', 'super', 'evade', 'burst']
const presses = [
  'punch',
  'kick',
  'skill',
  'super',
  'evade',
  'burst',
  'dash',
  'stickHome',
  'stickCancel',
  'intercept',
  'repel',
  'grip',
]
const inertia = require('./inertia')
const mask = (input) => buttons.reduce((v, k, i) => (input[k] ? v | (1 << i) : v), 0)

function apply(sim, side, op) {
  if (op < 0) return sim.press(presses[-op - 1], side)
  const pad = {}
  for (let i = 0; i < buttons.length; i++) if (op & (1 << i)) pad[buttons[i]] = true
  sim.hold(pad, side)
  return true
}

// Preserve fighter identities (pose caches) and shared references (grabs,
// combo cancels and projectiles). Move definitions are immutable singletons.
function restore(dst, src) {
  const seen = new Map([
    [src, dst],
    [src.fighters, dst.fighters],
  ])
  for (let i = 0; i < 2; i++) seen.set(src.fighters[i], dst.fighters[i])
  function copy(obj) {
    if (!obj || typeof obj !== 'object') return obj
    if (seen.has(obj)) return seen.get(obj)
    const out = Array.isArray(obj) ? [] : {}
    seen.set(obj, out)
    assign(out, obj)
    return out
  }
  function assign(out, obj) {
    for (const k of Object.keys(out)) if (!(k in obj)) delete out[k]
    for (const k of Object.keys(obj)) {
      if (k === 'emit') continue
      out[k] = k === 'm' ? obj[k] : copy(obj[k])
    }
  }
  assign(dst, src)
  for (let i = 0; i < 2; i++) {
    assign(dst.fighters[i], src.fighters[i])
    inertia.restore(dst.fighters[i], src.fighters[i])
  }
}

function create(Duel, view, settings) {
  const { side, serial, send, emit } = settings
  const hits = [0, 0]
  const events = []
  const fixed = new Duel({
    mode: 'local',
    hero: view.fighters[0].id,
    rival: view.fighters[1].id,
    emit(e) {
      if (e.type === 'hit') hits[e.i] = Math.max(hits[e.i], e.combo || 1)
      events.push(e)
    },
  })
  view.emit = () => {}
  let frame = -60,
    head = 0,
    seq = 0,
    queue = [],
    pending = [],
    lastMask = 0,
    finish = null
  let active = true,
    acc = 0
  const available = () => active && frame >= 0 && !fixed.over
  function push(op) {
    if (!available() || queue.length >= 32) return false
    queue.push(op)
    return apply(view, side, op)
  }
  function flush() {
    if (!available() || !queue.length) return
    const packet = { type: 'input', serial, seq: ++seq, ops: queue }
    queue = []
    pending.push(packet)
    send(packet)
  }
  function reconcile() {
    restore(view, fixed)
    for (const msg of pending) for (const op of msg.ops) apply(view, side, op)
    for (const op of queue) apply(view, side, op)
    const at = frame * 4
    head = Math.max(at, Math.min(head, at + 10))
    if (head > at) view.update((head - at) / 120)
  }
  function tick(msg, replay = false) {
    if (msg.serial !== serial || msg.frame <= frame) return
    // A reconnect can skip the tail of the countdown. It has no inputs, and
    // the first replayable simulation tick is always 1.
    if (msg.frame > 0 && msg.frame !== Math.max(0, frame) + 1) throw Error('对战帧中断')
    frame = msg.frame
    if (frame <= 0) return
    pending = pending.filter((m) => m.seq > msg.ack[side])
    for (let i = 0; i < 2; i++) for (const op of msg.ops[i] || []) apply(fixed, i, op)
    fixed.update(1 / 30)
    if (!finish && fixed.over) {
      finish = {
        tick: frame,
        winner: fixed.over.winner,
        hp: fixed.fighters.map((f) => Math.round(f.hp)),
        hits: hits.slice(),
      }
    }
    if (msg.ops[0] || msg.ops[1] || head < frame * 4 || finish?.tick === frame) reconcile()
    if (!replay) for (const e of events) emit(e)
    events.length = 0
    if (finish && frame === finish.tick + 54) send({ type: 'result', serial, report: finish })
  }
  function advance(dt) {
    flush()
    if (!active || frame < 0) return
    acc += dt * 120
    const steps = Math.min(Math.floor(acc + 1e-6), frame * 4 + 10 - head)
    acc -= Math.floor(acc + 1e-6)
    if (steps > 0) {
      view.update(steps / 120)
      head += steps
    }
  }
  function pause() {
    active = false
    pending = []
    queue = []
    lastMask = 0
    if (frame >= 0) reconcile()
  }
  return {
    side,
    serial,
    tick,
    advance,
    pause,
    flush,
    available,
    hold(input) {
      const op = mask(input)
      if (!available() || op === lastMask) return
      lastMask = op
      push(op)
    },
    press(key) {
      const i = presses.indexOf(key)
      return i >= 0 && push(-1 - i)
    },
    resume() {
      active = true
      if (finish && frame >= finish.tick + 54) send({ type: 'result', serial, report: finish })
    },
    get frame() {
      return Math.max(0, frame)
    },
    get intro() {
      return Math.max(0, -frame / 30)
    },
    get elapsedKO() {
      return finish ? (frame - finish.tick) / 30 : 0
    },
    get confirmed() {
      return fixed
    },
  }
}
module.exports = { create, buttons, presses }
