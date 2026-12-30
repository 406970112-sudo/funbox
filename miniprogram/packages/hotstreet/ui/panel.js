'use strict'
const inkCrop=[[0.53,0.19,0.795],[0.391,0.303,0.735],[0.48,0.207,0.661],[0.425,0.271,0.69],[0.475,0.24,0.685],[0.397,0.268,0.65],[0.531,0.298,0.635],[0.453,0.255,0.69],[0.563,0.238,0.642],[0.44,0.245,0.695],[0.424,0.275,0.72],[0.407,0.215,0.667],[0.537,0.192,0.661],[0.434,0.232,0.695],[0.55,0.176,0.638],[0.458,0.306,0.72]];
const gold='#ffd584',ivory='#fff7dd',ink='#141624'
function path(c,pts){
 c.beginPath();c.moveTo(pts[0],pts[1])
 for(let j=2;j<pts.length;j+=2)c.lineTo(pts[j],pts[j+1])
 c.closePath()
}
function fill(c,pts,col){
 path(c,pts);c.fillStyle=col;c.fill()
}
function rect(c,x,y,w,h,col){
 c.fillStyle=col;c.fillRect(x,y,w,h)
}
function grad(c,y,h,a,b){
 const g=c.createLinearGradient(0,y,0,y+h);g.addColorStop(0,a);g.addColorStop(1,b);return g
}
function text(c,v,x,y,s,col,sw=0,flip=false,italic=false,width=400){
 c.save();c.translate(x,y)
 if(flip)c.scale(-1,1)
 if(italic)c.transform(1,0,-.14,1,0,0)
 c.font='900 '+s+'px "'+(italic?'Arial Black':'Kaiti SC')+'","STKaiti","PingFang SC",sans-serif'
 c.textAlign='center';c.textBaseline='middle'
 if(sw){c.strokeStyle=ink;c.lineWidth=sw;c.strokeText(String(v),0,0,width)}
 c.fillStyle=col;c.fillText(String(v),0,0,width)
 c.restore()
}
function mug(c,img,id,col){
 fill(c,[226,5,300,5,300,63,287,77,226,77],ink)
 fill(c,[228,7,298,7,298,62,285,75,228,75],gold)
 if(!img)return
 c.save()
 path(c,[230,9,296,9,296,61,284,73,230,73]);c.clip()
 const w=(img.width||1408)/4,h=(img.height||2112)/4,[px,py,k]=inkCrop[id],u=k*w
 const x=(id%4)*w+Math.min(w-u,Math.max(0,px*w-.5*u)),y=Math.floor(id/4)*h+Math.min(h-u,Math.max(0,py*h-.396*u))
 if(id%2){c.translate(526,0);c.scale(-1,1)}
 c.drawImage(img,x,y,u,u,230,9,66,66)
 c.restore()
 fill(c,[221,58,230,43,230,74,221,81],col)
}
function bars(c,h,p,i){
 const col=i?'#1a83a5':'#cf3929',light=i?'#8ef1ff':'#ff9b6e',hot=p.hp<=25,ready=p.power>=99.99
 c.save()
 if(i){c.translate(1280,0);c.scale(-1,1)}
 fill(c,[282,7,574,7,603,36,596,58,571,77,282,77],'rgba(13,15,26,.87)')
 fill(c,[299,9,361,9,351,33,299,33],col)
 text(c,h.mode==='local'?(i===h.side?'我方':'好友'):i?(h.mode==='practice'?'陪练':'CPU'):h.mode==='demo'?'CPU':'1P',327,22,18,ivory,0,i,true)
 text(c,h.names[p.id],399,20,26,ivory,0,i)
 if(ready||p.poise<25||hot)text(c,ready?'满气':p.poise<25?'危防':'危急',472,20,17,ready?gold:'#ff8665',0,i)
 if(h.relay&&h.relay.story){
   for(let j=0;j<3;j++){
     const x=514+j*21
     const on=j<h.relay.round
     fill(c,[x,11,x+9,20,x,29,x-9,20],on?j===h.relay.round-1?ivory:gold:'#76634d')
     if(!on)fill(c,[x,14,x+6,20,x,26,x-6,20],ink)
   }
 }else if(h.relay){
    const n=h.relay.index[i],roster=h.relay.teams[i]
    for(let j=0;j<3;j++){
      const x=514+j*21
      const shade=j<n?'#574046':j===n?gold:light
      fill(c,[x,11,x+9,20,x,29,x-9,20],shade)
      if(j>n)fill(c,[x,14,x+6,20,x,26,x-6,20],ink)
    }
    for(let j=n+1;j<3;j++){
      const x=230+(j-n-1)*116
      fill(c,[x,81,x+115,81,x+107,113,x-8,113],'rgba(20,17,28,.91)')
      fill(c,[x,81,x+30,81,x+22,113,x-8,113],col)
      text(c,j+1,x+11,98,19,ivory,0,i,true)
      text(c,h.names[roster[j]],x+68,98,19,ivory,0,i,false,68)
    }
 }else for(let j=0;j<2;j++){
  const x=533+j*23
  fill(c,[x,11,x+10,21,x,31,x-10,21],h.tally[i]>j?gold:'#a38c68')
  fill(c,[x,13,x+7,21,x,29,x-7,21],h.tally[i]>j?ivory:ink)
 }
 const hp=Math.max(0,Math.min(100,p.hp)),trail=h.damageBar
 if(trail)trail[i]=Math.max(hp,trail[i]-(h.dt||0)*27*(p.hitAge<.27?.07:1))
 fill(c,[295,34,611,34,599,58,295,58],gold)
 c.save();path(c,[296,36,609,36,597,56,296,56]);c.clip()
 rect(c,296,36,314,20,'#46252a')
 if(trail)rect(c,296,36,3.08*trail[i],20,'#cc3b30')
 rect(c,296,36,hp===0?0:hp===100?313:3.08*hp,20,grad(c,36,20,hot?'#ffbf7d':'#fff1b3',hot?'#fb3b21':'#ed9c26'))
 rect(c,296,36,313,3,'rgba(255,255,255,.64)')
 for(let j=1;j<10;j++)rect(c,296+j*30.8,50,1.5,6,'#73533e')
 c.restore()
 const charge=(h.colors[p.id]||[])[5]||light
 for(let j=0;j<2;j++){
  const start=j?496:301,w=j?84:188,v=Math.min(1,Math.max(0,(j?p.poise:p.power)/100))
  c.save();path(c,[start+5,62,start+w+5,62,start+w,72,start,72]);c.clip()
  rect(c,start,62,w+5,10,'#494658')
  rect(c,start,62,(w+5)*v,10,j?(v<.25?'#ff522c':'#d8e4f1'):(ready?gold:charge))
  for(let m=1;m<(j?3:4);m++){
   const x=start+w*m/(j?3:4);fill(c,[x+4,62,x+7,62,x+2,72,x-1,72],ink)
  }
  c.restore()
 }
 mug(c,h.roster||h.assets.roster,p.id,col)
 c.restore()
}
function popup(c,h,i){
 const n=h.numbers[i],r=h.response[i],multi=n&&n.v>=2&&n.l<1.2,rsp=r&&r.t<r.ttl
 const info=rsp?r.text:n&&n.l<.72?(n.counter?'破招':n.punish?'确反':n.name||''):i===0?h.hint:''
 if(!multi&&!info)return
 c.save()
 const x=(h.safe||0)+113,y=multi?149:128,col=i?'#93e8ff':gold
 c.translate(i?1280-x:x,y)
 if(multi){
  const k=1+.18*Math.max(0,1-n.l*8)
  c.scale(k,k);c.globalAlpha*=Math.min(1,(1.2-n.l)*5)
  fill(c,[-95,21,-47,-13,107,-21,73,4,88,3,56,17],i?'#125b79':'#b8301c')
  text(c,n.v,-23,0,79,col,8,false,true,98)
  text(c,'连击',52,2,25,ivory,5,false,true)
 }
 if(info)text(c,info,0,multi?49:0,23,rsp&&r.perfect?gold:ivory,5,false,true,195)
 c.restore()
}
function guide(c,h,d){
 const cue=d.route===4&&!d.result?h.choice:""
 const dir=d.side<0?'↖':'↗',prompt=d.short?'轻点':'按住'
 const help=d.result?d.message:cue==='kick'?'就是现在！按踢':cue==='punch'?'现在接'+h.hand:
 d.begin?d.route===4?(d.fist?'连打确认':d.hit?'接'+h.hand:d.kick?'准备接'+h.hand:'等下落再踢'):'对准落点':
 (d.coil?'先点 ↓ 再':'')+prompt+' '+dir+(d.route===4?'   下落时踢':'')
 const col=d.result===1?'#95ffd1':d.result===-1?'#ff9c79':gold
 fill(c,[420,462,869,462,858,500,409,500],'rgba(13,15,26,.89)')
 fill(c,[419,462,425,462,414,500,408,500],col)
 text(c,d.auto?'示范':['小跳','普通跳','冲刺小跳','冲刺大跳','跳入连打'][d.route],478,482,20,col,0,false,true,102)
 text(c,help,689,482,22,ivory,0,false,false,313)
 if(d.auto&&!d.result&&!d.begin){
  const x=124+h.safe,y=464,down=d.coil&&d.t<.47
  const a=down?Math.PI/2:d.side<0?-3*Math.PI/4:-Math.PI/4
  c.save()
  c.translate(x,y);c.rotate(a)
  fill(c,[9,-5,56,-5,56,-16,82,0,56,16,56,5,9,5],gold)
  c.restore()
 }
 if(cue){
  const k=cue==='kick'
  c.beginPath();c.arc((k?1211:1029)-h.safe,k?395:488,59+4*Math.sin(d.t*18),0,Math.PI*2)
  c.strokeStyle=gold;c.lineWidth=4;c.stroke()
 }
}
function call(c,h){
 const end=h.sim.over,t=end?h.winTime:.88-h.opening
 const title=!end&&h.mode==='local'&&h.opening>.88?'第 '+h.count+' 回合  ·  '+Math.ceil(h.opening):end?(end.doubleKO?'双倒':h.sim.time<=0?'时间到':'K.O.'):h.opening>.42?h.relay&&h.relay.story?'第 '+h.count+' 战':'第 '+h.count+' 回合':'开战'
 c.save()
 c.translate(640,248);c.rotate(-.06)
 const k=1+.32*Math.max(0,1-9*(end||t<.46?t:t-.46))
 c.scale(k,k)
 if(!end)c.globalAlpha*=Math.min(1,h.opening*10)
 fill(c,[-266,36,-163,-25,-201,-26,133,-35,288,-33,182,-17,245,-17,161,23,-156,37],'rgba(13,15,26,.82)')
 fill(c,[-220,43,-155,34,210,28,165,34],'#cf3929')
 text(c,title,0,0,end?106:73,gold,9,false,true,400)
 if(end&&t>.6)text(c,end.winner<0?'平局':h.names[h.sim.fighters[end.winner].id]+'  胜',0,78,31,ivory,6)
 c.restore()
}
function draw(c,h){
 if(!h||!h.sim)return
 c.save();c.lineJoin='round'
 for(let i=0;i<2;i++)bars(c,h,h.sim.fighters[i],i)
 fill(c,[587,5,693,5,677,64,640,83,603,64],gold)
 fill(c,[590,7,690,7,675,62,640,80,605,62],ink)
 const t=Math.max(0,Math.ceil(h.sim.time)),free=h.mode==='practice'
 text(c,free?'∞':('0'+t).slice(-2),640,36,free?54:50,!free&&t<=10?'#ff7854':ivory,0,false,true,75)
 for(let i=0;i<2;i++)popup(c,h,i)
 if(h.relay&&h.relay.story&&!h.sim.over){
   const mark=h.relay.got
   fill(c,[510,87,777,87,767,121,500,121],'rgba(14,11,22,.84)')
   fill(c,[507,120,769,120,765,122,508,122],mark?'#69f2c9':gold)
   text(c,(mark?'已命中':'招印')+'  ·  '+h.relay.goal,640,104,20,mark?'#8afcd6':gold,0,false,false,240)
 }
 if(h.lab)guide(c,h,h.lab)
 if(h.opening>0||h.sim.over)call(c,h)
 c.restore()
}
module.exports={draw}
