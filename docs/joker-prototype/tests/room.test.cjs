const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { data, methods } = require('../miniprogram/packages/joker/room/index')
const QRCode = require('../miniprogram/packages/joker/room/qrcode/index')

const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } })
const panel = panel => event({ panel })
function page() {
  return {
    ...methods,
    data: { ...structuredClone(data), nickname: '小玩家' },
    setData(changes, next) {
      for (const [key, value] of Object.entries(changes)) {
        const path = key.split('.')
        const last = path.pop()
        path.reduce((obj, field) => obj[field], this.data)[last] = value
      }
      if (next) next()
    },
    toast(message) { this.message = message },
    backEntry() { this.setData({ mode: 'entry', players: [], 'room.waiting': false }) },
    startMatch(match) { this.match = match },
    socialReset() {},
    socialOpen(event) { this.target = event.currentTarget.dataset.target }
  }
}
beforeEach(() => { global.wx = {} })

test('好友场选择模式、编辑密码、限制人数、移出与补位，首位始终为本人', () => {
  const p = page()
  p.roomOpen('create')
  assert.equal(p.data.room.points, false)
  p.roomMode(event({ mode: 'points' }))
  p.roomLimit(event({ n: '3' }))
  p.roomEdit(event({ field: 'password' }))
  p.roomInput(event({ field: 'editor.value' }, '42'))
  p.roomSave()
  assert.ok(p.data.room.error)
  p.roomInput(event({ field: 'editor.value' }, '123456'))
  p.roomSave()
  p.roomCreate()
  const { room } = p.data
  assert.equal(room.password, '123456')
  assert.match(room.code, /^7\d{5}$/)
  assert.equal(room.waiting, true)
  assert.equal(room.members[0].host, true)
  assert.equal(room.empty.length, 1)
  p.roomSeat(event({ target: 1 }))
  assert.equal(p.target, 1)
  p.roomPanel(panel('members'))
  p.roomChooseMember(event({ id: 'me' }))
  assert.equal(p.data.room.remove, null)
  p.roomChooseMember(event({ id: 'fox' }))
  p.roomPanel(panel('members'))
  assert.equal(p.data.room.remove, null)
  p.roomChooseMember(event({ id: 'fox' }))
  p.roomRemove()
  p.roomClose()
  assert.equal(p.data.players.length, 1)
  p.roomStart()
  assert.equal(p.match, undefined)
  for (let i = 0; i < 4; i++) p.roomAdd()
  assert.equal(p.data.players.length, 3)
  assert.equal(p.data.room.ready, 3)
  assert.equal(p.data.room.empty.length, 0)
  p.roomEdit(event({ field: 'name' }))
  p.roomInput(event({ field: 'editor.value' }, '  米粒  '))
  p.roomSave()
  assert.equal(p.data.nickname, '米粒')
  assert.equal(p.data.players[0].name, '米粒')
  p.roomStart()
  assert.deepEqual(p.match, { seed: Number(room.code), code: room.code, points: true, players: p.data.players })
  assert.equal(p.data.room.waiting, true, '覆盖存档前仍处于候场')
  p.data.sheet = 'reset'
  p.match = null
  p.roomStart()
  assert.equal(p.match, null, '确认期间不重复发起开局')
  p.data.sheet = ''
  p.roomStart()
  assert.equal(p.match.code, room.code)
})

test('生成缩略与放大二维码，二维码仅包含挑战号，扫描后仍需确认昵称和准备', () => {
  const drawings = {}
  wx.createSelectorQuery = () => ({
    select(id) { this.id = id; return this },
    fields() { return this },
    exec(done) {
      const rects = []
      drawings[this.id] = rects
      done([{ node: { getContext: () => ({ fillRect: (...coords) => rects.push(coords) }) } }])
    }
  })
  const p = page()
  p.roomOpen('create')
  p.roomLimit(event({ n: 2 }))
  p.roomCreate()
  p.roomPanel(panel('qr'))
  const code = p.data.room.code
  const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M)
  qr.addData('FB-JOKER:' + code)
  qr.make()
  for (const [id, size] of [['#jokerStub', 8], ['#jokerTicket', 24]]) {
    const rows = drawings[id].slice(1)
    for (let r = 0; r < qr.getModuleCount(); r++) {
      for (let c = 0; c < qr.getModuleCount(); c++) {
        if (qr.isDark(r, c)) assert.deepEqual(rows.shift(), [(c + 4) * size, (r + 4) * size, size, size])
      }
    }
    assert.equal(rows.length, 0)
  }
  const g = page()
  g.roomOpen('join')
  wx.scanCode = ({ success }) => success({ result: 'FB-JOKER:' + code })
  g.roomScan()
  assert.equal(g.data.room.invite.code, code)
  assert.equal(g.data.room.waiting, false)
  g.roomJoin()
  assert.equal(g.data.room.host, false)
  assert.equal(g.data.room.limit, 2)
  assert.equal(g.data.room.password, '')
  g.roomStart()
  assert.equal(g.match, undefined)
  g.roomReady()
  assert.equal(g.data.room.canStart, true)
  g.roomReady()
  assert.equal(g.data.room.canStart, false)
  g.roomReady()
  g.roomStart()
  assert.equal(g.match.seed, Number(code))
  assert.equal(g.match.players[0].id, 'me')
  assert.equal(g.match.players[1].host, true)
})

test('扫码失败、关闭和重试后可用示例房间，手动加房校验房号、密码和昵称', () => {
  const p = page()
  p.roomOpen('join')
  for (const scan of [
    ({ success }) => success({ result: 'unknown' }),
    ({ success }) => success({ result: 'FB-JOKER:999999' }),
    ({ fail }) => fail({ errMsg: 'scanCode:fail' })
  ]) {
    wx.scanCode = scan
    p.roomScan()
    assert.ok(p.data.room.error)
    assert.equal(p.data.room.scanning, false)
    assert.equal(p.data.room.waiting, false)
  }
  wx.scanCode = ({ fail }) => fail({ errMsg: 'scanCode:cancel' })
  p.roomScan()
  assert.equal(p.data.room.error, '')
  p.roomSample()
  assert.equal(p.data.room.invite.code, '427106')
  p.roomTab(event({ mode: 'join' }))
  p.roomPanel(panel('manual'))
  p.roomInput(event({ field: 'typedCode' }, '000000'))
  p.roomJoin()
  assert.equal(p.data.room.focus, 'typedCode')
  p.roomInput(event({ field: 'typedCode' }, '427106'))
  p.roomJoin()
  assert.equal(p.data.room.focus, 'typedPass')
  p.roomInput(event({ field: 'typedPass' }, '1024'))
  p.roomInput(event({ field: 'name' }, ' '))
  p.roomJoin()
  assert.equal(p.data.room.focus, 'name')
  p.roomInput(event({ field: 'name' }, '小云'))
  p.roomJoin()
  assert.equal(p.data.room.code, '427106')
  assert.equal(p.data.players[0].name, '小云')
  assert.equal(p.data.room.canStart, false)
  p.roomBack()
  p.roomOpen('join')
  p.roomPanel(panel('manual'))
  p.roomInput(event({ field: 'typedCode' }, '427106'))
  p.roomInput(event({ field: 'typedPass' }, '1024'))
  p.roomJoin()
  assert.equal(p.data.room.waiting, true)
})

test('返回后可回到候场，取消房间后移除续局入口，分享直达保留积分赛与人数', () => {
  const p = page()
  p.roomOpen('create')
  p.roomCreate()
  const { code } = p.data.room
  assert.equal(p.data.room.qrError, true)
  p.roomBack()
  p.roomOpen('create')
  assert.equal(p.data.room.resume, code)
  p.roomResume()
  assert.equal(p.data.room.code, code)
  assert.equal(p.data.room.waiting, true)
  assert.equal(p.data.players.length, 2)
  p.roomPanel(panel('cancel'))
  p.roomClose()
  assert.equal(p.data.room.waiting, true)
  p.roomCancel()
  assert.equal(p.data.room.waiting, false)
  assert.equal(p.data.room.resume, undefined)
  p.roomOpen('join', '812345')
  p.roomJoin()
  assert.equal(p.data.room.points, true)
  assert.equal(p.data.room.limit, 4)
  p.roomCancel()
  assert.equal(p.data.room.tab, 'join')
})
