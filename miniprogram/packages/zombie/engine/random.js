'use strict'

// 与帧率无关。用不同的流分别消费战斗、装饰和三选一的随机数。
// 不能使用随机比较器排序，设备实现的排序算法可能消耗不同数量的随机值。
function randomStream(seed) {
  let state = seed >>> 0
  return function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const v = list[i]
    list[i] = list[j]
    list[j] = v
  }
  return list
}
module.exports = { randomStream, shuffle }
