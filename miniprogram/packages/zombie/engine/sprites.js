'use strict'

const { roundPath, ellipsePath, drawFrame, createSurface, release } = require('./canvas')

const { paintSite } = require('./site-art')
const { bossParts } = require('./boss-parts')

// 在页面加载图集后调用一次，主局、试枪和训练共用。同一图集上保留两像素边缘，避免缩放串色。
function prepareSprites(sprites = [], createCanvas = createSurface) {
  const step = 196,
    size = step - 4
  let sitePaper = null,
    facePaper = null
  const owned = []
  for (let i = 0; i < 14; i++) {
    if (sprites[150 + i]) continue
    if (!sitePaper) sitePaper = createCanvas(4 * step, 4 * step)
    const c = sitePaper.getContext('2d'),
      x = (i % 4) * step + 2,
      y = Math.floor(i / 4) * step + 2
    c.save()
    c.translate(x, y)
    c.scale(size / 320, size / 320)
    c.beginPath()
    c.rect(0, 0, 320, 320)
    c.clip()
    paintSite(c, i)
    c.restore()
    sprites[150 + i] = { image: sitePaper, x, y, width: size, height: size }
    owned.push(150 + i)
  }
  const faceCache = new Map()
  const bosses = bossParts(sprites, createCanvas)
  function faceFrame(n, view, mood) {
    const key = n + '-' + view + '-' + mood,
      ref = sprites[60 + n + view * 4]
    if (!ref || view > 1 || !mood) return ref
    if (faceCache.has(key)) return faceCache.get(key)
    if (faceCache.size >= 24) {
      faceCache.clear()
      facePaper.getContext('2d').clearRect(0, 0, facePaper.width, facePaper.height)
    }
    if (!facePaper) facePaper = createCanvas(4 * 152, 6 * 152)
    const x0 = 2 + 152 * (faceCache.size % 4),
      y0 = 2 + 152 * Math.floor(faceCache.size / 4)
    const z = facePaper.getContext('2d'),
      tone = '#281b24',
      skin = ['#ffcc91', '#ffdeab', '#f6af78', '#ffda9c'][n]
    z.save()
    z.translate(x0, y0)
    drawFrame(z, ref, 0, 0, 148, 148)
    z.lineCap = z.lineJoin = 'round'
    function circle(x, y, w, h, fill) {
      z.fillStyle = fill
      z.beginPath()
      ellipsePath(z, x, y, w, h, 0, 0, Math.PI * 2)
      z.fill()
    }
    function line(x, y, u, v, width, col = tone) {
      z.strokeStyle = col
      z.lineWidth = width
      z.beginPath()
      z.moveTo(x, y)
      z.lineTo(u, v)
      z.stroke()
    }
    const eyes = [
      [
        [59, 93, 12, 13],
        [99, 93, 12, 13],
        [79, 120, 12, 10]
      ],
      [
        [65, 97, 13, 12],
        [103, 97, 11, 12],
        [84, 120, 10, 9]
      ],
      [
        [49, 83, 11, 11],
        [90, 83, 11, 11],
        [73, 119, 13, 8]
      ],
      [
        [55, 100, 11, 12],
        [94, 99, 11, 11],
        [74, 125, 10, 7]
      ],
      [
        [92.5, 86, 13, 13],
        [121, 85, 5.7, 10],
        [109, 113, 10, 11]
      ],
      [
        [96, 90, 12, 13],
        [124, 86, 5.8, 11],
        [112, 115, 9, 10]
      ],
      [
        [88, 79, 11, 11],
        [112, 73, 6.5, 9],
        [99, 114, 11, 6]
      ],
      [
        [93, 90, 11, 11],
        [122, 87, 6, 10],
        [106, 116, 7, 9]
      ]
    ][n + view * 4]
    const hurt = mood === 2,
      diz = mood === 5,
      laugh = mood === 3,
      superb = mood === 4,
      blink = mood === 6
    for (let i = 0; i < 2; i++) {
      const [x, y, w, h] = eyes[i],
        sign = i ? -1 : 1
      z.save()
      z.translate(x, y)
      z.scale(w / 12, h / 12)
      const closed = hurt || diz || laugh || blink
      circle(
        0,
        0,
        n === 3 ? 11.45 : closed ? 13 : 12,
        n === 3 ? 11.55 : closed ? 12.95 : 12,
        closed ? skin : '#fff'
      )
      if (superb) {
        circle(1, 0, 11.7, 12, '#38213b')
        z.fillStyle = '#ffdc33'
        z.beginPath()
        for (let j = 0; j < 10; j++) {
          let a = (j * Math.PI) / 5 - Math.PI / 2,
            r = j % 2 ? 5 : 13
          z.lineTo(1 + Math.cos(a) * r, Math.sin(a) * r)
        }
        z.closePath()
        z.fill()
        circle(-4, -6, 2, 2, '#fff')
      } else if (hurt) {
        line(-9 * sign, -7, 7 * sign, 1, 4.5)
        line(7 * sign, 1, -9 * sign, 6, 4.5)
      } else if (diz) {
        line(-7, -7, 7, 7, 4.4)
        line(-7, 7, 7, -7, 4.4)
      } else if (laugh || blink) {
        z.beginPath()
        z.moveTo(-10, 2)
        z.quadraticCurveTo(0, blink ? 6 : -14, 10, 2)
        z.lineWidth = 4.65
        z.strokeStyle = tone
        z.stroke()
      } else {
        circle(view ? 6 : sign * 4, 1, 5.5, 7.9, '#271c28')
        circle(view ? 7 : sign * 4, -2, 1.9, 1.9, '#fff')
        z.beginPath()
        z.moveTo(-14, -15)
        z.lineTo(14, -15)
        z.lineTo(14, sign > 0 ? -1 : -12)
        z.lineTo(-14, sign > 0 ? -12 : -1)
        z.fillStyle = skin
        z.fill()
        line(-11 * sign, -12, 11 * sign, -2, 4.7)
      }
      z.restore()
    }
    if (!blink) {
      const [x, y, w, h] = eyes[2]
      z.save()
      z.translate(x, y)
      z.scale(w / 12, h / 10)
      z.rotate(view ? -0.13 : 0)
      if (hurt || diz) {
        circle(0, 0, 12, 10, tone)
        circle(-0.5, 4, 8, 4.4, '#fa6079')
        line(-6, -6, 6, -6, 3.5, '#fff')
        z.save()
        z.translate(-23, -10)
        z.scale(0.89, 0.89)
        circle(0, 5, 4.3, 6, '#60c8f9')
        circle(-1.5, 3, 1.25, 2.35, '#ecffff')
        z.restore()
      } else if (laugh || superb) {
        circle(0, 0, 12, 10, tone)
        circle(-1, 4, 8.4, 4.3, '#ff6384')
        line(-8, -6, 8, -6, 4, '#fff')
      } else {
        circle(0, 0, 12, 10, skin)
        z.beginPath()
        roundPath(z, -11, -6, 22, 12, 5)
        z.fillStyle = '#fff'
        z.fill()
        z.strokeStyle = tone
        z.lineWidth = 2.8
        z.stroke()
        line(-9, 0, 9, 0, 1.35, '#985957')
        line(-2, -4, -2, 0, 1.1, '#a3635a')
      }
      z.restore()
    }
    z.restore()
    const cv = { image: facePaper, x: x0, y: y0, width: 148, height: 148 }
    faceCache.set(key, cv)
    return cv
  }

  function drawSprite(ctx, id, x, y, w, h = w) {
    return drawFrame(ctx, sprites[id], x, y, w, h)
  }
  function drawFace(ctx, n, view, mood, x, y, w, h = w) {
    return drawFrame(ctx, faceFrame(n, view, mood), x, y, w, h)
  }
  function dispose() {
    bosses.dispose()
    for (const id of owned) if (sprites[id]?.image === sitePaper) delete sprites[id]
    faceCache.clear()
    release(facePaper)
    release(sitePaper)
    facePaper = sitePaper = null
  }
  return { sprites, drawSprite, drawFace, faceFrame, bossParts: bosses.get, dispose }
}
module.exports = { prepareSprites }
