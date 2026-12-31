const {arcEllipse,surface,mask,clip}=require("../../utils/atelier-art/brush")
  const {sin,cos,PI,max,min,exp,abs,sqrt,pow,floor}=Math, turn=PI*2
  const clamp=v=>min(1,max(0,v)), lerp=(a,b,t)=>a+(b-a)*t
  const span=(a,b,t)=>clamp((t-a)/(b-a)), smooth=x=>x*x*(3-2*x)
  const fade=(a,b,t)=>smooth(span(a,b,t)), pulse=(a,b,d,t)=>fade(a,b,t)*fade(d,b,t)
  const ease=(a,b,t)=>1-(1-span(a,b,t))**3
  const rnd=k=>{const x=sin(8.1467*k+74.28)*71593.211;return x-floor(x)}
  const palettes={rivers:['sky','wishes','yacht','park'],feast:['boba','cheers','pot','lion'],dreams:['roses','koi','cat','crown']}
  const frames={},actors={}
  for(const [file,keys] of Object.entries(palettes))keys.forEach((id,i)=>{
    frames[id]=[file,(i%2)*512+3,Math.floor(i/2)*768+4,506,760]
  })
  Object.assign(actors,{
    sky:['voyage',563,617,691,575],yacht:['voyage',605,74,649,424],
    wishes:['voyage',38,1,546,598],park:['voyage',81,619,455,634],
    boba:['table',168,6,327,596],cheers:['table',715,22,490,591],
    pot:['table',1,657,622,585],lion:['table',625,619,629,620],
    crown:['treasures',16,0,607,592],cat:['treasures',646,0,593,604],
    roses:['treasures',1,620,625,634],koi:['treasures',626,617,628,637]
  })

  function files(kind,id){return ['gifts-'+frames[id][0],'gifts-'+actors[id][0]]}
  function create({c:ctx,cv,id:key,images,motion,mode,members=[]}){
    const pictures={[frames[key][0]]:images[0],[actors[key][0]]:images[1]}
    const plate=frames[key],prop=actors[key]
    if(!plate||!prop)return null
    const canvas=(width,height)=>surface(width,height)
    const W=390,H=cv.height*W/cv.width,dpr=cv.width/W
    const cutoff=H
    const fit=clamp((H-144)/452)
    // Reserve space for lids, handles and the jump above the lion's head.
    const figure=min(.76+.24*fit,H/(key==='pot'?405:key==='lion'?349:305))
    let t=0,base,failed=false
    const c=ctx
    function layer(x,y,angle,s,draw,sy=s){
      c.save();c.translate(x,y);if(angle)c.rotate(angle);c.scale(s,sy);draw();c.restore()
    }
    function alpha(op,fn){
      if(op<=.0001)return
      const a=c.globalAlpha;c.globalAlpha=a*clamp(op);fn();c.globalAlpha=a
    }
    function fill(color){c.fillStyle=color;c.fill()}
    function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
    function orb(x,y,r,color){if(r>.01){c.beginPath();c.arc(x,y,r,0,turn);fill(color)}}
    function oval(x,y,w,h,color,a=0){if(w>0&&h>0){c.beginPath();arcEllipse(c,x,y,w,h,a,0,turn);fill(color)}}
    function ring(x,y,w,h,color,lw=1){
      if(w<=0||h<=0)return
      c.beginPath();arcEllipse(c,x,y,w,h,0,0,turn);stroke(color,lw)
    }
    function grad(x,y,u,v,...colors){
      const g=c.createLinearGradient(x,y,u,v)
      colors.forEach((a,i)=>g.addColorStop(i/(colors.length-1),a));return g
    }
    function vertical(y,h,...colors){return grad(0,y,0,y+h,...colors)}
    function stroke(color,w=1){c.strokeStyle=color;c.lineWidth=w;c.stroke()}
    function path(p){c.beginPath();c.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1])}
    function line(p,col,w){path(p);stroke(col,w)}
    function shape(p,col){path(p);c.closePath();fill(col)}
    function glow(x,y,r,col,opacity=1){
      if(r<=0||opacity<=0)return
      const g=c.createRadialGradient(x,y,0,x,y,r)
      g.addColorStop(0,col);g.addColorStop(.36,col+'7a');g.addColorStop(1,col+'00')
      alpha(opacity,()=>rect(x-r,y-r,r*2,r*2,g))
    }
    function gleam(x,y,r,a=1,hue='#ffd078'){
      if(r<.4||a<=0)return
      alpha(a,()=>{
        glow(x,y,2.42*r,hue,.71)
        layer(x,y,.15,1,()=>{
          shape([0,-r,.079*r,-.08*r,.66*r,0,.08*r,.08*r,0,r,-.08*r,.08*r,-.66*r,0,-.08*r,-.08*r],'#fffceb')
          orb(0,0,r*.133,'#fff')
        })
      })
    }
    function dust(n,Y,h,hue='#ffce72',seed=75,speed=1){
      c.save();c.globalCompositeOperation='lighter'
      for(let i=0;i<n;i++){
        const z=.14+.86*rnd(i*7+seed),u=(rnd(i*12+seed)+.113*t*z*speed)%1
        const x=411*rnd(i+seed)-12+6.5*sin(t*1.2+i*.88),y=Y+h*(1-u)
        const a=pulse(.01,.42,.99,u)*(.62+.35*sin(i*71+t*3*z))
        if(i%7===0)gleam(x,y,z*3.9,a,hue)
        else alpha(a,()=>{orb(x,y,.2+.91*z,hue);if(i%3===0)glow(x,y,z*4.7,hue,.6)})
      }
      c.restore()
    }
    // 在图集原坐标中给关节定轴。切口落在服装接缝或鳍根，关节内侧保留少量搭接。
    // 只在本场景首次出场时分层。后续逐帧仅重组演员，不移动背景。
    const cast={}
    function puppet(id,sheet,L,T,W,H){
      if(!['koi','cat','lion','roses','cheers','boba','wishes','yacht','crown','pot','sky'].includes(id))return
      const source=pictures[sheet],pad=62
      if(!cast[id]){
        const plate=canvas(W,H),b=plate.getContext('2d')
        b.drawImage(source,L,T,W,H,0,0,W,H)
        const joints=[]
        function part(x,y,p,move,front=false){
          const part=canvas(W,H),a=part.getContext('2d')
          a.translate(-L,-T)
          const path=mask(p)
          clip(a,path);a.drawImage(source,L,T,W,H,L,T,W,H)
          b.save();b.translate(-L,-T);clip(b,path);b.clearRect(L,T,W,H);b.restore()
          joints.push({x,y,part,move,front})
        }
        if(id==='koi'){
          part(899,1014,'M626 978H842Q874 980 883 981Q928 987 934 1030V1254H626Z',()=>[.28*sin(8.1*t+.42)+.08*sin(16*t),-2,-7])
          part(1114,810,'M1148 766Q1063 783 1068 845L1052 917V987H1176V805Z',()=>[.19*cos(8.1*t),-3,-5],true)
        }
        if(id==='cat'){
          part(817,375,'M646 207H807L820 326L849 343L817 380L799 408L767 437H646Z',()=>[.35*sin(t*4.5),10,-3])
          part(1111,232,'M1120 188L1134 81H1239V309H1102Q1084 231 1120 188Z',()=>[.18*cos(t*4.9)-.16*pulse(.94,1.49,2.43,t),-7,6])
        }
        if(id==='lion'){
          part(899,928,'M625 619H1254V793L1100 801L1060 862Q1100 994 992 956Q912 1100 789 958L725 939L678 836H625Z',()=>[.111*sin(t*6.4),0,7+11*sin(t*10)],true)
        }
        if(id==='sky'){
          part(1027,645,'M1027 620H1171V688L1027 668Z',()=>[.149*sin(8*t),-1,0])
          part(863,684,'M863 654H969V714L866 704Z',()=>[.137*sin(8*t-.7),-1,0])
        }
        if(id==='roses'){
          part(281,1078,'M143 1180L221 1100L299 1066L257 1129L218 1225L177 1254L96 1217Z',()=>[.085*sin(4.2*t),3,-2],true)
          part(356,1080,'M329 1064L429 1110L485 1178L468 1254H372L349 1152Z',()=>[.088*sin(4.2*t-.9),-3,-3],true)
        }
        cast[id]={plate,joints,out:canvas(W+2*pad,H+2*pad)}
      }
      const {plate,joints,out}=cast[id],a=out.getContext('2d')
      a.setTransform(1,0,0,1,pad-L,pad-T);a.clearRect(L-pad,T-pad,out.width,out.height)
      const play=({part,x,y,move})=>{
        const [angle,dx,dy]=move()
        a.save();a.translate(x+dx,y+dy);a.rotate(angle);a.drawImage(part,L-x,T-y);a.restore()
      }
      for(const j of joints)if(!j.front)play(j)
      a.drawImage(plate,L,T)
      for(const j of joints)if(j.front)play(j)
      const ellipse=(x,y,w,h,col,rot=0)=>{
        a.fillStyle=col;a.beginPath();arcEllipse(a,x,y,w,h,rot,0,turn);a.fill()
      }
      if(id==='cat'){
        const blink=pulse(1.96,2.05,2.18,t)+pulse(3.11,3.21,3.35,t)
        for(const [x,y,w,h] of [[983,132,20,13],[1046,113,14,10]]){
          a.save();a.translate(x,y);a.rotate(-.27)
          ellipse(0,-h*1.18+h*blink,w*1.18,blink*h*1.25,'#f2dfcf')
          if(blink>.43){
            a.beginPath();a.moveTo(-w,0);a.quadraticCurveTo(0,blink*h*1.27,w,0)
            a.lineWidth=3;a.strokeStyle='#6a3828';a.stroke()
          }
          a.restore()
        }
      }
      if(id==='roses'){
        // 花萼依次张开，外瓣围绕花蕊向外翻。
        for(const [i,[x,y,r]] of [[227,765,72],[390,712,71],[469,846,71],[325,858,81]].entries()){
          const f=fade(.26+i*.23,1.73+i*.23,t)
          a.save();a.translate(x,y);a.rotate((1-f)*.24)
          const size=r*(.72+.32*f+.016*sin(i+2*t))
          a.beginPath();a.arc(0,0,size,0,turn);a.clip()
          a.drawImage(source,x-r,y-r,r*2,r*2,-size,-size,size*2,size*2)
          a.restore()
        }
      }
      if(id==='boba'){
        // 糖浆在内壁下滑，并在珍珠间汇合。外层杯壁、印花与杯盖保持不动。
        for(let j=0;j<3;j++){
          const x=[273,328,386][j],y=[275,235,285][j],d=(t*.34+j*.33)%1
          const tip=y+27+163*d,bend=21*sin(5*d+j*3)
          a.save();a.globalAlpha=.65*pulse(0,.49,1,d)
          a.beginPath();a.moveTo(x,y);a.bezierCurveTo(x+18,y+53,x-42,tip-40,x+bend,tip)
          a.lineCap='round';a.lineWidth=10;a.strokeStyle='#9c430d';a.stroke()
          ellipse(x+bend,tip,8,12,'#92300f');ellipse(x+bend+3,tip+4,2,4,'#ffd782')
          a.restore()
        }
      }
      if(id==='cheers'){
        // 泡沫在两次碰杯后越过杯沿，挂壁并缓慢滴落。
        for(const [x,y,start] of [[847,305,1.09],[759,260,2.91]]){
          const s=span(start,start+1.51,t),d=96*s*s,w=12*(1-s*.6)
          if(s<=0||s>=1)continue
          a.save();a.globalAlpha=fade(1,.77,s)
          const g=a.createLinearGradient(x-w,0,x+w,0)
          for(const [p,col] of [[0,'#ffc675'],[.34,'#fffce7'],[1,'#ffca81']])g.addColorStop(p,col)
          a.fillStyle=g;a.fillRect(x-w*.65,y-15,w*1.3,d+16)
          ellipse(x,y+d,w,w*1.43,g);ellipse(x-2,y+d+1,w*.31,w*.45,'#fffae9')
          a.restore()
        }
      }
      if(id==='pot'){
        // 汤内菜叶、莲藕和牛肉受热翻动，锁定锅沿。
        for(const [i,[x,y,r,h]] of [[427,950,63,36],[161,893,48,42],[488,816,50,38]].entries()){
          a.save();a.translate(x,y+5*sin(5*t+i*2));a.rotate(.1*cos(5*t+i))
          a.beginPath();arcEllipse(a,0,0,r,h,0,0,turn);a.clip()
          a.drawImage(source,x-r,y-h,r*2,h*2,-r,-h,2*r,2*h);a.restore()
        }
      }
      if(id==='wishes'){
        const X=312+11*sin(t*8)+5*sin(21*t),Y=476+17*cos(14*t)
        const g=a.createLinearGradient(315,563,X,Y)
        g.addColorStop(0,'#fffaaf');g.addColorStop(.55,'#ffffef');g.addColorStop(1,'#ffce4100')
        a.beginPath();a.moveTo(293,561);a.bezierCurveTo(285,537,X+22,Y+52,X,Y)
        a.bezierCurveTo(X+9,Y+45,345,533,327,561);a.closePath();a.fillStyle=g;a.fill()
      }
      if(id==='yacht'){
        const x=794,y=91
        a.beginPath();a.moveTo(x,y)
        for(let j=0;j<=26;j++){
          const s=j/26;a.lineTo(x-97*s,y+11*s*sin(8*s-7*t)+9*s)
        }
        for(let j=26;j>=0;j--){
          const s=j/26;a.lineTo(x-97*s,y+11*s*sin(8*s-7*t)+22-10*s)
        }
        a.fillStyle='#d4392b';a.fill()
      }
      if(['yacht','crown'].includes(id)){
        a.save()
        const x=L+W*(1.4-1.8*((t*.48)%1)),y=T+H/2
        const sheen=a.createLinearGradient(x-53,y,x+62,y+46)
        sheen.addColorStop(0,'#fff2c100');sheen.addColorStop(.5,'#fffbd197');sheen.addColorStop(1,'#fff2c100')
        a.globalCompositeOperation='source-atop';a.fillStyle=sheen;a.fillRect(L,T,W,H)
        a.restore()
      }
      return out
    }

    function actor(id,x,y,w,rot=0,opacity=1,dir=1,shadow=0){
      const [sheet,l,r,sw,sh]=actors[id]
      const h=w*sh/sw
      if(w<=0)return
      alpha(opacity,()=>layer(x,y,rot,dir,()=>{
        if(shadow){
          c.shadowColor='#1909238a';c.shadowOffsetY=shadow*dpr*.55;c.shadowBlur=dpr*shadow
        }
        const pose=w>=29&&puppet(id,sheet,l,r,sw,sh)
        if(pose)c.drawImage(pose,-w*.5-62*w/sw,-h*.5-62*w/sw,w*pose.width/sw,w*pose.height/sw)
        else c.drawImage(pictures[sheet],l,r,sw,sh,-w*.5,-h*.5,w,h)
      },1))
      return h
    }
    function ground(x,y,w,a){
      layer(x,y,0,1,()=>glow(0,0,w,'#13060e',a),.173)
    }
    function tint(x,y,r,col,opacity,w=.38){
      layer(x,y,0,1,()=>glow(0,0,r,col,opacity),w)
    }
    function bokeh(count,y,h,speed,col){
      for(let i=0;i<count;i++){
        const v=(rnd(i+32)+speed*t*(.5+rnd(i*7)))%1
        const x=442*rnd(i*33)-22+sin(i+t)*14,Y=y+(1-v)*h,r=3+10*rnd(i+4)
        alpha(.16*pulse(0,.41,1,v),()=>{orb(x,Y,r,col);ring(x,Y,r,r,col,.72);glow(x,Y,r*1.2,col,.46)})
      }
    }
    function ripples(x,y,w,z,color,a=1){
      for(let k=0;k<3;k++){
        const u=z-k*.12
        if(u<=0||u>=1)continue
        const s=w*(.16+.84*(1-(1-u)**1.4))
        alpha(a*pulse(0,.12,1,u),()=>{
          ring(x,y+1,s,s*.16,'#05274799',1.4)
          ring(x,y,s,s*.16,color,.82)
        })
      }
    }
    function mirror(x,y,w,h,col,seed,a){
      for(let i=0;i<73;i++){
        const u=rnd(i+seed)**1.65,z=rnd(i*9+seed)
        const X=x+(z-.5)*w*(1+u)+4*sin(u*22+t*4),Y=y+u*h
        alpha(a*(1-u)*(.58+.39*sin(i+t*5)),()=>oval(X,Y,.8+(1+5*u)*rnd(i+17),.31+.5*rnd(i*4+63),col))
      }
    }
    // 同一颗烟花的弹道从球面发射角直接计算，亮部拖影和余烬共享重力、阻力与深度。
    function fire(start,x,y,r,col,seed,n,life=1.77,from=cutoff*.69){
      const age=t-start
      if(age<-.58||age>life)return
      c.save();c.globalCompositeOperation='lighter'
      if(age<0){
        const v=(age+.58)/.58,X=x+(192-x)*.49*(1-v),Y=y+(from-y)*(1-v)**1.57
        const D=from-Y
        glow(X,Y,20,col,.69);orb(X,Y,1.5,'#fffae1')
        line([X,Y,X+(192-x)*.1,Y+67],vertical(Y,67,'#fffdd3',col+'00'),1.5)
        for(let i=0;i<28;i++){
          const a=rnd(i*14+seed)
          orb(X+sin(i)*2*a+(192-x)*.129*a,Y+a*min(70,D),.7*rnd(i+seed),col)
        }
        c.restore();return
      }
      const f=age/life,s=1-exp(-4.1*f),heat=1-f
      glow(x,y,(s+.16)*r,col,.37*heat)
      glow(x,y,59*heat,col,.62*heat)
      glow(x,y,r*.16*heat,'#fff1c3',heat*.9)
      if(k==='sky'){
        tint(x,from+12,r*.91,col,heat*.47)
        mirror(x,from,69,r*.89,col,seed,heat)
      }
      for(let i=0;i<n;i++){
        const z=(i+.5)*2/n-1,angle=2.399963*i+rnd(i+seed)*.08+seed
        const depth=1/(1-.19*z*s),rad=r*sqrt(1-z*z)*depth*(.76+.31*rnd(i*9+seed))
        const dx=cos(angle)*rad,dy=sin(angle)*rad,g=(31+31*rnd(i*14+seed))*life
        const X=u=>x+dx*(1-exp(-4.1*u))+15*u*u
        const Y=u=>y+dy*(1-exp(-4.1*u))+g*u*u
        const headX=X(f),headY=Y(f)
        const bright=(.86+.2*sin(i*13+t*24))*pow(heat,.74)*(.53+rnd(i*5+seed))
        if(bright<.04)continue
        const streak=.044+.211*rnd(i*21+seed),j=max(0,f-streak),u=max(0,f-streak*.27),w=.54+.73*rnd(i+seed)
        alpha(bright,()=>{
          line([X(j),Y(j),X(u),Y(u),headX,headY],col,w*.58)
          line([X(u),Y(u),headX,headY],'#fffad8',w*.55)
          if(i%3===0)glow(headX,headY,w*4.7,col,.77)
          orb(headX,headY,w,i%4?'#ffffe3':col)
          for(let q=0;q<4;q++){
            const d=max(0,f-rnd(i*77+q+seed)*streak)
            orb(X(d)+sin(i*q)*1.44,Y(d)+cos(i*q)*2,.24+bright*.53,q%3?col:'#fff3d1')
          }
        })
      }
      c.restore()
    }
    const k=key
    function harbor(){
      const horizon=cutoff*.715
      mirror(81,horizon+22,96,120,'#ffd388',18,.56)
      mirror(318,horizon,73,109,'#ffa5ba',23,.48)
      // 前后两艘帆船各有独立的航速、桅杆摆动与尾流。
      for(const [X,v,s,depth] of [[351,-9,37,.061],[46,16,84,.126]]){
        const x=X+v*t,y=horizon+cutoff*depth
        const width=s*figure,h=width*actors.sky[4]/actors.sky[3]
        mirror(x,y,width*.76,39,'#ffb46c',68,.47)
        actor('sky',x,y-h*.47+.8*sin(3*t),width,.033*sin(t*2+x),1,v>0?-1:1)
        for(let i=0;i<20;i++){
          const u=(t*.44+rnd(31*i))%1
          alpha(.66*(1-u),()=>oval(x-Math.sign(v)*(.44*width+u*54),y+u*4,2+5*u,.44,'#ffe5ca'))
        }
      }
      const sparks=(time,x,y,r,col,seed,count,duration)=>fire(time,x*W,cutoff*y,figure*r,col,seed,count,duration,horizon)
      sparks(.42,.27,.251,83,'#ff658d',80,165,2.31)
      sparks(.81,.651,.321,124,'#ffae43',14,256,2.33)
      sparks(1.28,.26,.462,62,'#43d6ff',6,139,1.86)
      sparks(1.72,.802,.171,41,'#e083ff',31,87,1.48)
      sparks(2.17,.396,.269,105,'#ff6744',5,230,2.14)
      sparks(2.661,.727,.427,78,'#8da8ff',77,145,1.83)
      sparks(3.13,.243,.349,83,'#ff64aa',33,119,1.6)
      sparks(3.45,.563,.271,132,'#ffc56a',9,237,1.98)
      dust(26,41,H*.6,'#bdcbff')
    }

    function lanterns(){
      const Y=cutoff*.723
      mirror(194,Y,46,91,'#ffcb7c',88,.83)
      for(let j=0;j<3;j++)mirror(63+j*133,Y+17,54,102,'#ff942c',93+j,.42)
      for(let i=0;i<133;i++){
        const q=rnd(166+i),s=1+q*q*3.9,x=rnd(262+i)*402-4+sin(i+t*.51)*7
        const z=(rnd(i+43)+t*(.021+q*q*.035))%1
        const y=Y*(1-z)
        alpha(pulse(.018,.32,1,z)*.93,()=>{
          glow(x,y,4.4*s,'#ff8613',.53+.09*sin(i+t*8))
          if(s>2.4)actor('wishes',x,y,s*1.7,.15*sin(t+i))
          else {oval(x,y,s*.67,s,'#ffad49');orb(x,y+s*.44,s*.42,'#fffddd')}
        })
      }
      function lamp(x,y,w,angle,name){
        const h=w*actors.wishes[4]/actors.wishes[3]
        const a=clamp((cutoff-y)/61)*clamp((y+88)/125)
        alpha(a,()=>{
          glow(x,y+h*.22,w*1.39,'#fe711a',.48+.07*sin(9*t+x))
          actor('wishes',x,y,w,angle)
          layer(x,y,angle,w/100,()=>{
            if(name){
              const letters=Array.from(name).slice(0,4)
              const font=letters.length>2?14:21
              c.font='bold '+font+'px "Songti SC",serif'
              c.textAlign='center';c.textBaseline='middle'
              c.fillStyle='#842711'
              letters.forEach((ch,i)=>c.fillText(ch,0,(i-(letters.length-1)*.5)*(font+2)-4))
            }
            c.globalCompositeOperation='lighter'
            glow(0,h/w*34,26+4*sin(t*14),'#ff990f',.46)
          })
        })
      }
      const coords=members.length===3?[[.49,.476,117],[.158,.299,61],[.832,.361,67]]:[[.418,.478,110],[.147,.284,51],[.789,.375,72],[.681,.18,41]]
      coords.forEach(([x,y,s],i)=>{
        const z=t-2.12,dy=(s*.267+26)*z-111*(1-ease(i*.11,1.22+i*.15,t))
        lamp(W*x+6*sin(t*1.08+i)-z*6,cutoff*y-dy,s*figure*(1-.045*z),.065*sin(t*1.69+i*2),members[i]?.name)
      })
      for(let j=0;j<21;j++){
        const z=rnd(j*5),x=389*rnd(j*13+9)+t*(z+.36)*4,y=Y+(z*.181+.032)*cutoff
        const s=2+z*6
        glow(x,y,s*3.85,'#ff692b',.52);oval(x,y,s*1.31,s*.29,'#f09752')
        for(let i=-2;i<=2;i++)oval(x+i*s*.36,y-s*.36,s*.34,s*.6,i%2?'#ffbe62':'#ff8636',i*.33)
        orb(x,y-s*.64,s*.28,'#fffeda')
        tint(x,y+4,s*1.76,'#ffe57e',.66,.18)
      }
      lamp(-46+t*17,cutoff*(1.15-.189*t),157,-.16)
      lamp(429-t*8,cutoff*(1.23-.161*t),167,.21)
      dust(32,0,cutoff,'#ffc576')
    }

    function sail(){
      const Y=cutoff*.513
      // 太阳耀斑随水平面上的视角改变，近景浪头与远处水纹采用不同传播速度。
      mirror(196,Y,64,201,'#ffe582',87,.56)
      const shine=clamp(.5+.34*sin(t*3.15)+.08*cos(t*8))
      c.save();c.globalCompositeOperation='lighter'
      glow(194,Y-23,89,'#ff963c',.33*shine)
      for(let i=0;i<5;i++){
        const x=192+(34+i*22)*sin(t*.41)
        glow(x,Y+22+i*22,5+13*rnd(i+9),'#ffc985',.166*shine)
      }
      c.restore()
      for(let j=0;j<11;j++){
        const u=(rnd(j*8+1)+.08*t)%1,x=411*u-9,y=Y*(.37+.42*rnd(j+27))
        const wing=sin(t*(3.9+rnd(j))+j)*3.6
        layer(x,y,.17*sin(t+j),.42+rnd(j*3)*.54,()=>{
          c.beginPath();c.moveTo(-9,wing);c.quadraticCurveTo(-4,-2,0,2);c.quadraticCurveTo(4,-2,9,wing);stroke('#542f38',1.1)
        })
      }
      const x=132+t*32-274*(1-ease(0,1.29,t))+318*span(3.32,4.66,t)**2
      const y=Y+.158*cutoff+3*sin(t*3.52)
      const w=(230+24*t)*figure
      const h=w*actors.yacht[4]/actors.yacht[3],angle=-.053+.017*sin(t*3.5)
      ground(x,y,w*.53,.52)
      mirror(x,y+3,.83*w,51,'#eed9cc',67,.6)
      for(let i=0;i<169;i++){
        const u=(rnd(i*32+1)+.69*t)%1
        const X=x-w*.396-u*w*.936,Y=y+w*.026+u*(rnd(31+i)*27-7)
        alpha((1-u)*.67,()=>oval(X,Y,1+rnd(i*3)*14,.56+rnd(i*14),i%3?'#ffefdb':'#bde7ed'))
      }
      actor('yacht',x,y-h*.47,w,angle)
      for(let j=0;j<196;j++){
        const u=(t*1.46+rnd(j+134))%1
        const depth=rnd(5*j+23)
        const X=x+w*(.268-.77*u)+sin(j)*9,Y=y-7+depth*12-60*depth*u*(1-u)
        alpha((1-u)*.87,()=>{
          orb(X,Y,.33+depth*1.75,'#f8fbff')
          oval(X-w*.23,Y+7,2+rnd(j)*11,.43+rnd(j+45),'#f3ffff')
        })
      }
      for(let j=0;j<120;j++){
        const z=rnd(312+j)**2
        const x=((rnd(j+44)*512+500-t*(11+z*39))%480)-40
        const y=Y+z*cutoff*.4
        alpha((.47+.36*sin(j*3+t*3))*.62,()=>oval(x,y,1+z*rnd(j*4)*7,1.08*z+.33,'#fff7b7'))
      }
      gleam(x-w*.12,y-h*.596,9,pulse(.9,1.33,1.74,t))
      gleam(x+w*.22,y-h*.35,11,pulse(2.4,2.8,3.24,t))
    }

    // 摩天轮采用透视投影，支撑桁架、车厢和灯点分层绘制；吊舱在重力下保持直立。
    function park(){
      const x=196,y=cutoff*.365,R=min(119,cutoff*.193)
      fire(.57,323,y-69,56,'#ff875e',153,93,1.83)
      fire(1.55,61,y-52,56,'#ff86c3',131,94,1.82)
      fire(2.94,317,y-51,59,'#fdd36a',166,91,1.91)
      const s=39+t*5.6
      actor('park',72+16*sin(t*.74),cutoff*.272-t*18,s,.063*sin(t*1.6))
      actor('park',330-t*4,cutoff*.21-t*9,28,.051*sin(t*1.85+1))
      const phase=t*.196+.33,perspective=.212+.056*sin(t*.7)
      const P=(a,r,depth=0)=>{
        const X=cos(a)*r,Y=sin(a)*r
        const z=X*sin(perspective)+depth*R,mag=1/(1-z/612)
        return [x+(X*cos(perspective)+depth*R*.51)*mag,y+Y*mag,mag]
      }
      for(let i=-1;i<=1;i+=2){
        const X=x+i*R*.55,Y=cutoff*.718
        line([x,y,X,Y],'#471435',9);line([x,y,X,Y],'#cf733d',6);line([x,y,X,Y],'#ffdc86',1.7)
        line([x,y,X+i*18,Y],'#e49e5f',2)
        for(let j=0;j<16;j++){
          const a=j/16
          line([lerp(x,X,a),lerp(y,Y,a),lerp(x,X+i*18,a+.036),lerp(y,Y,a+.036)],'#fcb865',1.12)
        }
      }
      const foot=cutoff*.712
      ground(x,foot+13,95,.64)
      for(let i=0;i<3;i++){
        const h0=foot+i*4,w=R*(.686+i*.042)
        rect(x-w,h0,w*2,5,vertical(h0,5,'#ffe486','#b04919','#62152d'))
      }
      for(let i=0;i<5;i++)mirror(x+(i-2)*31,foot+16,36,53,'#fca441',55+i,.41)
      for(let i=-9;i<=9;i++){
        const X=x+i*R*.076
        glow(X,foot+5,8,'#ffa529',.54+.19*cos(5*t+i));orb(X,foot+5,1.1,'#fffec4')
      }
      for(let i=0;i<24;i++){
        const a=i*turn/24+phase,b=a+turn/24,edge=(A,r,d)=>P(A,R*r,d).slice(0,2)
        line([x,y,...edge(a,1,0)],'#813650',1.86)
        line([x,y,...edge(a,1,0)],'#fcd8ab',.65)
        line([...edge(a,.35,0),...edge(b,.78,0)],'#ffd09c',.78)
        line([...edge(a,.93,0),...edge((a+b)*.5,1,0),...edge(b,.93,0)],'#ff9f5b',1.1)
        for(let j=3;j<10;j++){
          const pos=edge(a,j*.093,0)
          orb(...pos,.84,(floor(t*8)+j+i)%4?'#fff4be':'#ff9a6c')
        }
      }
      for(const ratio of [.28,.78,.926,1]){
        const points=[]
        for(let i=0;i<=120;i++)points.push(...P(i*turn/120,R*ratio).slice(0,2))
        line(points,'#ad492e',4.2);line(points,'#ffc683',1.45)
        for(let j=0;j<99;j++){
          const a=j*turn/99+phase,[X,Y,z]=P(a,R*ratio)
          if((floor(t*12)+j)%5===0)glow(X,Y,8*z,'#ffc54b',.85)
          orb(X,Y,.86*z,'#fffddd')
        }
      }
      for(let j=0;j<16;j++){
        const a=phase+j*turn/16,[X,Y,z]=P(a,R)
        layer(X,Y,.029*sin(t*4+j),z*R/126,()=>{
          const col=['#e9343a','#2859a2','#d25b81','#1d7e8e'][j%4]
          line([-9,9,0,-1,9,9],'#e38c56',1.24)
          orb(0,0,2.7,'#ffda75')
          oval(0,12,12,10,'#8c393a')
          oval(0,11,11,9,vertical(3,17,'#fecc78',col,'#582036'))
          rect(-9,7,18,8,'#ffe6b4')
          for(let n=-1;n<=1;n++)rect(n*4.5-.5,7,1,8,col)
          shape([-12,7,-7,2,7,2,12,7],col)
          line([-11,7,11,7],'#ffeab7',1.59)
          line([-10,16,10,16],'#ffc366',1.17)
          glow(0,10,12,'#ffb845',.42)
        })
      }
      orb(x,y,21,'#a33037');ring(x,y,20,20,'#ffd16e',2)
      const star=[]
      for(let j=0;j<10;j++){
        const a=phase+j*PI/5,r=j%2?7:15
        star.push(x+r*cos(a),y+r*sin(a))
      }
      shape(star,'#ffe89c');glow(x,y,25,'#ffae4f',.72)
      confetti(55,.4,1)
    }
    function confetti(n,begin,strength){
      for(let i=0;i<n;i++){
        const z=rnd(i*9+27),u=span(begin-.8,begin+4,t)+(rnd(i*7+97)*1.25-.72)
        if(u<0||u>1)continue
        const x=rnd(i+59)*400+16*sin(t*2+i),y=cutoff*(u*.86+u*u*.24)
        const s=(.22+z)*strength
        layer(x,y,i+t*(2+z),s,()=>rect(-1.34,-3,2.68,6,['#ffe8ac','#f38d49','#fff9cc','#dd333b'][i%4]),s*(.08+abs(cos(t*5+i))))
      }
    }
    // 空气中的花瓣各有独立深度、重心、自转轴及横向风速。
    function petals(count,speed,rose=false,fromTop=true) {
      for(let i=0;i<count;i++){
        const depth=.18+.83*rnd(i*39+11)
        const age=(rnd(i*3+55)+t*speed*(.72+depth))%1
        const size=(2+8*depth*depth)*(rose?1.15:.77)
        const theta=i+.75*sin(t*2+i)
        const x=rnd(401+i*7)*442-18+18*depth*sin(i+t*1.43)+sin(theta)*11
        const y=fromTop?age*(cutoff+59)-28:cutoff*.78+sin(age*turn)*69
        const face=cos(t*(1.63+depth*2)+i)
        alpha((.38+.55*depth)*pulse(0,.27,1,age),()=>layer(x,y,theta+t*.67,size,()=>{
          c.beginPath()
          c.moveTo(-1,0);c.bezierCurveTo(-.5,-.78,.88,-.98,1,-.27)
          c.bezierCurveTo(.69,.08,1,.83,.46,.91);c.quadraticCurveTo(-.42,.65,-1,0)
          fill(rose?vertical(-1,2,'#ffd5bd','#fd6074','#b41335'):vertical(-1,2,'#fff8db','#ffb9a4','#e35b62'))
          c.beginPath();c.moveTo(-1,0);c.quadraticCurveTo(.24,-.31,.81,.05);stroke('#ffffff8b',.071)
        },size*face))
      }
    }
    function tea(){
      const y=cutoff*.772
      petals(32,.135)
      // 珍珠滚入视野后在桌上弹起，碰撞后的每一跳逐步损失能量。
      for(let i=0;i<15;i++){
        const age=t-.18-1.56*rnd(i*6+18)
        if(age<0)continue
        const R=4.5+rnd(i*7+89)*3.7
        let v=age,period=.76,h=173
        while(v>period&&h>1){v-=period;period*=.58;h*=.33}
        const b=h<1?0:h*4*v/period*(1-v/period)
        const a=rnd(i*13+113)*81+9
        const x=195+(i%2?1:-1)*(a+87*ease(0,2.76,age)),Y=y+rnd(i*17+11)*36
        ground(x,Y,R*1.95,.61)
        orb(x,Y-R-b,R,'#2d140e')
        glow(x-R*.3,Y-R*1.4-b,R*.9,'#b3693e',.82)
        orb(x-R*.4,Y-R*1.44-b,R*.17,'#fff9c3')
      }
      for(const [i,X,w,entry] of [[0,82,94,0],[1,305,98,.26],[2,195,136,.57]]){
        const u=t-entry
        if(u<=0)continue
        const width=w*figure,h=width*actors.boba[4]/actors.boba[3],f=ease(0,.75,u)
        const x=i===2?X:X+(i===0?-1:1)*(1-f)*133
        const foot=y+(i===2?19:-19)
        ground(x,foot,width*.57,.68*f)
        const drop=i===2?(.5-u):0
        const Y=foot-h*.5-(i===2?max(0,drop)*174+8*Math.abs(sin(14*max(0,-drop)))*exp(-5*max(0,-drop)):0)
        actor('boba',x,Y,width,.057*(1-f)*(i===0?1:-1),fade(0,.45,u),1,7)
        // 伴随冷凝水的光点，沿着塑料杯壁的倾角滑落。
        for(let j=0;j<11;j++){
          const age=(rnd(j*14+i*84)+u*.15)%1
          const xx=x+(rnd(j*7+i*21)-.5)*width*.55
          const yy=Y+(.05+age*.31)*h
          alpha(pulse(0,.33,1,age),()=>{oval(xx,yy,1.1,1.6,'#fffbe578');orb(xx-.36,yy-.78,.52,'#fff')})
        }
        gleam(x-width*.34,Y-h*.266,9,pulse(.39,.96,1.42,u))
      }
      petals(10,.21)
      dust(12,36,cutoff*.75,'#fff1cb')
    }
    function cheers(){
      const level=cutoff*.715
      bokeh(18,91,cutoff*.69,.083,'#ffca71')
      const hits=[1.12,2.95]
      const bump=hits.reduce((v,s)=>v+pulse(s-.446,s,s+.559,t),0)
      for(const d of [-1,1]){
        const first=1-ease(0,.94,t),exit=fade(3.86,4.54,t)
        const w=165*figure,h=w*actors.cheers[4]/actors.cheers[3]
        const x=195+d*(w*(.625+.8*first)-.119*w*bump)
        const y=level-h*.5+30-47*bump+69*first-11*sin(t*2+d*.3)*(1-bump)+exit*36
        const a=-d*(.017+.192*bump)+d*.083*first
        ground(x,level+27,w*.58,.49)
        actor('cheers',x,y,w,a,1,d,9)
        layer(x,y,a,d,()=>{
          for(let j=0;j<25;j++){
            const u=(rnd(j*7+24)+t*(.44+.23*rnd(j*12)))%1
            const X=-w*.085+(rnd(j+73)-.5)*w*.44,Y=h*(.293-.52*u),s=.48+1.13*rnd(j+72)
            alpha(.76*pulse(0,.45,1,u),()=>{ring(X,Y,s,s,'#fff7be',.55);orb(X-s*.28,Y-s*.34,.3,'#fffff0')})
          }
        },1)
      }
      for(const hit of hits){
        const age=t-hit
        if(age<0||age>1.57)continue
        const y=level-168*figure
        glow(195,y,48*exp(-3*age),'#ffdb8c',exp(-4*age))
        for(let j=0;j<56;j++){
          const v=age*(.87+.53*rnd(j+1)),vx=(rnd(j+32)-.5)*346,vy=97+217*rnd(9*j+12)
          const X=195+vx*v,Y=y-vy*v+278*v*v
          const r=.69+2.44*rnd(j*17+1)
          alpha(clamp(1.25-v),()=>{
            oval(X,Y,r,r*(1+.31*abs(vy-v*530)/160),j%3?'#fff3bf':'#ffb844',Math.atan2(-vx,vy-556*v))
            orb(X-r*.21,Y-r*.3,r*.39,'#fff9ed')
          })
        }
      }
      dust(31,72,cutoff*.73,'#fddd8c')
    }
    function steam(x,y,s,i){
      const u=(t*.52+rnd(i*15+118))%1
      c.save();c.globalCompositeOperation='screen'
      for(let j=0;j<11;j++){
        const f=j/10,g=u-f*.14
        if(g<0)continue
        const X=x+s*(sin(i+g*5)*18*g+g*27),Y=y-g*166*s
        glow(X,Y,s*(8+48*g),'#ffe7c4',.038*pulse(0,.31,1,g))
      }
      c.restore()
    }
    function pot(){
      const w=316*figure,h=w*actors.pot[4]/actors.pot[3]
      const baseY=cutoff*.815,y=baseY-h*.51
      ground(195,baseY,w*.63,.77)
      glow(195,y-h*.15,w*.72,'#ff441c',.19+.055*cos(t*6))
      actor('pot',195,y,w,0,1,1,9)
      for(let i=0;i<2;i++)for(let j=0;j<28;j++){
        const u=(t*(.64+.4*rnd(j*9))+rnd(17+j)+i*.33)%1
        const z=rnd(j*14+i*7)
        const X=195+(i?-1:1)*w*(.15+.214*z)
        const Y=y+h*(-.128+.255*(rnd(i+j)-.5))-sin(u*PI)*5
        const s=2.25*u+1
        alpha(.79*pulse(0,.63,1,u),()=>{
          ring(X,Y,s,s*.78,'#ffe28a',.63)
          orb(X-s*.32,Y-s*.42,.69,'#ffffe0')
        })
      }
      for(let i=0;i<6;i++){
        const X=195+(i-2.5)*w*.073
        glow(X,baseY-.111*h,18,'#ff5e02',.16+.12*sin(i+t*9))
      }
      for(let i=0;i<27;i++)steam(195+(rnd(i*4)-.5)*35,y-h*.448,.82+.47*rnd(i),i)
      for(let i=0;i<24;i++)steam(195+(i%2?-1:1)*(46+rnd(i*7)*51),y-h*.11,.51+rnd(i*4)*.42,i+41)
      // 筷子合拢后提起一片肥牛，汤滴按重力返回锅中。
      const u=fade(.28,1.08,t)-fade(2.82,3.64,t)
      const X=195+w*(.28-.055*u),Y=y-h*.092-min(115,cutoff*.29)*u
      const e=fade(.09,.34,t)*fade(4.13,3.66,t)
      const pivot=390+(1-e)*180
      alpha(e,()=>{
        const beef=15*figure
        layer(X,Y,.14*sin(4*t),beef,()=>{
          c.beginPath();c.moveTo(-.8,-.28);c.bezierCurveTo(-1,.73,-.5,1.7,.35,2.15)
          c.lineTo(1,1.54);c.bezierCurveTo(-.09,.65,.92,.18,.7,-.28);c.closePath()
          fill(grad(-1,0,1,0,'#782413','#e67a4d','#ffac69','#92411a'))
          for(let n=0;n<4;n++){
            c.beginPath();c.moveTo(-.67+n*.35,-.21);c.bezierCurveTo(.5,0,-1+n*.26,.9,.37+n*.19,1.97-.14*n);stroke('#ffd0a380',.069)
          }
        })
        for(const d of [-1,1]){
          const x=X+d*(3+(1-u)*4),y=Y-2*d,x2=pivot+56+d*17,y2=Y-249+d*14
          line([x,y,x2,y2],'#4c1a11',6);line([x-1,y,x2-1,y2],'#ffc46a',1.13)
          line([lerp(x,x2,.6),lerp(y,y2,.6),lerp(x,x2,.631),lerp(y,y2,.631)],'#ffdd8b',6)
        }
      })
      if(t>1&&t<3.52)for(let i=0;i<2;i++){
        const a=((t-1)*1.1+i*.54)%1
        orb(X+6+i*2,Y+29+min(115*u,78)*a*a,1.5,'#fd922c')
      }
      dust(36,61,cutoff*.63,'#ff9d44')
    }

    // 瑞狮在两次腾跃之间抖落一幅短联，卷轴上下两根杆独立展开。
    function dance(){
      const floorY=cutoff*.736
      const u=span(.18,1.06,t),p=span(2.61,3.39,t),up=sin(PI*u)+sin(PI*p)
      const approach=ease(0,.75,t)
      const x=195-235*(1-approach)+16*up*cos(t*5)
      const w=204*figure*(.75+.25*approach)
      const h=w*actors.lion[4]/actors.lion[3]
      const y=floorY-h*.495-up*min(99,max(0,floorY-h-12))+sin(t*7)*2
      ground(x,floorY,w*(.41+.11*up),.86-.49*up)
      fire(.71,65,cutoff*.342,59,'#ffb958',39,87,1.75)
      fire(2.86,307,cutoff*.31,73,'#ffad31',11,94,1.55)
      actor('lion',x,y,w,.047*sin(t*6)+.124*up*sin(t*4),1,1,6)
      const lift=ease(.91,1.5,t)-fade(2.47,2.81,t)+ease(3.26,3.76,t)
      if(lift>.02){
        const yy=y+h*.087,paper=49*lift
        rect(x-66,yy,132,paper,grad(x-66,0,x+66,0,'#8c1316','#d22916','#f14520','#b62216','#8a0e0c'))
        for(const d of [-1,1])rect(x+d*61,yy,1,paper,'#ffc866')
        for(const y0 of [yy,yy+paper]){
          rect(x-72,y0-2,144,6,vertical(y0-2,6,'#9a4316','#ffe08e','#aa561c'))
          for(const d of [-1,1])orb(x+72*d,y0+1,3,'#fff1bc')
        }
        alpha(fade(.7,1,lift),()=>{
          c.fillStyle='#fff4b5';c.textAlign='center';c.textBaseline='middle';c.font='bold 21px "Songti SC",serif'
          c.fillText('福 气 满 桌',x,yy+paper*.52+1)
        })
      }
      confetti(28,.16,.94)
      gleam(x-w*.088,y-h*.299,8,pulse(1.1,1.65,2.04,t))
      dust(17,75,cutoff*.84,'#ffb64f')
    }
    function bouquet(){
      const w=255*figure
      petals(24,.131,true)
      const y=cutoff*.483+174*(1-ease(0,1.02,t))-5*sin(t*1.61)
      const x=194+4*sin(t*1.4)
      glow(211,y-66,177,'#ff6e6a',.19)
      actor('roses',x,y,w,.047*sin(t*1.31),fade(0,.63,t),1,14)
      // 花瓣在前景滚转围成心形，随后随风散开。
      for(let i=0;i<86;i++){
        const a=i*turn/86+.124*sin(t*1.56),X=16*sin(a)**3,Y=-(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a))
        const d=rnd(i*23+42)
        const u=fade(.54+d*.6,1.69+d*.39,t)-fade(2.84,3.54+d,t)
        const xx=lerp(195+(i%2?1:-1)*(165+33*sin(i+t*2)),195+X*10*figure,u)
        const yy=lerp(rnd(i+8)*cutoff,cutoff*.413+Y*10.6*figure,u)
        if(i%7===0)gleam(xx,yy,3+3*d,u)
        else alpha(u*.86,()=>layer(xx,yy,t*3+i,.59+d,()=>oval(0,0,2.3,3.1,i%3?'#ffbec1':'#ffe5b8'),.59+.48*sin(t*4+i)))
      }
      gleam(x-2,y+w*.194,7,pulse(1.36,2.38,3.43,t))
      bokeh(24,37,cutoff,.092,'#ffb79b')
      petals(6,.157,true)
    }
    function koi(){
      const water=cutoff*.709
      mirror(195,cutoff*.575,62,157,'#fff18d',33,.73)
      function jump(dir,launch,duration,side,w,high){
        const age=(t-launch)/duration
        if(age<0||age>1.35)return
        const a=clamp(age)
        // 双鱼沿不同纵深的弧线越过水面。水滴继承起跳方向，溅落后形成同心涟漪。
        const distance=side*2,dx=distance/duration,dy=high*(8*a-4)/duration
        const x=195+dir*side*(2*a-1)
        const y=water+110-high*4*a*(1-a)
        const theta=Math.atan2(dy,dx)*.63+.68
        const width=w*figure
        const ringX=195+dir*side*(a<.5?-.76:.76)
        const rp=a<.5?age:age-.807
        ripples(ringX,water,87,rp*1.95,'#e4ffff',.89)
        if(a<1){
          ripples(195-dir*side*.76,water,110,age*1.32,'#faffff',.49)
          // 甩离尾鳍的细小水珠沿切线飞出，落水时产生短暂的碎光。
          for(let j=0;j<39;j++){
            const z=rnd(j*51+w),b=.188+z*.25
            const dt=(a-b)*duration
            if(dt<0||dt>1.08)continue
            const X=195+dir*(side*(2*b-1)-24+rnd(j*9)*32+dt*(dx+(rnd(j*7+w)-.5)*138))
            const Y=water+143-high*4*b*(1-b)+dt*((8*b-4)*high/duration+31+24*rnd(j*2))+248*dt*dt
            if(Y>water)continue
            const R=.45+rnd(j*7+12)*1.45
            alpha(.9*pulse(0,.164,1.08,dt),()=>{
              oval(X,Y,R,R*1.41,'#9dcfcd',-.27)
              orb(X-R*.3,Y-R*.43,R*.72,'#fff')
            })
          }
          c.save()
          c.beginPath();c.rect(0,0,W,water);c.clip()
          actor('koi',x,y,width,dir*theta,1,dir,4.8)
          const xx=x+dir*width*.27*cos(theta)+dir*width*.24*sin(theta)
          const yy=y+width*.27*sin(theta)-width*.24*cos(theta)
          gleam(xx,yy,7,pulse(.24,.43,.72,a))
          c.restore()
        }
        for(let j=0;j<109;j++){
          const q=rnd(j*8+j%2+909),depth=rnd(j*14+45)
          const v=rp-.05*q
          if(v<=0||v>.52)continue
          const vx=(depth-.5)*451
          const X=ringX+v*vx,Y=water-884*q*v+1560*v*v
          if(Y>water+14)continue
          const radius=.87+q*1.79
          alpha(.84*(1-v/.55),()=>{
            oval(X,Y,radius,radius*1.7,'#b5fffb',Math.atan2(-vx,-884*q+3120*v))
            orb(X-radius*.4,Y-radius,radius*.58,'#fff')
          })
        }
      }
      jump(1,.26,2.91,127,154,cutoff*.484)
      jump(-1,.54,2.81,158,116,cutoff*.357)
      jump(1,3.08,1.45,108,114,cutoff*.392)
      petals(24,.14)
      dust(14,83,cutoff*.66,'#ffffb5')
    }
    function cat(){
      for(let j=0;j<17;j++){
        const age=(t*.44+rnd(j*13+31))%1
        const x=479-616*age,y=76+rnd(j*31+144)*cutoff*.82-.59*x
        line([x,y,x+83,y-49],grad(x,y,x+83,y-49,'#ddf8ff','#90c7ff00'),1.4)
        gleam(x,y,4,.72,'#c9d7ff')
      }
      const v=1-ease(0,1.41,t),away=fade(3.5,4.86,t)
      const x=166+13*sin(2.1*t)-283*v+355*away,y=cutoff*.482+13*cos(2*t)+181*v-298*away
      const w=223*figure
      const rot=sin(t*1.9)*.066-.04
      const px=x+w*(.425*cos(rot)+.268*sin(rot)),py=y+w*(.425*sin(rot)-.268*cos(rot))
      for(let j=0;j<45;j++){
        const z=(rnd(j+128)+t*.59)%1
        const X=x-w*.31-z*193+9*sin(j+t*5),Y=y+w*.29+105*z+z*26*sin(j+t*3)
        const color=j%3?'#abdafe':'#eea4ff'
        if(j%7===0)gleam(X,Y,3.6,(1-z)*.79,color)
        else glow(X,Y,4.1*sqrt(1-z),color,.76)
      }
      const pickup=fade(.33,1.67,t)
      const paw=.18*cos(t*4.9)-.16*pulse(.94,1.49,2.43,t)
      const starX=lerp(353,px+11+paw*w*.18,pickup)+3*sin(t*4.12)
      const starY=lerp(73,py-18+paw*w*.117,pickup)+4*sin(t*3)
      const sparks=fade(1.33,1.91,t)
      glow(x,y,175,'#82baff',.34)
      actor('cat',x,y,w,rot,1,1,12)
      const r=20+5*sparks+2*cos(t*5.12)
      glow(starX,starY,69,'#ffce69',.68+.23*sin(t*4))
      for(let i=0;i<10;i++){
        const point=j=>[starX+cos(j*PI/5+t*.4)*(j%2?r*.51:r),starY+sin(j*PI/5+t*.4)*(j%2?r*.51:r)]
        shape([starX,starY,...point(i),...point(i+1)],i%2?'#ffbd3f':'#fff3a0')
      }
      gleam(starX-5,starY-3,10)
      const dt=span(1.43,3.43,t)
      for(let j=0;j<16;j++){
        const a=j*turn/16,d=(1-(1-dt)**2)*(53+74*rnd(j*26+189))
        gleam(starX+d*cos(a),starY+d*sin(a)+67*dt*dt,1+rnd(j+2)*6,pulse(0,.2,1,dt),'#ffe895')
      }
      dust(14,0,cutoff,'#99ddff')
    }
    function crown(){
      const w=205*figure,h=w*actors.crown[4]/actors.crown[3]
      const level=cutoff*.655
      const fall=fade(.18,1.83,t)
      const y=level-h*.473-(1-fall)*h*.8-abs(sin((t-1.83)*9))*5*exp(-5*max(0,t-1.83))
      const angle=-.151*(1-fall)
      ground(195,level,w*.5,.73*fall)
      c.save();c.globalCompositeOperation='lighter'
      for(let i=0;i<24;i++){
        const a=i*turn/24+t*.27,r=127+57*rnd(i+51)
        const x=195+cos(a)*r,Y=y+sin(a)*r
        shape([195,y,x-6*cos(a+1.57),Y-6*sin(a+1.57),x+6*cos(a+1.57),Y+6*sin(a+1.57)],grad(195,y,x,Y,'#ffbe593b','#ffde9200'))
      }
      c.restore()
      actor('crown',195,y,w,angle,fade(0,.42,t),1,11)
      for(let j=0;j<13;j++){
        const u=j/12
        const X=195+w*(u-.5)*.84,Y=y+w*(.291+.036*sin(u*PI))
        gleam(X,Y,j%2?4:8,pulse(.89+u,1.34+u,1.67+u,t))
      }
      gleam(195-w*.067,y+h*.013,13,pulse(1.4,1.94,2.69,t))
      for(let i=0;i<33;i++){
        const u=span(1.61,4.49,t)
        const speed=rnd(i*2+35)
        const x=195+(i%2?1:-1)*(51+147*rnd(i*13+2))*ease(.1,1,u)+17*sin(i+u*4)
        const Y=level-u*cutoff*(.72+speed)+u*u*cutoff*.96
        const turnAngle=i+t*6.2
        alpha(pulse(0,.31,1,u),()=>layer(x,Y,turnAngle,speed+.13,()=>rect(-4,-7,8,14,grad(-4,-7,4,7,'#d48227','#fffeb6','#dc9f43')),cos(turnAngle)))
      }
      // 加冕时两侧羽状金叶沿圆弧依次绽开。
      for(const d of [-1,1])for(let j=0;j<14;j++){
        const z=j/13,a=.24+1.43*z,q=fade(1.58+z*.73,2.01+z*.73,t)
        if(q<.012)continue
        const X=195+d*(135*sin(a)),Y=level+39-136*(1-cos(a))
        layer(X,Y,d*(PI*.5-a),q,()=>{
          for(const f of [-1,1])layer(0,0,f*.55,1,()=>{
            c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(9,-8,0,-21);c.quadraticCurveTo(-8,-9,0,0)
            fill(grad(-5,0,4,-22,'#98611b','#ffce74','#ffffcf'))
          })
        })
      }
      dust(18,46,cutoff*.84,'#ffc56b')
    }
    const effect={wishes:lanterns,sky:harbor,yacht:sail,park,boba:tea,cheers,pot,lion:dance,roses:bouquet,koi,cat,crown}[k]
    if(!effect)return null
    function draw(seconds){
      if(failed)return false
      t=seconds
      const img=pictures[plate[0]],sprite=pictures[prop[0]]
      if(!img?.width||!sprite?.width)return false
      c.save()
      try{
        if(!base){
          const [name,x,y,w,h]=plate
          const ww=cv.width,hh=Math.ceil(cutoff*dpr)
          base=canvas(ww,hh)
          const b=base.getContext('2d')
          const scale=max(ww/w,hh/h)
          const sw=ww/scale,sh=hh/scale
          b.drawImage(img,x+(w-sw)*.5,y+(h-sh)*.5,sw,sh,0,0,ww,hh)
        }
        c.setTransform(dpr,0,0,dpr,0,0)
        c.imageSmoothingQuality='high';c.lineCap='round';c.lineJoin='round'
        rect(0,0,W,H,'#0b0e1b')
        c.drawImage(base,0,0,W,cutoff)
        c.beginPath();c.rect(0,0,W,cutoff);c.clip()
        effect()
        rect(0,0,W,90,vertical(0,90,'#03091e60','#0b0e1b00'))
        const d=min(141,H*.23)
        rect(0,cutoff-d,W,d+1,vertical(cutoff-d,d,'#0b0e1b00','#0b0e1b1c',mode==='live'?'#0b0e1bb3':'#0b0e1b40'))
        return true
      }catch(e){
        failed=true
        console.warn('礼物插画未就绪，使用原生场景',e)
        return false
      }finally{c.restore()}
    }

    return {moving:motion,duration:mode==='live'?4.8:0,draw(_,t){
      if(!draw(!motion ? 1.96 : mode==='live' ? min(t,4.8) : t%4.8))throw Error('礼物图层不可用')
    }}
  }
  module.exports={files,create}
