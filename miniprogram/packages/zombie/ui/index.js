const { Surface } = require('./surface')
const { city, room } = require('./city')
const { field } = require('./field')
const { pad } = require('./pad')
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
    this.stick = null
  }
  render(run, role, time) {
    const p = this.paint
    p.begin(time, role, run)
    views[run.screen](p, run, run.state, this.stick)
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
    for (const { id, x, y } of touches) {
      if (kind === 'start') {
        const button = this.paint.hit(x, y)
        if (button) {
          const instant = ['dash', 'cast', 'cast2', 'swap', 'tactic', 'ultimate'].includes(button.cmd)
          this.fingers.set(id, { button, screen: run.screen, instant })
          if (instant) dispatch(button.cmd, button.v)
        } else if (run.screen === 'field' && !this.stick) {
          const near = Math.hypot(x - pad.x, y - pad.y) < pad.reach
          this.fingers.set(id, { x: near ? pad.x : x, y: near ? pad.y : y })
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
        k = Math.max(pad.travel, len)
      // Follow an overextended thumb so a short reverse drag changes direction
      // immediately instead of requiring a return to the original touch point.
      if (len > pad.travel) {
        finger.x = x - (dx / len) * pad.travel
        finger.y = y - (dy / len) * pad.travel
      }
      const vector =
        end || len < 4 ? [0, 0] : [Math.round((dx / k) * 100) / 100, Math.round((dy / k) * 100) / 100]
      const last = this.stick
      this.stick = end ? null : vector
      if (!last || last[0] !== vector[0] || last[1] !== vector[1])
        dispatch(role === 1 ? 'move2' : 'move', ...vector)
    }
  }
  cancel() {
    this.fingers.clear()
    this.stick = null
  }
  dispose() {
    this.cancel()
    this.paint.dispose()
  }
}
module.exports = { Display }
