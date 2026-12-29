// Rooms, seats and points in this preview are local to the current page.
// Only a public challenge number goes into a QR code or a shared link.
const QRCode = require('./qrcode/index')
const SAMPLE = { code: '427106', password: '1024', title: '星光友谊赛' }
const FRIENDS = [
  { id: 'fox', name: '小狐狸', avatar: 'avatars/fox.jpg' },
  { id: 'bunny', name: '小满', avatar: 'avatars/bunny.jpg' },
  { id: 'panda', name: '团子', avatar: 'avatars/panda.jpg' }
]
const EDIT = {
  title: { label: '房间名称', hint: '给这场挑战起个名字', length: 20, type: 'text' },
  name: { label: '我的昵称', hint: '仅在本局内显示，最多 12 个字', length: 12, type: 'text' },
  password: { label: '房间密码', hint: '请设置 4～6 位数字密码', length: 6, type: 'number' }
}

function draft(name, tab) {
  return {
    title: '今晚来一局', tab, name: name || '小玩家', password: '1024', points: false,
    limit: 4, waiting: false, panel: '', error: '', keyboard: 0, sample: SAMPLE
  }
}

function patch(page, changes, done) {
  const data = {}
  for (const key of Object.keys(changes)) data['room.' + key] = changes[key]
  page.setData(data, done)
}

function top() {
  if (wx.pageScrollTo) wx.pageScrollTo({ scrollTop: 0, duration: 0 })
}

function drawTicket(page, enlarged) {
  const code = page.data.room.code
  const failed = () => patch(page, { qrError: true })
  const query = page.createSelectorQuery ? page.createSelectorQuery() : wx.createSelectorQuery?.()
  if (!query) return failed()
  query.select(enlarged ? '#jokerTicket' : '#jokerStub')
    .fields({ node: true }).exec(result => {
      if (!page.data.room.waiting || code !== page.data.room.code ||
          (enlarged && page.data.room.panel !== 'qr')) return
      try {
        const canvas = result[0].node
        const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M)
        qr.addData('FB-JOKER:' + code)
        qr.make()
        const side = qr.getModuleCount()
        // Integer-sized modules with a four-cell white margin on each side.
        const unit = enlarged ? 24 : 8
        canvas.width = canvas.height = (side + 8) * unit
        const context = canvas.getContext('2d')
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.fillStyle = '#152342'
        for (let row = 0; row < side; row++) {
          for (let col = 0; col < side; col++) {
            if (qr.isDark(row, col)) context.fillRect((col + 4) * unit, (row + 4) * unit, unit, unit)
          }
        }
      } catch (error) {
        failed()
      }
    })
}

function seats(members, limit) {
  const ready = members.filter(p => p.ready).length
  return {
    members, ready, canStart: members.length >= 2 && ready === members.length,
    empty: Array.from({ length: limit - members.length }, (_, i) => i)
  }
}

function seatPlayers(page, members) {
  const { room } = page.data
  page.setData({ room: { ...room, ...seats(members, room.limit) }, players: members })
}

function enter(page, options, host) {
  const { code, title, password } = options
  // The first digit conveys player count and match mode for shared challenges.
  const points = Number(code[0]) >= 6
  const limit = Number(code[0]) - (points ? 4 : 0)
  const name = page.data.room.name.trim()
  const members = [
    { id: 'me', name, avatar: 'avatars/cat.jpg', ready: host, host },
    { ...FRIENDS[0], host: !host, ready: true }
  ]
  const room = {
    code, pretty: code.slice(0, 3) + ' ' + code.slice(3), title, password: password || '',
    waiting: true, host, name, points, limit, panel: '', keyboard: 0, error: '',
    ...seats(members, limit)
  }
  page._jokerLobby = null
  page.socialReset(true)
  page.setData({ room, nickname: name, players: members }, () => {
    top()
    if (host) drawTicket(page, false)
  })
}

function invite(room, code) {
  if (!/^[234678]\d{5}$/.test(code)) return { error: '请扫描小丑牌样稿内的邀请码' }
  return { invite: { code, title: room.resume === code ? room.resumeTitle : SAMPLE.title }, error: '' }
}

const data = { room: draft('', 'create') }
const methods = {
  roomOpen(tab, code) {
    const room = draft(this.data.nickname, tab === 'join' ? 'join' : 'create')
    if (this._jokerLobby) {
      room.resume = this._jokerLobby.code
      room.resumeTitle = this._jokerLobby.title
    }
    if (code) Object.assign(room, invite(room, String(code)), { tab: 'join' })
    this.setData({ mode: 'room', room, sheet: '' }, top)
  },

  roomTab(event) {
    patch(this, { tab: event.currentTarget.dataset.mode, error: '', invite: null })
  },

  roomMode(event) {
    patch(this, { points: event.currentTarget.dataset.mode === 'points' })
  },

  roomLimit(event) {
    const limit = Number(event.currentTarget.dataset.n)
    if ([2, 3, 4].includes(limit)) patch(this, { limit })
  },

  roomEdit(event) {
    const key = event.currentTarget.dataset.field
    const editor = { ...EDIT[key], key, value: this.data.room[key] }
    patch(this, { panel: 'editor', editor, error: '', keyboard: 0 })
  },

  roomInput(event) {
    const key = event.currentTarget.dataset.field
    patch(this, { [key]: event.detail.value, error: '' })
  },

  roomSave() {
    const { editor, waiting, members } = this.data.room
    const value = editor.value.trim()
    if (!value || (editor.key === 'password' && !/^\d{4,6}$/.test(value))) {
      return patch(this, { error: editor.key === 'password' ? editor.hint : '请填写' + editor.label })
    }
    if (editor.key === 'name') {
      this.setData({ nickname: value })
      if (waiting) seatPlayers(this, [{ ...members[0], name: value }, ...members.slice(1)])
    }
    patch(this, { [editor.key]: value })
    this.roomClose()
  },

  roomKeyboard(event) {
    patch(this, { keyboard: event.detail.height || 0 })
  },

  roomPanel(event) {
    const panel = event.currentTarget.dataset.panel
    const patchData = { panel, error: '', keyboard: 0, remove: null }
    if (panel === 'manual') Object.assign(patchData, { typedCode: '', typedPass: '', focus: 'typedCode' })
    if (panel === 'qr') patchData.qrError = false
    const retry = this.data.room.qrError
    patch(this, patchData, () => {
      if (panel !== 'qr') return
      if (retry) drawTicket(this, false)
      drawTicket(this, true)
    })
  },

  roomStop() {},

  roomClose() {
    patch(this, { panel: '', error: '', keyboard: 0, focus: '', remove: null })
  },

  roomCreate() {
    const room = this.data.room
    if (room.waiting) return
    if (!room.name.trim()) return this.roomEdit({ currentTarget: { dataset: { field: 'name' } } })
    const prefix = room.limit + (room.points ? 4 : 0)
    const code = String(prefix * 100000 + Math.floor(Math.random() * 100000))
    enter(this, { ...room, code: code === SAMPLE.code ? '427107' : code }, true)
  },

  roomScan() {
    const error = msg => patch(this, { error: msg, scanning: false })
    if (!wx.scanCode) return error('当前设备不支持扫码，请输入房间码')
    patch(this, { scanning: true, error: '' })
    wx.scanCode({
      scanType: ['qrCode'],
      success: ({ result }) => {
        const match = /^FB-JOKER:(\d{6})$/.exec(result)
        patch(this, { ...invite(this.data.room, match ? match[1] : ''), scanning: false })
      },
      fail: err => error(/cancel/i.test(err.errMsg) ? '' : '扫码未成功，请重试或输入房间码')
    })
  },

  roomSample() {
    patch(this, invite(this.data.room, SAMPLE.code))
  },

  roomFocus(event) {
    if (this.data.room.focus !== event.currentTarget.dataset.field) {
      patch(this, { focus: event.currentTarget.dataset.field, error: '' })
    }
  },

  roomNext(event) {
    patch(this, { focus: event.currentTarget.dataset.field === 'typedCode' ? 'typedPass' : 'name' })
  },

  roomJoin() {
    const room = this.data.room
    if (room.waiting || (!room.invite && room.panel !== 'manual')) return
    if (!room.name.trim()) return patch(this, { error: '请填写本场昵称', focus: 'name' })
    if (room.invite) return enter(this, room.invite, false)
    const { typedCode, typedPass } = room
    const target = typedCode === room.resume && this._jokerLobby?.host ? this._jokerLobby : SAMPLE
    if (!/^\d{6}$/.test(typedCode) || typedCode !== target.code) {
      return patch(this, { error: '未找到房间，可试用演示码 ' + SAMPLE.code, focus: 'typedCode' })
    }
    if (typedPass !== target.password || !typedPass) {
      return patch(this, { error: '房间密码有误，请核对后重试', focus: 'typedPass' })
    }
    enter(this, { code: target.code, title: target.title }, false)
  },

  roomCopy(event) {
    const key = event.currentTarget.dataset.key
    wx.setClipboardData({ data: this.data.room[key], fail: () => this.toast('复制失败，请手动记录') })
  },

  roomSeat(event) {
    if (Number(event.currentTarget.dataset.target)) this.socialOpen(event)
    else this.roomEdit(event)
  },

  roomAdd() {
    const { members, limit, host } = this.data.room
    if (!host || members.length >= limit) return
    const next = FRIENDS.find(person => !members.some(current => current.id === person.id))
    seatPlayers(this, [...members, { ...next, ready: true, host: false }])
    this.toast(next.name + ' 已入座')
  },

  roomChooseMember(event) {
    const { members, host } = this.data.room
    const player = members.find(p => p.id === event.currentTarget.dataset.id)
    if (host && player && !player.host) patch(this, { remove: player })
  },

  roomRemove() {
    const { members, remove, host } = this.data.room
    if (!host || !remove || remove.host) return
    seatPlayers(this, members.filter(p => p.id !== remove.id))
    patch(this, { remove: null })
  },

  roomReady() {
    const { members, host } = this.data.room
    if (!host) seatPlayers(this, [{ ...members[0], ready: !members[0].ready }, ...members.slice(1)])
  },

  roomStart() {
    const { canStart, waiting, code, points, members } = this.data.room
    // The host controller can request confirmation before replacing a saved run.
    // Keep the lobby mounted until launch so a cancellation returns to the seats.
    if (!waiting || !canStart || this.data.sheet) return
    this.startMatch({ seed: Number(code), code, points, players: members })
  },

  roomBack() {
    if (this.data.room.waiting) {
      this._jokerLobby = { ...this.data.room, panel: '' }
      patch(this, { waiting: false })
    }
    this.backEntry()
  },

  roomResume() {
    const room = this._jokerLobby
    if (!room) return
    this._jokerLobby = null
    this.setData({ room, players: room.members, nickname: room.name }, () => {
      top()
      if (room.host) drawTicket(this, false)
    })
  },

  roomCancel() {
    const tab = this.data.room.host ? 'create' : 'join'
    this._jokerLobby = null
    this.socialReset(true)
    this.roomOpen(tab)
  }
}

module.exports = { data, methods }
