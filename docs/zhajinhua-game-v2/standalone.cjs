// 在本目录执行 node standalone.cjs <输出文件.html>，生成可离线分享的评审版。
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.resolve(__dirname,name),'utf8');
const asset = file => 'data:image/' + (file.endsWith('.jpg') ? 'jpeg' : 'webp') +
  ';base64,' + fs.readFileSync(path.resolve(__dirname,file)).toString('base64');
const output = process.argv[2];
if (!output || !output.endsWith('.html')) throw new Error('请指定一个新的 .html 输出文件');
const css = read('table.css').replace(/art\/\w+\.webp/g,asset);
const ui = read('ui.js');
const avatars = Object.fromEntries([...ui.matchAll(/\['[^']+','([a-z-]+)'\]/g)].map(([,name]) =>
  [name,asset('../../miniprogram/assets/avatars/' + name + '.jpg')]));
const script = ui.replace("../../miniprogram/assets/avatars/' + p.avatar + '.jpg", "' + avatarURLs[p.avatar] + '");
const html = read('index.html')
  .replace(/art\/\w+\.webp/g,asset)
  .replace('<link rel="stylesheet" href="table.css">',()=>'<style>'+css+'</style>')
  .replace('<script src="../zhajinhua-game-v1/engine.js"></script>',()=>'<script>'+read('../zhajinhua-game-v1/engine.js')+'</script>')
  .replace('<script src="ui.js"></script>',()=>'<script>const avatarURLs='+JSON.stringify(avatars)+';'+script+'</script>');
if(html.includes('art/') || html.includes('miniprogram/assets') || Object.keys(avatars).length !== 8) throw new Error('资源未完全打包');
fs.writeFileSync(output,html,{flag:'wx'});
