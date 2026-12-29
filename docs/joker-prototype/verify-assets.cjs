// Check only the existing FunBox assets used by this preview.
const seed = require('./miniprogram/config/asset-seed');
const { ASSET_BASE_URL } = require('./miniprogram/config');
const { assetUrl } = require('./miniprogram/utils/online-assets');
const source = require('../../frontend/scripts/mini-asset-source.cjs');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const sha1 = bytes => createHash('sha1').update(bytes).digest('hex');
const groups = {
  brand:['funbox-logo.png'],
  icons:['tab-home.png','tab-home-active.png','tab-discover.png','tab-discover-active.png','tab-profile.png','tab-profile-active.png','scan.png','scan-white.png','keyboard.png'],
  'three-card':['pot.png','card.png','chat.png','chat-faces.png','shocked-cat.png','voice-tools.png',
    'chat-pop.mp3','deal.mp3','tap.mp3','look.mp3','fold.mp3','win.mp3','bonus.mp3'],
  points:['holdem.png','battle-cards.png','coin.png','xiangqi.png','gomoku.png'],
  sichuan:['entry.png'],
  avatars:['cat.jpg','fox.jpg','panda.jpg','bunny.jpg'],
  'table-props':['props-icons.png','friends.png'],
};
async function check() {
  const keys = Object.entries(groups).flatMap(([name,keys]) => keys.map(k => name + '/' + k));
  const music = 'three-card/lucky-streak.mp3';
  for (const key of [...keys, music]) assert.equal(seed[key],sha1(readFileSync(source(key))),key);
  console.log('本机资源摘要通过', keys.length + 1);
  const get = async (url,mime) => {
    const result = await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
    assert.equal(result.status,200,url);
    assert.equal(result.headers.get('content-type').split(';')[0],mime,url);
    return Buffer.from(await result.arrayBuffer());
  };
  const {files} = JSON.parse(await get(ASSET_BASE_URL + '/manifest.json?t=' + Date.now(),'application/json'));
  for (const key of [...keys, music]) assert.equal(files[key],seed[key],key);
  console.log('线上清单通过', keys.length + 1);
  const queue = keys.slice();
  const types = {png:'image/png', jpg:'image/jpeg', mp3:'audio/mpeg'};
  await Promise.all(Array.from({length:4},async () => {
    while (queue.length) {
      const key = queue.shift();
      const bytes = await get(assetUrl(key),types[key.split('.').pop()]);
      assert.equal(sha1(bytes),seed[key],key);
    }
  }));
  console.log('图片和音效在线文件通过', keys.length);
}
check().catch(error => { console.error(error); process.exitCode = 1; });
