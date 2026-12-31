'use strict'

const {
  width,
  stageHeight,
  ratio,
  topY,
  floorY,
  poles,
  pole,
  side,
  bugX,
  anchorX,
  tau,
  clamp,
  twinkle,
  saturate,
  mix,
  sweep,
  span,
  linear,
  clayPainter,
} = require('./paint-tools')
const { skin, scene: sceneArt } = require('../../utils/atelier-skins')
const { drawBug, drawClock, plush, drawPanda } = require('./paint-actors')
const { drawPrize, drawWordmark } = require('./paint-title')
const { blade, branch, stalk, vista, edge, playfield, lobbyStalk, flight } = require('./paint-forest')
const { slipstream, brush, effect } = require('./paint-effects')

const lobby = (c) => lobbyStalk(c, 0)

function bambooScale(c, unitY, pivot) {
  c.translate(0, pivot)
  // 特长屏保留竹竿上下出血，其余机型保持竹节等比。
  c.scale(1, Math.max(0.82, unitY))
  c.translate(0, -pivot)
}

// 仅缓存远景、前景、竹竿和小字标。大厅与对局共用一张竹竿画布，
// 不保留逐帧动画。离屏 2D 不可用或 drawImage 失败时，同帧在主画布绘制。
function createLayers(canvas, c, native, unitY) {
  const layers = new Map()
  const density = Math.min(2, Math.max(1, Math.ceil(canvas.width / width)))
  let enabled = !!(native && native.createOffscreenCanvas && c.drawImage)
  function release() {
    for (const { surface } of layers.values()) {
      try {
        surface.width = 1
        surface.height = 1
      } catch {
        /* 已被平台回收。 */
      }
    }
    layers.clear()
  }
  function render(target, source) {
    target.save()
    if (source === lobby || source === playfield) bambooScale(target, unitY, source === lobby ? 382 : 352)
    source(target)
    target.restore()
  }
  function surfaceFor(source) {
    const slot = source === lobby ? playfield : source
    let layer = layers.get(slot)
    if (!layer) {
      const label = source === drawWordmark
      const w = (label ? 300 : width) * density,
        h = (label ? 92 : stageHeight) * density
      const surface = native.createOffscreenCanvas({ type: '2d', width: w, height: h })
      if (!surface || surface === canvas) throw new Error('无法创建离屏画布')
      layer = { surface }
      layers.set(slot, layer)
      if (surface.width !== w) surface.width = w
      if (surface.height !== h) surface.height = h
      layer.ctx = surface.getContext('2d')
    }
    if (layer.source !== source) {
      const target = layer.ctx
      target.clearRect(0, 0, layer.surface.width, layer.surface.height)
      target.save()
      target.scale(density, density)
      render(target, source)
      target.restore()
      layer.source = source
    }
    return layer.surface
  }
  function draw(source, x = 0, y = 0, w = width, h = stageHeight, dx = x, dy = y, dw = w, dh = h) {
    if (enabled) {
      try {
        const surface = surfaceFor(source)
        c.drawImage(surface, x * density, y * density, w * density, h * density, dx, dy, dw, dh)
        return
      } catch {
        enabled = false
        release()
      }
    }
    c.save()
    c.beginPath()
    c.rect(dx, dy, dw, dh)
    c.clip()
    c.translate(dx, dy)
    c.scale(dw / w, dh / h)
    c.translate(-x, -y)
    render(c, source)
    c.restore()
  }
  return { draw, release }
}

function navigation(c, layers, intro, unitY, title, scenic) {
  const inGame = intro > 0
  const h = inGame ? 142.74 : 120.9
  const stops = scenic
    ? [[0, '#e1f6ff'], [.32, 'rgba(225,246,255,.76)'], [1, 'rgba(225,246,255,0)']]
    : inGame
    ? [
        [0, '#e1f6ff'],
        [0.52, '#daefff'],
        [0.81, '#cceaff'],
        [1, 'rgba(204,234,255,0)'],
      ]
    : [
        [0, 'rgba(225,246,255,.98)'],
        [0.31, 'rgba(221,245,255,.75)'],
        [1, 'rgba(223,244,255,0)'],
      ]
  c.fillStyle = linear(c, 0, 0, 0, h, stops)
  c.fillRect(0, 0, width, h)
  if (intro >= 0.323) return
  const fade = sweep(intro / 0.323),
    move = sweep(intro / 0.576)
  const size = (1 - 0.14 * move) * Math.min(1, 1.15 / unitY)
  c.save()
  c.globalAlpha = 1 - fade
  c.translate(195, 149.4 - 23.4 * move)
  c.scale(size, size * unitY)
  if (!title || title === '熊猫咚咚') {
    layers.draw(drawWordmark, 0, 0, 300, 92, -150, -46)
  } else {
    // 管理员修改开场标题时，保留原字标的白色描边和蓝色渐变。
    c.font = 'bold 60px sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.lineWidth = 9
    c.strokeStyle = 'white'
    c.fillStyle = clayPainter(c).wash(0, -30, 0, 30, '#418cff', '#274ec3')
    const scale = Math.min(1, 294 / c.measureText(title).width)
    c.scale(scale, scale)
    c.strokeText(title, 0, 0)
    c.fillText(title, 0, 0)
  }
  c.restore()
}

function logicSpace(c) {
  c.scale(ratio, ratio)
  c.translate(0, -topY)
}

function createPainter(canvas, engine, options = {}) {
  const c = canvas.getContext('2d')
  if (!c) throw new Error('无法启动 2D 画布')
  let layers = null,
    unitY = 1,
    closed = false
  function destroy() {
    closed = true
    if (layers) layers.release()
    layers = null
  }
  function paint() {
    if (closed || !canvas.width || !canvas.height || !engine.game) return
    const scaleX = canvas.width / width,
      scaleY = canvas.height / stageHeight
    if (!layers || unitY !== scaleX / scaleY) {
      if (layers) layers.release()
      unitY = scaleX / scaleY
      layers = createLayers(canvas, c, options.native, unitY)
    }
    c.save()
    c.scale(scaleX, scaleY)
    const { game, clock = 0, intro = 1, cheer = 0, impact = 0, started } = engine
    const lively = engine.allowedAnim()
    const t = lively ? clock : 1,
      a = game,
      m = a.motion,
      k = sweep(intro),
      s = side(a.lane)
    const extra = cheer > 0 ? Math.sin(cheer * Math.PI) : 0
    const phase = m ? engine.motionStage(m) : 0
    const route = m?.pose === 'jump' ? engine.transfer(m, phase) : null
    const springAt = route ? (route.wrap ? 0.728 : 0.691) : 0
    const catching =
      route && lively ? span(phase, springAt - 0.03, springAt + 0.071) * (1 - span(phase, springAt + 0.071, 1)) : 0
    const recoil = route && lively ? Math.sin(Math.PI * span(phase, 0.105, 0.436)) : 0
    const stemShift = (i) => {
      if (!route || !lively) return 0
      const launch = i === Math.floor(m.l / 2) ? -(route.wrap ? 0.6 : 1.46) * recoil : 0
      const take =
        i === Math.floor(m.target / 2)
          ? (route.wrap ? 1.74 : 3.45) * catching * Math.cos((phase - springAt - 0.055) * 13.5)
          : 0
      return (launch + take) * route.dir
    }
    const landed = lively && impact > 0 ? a.effects.find((e) => e.b !== null && e.age < 0.33) : null
    const elapsed = landed ? landed.age : 0
    const energy = landed ? (landed.b ? 1.22 : 1) : 0
    const powerIn = energy * (0.53 + 0.47 * sweep(elapsed / 0.036)) * (1 - sweep((elapsed - 0.058) / 0.265))
    const zoom = 1 + 0.062 * powerIn
    const center = landed
      ? { x: clamp(74, landed.x * ratio, 316), y: clamp(170, (landed.y - topY - 12) * ratio, 635) }
      : { x: 195, y: 390 }
    const kick = powerIn * Math.exp(-elapsed * 7.2)
    const shake = kick * (Math.sin(78 * elapsed + 0.26) * 7.6 + Math.cos(129 * elapsed) * 1.8)
    const dx = clamp(390 * (1 - zoom), center.x * (1 - zoom) + kick * Math.sin(96 * elapsed) * 3.7, 0)
    const dy = clamp(stageHeight * (1 - zoom), center.y * (1 - zoom) + shake, 0)
    c.save()
    c.translate(dx, dy)
    c.scale(zoom, zoom)
    const { draw } = layers
    if (k < 1) {
      c.fillStyle = '#c5eeff'
      c.fillRect(0, 0, width, stageHeight)
    }
    const coat = skin(canvas)
    if (!sceneArt(c,coat,0,0,width,stageHeight,unitY)) draw(vista, 0, 0, width, stageHeight, 0, 0, width, mix(680, stageHeight, k))
    if (coat?.index===3 && lively && landed) {
      const u=elapsed/.33
      for(let i=0;i<18;i++) {
        const a=i*Math.PI/9, r=(28+24*(i%2))*Math.sqrt(u)
        twinkle(c,center.x+r*Math.cos(a),center.y+r*Math.sin(a),4*(1-u),['#ffe994','#ff9069','#ffb7dc'][i%3])
      }
    }
    for (let i = 0; i < 13; i++) {
      const x = 23 + ((68.8 * i) % 370) + 5 * Math.sin(t * 1.6 + i),
        y = ((i * 131 + t * 9) % mix(427, 530, k)) + 115
      if (i % 3 === 1) {
        c.save()
        c.globalAlpha = 0.66
        blade(c, x, y, 11 + i, 4 + i * 0.45, i + Math.sin(t * 1.02), 3)
        c.restore()
      } else twinkle(c, x, y, 2.3 + 1.7 * Math.sin(t * 2.8 + i), 'rgba(255,254,244,0.87843)')
    }
    if (k === 0) draw(lobby)
    else if (k === 1) {
      const flex = landed ? Math.sin(65 * elapsed) * energy * Math.exp(-elapsed * 10) : 0
      if (Math.abs(flex) > 0.01 || catching > 0.001 || recoil > 0.001) {
        const poleIndex = Math.floor(a.lane / 2)
        for (let i = 0; i < 3; i++) {
          const x = i === 0 ? 0 : i === 1 ? 134 : 256,
            w = i === 1 ? 122 : 134
          const sway = (landed && i === poleIndex ? flex * landed.s * 5.2 : 0) + stemShift(i)
          c.save()
          c.translate(sway, -Math.abs(sway) * 0.43)
          draw(playfield, x, 0, w)
          c.restore()
        }
      } else draw(playfield)
    } else {
      c.save()
      bambooScale(c, unitY, mix(382, 352, k))
      for (const j of [0, 2]) {
        const xx = 195 + (poles[j] * ratio - 195) * (1 + 1.6 * (1 - k))
        for (let z = 0; z < 7; z++)
          branch(c, xx, 184 + 81 * z + [-12, 17, 0][j], (z + j) % 2 ? 1 : -1, 0.31, -0.14)
        stalk(c, xx, 352, 0, 11.4, [49, 136, -10][j])
      }
      lobbyStalk(c, k)
      c.restore()
    }
    if (k < 0.98) {
      c.save()
      c.globalAlpha = 1 - sweep(k * 1.44)
      c.save()
      c.translate(0, 246)
      c.scale(1, unitY)
      c.translate(0, -246)
      flight(c, t, extra)
      c.restore()
      twinkle(c, 119, 223, 7 + 1.8 * Math.sin(3 * t), '#ffbf24')
      twinkle(c, 104, 230, 4, '#fff')
      twinkle(c, 336, 344, 8 + Math.sin(t * 2.7), '#ffffff')
      c.restore()
    }
    draw(edge, 0, 0, width, 290, 0, 16 * k)
    draw(edge, 0, 290, width, 500, 0, 290 - (coat?.img ? 0 : 79 * (1 - k)))
    if (k > 0.34) {
      c.save()
      logicSpace(c)
      c.globalAlpha = sweep((k - 0.34) / 0.66)
      if (a.pickup) {
        const p = a.pickup,
          x = bugX(p.l) + stemShift(Math.floor(p.l / 2)) / ratio,
          y = p.y + Math.sin(t * 3) * 1.4
        c.save()
        c.translate(x, y)
        c.scale(1.12, 1.12 * unitY)
        c.fillStyle = clayPainter(c).bloom(
          0,
          0,
          16,
          'rgba(255,244,174,0.99608)',
          'rgba(255,244,149,0.7098)',
          'rgba(255,234,102,0)'
        )
        c.fillRect(-16, -16, 32, 32)
        drawClock(c, 0, 0, t)
        twinkle(c, -9, -6, 1.55 + 0.74 * Math.sin(t * 4), '#fff')
        c.restore()
      }
      for (const b of a.bugs) {
        if (b.off) continue
        c.save()
        c.translate(bugX(b.l) + stemShift(Math.floor(b.l / 2)) / ratio, b.y)
        c.scale(1.12, 1.12 * unitY)
        c.globalAlpha *= saturate(Math.min((b.y - 72) * 0.1, (floorY + 1 - b.y) * 0.083))
        drawBug(c, 0, 0, t + b.l * 0.18, b.t)
        c.restore()
      }
      if (!started) {
        c.save()
        c.lineJoin = c.lineCap = 'round'
        c.translate(91.5, 165 + 1.7 * Math.sin(t * 4))
        c.scale(1, unitY)
        for (let i = 0; i < 2; i++) {
          c.beginPath()
          c.moveTo(-3.9, 0)
          c.lineTo(0, 3.2)
          c.lineTo(3.9, 0)
          c.strokeStyle = '#fff'
          c.lineWidth = 4
          c.stroke()
          c.strokeStyle = i ? '#2d5bff' : '#709bff'
          c.lineWidth = 2.25
          c.stroke()
          c.translate(0, 5.2)
        }
        c.restore()
      }
      for (const e of a.effects) {
        c.save()
        c.translate(0, e.y)
        c.scale(1, unitY)
        c.translate(0, -e.y)
        effect(c, e, t, lively)
        c.restore()
      }
      c.restore()
    }
    let x = route ? route.x : anchorX(a.lane)
    if (route && lively) {
      const dir = route.dir
      const t0 = phase - springAt
      if (t0 > 0 && t0 < 0.302) {
        const fade = saturate(t0 / 0.302),
          p = 1 - (1 - fade) ** 2
        const px = pole(m.target) * ratio + stemShift(Math.floor(m.target / 2))
        const py = ((m.caught ?? m.y) - topY) * ratio + (m.diagonal ? (m.run?.dir === -1 ? -2 : 13) : 10)
        c.save()
        c.globalAlpha = (1 - sweep(fade)) * (m.wrap ? 0.56 : 0.94)
        for (let j = 0; j < 3; j++) {
          const theta = (-0.89 + 0.78 * j) * dir
          const r = 10 + p * (j === 1 ? 27 : 20)
          const xx = px + dir * Math.cos(theta) * r,
            yy = py + Math.sin(theta) * r + 5 * p * p
          if (j === 1) twinkle(c, xx, yy, 3.8, '#fffcda')
          else blade(c, xx, yy, 10 + 3 * j, 4, theta + dir * 2.8 * p, j === 0 ? 3 : 0)
        }
        c.restore()
      }
      if (!m.wrap && phase > 0.19 && phase < 0.69) {
        const u = (phase - 0.19) / 0.5
        c.save()
        c.translate(x, (a.y - topY) * ratio)
        c.scale(dir, 1)
        c.globalAlpha = 0.88 * Math.sin(Math.PI * u)
        const { path: P, wash: L } = clayPainter(c)
        P(
          (p) => {
            p.moveTo(-18, -11)
            p.quadraticCurveTo(-36, -17, -57, 8)
            p.quadraticCurveTo(-38, -11, -18, -11)
          },
          L(-57, 0, -18, 0, 'rgba(255,255,255,0)', '#fff', 'rgba(255,255,255,0.86667)')
        )
        P(
          (p) => {
            p.moveTo(-24, 5)
            p.quadraticCurveTo(-38, 0, -57, 20)
            p.quadraticCurveTo(-38, 5, -24, 5)
          },
          L(-57, 0, -18, 0, 'rgba(255,255,255,0)', '#fff', 'rgba(255,255,255,0.86667)')
        )
        c.restore()
      }
    }
    const hurt = a.guard > 1.12,
      pre = m?.pose === 'slide' && m.elapsed < m.prep
    const returning = m?.pose === 'recoil',
      bouncing = returning && m.win
    const climbing = m?.pose === 'climb',
      sliding = m?.pose === 'slide',
      heading = -s
    const gait = climbing ? engine.climbCycle(m, phase) : route ? engine.crossingPose(m, phase) : null
    const slide = sliding ? engine.downhill(m, phase) : returning ? engine.regrip(m, phase) : null
    const ground = slide || gait
    if (ground) x += s * ground.shift
    const pose = hurt
      ? 'hurt'
      : pre
        ? 'brace'
        : returning
          ? m.win
            ? phase < 0.13
              ? 'slide'
              : phase < 0.85
                ? 'jump'
                : 'idle'
            : 'idle'
          : route
            ? route.wrap || phase < 0.184 || phase > 0.862
              ? 'idle'
              : 'jump'
            : m?.pose || 'idle'
    if (lively && sliding && !pre) {
      c.save()
      logicSpace(c)
      slipstream(c, x / ratio, a.y, phase * 0.83)
      c.restore()
      brush(c, pole(m.l) * ratio, (a.y - topY) * ratio, heading, phase, span(phase, 0, 0.3))
    }
    c.save()
    const z = mix(Math.min(1, 1.12 / unitY), 0.303, k) * (route && lively ? route.closeness : 1)
    let squash = 0,
      tilt = 0,
      power = 0
    if (ground) {
      tilt = ground.tilt
      squash = ground.squash
      if (bouncing && lively) {
        const load = span(elapsed, 0, 0.043) * (1 - span(phase, 0, 0.32))
        squash = mix(squash, (m.gold ? 0.262 : 0.227) * Math.exp(-phase * 4.1) * Math.cos(phase * 12.7), load)
        tilt += 0.18 * Math.sin(phase * tau)
        power = Math.cos(phase * tau) * (1 - phase)
      }
      if (engine.reducedMotion) {
        tilt *= 0.33
        squash *= 0.36
      }
    }
    if (route) {
      tilt = heading * tilt + (lively ? route.tilt : 0)
      squash += lively ? route.squash : 0
    }
    const bob = bouncing ? Math.max(0, squash) * 30 : 0
    c.translate(mix(164, x, k), mix(382 - 6 * extra, (a.y - topY) * ratio + bob, k))
    if (a.guard > 0 && !hurt && Math.floor(a.age * 10) % 2 && !engine.reducedMotion) c.globalAlpha = 0.51
    const rot = route ? tilt : heading * tilt
    const sx = z * (1 + squash * 0.75),
      sy = z * (1 - squash)
    c.scale(1, unitY)
    c.rotate(rot)
    c.scale(sx, sy)
    const air = route ? route.open : bouncing ? span(phase, 0.035, 0.34) * (1 - span(phase, 0.44, 1)) : 0
    const grip = 1 - sweep(air)
    const rig = route
      ? { ...route }
      : {
          yaw: heading * grip,
          arm: heading * grip,
          leg: heading * grip,
          trail: heading * (1 - 0.42 * air),
          look: heading * grip,
        }
    if (bouncing && phase > 0.44) {
      rig.arm = heading * span(phase, 0.44, 0.806)
      rig.leg = heading * span(phase, 0.577, 0.979)
    }
    if (ground) {
      rig.gait = gait || slide?.gait
      rig.focus = ground.focus || 0
      rig.nod = ground.nod + (route?.nod || 0)
      rig.glide = ground.glide || 0
      rig.brake = ground.brake || 0
      rig.flutter = ground.flutter || 0
      // 把竹竿上的抓握点逆变换到熊猫身体的局部坐标。
      const plant = (cx, cy, dx, dy) => {
        const X = ground.shift + (cx + dx) * 0.303,
          Y = (cy + dy) * 0.303 - bob
        const cs = Math.cos(rot),
          sn = heading * Math.sin(rot)
        return [clamp(-37, (X * cs + Y * sn) / sx - cx, 47), clamp(-54, (Y * cs - X * sn) / sy - cy, 46)]
      }
      ;[rig.handX, rig.handY] = plant(113, 34, ground.handX, ground.handY)
      ;[rig.footX, rig.footY] = plant(96, 113, ground.footX, ground.footY)
      if (rig.gait) {
        const g = rig.gait
        const farPoint = (base, y, reach, up) => {
          const X = ground.shift * g.active + (base + reach) * 0.303,
            Y = (y + up) * 0.303 - bob
          const cs = Math.cos(rot),
            sn = heading * Math.sin(rot)
          return [(X * cs + Y * sn) / sx, (Y * cs - X * sn) / sy]
        }
        ;[rig.backHandX, rig.backHandY] = farPoint(65, 30, 57 * g.active - 15 * g.backPalm, g.otherHand)
        ;[rig.backFootX, rig.backFootY] = farPoint(60, 116, 58 * g.active - 16 * g.backHeel, g.otherFoot)
      }
    }
    if (route) {
      const latch = (isHand) => {
        const goal = phase < 0.46 ? m.l : m.target
        const going = goal === m.target
        const h = -side(goal),
          pos = pole(goal) * ratio + stemShift(Math.floor(goal / 2))
        const baseY = isHand ? 34 : 113,
          baseX = isHand ? 113 : 96
        const ax = gait ? (isHand ? gait.handX : gait.footX) : 0
        const ay = gait ? (isHand ? gait.handY : gait.footY) : 0
        const vx = pos - x + h * ((baseX + ax) * 0.303 - 32.2),
          vy = (((m.rail ?? m.y) - a.y) * ratio) / unitY + (baseY + ay) * 0.303
        const gate = going
          ? span(phase, isHand ? 0.55 : 0.76, isHand ? 0.695 : 0.886)
          : 1 - span(phase, 0.117, 0.32)
        const dx = ((vx * Math.cos(rot) + vy * Math.sin(rot)) * h) / sx - baseX
        const dy = (-vx * Math.sin(rot) + vy * Math.cos(rot)) / sy - baseY
        return [clamp(-37, dx, 47) * gate, clamp(-54, dy, 46) * gate]
      }

      ;[rig.handX, rig.handY] = latch(true)
      ;[rig.footX, rig.footY] = latch(false)
    }
    if (coat?.actor && k<.06) coat.actor(c,0,8,310,t,heading<0,extra)
    else {
      // The original contact rig owns the hand and foot positions on the poles.
      if (coat?.index===2) {
        const wind=12*Math.sin(t*5)+34*air
        c.save();c.scale(heading,1)
        const cloth=c.createLinearGradient(0,0,-195,120)
        cloth.addColorStop(0,'#ff7031');cloth.addColorStop(.57,'#b81713');cloth.addColorStop(1,'#fc4922')
        c.beginPath();c.moveTo(23,12);c.quadraticCurveTo(-82,25,-189,74-wind)
        c.quadraticCurveTo(-135,87-wind,-175,135-wind);c.bezierCurveTo(-98,105,-81,155,-20,86)
        c.closePath();c.fillStyle=cloth;c.fill();c.strokeStyle='#ffbd49';c.lineWidth=5;c.stroke();c.restore()
      }
      plush(c, t, pose, 1 - k, extra, heading * power, air, rig)
    }
    c.restore()
    c.restore()
    navigation(c, layers, intro, unitY, options.title, coat?.img)
    c.restore()
  }
  return { paint, destroy }
}

module.exports = { createPainter, drawBug, drawClock, drawPanda, drawPrize, drawWordmark }
