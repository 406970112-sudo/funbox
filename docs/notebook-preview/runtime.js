// Each phone has an isolated navigation stack, private demo store and draft map.
const templates = Object.fromEntries([...Object.keys(bundle.pages), 'improved'].map(name =>
  [name, $gwx('./packages/notebook/' + name + '/index.wxml')]))
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const nothing = () => {}

function launch(container, improved) {
  const frame = container.querySelector('iframe')
  const doc = frame.contentDocument
  const win = frame.contentWindow
  doc.open()
  doc.write('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>笔记本</title><style></style><style id="screen"></style></head><body><main></main><div id="overlay"></div><div id="feedback" role="status" hidden></div></body></html>')
  doc.close()
  doc.querySelector('style').textContent = rpx(bundle.common)
  const app = doc.querySelector('main')
  const overlay = doc.getElementById('overlay')
  const feedback = doc.getElementById('feedback')
  const back = container.querySelector('.back')
  const stack = [], drafts = new Map()
  const active = () => stack.at(-1)
  const api = createStore()
  let timer, paint, cancelModal
  function toast(message, undo, duration) {
    clearTimeout(timer)
    feedback.textContent = message
    feedback.hidden = false
    if (undo) {
      const btn = doc.createElement('button')
      btn.textContent = '撤销'
      btn.onclick = () => { feedback.hidden = true; undo() }
      feedback.append(btn)
    }
    timer = setTimeout(() => { feedback.hidden = true }, duration || (undo ? 3200 : 1600))
  }
  function closeModal() {
    overlay.replaceChildren()
    overlay.className = ''
    cancelModal = null
    app.inert = false
    syncScroll()
  }
  function showModal({title, content, confirmText='确定', cancelText='取消', showCancel=true, success, confirmColor}) {
    overlay.innerHTML = '<div class="message" role="dialog" aria-modal="true"><div class="heading"></div><div class="copy"></div><div class="actions"></div></div>'
    overlay.querySelector('.heading').textContent = title
    overlay.querySelector('.copy').textContent = content
    const reply = confirm => {
      closeModal()
      success?.({confirm,cancel:!confirm})
    }
    const button = (label, confirm) => {
      const btn = doc.createElement('button')
      btn.textContent = label
      if (confirm && confirmColor) btn.style.color = confirmColor
      btn.onclick = () => reply(confirm)
      overlay.querySelector('.actions').append(btn)
    }
    if (showCancel) button(cancelText, false)
    button(confirmText, true)
    cancelModal = () => reply(false)
    app.inert = true
    syncScroll()
    overlay.querySelector('button').focus()
  }
  function sortMenu() {
    const page = active()
    overlay.className = 'sort-menu'
    overlay.innerHTML = '<div class="sort-options" role="dialog" aria-modal="true"><div class="heading">笔记排序</div></div>'
    for (const [value, label] of [['updated','按更新时间'],['title','按标题排序'],['','取消']]) {
      const btn = doc.createElement('button')
      btn.textContent = label
      if (value) btn.setAttribute('aria-pressed', value === page.data.sortMode)
      if (value === page.data.sortMode) btn.insertAdjacentHTML('beforeend','<nb-icon style="width:20px;height:20px">' + icon('check') + '</nb-icon>')
      btn.onclick = () => {
        closeModal()
        if (value) {
          page.setData({sortMode:value})
          page.applyFilter()
        }
      }
      overlay.firstChild.append(btn)
    }
    cancelModal = closeModal
    app.inert = true
    syncScroll()
    overlay.querySelector('[aria-pressed=true]').focus()
  }
  overlay.onclick = e => { if (e.target === overlay && overlay.className === 'sort-menu') closeModal() }
  function size() {
    const windowHeight = frame.clientHeight || 762
    return { windowHeight, windowWidth: frame.clientWidth || 390, screenHeight:windowHeight, safeArea:{bottom:windowHeight-20} }
  }
  const topSheet = () => [...app.querySelectorAll('.security-mask,.overlay,.sheet-mask,.dialog-overlay,.modal-mask')].at(-1)
  function syncScroll() {
    const sheet = topSheet()
    // Only the topmost sheet should accept clicks or keyboard focus.
    for (const node of app.querySelectorAll('[inert]')) node.inert = false
    if (sheet) {
      for (const sibling of sheet.parentElement.children) sibling.inert = sibling !== sheet
      sheet.setAttribute('role','dialog')
      sheet.setAttribute('aria-modal','true')
    }
    feedback.inert = !!(sheet || overlay.childElementCount)
    doc.documentElement.style.overflow = sheet || overlay.childElementCount ? 'hidden' : ''
  }
  function show(page) {
    const {route, data} = page
    const variant = improved && route === 'index' ? 'improved' : route
    const tree = templates[variant](data, {}, {})
    patch(app, [tree], (method,event) => {
      if (page === active()) page[method](event)
    })
    container.classList.toggle('demo-password', api.demoPassword() === '123456' &&
      !!(data.showUnlockSheet || data.showPasswordModal || (data.showSecuritySheet && data.securityMode !== 'summary')))
    syncScroll()
    if (data.toastNonce && page.lastToast !== data.toastNonce) {
      page.lastToast = data.toastNonce
      toast(data.toastText)
    }
    if (page.position) {
      win.scrollTo(0,page.position.top)
      const filter = doc.querySelector('.filter-scroll')
      if (filter) filter.scrollLeft = page.position.left
      page.position = null
    }
  }
  function schedule() {
    if (!paint) paint = requestAnimationFrame(() => {
      paint = null
      show(active())
    })
  }
  function switchTo(page) {
    closeModal()
    feedback.hidden = true
    app.replaceChildren()
    const {title, css} = bundle.pages[page.route]
    container.querySelector('.wx-title').textContent = title
    doc.title = title
    doc.getElementById('screen').textContent = rpx(css + (improved && page.route === 'index' ? bundle.improved : ''))
    back.setAttribute('aria-label',stack.length === 1 ? '预览选项' : '返回')
    win.scrollTo(0,0)
    page.onShow?.()
    schedule()
  }
  function pop() {
    stack.pop().onUnload?.()
    switchTo(active())
  }
  function leaveEditor(done) {
    const page = active()
    if (page.route !== 'editor') return false
    if (page.noteId && page._editorLoaded && !page.hasContent() && !page.data.showDraft) {
      showModal({
        title:'放弃这次修改？', content:'笔记内容已清空。放弃修改后，会保留上次保存的版本。',
        confirmText:'放弃修改', cancelText:'继续编辑',
        success:result => {
          if (!result.confirm) return
          page._dirty = false
          page._draftSlot?.clear()
          pop()
          done?.()
        }
      })
      return true
    }
    if (!page._dirty || page.data.encryptionSetupFailed) return false
    page.saveAndClose().then(() => { if (page !== active()) done?.() })
    return true
  }
  function goBack() {
    if (cancelModal) return cancelModal()
    const page = active()
    const mask = topSheet()
    if (mask) return mask.click()
    if (stack.length === 1) return showOptions(container)
    if (leaveEditor()) return
    if (page.guard) return showModal({title:'离开本页？', content:page.guard, confirmText:'离开', success:res => { if(res.confirm) pop() }})
    pop()
  }
  function home() {
    if (cancelModal || topSheet()) return goBack()
    if (leaveEditor(home)) return
    while (stack.length > 1) stack.pop().onUnload?.()
    const page = active()
    page.closeSecuritySheet()
    page.setData({activeBookId:'all'})
    page.position = {top:0,left:0}
    switchTo(page)
  }
  function open(url) {
    const [path, query] = url.split('?')
    const opts = Object.fromEntries(new URLSearchParams(query))
    const route = path.split('/').at(-2)
    const prev = active()
    if (prev) {
      prev.position = {top:win.scrollY, left:doc.querySelector('.filter-scroll')?.scrollLeft || 0}
      prev.onHide?.()
    }
    let page
    factories[route](controller => {page = controller}, use, wx)
    page.route = route
    page.setData = (patch, cb) => {
      Object.assign(page.data,patch)
      if (page === active()) schedule()
      if (cb) requestAnimationFrame(() => cb.call(page))
    }
    const layout = bundle.pages[route].layout.map(block => ({...block, slot:block.type, skin:''}))
    Object.assign(page.data,{tplReady:true, tpl:{layout}})
    page.handleTemplateTap = event => page[event.currentTarget.dataset.ftAction](event)
    page.previewShare = () => showModal({title:'分享预览',content:page.onShareAppMessage().title + '\n\n这是本地演示，不会发送给微信好友。',showCancel:false,confirmText:'知道了'})
    if (improved && route === 'index') improve(page)
    stack.push(page)
    const loaded = page.onLoad?.(opts)
    if (improved && route === 'search') page.setData({activeBookId:opts.bookId || 'all',searchFocused:true})
    switchTo(page)
    if (improved && route === 'editor') Promise.resolve(loaded).then(() => {
      if (page !== active() || page.data.showDraft || page.data.error) return
      if (opts.checklist) page.addChecklistItem()
      else if (!opts.id) requestAnimationFrame(() => doc.getElementById('note-title')?.focus())
    })
  }
  function improve(page) {
    const expanded = new Set()
    const filteredState = page.filteredState.bind(page)
    page.filteredState = (notes,id) => {
      const result = filteredState(notes,id)
      result.pinnedNotes = result.pinnedNotes.map(n => ({...n,expanded:expanded.has(n.id),
        pending:n.locked ? [] : n.checklist.map((item,index) => ({...item,index})).filter(t=>!t.done).slice(0,3)}))
      return result
    }
    page.toggleCompleted = ({currentTarget:{dataset:{id}}}) => {
      if (expanded.has(id)) expanded.delete(id)
      else expanded.add(id)
      page.applyFilter()
    }
    async function changeTask(id,index,undo=false) {
      const note = page._notes.find(n => n.id === id)
      if (note?.locked || !note?.checklist[index]) return
      const checklist = note.checklist.map((item,i) => i === index ? {...item,done:!item.done} : item)
      await api.updateNotebookNote(id,{checklist})
      if (active() !== page) return
      await page.loadNotes()
      if (!undo) {
        const text = checklist.every(t => t.done) ? '清单已全部完成' : checklist[index].done ? '已完成一项' : '已恢复待办'
        toast(text, () => changeTask(id,index,true))
      }
    }
    page.toggleQuickTask = e => changeTask(e.currentTarget.dataset.id,+e.currentTarget.dataset.index)
    page.toggleSortMode = sortMenu
    page.openSearch = () => open('/packages/notebook/search/index?bookId=' + page.data.activeBookId)
    page.createChecklist = () => open('/packages/notebook/editor/index?checklist=1&bookId=' + page.data.activeBookId)
  }
  const wx = {
    getWindowInfo:size, showShareMenu:nothing, hideShareMenu:nothing, hideKeyboard:()=>doc.activeElement?.blur(),
    getStorageSync:key=>drafts.get(key), setStorageSync:(key,value)=>drafts.set(key,structuredClone(value)),
    removeStorageSync:key=>drafts.delete(key), showToast:({title,duration})=>toast(title,null,duration), showModal,
    enableAlertBeforeUnload:({message})=>{active().guard=message}, disableAlertBeforeUnload:()=>{active().guard=''},
    navigateBack:()=>{if (stack.length>1) pop()},
    async setClipboardData({data,success}) {
      try { await navigator.clipboard.writeText(data); success() }
      catch { showModal({title:'请手动复制',content:data,showCancel:false}) }
    }
  }
  const services = {
    'notebook-api':api,
    'auth':{getAccessToken:()=> 'demo', getStoredUser:()=>({id:'example',displayName:'访客'})},
    'template-host':{withTemplate:(_,page)=>page},
    'template-share':{withPlacement:url=>url},
    'page-entry':{navigateTo:(_,options)=>open(options.url)},
    'tab-navigation':{returnToTab:home},
    'online-assets':{shareCover:()=>''},
    'ui-motion':{motionClass:()=>reduced()?'motion-reduced':'',reduceMotionEnabled:reduced,shouldCelebrate:()=>false},
    'haptics':{}
  }
  function use(path) {
    const key = path.split('/').pop()
    return services[key] || libraries[key]
  }
  back.onclick = goBack
  container.querySelector('.wx-menu').onclick = () => showOptions(container)
  container.querySelector('.wx-home').onclick = home
  doc.addEventListener('keydown', e => { if (e.key === 'Escape') goBack() })
  new ResizeObserver(() => {
    if (!frame.clientHeight) return
    const page = active()
    if (page.route === 'editor') page.setupViewport()
    if (page.route === 'books') page.measureSheetViewport()
    doc.querySelectorAll('textarea').forEach(autoHeight)
  }).observe(frame)
  open('/packages/notebook/index/index')
  return {home}
}
