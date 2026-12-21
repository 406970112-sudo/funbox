const manifest = require('./media-manifest')
const { loadAsset, assetUrl, cachedAsset } = require('../../utils/online-assets')

// Keep paths local to this session. The application downloader checks the digest
// before allowing a path to outlive the temporary download.
function decode(canvas, src) {
  return new Promise((resolve, reject) => {
    const img = canvas.createImage()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图集解码失败'))
    img.src = src
  })
}

async function loadMedia(canvas, notify, alive) {
  const { atlases, images, atlasSizes, makeSprites } = manifest
  const paths = {}
  const keys = [images.logo, images.home, images.map0, ...atlases, images.map1, images.map2]
  let progress = 0
  const loaded = await Promise.all(
    keys.map(async (key) => {
      const path = await loadAsset(key)
      if (!alive()) return
      if (!path) throw new Error('街区资源未下载完成，请检查网络')
      paths[key] = path
      const index = atlases.indexOf(key)
      let image
      if (index >= 0) {
        image = await decode(canvas, path)
        const [w, h] = atlasSizes[index]
        if (image.width !== w || image.height !== h) throw new Error('图集版本不兼容，请更新小程序')
      }
      if (alive()) notify(++progress, keys.length, paths)
      return image
    })
  )
  if (!alive()) return
  return { paths, sprites: makeSprites(atlases.map((key) => loaded[keys.indexOf(key)])) }
}

function slice(paths, id) {
  const rect = manifest.frames[id]
  if (!rect) return {}
  const [p, x, y, w, h] = rect
  const [sw, sh] = manifest.atlasSizes[p]
  return {
    src: paths[manifest.atlases[p]] || '',
    css:
      'left:' +
      (-100 * x) / w +
      '%;top:' +
      (-100 * y) / h +
      '%;width:' +
      (100 * sw) / w +
      '%;height:' +
      (100 * sh) / h +
      '%;'
  }
}

function shareImage() {
  const key = manifest.images.share
  return cachedAsset(key) || assetUrl(key)
}

// Reuse the heavier effects as cues for outdoor boss attacks.
const bossCues = { entry0: 'smash', entry1: 'iceKO', entry2: 'boom', phase: 'upgrade', snare: 'hurt' }

// Keep a small fixed pool, especially on iOS. No music/audio downloads while muted.
class Mixer {
  constructor() {
    this.generation = 0
    this.enabled = this.music = this.live = false
    this.channels = []
    this.paths = {}
    this.pending = new Map()
    this.last = {}
  }
  configure(sound, music, live) {
    this.live = live
    this.enabled = live && sound
    this.music = live && music
    if (!this.enabled) {
      this.generation++
      this.last = {}
      for (const v of this.channels) v.stop()
    }
    if (!this.music && this.track) this.track.pause()
    if (this.music && !this.track) {
      this.fetch('bgm').then((src) => {
        if (!this.music || !src || this.track || !wx.createInnerAudioContext) return
        this.track = wx.createInnerAudioContext()
        this.track.loop = true
        this.track.volume = 0.31
        this.track.src = src
        this.track.play()
      })
    } else if (this.music && this.track) this.track.play()
  }
  fetch(key) {
    if (!manifest.sounds[key]) return Promise.resolve('')
    if (!this.pending.has(key))
      this.pending.set(
        key,
        loadAsset(manifest.sounds[key]).then((path) => {
          this.pending.delete(key)
          this.paths[key] = path
          return path
        })
      )
    return this.pending.get(key)
  }
  warm(gun, mate) {
    if (!this.enabled) return
    for (const key of ['gun' + gun, 'gun' + mate, 'hit', 'boom', 'pickup', 'upgrade', 'hurt', 'tap']) {
      if (!this.paths[key]) this.fetch(key)
    }
  }
  play(key) {
    if (!this.enabled || !wx.createInnerAudioContext) return
    key = bossCues[key] || key
    if (!manifest.sounds[key]) return
    const now = Date.now()
    if (now - (this.last[key] || 0) < (key === 'hit' ? 145 : 85)) return
    this.last[key] = now
    if (!this.paths[key]) {
      const generation = this.generation
      this.fetch(key).then((path) => {
        if (path && this.enabled && this.generation === generation && Date.now() - now < 450) this.emit(key)
      })
    } else this.emit(key)
  }
  emit(key) {
    const audio = this.channels.length < 5 ? wx.createInnerAudioContext() : this.channels.shift()
    this.channels.push(audio)
    if (audio.src) audio.stop()
    audio.volume = key === 'hit' ? 0.14 : key.startsWith('gun') ? 0.28 : 0.52
    audio.src = this.paths[key]
    audio.play()
  }
  dispose() {
    this.generation++
    this.enabled = this.live = this.music = false
    for (const a of this.channels) a.destroy()
    this.channels = []
    if (this.track) this.track.destroy()
    this.track = null
  }
}
module.exports = { loadMedia, slice, Mixer, shareImage }
