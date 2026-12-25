// Compile the actual notebook pages without writing to the mini program or to its bundle.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const { icons, tones } = require('../../scripts/generate-notebook-icons.cjs')
const titles = require('../../miniprogram/utils/template-titles')
const defaults = require('../../miniprogram/utils/template-defaults')
const { assetUrl } = require('../../miniprogram/utils/online-assets')
const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8')
// This comparison predates the rollout. Both demo variants must start with the old pages.
const baseline = 'ff03369effb8f2505e5075b392dec9ce34dc408b'
const source = file => execFileSync('git', ['show', baseline + ':miniprogram/' + file],
  {cwd: __dirname, encoding: 'utf8'})
const routes = ['index', 'search', 'books', 'editor', 'detail']
const base = 'packages/notebook/'
const compiler = process.env.WCC_DIR || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec'

function compile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notebook-preview-'))
  const files = []
  function add(file, body = source(file)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), {recursive: true})
    fs.writeFileSync(path.join(dir, file), body)
    files.push('./' + file)
  }
  try {
    add('templates/template-state.wxml')
    add('templates/note-art.wxml')
    for (const route of routes) add(base + route + '/index.wxml')
    const original = source(base + 'index/index.wxml')
    const start = original.indexOf('<block wx:for="{{tpl.layout}}"')
    const sheet = original.indexOf('<view wx:if="{{showSecuritySheet}}"')
    if (start < 0 || sheet < start) throw Error('请检查笔记首页模板的区块位置')
    const home = original.slice(0, start).replace('notebook-page ', 'notebook-page improved ')
      + read('home.wxml') + original.slice(sheet)
    add(base + 'improved/index.wxml', home)
    return execFileSync(path.join(compiler, 'wcc'), files, {cwd: dir, encoding: 'utf8', maxBuffer: 8 << 20})
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function build(output = path.join(__dirname, 'index.html')) {
  const app = source('app.wxss')
  const common = [read('phone.css'), app.slice(app.indexOf('page {'), app.indexOf('.fb-arrow {')),
    app.slice(app.indexOf('.note-art {'), app.indexOf('/* ===', app.indexOf('.note-art {'))),
    source('templates/template-state.wxss'), source(base + 'shared.wxss')].join('\n')
  const pages = {}
  for (const route of routes) {
    const key = 'notes.' + (route === 'index' ? 'home' : route)
    const css = source(base + route + '/index.wxss').replace('@import "../shared.wxss";', '')
      .replace(/ switch\s*\{/g, ' input[type=checkbox] {')
    pages[route] = { css, title: titles[key], layout: defaults[key].blocks }
  }
  const bundle = { pages, icons, tones, common, improved: read('home.wxss'),
    art: assetUrl('illustrations/notebook-entry.png') }
  const scripts = routes.map(route =>
    'register(' + JSON.stringify(route) + ', function(Page, require, wx){\n' +
    source(base + route + '/index.js') + '\n})')
  const libs = [base + 'utils/notebook-format', base + 'utils/notebook-draft', 'utils/sheet-motion']
    .map(file => 'libraries["' + path.basename(file) + '"] = (function(module){\n' +
      source(file + '.js') + '\nreturn module.exports})({})')
  const code = ['(function(){\n' + compile() + '\n})()', '(function(){\nconst bundle=' + JSON.stringify(bundle),
    'const libraries = {}, factories = {}, register = (route, init) => { factories[route] = init }',
    ...libs, ...scripts, read('store.js'), read('render.js'), read('runtime.js'), read('preview.js'), '})()'].join('\n;\n')
  const html = read('shell.html').replace('/* STYLE */', () => read('shell.css'))
    .replace('/* PREVIEW */', () => code.replace(/<\/script/gi, '<\\/script'))
  if (/data:(?:image|audio|video)\//i.test(html)) throw Error('禁止内联素材')
  fs.writeFileSync(output, html)
  console.log(output, Buffer.byteLength(html))
}
if (require.main === module) build(process.argv[2])
module.exports = {build}
