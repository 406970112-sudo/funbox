// 开发者工具会把 2D 画布合成到 WXML 上方，普通 z-index 无法改变这个顺序。
// 真机保留同层渲染，不裁画布，也不增加每帧的节点查询。
function separateCanvas(api) {
  return api.getDeviceInfo?.()?.platform === 'devtools'
}

function revealControls(page, id, selector, layout) {
  const canvas = page.canvas
  const key = [canvas.width, canvas.height, layout].join('/')
  let mask = page.controlMask
  if (mask?.key !== key || mask.canvas !== canvas || (mask.retryAt && Date.now() >= mask.retryAt)) {
    const retries = mask?.key === key && mask.canvas === canvas ? mask.retries + 1 : 0
    mask = page.controlMask = { key, canvas, retries }
    const query = page.createSelectorQuery()
    query.select(id).boundingClientRect()
    query.selectAll(selector).fields({ rect: true, size: true, computedStyle: ['border-top-left-radius'] })
    query.exec(([frame, boxes]) => {
      if (page.controlMask !== mask) return
      // 模板刚挂载或正在切换窗口时，下一帧重测。持续为空时降低查询频率。
      if (!frame?.width || !frame.height || !boxes?.length) {
        mask.retryAt = Date.now() + (retries < 2 ? 0 : 250)
        return
      }
      mask.frame = frame
      mask.boxes = boxes
    })
  }
  if (!mask.frame) return
  const ctx = canvas.getContext('2d')
  const { left, top, width, height } = mask.frame
  ctx.save()
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
  for (const box of mask.boxes) {
    const x = box.left - left, y = box.top - top
    const w = box.width, h = box.height
    const r = w >= width ? 0 : Math.min(parseFloat(box['border-top-left-radius']) || 0, w / 2, h / 2)
    if (r) {
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(x + r, y)
      ctx.arcTo(x + w, y, x + w, y + h, r)
      ctx.arcTo(x + w, y + h, x, y + h, r)
      ctx.arcTo(x, y + h, x, y, r)
      ctx.arcTo(x, y, x + w, y, r)
      ctx.clip()
    }
    ctx.clearRect(x, y, w, h)
    if (r) ctx.restore()
  }
  ctx.restore()
}
module.exports = { separateCanvas, revealControls }
