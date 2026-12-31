const { loadTexture } = require('./media')

// Source images belong to the stage canvas. Copying them through an
// offscreen 2D canvas can silently produce transparent frames on devices.
function bank(canvas, onError) {
  const sizes = require('./cost')
  const assets = {},
    req = new Map(),
    order = new Map(),
    pinned = new Set()
  let bytes = 0,
    peak = 0,
    reduced = false,
    disposed = false
  const LIMIT = 122 * 1024 * 1024
  // These embellishments already have drawing paths that work without
  // the bitmap. Never discard an actor, stage, portrait or main skill.
  const skip = k => reduced && /^(post\d+|glaze|flint|surgeIce|surgeJet)$/.test(k)
  // Everything loaded for a bout is pinned. Reserve space before decoding
  // stage decorations and extra sparks, prioritizing both fighters' skills.
  function select(required, extras) {
    const keys = Array.from(new Set(required)).filter(k => !skip(k))
    let bytesLeft = LIMIT - keys.reduce((sum, k) => sum + sizes[k], 0)
    for (const k of extras) {
      if (skip(k) || sizes[k] > bytesLeft) continue
      keys.push(k)
      bytesLeft -= sizes[k]
    }
    return keys
  }
  function release(k) {
    bytes -= order.get(k)
    order.delete(k)
    delete assets[k]
  }
  function reduce() {
    reduced = true
    for (const k of Object.keys(assets)) if (skip(k)) release(k)
  }
  const watch = typeof wx !== 'undefined' && wx.onMemoryWarning && wx.offMemoryWarning
  if (watch) wx.onMemoryWarning(reduce)
  function use(k) {
    if (!assets[k]) return false
    const size = order.get(k)
    order.delete(k)
    order.set(k, size)
    return true
  }
  function trim() {
    for (const k of order.keys()) {
      if (bytes <= LIMIT) return
      if (pinned.has(k)) continue
      release(k)
    }
  }
  function get(k) {
    if (disposed || !k || skip(k) || use(k)) return Promise.resolve()
    if (req.has(k)) return req.get(k)
    const p = new Promise((resolve, reject) => {
      const im = canvas.createImage()
      im.onload = () => {
        if (!disposed && !skip(k)) {
          const size = im.width * im.height * 4
          bytes += size
          peak = Math.max(peak, bytes)
          assets[k] = im
          order.set(k, size)
          trim()
        }
        im.onload = im.onerror = null
        req.delete(k)
        resolve()
      }
      im.onerror = () => {
        im.onload = im.onerror = null
        req.delete(k)
        if (disposed || skip(k)) resolve()
        else reject(new Error('画库加载失败 ' + k))
      }
      loadTexture(k)
        .then((path) => {
          if (disposed || skip(k)) {
            im.onload = im.onerror = null
            req.delete(k)
            resolve()
            return
          }
          if (!path) return im.onerror()
          im.src = path
        })
        .catch(() => {
          if (im.onerror) im.onerror()
        })
    })
    req.set(k, p)
    return p
  }
  // Images that are going to be drawn always have priority. Reserve space
  // for in-flight decodes before fetching an optional upcoming exposure.
  function cache(k) {
    if (disposed || !k || use(k) || req.has(k)) return
    if (!pinned.has(k)) {
      let required = sizes[k] || 0
      for (const key of pinned) required += order.get(key) || sizes[key] || 0
      for (const key of req.keys()) if (!pinned.has(key)) required += sizes[key] || 0
      if (required > LIMIT) return
    }
    get(k).catch((e) => {
      if (!disposed) onError(e.message)
    })
  }
  function pin(list) {
    pinned.clear()
    for (let k of list) if (k) pinned.add(k)
    trim()
  }
  async function load(list, count) {
    let todo = Array.from(new Set(list)),
      done = 0
    pin(todo)
    for (const k of Object.keys(assets)) if (!pinned.has(k)) release(k)
    async function next() {
      while (todo.length && !disposed) {
        const k = todo.shift()
        await get(k)
        if (!disposed && count) count(++done)
      }
    }
    await Promise.all([next(), next(), next(), next()])
  }
  return {
    select,
    ensure: get,
    limit: LIMIT,
    assets,
    skip,
    cache,
    use,
    pin,
    trim,
    load,
    measure: () => ({ bytes, peak, count: order.size, pending: req.size }),
    dispose() {
      disposed = true
      if (watch) wx.offMemoryWarning(reduce)
      for (const k in assets) delete assets[k]
      order.clear()
      req.clear()
      pinned.clear()
    },
  }
}
module.exports = { bank }
