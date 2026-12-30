'use strict'
// Each queue contains three unique fighters. The left and right queues
// never share a slot. Choosing a reserved fighter swaps the two places.
const seed = [
  [0, 7, 6],
  [1, 4, 15],
]
function fill(pair, prior = seed) {
  const [a, b] = pair,
    used = new Set([a, b]),
    r = [[a], [b]]
  if (a === b) throw Error('首发不能重复')
  for (let i = 0; i < 2; i++)
    for (const id of [...prior[i].slice(1), ...seed[i], ...Array.from({ length: 16 }, (_, j) => j)]) {
      if (r[i].length === 3) break
      if (!used.has(id)) {
        r[i].push(id)
        used.add(id)
      }
    }
  return r
}
function put(teams, side, slot, id) {
  const copy = teams.map((row) => row.slice()),
    old = copy[side][slot]
  for (const arr of copy) {
    const j = arr.indexOf(id)
    if (j !== -1) arr[j] = old
  }
  copy[side][slot] = id
  return copy
}
function view(teams, slots, side, list) {
  const marks = Array(16).fill(''),
    owners = Array(16).fill(-1)
  const rows = teams.map((t, i) =>
    t.map((id, order) => {
      const { name, l, t, eye } = list[id]
      marks[id] = '' + (order + 1)
      owners[id] = i
      return { name, id, eye, l, t }
    }),
  )
  const pair = teams.map((row, i) => list[row[slots[i]]])
  return { teams, rows, slots, side, marks, owners, pair }
}
function create(teams) {
  const plan = teams.map((t) => t.slice())
  if (plan.length !== 2 || plan.some((t) => t.length !== 3) || new Set([...plan[0], ...plan[1]]).size !== 6)
    throw Error('阵容需要六名不同选手')
  return {
    teams: plan,
    index: [0, 0],
    hp: [100, 100],
    power: [35, 35],
    history: [],
    remaining: [3, 3],
    finished: false,
  }
}
function current(run) {
  return {
    line: run.teams.map((row, i) => row[run.index[i]]),
    round: run.history.length + 1,
    index: run.index.slice(),
    hp: run.hp.slice(),
    power: run.power.slice(),
    teams: run.teams,
  }
}
function settle(run, result) {
  if (run.finished || run.history.length + 1 !== result.round) return null
  const { winner: w, hp, power, time } = result,
    order = current(run)
  const gain = [0, 0]
  for (let side = 0; side < 2; side++) {
    if (side !== w) {
      run.index[side]++
      run.remaining[side]--
      run.hp[side] = 100
      run.power[side] = Math.min(100, Math.max(35, Math.floor(power[side])))
    } else {
      const health = Math.max(1, Math.min(100, Math.ceil(hp[side])))
      gain[side] = Math.min(100 - health, Math.max(0, Math.min(18, Math.floor(time * 0.32))))
      run.hp[side] = health + gain[side]
      run.power[side] = Math.min(100, Math.max(0, Math.floor(power[side])))
    }
  }
  run.history.push({
    winner: w,
    gain,
    hp: hp.slice(),
    line: order.line,
    round: order.round,
    time: Math.ceil(time),
  })
  const [a, b] = run.remaining
  run.finished = !a || !b
  const finalWinner = a === b ? -1 : a > b ? 0 : 1
  return {
    finished: run.finished,
    winner: run.finished ? finalWinner : w,
    gain,
    score: 3 - b + '  /  ' + (3 - a),
    next: run.finished ? null : current(run),
  }
}
module.exports = { fill, put, view, create, current, settle }
