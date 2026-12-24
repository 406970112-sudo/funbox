const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { PNG } = require('pngjs')
const { imageSize } = require('image-size')
const source = require('../../frontend/scripts/mini-asset-source.cjs')
const seed = require('../config/asset-seed')
const online = require('../utils/online-assets')
const { atlases, atlasSizes, frames, images, sounds } = require('../packages/zombie/media-manifest')
const read = key => fs.readFileSync(source(key))
const keys = [...atlases, ...Object.values(images), ...Object.values(sounds)].sort()

test('僵尸媒体与首次启动的发布清单一致，原生分包不携带媒体文件或内联数据', () => {
  assert.deepEqual(keys, Object.keys(seed).filter(key => key.startsWith('zombie/')).sort())
  assert.deepEqual(keys, fs.readdirSync(source('zombie')).filter(f => !f.startsWith('.')).map(f => 'zombie/' + f).sort())
  for (const key of keys) {
    assert.match(key, /^zombie\/[a-z0-9-]+\.(png|jpg|mp3)$/)
    assert.equal(source(key), path.resolve(__dirname, '../../frontend/assets', key))
    const digest = createHash('sha1').update(read(key)).digest('hex')
    assert.equal(seed[key], digest, key)
    assert.ok(online.assetUrl(key).endsWith('/' + key.replace('.', '.' + digest + '.')), key)
  }
  const folder = path.resolve(__dirname, '../packages/zombie')
  assert.equal(fs.existsSync(path.resolve(__dirname, '../assets/zombie')), false)
  for (const file of fs.readdirSync(folder, { recursive: true })) {
    const name = path.join(folder, file)
    if (fs.statSync(name).isDirectory()) continue
    assert.doesNotMatch(file, /\.(png|webp|avif|svg|jpe?g|gif|mp3|wav|aac|m4a|ogg)$/i)
    assert.doesNotMatch(fs.readFileSync(name, 'utf8'), /data:(?:image|audio)\/|;base64,/i, file)
  }
})

// 实际解码调色板和透明通道，分别检查浅色、深色卡片上的可见像素。
function visible(id, page, x = 0, y = 0, w = page.width, h = page.height) {
  const { data, width, height } = page
  assert.ok([x, y, w, h].every(Number.isInteger), id)
  assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height, id)
  let clear = 0, onWhite = 0, onDark = 0
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) {
      const i = 4 * (width * row + col)
      if (data[i + 3] < 8) clear++
      if (data[i + 3] < 220) continue
      if (Math.min(data[i], data[i + 1], data[i + 2]) < 165) onWhite++
      if (Math.max(data[i], data[i + 1], data[i + 2]) > 125) onDark++
    }
  }
  assert.ok(Math.min(clear, onWhite, onDark) > w * h * 0.05, id + ' 透明度或明暗对比不足')
}

test('iOS 首屏入口、立绘、标题为透明 PNG，地图和分享卡为完整 JPEG', () => {
  for (const name of ['entry', 'home', 'logo']) {
    const key = images[name]
    assert.match(key, /\.png$/)
    const image = PNG.sync.read(read(key))
    assert.ok(image.width >= 200 && image.height >= 150, key)
    if (name === 'entry') assert.equal(image.width, image.height)
    visible(key, image)
  }
  for (const name of ['map0', 'map1', 'map2', 'share']) {
    const key = images[name]
    assert.match(key, /\.jpg$/)
    const bytes = read(key)
    const { type, width, height } = imageSize(bytes)
    assert.equal(type, 'jpg', key)
    assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, key)
    assert.ok(width >= 640, key)
    assert.equal(width / height, name === 'share' ? 5 / 4 : 4, key)
  }
})

test('图集与原型编号对应，所有实体、道具、枪械、精英和首领切片都有可见内容且互不重叠', () => {
  const expected = [[0, 21], [23, 32], [34, 58], [60, 75], [80, 91], [100, 115], [120, 135], [140, 142]]
  for (const [first, last] of expected) {
    for (let id = first; id <= last; id++) assert.ok(frames[id], '缺少切片 ' + id)
  }
  const pages = atlases.map((key, i) => {
    const p = PNG.sync.read(read(key))
    assert.deepEqual([p.width, p.height], atlasSizes[i], key)
    assert.ok(Math.max(p.width, p.height) <= 2048, key)
    return p
  })
  const placed = atlases.map(() => [])
  for (const [id, [page, x, y, w, h]] of Object.entries(frames)) {
    assert.ok(pages[page], id)
    visible(id, pages[page], x, y, w, h)
    for (const [other, l, t, r, b] of placed[page]) {
      assert.ok(x >= r || x + w <= l || y >= b || y + h <= t, id + ' 与 ' + other + ' 重叠')
    }
    placed[page].push([id, x, y, x + w, y + h])
  }
})

test('音乐、12 把枪和交互音效各有独立 MP3，逐帧校验采样率和文件完整性', () => {
  const guns = Array.from({ length: 12 }, (_, i) => 'gun' + i)
  const effects = 'hit pop boom crit iceKO smash hurt tap pickup upgrade win lose'.split(' ')
  const names = ['bgm', ...guns, ...effects]
  assert.equal(new Set(names.map(name => seed[sounds[name]])).size, names.length)
  // 当前音频统一为 MPEG-1 Layer III，采样率 44.1 kHz，每帧 1152 个样本。
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
  for (const name of names) {
    assert.match(sounds[name], /\.mp3$/)
    const bytes = read(sounds[name])
    let pos = 0, count = 0
    while (pos < bytes.length) {
      assert.equal(bytes.readUInt16BE(pos) & 0xfffe, 0xfffa, name)
      const format = bytes[pos + 2]
      const rate = kbps[format >> 4]
      assert.ok(rate && (format & 12) === 0, name)
      pos += Math.floor(144000 * rate / 44100) + ((format >> 1) & 1)
      count++
    }
    assert.equal(pos, bytes.length, name)
    assert.ok(count * 1152 / 44100 >= (name === 'bgm' ? 30 : 0.05), name)
  }
})

function mount(t, load = async key => 'wxfile://usr/' + key) {
  const id = require.resolve('../packages/zombie/media')
  delete require.cache[id]
  const requests = t.mock.method(online, 'loadAsset', load)
  t.after(() => {
    delete require.cache[id]
    delete global.wx
  })
  return { ...require(id), requests }
}

test('冷启动完成后 Canvas 与原生裁切使用同一张本地图，首次绘制不依赖音乐或分享图', async t => {
  const { loadMedia, slice, shareImage, requests } = mount(t)
  const canvas = {
    createImage() {
      return {
        set src(file) {
          this.path = file
          const key = file.slice('wxfile://usr/'.length)
          Object.assign(this, imageSize(read(key)))
          this.onload()
        }
      }
    }
  }
  const progress = []
  const { paths, sprites } = await loadMedia(canvas, (n, total) => progress.push(n / total), () => true)
  assert.equal(progress.at(-1), 1)
  assert.deepEqual(Object.keys(paths).sort(), [...atlases, images.logo, images.home, images.map0, images.map1, images.map2].sort())
  assert.equal(requests.mock.callCount(), Object.keys(paths).length)
  assert.equal(shareImage(), online.assetUrl(images.share))
  for (const [id, [i, x, y, w, h]] of Object.entries(frames)) {
    const { image, width, height, ...coords } = sprites[id]
    assert.deepEqual([coords.x, coords.y, width, height], [x, y, w, h])
    assert.equal(image.path, paths[atlases[i]])
    const tile = slice(paths, id)
    assert.equal(tile.src, image.path)
    const crop = Array.from(tile.css.matchAll(/(-?[\d.]+)%/g), m => Number(m[1]))
    assert.deepEqual(crop, [-100 * x / w, -100 * y / h, 100 * image.width / w, 100 * image.height / h])
  }
})

test('下载失败或图集版本尺寸不符时拒绝开局，退出后忽略下载结果', async t => {
  let offline = true
  const { loadMedia } = mount(t, async key => offline ? '' : key)
  const canvas = { createImage: () => ({ set src(_) { this.onload() }, width: 1, height: 1 }) }
  await assert.rejects(loadMedia(canvas, assert.fail, () => true), /下载/)
  offline = false
  await assert.rejects(loadMedia(canvas, () => {}, () => true), /版本/)
  assert.equal(await loadMedia(canvas, assert.fail, () => false), undefined)
})

function players() {
  const pool = []
  global.wx = {
    createInnerAudioContext() {
      const player = {
        play() {
          assert.match(this.src, /^wxfile:\/\/usr\/zombie\/.+\.mp3$/)
          assert.ok(!this.destroyed)
          this.active = true
        },
        pause() { this.active = false },
        stop() { this.active = false },
        destroy() { this.destroyed = true }
      }
      pool.push(player)
      return player
    }
  }
  return pool
}
const flush = () => new Promise(resolve => setImmediate(resolve))

test('静音时不下载，音乐和音效独立开关，隐藏暂停，重返复用播放器，退出全部销毁', async t => {
  const { Mixer, requests } = mount(t)
  const pool = players()
  const mixer = new Mixer()
  mixer.configure(false, false, true)
  mixer.warm(0, 1)
  mixer.play('hit')
  assert.equal(requests.mock.callCount(), 0)
  mixer.configure(false, true, true)
  mixer.play('gun0')
  await flush()
  assert.equal(pool.length, 1)
  const music = pool[0]
  assert.ok(music.loop && music.active && music.src.endsWith(sounds.bgm))
  mixer.configure(true, false, true)
  assert.equal(music.active, false)
  mixer.warm(0, 1)
  mixer.warm(0, 1)
  await flush()
  const downloads = requests.mock.calls.map(c => c.arguments[0])
  assert.equal(new Set(downloads).size, downloads.length)
  for (const key of ['gun0', 'gun1', 'hit', 'boom', 'pickup', 'upgrade', 'hurt', 'tap']) mixer.play(key)
  assert.equal(pool.length, 6)
  assert.ok(pool.slice(1).every(v => v.active))
  mixer.configure(true, true, false)
  assert.ok(pool.every(v => !v.active))
  mixer.configure(true, true, true)
  assert.ok(music.active && pool.length === 6)
  mixer.dispose()
  assert.ok(pool.every(v => v.destroyed))
})

test('退出后完成的音频下载不会启动音乐或补播枪声', async t => {
  const { Mixer } = mount(t)
  const pool = players()
  const mixer = new Mixer()
  mixer.configure(true, true, true)
  mixer.play('gun0')
  mixer.dispose()
  await flush()
  assert.equal(pool.length, 0)
})

test('快速切换前后台丢弃上次的枪声，新一发可立即播放且不会重复触发', async t => {
  const { Mixer } = mount(t)
  const pool = players()
  const mixer = new Mixer()
  mixer.configure(true, false, true)
  mixer.play('gun1')
  mixer.configure(true, false, false)
  mixer.configure(true, false, true)
  await flush()
  assert.equal(pool.length, 0)
  mixer.play('gun1')
  mixer.play('gun1')
  assert.equal(pool.length, 1)
  assert.ok(pool[0].active && pool[0].src.endsWith(sounds.gun1))
  mixer.dispose()
})

test('入口透明留白、居中和对比度适合首页、发现、搜索和最近使用的主题底色', () => {
  const { FESTIVALS } = require('../utils/festivals')
  const { ROLE_THEMES } = require('../utils/role-themes')
  const { resolveTheme, THEMES } = require('../utils/theme')
  const { data, width, height } = PNG.sync.read(read(images.entry))
  const template = name => fs.readFileSync(path.resolve(__dirname, '../' + name + '.wxml'), 'utf8')
  const zombie = require('../utils/home-layout').CARDS.find(item => item.id === 'zombie')
  assert.equal(zombie.icon, 'zombie/entry.png')
  assert.match(template('pages/index/panel'), /bindtap="openHomeCard"/)
  assert.match(template('templates/home-layout'), /src="{{card.icon}}" mode="aspectFit" fallback=""/)
  assert.match(template('templates/home-layout'), /class="zombie-placeholder"/)
  for (const view of ['pages/discover/panel', 'templates/discover-entry']) {
    const markup = template(view)
    assert.match(markup, /<fb-asset[^>]*src="zombie\/entry.png"[^>]*fallback=""[^>]*mode="aspectFit"[^>]*>\s*<view class="zombie-placeholder"/)
    assert.match(markup, /bindtap="open(Zombie|RecentTool)"/)
  }
  for (const id of THEMES) assert.equal(resolveTheme('auto', { defaultTheme: id }).effectiveTheme, id)

  const backgrounds = new Set([
    '#eef5ff', '#d3e5ff', '#fff7e9', '#ffe7c3', '#f4f7fc', '#ffffff',
    '#faffff', '#c9e8ff', '#f5fbff', '#d6eaff', '#f0f7ff', '#d6e6fc',
    '#fff6df', '#ffd5b8', '#fff6e2', '#ffdbc3', '#ffede2'
  ])
  for (const { style } of [...FESTIVALS, ...ROLE_THEMES]) {
    for (const [, color] of style.matchAll(/--(?:fest|role)-(?:mist|tint|rose|card|shade):([^;]+)/g)) backgrounds.add(color)
  }
  const pixels = []
  let left = width, top = height, right = 0, bottom = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 180) continue
    const x = i / 4 % width, y = Math.floor(i / 4 / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
    pixels.push(i)
  }
  assert.ok(Math.min(left, top, width - 1 - right, height - 1 - bottom) >= width * 0.02)
  assert.ok(Math.abs(left + right + 1 - width) < width * 0.06)
  assert.ok(Math.abs(top + bottom + 1 - height) < height * 0.06)
  for (const bg of backgrounds) {
    const [r,g,b] = bg.startsWith('#') ? bg.slice(1).match(/../g).map(v => parseInt(v, 16)) : bg.match(/\d+/g).map(Number)
    let distinct = 0
    for (const i of pixels) {
      if (Math.abs(data[i] - r) + Math.abs(data[i+1] - g) + Math.abs(data[i+2] - b) > 135) distinct++
    }
    assert.ok(distinct > width * height * 0.25, bg)
  }
})

test('入口冷启动断网时保留准星占位，联网更新和离屏重挂均能恢复同一张图', async t => {
  let definition, refresh, local = ''
  const file = require.resolve('../components/fb-asset/index')
  delete require.cache[file]
  global.Component = spec => { definition = spec }
  t.after(() => { delete global.Component; delete require.cache[file] })
  t.mock.method(online, 'subscribeAssets', fn => {
    refresh = fn
    return () => { refresh = null }
  })
  t.mock.method(online, 'cachedAsset', () => local)
  t.mock.method(online, 'loadAsset', async () => local)
  require(file)
  const attach = () => {
    const view = {
      ...definition.methods,
      data: { src: images.entry, path: '', fallback: '' },
      setData(patch) { Object.assign(this.data, patch) }
    }
    definition.lifetimes.attached.call(view)
    return view
  }
  const view = attach()
  assert.equal(view.data.path, '')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(view.data.path, online.assetUrl(images.entry))
  view.onError()
  assert.equal(view.data.path, '')
  local = 'wxfile://usr/entry.png'
  await refresh()
  assert.equal(view.data.path, local)
  definition.lifetimes.detached.call(view)
  assert.equal(refresh, null)
  const next = attach()
  assert.equal(next.data.path, local)
  definition.lifetimes.detached.call(next)
})
