const {
  lakes,
  skies,
  lakesArt,
  themes,
  trophies,
  rods,
  rodEffect,
  baitN,
  baitEffect,
  baitShort,
  library,
  slots,
  specimen,
  lureChoices,
  fittingBait,
  mass,
} = require('./catalog')
const { equipment, fish, icons } = require('./sprites')

const spots = lakes.map((name, i) => ({
  i,
  name,
  art: lakesArt[i],
  sky: skies[i],
  symbol: ['☀', '☼', '☾', '✿', '❄', '≈'][i],
}))
const gear = rods
  .concat(baitN)
  .map((name, k) => ({ name, i: k % 8, key: k < 8 ? 'rod' : 'bait', art: equipment[k] }))
const options = [gear.slice(0, 8), gear.slice(8)]
const sounds = [
  ['抛竿', 'cast', icons.float],
  ['咬钩', 'bite', fish(1).art],
  ['收线', 'reel', equipment[0]],
  ['上鱼', 'land', icons.basket],
].map(([label, key, art], i) => ({ label, key, art: { ...art, alt: String(i + 1) } }))
function summary(d) {
  const regions = spots.map((s) => ({ ...s, seen: library[s.i].filter((i) => d.counts[i] > 0).length }))
  return {
    regions,
    count: d.counts.filter(Boolean).length,
    size: d.basket.length,
    coins: d.coins,
    place: d.place,
    spot: spots[d.place],
    auto: d.auto,
    motion: d.motion,
    rod: d.rod,
    bait: d.bait,
    lane: d.lane,
    rodInfo: gear[d.rod],
    baitInfo: gear[8 + d.bait],
    target: fish(specimen(d.place, d.bait, d.lane)),
  }
}
function kit(d) {
  let rodNote = rodEffect[d.rod]
  if (d.auto && d.rod === 7) rodNote = '手动收线时每三连击爆发'
  if (d.auto && d.rod === 0) rodNote = '轻松收线已不限提竿时间'
  return {
    groups: ['竿', '饵'].map((k, i) => ({
      name: i ? '鱼饵' : '鱼竿',
      items: options[i],
      active: i ? d.bait : d.rod,
      note: i ? baitEffect[d.bait] : rodNote,
    })),
    targets: [0, 1, 2].map((n) => fish(specimen(d.place, d.bait, n))),
  }
}
function book(d, viewed) {
  return library[viewed].map((i) => ({ ...fish(i), found: !!d.counts[i] }))
}
function places(d) {
  return [3, 4, 5, 0, 1, 2].map((i) => ({
    ...spots[i],
    featured: fish(trophies[i][0]),
    seen: library[i].filter((id) => d.counts[id]).length,
  }))
}
function basket(d) {
  const byFish = {}
  let weight = 0,
    total = 0
  for (const { i, w, value } of d.basket) {
    if (!byFish[i]) byFish[i] = { ...fish(i), n: 0, best: 0, value: 0 }
    const group = byFish[i]
    group.n++
    group.best = Math.max(group.best, w)
    group.value += value
    weight += w
    total += value
  }
  return {
    weight: mass(weight),
    total,
    rows: Object.values(byFish).map((row) => ({ ...row, biggest: mass(row.best) })),
  }
}
function detail(d, i, pref) {
  const chosen = fittingBait(i, pref),
    s = slots[i]
  return {
    ...fish(i),
    count: d.counts[i],
    biggest: mass(d.max[i]),
    note: s.note,
    spotName: lakes[s.spot],
    chosen,
    choices: lureChoices(i).map((k) => ({ ...gear[k + 8], effect: baitShort[k] })),
  }
}
function visit(d, region, pick) {
  const ids = trophies[region],
    i = ids[pick],
    k = fittingBait(i, d.bait)
  return {
    ...spots[region],
    options: ids.map(fish),
    pick,
    current: fish(i),
    lure: gear[8 + k],
    seen: library[region].filter((id) => d.counts[id]).length,
  }
}
function radio(d, room) {
  const [, title, instruments, ambient] = themes[room]
  return { song: { ...spots[room], title, instruments, ambient }, mix: d.mix.slice(), playing: d.playing }
}
function catchResult(event) {
  const { i } = event
  return {
    ...event,
    item: fish(i),
    title:
      event.kind === 'miss'
        ? '这次脱钩了'
        : event.fresh
          ? '点亮新图鉴'
          : event.best
            ? '刷新重量纪录'
            : '成功钓获',
    weight: mass(event.w || 0),
    place: lakes[slots[i].spot],
    bonus: (event.points || []).join(' · '),
  }
}
module.exports = { summary, book, places, basket, detail, visit, radio, kit, catchResult, sounds, spots }
