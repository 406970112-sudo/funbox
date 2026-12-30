const { assetUrl, loadAsset } = require('../../../utils/online-assets')

const backgrounds = new Set(['stage', 'rain', 'snow', 'dock', 'grass', 'opera'])

function assetKey(id) {
  const name = id.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
  return 'hotstreet/' + name + (backgrounds.has(id) ? '.jpg' : '.png')
}

async function loadTexture(id) {
  const key = assetKey(id)
  const url = assetUrl(key)
  const path = await loadAsset(key)
  // The first manifest refresh may supersede a pending seed download.
  if (url !== assetUrl(key)) return loadAsset(key)
  return path
}

module.exports = { assetKey, loadTexture }
