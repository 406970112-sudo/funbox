// 只在临时目录内改预览模板，用微信开发者工具的编译器生成可直接打开的 HTML。
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const { defaults } = require('../../miniprogram/utils/template-contract')
const { assetUrl } = require('../../miniprogram/utils/online-assets')
const digests = require('../../miniprogram/config/asset-seed')
const mini = path.resolve(__dirname, '../../miniprogram')
const dir = 'packages/three-card/'
const read = f => fs.readFileSync(path.resolve(__dirname, f), 'utf8')
const source = f => read(path.join(mini, f))
const local = (base, file) => file.startsWith('/') ? file.slice(1) : path.join(path.dirname(base), file)
const groups = /^(?:three-card|avatars|table-props)\/|^points\/(?:battle-cards|coin|holdem)\./
const urls = Object.fromEntries(Object.keys(digests).filter(k => groups.test(k) && /\.(png|jpg)$/.test(k)).map(k => [k, assetUrl(k)]))
const compiler = process.env.WCC_DIR || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec'

function styles(file) {
  return source(file).replace(/@import\s+["']([^"']+)["'];/g, (_, child) => styles(local(file, child)))
}
function wxml() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'points-preview-'))
  const files = new Set()
  function include(file) {
    if (files.has(file)) return
    files.add(file)
    const p = path.join(tmp, file)
    const view = require('./adapt.cjs')(file.slice(dir.length), source(file))
    fs.mkdirSync(path.dirname(p), {recursive:true})
    fs.writeFileSync(p, view)
    for (const [, child] of view.matchAll(/<(?:include|import)\s+src="([^"]+)"/g)) include(local(file, child))
  }
  try {
    for (const g of ['table','holdem']) include(dir+g+'/index.wxml')
    return execFileSync(path.join(compiler, 'wcc'), [...files].map(f => './'+f),
      {cwd:tmp, encoding:'utf8', maxBuffer:12*1024*1024})
  } finally {
    fs.rmSync(tmp, {recursive:true, force:true})
  }
}
function build(out) {
  const css = [
    source('app.wxss').split('page {')[1].split('}')[0],
    styles(dir+'holdem/index.wxss').replace(/url\("data:image[^"]*"\)/g,'none'), ...['phone','props','poster'].map(f=>read(f+'.css'))
  ]
  css[0] = 'body{'+css[0]+'}'
  const views = ['table','holdem'].map(g => defaults['game.' + (g==='table'?'threeCard':g)].blocks)
  const modules = ['table/betting','table/chips','table/bonus','table/view','holdem/view','table/chat-choices'].map(f =>
    'modules["'+f+'"]=((require,module={})=>{\n'+source(dir+f+'.js')+'\nreturn module.exports})(use);'
  )
  const code = [
    '(function(){\n'+wxml()+'\n})();',
    read('props.js'),read('poster.js'),
    ';(function(){\nconst bundle='+JSON.stringify({urls,views,css:css.join('\n')})+';',
    read('bridge.js'), ...modules, read('match.js'), read('preview.js'), '})();'
  ].join('\n;\n')
  const html = read('shell.html').replace('/* PREVIEW */',()=>code.replace(/<\/script/gi,'<\\/script'))
  if (/data:(?:image|audio)\//.test(html)) throw Error('不应包含内联素材')
  fs.writeFileSync(out,html)
  console.log(out, Buffer.byteLength(html))
}
if(require.main === module) build(path.resolve(process.argv[2] || path.join(__dirname,'index.html')))
module.exports = {urls,wxml,build}
