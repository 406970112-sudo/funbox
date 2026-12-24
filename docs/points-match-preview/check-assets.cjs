const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { urls } = require('./build.cjs')
const keys = Object.keys(urls).filter(k=>!k.startsWith('avatars/') || /\/(?:cat|bear|fox|girl-braids|boy-cap|panda|puppy|girl-beret|boy-glasses)\.jpg/.test(k))
async function run(){
  const res = await fetch('https://xwhub.cn/miniprogram/manifest.json')
  assert(res.ok && /json/.test(res.headers.get('content-type')))
  const {files} = await res.json()
  const errors = []
  const list = keys.slice()
  await Promise.all(Array.from({length:4},async()=>{
    while(list.length){
      const k=list.pop()
      try{
        const r=await fetch(urls[k],{signal:AbortSignal.timeout(20000)})
        assert(r.ok && r.headers.get('content-type').startsWith(k.endsWith('.png')?'image/png':'image/jpeg'))
        const hash=createHash('sha1').update(Buffer.from(await r.arrayBuffer())).digest('hex')
        assert.equal(hash,files[k])
        assert(urls[k].includes(hash))
      }catch(e){errors.push([k,e.message])}
    }
  }))
  console.log('在线图片校验通过',keys.length-errors.length,'/',keys.length,errors)
  if(errors.length) process.exitCode=1
}
run()
