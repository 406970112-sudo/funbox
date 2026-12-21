'use strict'

const { basics, recipes, perks } = require('./catalog')
const { shuffle } = require('./random')

module.exports = function installDeck(game) {
  const { duo, mods, opening } = game
  const built = [],
    owned = (key) => !!mods[key],
    evolved = (g) => owned('evo' + g)
  const matches = (k) => recipes.filter((r) => r[0] === k || r[1] === k)
  const completed = (r) => owned(r[0]) && owned(r[1])
  const linksWon = () => recipes.filter(completed)
  const hasRoom = (r) => Number(owned(r[0])) + Number(owned(r[1]))
  const gems = () => linksWon().length - built.filter((k) => k.startsWith('evo')).length
  const mixHand = (list) => shuffle(list, game.cardsRandom)
  let offers = [],
    reroll = false,
    offerGun = -1
  function roll(reset = false, focusLink = -1) {
    if (game.status !== 'pick') return []
    // 暂缓选择后保留原来的手牌和刷新次数，换枪或获得过关赠品后重新检查。
    if (offers.length && offerGun === game.gun && offers.every((k) => !owned(k)) && (!reset || !reroll))
      return offers.slice()
    const old = reset ? [...offers] : []
    offerGun = game.gun
    reroll = !reset
    offers = []
    const put = (k) => {
      if (k && offers.length < 3 && !owned(k) && !offers.includes(k) && !old.includes(k)) offers.push(k)
    }
    if (!recipes[focusLink]) focusLink = -1
    if (!built.length) {
      const seeds = recipes.slice(0, 6).map((r) => r[0])
      if (!reset && opening === 1 && game.gun === 6) ['arc', 'fire', 'drone'].forEach(put)
      if (!reset) put(seeds[[5, 1, 4, 5, 5, 1, 0, 1, 2, 4, 0, 3][game.gun]])
      mixHand(seeds).forEach(put)
      if (offers.length < 3) ['power', 'speed', 'shield'].filter((k) => perks[k]).forEach(put)
    } else {
      const s = game,
        g = game.gun
      const pool = mixHand(
        basics.filter(
          (k) =>
            !owned(k) &&
            (duo || perks[k][3] !== '双人') &&
            (perks[k][3] !== '冒险' || built.length >= 3) &&
            (k !== 'shatter' || game.gun === 8 || game.skill === 2 || owned('ice') || owned('side')) &&
            (k !== 'heal' || Math.min(s.p.hp, duo ? s.q.hp : 100) < 80)
        )
      )
      const shuffled = mixHand(recipes.filter((r) => hasRoom(r) === 1))
      const ready = shuffled
        .filter((r) => recipes.indexOf(r) < 6)
        .concat(shuffled.filter((r) => recipes.indexOf(r) >= 6))
        .map((r) => (owned(r[0]) ? r[1] : r[0]))
      const peaks = mixHand(
        linksWon()
          .map((r) => 'peak' + recipes.indexOf(r))
          .filter((k) => !owned(k))
      )
      if (gems() > 0 && !evolved(g)) put('evo' + g)
      if (built.length === 1 && ready.length) put(ready[0])
      if (focusLink >= 0) recipes[focusLink].slice(0, 2).forEach(put)
      if (s.p.hp <= 35 && s.p.hp > 0) put('heal')
      if (peaks.length) put(peaks[0])
      if (duo && built.length >= 3 && !reset && built.length % 2 === 1)
        put(pool.find((k) => perks[k][3] === '双人'))
      if (!reset && s.cause.includes('接通')) put(pool.find((k) => perks[k][3] === '冒险'))
      if (ready.length) put(ready[0])
      if (built.length === 1) ready.forEach(put)
      if (!offers.length)
        pool
          .filter((k) => matches(k).length)
          .forEach((k) => {
            if (offers.length < 2) put(k)
          })
      const opt = pool.find((k) => !ready.includes(k) && !['life', 'magnet', 'rescue', 'heal'].includes(k))
      put(opt)
      ready.forEach(put)
      peaks.forEach(put)
      pool.forEach(put)
      if (offers.length < 3) {
        const backup = old.splice(0)
        backup.forEach(put)
      }
    }

    return offers.slice()
  }
  function recordUpgrade(key) {
    built.push(key)
    offers = []
    reroll = false
  }
  function deckStats() {
    const bonusArms = Object.keys(mods).filter((key) => perks[key] && !built.includes(key))
    return { built: built.slice(), bonusArms, gems: gems(), offers: offers.slice(), reroll }
  }
  Object.assign(game, { recordUpgrade, deckStats, roll })
}
