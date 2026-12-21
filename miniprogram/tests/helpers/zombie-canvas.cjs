// 有意不实现 roundRect、ellipse、setLineDash，覆盖小程序基础库兼容路径。
function canvasFactory() {
  const surfaces = []
  const commands =
    'moveTo lineTo quadraticCurveTo bezierCurveTo arc fillRect strokeRect clearRect translate rotate transform setTransform scale rect beginPath closePath fill stroke clip'.split(
      ' '
    )
  function createCanvas(width = 1, height = 1) {
    let depth = 0
    const context = {
      globalAlpha: 1,
      frames: 0,
      save() {
        depth++
      },
      restore() {
        if (--depth < 0) throw Error('画布栈未配对')
      },
      fillText() {},
      measureText: (text) => ({ width: String(text).length * 14 }),
      strokeText() {},
      createRadialGradient() {
        return { addColorStop() {} }
      },
      createLinearGradient() {
        return { addColorStop() {} }
      },
      drawImage(img, ...args) {
        if (
          !img ||
          !img.width ||
          !img.height ||
          ![4, 8].includes(args.length) ||
          !args.every(Number.isFinite)
        )
          throw Error('无效绘制 ' + args)
        if (
          args.length === 8 &&
          (args[0] < 0 ||
            args[1] < 0 ||
            args[0] + args[2] > img.width + 0.001 ||
            args[1] + args[3] > img.height + 0.001)
        )
          throw Error('裁切越界 ' + args)
        this.frames++
      }
    }
    for (const n of commands)
      context[n] = (...args) => {
        if (
          !args.every(
            (value, k) => Number.isFinite(value) || (n === 'arc' && k === 5 && typeof value === 'boolean')
          )
        )
          throw Error(n + ' 无效参数 ' + args)
      }
    const cv = {
      width,
      height,
      getContext() {
        return context
      },
      get depth() {
        return depth
      }
    }
    surfaces.push(cv)
    return cv
  }
  return { createCanvas, surfaces }
}
module.exports = { canvasFactory }
