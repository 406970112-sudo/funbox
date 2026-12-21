'use strict'

const { weapons } = require('./catalog')

// 表情、伤害文字、命中特效与倒地动画。
module.exports = function installImpacts(game) {
  const {
    math,
    c,
    gold,
    settings,
    inkRandom,
    p,
    pi,
    lab,
    camera,
    clamp,
    TAU,
    duo,
    q,
    cyan,
    orange,
    blue,
    violet,
    sfx,
    white
  } = game
  const marks = [],
    bursts = [],
    ghosts = []
  let lastPunch = -1
  game.shakeMag = 0
  game.flashPain = 0
  function feeling(a, thought, life) {
    const s = a.pose
    if (!s || (s.moodUntil > game.elapsed && s.mood === 2 && thought !== 2)) return
    if (thought === 3 && s.moodUntil > game.elapsed && s.mood === 4) return
    s.mood = thought
    s.moodUntil = game.elapsed + life
  }
  function expression(a) {
    const s = a.pose
    if (a.hp <= 0) return 5
    if (s.moodUntil > game.elapsed) return s.mood
    if ((s.cycle + a.n * 0.49) % 3.42 > 3.31) return 6
    if (game.elapsed - s.shot < 0.3 || s.tracking > game.elapsed - 0.1) return 1
    return 0
  }
  function emote(a) {
    const s = a.pose,
      m = expression(a)
    if (![2, 3, 4, 5].includes(m)) return
    c.save()
    c.translate(a.x + a.pose.side * -25, a.y - 37)
    c.lineJoin = c.lineCap = 'round'
    const age = game.elapsed - s.moodUntil
    if (m === 2) {
      c.rotate(-s.side * 0.26)
      for (let i = 0; i < 2; i++) {
        const x = i * 9 * (s.side === 1 ? -1 : 1),
          y = -5 - 6 * i + math.sin(s.cycle * 23) * 2
        game.stitch(x, y, x, y + 7, 4.2, '#ff5446', '#712735', 1.5)
        game.oval(x, y + 13, 2, 2, '#ffc534', '#712735', 1.4)
      }
    } else if (m === 3 || m === 4) {
      c.rotate(s.cycle * 1.5)
      game.glint(0, 0, 9 + math.sin(age * 23) * 2, '#f98521')
      game.glint(0, 0, 7, '#fff544')
      game.glint(-11, 9, 4.6, '#fff')
    } else {
      for (let i = 0; i < 3; i++)
        game.crestStar(
          25 * s.side + math.sin(s.cycle * 4 + 2.1 * i) * 21,
          -6 + math.cos(s.cycle * 4 + 2.1 * i) * 5,
          4,
          gold
        )
    }
    c.restore()
  }
  function popup(e, n, col, crit = false, elite = false) {
    if (settings.numbers === false) return
    if (e === game.chief && game.raid && typeof n === 'number') {
      const o = e.caption
      if (o && o.t < 0.23 && marks.includes(o)) {
        o.n += Math.round(n)
        o.crit = o.crit || crit
        o.life = o.crit ? 0.59 : 0.47
        return
      }
      const side = (e.hitside = e.hitside === 1 ? -1 : 1)
      const a = {
        x: e.x + side * 54,
        y: e.y - 45,
        n: Math.round(n),
        t: 0,
        life: crit ? 0.59 : 0.47,
        d: side,
        col,
        crit,
        hero: false,
        boss: true
      }
      marks.push(a)
      e.caption = a
      return
    }
    if (
      !crit &&
      e.caption &&
      e.caption.t < 0.135 &&
      !e.caption.crit &&
      typeof n === 'number' &&
      typeof e.caption.n === 'number'
    ) {
      e.caption.n += n
      e.caption.t *= 0.63
      return
    }
    const hero = e.team != null,
      x = e.x + (inkRandom() - 0.5) * 12,
      y = e.y - e.size * (hero ? 0.64 : elite ? 0.38 : 0.46)
    let d = hero ? -1 : e.x > p.x ? 1 : -1,
      offset = 0
    for (let i = marks.length - 1; i >= 0; i--) {
      const v = marks[i]
      if (v.t < 0.27 && Math.abs(v.x - x) < 26 && Math.abs(v.y - y - offset) < 20) {
        offset += 16
        d = -d
        break
      }
    }
    const caption = {
      x: x + d * (elite ? 29 : 8),
      y: y + offset,
      n,
      t: 0,
      life: crit ? 0.72 : hero ? 0.68 : 0.48,
      d,
      col,
      crit,
      hero
    }
    if (marks.length >= 29) marks.shift()
    marks.push(caption)
    e.caption = caption
  }
  function tagInk(o) {
    const u = o.t / o.life
    const bounce = 1 + 0.41 * math.sin(Math.min(1, u * 2.75) * pi)
    const v = 1 - math.pow(1 - u, 3),
      s =
        ((o.crit ? 1.13 : 1) * bounce * (lab ? 0.8 : o.boss ? 0.81 : game.raid ? 0.72 : 0.87)) /
        Math.max(0.7, camera.s * 0.84)
    c.save()
    c.translate(o.x + o.d * v * (o.crit ? 30 : 17), o.y - 33 * v + 9 * u * u)
    c.rotate(o.d * 0.13 * (1 - u) - 0.06)
    c.scale(s, s)
    c.globalAlpha = clamp((1 - u) * 3, 0, 1)
    if (o.crit) {
      c.save()
      c.rotate(-0.14)
      c.beginPath()
      for (let j = 0; j < 22; j++) {
        const a = (j * TAU) / 22,
          r = j % 2 ? 1 : 1.47
        c.lineTo(math.cos(a) * 16 * r, math.sin(a) * 10 * r - 6)
      }
      c.closePath()
      game.leadInk('#ff7732', '#a83710')
      c.restore()
    }
    c.font = 'italic 1000 ' + (o.crit ? 18 : o.hero ? 16 : 14) + 'px system-ui'
    c.textAlign = 'center'
    c.lineJoin = 'round'
    c.lineWidth = o.crit ? 4.2 : 3.4
    c.strokeStyle = o.crit ? '#831c0f' : o.hero ? '#731c35' : '#252440'
    const val = o.n + (o.crit ? '!' : '')
    c.strokeText(val, 0, 0)
    c.fillStyle = o.crit ? '#fffb6c' : o.hero ? '#ffe1dc' : o.col
    c.fillText(val, 0, 0)
    c.restore()
  }
  function impactStep(dt) {
    for (const list of [marks, ghosts, bursts]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i]
        a.t += dt
        if (a.t > a.life) list.splice(i, 1)
      }
    }
    game.flashPain = Math.max(0, game.flashPain - dt * 3.5)
    game.shakeMag *= math.exp(-23 * dt)
  }
  function strike(e, n, who, col, id, crit, source) {
    const a = who && duo ? q : p,
      elite = e.elite || e === game.chief,
      fatal = e.hp <= 0
    const src = source || a,
      ang = math.atan2(e.y - src.y, e.x - src.x)
    if (!Number.isInteger(id))
      id = col === cyan ? 6 : col === orange ? 5 : col === blue ? 8 : col === violet ? 10 : 0
    const iced = e.frost > game.elapsed || id === 8
    const ink = iced ? '#79efff' : id === 7 || e.burn > game.elapsed ? '#ff7933' : weapons[id][6]
    const type = iced
      ? 'ice'
      : id === 9
        ? 'toxic'
        : id === 6
          ? 'shock'
          : id === 7 || e.burn > game.elapsed
            ? 'fire'
            : id === 10
              ? 'beam'
              : 'smack'
    const strength = clamp((crit ? 1.5 : 0.5) + n / 85, 0.64, 2.1)
    e.hit = 0.13
    e.hitAngle = ang
    e.snap = strength
    e.stopAt = game.elapsed + (elite ? 0.02 : crit ? 0.087 : 0.043)
    e.hitCol = ink
    e.trailLife = Math.max(e.trailLife || 0, e.hp + n)
    if (!fatal && e !== game.chief && !e.dash && !e.cast && id !== 1 && id !== 5 && id !== 7 && id !== 10) {
      const off = (elite ? 0.66 : 2.75) * strength
      game.travel(e, math.cos(ang) * off, math.sin(ang) * off)
    }
    popup(e, n, who ? '#a1eaff' : id <= 5 ? '#fff1ac' : ink, crit, elite)
    if (
      game.visible(e, 48) &&
      (!game.raid || e !== game.chief || !e.inkAt || game.elapsed - e.inkAt > 0.076)
    ) {
      e.inkAt = game.elapsed
      if (bursts.length >= 28) bursts.shift()
      bursts.push({
        x: e.x - math.cos(ang) * e.size * 0.21,
        y: e.y - math.sin(ang) * e.size * 0.19 - 3,
        ang,
        t: 0,
        type,
        id,
        crit,
        strength: game.raid && e === game.chief ? strength * 0.76 : strength,
        ink,
        life: game.raid && e === game.chief ? 0.16 : crit ? 0.32 : 0.205,
        seed: inkRandom() * 6
      })
      if (
        (crit || id === 4 || id === 5 || id === 1 || (fatal && elite)) &&
        game.elapsed - lastPunch > 0.13
      ) {
        lastPunch = game.elapsed
        game.shakeMag = elite && fatal ? 6 : crit ? 4 : id === 1 ? 2.1 : 2.8
      }
      if (elite && fatal) sfx('smash')
      else if (crit) sfx('crit')
      else if (fatal) sfx(iced ? 'iceKO' : 'pop')
      else sfx('hit')
    }
    if (crit) feeling(a, 4, 0.44)
    if (!fatal) return
    if (elite || game.streak % 6 === 5 || (lab && game.kills % 3 === 0)) feeling(a, 3, elite ? 0.87 : 0.52)
    if (!game.visible(e, 80)) return
    if (ghosts.length >= 21) ghosts.shift()
    const size = e.size,
      h = e.pose.side || 1
    const g = { ...e, pose: { ...e.pose }, cast: null, dash: null, fallen: true, alpha: 1 }
    g.pose.gait = 0.94
    ghosts.push({
      g,
      x: e.x,
      y: e.y,
      t: 0,
      ang,
      ink,
      type,
      crit,
      elite,
      dir: h,
      seed: inkRandom() * 6,
      life: (elite ? 1.03 : 0.62) * (type === 'ice' ? 0.91 : 1),
      dist: elite ? 20 : 24 + strength * 10,
      size
    })
  }
  function strikeInk(o) {
    const u = o.t / o.life,
      fade = 1 - u,
      pop = 1 - fade ** 3,
      spin = o.ang
    const s = clamp(0.56 + o.strength * 0.35, 0.75, 1.24) * (o.crit ? 1.2 : 1)
    c.save()
    c.translate(o.x, o.y)
    c.scale(s, s)
    c.rotate(spin)
    c.lineCap = c.lineJoin = 'round'
    c.globalAlpha *= Math.min(1, fade * 2.3)
    if (u < 0.72) {
      const j = 1 - u / 0.72
      game.oval(0, 0, j * 17, j * 17, o.ink + '60')
      c.save()
      c.rotate(o.seed + u)
      c.scale(j, j)
      c.beginPath()
      for (let k = 0; k < 16; k++) {
        const theta = (k * TAU) / 16,
          r = k % 2 ? 6 : k % 4 ? 11 : 21
        c.lineTo(math.cos(theta) * r, math.sin(theta) * r)
      }
      c.closePath()
      game.leadInk(o.ink, game.contours[o.id])
      game.glint(0, 0, 14, '#fffedb', 6)
      c.restore()
    }
    for (let i = 0; i < (o.crit ? 10 : 6); i++) {
      const ang = -2.22 + (i * 4.44) / (o.crit ? 9 : 5) + math.sin(o.seed + i) * 0.36
      const r = (i % 2 ? 20 : 32) * pop
      c.save()
      c.translate(r * math.cos(ang), r * math.sin(ang) + u * u * 6)
      c.rotate(ang)
      c.scale(fade + 0.16, fade + 0.16)
      if (o.type === 'ice') game.crestPath([6, 0, -2, -2, -6, 1, -2, 3], '#deffff', '#228bdf', 1.3)
      else if (o.type === 'shock')
        game.crestPath([-6, -2, 1, -2, 0, 0, 7, 1, -3, 2, -2, 0], '#ecfeff', '#1987ff', 1.25)
      else if (o.type === 'toxic' || o.type === 'fire') {
        game.oval(0, 0, 4, 3, o.ink, game.contours[o.id], 1)
        game.oval(0, -1, 2, 1, '#ffffff')
      } else game.stitch(-6, 0, 4, 0, 2.6, white, o.ink, 1.35)
      c.restore()
    }
    c.restore()
  }
  function fallen(o) {
    const u = o.t / o.life,
      e = o.g,
      h = o.size
    const ice = o.type === 'ice',
      flame = o.type === 'fire',
      poison = o.type === 'toxic',
      charged = o.type === 'shock' || o.type === 'beam'
    const drop = clamp((u - 0.06) / (ice ? 0.27 : 0.52), 0, 1),
      pop = clamp((u - (ice ? 0.3 : 0.52)) / (ice ? 0.7 : 0.48), 0, 1)
    const vx = math.cos(o.ang),
      vy = math.sin(o.ang),
      dist = o.dist * (1 - (1 - drop) ** 2)
    c.save()
    c.translate(o.x + vx * dist, o.y + vy * dist * 0.68)
    c.globalAlpha = Math.min(1, 2 - 2 * u)
    game.oval(0, h * 0.46, h * (0.29 - 0.15 * pop), h * 0.079, '#34452854')
    c.lineCap = c.lineJoin = 'round'
    if (pop < 0.32) {
      const t = drop
      const jump = ice ? 0 : math.sin(pi * t) * h * (o.crit ? 0.66 : 0.47)
      const tilt = ice ? math.sin(38 * t) * 0.09 : (vx < 0 ? -1 : 1) * t * (o.crit ? 2.9 : 1.48)
      e.hit = Math.max(0, 0.13 - o.t)
      e.pose.cad = o.seed + t * 5.7
      e.pose.cycle = o.seed + t * 0.35
      c.save()
      c.translate(0, -jump + t * t * h * 0.19)
      c.rotate(tilt)
      c.globalAlpha *= 1 - pop / 0.32
      game.walker(e)
      if (ice) {
        const w = h * 0.5
        game.crestPath(
          [-w, 0, -w * 0.55, -w, w * 0.52, -w * 0.96, w, 0, w * 0.63, w, -w * 0.54, w],
          '#7fe6ff8a',
          '#1674b8',
          2.3
        )
        game.stitch(-w * 0.6, 0, 2, -w * 0.69, 3, '#fff', null)
      }
      if (charged)
        for (let k = 0; k < 3; k++) {
          c.rotate(TAU / 3)
          game.crestPath(
            [h * 0.29, -10, h * 0.51, -6, h * 0.4, 0, h * 0.58, 12, h * 0.27, 4, h * 0.34, -2],
            white,
            o.ink,
            2.3
          )
        }
      c.restore()
      if (!ice && t < 0.9)
        for (let i = 0; i < 3; i++) {
          const a = o.seed + t * 4 + (TAU * i) / 3
          game.crestStar(math.cos(a) * h * 0.4, -h * 0.48 - jump + math.sin(a) * 5, 4.4, gold)
        }
    }
    if (o.elite && o.g.n >= 80 && u < 0.8) {
      const phase = u / 0.8
      c.save()
      c.translate(-vx * phase * 48, -h * 0.46 - 39 * math.sin(phase * pi) + phase * phase * h * 0.63)
      c.globalAlpha *= 1 - phase ** 3
      c.rotate(-o.dir * phase * pi * 1.6)
      game.crestPath([-12, -7, -6, -1, 0, -10, 6, -1, 12, -7, 9, 6, -9, 6], gold, '#7e441a', 2)
      game.pill(-10, 3, 20, 4, 2, '#ffac21', '#704012', 1.6)
      game.crestStar(0, -1, 4, '#fffbd9')
      c.restore()
    }
    if (pop > 0) {
      c.translate(0, h * 0.18)
      const r = h * (1 - (1 - pop) ** 3),
        N = o.elite ? 12 : 7
      c.globalAlpha *= Math.min(1, (1 - pop) * 3)
      for (let j = 0; j < N; j++) {
        const angle = (j * TAU) / N + o.seed,
          x = math.cos(angle) * r * (j % 2 ? 0.69 : 0.47),
          y = math.sin(angle) * r * 0.48 - r * 0.18
        const b = (0.19 + math.sin(j * 4 + o.seed) * 0.06) * h * (1 - pop ** 1.7)
        if (ice) {
          c.save()
          c.translate(x * 1.36, y * 1.54 + 28 * pop ** 2)
          c.rotate(angle + pop * 3)
          game.crestPath(
            [b, 0, 0, b * 0.42, -b, -1, 0, -b * 0.55],
            j % 2 ? '#93ebff' : white,
            '#239ddf',
            1.6
          )
          c.restore()
        } else if (charged) {
          game.glint(x, y, b * 1.18, o.ink, 4)
          game.glint(x, y, b * 0.67, white)
        } else {
          game.oval(
            x,
            y,
            b,
            b * 0.9,
            poison ? '#d4f455' : flame ? '#ffb33e' : '#fff7d9',
            poison ? '#669438' : flame ? '#ea5938' : '#cda055',
            1.1
          )
          game.oval(x - b * 0.26, y - b * 0.34, b * 0.37, b * 0.23, '#fff')
        }
      }
      if (o.elite) {
        const k = pop * h * 0.88
        for (let j = 0; j < 11; j++)
          game.crestStar(math.cos(j * 2.4) * k, -math.sin(j * 2.4) * k, 8 * (1 - pop), j % 2 ? gold : white)
      }
    }
    c.restore()
  }
  function woundTint() {
    if (!game.flashPain) return
    const glow = c.createRadialGradient(195, 360, 90, 195, 360, 295)
    glow.addColorStop(0, '#ff432200')
    glow.addColorStop(1, '#ff471386')
    c.save()
    c.globalAlpha = game.flashPain
    c.fillStyle = glow
    c.fillRect(0, 0, 390, 780)
    c.restore()
  }
  function flinch(n) {
    const [x, y, b, d] = [
      [10, -6, 16.6, -7.7],
      [0, -5, 6.4, -7],
      [4, -4, 11, -6],
      [3, -5, 10, -7],
      [3, -10, 10, -12],
      [3, -10, 10, -12],
      [0, -8, 6.7, -9],
      [0, 0, 0, 0],
      [1, -10, 8, -12],
      [0.5, -8, 7, -10],
      [0, -7, 6, -8],
      [4, -7, 12, -9]
    ][n - 80]
    for (const [u, v, k, j] of [
      [x, y, 1, 1],
      [b, d, -1, 0.76]
    ]) {
      game.oval(u, v, 3.38 * j, 3.22 * j, n === 80 ? '#acd9ef' : '#bcde8a')
      for (const l of [-1, 1])
        game.stitch(u - k * j * 2, v + l * j * 1.7, u + k * j * 1.7, v, 1.25, game.ink, null)
    }
  }
  function crossEyes(n) {
    const ref =
      n >= 80
        ? [
            [10, -6],
            [0, -5],
            [4, -4],
            [3, -5],
            [3, -10],
            [3, -10],
            [0, -8],
            [6, -8],
            [1, -10],
            [0.5, -8],
            [0, -7],
            [4, -7]
          ][n - 80]
        : {
            4: [0.5, -8],
            5: [5, -6],
            6: [-0.5, -10],
            7: [3, -10],
            25: [-1, -10],
            26: [5, -9],
            27: [1, -9],
            28: [5, -8],
            29: [9, -8],
            30: [8, -4],
            31: [0.5, -9],
            32: [5, -5]
          }[n]
    if (!ref) return
    const [x, y] = ref
    game.oval(x, y, 4.3, 4.3, '#fff', game.ink, 1)
    for (const v of [-1, 1]) game.stitch(x - 2.1, y - 2.1 * v, x + 2.1, y + 2.1 * v, 1.7, game.ink, null)
  }

  Object.assign(game, {
    marks,
    bursts,
    ghosts,
    feeling,
    expression,
    emote,
    popup,
    tagInk,
    impactStep,
    strike,
    strikeInk,
    fallen,
    woundTint,
    flinch,
    crossEyes
  })
}
