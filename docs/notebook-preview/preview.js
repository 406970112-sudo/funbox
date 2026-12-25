const $ = selector => document.querySelector(selector)
const small = matchMedia('(max-width:799px)')
const modes = ['current','improved','compare']
let mode = modes.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'compare'
let target
const phones = new Map()
for (const container of document.querySelectorAll('#stage section')) {
  container.append($('#device').content.cloneNode(true))
  container.querySelector('iframe').title = container.getAttribute('aria-label') + '笔记本'
  phones.set(container, launch(container,container.id === 'improved'))
}
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon))
function resize() {
  const room = Math.max(536,innerHeight - (innerHeight <= 840 ? 120 : 160))
  const scale = Math.min(1,Math.max(.80,room/856),mode === 'compare' ? (innerWidth*.95-32)/804 : 1)
  document.body.style.setProperty('--scale',scale)
  document.body.style.setProperty('--height',Math.min(844,Math.floor(room/scale)-12)+'px')
}
function select(requested) {
  mode = requested === 'compare' && small.matches ? 'improved' : requested
  for (const el of phones.keys()) el.hidden = mode !== 'compare' && el.id !== mode
  document.querySelectorAll('[data-mode]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.mode === mode))
  resize()
}
function showOptions(container) {
  target = container
  $('#toggle span:last-child').textContent = container.id === 'current' ? '切换到优化版' : '切换到现版'
  $('#options').showModal()
}
function setMode(next) {
  try { history.replaceState(null, '', '#'+next) } catch {}
  select(next)
}
window.addEventListener('resize',resize)
small.addEventListener('change', () => select(mode))
document.querySelectorAll('[data-mode]').forEach(btn => btn.onclick = () => setMode(btn.dataset.mode))
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.onclick = e => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close()
  }
  dialog.querySelectorAll('.dismiss').forEach(el => el.onclick = () => dialog.close())
})
$('#explain').onclick = $('#help').onclick = () => { $('#options').close(); $('#guide').showModal() }
$('#return').onclick = () => { $('#options').close(); phones.get(target).home() }
$('#toggle').onclick = () => { $('#options').close(); setMode(target.id === 'current' ? 'improved' : 'current') }
$('#reset').onclick = $('#restore').onclick = () => { $('#options').close(); $('#confirm').showModal() }
$('#yes').onclick = () => location.reload()
select(mode)
