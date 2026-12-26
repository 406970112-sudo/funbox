const { slots, rare, hereLabel, stopsFor, names, rods, baitN } = require('./catalog')
// Crop coordinates in the source sheets, shared by WXML and the 2D fishing canvas.
const swatches = [
  [27, 44, 218, 200],
  [243, 46, 437, 190],
  [463, 41, 656, 201],
  [680, 50, 878, 193],
  [17, 273, 219, 403],
  [234, 265, 443, 402],
  [461, 264, 661, 413],
  [683, 266, 881, 410],
  [30, 469, 202, 647],
  [24, 42, 218, 195],
  [236, 60, 419, 191],
  [444, 53, 645, 192],
  [31, 233, 198, 425],
  [217, 253, 426, 406],
  [443, 241, 647, 419],
  [22, 471, 219, 620],
  [232, 465, 426, 621],
  [440, 456, 653, 617],
  [34, 49, 207, 195],
  [234, 49, 418, 182],
  [448, 40, 641, 194],
  [23, 264, 213, 393],
  [228, 258, 436, 394],
  [450, 249, 644, 399],
  [20, 474, 222, 615],
  [237, 458, 426, 616],
  [445, 455, 645, 621],
  [29, 42, 209, 194],
  [260, 25, 390, 211],
  [450, 36, 634, 203],
  [21, 262, 209, 396],
  [235, 253, 427, 405],
  [446, 266, 646, 409],
  [21, 466, 220, 620],
  [239, 453, 413, 631],
  [444, 454, 646, 634],
  [17, 55, 173, 138],
  [203, 29, 330, 154],
  [363, 41, 512, 144],
  [539, 42, 690, 144],
  [17, 196, 170, 313],
  [191, 194, 329, 331],
  [360, 188, 512, 325],
  [534, 203, 692, 310],
  [18, 367, 168, 489],
  [186, 366, 343, 482],
  [357, 363, 516, 484],
  [530, 352, 693, 488],
  [18, 35, 171, 149],
  [191, 32, 339, 152],
  [361, 39, 517, 146],
  [532, 39, 691, 151],
  [15, 217, 174, 316],
  [191, 190, 335, 329],
  [358, 207, 517, 314],
  [532, 192, 694, 320],
  [18, 378, 173, 484],
  [188, 366, 342, 490],
  [361, 371, 518, 490],
  [528, 365, 694, 489],
  [26, 42, 173, 160],
  [193, 28, 339, 167],
  [362, 33, 506, 168],
  [537, 28, 681, 165],
  [19, 204, 175, 319],
  [193, 202, 341, 318],
  [362, 198, 510, 329],
  [529, 198, 691, 323],
  [18, 353, 172, 501],
  [189, 362, 341, 494],
  [364, 348, 509, 500],
  [529, 354, 688, 499],
]
const kitBoxes = [
  [13, 15, 123, 132],
  [136, 15, 247, 132],
  [262, 14, 375, 131],
  [386, 17, 501, 132],
  [14, 141, 126, 254],
  [137, 140, 251, 254],
  [261, 138, 375, 254],
  [386, 138, 502, 254],
  [17, 261, 119, 377],
  [136, 271, 245, 369],
  [260, 262, 366, 377],
  [385, 275, 503, 369],
  [14, 390, 119, 499],
  [134, 394, 244, 497],
  [259, 388, 375, 500],
  [390, 384, 504, 501],
]
function frameData(i) {
  const [x, y, r, b] = swatches[i],
    w = r - x,
    h = b - y,
    side = Math.max(w, h) * 1.09
  const sheet = i < 9 ? 896 : i < 36 ? 666 : 704,
    sheetH = i < 9 ? 896 : i < 36 ? 666 : 528
  const id = i < 9 ? 6 : [7, 8, 10, 14, 15, 16][slots[i].spot]
  return { key: 'fishing/clay' + id + '.png', x, y, w, h, side, sheet, sheetH }
}
const percentage = (v) => Number(v.toFixed(3)) + '%'
function crop({ key, x, y, w, h, side, sheet, sheetH }, alt) {
  const size = (width, height) =>
    'width:' + percentage(100 * width) + ';height:' + percentage(100 * height) + ';'
  const pos = (left, top) => 'left:' + percentage(100 * left) + ';top:' + percentage(100 * top) + ';'
  return {
    key,
    alt,
    box: size(w / side, h / side),
    image: size(sheet / w, sheetH / h) + pos(-x / w, -y / h),
    fallback: size(w / sheet, h / sheetH) + pos(x / sheet, y / sheetH),
  }
}
const equipment = kitBoxes.map(([x, y, r, b], i) =>
  crop(
    {
      key: 'fishing/clay17.png',
      x,
      y,
      w: r - x,
      h: b - y,
      side: Math.max(r - x, b - y) * 1.035,
      sheet: 512,
      sheetH: 512,
    },
    rods.concat(baitN)[i][0]
  )
)
const catches = names.map((n, i) => crop(frameData(i), n[0]))
function icon(k, label) {
  return crop(
    { key: 'fishing/clay6.png', x: k % 4, y: Math.floor(k / 4), w: 1, h: 1, side: 1, sheet: 4, sheetH: 4 },
    label
  )
}
const icons = { float: icon(9, '钓'), basket: icon(14, '篓'), book: icon(15, '册') }
function fish(i) {
  const s = slots[i],
    stops = stopsFor(i).length
  return {
    i,
    no: s.no,
    name: s.name,
    tier: s.tier,
    spot: s.spot,
    rank: rare[s.tier],
    lane: hereLabel[s.lane],
    stops: stops ? '冲刺 ' + stops + ' 次' : '无冲刺',
    art: catches[i],
  }
}
module.exports = { equipment, icons, fish, frameData }
