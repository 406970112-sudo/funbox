const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = path.join(__dirname, '../miniprogram/packages/joker/social');
const {data, methods} = require(source);

function mock(t) {
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'], now:10000});
  return {
    ...methods,
    data:{...structuredClone(data),mode:'room',players:[{name:'我'},{id:'a',name:'小鹿'},{id:'b',name:'小满'}]},
    setData(delta) {
      for (const [key,value] of Object.entries(delta)) {
        const steps = key.split('.');
        const leaf = steps.pop();
        steps.reduce((node,k) => node[k],this.data)[leaf] = value;
      }
    },
    toast(message) { this.notice = message; },
  };
}
const tap = (dataset,type='tap') => ({currentTarget:{dataset},type});
const hold = clientY => ({touches:[{clientY}]});

test('聊天抽屉保留草稿，过滤纯空格，模拟牌友回复并允许跟发', t => {
  const p = mock(t), s = p.data.social;
  p.socialOpen();
  assert.equal(s.labels[0],'开局前');
  p.socialInput({detail:{value:'   '}});
  p.socialSend();
  assert.equal(s.ready,false);
  assert.equal(s.rows.length,0);
  p.socialInput({detail:{value:'  来啦  '}});
  p.socialClose();
  p.socialOpen();
  assert.equal(s.draft,'  来啦  ');
  p.socialSend();
  assert.equal(s.last.text,'来啦');
  assert.equal(s.draft,'');
  p.socialClose();
  t.mock.timers.tick(1100);
  assert.equal(s.unread,1);
  assert.equal(s.pop.name,'小鹿');
  p.socialOpen();
  assert.equal(s.unread,0);
  const reply = s.last;
  p.socialAuto();
  p.socialEcho(tap({id:reply.id}));
  assert.equal(s.last.text,reply.text);
  assert.equal(s.last.seat,0);
  assert.equal(s.open,false);
  p.socialReset();
  t.mock.timers.tick(5000);
  assert.equal(s.rows.length,3);
  assert.equal(s.pop,null);
  p.socialReset(true);
  assert.equal(p.data.social.last,null);
});

test('长按预览不会误发，固定表情可在速发栏使用，准备阶段和牌桌有各自的快捷语', t => {
  const p = mock(t), s = p.data.social;
  p.data.mode='table';
  p.socialOpen();
  assert.equal(s.labels[0],'巡演');
  p.socialTab(tap({tab:'faces'}));
  p.socialTab(tap({group:1}));
  p.socialPick(tap({source:'items',index:3},'longpress'));
  const choice = s.peek;
  p.socialPick(tap({source:'items',index:3}));
  assert.equal(s.last,null);
  p.socialPin();
  p.socialClose();
  p.socialQuick();
  assert.equal(s.quickFaces[0].key,choice.key);
  p.socialPick(tap({source:'quickFaces',index:0}));
  assert.equal(s.last.text,choice.text);
  assert.equal(s.quick,false);
  t.mock.timers.tick(1050);
  assert.equal(s.pop.name,'小鹿');
  t.mock.timers.tick(2500);
  assert.equal(s.pop,null);
});

test('道具发给指定座位，模拟回复，离席后不会错发给替补', t => {
  const p = mock(t), s = p.data.social;
  p.socialOpen(tap({target:2}));
  assert.equal(s.tab,'props');
  p.socialGift(tap({id:'rose'}));
  assert.equal(s.open,false);
  assert.equal(s.effect.name,'小满');
  t.mock.timers.tick(1600);
  assert.equal(s.effect,null);
  assert.equal(s.last.name,'小满');
  p.socialOpen();
  p.socialTarget(tap({target:2}));
  p.socialGift(tap({id:'bomb'}));
  p.data.players[2] = {name:'替补',id:'c'};
  t.mock.timers.tick(1600);
  assert.equal(s.last.name,'我');
  p.socialOpen();
  p.data.players.splice(1);
  p.socialGift(tap({id:'tea'}));
  assert.match(p.notice,/牌友/);
  assert.equal(s.rows.length,3);
});

test('语音只测手势时长，支持上滑取消、系统打断、超时发送、切后台释放', t => {
  const p = mock(t), s = p.data.social;
  p.socialOpen();
  p.socialVoice();
  p.socialStart(hold(600));
  t.mock.timers.tick(120);
  p.socialEnd();
  assert.match(p.notice,/太短/);
  p.socialStart(hold(600));
  t.mock.timers.tick(650);
  p.socialMove(hold(500));
  p.socialEnd();
  assert.equal(s.last,null);
  p.socialStart(hold(600));
  t.mock.timers.tick(800);
  p.socialEnd({type:'touchcancel'});
  assert.equal(s.last,null);
  p.socialStart(hold(600));
  t.mock.timers.tick(15000);
  assert.equal(s.hold,false);
  assert.equal(s.last.text,'模拟语音 15 秒');
  p.socialEnd();
  assert.equal(s.rows.length,1);
  p.socialStart(hold(600));
  p.socialReset();
  t.mock.timers.tick(18000);
  assert.equal(s.rows.length,1);
  assert.equal(s.hold,false);
});

test('聊天事件均绑定本地处理器，图集使用项目线上清单，无业务或录音接口', () => {
  const wxml = fs.readFileSync(path.join(source,'index.wxml'),'utf8');
  for (const [,name] of wxml.matchAll(/(?:bind|catch)\w+="(social\w+)"/g)) assert.equal(typeof methods[name],'function',name);
  const js = fs.readFileSync(path.join(source,'index.js'),'utf8');
  assert.doesNotMatch(js,/\bwx\.|require\(|\bfetch\(/);
  const assets = require('../miniprogram/config/asset-seed');
  const required = ['three-card/chat-pop.mp3','three-card/chat.png','three-card/chat-faces.png','three-card/shocked-cat.png',
    'three-card/voice-tools.png',...data.social.props.map(p => 'table-props/'+p.src+'.png')];
  for (const key of required) assert.match(assets[key],/^[a-f0-9]{40}$/);
});

test('聊天入口和麦克风取正式图集的右下格与右半格，离线时有图形兜底', () => {
  const art = fs.readFileSync(path.join(source,'art.wxml'),'utf8');
  const chat = fs.readFileSync(path.join(source,'index.wxml'),'utf8');
  assert.match(art, /<fb-asset[^>]*src="three-card\/chat\.png"[^>]*width:300%;height:300%;left:-200%;top:-200%[^>]*>\s*<view class="js-chat-slot"><view class="chat-symbol"/);
  assert.match(art, /n === 9.*src="three-card\/shocked-cat\.png"/);
  assert.match(chat, /<fb-asset[^>]*src="three-card\/voice-tools\.png"[^>]*width:200%;height:100%;left:-100%;top:0[^>]*>\s*<view class="js-mic-slot"><view class="voice-icon"><view class="voice-capsule"/);
  assert.match(chat, /class="js-record [^>]+>\s*<view class="js-wave"/);
});

test('候场速发开关保留已有的文字草稿，未读标识优先于草稿', t => {
  const p = mock(t), s = p.data.social;
  p.socialOpen();
  p.socialInput({detail:{value:'稍等一下'}});
  p.socialClose();
  p.socialQuick();
  assert.equal(s.quick,true);
  p.socialQuick();
  assert.equal(s.quick,false);
  assert.equal(s.ready,true);
  assert.equal(s.draft,'稍等一下');
  const lobby = fs.readFileSync(path.join(source,'../room/lobby.wxml'),'utf8');
  assert.match(lobby,/social\.unread}}" class="chat-badge".*\s*<text wx:elif="{{social\.ready}}" class="chat-badge chat-saved">草稿/);
  assert.match(lobby,/social\.draft \? '续写' : '聊两句'/);
  assert.match(lobby,/social\.quick \? '收起' : '速发'/);
});
