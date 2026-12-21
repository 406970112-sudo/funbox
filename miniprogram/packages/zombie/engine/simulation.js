'use strict'

// 不同系统的三角函数、指数运算最后几位可能不同。联机模拟对这些运算统一取
// IEEE 754 单精度，位置、时钟和累计值仍用双精度。绘图不参与战斗随机流。
const { fround } = Math
const lockstepMath = {
  sin: (x) => fround(Math.sin(x)),
  cos: (x) => fround(Math.cos(x)),
  atan2: (y, x) => fround(Math.atan2(y, x)),
  exp: (x) => fround(Math.exp(x)),
  pow: (x, y) => fround(Math.pow(x, y)),
  hypot: (x, y) => Math.sqrt(x * x + y * y)
}
module.exports = { lockstepMath }
