const { hereLabel: lanes, slots, stopsFor, initialMass, specimen } = require('./catalog')
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  mix = (a, b, f) => a + (b - a) * f
const spots = [0.17, 0.51, 0.85],
  directNames = ['向左拉', '向右拉']
// One engine per page. Keep simulation clocks and positions off the setData bridge.
function createGame(d, { sound = () => {}, cue = () => {}, finish = () => {}, random = Math.random } = {}) {
  let phase = 'rest',
    age = 0,
    charge = 0.51,
    bar = 0,
    catchId = 0,
    lastPos = { x: 262, y: 205 }
  let castPos = { ...lastPos },
    landing = { ...castPos },
    launchAngle = 0,
    wait = 0,
    ambient = 0
  let castRod = d.rod,
    bursts = 0,
    excess = 0,
    moonHook = false,
    frozen = false,
    frostTime = 0
  let targetLane = d.lane,
    aim = null,
    precise = false,
    fast = false,
    barriers = [],
    counter = 0,
    dir = 0,
    slips = 0,
    autoUsed = false,
    seconds = 0,
    biteTime = 0,
    tipTime = 0,
    tapAge = 0,
    chain = 0,
    shock = 0,
    streakFx = 0,
    scoreFx = 0,
    shake = 0,
    castBait = d.bait
  let fightX = 195,
    fightY = 210,
    fishAngle = 0,
    fishVelocity = 0,
    facing = -1,
    reelTime = 0,
    reelView = 0
  let message = '',
    accent = '',
    hint = '',
    step = '',
    stat = '',
    progress = 0,
    combo = '',
    question = false,
    biteClock = 0
  const total = () => d.counts.filter(Boolean).length
  const meter = (v) => (progress = clamp(v))
  const info = (label, tail = '') => {
    step = label
    stat = tail
  }
  const active = () => phase !== 'rest' && phase !== 'charge'
  const callout = (text, style = '', secs = 1) => {
    message = text
    accent = style
    tipTime = secs
  }
  const audio = () => ({ phase, rod: active() ? castRod : d.rod, lane: targetLane, chain, dir, counter })
  const fx = (key) => cue(key, audio())
  function change(state) {
    phase = state
    age = 0
    progress = 0
    combo = ''
    question = false
    info('')
    callout('')
    sound(audio())
    hint =
      {
        rest: '',
        charge: aim ? '拖动瞄准，松手抛竿' : '指针进绿区时松手',
        fly: '留意浮漂的动静',
        wait: '看到「！」再提竿',
        bite: '点水面或按钮都能提竿',
        reel: '鱼冲刺时按箭头拉竿',
        rush: '滑动画面或点亮起的方向键',
        land: '鱼获将放入鱼篓',
      }[state] || ''
    if (state === 'charge') {
      aimUpdate()
      if (d.rod === 3) hint = '花信竿 · 精准范围加倍'
    }
    if (state === 'fly') info(precise ? '精准落点！' : '鱼饵飞向' + lanes[targetLane], distance() + ' 米')
    if (state === 'wait') {
      info('鱼影靠近了，先别动')
      if (precise) callout('精准抛竿', 'yes', 0.83)
      if (castBait === 4) info('草莓饵，鱼儿直接咬钩')
      if (castBait === 0) hint = '红蚯蚓 · 等待时间缩短 30%'
    }
    if (state === 'bite') {
      biteClock = 0
      info('咬钩了！快提竿')
      meter(1)
      if (castRod === 5) {
        info('月影竿，自动提竿中')
        hint = '月影竿 · 咬钩后自动提竿'
      } else if (!d.auto && (castRod === 0 || castBait === 1))
        hint = '提竿时间多 ' + ((castRod === 0 ? 1.5 : 0) + (castBait === 1 ? 2 : 0)) + ' 秒'
    }
    if (state === 'reel') {
      refreshReel()
      meter(bar)
      if (castRod === 1 || castRod === 2) hint = castRod === 1 ? '碧波竿 · 收线多 20%' : '赤霞竿 · 收线多 40%'
      if (!d.auto && castRod === 7) hint = '龙吟竿 · 每三连击爆发'
    }
    if (state === 'rush') {
      if (castBait === 5 || castRod === 2)
        hint = '拉竿时间多 ' + ((castBait === 5 ? 2 : 0) + (castRod === 2 ? 0.9 : 0)) + ' 秒'
      callout(dir === 1 ? '鱼往左冲！' : '鱼往右冲！', '', seconds)
      info('往反方向拉住它', seconds.toFixed(1) + ' 秒')
      meter(1)
    }
    if (state === 'land') info('成功钓获！', slots[catchId].name)
  }
  function reset() {
    frostTime = 0
    bar = 0
    charge = spots[d.lane]
    landing = { x: 273, y: 208 }
    castPos = { ...landing }
    aim = null
    targetLane = d.lane
    dir = 0
    shake = shock = scoreFx = streakFx = 0
    change('rest')
  }
  function fishSpot(i) {
    const t = ambient * (0.78 + i * 0.11) + i * 2.23
    return {
      x: [219, 300, 322][i] + Math.sin(t) * [21, 25, 23][i],
      y: [283, 215, 143][i] + Math.cos(t * 0.93) * [8, 9, 7][i],
    }
  }
  const distance = () => Math.round(4 + charge * 20)
  function timedSpot(p) {
    const i = clamp(Math.floor(p * 3), 0, 2),
      f = fishSpot(i),
      delta = p - spots[i]
    return { x: clamp(f.x + delta * 95, 181, 357), y: f.y - delta * 211 }
  }
  function aimUpdate() {
    if (aim) {
      const diffs = spots.map((p, i) => {
        const s = fishSpot(i)
        return Math.hypot(s.x - aim.x, (s.y - aim.y) * 1.2)
      })
      const near = diffs.indexOf(Math.min(...diffs))
      charge = spots[near]
      precise = diffs[near] < (d.rod === 3 ? 68 : 34)
    } else {
      charge = 0.035 + 0.93 * (1 - Math.abs(((age * 0.69) % 2) - 1))
      precise = spots.some((v) => Math.abs(charge - v) <= (d.rod === 3 ? 0.14 : 0.07))
    }
    const k = Math.floor(charge * 3)
    meter(charge)
    info(
      precise ? '瞄准了，松手！' : aim ? '移到鱼影上方' : '对准绿区松手',
      lanes[k] + ' · ' + distance() + ' 米'
    )
  }
  function launch(p, exact = false, position = null) {
    launchAngle = phase === 'charge' ? clamp(age / 0.47) : 0
    charge = clamp(p, 0.01, 0.99)
    precise = exact
    targetLane = Math.floor(charge * 3)
    castBait = d.bait
    castRod = d.rod
    d.lane = targetLane
    catchId = specimen(d.place, castBait, targetLane)
    landing = position || timedSpot(charge)
    wait =
      (1.66 + random() * 0.58 + (targetLane === 2 ? 0.29 : 0)) *
      (castBait === 0 ? 0.7 : castBait === 4 ? 0.45 : 1)
    excess = bursts = frostTime = 0
    moonHook = frozen = false
    bar = 0
    aim = null
    slips = counter = chain = 0
    autoUsed = fast = false
    biteTime =
      [3.25, 2.8, 2.35][targetLane] +
      (slots[catchId].tier === 3 ? -0.15 : 0.35) +
      (total() < 2 ? 1.1 : 0) +
      (castRod === 0 ? 1.5 : 0) +
      (castBait === 1 ? 2 : 0)
    barriers = stopsFor(catchId)
    change('fly')
  }

  function lose(reason, tip) {
    change('lost')
    reset()
    finish({ kind: 'miss', i: catchId, reason, tip })
  }
  function take() {
    const i = catchId
    const seed = initialMass[i] * (0.68 + charge * 0.46 + random() * 0.58)
    const w = Math.max(0.01, Math.round(seed * (castBait === 2 ? 1.2 : 1) * 100) / 100)
    const points = [
      precise ? '精准抛竿' : '',
      fast ? '秒提' : '',
      counter > Number(frozen) && !slips && !autoUsed ? '完美拉竿' : '',
    ].filter(Boolean)
    const extra = points.length * 5
    const base = Math.round([16, 38, 78, 118][slots[i].tier] + w * 10) + extra
    const value = castRod === 6 ? Math.round(base * 1.3) : base,
      tip = castBait === 7 ? 25 : 0
    const effects = [
      castBait === 2 ? '鲜虾仁 · 重量 +20%' : '',
      castRod === 6 ? '金潮竿 · 售价 +30%' : '',
      tip ? '珍珠饵 · 已到账 25 鱼币' : '',
      frozen ? '霜雪竿 · 挡住 1 次冲刺' : '',
      bursts ? '龙吟竿 · 爆发 ' + bursts + ' 次' : '',
      castBait === 6 ? '椰香饵 · 起手多收 15%' : '',
      moonHook ? '月影竿 · 自动提竿' : '',
    ].filter(Boolean)
    const reward = {
      kind: 'reward',
      i,
      w,
      points,
      extra,
      value,
      tip,
      effects,
      fresh: !d.counts[i],
      best: d.counts[i] > 0 && w > d.max[i],
    }
    d.coins += tip
    d.basket.push({ i, w, value: reward.value })
    d.counts[i]++
    d.max[i] = Math.max(w, d.max[i])
    reset()
    finish(reward)
  }
  function refreshReel() {
    const v = Math.max(0.1, distance() * (1 - bar)).toFixed(1)
    info(d.auto ? '自动收线中' : tapAge > 2.3 ? '快收线，鱼要跑了！' : '连点把鱼拉近', '还剩 ' + v + ' 米')
  }
  function hook(byMoon = false) {
    fx('hook')
    moonHook = byMoon
    fast = age < 0.78 && !byMoon
    autoUsed = d.auto
    bar = fast ? 0.18 : 0.1
    tapAge = 0
    chain = 0
    shock = 0.45
    reelTime = 0
    reelView = bar
    fightX = 249
    fightY = 226
    fishVelocity = -18
    facing = -1
    fishAngle = 0
    dir = random() > 0.5 ? 1 : -1
    change('reel')
    const msg = byMoon ? '月影竿 · 自动提竿' : fast ? '秒提！' : '上钩了！'
    callout(castBait === 6 ? '椰香饵 · 多收 15%' : msg, fast ? 'yes' : 'good', 1.05)
    if (castBait === 6) {
      gain(0.15, true)
      if (phase === 'rush') callout('椰香饵 +15% · ' + (dir === 1 ? '鱼往左冲！' : '鱼往右冲！'), '', seconds)
    }
  }
  function gain(value, carry = false) {
    const cap = barriers[counter] ?? 1
    if (carry) excess = Math.max(0, bar + value - cap)
    bar = Math.min(cap, bar + value)
    if (bar >= 1) {
      castPos = { x: 205, y: 258 }
      change('land')
      return
    }
    if (bar >= cap) {
      if (castRod === 4 && counter === 0) {
        counter++
        frozen = true
        fx('ice')
        frostTime = 0.94
        shock = 0.95
        chain = 0
        tapAge = 0
        const more = excess
        excess = 0
        callout('霜雪竿 · 挡住冲刺', 'ice', 1.15)
        gain(0.115 + more)
        return
      }
      seconds =
        (targetLane === 1 ? 3.7 : 3.2) +
        (castRod === 2 ? 0.9 : 0) +
        (castBait === 5 ? 2 : 0) +
        (total() < 2 ? 0.9 : 0)
      if (counter) dir = -dir
      change('rush')
    } else {
      meter(bar)
      refreshReel()
    }
  }
  const reelFactor = () => (castRod === 2 ? 1.4 : castRod === 1 ? 1.2 : 1)
  function reelTap() {
    if (phase !== 'reel' || d.auto) return
    chain = tapAge < 0.64 ? chain + 1 : 1
    tapAge = 0
    shock = 1
    streakFx = 0.55
    fishVelocity += (195 - fightX) * 1.16 + Math.sin(reelTime * 8) * 41

    const burst = castRod === 7 && chain % 3 === 0
    fx(burst ? 'burst' : 'reel')
    if (burst) {
      bursts++
      callout('龙吟 · 三倍收线', 'yes', 0.9)
    }
    combo = burst ? '龙吟 ×3' : '连击 ×' + chain
    gain(
      [0.182, 0.124, 0.092][targetLane] *
        (slots[catchId].tier === 3 ? 0.84 : 1) *
        reelFactor() *
        (chain >= 3 ? 1.16 : 1) *
        (burst ? 3 : 1),
      burst
    )
    if (burst && phase === 'rush')
      callout('龙吟 ×3 · ' + (dir === 1 ? '鱼往左冲！' : '鱼往右冲！'), 'yes', seconds)
    if (burst && phase === 'land') callout('龙吟 · 三倍收线', 'yes', 0.87)
  }
  function counterPull(signum) {
    if (phase !== 'rush' || age < 0.12 || shake > 0.16) return
    if (signum !== dir) {
      slips++
      if (slips === 1) fx('wrong')
      shake = 0.43
      bar = Math.max(0.07, bar - 0.1)
      if (slips >= 2) {
        lose('鱼挣脱了', '看清箭头，朝鱼冲刺的反方向拉。')
        return
      }
      age = Math.max(0, age - 0.58)
      callout('反了，跟着箭头拉！', 'warn', 1)
      return
    }
    counter++
    fx('pull')
    shock = 1
    shake = 0
    scoreFx = 0.55
    tapAge = 0
    fishVelocity = dir * 490
    chain = 0
    const more = excess
    excess = 0
    change('reel')
    callout(more > 0.01 && castRod === 7 ? '龙吟 · 继续收线' : '拉住了！', 'good', 0.7)
    gain(0.115 + more, more > 0)
  }

  function press(at = null) {
    if (phase === 'rest') {
      aim = at
      targetLane = d.lane
      castPos = { ...lastPos }
      change('charge')
    } else if (phase === 'wait') {
      if (age > 0.23) lose('提竿太早了', '浮漂轻晃是在试饵，等红色感叹号出现再提竿。')
    } else if (phase === 'bite') hook(castRod === 5)
    else if (phase === 'reel') reelTap()
  }
  function move(at) {
    if (aim && phase === 'charge') {
      aim = at
      aimUpdate()
    }
  }
  function release(cancel = false) {
    if (phase !== 'charge') return
    if (cancel) {
      reset()
      return
    }
    if (aim) launch(charge, precise, { ...aim })
    else if (age < 0.18) launch(spots[d.lane], false)
    else launch(charge, precise)
  }
  function tick(dt) {
    age += dt
    if (d.motion) ambient += dt
    if (tipTime > 0) {
      tipTime -= dt
      if (tipTime <= 0) message = ''
    }
    if (phase === 'charge') aimUpdate()
    else if (phase === 'fly' && age >= 0.74) change('wait')
    else if (phase === 'wait') {
      const nibble = age / wait
      let fake = castBait !== 4 && nibble > 0.47 && nibble < 0.76
      if (fake && !question) fx('tease')
      question = fake
      if (nibble >= 1) change('bite')
      else if (castBait !== 4 && nibble > 0.47) info('还在试饵，等一下…')
    } else if (phase === 'bite') {
      if (castRod === 5) {
        if (age >= 0.44) hook(true)
      } else if (!d.auto) {
        biteClock += dt
        const left = Math.max(0, biteTime - biteClock)
        meter(left / biteTime)
        stat = left.toFixed(1) + ' 秒'
        if (left <= 0) lose('错过了咬钩时机', '红色感叹号出现时，点一下水面或「立即提竿」。')
      } else {
        stat = ''
      }
    } else if (phase === 'reel' || phase === 'rush') {
      frostTime = Math.max(0, frostTime - dt)
      reelTime += dt
      shock = Math.max(0, shock - dt * 3.9)
      shake = Math.max(0, shake - dt)
      scoreFx = Math.max(0, scoreFx - dt)
      streakFx = Math.max(0, streakFx - dt)
      if (!streakFx) combo = ''
      if (d.auto) autoUsed = true
      if (phase === 'rush') {
        const remaining = Math.max(0.0, seconds - age)
        info(
          remaining < 1.1 ? '快！' + directNames[+(dir > 0)] : '往反方向拉住它',
          remaining.toFixed(1) + ' 秒'
        )
        meter(remaining / seconds)
        if (d.auto && age > 0.72) counterPull(dir)
        else if (!remaining) lose('没拉住，鱼跑了', '鱼冲刺时，按箭头滑动，或点亮起的方向键。')
      } else {
        tapAge += dt
        if (d.auto) {
          if (Math.floor(reelTime * 3.5) !== Math.floor((reelTime - dt) * 3.5)) fx('reel')
          gain(dt * 0.34 * reelFactor())
        } else {
          if (tapAge > 1.6 && castRod !== 1) bar = clamp(bar - dt * 0.041, 0.05, 0.99)
          if (tapAge > 2.3) {
            info('快收线，鱼要跑了！', Math.max(0, 5.9 - tapAge).toFixed(1) + ' 秒')
          } else refreshReel()
          meter(bar)
          if (tapAge > 5.9) lose('鱼线松了', '提竿后连续点击水面或收线按钮，把鱼拉近。')
        }
      }
      if (phase === 'rush' || phase === 'reel') {
        const diving = phase === 'rush'
        const wantX = diving
          ? 195 - dir * 92
          : 195 + Math.sin(reelTime * (2.65 + targetLane * 0.46) + 1) * (57 - 24 * bar)
        const accel = (wantX - fightX) * (diving ? 68 : 35) - fishVelocity * 10
        fishVelocity += accel * dt
        fightX = clamp(fightX + fishVelocity * dt, 85, 305)
        reelView = mix(reelView, bar, clamp(dt * 10))
        const wantY = 246 - reelView * 125 + (diving ? 19 : 0) + 13 * Math.sin(reelTime * 3.4) - shock * 23
        fightY = mix(fightY, wantY, clamp(dt * 8))
        if (diving) facing = -dir
        else if (Math.abs(fishVelocity) > 44) facing = Math.sign(fishVelocity)
        fishAngle = mix(fishAngle, (diving ? 0.22 : -0.19 - shock * 0.49) * facing, clamp(dt * 9))
      }
    } else if (phase === 'land' && age > 0.87) take()
  }

  function hud() {
    const assisted = d.auto && ((phase === 'bite' && castRod !== 5) || phase === 'reel')
    const guide = assisted ? '轻松收线已开启' : hint
    return {
      phase,
      step,
      stat,
      hint: guide,
      message,
      accent,
      combo,
      dir,
      precise,
      progress: Math.round(progress * 1000) / 10,
      track: ['reel', 'rush', 'charge'].includes(phase) || (phase === 'bite' && !d.auto && castRod !== 5),
      moon: phase === 'bite' && castRod === 5,
      deep: phase === 'rush' || phase === 'reel',
    }
  }
  function frame() {
    return {
      d,
      phase,
      age,
      ambient,
      castPos,
      landing,
      launchAngle,
      wait,
      targetLane,
      aim,
      precise,
      barriers,
      counter,
      dir,
      chain,
      shock,
      scoreFx,
      shake,
      castBait,
      fightX,
      fightY,
      fishAngle,
      facing,
      reelTime,
      reelView,
      bar,
      charge,
      catchId,
      frostTime,
      lastPos,
      question,
      liveRod: active() ? castRod : d.rod,
      fishSpot,
      timedSpot,
    }
  }
  return { hud, frame, active, audio, press, move, release, counterPull, reset, tick }
}
module.exports = { createGame, clamp, mix }
