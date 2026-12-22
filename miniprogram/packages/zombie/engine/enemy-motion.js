'use strict'

// 提前量取自技能预警。近战和喷吐没有预警，只在出手后表现冲量，避免虚报攻击。
const styles = {
  25: 'spit',
  26: 'charge',
  27: 'call',
  28: 'charge',
  29: 'fuse',
  30: 'charge',
  80: 'raise',
  81: 'shoot',
  82: 'raise',
  83: 'shoot',
  84: 'kick',
  85: 'plant',
  86: 'dig',
  87: 'call',
  88: 'plant',
  89: 'raise',
  90: 'raise',
  91: 'throw'
}

function enemyMotion(e, now) {
  if (e.fallen) return
  const s = e.pose,
    age = now - s.shot
  const contact = !e.cast && !e.dash && (s.attack === 'punch' || s.attack === 'land')
  const style = contact ? s.attack : styles[e.n]
  const length = contact ? 0.23 : e.n === 83 ? 0.85 : 0.34
  if (!style || (!e.cast && !e.dash && age >= length)) return
  const prep = e.cast ? Math.max(0, 1 - e.cast.t / e.cast.total) : 0
  const swing =
    e.cast && style !== 'fuse' && style !== 'dig' && style !== 'charge'
      ? Math.max(0, 1 - e.cast.t / 0.1) ** 2
      : 0
  const wind = prep * prep * (3 - 2 * prep) * (1 - swing)
  const hit = e.cast ? swing : e.dash ? 1 : Math.max(0, 1 - age / length) ** 2
  const pose = { style, wind, hit, hip: 0, sink: 0, lean: 0, kick: 0 }
  switch (style) {
    case 'charge':
      pose.sink = 6 * wind - (e.n === 30 ? 5 : 1) * hit
      pose.hip = -6 * wind + 6 * hit
      pose.lean = 0.23 * wind + (e.n === 30 ? -0.13 : 0.33) * hit
      break
    case 'land':
      pose.sink = 5 * hit
      pose.hip = 4 * hit
      pose.lean = 0.18 * hit
      break
    case 'kick':
      pose.kick = 14 * hit - 10 * wind
      pose.lean = 0.16 * wind - 0.32 * hit
      break
    case 'fuse':
      pose.sink = 6 * wind
      pose.lean = 0.1 * Math.sin(36 * s.cycle) * wind
      break
    case 'dig':
      pose.sink = 15 * wind - 11 * hit
      pose.lean = 0.56 * wind - 0.15 * hit
      break
    case 'call':
    case 'raise':
      pose.sink = 4 * wind - 6 * hit
      pose.lean = 0.13 * wind - 0.32 * hit
      break
    case 'plant':
      pose.sink = -5 * wind + 7 * hit
      pose.lean = -0.18 * wind + 0.38 * hit
      break
    case 'shoot':
      pose.hip = 3 * wind - 5 * hit
      pose.lean = 0.12 * wind - 0.15 * hit
      if (e.n === 83 && !e.cast) pose.hip += 1.6 * Math.sin(age * 34) * (1 - age / length)
      break
    default:
      pose.hip = -3 * wind + (e.n === 31 ? 8 : 5) * hit
      pose.lean = -0.38 * wind + 0.23 * hit
  }
  return pose
}

function enemyGesture(game, e, pose) {
  const { c, oval, stitch, glint, white } = game
  const { style, wind, hit } = pose
  const strength = wind + hit
  if (style === 'charge') {
    if (e.dash) {
      for (const i of [-1, 1]) stitch(-28, 6 * i, -13, 5 * i, 2, '#fff7ab', null)
    } else if (wind) glint(11, -7, 7 * wind, '#ffed68')
  } else if (style === 'spit') {
    oval(10, -4, 6 * hit, 4 * hit, '#c4f337', '#668b14', 1)
    oval(16 + 9 * (1 - hit), -5, 3 * hit, 3 * hit, '#dbff4d')
  } else if (style === 'fuse') {
    glint(-5, -20, (7 + 4 * Math.sin(e.pose.cycle * 40)) * wind, '#ff562b')
    glint(-5, -20, 5 * wind, '#fff19d')
  } else if (style === 'call') {
    const x = e.n === 27 ? 18 : 10
    for (const r of [4, 9]) {
      c.beginPath()
      c.arc(x, -3, r + 7 * strength, -0.62, 0.62)
      game.stroke('#682597', 3)
      game.stroke(white, 1.6)
    }
  } else if (style === 'punch' && hit > 0.1) {
    const y = Math.sin(e.pose.aim) * 12
    c.beginPath()
    c.arc(8, y, 17, -0.8 * hit, 0.8 * hit)
    game.stroke('#fff2b9', 2)
  } else if (e.elite && strength > 0.12) {
    const up = style === 'raise' || style === 'throw'
    const y = up ? -12 - 9 * strength : style === 'shoot' ? 1 : 11
    glint(17, y, 8 * strength, game.paints[e.n - 80])
    glint(17, y, 4 * strength, white)
  }
}

module.exports = { enemyMotion, enemyGesture }
