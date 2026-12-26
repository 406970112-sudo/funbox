const tracks = [
  ['云端花园', '云朵踮脚', 108],
  ['樱花小镇', '花见小径', 96],
  ['糖霜乐园', '布丁弹弹', 120],
  ['落日沙海', '橘子色沙丘', 96],
  ['熔岩龙谷', '小龙巡逻', 120],
  ['椰风海岸', '午后冲浪', 108],
  ['珊瑚秘境', '珊瑚摇篮', 90],
  ['萤光菇林', '蘑菇夜灯', 108],
  ['极光冰川', '雪地来信', 90],
  ['星环宇宙', '绕星一圈', 108],
]
const textures = [
  '鸟鸣 · 草叶轻响',
  '风铃 · 木板轻响',
  '糖粒 · 果冻弹跳',
  '风沙 · 细沙摩擦',
  '熔岩 · 小石碰撞',
  '潮汐 · 浪花拍岸',
  '水流 · 气泡浮起',
  '虫鸣 · 软菇回弹',
  '雪风 · 冰晶轻响',
  '星尘 · 失重滑音',
]
const scenes = tracks.map(([name, track, bpm], id) => ({
  id,
  name,
  track,
  bpm,
  sounds: textures[id],
  duration: 3840 / bpm,
}))
const gear = [
  ['wing', '云朵翅膀', '跌出画面时，救回一次', '坠落保护'],
  ['magnet', '吸金磁铁', '8 秒内吸取附近的金币', '自动吸金'],
  ['shield', '泡泡护盾', '抵挡一次尖刺或触顶伤害', '护盾就绪'],
  ['star', '双倍星星', '8 秒内拾取的金币翻倍', '金币 ×2'],
  ['clock', '慢速沙漏', '6 秒内减缓平台上升', '平台减速'],
].map(([id, name, hint, effect]) => ({ id, name, hint, effect, icon: 'loot-' + id }))
const outfits = [
  ['飞行员', 0, '#acd6ff', '#effbff'],
  ['薄荷芽', 0, '#8fe5d6', '#edffe5'],
  ['樱花喵', 20, '#ffbdd3', '#fff2d9'],
  ['星空王', 60, '#aa9aff', '#eee6ff'],
].map(([name, cost, a, b], id) => ({ id, name, cost, sky: 'linear-gradient(' + a + ', ' + b + ')' }))
const samples = [
  ['meow', '猫咪', 'smile'],
  ['coin', '金币', 'coin'],
  ['perfect', '正中', 'star'],
  ['combo', '连击', 'bars'],
  ['magnet', '磁铁', 'loot-magnet'],
  ['shield', '护盾', 'loot-shield'],
  ['star', '双倍星', 'loot-star'],
  ['clock', '沙漏', 'loot-clock'],
  ['saved', '救回', 'loot-wing'],
  ['heal', '回血', 'hp'],
  ['chest', '宝箱', 'chest'],
  ['win', '通关', 'cup'],
].map(([id, name, icon]) => ({ id, name, icon }))
const obstacles = [
  ['grass', '安全岛', '正中多得 1 金币'],
  ['belt', '传送带', '沿箭头方向移动'],
  ['spring', '弹簧板', '踩上去会向上弹'],
  ['crumble', '碎木板', '即将碎裂，尽快离开'],
  ['spike', '尖刺板', '踩到扣 1 颗心'],
  ['coin', '金币', '每拾取 5 枚回 1 颗心'],
].map(([icon, name, hint]) => ({ icon, name, hint }))
const tabs = [
  ['rules', 'book'],
  ['gear', ''],
  ['atlas', 'globe'],
  ['closet', 'closet'],
  ['scores', 'bars'],
].map(([id, icon]) => ({ id, icon }))

function clock(time) {
  const pad = (n) => ('0' + Math.floor(n)).slice(-2)
  return pad(time / 60) + ':' + pad(time % 60)
}

const valid = (n, max, fallback = 0) => (Number.isInteger(n) && n >= 0 && n <= max ? n : fallback)
function restore(data) {
  const raw = data || {},
    m = raw.mix || {}
  const runs = (Array.isArray(raw.runs) ? raw.runs : [])
    .filter((r) => valid(r?.level, 100))
    .slice(0, 5)
    .map((r) => ({
      level: r.level,
      coins: valid(r.coins, 10000),
      time: valid(r.time, 5999),
    }))
  const owned = outfits.map(({ id, cost }) => !cost || raw.owned?.[id] === true)
  return {
    runs,
    best: Math.max(valid(raw.best, 100), ...runs.map((r) => r.level)),
    wallet: valid(raw.wallet, Number.MAX_SAFE_INTEGER),
    owned,
    look: owned[valid(raw.look, 3)] ? valid(raw.look, 3) : 0,
    scene: valid(raw.scene, 9, 1),
    starter: gear.some((g) => g.id === raw.starter) ? raw.starter : 'wing',
    mix: {
      on: m.on !== false,
      music: valid(m.music, 100, 62),
      amb: valid(m.amb, 100, 55),
      fx: valid(m.fx, 100, 80),
    },
  }
}

function record(profile, g) {
  const row = { level: g.level, coins: g.coins, time: Math.floor(g.t) }
  profile.runs = [row, ...profile.runs.slice(0, 4)]
  profile.wallet += row.coins
  profile.best = Math.max(profile.best, row.level)
}
function dress(profile, id) {
  const outfit = outfits[id]
  if (!outfit) return false
  if (!profile.owned[id]) {
    if (outfit.cost > profile.wallet) return false
    profile.wallet -= outfit.cost
    profile.owned[id] = true
  }
  profile.look = id
  return true
}
module.exports = { scenes, gear, outfits, obstacles, tabs, samples, clock, restore, record, dress }
