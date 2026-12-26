const { assetUrl, loadAsset, subscribeAssets } = require('../../utils/online-assets')
const { frames } = require('./sprites')

// A native Canvas image belongs to its canvas node. Keep only the current scene,
// any layer fading out, and the frames about to enter the viewport.
function createTextures(canvas, invalidate, onError) {
  const cache = new Map()
  const visible = new Set()
  let closed = false

  function load(key, previous) {
    const record = { url: assetUrl(key), image: previous && previous.image }
    cache.set(key, record)
    const current = () => !closed && cache.get(key) === record
    const fail = () => {
      if (!current() || record.failed) return
      record.failed = true
      onError(key)
    }
    loadAsset(key)
      .then((path) => {
        if (!current()) return
        if (!path) return fail()
        const image = canvas.createImage()
        image.onload = () => {
          if (!current()) return
          record.image = image
          invalidate()
        }
        image.onerror = fail
        image.src = path
      })
      .catch(fail)
    return record
  }
  function get(frame) {
    const key = frames[frame][0]
    visible.add(key)
    return (cache.get(key) || load(key)).image
  }
  function endFrame() {
    for (const key of cache.keys()) if (!visible.has(key)) cache.delete(key)
    visible.clear()
  }
  function refresh() {
    if (closed) return
    for (const [key, record] of cache) {
      if (record.failed || record.url !== assetUrl(key)) load(key, record)
    }
  }
  const unsubscribe = subscribeAssets(refresh)
  function destroy() {
    if (closed) return
    closed = true
    unsubscribe()
    visible.clear()
    cache.clear()
  }
  return { get, endFrame, refresh, destroy }
}

module.exports = { createTextures }
