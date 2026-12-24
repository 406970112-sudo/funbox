// 在同尺寸 iframe 中渲染 wcc 生成的节点，保留微信选择器、相对单位和滚动容器。
const $ = sel => document.querySelector(sel)
const frame = $('iframe'), doc = frame.contentDocument
doc.documentElement.lang = 'zh-CN'
doc.head.innerHTML = '<meta name="referrer" content="no-referrer"><style></style>'
doc.body.innerHTML = '<div id="app"></div><div id="props"></div><div id="poster"></div><div id="dialog"></div><div id="toast" role="status" hidden></div>'
const inner = id => doc.getElementById(id)
const asset = k => bundle.urls[k] || ''
const rpx = s => s.replace(/(-?[\d.]+)rpx/g, (_,n) => Number(n)/100+'rem')
const sheets = bundle.css.replace(/(?<![\w-])(?:image|fb-asset)(?=\s*[{,:.>])/g,'img')
doc.querySelector('style').textContent = 'html{font-size:calc(100vw / 7.5)}' + rpx(sheets)
const routes = ['table','holdem'].map(name => $gwx('./packages/three-card/'+name+'/index.wxml'))
const modules = {}
function use(key) {
  if(key.endsWith('avatars')) return {seatAvatar:p=>({presetKey:p.presetKey})}
  if(key.startsWith('./'))return modules['table/'+key.slice(2)]
  if(key.endsWith('score-format'))return {formatCNY:n=>String(n)}
  if(key.endsWith('score-qr'))return {formatRoomCode:()=> '682 913'}
  if(key.endsWith('room-members'))return {battleRoster:()=>null}
  if(key.endsWith('online-assets'))return {assetUrl:asset}
  if(key.endsWith('turn-reminder'))return {}
  throw Error(key)
}
let toastTimer
function toast(s) {
  clearTimeout(toastTimer)
  const el=inner('toast')
  el.hidden=false
  el.textContent=s
  toastTimer=setTimeout(()=>el.hidden=true,2000)
}
function dialog(title,copy,ok='知道了',callback,red=false,back='取消') {
  const layer=inner('dialog')
  layer.innerHTML='<div class="modal" role="dialog" aria-modal="true"><div class="modal-title"></div><div class="modal-text"></div><div class="modal-actions"></div></div>'
  layer.querySelector('.modal-title').textContent=title
  layer.querySelector('.modal-text').textContent=copy
  function addButton(text,fn,color) {
    const el=doc.createElement('button')
    el.textContent=text
    if(color) el.className='red'
    el.onclick=()=>{layer.replaceChildren(); fn?.()}
    layer.querySelector('.modal-actions').append(el)
  }
  if(callback) addButton(back)
  addButton(ok,callback,red)
}
// 按节点原位更新，避免倒计时重置输入框、滚动位置和动画。
function patch(parent,children) {
  children.forEach((node,i)=>{
    let el=parent.childNodes[i]
    if(typeof node!=='object'){
      if(el?.nodeType!==3){
        const t=doc.createTextNode(String(node))
        if(el)el.replaceWith(t); else parent.append(t)
      }else if(el.data!==String(node))el.data=String(node)
      return
    }
    const name=node.tag.slice(3), a=node.attr || {}
    const tag=({'fb-asset':'img',image:'img',switch:'input'})[name]||name
    const key=tag+' '+(a.class||'').split(' ')[0]
    const fresh=el?.renderKey!==key
    if(fresh){
      const next=doc.createElement(tag)
      next.renderKey=key
      if(el)el.replaceWith(next);else parent.append(next)
      el=next
    }
    if(el.className!==(a.class||''))el.className=a.class||''
    el.hidden=!!a.hidden
    if(a.style!==el.rawStyle){el.style.cssText=rpx(a.style||'');el.rawStyle=a.style}
    if('disabled' in el) el.disabled=!!a.disabled
    for(const k of el.getAttributeNames())if(k.startsWith('data-')&&!Object.hasOwn(a,k))el.removeAttribute(k)
    for(const [k,val] of Object.entries(a)){
      if(/^(?:id|mode|placeholder|maxlength|role)$|^data-/.test(k))el.setAttribute(k,val)
      if(/^aria/.test(k))el.setAttribute(k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase()),val)
    }
    if(tag==='img'){
      const src=name==='fb-asset'?asset(a.src):a.src
      if(src && src!==el.origin && src.startsWith('https://xwhub.cn/miniprogram/')){
        el.alt=''
        el.onerror=()=>{
          if(el.origin!==src)return
          const cls=el.className
          if(cls.includes('felt')){el.classList.add('felt-fallback');el.removeAttribute('src')}
          else if(cls==='card'){el.classList.add('card-fallback');el.removeAttribute('src')}
          else if(/avatar|mini|photo|face/.test(cls)){
            const v=doc.createElement('view')
            v.className=cls+' initial-fallback'
            v.textContent=members.find(p=>asset(p.presetKey)===src)?.name?.[0]||'友'
            el.replaceWith(v)
          }else el.style.visibility='hidden'
        }
        el.origin=src
        el.src=src
      }
      return
    }
    const method=a.catchtap||a.bindtap||(a.openType==='share'?'shareInvite':'')
    if(method && method!=='noop' && !a.catchtouchmove && tag!=='button'){
      el.setAttribute('role','button');el.tabIndex=0
      el.onkeydown=e=>{if(e.target===el&&['Enter',' '].includes(e.key)){e.preventDefault();el.click()}}
    }
    el.onclick=method?e=>{
      if(a.catchtap || method!=='noop')e.stopPropagation()
      if(method!=='noop') act(method,el.dataset,el)
    }:null
    if(tag==='input'){
      if(name==='switch'){
        el.type='checkbox';el.checked=!!a.checked
        el.onchange=()=>act(a.bindchange,el.dataset,el)
      }else{
        el.inputMode=a.type==='number'?'numeric':'text'
        if(el.value!==String(a.value??''))el.value=a.value??''
        el.oninput=()=>act(a.bindinput,el.dataset,el)
        el.onkeydown=e=>{if(e.key==='Enter'&&a.bindconfirm)act(a.bindconfirm,el.dataset,el)}
        if(a.focus&&fresh)queueMicrotask(()=>{el.focus();el.select()})
      }
    }
    patch(el,node.children||[])
    if(a.scrollIntoView && el.anchor!==a.scrollIntoView){
      el.anchor=a.scrollIntoView
      queueMicrotask(()=>inner(el.anchor)?.scrollIntoView({block:'nearest'}))
    }
  })
  while(parent.childNodes.length>children.length)parent.lastChild.remove()
}
