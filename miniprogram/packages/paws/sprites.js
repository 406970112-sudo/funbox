// WXML uses small, individually cached PNGs. The canvas shares atlases across all visible platforms.
const icons = {}
for (const key of [
  'entry',
  'fly',
  'smile',
  'cloud',
  'title',
  'star',
  'coin',
  'cup',
  'book',
  'bars',
  'hp',
  'globe',
  'closet',
  'chest',
  'speaker',
  'muted',
  'grass',
  'belt',
  'spring',
  'crumble',
  'spike',
  'loot-shield',
  'loot-magnet',
  'loot-star',
  'loot-clock',
  'loot-wing',
  'mini1',
  'mini2',
  'mini3',
])
  icons[key] = 'paws/' + key + '.png'
icons.mini0 = icons.fly
for (let i = 0; i < 10; i++) icons['card' + i] = 'paws/card' + i + '.png'

// [asset key, source x, source y, width, height]. Frames have a gutter for filtered sampling.
const frames = {
  title: [icons.title, 0, 0, 867, 440],
  home: ['paws/home0.jpg', 0, 0, 867, 1152],
  trail: ['paws/parade.png', 0, 0, 867, 610],
  front: ['paws/parade.png', 0, 614, 867, 225],
  balloon: ['paws/parade.png', 2, 845, 203, 267],
  leaf: ['paws/parade.png', 215, 845, 102, 67],
}
const pieces = {
  cloud: [2, 2, 322, 185],
  spring: [328, 2, 320, 92],
  belt: [652, 2, 326, 80],
  rail: [2, 192, 320, 46],
  coin: [326, 192, 120, 120],
  brightCoin: [450, 192, 120, 120],
  cup: [574, 192, 120, 100],
  hp: [698, 192, 68, 69],
  star: [770, 192, 82, 84],
  arrow: [856, 192, 34, 44],
  spike: [2, 316, 64, 68],
  top: [70, 316, 64, 68],
  crumble: [138, 316, 80, 70],
  'loot-star': [2, 395, 160, 160],
  'loot-shield': [166, 395, 160, 160],
  'loot-magnet': [330, 395, 160, 160],
  'loot-clock': [494, 395, 160, 160],
  'loot-wing': [658, 395, 160, 160],
  chest: [822, 395, 160, 160],
}
for (const key of Object.keys(pieces)) frames[key] = ['paws/pieces.png', ...pieces[key]]
for (let id = 0; id < 10; id++) {
  const sheet = 'paws/floor' + id + '.png'
  frames['sky' + id] = ['paws/sky' + id + '.jpg', 0, 0, 660, 990]
  frames['main' + id] = [sheet, 2, 2, 381, 322]
  frames['side' + id] = [sheet, 387, 2, 314, 265]
  frames['board' + id] = [sheet, 2, 328, 317, 106]
}
for (let look = 0; look < 4; look++) {
  const hero = 'paws/hero' + look + '.png'
  const run = 'paws/run' + look + '.png'
  frames['mini' + look] = [icons['mini' + look], 0, 0, 380, 356]
  for (let j = 0; j < 10; j++) {
    const pose = j === 9 ? 'smile' : j === 8 ? 'blink' : 'fly' + j
    frames[pose + look] = [hero, 2 + (j % 2) * 420, 2 + Math.floor(j / 2) * 394, 416, 390]
  }
  for (let j = 0; j < 17; j++) {
    const pose = j === 16 ? 'idle' : j >= 8 ? 'glide' + (j - 8) : 'run' + j
    frames[pose + look] = [run, 2 + (j % 5) * 164, 2 + Math.floor(j / 5) * 154, 160, 150]
  }
}

module.exports = { icons, frames }
