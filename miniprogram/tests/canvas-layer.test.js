const test = require('node:test')
const assert = require('node:assert/strict')
const { separateCanvas, revealControls } = require('../utils/canvas-layer')

test('同层渲染的手机保留完整画面，开发者工具单独处理原生画布', () => {
  for (const platform of ['android', 'ios', 'devtools']) {
    assert.equal(separateCanvas({ getDeviceInfo: () => ({ platform }) }), platform === 'devtools')
  }
  assert.equal(separateCanvas({}), false)
})

test('画布按控件的实际位置和像素比留出前景，同一布局只测量一次', () => {
  const queries = [], operations = []
  const context = {
    save() {}, restore() {},
    setTransform(...args) { operations.push(args) },
    clearRect(...args) { operations.push(args) },
  }
  const page = {
    canvas: { width: 780, height: 1400, getContext: () => context },
    createSelectorQuery() {
      return {
        select() { return this }, boundingClientRect() { return this },
        selectAll() { return this }, fields() { return this },
        exec(callback) { queries.push(callback) },
      }
    },
  }
  const draw = key => revealControls(page, '#world', '.hud,.start', key)
  draw('home')
  draw('home')
  draw('play')
  assert.equal(queries.length, 2)
  const frame = { left: 10, top: 91, width: 390, height: 700 }
  queries[1]([frame, [{ left: 24, top: 109, width: 358, height: 52 }]])
  queries[0]([frame, []])
  draw('play')
  assert.deepEqual(operations, [[2, 0, 0, 2, 0, 0], [14, 18, 358, 52]])
  page.canvas.width = 720
  draw('play')
  assert.equal(queries.length, 3)
  queries[2]([{ ...frame, height: 0 }, []])
  draw('play')
  assert.equal(queries.length, 4, '切换窗口时取得的零高度不能进入缓存')
  queries[3]([frame, []])
  draw('play')
  assert.equal(queries.length, 5, '首屏控件未挂载时需重测')
})
