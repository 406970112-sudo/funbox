// Local multi-window UI review only. Bind to loopback and serve just the bundle and room commands.
const http=require('node:http');
const crypto=require('node:crypto');
const invitePath=require('../../miniprogram/utils/invite').buildInviteContent('').split('?')[0];
let WebSocket;
try { WebSocket=require('ws'); } catch(e) { if(e.code!=='MODULE_NOT_FOUND') throw e; }
const html=require('./build.cjs')(true).replace('<head>',WebSocket?'<head><meta name="room-notifications" content="ws">':'<head>');
const rooms=require('./room').createStore(()=>crypto.randomInt(2**32)/2**32,()=>crypto.randomUUID());
const port=Number(process.argv[2] || 4398);
const address='127.0.0.1:'+port;
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.headers.host!==address) return res.writeHead(403).end();
  if(req.method==='GET' && ['/',invitePath].includes(req.url.split('?')[0])) {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(html);
  }
  if(req.method!=='POST' || req.url!=='/room' || req.headers['content-type']!=='application/json' ||
    req.headers.origin!=='http://'+address) return res.writeHead(403).end();
  res.setHeader('Content-Type','application/json');
  try {
    let payload='';
    req.setEncoding('utf8');
    for await(const chunk of req) {
      payload+=chunk;
      if(payload.length>3000) return res.writeHead(413).end();
    }
    const msg=JSON.parse(payload);
    const result=rooms(msg);
    res.end(JSON.stringify(result));
    if (msg.action!=='sync' && msg.action!=='preview') {
      notifyRoom(result.code || msg.code,result.version ?? null);
    }
  } catch(e) {
    res.end(JSON.stringify({error:e.message}));
  }
});

// 一次广播只带版本号。各窗口仍凭自己的座位凭证获取可见手牌。
const subscribers=new Map();
function notifyRoom(code,version) {
  for(const client of subscribers.get(code) || []) {
    if(client.readyState===WebSocket.OPEN) client.send(JSON.stringify({version}));
  }
}
if(WebSocket) {
  const events=new WebSocket.Server({server,path:'/events',maxPayload:1024,
    verifyClient:({origin,req})=>origin==='http://'+address && req.headers.host===address});
  events.on('connection',client=>{
    client.on('error',()=>client.terminate());
    client.once('message',raw=>{
      try {
        const {code,token}=JSON.parse(raw.toString());
        const {version}=rooms({action:'sync',code,token});
        if(!subscribers.has(code)) subscribers.set(code,new Set());
        const group=subscribers.get(code);
        group.add(client);
        client.on('close',()=>{
          group.delete(client);
          if(!group.size) subscribers.delete(code);
        });
        client.send(JSON.stringify({version}));
      } catch { client.close(1008); }
    });
  });
}
server.listen(port,'127.0.0.1',()=>console.log('http://'+address));
