// 在本机用微信开发者工具从当前工程重新导出静态对局。不导出业务逻辑、账号或媒体。
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
const { execFileSync } = require('node:child_process')
const postcss = require('postcss')
const root = path.resolve(__dirname, '../../miniprogram')
const read = file => fs.readFileSync(path.resolve(root, file), 'utf8')
const write = (name, content) => fs.writeFileSync(path.join(__dirname, name), content)
const games = ['three-card/table','three-card/holdem','gomoku/table','xiangqi/table']
const directories = ['templates','packages/three-card/shared', ...games.map(key => 'packages/' + key)]
const wcc = process.env.WCC || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec/wcc'
const files = directories.flatMap(dir => fs.readdirSync(path.join(root, dir))
  .filter(file => file.endsWith('.wxml')).map(file => './' + dir + '/' + file))
const ctx = {window:{},console}
vm.runInNewContext(execFileSync(wcc, files, { cwd:root, maxBuffer:4e6, encoding:'utf8' }), ctx)
const seed = require(root+'/config/asset-seed')
const {pile} = require(root+'/packages/three-card/table/chips')
const gomoku = require(root+'/packages/gomoku/table/board')
const assetKeys = new Set(Object.keys(seed).filter(k => k.startsWith('table-props/')))
const art = Object.fromEntries(Object.entries({card:'card',chip:'chip',chips:'chips',felt:'blue-table',pot:'pot',
  dealer:'dealer-crown',tools:'voice-tools',icons:'voice-icons',chat:'chat'}).map(([k,val]) => [k,'three-card/'+val+'.png']))
const avatars = ['boy-glasses','girl-beret','boy-headphones','cat'].map(name=>'avatars/'+name+'.jpg')
const names = ['我','小满','阿衡','栗子']
const members = names.map((name,i)=>({i,seat:i,id:'p'+i,name,presetKey:avatars[i],fallback:avatars[i]}))
const tpl = {layout:[{type:'table',skin:'',standings:'战绩',pot:'底池',waiting:'等待好友落子'},
  {type:'controls',skin:'',undo:'悔棋',draw:'求和',zoom:'放大',more:'更多',sound:'音效'}],sections:{table:{records:'记录'}}}
function poker(holdem) {
  const pos = holdem ? [[15,10],[50,2],[85,10]] : [[16,33],[50,2],[84,33]]
  const face = (i,rank,suit) => ({i,rank,suit,red:suit==='♥'||suit==='♦'})
  const players=members.map((p,i)=>({...p,x:pos[i-1]?.[0],y:pos[i-1]?.[1],cards:[{i:0},{i:1},{i:2}],
    balance:[96,95,98,94][i],total:[96,95,98,94][i],paid:4,streetPaid:2,eligible:true,acting:i===2,
    seen:i===1,status:['','跟注','行动中','加注'][i],tag:['','小盲','大盲','庄家'][i],
    hole:i?[]:[face(0,'A','♣'),face(1,'Q','♠')],kind:'一对'}))
  const hand={number:3,round:2,level:2,seenCost:4,players,turn:2,dealer:3,mine:players[0],others:players.slice(1),
    street:'翻牌',pot:24,extra:'栗子 加注至 6',board:[face(0,'Q','♥'),face(1,'8','♠'),face(2,'5','♦'),face(3),face(4)]}
  const chips=pile(16,[2,2,4,2,2].map(amount=>({kind:'call',amount})),4)
  return {mode:'table',chatReady:true,voiceAvailable:true,voice:{count:0},art,hand,members,self:members[0],count:4,cap:10,
    left:18,progress:60,urgency:'normal',chatUnread:0,holdem,hints:true,rules:{bigBlind:2,cap:100},
    fx:{pace:1,lag:0,hit:0,seats:players,total:16,chips}}
}
function board(chess) {
  const pieces=['車馬象士將士象馬車','.........','.砲.....砲.','卒.卒.卒.卒.卒','.........','.........',
    '兵.兵.兵.兵.兵','.炮..炮....','.........','車馬相仕帥仕相馬車']
  const moves=[112,127,113,111,98,126,84,70,128,83,97,81,99,96,141,114,95]
  const data=chess?{cells:[...pieces.join('')].map((v,id)=>({id,glyph:v==='.'?'':v,side:id<45?'black':'red',mark:''}))}:
    {cells:gomoku.cells,axis:gomoku.axis,...gomoku.diagram({moves},moves.length)}
  return {...data,phase:'playing',chess,players:members.slice(0,2).map((p,i)=>({...p,name:chess&&!i?'阿青':p.name,color:chess?['red','black'][i]:['black','white'][i]})),
    selected:-1,hint:-1,active:1,pendingPoint:-1,count:chess?1:17,limit:30,remaining:18,progress:60,duration:'02:16',
    notation:'炮二平五',times:['01:42','02:16'],area:{inset:0,width:360,height:360,board:360},sound:true,canUndo:true}
}
function html(node) {
  if (typeof node!=='object') return String(node??'')
  const tag=node.tag.replace(/^wx-/,'')
  const a=node.attr||{}
  const attrs=['class','style','data-prop-seat','data-sheet','aria-label','bindtap','catchtap'].filter(k=>a[k]!=null)
    .map(k=>' '+k+'="'+String(a[k]).trim().replaceAll('"','&quot;')+'"').join('')
  if(tag==='image'||tag==='fb-asset'){
    if(!seed[a.src]) throw Error('未知资源 '+a.src)
    assetKeys.add(a.src)
    return '<img alt=""'+attrs+' data-media="'+a.src+'" data-fit="'+(a.mode||'')+'">'
  }
  if(tag.startsWith('fb-'))return ''
  return '<'+tag+attrs+'>'+(node.children||[]).map(html).join('')+'</'+tag+'>'
}
// 只摘取对局实际使用的选择器。rpx 以嵌套页面的宽度换算，保留原媒体查询。
function styles(file,seen=new Set()){
  file=path.resolve(root,file)
  if(seen.has(file))return ''
  seen.add(file)
  return read(file).replace(/@import\s+["'](.*?)["'];/g,(_,dep)=>styles(
    dep.startsWith('/')?root+dep:path.resolve(path.dirname(file),dep),seen))
}
function extract(file,markup){
  const classes=new Set(['prop-open','prop-focus',...Array.from(markup.matchAll(/class="([^"]+)"/g),m=>m[1]).join(' ').split(/\s+/)])
  const css=postcss.parse(read('app.wxss').match(/page \{[^}]*\}/)[0]+'\n'+styles(file))
  css.walkComments(c=>c.remove())
  css.walkRules(rule=>{
    if(/keyframes/.test(rule.parent.name))return
    const keep=rule.selectors.filter(sel=>[...sel.matchAll(/\.([\w-]+)/g)].every(m=>classes.has(m[1])))
    if(keep.length)rule.selectors=keep.map(s=>s.replace(/\bimage\b/g,'img'))
    else rule.remove()
  })
  const used=css.toString().replace(/@keyframes [^{]*/g,'')
  css.walkAtRules(at=>{if(!at.nodes?.length || (at.name==='keyframes'&&!used.includes(at.params)))at.remove()})
  return css.toString().replace(/([\d.]+)rpx/g,(_,n)=>+(n/7.5).toFixed(5)+'vw').replace(/\n\s*\n/g,'\n').trim()
}
const pages=games.map((dir,i)=>{
  const template='./packages/'+dir+'/index'
  const data={tplReady:true,tpl,online:true,me:0,propTarget:-1,...(i<2?poker(i===1):board(i===3))}
  const content=html(ctx.$gwx(template+'.wxml')(data,{},{}))
  if(!content.includes('data-prop-seat="1"'))throw Error('缺少对手 '+dir)
  return {title:JSON.parse(read(template+'.json')).navigationBarTitleText,content,css:extract(template+'.wxss',content)}
})
const media=Object.fromEntries([...assetKeys].map(key=>[key,seed[key]]))
write('native.js','// 由 export-native.cjs 从小程序 WXML、WXSS 和首启清单生成。\nconst nativePages = '+JSON.stringify(pages,null,2)+
  '\nconst mediaVersions = '+JSON.stringify(media,null,2)+'\nconst playerNames = '+JSON.stringify(names)+'\nconst photos = '+JSON.stringify(avatars)+'\n')
write('stage.css','/* 从 fb-prop-stage 和 prop-icon 原样式导出，在预览窗口内定位。 */\n'+
  styles('components/fb-prop-stage/index.wxss').replace(':host','#stage').replaceAll('position:fixed','position:absolute')
    .replaceAll('96vh','96cqh').replaceAll('@media','@container'))
