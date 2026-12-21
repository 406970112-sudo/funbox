const { Surface } = require('./surface')
const { city, room } = require('./city')
const { field } = require('./field')
const { loot, bag, upgrade, builds, pause } = require('./panels')

const views = {
  field,
  atlas: city,
  inside: room,
  bag,
  upgrade,
  bossPick: upgrade,
  story: loot,
  dig: loot,
  reward: loot,
  found: loot,
  build: builds,
  pause,
  mission: pause,
  confirm: pause
}
class Display {
  constructor(canvas, art, create) {
    this.paint = new Surface(canvas, art, create)
    this.fingers = new Map()
    this.sticks = [null, null]
  }
  render(run, role, time) {
    const p = this.paint
    p.begin(time, role, run)
    views[run.screen](p, run, run.state, this.sticks)
    if (run.screen !== 'field') {
      if (run.screen !== 'inside' && run.msg) p.toast(run.msg)
      if (role === 1 && run.screen !== 'pause' && run.screen !== 'mission') {
        p.targets.length = 0
        p.ribbon('2P · 等待队长操作', 195, run.screen === 'atlas' ? 111 : 75, 181, 27, '#1d3667', '#fff', 14)
        p.button(12, 13, 77, 38, '‹ 离队', 'leave', null, 'dark', 15)
      }
    }
  }
  touch(kind, touches, run, role, dispatch) {
    const duel = run.config.twin && !run.config.online
    for (const { id, x, y } of touches) {
      if (kind === 'start') {
        const button = this.paint.hit(x, y)
        if (button) {
          const instant = ['dash', 'cast', 'cast2', 'swap', 'tactic', 'ultimate'].includes(button.cmd)
          this.fingers.set(id, { button, screen: run.screen, instant })
          if (instant) dispatch(button.cmd, button.v)
        } else if (run.screen === 'field') {
          const seat = role === 1 || (duel && x >= 195) ? 1 : 0
          if (this.sticks[seat]) continue
          const center = seat === 1 && duel ? 316 : 75
          const pad = Math.hypot(x - center, y - 686) < 75
          this.fingers.set(id, { seat, x: pad ? center : x, y: pad ? 686 : y })
        }
      }
      const finger = this.fingers.get(id)
      if (!finger) continue
      const end = kind === 'end' || kind === 'cancel'
      if (end) this.fingers.delete(id)
      if (finger.button) {
        if (kind === 'end' && !finger.instant && finger.screen === run.screen) {
          const { button: b } = finger
          if (x >= b.x - 7 && x <= b.x + b.w + 7 && y >= b.y - 7 && y <= b.y + b.h + 7) dispatch(b.cmd, b.v)
        }
        continue
      }
      const dx = x - finger.x,
        dy = y - finger.y,
        len = Math.hypot(dx, dy),
        k = Math.max(38, len)
      const vector =
        end || len < 4 ? [0, 0] : [Math.round((dx / k) * 100) / 100, Math.round((dy / k) * 100) / 100]
      const last = this.sticks[finger.seat]
      this.sticks[finger.seat] = end ? null : vector
      if (!last || last[0] !== vector[0] || last[1] !== vector[1])
        dispatch(finger.seat ? 'move2' : 'move', ...vector)
    }
  }
  cancel() {
    this.fingers.clear()
    this.sticks = [null, null]
  }
  dispose() {
    this.cancel()
    this.paint.dispose()
  }
}
module.exports = { Display }
