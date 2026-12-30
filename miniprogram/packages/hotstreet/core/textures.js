const { loadTexture } = require('./media')
function fitPortrait(key, img) {
  if (key !== 'roster' || typeof wx === 'undefined' || !wx.createOffscreenCanvas) return img
  // This portrait grid is drawn only at 66 px in the HUD.
  try {
    const width = 560,
      height = 840
    const page = wx.createOffscreenCanvas({ type: '2d', width, height })
    if (!page || page.width !== width || page.height !== height) return img
    const g = page.getContext('2d')
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, width, height)
    return page
  } catch (e) {
    return img
  }
}
function bank(canvas, onError, inked = require('./inks')) {
  const sizes = require('./cost')
  const assets = {},
    req = new Map(),
    order = new Map(),
    pinned = new Set()
  let bytes = 0,
    peak = 0,
    disposed = false
  const LIMIT = (typeof wx !== 'undefined' && wx.createOffscreenCanvas ? 101 : 122) * 1024 * 1024
  // Retain only the full-resolution cels needed by this specific bout.
  // Rectangles in inks remain in the original image's coordinate system.
  const cuts = new Map()
  function select(ids) {
    const wanted = new Set(ids)
    for (const [key, layout] of Object.entries(inked)) {
      if (!key.startsWith('fitCel')) continue
      let w = 0,
        h = 0,
        boxes = {}
      for (const [p, b] of Object.entries(layout.box)) {
        if (!wanted.has((p - 700) % 16)) continue
        boxes[p] = [0, h, ...b.slice(2)]
        w = Math.max(w, b[2])
        h += b[3]
      }
      const prior = cuts.get(key)
      if (prior && Object.keys(prior.boxes).join() === Object.keys(boxes).join()) continue
      if (order.has(key)) {
        bytes -= order.get(key)
        order.delete(key)
        delete assets[key]
      }
      if (w) cuts.set(key, { boxes, w, h })
      else cuts.delete(key)
    }
    let saved = 0
    if (typeof wx !== 'undefined' && wx.createOffscreenCanvas) {
      for (const [key, cut] of cuts) saved += sizes[key] - cut.w * cut.h * 4
    }
    return saved
  }
  function retain(key, im) {
    if (!cuts.has(key) || typeof wx === 'undefined' || !wx.createOffscreenCanvas) return fitPortrait(key, im)
    const { boxes, w, h } = cuts.get(key)
    try {
      const page = wx.createOffscreenCanvas({ type: '2d', width: w, height: h })
      if (page.width !== w || page.height !== h) return im
      const c = page.getContext('2d')
      for (const [p, r] of Object.entries(boxes)) {
        const b = inked[key].box[p]
        c.drawImage(im, b[0], b[1], b[2], b[3], r[0], r[1], r[2], r[3])
      }
      return { width: w, height: h, page, boxes }
    } catch (e) {
      return im
    }
  }
  function use(k) {
    if (!assets[k]) return false
    const size = order.get(k)
    order.delete(k)
    order.set(k, size)
    return true
  }
  function trim() {
    for (const [k, size] of order) {
      if (bytes <= LIMIT) return
      if (pinned.has(k)) continue
      bytes -= size
      delete assets[k]
      order.delete(k)
    }
  }
  function get(k) {
    if (disposed || !k || use(k)) return Promise.resolve()
    if (req.has(k)) return req.get(k)
    const p = new Promise((resolve, reject) => {
      const im = canvas.createImage()
      im.onload = () => {
        if (!disposed) {
          const bitmap = retain(k, im),
            size = bitmap.width * bitmap.height * 4
          bytes += size
          peak = Math.max(peak, bytes)
          assets[k] = bitmap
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
        reject(new Error('画库加载失败 ' + k))
      }
      loadTexture(k)
        .then((path) => {
          if (disposed) {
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
    for (const [k, amount] of order) {
      if (pinned.has(k)) continue
      order.delete(k)
      bytes -= amount
      delete assets[k]
    }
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
    cache,
    use,
    pin,
    trim,
    load,
    measure: () => ({ bytes, peak, count: order.size, pending: req.size }),
    dispose() {
      disposed = true
      for (const k in assets) delete assets[k]
      order.clear()
      req.clear()
      pinned.clear()
    },
  }
}
module.exports = { bank }
