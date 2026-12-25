// Keep native inputs and scroll containers mounted as setData updates the WXML tree.
const rpx = css => css.replace(/(-?[\d.]+)rpx/g, (_, n) => Number(n)/100+'rem')
  .replaceAll('env(safe-area-inset-bottom)', 'var(--safe)')

function icon(name, tone='inherit') {
  // Use the same stroke geometry as the project's icon generator, at the exact WXSS size.
  return '<svg viewBox="0 0 24 24" fill="none" stroke="' + (bundle.tones[tone] || 'currentColor') +
    '" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (bundle.icons[name] || bundle.icons.document) + '</svg>'
}
function autoHeight(el) {
  const scroll = el.closest('scroll-view')
  const top = scroll?.scrollTop
  el.style.height = '0px'
  el.style.height = el.scrollHeight + 'px'
  if (scroll && top !== scroll.scrollTop) scroll.scrollTop = top
}
function patch(parent, children, act) {
  const doc = parent.ownerDocument
  children.forEach((node, i) => {
    let el = parent.childNodes[i]
    if (typeof node !== 'object') {
      if (el?.nodeType !== 3) {
        const t = doc.createTextNode(String(node))
        if (el) el.replaceWith(t)
        else parent.append(t)
      } else if (el.data !== String(node)) el.data = String(node)
      return
    }
    const a = node.attr || {}
    const name = node.tag.slice(3)
    const tag = name === 'switch' ? 'input' : name
    const key = name + ' ' + (a.class || '').split(' ')[0] + ' ' + (a['data-id'] || '')
    const fresh = el?.renderKey !== key
    if (fresh) {
      const next = doc.createElement(tag)
      next.renderKey = key
      if (el) el.replaceWith(next)
      else parent.append(next)
      el = next
    }
    if (el.className !== (a.class || '')) el.className = a.class || ''
    if (a.style !== el.rawStyle) {
      el.style.cssText = rpx(a.style || '')
      el.rawStyle = a.style
    }
    if (name === 'nb-icon') {
      el.setAttribute('aria-hidden', 'true')
      const size = (Number(a.size) || 40) / 100 + 'rem'
      el.style.width = el.style.height = size
      const glyph = a.name + '/' + a.tone
      if (el.glyph !== glyph) {
        el.innerHTML = icon(a.name, a.tone || 'default')
        el.glyph = glyph
      }
      return
    }
    if (name === 'fb-asset') {
      if (fresh) {
        el.innerHTML = '<nb-icon style="width:70%;height:70%">' + icon('book','primary') + '</nb-icon>'
        const image = doc.createElement('img')
        image.alt = ''
        image.onload = () => el.replaceChildren(image)
        image.src = bundle.art
      }
      return
    }
    if (name === 'fb-confetti' || name === 'fb-toast') return
    for (const [k,v] of Object.entries(a)) {
      if (/^(id|placeholder|maxlength|role)$|^data-|^aria-/.test(k)) el.setAttribute(k, v)
      if (/^aria[A-Z]/.test(k)) el.setAttribute(k.replace(/[A-Z]/g, m => '-'+m.toLowerCase()),v)
    }
    if ('disabled' in el) el.disabled = !!a.disabled
    const method = a.catchtap || a.bindtap || (a.openType === 'share' ? 'previewShare' : '')
    const emit = (method, type, detail={}) => act(method, {type, currentTarget:el, detail})
    if (method && !['stopPropagation','noop'].includes(method) && !a.catchtouchmove && !['input','button'].includes(tag)) {
      if (!a.role) el.setAttribute('role', 'button')
      el.tabIndex = 0
      el.onkeydown = e => {
        if (e.target === el && ['Enter',' '].includes(e.key)) { e.preventDefault(); el.click() }
      }
    }
    el.onclick = method ? e => {
      e.stopPropagation()
      if (!['stopPropagation','noop'].includes(method)) emit(method,'tap')
    } : null
    if (name === 'switch') {
      el.type = 'checkbox'
      el.checked = !!a.checked
      el.onchange = () => emit(a.bindchange,'change',{value:el.checked})
      return
    }
    if (tag === 'input' || tag === 'textarea') {
      if (tag === 'input') el.type = a.password || a.type === 'password' ? 'password' : 'text'
      el.autocomplete = el.type === 'password' ? 'new-password' : 'off'
      const changed = el.value !== String(a.value ?? '')
      if (changed) el.value = a.value ?? ''
      if (tag === 'textarea' && (fresh || changed)) autoHeight(el)
      const input = (fn,type) => { if (fn) emit(fn,type,{value:el.value}) }
      el.oninput = () => {
        if (tag === 'textarea') autoHeight(el)
        input(a.bindinput,'input')
      }
      el.onkeydown = e => {
        if (e.key === 'Enter' && !e.isComposing && a.bindconfirm) {
          e.preventDefault()
          input(a.bindconfirm,'confirm')
        }
      }
      el.onfocus = () => input(a.bindfocus, 'focus')
      el.onblur = () => input(a.bindblur, 'blur')
      if (a.focus && !el.requestFocus) queueMicrotask(() => {
        if (el.isConnected && el.requestFocus) el.focus()
      })
      el.requestFocus = !!a.focus
      return
    }
    patch(el, node.children || [], act)
    if (tag === 'scroll-view') {
      if (a.bindscroll) el.onscroll = () => emit(a.bindscroll, 'scroll', {scrollTop:el.scrollTop})
      if (a.scrollTop != null && a.scrollTop !== el.scrollTarget) {
        el.scrollTop = el.scrollTarget = a.scrollTop
      }
      if (a.scrollIntoView && el.anchor !== a.scrollIntoView) {
        queueMicrotask(() => doc.getElementById(a.scrollIntoView)?.scrollIntoView({block:'nearest'}))
      }
      el.anchor = a.scrollIntoView
      if (a.scrollX) el.onwheel = e => {
        if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault()
          el.scrollLeft += e.deltaY
        }
      }
    }
  })
  while (parent.childNodes.length > children.length) parent.lastChild.remove()
}
