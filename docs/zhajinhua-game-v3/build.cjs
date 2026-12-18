const fs = require('node:fs');
const path = require('node:path');
const {avatars} = require('./room');
const read = file => fs.readFileSync(path.join(__dirname,file),'utf8');
function asset(file) {
  const type=path.extname(file).slice(1).replace('jpg','jpeg').replace('svg','svg+xml');
  return 'data:image/'+type+';base64,'+fs.readFileSync(path.join(__dirname,file)).toString('base64');
}
function bundle(live=false) {
  let html=read('index.html');
  const licenses=read('../../miniprogram/libs/qrcode/LICENSE')+'\njsQR\n'+read('../../node_modules/jsqr/LICENSE');
  html=html.replace('</head>',()=>'<!--'+licenses+'-->\n</head>');
  if(live) html=html.replace('<head>','<head><meta name="room-service" content="local">');
  const photos=Object.fromEntries(avatars.map(a=>[a,asset('../../miniprogram/assets/avatars/'+a+'.jpg')]));
  html=html.replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,href)=>{
    const folder=path.dirname(href);
    return '<style>'+read(href).replace(/url\(([^)]+)\)/g,(_,file)=>'url('+asset(path.join(folder,file))+')')+'</style>';
  });
  return html.replace(/<script src="([^"]+)"><\/script>/g,(_,src)=>{
    const script=read(src).replace("../../miniprogram/assets/avatars/'+name+'.jpg","'+photos[name]+'")
      .replace(/src="([^"]+\.(?:webp|png|svg))"/g,(_,file)=>'src="'+asset(file)+'"');
    return '<script>'+(src==='app.js'?'const photos='+JSON.stringify(photos)+';':'')+script+'</script>';
  });
}
if(require.main===module) fs.writeFileSync(process.argv[2],bundle(),{flag:'wx'});
module.exports=bundle;
