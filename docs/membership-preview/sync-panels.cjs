// Run with Node from anywhere in the repository. Rebuild only the offline preview.
// The bindings and markup come from trusted local templates, never the HTTP responses.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { XMLParser } = require('fast-xml-parser');
const postcss = require('postcss');
const babel = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const mini = path.resolve(__dirname, '../../miniprogram');
const read = file => fs.readFileSync(path.join(mini, file), 'utf8');
const write = (file, text) => fs.writeFileSync(path.join(__dirname, file), text + '\n');
const tools = require('../../miniprogram/utils/discover-entries');
const tabs = require('../../miniprogram/utils/tab-navigation').TAB_LIST;
const files = ['pages/index/panel','pages/discover/panel','pages/profile/panel','custom-tab-bar/index'];
const names = ['home','discover','profile','tabs'];
const parser = new XMLParser({preserveOrder:true, ignoreAttributes:false, attributeNamePrefix:'',
  allowBooleanAttributes:true, parseTagValue:false});
const templates = new Map();
const expr = str => str.slice(2,-2);
const literal = value => value.replaceAll('`','\\`').replaceAll('${','\\${')
  .replace(/\{\{(.+?)\}\}/g,(_,code)=>'${esc('+code+')}');
const slot = code => '${'+code+'}';
const quote = str => '`'+str+'`';

function renderTree(nodes) {
  let out = '', branches = [];
  function complete(){
    if (!branches.length) return;
    let result = "''";
    for (const [test,body] of branches.reverse()) result = test ? '('+test+')?'+quote(body)+':'+result : quote(body);
    out += slot(result);
    branches = [];
  }
  for (const node of nodes) {
    const tag = Object.keys(node)[0], attrs = node[':@'] || {};
    if (tag === 'import') continue;
    if (!attrs['wx:elif'] && !attrs['wx:else']) complete();
    const body = element(tag, attrs, node[tag]);
    if (attrs['wx:for']) {
      out += slot('('+expr(attrs['wx:for'])+').map((item,index)=>'+quote(body)+").join('')");
    } else if (attrs['wx:if'] || attrs['wx:elif'] || attrs['wx:else']) {
      branches.push([attrs['wx:else'] ? null : expr(attrs['wx:if'] || attrs['wx:elif']),body]);
    } else out += body;
  }
  complete();
  return out;
}

function element(tag, attrs, nodes) {
  if (tag === '#text') return literal(nodes);
  if (tag === 'block') return renderTree(nodes);
  if (tag === 'include') return renderTree(parser.parse(read(attrs.src)));
  if (tag === 'template') return slot('wxViews["'+attrs.is+'"]({'+(attrs.data?expr(attrs.data):'')+'})');
  // Preview a signed-in user who has already added the mini program.
  if (['fb-add-guide','fb-festival','fb-role-hd'].includes(tag)) return '';
  const cls = literal(attrs.class || '');
  if (tag === 'image' || tag === 'fb-asset') {
    const src = attrs.src;
    const key = src.startsWith('{{') ? expr(src) : JSON.stringify(src);
    return slot('wxIcon('+key+','+quote(cls)+')');
  }
  const html = {view:'div',text:'span','scroll-view':'div',button:'button',input:'input'}[tag];
  if (!html) throw Error('Unsupported template element '+tag);
  const tap = attrs.bindtap || attrs.catchtap;
  let start = '<'+html+' class="'+cls+'"';
  if (tap) start += ' data-mini="'+tap+'"'+(tag==='button'||tap==='noop'?'':' tabindex="0"'+(attrs.role?'':' role="button"'));
  for (const [attr,value] of Object.entries(attrs)) {
    if (/^(role|style|value|placeholder|maxlength|aria-.*|data-.*)$/.test(attr)) {
      start += ' '+attr+'="'+literal(value.replace(/(\d+)rpx/g,(_,n)=>n/2+'rem'))+'"';
    }
  }
  if (attrs.disabled) start += slot('('+expr(attrs.disabled)+')?" disabled":""');
  if (tag === 'input') return start+(attrs.password?' type="password"':'')+(attrs.type==='number'?' inputmode="numeric"':'')+'>';
  return start+'>'+renderTree(nodes)+'</'+html+'>';
}

function compile(nodes) {
  const body = quote(renderTree(nodes));
  const keys = new Set();
  traverse(babel.parse('('+body+')'), {ReferencedIdentifier(p) {
    const key = p.node.name;
    if (!p.scope.hasBinding(key) && !['esc','wxIcon','wxViews'].includes(key)) keys.add(key);
  }});
  return '({'+[...keys].join(',')+'})=>'+body;
}

function makeViews(){
  for (const file of ['templates/note-art.wxml','templates/discover-entry.wxml']){
    for(const node of parser.parse(read(file))) if(node.template) templates.set(node[':@'].name,compile(node.template));
  }
  files.forEach((file,i)=>templates.set(names[i],compile(parser.parse(read(file+'.wxml')))));
  return 'const wxViews = {\n'+[...templates].map(([name,fn])=>JSON.stringify(name)+': '+fn).join(',\n')+'\n};';
}

// Preserve component isolation and rpx dimensions, including phone-width media queries.
function makeStyles(){
  const rules = [];
  const seen = new Set();
  function add(file,scope){
    if (seen.has(file)) return;
    seen.add(file);
    const sheet = postcss.parse(read(file),{from:file});
    sheet.walkAtRules('import',at=>{
      const src=at.params.replace(/['"]/g,'');
      const dependency=src.startsWith('/')?src.slice(1):path.join(path.dirname(file),src);
      const shared=dependency.startsWith('templates/');
      add(dependency,shared?'mini':scope);
      at.remove();
    });
    sheet.walkComments(c=>c.remove());
    sheet.walkDecls(d=>{
      // The legacy package uses inline and local images. Leave those behind.
      if (d.value.includes('url(')) return d.remove();
      d.value=d.value.replace(/(-?[\d.]+)rpx\b/g,(_,v)=>Number(v)/2+'rem')
        .replaceAll('env(safe-area-inset-bottom)','var(--safe)')
        .replace(/(\d+)vh\b/g,(_,v)=>'calc(var(--panel-h) * '+v/100+')');
    });
    sheet.walkAtRules('media',at=>{ if (at.params.includes('max-width:')) at.name='container'; });
    sheet.walkRules(r=>{
      if(r.parent.name==='keyframes')return;
      r.selectors=r.selectors.map(s=>s==='page'?':where(.mini)':':where(.'+scope+') '+s.replace(/\b(view|image|text)\b(?![-\w])/g,(k,_,at,str)=>str[at-1]==='-'?k:({view:'div',text:'span',image:'img'})[k]));
    });
    rules.push('/* '+file+' */\n'+sheet.toString().replace(/[ \t]+/g,' ').replace(/\n\s*/g,' ').replaceAll('}', '}\n').replace(/ *\n */g,'\n').trim());
  }
  add('app.wxss','mini');
  files.forEach((file,i)=>add(file+'.wxss','mini-'+names[i]));
  return rules.join('\n');
}

async function getData() {
  const get = async endpoint => {
    const response = await fetch(require('../../miniprogram/config').API_BASE_URL+endpoint,{signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw Error(endpoint+' '+response.status);
    return response.json();
  };
  const [{features},calendar] = await Promise.all([get('/miniprogram/features'),get('/holiday-calendar')]);
  const placements = {};
  for (const placement of ['home','discover','profile','recent']) {
    placements[placement] = Object.fromEntries(features.map(feature=>[
      feature.id.replace(/-(\w)/g,(_,c)=>c.toUpperCase()),
      !feature.enabled || !feature.visiblePlacements.includes(placement) ? 'hidden' : feature.maintenance?'maintenance':'visible'
    ]));
  }
  const holidayCard = require('../../miniprogram/utils/holiday-calendar').getHolidayCard(calendar,Date.now());
  const pinned = tools.getHomePinnedTools();
  return {placements,holidayCard,pinned,tabs,tools:tools.TOOL_CATALOG,hints:tools.QUICK_SEARCH_HINTS,
    pinnable:tools.HOME_PINNABLE_IDS,
    roles:Object.fromEntries(require('../../miniprogram/utils/role-themes').ROLE_THEMES.map(r=>[r.id,{style:r.style,name:r.name}])),
    festivals:Object.fromEntries(require('../../miniprogram/utils/festivals').FESTIVALS.map(f=>[f.id,f.style]))};
}

async function main(){
  const views=makeViews(), css=makeStyles();
  const snapshot=path.join(__dirname,'panel-data.js');
  if(process.argv.includes('--refresh') || !fs.existsSync(snapshot)){
    write('panel-data.js','// Generated with node sync-panels.cjs --refresh. Public configuration only.\nconst wxData = '+JSON.stringify(await getData(),null,2)+';');
  }
  const header='/* Generated by sync-panels.cjs from miniprogram/. */\n';
  write('panels.generated.js',header+views);
  write('panels.generated.css',header+css);
  // Reused preview tabs can otherwise pair an old renderer with new panel markup.
  const index=path.join(__dirname,'index.html');
  const html=fs.readFileSync(index,'utf8').replace(/(href|src)="([\w.-]+\.(?:js|css))(?:\?v=[\da-f]+)?"/g,(_,attr,file)=>{
    const rev=createHash('sha256').update(fs.readFileSync(path.join(__dirname,file))).digest('hex').slice(0,10);
    return attr+'="'+file+'?v='+rev+'"';
  });
  fs.writeFileSync(index,html);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
