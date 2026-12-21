'use strict'

// Canvas 2D 只在页面持有主画布。所有缓存由引擎分配和释放。
function createSurface(width, height) {
  if (typeof wx === 'undefined' || typeof wx.createOffscreenCanvas !== 'function')
    throw new Error('需要微信小程序的 2D 离屏画布')
  return wx.createOffscreenCanvas({ type: '2d', width, height })
}

function resize(canvas, width, height) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
}

function release(canvas) {
  if (canvas) resize(canvas, 1, 1)
}

// 图集帧直接按源矩形取样。敌人动画会在顶部裁掉腿部，再补画独立运动的腿。
function drawFrame(ctx, frame, x, y, w, h, crop = 1) {
  if (!frame) return false
  if (frame.image) {
    ctx.drawImage(frame.image, frame.x, frame.y, frame.width, frame.height * crop, x, y, w, h)
  } else if (crop !== 1) {
    ctx.drawImage(frame, 0, 0, frame.width, frame.height * crop, x, y, w, h)
  } else ctx.drawImage(frame, x, y, w, h)
  return true
}

// 较早的 2D 实现缺少 roundRect / ellipse / setLineDash，不修改原生对象。
function roundPath(ctx, x, y, w, h, r) {
  if (ctx.roundRect) return ctx.roundRect(x, y, w, h, r)
  if (w < 0) {
    x += w
    w = -w
  }
  if (h < 0) {
    y += h
    h = -h
  }
  r = Math.max(0, Math.min(w / 2, h / 2, r || 0))
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}
function ellipsePath(ctx, x, y, w, h, angle, start, end) {
  if (ctx.ellipse) return ctx.ellipse(x, y, w, h, angle, start, end)
  if (!w || !h) return
  ctx.save()
  ctx.translate(x, y)
  if (angle) ctx.rotate(angle)
  ctx.scale(w, h)
  ctx.arc(0, 0, 1, start, end)
  ctx.restore()
}
function dashPath(ctx, dashes) {
  if (ctx.setLineDash) ctx.setLineDash(dashes)
}
module.exports = { createSurface, resize, release, drawFrame, roundPath, ellipsePath, dashPath }
