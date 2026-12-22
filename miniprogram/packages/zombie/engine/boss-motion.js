'use strict'

const { drawFrame } = require('./canvas')
const { sin, cos, PI } = Math
const smooth = (v) => {
  const x = Math.min(1, Math.max(0, v))
  return x * x * (3 - 2 * x)
}

// age = 0 是命中或投掷时刻。先慢后快地抬手，在判定前完成挥动，最后松开关节回到待机。
function bossMotion(form, age, windup, { side = 1, hold = 0, recovery = 0.3, angle } = {}) {
  const swing = Math.min(windup * 0.44, 0.17)
  const forward = smooth(1 + age / swing)
  const wind = smooth((age + windup) / (windup - swing)) * (1 - forward)
  const hit = forward * (1 - smooth((age - hold - recovery * 0.15) / (recovery * 0.85)))
  return { form, side, angle, wind, hit }
}

const idle = { form: '', side: 1, wind: 0, hit: 0 }

function soloMotion(e, now) {
  const s = e.pose
  if (e.fallen) return idle
  if (s.volley) {
    for (const beat of s.volley) {
      const age = now - beat.at
      if (age >= -beat.windup && age <= beat.recovery) return bossMotion(beat.form, age, beat.windup, beat)
    }
  }
  if (e.cast) {
    const b = e.cast
    return bossMotion(b.form, -b.t, b.total, b)
  }
  const age = now - s.shot
  if (age < 0.3) return bossMotion(s.attack, age, 0.3, { angle: s.aim })
  return idle
}

// 关节位置使用原图坐标，面向左。脚底、影子与场地判定不跟随上身前冲。
function drawBoss(game, id, e, size, facing, motion = idle, stunned = false, time = game.elapsed) {
  const { c, art, oval, stitch, glint } = game
  const parts = art.bossParts?.(id)
  if (!parts) return game.sprite(140 + id, 0, 0, size)
  const { form, wind, hit, side } = motion
  const s = e.pose
  const walk = stunned ? 0 : s.gait
  const step = sin(s.cad) * walk
  const hurt = Math.max(0, e.hit / 0.13)
  const droop = stunned ? 1 : 0
  const breath = sin(time * 3.6)
  const power = wind + hit
  const dark = '#281327'
  const grab = form === 'grab'
  const forward = Math.abs(cos(motion.angle ?? 0))
  const down = sin(motion.angle ?? 0)

  function part(frame, x, y, dx = 0, dy = 0, angle = 0, sx = 1, sy = sx) {
    c.save()
    c.translate(x + dx, y + dy)
    c.rotate(angle)
    c.scale(sx, sy)
    const left = frame.left - x,
      top = frame.top - y
    drawFrame(c, frame, left, top, frame.width, frame.height)
    if (hurt > 0.71) {
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha *= hurt * 0.22
      drawFrame(c, frame, left, top, frame.width, frame.height)
    }
    c.restore()
  }
  function pivot(x, y, dx, dy, turn) {
    c.translate(x + dx, y + dy)
    c.rotate(turn)
    c.translate(-x, -y)
  }

  function iron() {
    const both = form === 'ring' || form === 'fan'
    const jab = form === 'punch' || form === 'fan' || grab
    const tilt = 0.09 * step + 0.075 * hurt + 0.14 * wind - (jab ? 0.12 : 0.19) * hit - 0.13 * droop
    const sink = 3 * breath - 9 * Math.abs(step) + 17 * droop + (both ? 22 : 12) * hit - 9 * wind
    // 双足交替落地，出拳时支撑腿始终留在原地。
    for (const i of [-1, 1]) {
      const lift = Math.max(0, cos(s.cad) * i) * walk
      stitch(128 + i * 35, 191 + sink, 128 + i * (50 + step * 10), 222 - lift * 17, 40, '#392f52', dark, 4)
      part(
        i < 0 ? parts.boot : parts.backBoot,
        i < 0 ? 90 : 168,
        198,
        i * (step * 14 + 4 * power),
        -18 * lift + 5 * step * i * s.stepY,
        -i * step * 0.22
      )
    }
    pivot(130, 199, 7 * hurt + 6 * wind - hit * 13, sink, tilt)
    oval(126, 189, 66, 30, '#3f2f51', dark, 5)
    oval(171, 116, 41, 65, '#ec7420', dark, 5)
    part(parts.trunk, 125, 175)
    oval(180, 124, 30, 53, '#fe8c2d', dark, 4)
    stitch(177, 94, 175, 154, 12, '#ffdca1', null)
    for (const i of [-1, 1]) {
      const active = both || side === i
      const up = active ? wind : -wind * 0.18
      const strike = active ? hit : -hit * 0.16
      const x = i < 0 ? 38 : 201,
        y = i < 0 ? 157 : 133
      const dx = (jab ? 31 : 26 * i) * up - (both ? -i * 22 : (i > 0 ? 71 : 39) * forward) * strike
      const dy =
        -(jab ? 39 : 96) * up + (jab ? 35 * down + 9 : i < 0 ? 36 : 65) * strike + 24 * droop + i * step * 13
      const ax = x + dx,
        ay = y + dy
      const shoulder = i < 0 ? 63 : 187
      const radius = i < 0 ? 26 : 44
      const elbow = (shoulder + ax) * 0.5 + i * 14
      c.beginPath()
      c.moveTo(shoulder, 104)
      c.quadraticCurveTo(elbow, 78 + ay * 0.5, ax, ay)
      game.stroke(dark, radius + 8)
      game.stroke('#639429', radius)
      game.stroke('#b2d947', radius * 0.77)
      stitch(shoulder - 4, 99, (shoulder + elbow) / 2 - 4, 96 + ay * 0.1, radius * 0.21, '#edff94', null)
      const size = 1 + strike * (jab ? 0.32 : 0.17) + up * 0.07
      part(
        i < 0 ? parts.rearFist : parts.fist,
        x,
        y,
        dx,
        dy,
        i * (up * 0.73 - strike * 0.43 + droop * 0.35),
        size
      )
      if (active && power > 0.08) {
        glint(ax - radius, ay - 18, 18 * power, '#ffac19')
        glint(ax - radius, ay - 18, 10 * power, '#fffcbf')
      }
    }
  }

  function queen() {
    const sow = form === 'pool',
      spread = form === 'spores'
    const lash = form === 'vine' || grab
    const twist = (lash ? side * 0.17 : 0.11) * (wind - hit) - droop * 0.14
    const bob = 6 * breath - 5 * Math.abs(step) + 13 * wind - 10 * hit + 12 * droop
    // 花茎在裙摆后弯曲，花口沿曲线末端移动。封路时交替抽打，喷射时向外展开。
    for (const i of [-1, 1]) {
      const active = lash && (grab ? -1 : side) === i
      const reach = active ? 72 * hit - 28 * wind : spread ? 38 * hit - 36 * wind : 0
      const w = sin(time * 4 + i)
      const x = 131 + i * (107 + reach + 9 * w)
      const y =
        185 +
        i * 18 +
        12 * w +
        25 * droop -
        (active ? 95 * wind : 0) -
        (spread ? 80 * hit : 0) +
        (active && grab ? (down * 86 - 28) * hit : 0)
      c.beginPath()
      c.moveTo(132 + i * 22, 176 + bob)
      c.bezierCurveTo(128 + i * 71, 244, x - i * 22, y - 84 + w * 30, x, y)
      game.stroke(dark, 20)
      game.stroke('#4b9226', 14)
      game.stroke('#9ed52b', 5)
      part(
        parts.bloom,
        24,
        206,
        x - 24,
        y - 206,
        i * (0.28 - 0.25 * w - 0.8 * hit),
        -i * (1 + power * 0.2),
        1 + hit * 0.32
      )
    }
    part(parts.skirt, 133, 236, 4 * step, 0, 0.05 * step, 1 + wind * 0.08, 1 - bob / 127)
    pivot(132, 164, 5 * hurt - 9 * hit, bob, twist)
    oval(138, 133, 30, 19, '#779727', dark, 4)
    oval(78, 94, 32, 21, '#af1351', dark, 3)
    part(
      parts.crown,
      137,
      130,
      0,
      -3 * breath - 8 * hit,
      -0.08 * step + 0.13 * hurt + 0.07 * breath,
      1 + (spread ? 0.25 : 0.1) * wind,
      1 - 0.1 * wind + 0.08 * hit
    )
    part(parts.hand, 164, 167, 0, 0, -0.16 * breath - (sow ? 0.9 : 1.45) * wind + 0.55 * hit)
    part(
      parts.arm,
      106,
      137,
      0,
      0,
      0.1 * breath + (sow ? -0.74 : 0.68) * wind + (sow ? 0.91 : -0.32) * hit - droop * 0.74
    )
    if (spread && power > 0) {
      for (let i = 0; i < 5; i++) {
        const a = (i / 4 - 0.5) * 2.25
        glint(130 + sin(a) * 116, 130 - cos(a) * 105, 14 * power, '#fffe8d')
      }
    }
  }

  function storm() {
    const spin = form === 'spin',
      chain = form === 'chain' || grab,
      bolt = form === 'bolt'
    // 回旋光刃跟随实际光轨倾斜。雷暴先由单极向上引雷，最后两极合拢再张开。
    const sweep = spin ? sin(motion.angle * 2) * hit * facing : 0
    const bank = spin ? sweep * 0.34 : chain ? 0 : (wind - hit) * side * (bolt ? -0.13 : 0.21)
    const rise = bolt ? 17 * wind - 22 * hit : -15 * wind + 9 * hit
    pivot(133, 173, step * 9, 8 * breath + 20 * droop + rise, bank + s.hx * facing * 0.1 - droop * 0.19)
    const tips = []
    for (const i of [-1, 1]) {
      const active = spin || chain || side === i
      const discharge = bolt ? -0.21 : chain ? 1.24 : spin ? 0.69 : 0.98
      const charge = chain ? -0.39 : spin ? 0.72 : bolt ? 0.14 : 0.41
      const turn = 0.06 * breath + (active ? charge * wind + discharge * hit : -0.1 * power) + 0.39 * droop
      const x = 129 + i * (78 + 12 * sweep * i + (spin ? 12 * wind : 0))
      const dx = 11 * cos(turn) + 59 * sin(turn),
        dy = 11 * sin(turn) - 59 * cos(turn)
      const anchor = 116 - (bolt && active ? 46 * hit : 0) + 16 * i * sweep
      const tx = x + i * dx,
        ty = anchor + dy
      tips.push({ x: tx, y: ty })
      stitch(129 + i * 79, 159, x, anchor, 14, '#2e508e', dark, 4)
      part(parts.coil, 47, 116, x - 47, anchor - 116, i * turn, -i, 1)
      if (active && power > 0.05) {
        oval(tx, ty, 18 * power, 18 * power, '#40fcffba')
        glint(tx, ty, power * 24, '#f0ffff')
      }
    }
    if (!stunned) {
      const [a, b] = tips
      c.beginPath()
      c.moveTo(a.x, a.y)
      for (let i = 1; i < 14; i++) {
        const k = i / 14
        c.lineTo(
          a.x + (b.x - a.x) * k,
          a.y + (b.y - a.y) * k - 52 * sin(k * PI) + sin(i * 4.73 + time * 23) * (7 + 7 * power)
        )
      }
      c.lineTo(b.x, b.y)
      game.stroke('#009aff', 8 + 8 * power)
      game.stroke('#acffff', 4 + 4 * power)
      game.stroke('#fff', 2)
    }
    oval(129, 156, 78, 26, '#272047', dark, 4)
    part(parts.pilot, 134, 151, -sweep * 14, 11 * droop - 8 * wind, -bank * 0.8 + hurt * 0.1)
    for (const i of [-1, 0, 1]) {
      const x = 129 + i * 80,
        y = i ? 205 : 245
      const jet = 14 + sin(29 * time + i) * 5 + (spin ? 30 : 17) * power
      if (!stunned) {
        stitch(x, y, x, y + jet, 23, '#3cd6ff8e', null)
        stitch(x, y, x, y + jet * 0.75, 11, '#ecffff', null)
      }
    }
    part(parts.hull, 130, 177)
    const reach = bolt ? 1.18 * hit : spin ? 0.32 * sweep : -0.41 * hit
    part(
      parts.claw,
      107,
      141,
      -10 * wind,
      0,
      -0.09 * breath + 0.56 * wind + reach - 0.53 * droop,
      1 + hit * 0.34
    )
    if (power > 0.08) {
      glint(128, 203, (spin ? 53 : 39) * power, '#5bfcff')
      glint(128, 203, 27 * power, '#fff')
    }
  }
  c.save()
  c.lineCap = c.lineJoin = 'round'
  c.scale((facing * size) / 266, size / 266)
  c.translate(-133, -133)
  if (id === 0) iron()
  else if (id === 1) queen()
  else storm()
  c.restore()
}

module.exports = { bossMotion, drawBoss, soloMotion }
