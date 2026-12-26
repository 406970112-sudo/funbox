'use strict'
const { linear, clayPainter } = require('./paint-tools')
function drawPrize(cup) {
  const v = clayPainter(cup),
    g = v.wash(4, 0, 25, 0, '#f7a018', '#ffde56', '#f09416')
  v.path(
    (p) => {
      p.moveTo(7, 8)
      p.lineTo(3, 8)
      p.quadraticCurveTo(3, 16, 10, 16)
      p.moveTo(23, 8)
      p.lineTo(27, 8)
      p.quadraticCurveTo(27, 16, 20, 16)
    },
    null,
    g,
    2.9
  )
  v.path(
    (p) => {
      p.moveTo(8, 5)
      p.lineTo(22, 5)
      p.quadraticCurveTo(23, 17, 17, 19)
      p.lineTo(17, 22)
      p.lineTo(13, 22)
      p.lineTo(13, 19)
      p.quadraticCurveTo(7, 17, 8, 5)
      p.closePath()
    },
    v.wash(7, 8, 23, 12, '#ffb321', '#ffe078', '#ffbf24', '#f5920c')
  )
  v.path(
    (p) => {
      p.moveTo(8, 5)
      p.lineTo(22, 5)
      p.moveTo(11, 23)
      p.lineTo(19, 23)
    },
    null,
    g,
    3.8
  )
  v.path(
    (p) => {
      p.moveTo(9, 26)
      p.lineTo(21, 26)
    },
    null,
    '#bc6c22',
    2.9
  )
  v.path((p) => {
    p.moveTo(15, 7.4)
    p.lineTo(16.5, 10.2)
    p.lineTo(19.5, 10.5)
    p.lineTo(17.3, 13)
    p.lineTo(17.8, 16)
    p.lineTo(15, 14.5)
    p.lineTo(12.2, 16)
    p.lineTo(12.7, 13)
    p.lineTo(10.5, 10.5)
    p.lineTo(13.5, 10.2)
    p.closePath()
  }, '#fff6c4')
}

function drawWordmark(c) {
  const bear = [
    [
      6.9,
      (p) => {
        p.moveTo(15.9, 3)
        p.quadraticCurveTo(11.4, 8.8, 4.5, 12.5)
        p.quadraticCurveTo(14, 12.6, 29.4, 11.1)
      },
    ],
    [
      6.2,
      (p) => {
        p.moveTo(25.5, 4.4)
        p.quadraticCurveTo(28.6, 7.7, 31.4, 13.3)
      },
    ],
    [
      7.3,
      (p) => {
        p.moveTo(7.1, 21.6)
        p.quadraticCurveTo(7.6, 39.9, 3.9, 46.5)
      },
    ],
    [
      5.85,
      (p) => {
        p.moveTo(7.3, 21.6)
        p.quadraticCurveTo(16.2, 21, 28.5, 20.9)
      },
    ],
    [
      7.3,
      (p) => {
        p.moveTo(28.5, 21.6)
        p.lineTo(28.6, 41.8)
        p.quadraticCurveTo(28.8, 47.7, 22.6, 46.5)
      },
    ],
    [
      4.58,
      (p) => {
        p.moveTo(9, 30.2)
        p.lineTo(27.5, 29.8)
        p.moveTo(8.3, 38.5)
        p.lineTo(27, 38.1)
      },
    ],
    [
      7.5,
      (p) => {
        p.moveTo(40.6, 3.6)
        p.lineTo(40.6, 14.9)
        p.quadraticCurveTo(40.4, 21.1, 48, 20.5)
        p.bezierCurveTo(58.5, 20.7, 59, 19.7, 59.7, 15.1)
      },
    ],
    [
      6.5,
      (p) => {
        p.moveTo(42, 11.5)
        p.quadraticCurveTo(49.9, 9.2, 56, 5.2)
      },
    ],
    [
      7.5,
      (p) => {
        p.moveTo(40.3, 30.5)
        p.lineTo(40.4, 39)
        p.quadraticCurveTo(40.3, 45.2, 47.1, 45.1)
        p.bezierCurveTo(56.7, 45.1, 59.4, 45.1, 60.2, 39.6)
      },
    ],
    [
      6.9,
      (p) => {
        p.moveTo(42.5, 36.7)
        p.quadraticCurveTo(50.1, 34.6, 56.3, 30.3)
      },
    ],
    [
      8.45,
      (p) => {
        p.moveTo(9.9, 55.3)
        p.quadraticCurveTo(8.7, 59.2, 5.7, 62.3)
        p.moveTo(22.5, 56.6)
        p.lineTo(23.6, 61.5)
        p.moveTo(38.4, 55.6)
        p.lineTo(40.6, 61)
        p.moveTo(53.1, 55.8)
        p.quadraticCurveTo(56.1, 58, 58.8, 62.6)
      },
    ],
  ]
  const cat = [
    [
      8.6,
      (p) => {
        p.moveTo(17.4, 4.9)
        p.quadraticCurveTo(13.7, 12.6, 4.6, 17.3)
      },
    ],
    [
      8.7,
      (p) => {
        p.moveTo(5.7, 5.8)
        p.bezierCurveTo(15.9, 15.1, 16.9, 24.2, 16.5, 44.8)
        p.quadraticCurveTo(16.8, 65, 6.4, 60.2)
      },
    ],
    [
      8.3,
      (p) => {
        p.moveTo(16.6, 25.1)
        p.quadraticCurveTo(11.8, 34.9, 4.1, 40)
      },
    ],
    [
      8.5,
      (p) => {
        p.moveTo(27.3, 12.4)
        p.quadraticCurveTo(44.5, 11.9, 60.4, 11.6)
      },
    ],
    [
      8.6,
      (p) => {
        p.moveTo(35, 4.5)
        p.lineTo(35.6, 17.4)
        p.moveTo(52.7, 4.3)
        p.lineTo(52.2, 17.4)
      },
    ],
    [
      8.9,
      (p) => {
        p.moveTo(27.6, 28)
        p.quadraticCurveTo(43.6, 27, 59.5, 27.5)
        p.lineTo(59.1, 61.3)
        p.moveTo(27.5, 28)
        p.quadraticCurveTo(27.3, 44.6, 27.9, 61.8)
        p.moveTo(28, 59.5)
        p.lineTo(59, 59)
      },
    ],
    [
      7.9,
      (p) => {
        p.moveTo(43.6, 29)
        p.lineTo(43.4, 58)
        p.moveTo(29, 43.5)
        p.lineTo(58.8, 43)
      },
    ],
  ]
  const dong = [
    [
      8.3,
      (p) => {
        p.moveTo(4.4, 15.9)
        p.quadraticCurveTo(10.8, 15.2, 18.5, 15.2)
        p.lineTo(18.3, 48.9)
        p.moveTo(4.4, 15.9)
        p.lineTo(4.9, 51.8)
        p.moveTo(5, 48.8)
        p.lineTo(18.8, 48.1)
      },
    ],
    [
      8.9,
      (p) => {
        p.moveTo(40, 4)
        p.quadraticCurveTo(36.3, 13, 27.7, 19.5)
      },
    ],
    [
      8.65,
      (p) => {
        p.moveTo(37.6, 10.2)
        p.quadraticCurveTo(46.2, 9.1, 56.6, 9.5)
        p.bezierCurveTo(54.4, 21.3, 46.9, 31.7, 29, 37.8)
      },
    ],
    [
      8.5,
      (p) => {
        p.moveTo(34.6, 15.7)
        p.bezierCurveTo(40.1, 25.5, 48.4, 32.2, 60.2, 35.2)
      },
    ],
    [
      7.6,
      (p) => {
        p.moveTo(40.2, 42.1)
        p.quadraticCurveTo(45.1, 43.4, 49.6, 46.4)
      },
    ],
    [
      9.1,
      (p) => {
        p.moveTo(32.1, 54.4)
        p.quadraticCurveTo(44.6, 56.4, 54, 61.5)
      },
    ],
  ]
  const letters = [
    [bear, 44.5, 44.1, -0.116, 1, 1],
    [cat, 114.6, 39.4, 0.04, 0.975, 1.01],
    [dong, 184.2, 45.2, -0.076, 0.968, 1],
    [dong, 254, 40, 0.107, 0.98, 1.025],
  ]
  const rays = [
    [
      3.5,
      (p) => {
        p.moveTo(3, 31.1)
        p.lineTo(8, 32.2)
        p.moveTo(6, 20.3)
        p.lineTo(10.1, 25)
      },
    ],
    [
      3.5,
      (p) => {
        p.moveTo(296.7, 20.4)
        p.lineTo(291.9, 24.1)
        p.moveTo(297.4, 31.3)
        p.lineTo(292.2, 31.8)
      },
    ],
  ]
  const grad = (a, b, d) =>
    linear(c, 0, 0, 0, 66, [
      [0, a],
      [0.42, b],
      [1, d],
    ])
  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  for (const [dy, extra, coat] of [
    [4.3, 10.2, '#b7d7ed'],
    [1.7, 9.7, 'white'],
    [0, 8.7, 'white'],
    [2.17, 0.1, 'depth'],
    [0, 0, 'face'],
  ]) {
    letters.forEach(([strokes, x, y, rotation, sx, sy], i) => {
      c.save()
      c.translate(x, y + dy)
      c.rotate(rotation)
      c.scale(sx, sy)
      if (c.transform) c.transform(1, 0, -0.032, 1, 0, 0)
      c.translate(-32, -33)
      c.strokeStyle =
        coat === 'depth'
          ? i < 2
            ? '#101e38'
            : '#1339ba'
          : coat === 'face'
            ? i < 2
              ? grad('#354e76', '#1d3459', '#172949')
              : grad('#5589ff', '#3266ff', '#2d5bff')
            : coat
      for (const [w, d] of strokes) {
        c.lineWidth = w + extra - (coat === 'depth' && i === 0 && w < 7 ? 2.25 : 0)
        c.beginPath()
        d(c)
        c.stroke()
      }
      c.restore()
    })
  }
  for (const [w, d] of rays) {
    c.lineWidth = w
    c.strokeStyle = '#ffac23'
    c.beginPath()
    d(c)
    c.stroke()
  }
  c.restore()
}
module.exports = { drawWordmark, drawPrize }
