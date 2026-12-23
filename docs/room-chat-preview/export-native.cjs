// 从仓库根目录运行 node docs/room-chat-preview/export-native.cjs 可同步小程序视图。
// WCC 仅用于导出，不启动小程序，不连接账号或房间。直接打开 index.html 无需构建。
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const {execFileSync} = require('node:child_process')
const postcss = require('postcss')
const {minify} = require('terser')
const root = path.resolve(__dirname, '../../miniprogram')
const read = file => fs.readFileSync(path.resolve(root, file), 'utf8')
const load = file => require(path.resolve(root, file))
const base = 'packages/three-card/'
const wcc = process.env.WCC || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec/wcc'
const compile = files => execFileSync(wcc, files.map(file => './'+file), {cwd:root, maxBuffer:4e6, encoding:'utf8'})
const entries = dir => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.wxml')).map(f => dir+'/'+f)
const ctx = {window:{}, console}
vm.runInNewContext(compile(['templates',base+'shared',base+'table',base+'holdem'].flatMap(entries)), ctx)
const {assetUrl} = load('utils/online-assets')
const {formatRoomCode} = load('utils/score-qr')
const {boardEffect} = load(base+'table/effects')
const seed = load('config/asset-seed')
const art = Object.fromEntries(Object.entries({
  felt:'blue-table', card:'card', chip:'chip', chips:'chips', pot:'pot', dealer:'dealer-crown',
  tools:'voice-tools', icons:'voice-icons', look:'look-eye', chat:'chat', chatFaces:'chat-faces',
  chatShock:'shocked-cat', chatBluff:'chat-bluff'
}).map(([key,name]) => [key, 'three-card/'+name+'.png']))
const names = ['阿辰','小满','阿衡','栗子']
const avatars = ['boy-glasses','girl-beret','boy-headphones','cat']
const people = names.map((name,i) => ({id:i+1, name, i, ready:i!==3, presetKey:'avatars/'+avatars[i]+'.jpg'}))
const keys = new Set([...Object.values(art), ...people.map(p => p.presetKey)])
const classes = new Set(['mask','primary','lobby-chat','chat-panel','motion-reduced','bar-arrow','expanded','felt-fallback','card-fallback','lobby-chat-face','chat-face'])
// 固定部分导出为原始布局，动态聊天在浏览器内独立渲染，避免切换表情时重建牌桌。
function layout(node) {
  if(typeof node !== 'object') return String(node ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  const a = node.attr || {}
  const tag = node.tag.replace(/^wx-/,'')
  const css = (a.class || '').trim().split(/\s+/)
  if(css.includes('chat-entry') || css.includes('chat-quick-trigger') || css.includes('lobby-chat')) return ''
  css.forEach(c => classes.add(c))
  const props = {class:a.class, style:a.style, 'data-tap':a.bindtap||a.catchtap||a['open-type'],
    'data-key':a['data-key'], 'data-sheet':a['data-sheet'], 'data-i':a['data-i'],
    'aria-label':a['aria-label'], disabled:a.disabled||null}
  const attrs = Object.entries(props).filter(([,v])=>v!=null && v!=='')
    .map(([k,v])=>' '+k+'="'+String(v).trim().replaceAll('"','&quot;')+'"').join('')
  if(tag==='image'||tag==='fb-asset') {
    const key = a.src === '/assets/icons/battle-cards.png' ? 'points/battle-cards.png' : a.src
    if(!seed[key]) throw Error('没有线上资源 '+key)
    keys.add(key)
    return '<img alt=""'+attrs+' data-src="'+key+'" data-fit="'+a.mode+'">'
  }
  if(tag.startsWith('fb-') || tag==='score-poster-sheet') return ''
  const children = (node.children||[]).map(layout).join('')
  if(tag==='virtual')return children
  return '<'+tag+attrs+'>'+children+'</'+tag+'>'
}
function page(game, mode) {
  const holdem = game==='holdem'
  const dir = base+game+'/'
  const {blocks} = load('utils/template-defaults')[holdem?'game.holdem':'game.threeCard']
  const tpl = {layout:blocks.map(b=>({...b,skin:''})), sections:Object.fromEntries(blocks.map(b=>[b.type,b]))}
  const members = people.map(p=>({...p,avatarPreset:avatars[p.i],avatarUrl:assetUrl(p.presetKey)}))
  const room = {me:mode==='guest'?1:0, members, title:'周末好友牌局', code:'386219', limit:4, cap:16,
    rules:{cap:100,bigBlind:2,turnSeconds:30}, waiting:[], records:[], completed:0}
  const players = members.map((m,i)=>({...m, paid:4,net:-4,streetPaid:2,totalNet:-4,eligible:true,seen:i===1,
    last:holdem?'call':i===1?'跟注 4 分':'跟注 2 分', hole:i?null:['As','Qh'],kind:i?'':'一对'}))
  const events = players.map((p,seat)=>({seat,kind:'call',amount:4,paidDelta:4,to:2,round:2,street:'flop',name:p.name,potAfter:4*(seat+1)}))
  if(mode==='table') room.hand = {players,events,number:1,round:2,level:2,pot:16,dealer:3,turn:2,smallBlind:0,bigBlind:1,
    street:'flop',highest:2,board:['Qd','8c','5s'],winners:[]}
  const state = load(dir+'view').project(room)
  const data = {...state, tplReady:true, tpl, art, holdem, online:true, chatReady:true, canInvite:state.host,
    formattedCode:formatRoomCode(room.code), password:'5218', qrLocal:true, chatBubbles:{}, chatDanmaku:[],
    propTarget:-1, voiceAvailable:true, voice:{count:0,speaking:{}}, left:18, progress:60, urgency:'normal', hints:true,
    fx:room.hand&&!holdem ? boardEffect(state.hand,events,null,false) : {}}
  const html = layout(ctx.$gwx('./'+dir+'index.wxml')(data,{},{}))
  if(!html.includes(mode==='table'?'class="board':'lobby-seat-card')) throw Error('视图导出失败 '+game+mode)
  return html
}
const views = {}
for(const game of ['table','holdem']) {
  views[game] = {title:load(base+game+'/index.json').navigationBarTitleText}
  for(const mode of ['host','guest','table']) views[game][mode] = page(game,mode)
}
function styles(file,seen=new Set()) {
  file = path.resolve(root,file)
  if(seen.has(file)) return ''
  seen.add(file)
  return read(file).replace(/@import\s+["'](.*?)["'];/g,(_,dep)=>styles(
    dep.startsWith('/')?root+dep:path.resolve(path.dirname(file),dep), seen))
}
function extract() {
  const css = postcss.parse(read('app.wxss').replace(/^@import.*$/gm,'')+styles(base+'holdem/index.wxss'))
  css.walkComments(c=>c.remove())
  css.walkRules(rule=>{
    if(/keyframes/.test(rule.parent.name)) return
    const keep = rule.selectors.filter(sel=>[...sel.matchAll(/\.([\w-]+)/g)].every(([,c])=>
      classes.has(c)||/^(chat-|lobby-chat-|lobby-seat-stamp|lobby-actions)/.test(c)))
    if(keep.length) rule.selectors=keep.map(s=>s.replace(/\bimage\b/g,'img'))
    else rule.remove()
  })
  // 对照页保留等待区原先的独立高度和底部操作位。新版自然继承牌桌规则。
  css.walkRules(/^\.mode-lobby \.chat-panel|^\.mode-lobby \.mask\.chat-mask$/, r=>{
    r.selector='.original '+r.selector
  })
  css.walkDecls(d=>{if(d.value.includes('url('))d.remove()})
  const used = css.toString().replace(/@keyframes [^{]*/g,'')
  css.walkAtRules(at=>{if(!at.nodes?.length || at.name==='keyframes'&&!used.includes(at.params))at.remove()})
  return css.toString().replace(/\n\s*\n/g,'\n').trim()
}
// 保留项目的备用码算法，浏览器只生成演示字符串，不包含可入座的凭证。
function qrCode() {
  const dir = 'libs/qrcode/'
  const files = fs.readdirSync(root+'/'+dir).filter(f=>f.endsWith('.js'))
  const parts = files.map(f => JSON.stringify('./'+f.slice(0,-3))+':function(module,require){'+read(dir+f)+'\n}')
  return 'const QRCode = (()=>{const parts={'+parts.join(',')+'},cache={};function use(k){if(!cache[k]){const m={exports:{}};parts[k](m,use);cache[k]=m.exports}return cache[k]}return use("./index")})();'
}
async function generate() {
  const paths = ['chat','chat-art','chat-turn','lobby-chat','fragments'].map(n=>base+'table/'+n+'.wxml')
  const render = compile(['templates/battle-avatar.wxml',...paths])
  const code = await minify('const chatViews=(()=>{let $gwx;'+render+'\nreturn ["chat","lobby-chat"].map(f=>$gwx("./packages/three-card/table/"+f+".wxml"))})();\n'+qrCode(),{compress:false})
  const choices = read(base+'table/chat-choices.js')
  const urls = Object.fromEntries([...keys].map(k=>[k,assetUrl(k)]))
  const content = [
    '// 由 export-native.cjs 从项目内的 WXML、WXSS 和在线资源清单生成。',
    'const native = '+JSON.stringify({views,people,art,urls,css:extract()},null,2),
    'const chatChoices = (()=>{const module={},mem=new Map(),wx={getStorageSync:k=>mem.get(k),setStorageSync:(k,v)=>mem.set(k,v)};'+choices+'\nreturn {...module.exports,reset:()=>mem.clear()}})()',
    '/* '+read('libs/qrcode/LICENSE')+' */', code.code
  ].join('\n')
  fs.writeFileSync(path.join(__dirname,'native.js'),content+'\n')
}
generate()
