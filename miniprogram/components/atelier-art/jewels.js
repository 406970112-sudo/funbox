const {arcEllipse,mask,clip,school,rounded}=require("../../utils/atelier-art/brush")
  const {PI,cos,sin,min,max,pow,abs}=Math, turn=2*PI
  // 透明图集的独立画幅、头像孔中心、遮边半径。三张原画的切分线略有差异。
  // Slot numbers in the original display backdrop atlas.
  const frames=Object.fromEntries(['sakura','aurora','koi','orbit','phantom','spring','aqua','sun','bamboo','nimbus','clock'].map((id,i)=>[id,i]))
  const cards={
    bunny:   [0,'#26184a','#ffeab7'],
    rose:    [1,'#4d0919','#ffc9a9'],
    postcard:[2,'#073146','#ffe797'],
    forest:  [3,'#103026','#ffe599'],
    ice:     [4,'#09264a','#cdfeff']
  }
  function dot(c,x,y,r,color){
    c.fillStyle=color;c.beginPath();c.arc(x,y,max(.01,r),0,turn);c.fill()
  }
  function glow(c,x,y,r,color,strength){
    if(strength<.01)return
    const g=c.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,'#fffce4');g.addColorStop(.24,color);g.addColorStop(1,color+'00')
    c.save();c.globalCompositeOperation='screen';c.globalAlpha*=min(1,strength)
    c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.restore()
  }
  function gem(c,x,y,r,alpha=1,color='#ffcc6b'){
    if(alpha<.04)return
    c.save();c.translate(x,y);c.globalAlpha*=alpha
    glow(c,0,0,1.4*r,color,.9)
    c.fillStyle='#fffde9'
    for(let k=0;k<2;k++){
      c.beginPath();c.moveTo(0,-r);c.quadraticCurveTo(r*.13,0,0,r)
      c.quadraticCurveTo(-r*.13,0,0,-r);c.fill();c.rotate(PI/2);r*=.76
    }
    c.restore()
  }
  function petal(c,x,y,s,a,rose=false){
    c.save();c.translate(x,y);c.rotate(a);c.scale(.42+.57*abs(cos(a)),1)
    c.beginPath();c.moveTo(0,s)
    c.bezierCurveTo(-.95*s,s*.08,-.75*s,-1.38*s,0,-s*.71)
    c.bezierCurveTo(.77*s,-1.45*s,.94*s,s*.15,0,s)
    const g=c.createLinearGradient(0,-s,0,s)
    g.addColorStop(0,rose?'#ff8688':'#fffcef');g.addColorStop(.36,rose?'#f73258':'#ffcdda')
    g.addColorStop(1,rose?'#990424':'#ef6190')
    c.fillStyle=g;c.fill();c.restore()
  }
  // The ring uses a shallower spine curve than the open pond.

  function swim(c,t,large,school){
    const fish=[]
    const radius=373
    for(let i=0;i<2;i++){
      const a=t*(large?.79:.44)+PI*i+.046*sin(t*1.93+i)
      const r=radius+4*sin(t*2.57-i*3),length=i?246:263
      fish.push({x:500+r*cos(a),y:700+r*sin(a),angle:a+PI/2+.019*sin(3*t+i),index:i,
        length,curve:length/r,drive:.075,depth:0,energy:.06,tailAmplitude:.48})
    }
    c.save();c.translate(300,300);c.scale(.648,.648);c.translate(-500,-700)
    school.render(c,t*1.4,fish,{dry:true});c.restore()
  }
  // Atlas key, subject centre and fitted axes. Preserve the entire painted
  // bezel, including its joint lines and inlay. The portrait is a separate WXML
  // element. No part of the motion transform is applied to its surface.
  const fit={
    sakura:['bloom',324,303,.93, .953,  0,  0,627,612],
    aurora:['bloom',933,306,.92, .970,627,  0,627,610],
    koi:   ['bloom',312,907,.94,1.002,  0,616,625,618],
    orbit: ['bloom',935,903,.953,.98,628,610,626,615],
    phantom:['twilight',321,304,.955,.975,  0,  0,627,602],
    spring:['twilight',936,302,.953,.995,628,  0,626,598],
    aqua:  ['twilight',308,914,.968,.983, 0,608,623,625],
    sun:   ['twilight',938,913,.954,.975,625,611,629,630],
    bamboo:['dawn',315,290,.94,.958,  0, 0,618,613],
    nimbus:['dawn',940,277,.927,.959,622,0,632,610],
    clock: ['dawn',309,924,.97,.979,0,615,619,639]
  }
  // Optical offsets in the 600-unit art space. An asymmetrical charm shifts
  // the opening independently of the atlas rectangle. Keep the face fixed.
  const inlay={
    sakura:[9,-15,1], aqua:[-14,-5,1.083], sun:[10,19,1.04],
    aurora:[5,19,1], koi:[-23,14,1.085], bamboo:[5,10,1.01],
    orbit:[5,-5,1.09], phantom:[-24,-18,1.07], spring:[-5,15,1.10],
    nimbus:[-14,5,1], clock:[-9,5,1]
  }
  function frame(c,slot,t){
    const {id,img,moving}=slot
    const school=slot.school
    if(id==='koi'&&(!moving||!school)){
      const still=slot.staticKoi
      if(still){c.drawImage(still,620,617,634,625,-2,5,605,607);return}
    }
    const [,cx,cy,sx,sy,x,y,w,h]=fit[id]
    const draw=()=>c.drawImage(img,x,y,w,h,x,y,w,h)
    c.save();c.translate(300,300);c.scale(sx,sy);c.translate(-cx,-cy)
    const hinge=id==='sakura'?[295,551,53,61,322,549,.26]:
      id==='phantom'&&slot.large?[334,115,55,58,360,113,.25]:
      id==='spring'?[1119,250,48,116,1153,249,.105]:null
    if(moving&&hinge){
      const [u,v,d,e,px,py,a]=hinge
      c.save();c.beginPath();c.rect(x,y,w,h);c.rect(u,v,d,e);c.clip('evenodd');draw();c.restore()
      c.save();c.translate(px,py);c.rotate(a*sin(t*3.38+.18*sin(1.5*t))-(id==='spring' ? .095 : 0));c.translate(-px,-py)
      c.beginPath();c.rect(u,v,d,e);c.clip();draw();c.restore()
    }else draw()
    // Suppress 1/255 matte haze from the transparent export on white cards.
    if(id==='sakura'||id==='aurora'){
      c.save();c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='destination-in'
      c.drawImage(slot.canvas,0,0);c.restore()
    }
    if(moving){
      // Anchor light to the outer enamel even when a wide halo is drawn.
      if(!slot.large){
        c.beginPath();c.rect(x,y,w,h)
        c.moveTo(cx+200/sx,cy);arcEllipse(c,cx,cy,200/sx,200/sy,0,0,turn);c.clip('evenodd')
      }
      const pulse=(n,k)=>pow(.5+.5*cos(n*t+k),4)
      if(id==='sakura'){
        for(let j=0;j<4;j++){
          const u=(t*.35+j*.27)%1
          c.save();c.globalAlpha=.93*sin(PI*u)
          petal(c,563+30*sin(4*u+7*j),156+u*376,11+(j%3)*4,3.5*t+j,false);c.restore()
        }
        gem(c,476,105,29,pulse(3,1),'#ffb29a')
        gem(c,160,504,17,pulse(2.3,2))
      }else if(id==='aurora'){
        for(let i=0;i<2;i++){
          const v=(t*.4+i*.5)%1
          const xx=933-Math.sqrt(246**2-(177-v*394)**2)+10*cos(v*PI*2.7)
          for(const p of [-1,1]){
            const x=p===1?xx:1865-xx
            const y=483-v*394
            glow(c,x,y,34,'#7affea',.63*sin(v*PI))
          }
        }
        for(const [x,y] of [[935,53],[827,94],[933,545],[1051,496]])gem(c,x,y,36,pulse(3,x),'#9bfeff')
      }else if(id==='phantom'){
        glow(c,193,509,62,'#ff9b19',.4+.25*sin(4.8*t)+.19*cos(9*t))
        // Close each eyelid over the iris, anchored to the kitten's face.
        const blink=sin(PI*min(1,max(0,(t%4.15-.89)/.22)))
        if(slot.large&&blink>.005)for(const [x,y] of [[139,441],[176,424]]){
          c.save();c.translate(x,y);c.rotate(-.39)
          c.beginPath();arcEllipse(c,0,0,13,12,0,0,turn);c.clip()
          c.fillStyle='#29192c';c.fillRect(-14,-13,28,blink*25)
          c.beginPath();c.moveTo(-13,-13+20*blink);c.quadraticCurveTo(1,-11+23*blink,13,-13+20*blink)
          c.lineWidth=2;c.strokeStyle='#170d15';c.stroke();c.restore()
        }
        if(!slot.large){
          // In the dock the eyelids are subpixel. Keep both eyes open and
          // animate the little flame behind the carved pumpkin instead.
          const flicker=t*11+.35*sin(t*5)
          glow(c,192+6*cos(flicker),508+4*sin(flicker),23,'#ffb42c',.7+.18*sin(t*5))
          gem(c,561,338,25,pulse(2.1,2),'#ffd984')
        }
        gem(c,280,63,30,pulse(2.1,.82),'#dea2ff')
      }else if(id==='spring'){
        glow(c,1151,192,55,'#ff891b',.42+.23*sin(3*t)+.15*cos(6.35*t))
        gem(c,777,447,29,pulse(3.5,.27))
        gem(c,1113,447,20,pulse(2.1,.72))
      }else if(id==='orbit'){
        for(let i=0;i<2;i++){
          const a=t*(i?-1.34:1.04)+i*2.5
          const x=cx+268*cos(a),y=cy+226*sin(a)+30*cos(a)
          const g=c.createRadialGradient(x-5,y-6,1,x,y,14)
          g.addColorStop(0,'#fffedd');g.addColorStop(.39,i?'#c6a8ff':'#ffdb83');g.addColorStop(1,i?'#4d1c87':'#af621e')
          glow(c,x,y,24,i?'#a8adff':'#ffcc66',.87);dot(c,x,y,14,g)
        }
        gem(c,940,655,33,pulse(2.5,.55))
        c.save();c.translate(1102,710);c.rotate(-.39)
        const x=57*sin(1.65*t)
        glow(c,x,0,29,'#ffbafc',.56)
        c.restore()
      }
    }
    c.restore()
    if(id==='koi'&&school&&moving){
      swim(c,t,slot.large,school)
      // The pair swim behind the stationary lotus and leaf on their own paths.
      c.save();c.translate(300,300);c.scale(sx,sy);c.translate(-cx,-cy)
      const foliage=mask('M34 1078 L89 1054 L66 995 L110 996 L123 961 Q145 960 161 987 L202 977 L218 1012 L254 1005 L232 1047 Q293 1048 305 1117 L281 1161 L154 1148 L123 1116 L109 1084Z M390 668 Q431 614 475 644 Q515 648 540 699 L574 728 Q575 762 514 757 Q474 786 445 762 Q397 747 390 668Z')
      clip(c,foliage);draw();c.restore()
    }
  }
  function setting(c,slot,t,w,h){
    const k=frames[slot.id]
    const x=(k%3)*458,y=Math.floor(k/3)*286
    const z=max(w/452,h/280),sw=w/z,sh=h/z
    c.drawImage(slot.img,x+(458-sw)/2,y+(286-sh)/2,sw,sh,0,0,w,h)
    const shade=c.createRadialGradient(w/2,h*.43,h*.22,w/2,h*.49,w*.61)
    shade.addColorStop(0,'#1c0f3200');shade.addColorStop(1,'#19092248')
    c.fillStyle=shade;c.fillRect(0,0,w,h)
    if(!slot.moving)return
    const live=slot.live
    for(let i=0;i<(live?12:7);i++){
      const u=(i*.435+t*(.13+i%5*.032))%1
      let x=(i*.5691%1)*w+sin(t+i)*9
      const y=(1-u)*h
      c.save();c.globalAlpha=sin(u*PI)*.89
      if(slot.id==='sakura')petal(c,x,h-y,h*(.018+.019*(i%3)),t*1.9+i)
      else if(slot.id==='aurora')gem(c,x,y,3+i%6,.74,'#83e8ff')
      else if(slot.id==='spring'||slot.id==='phantom')glow(c,x,y,5+i%5,'#ffbd45',.89)
      else if(slot.id==='aqua'){
        c.beginPath();c.arc(x,y,5+i%4*2,0,turn);c.strokeStyle='#efffffbb';c.lineWidth=1.3;c.stroke()
        dot(c,x-2,y-3,1.8,'white')
      }else{
        glow(c,x,y,3+i%5,'#ffeca3',.69)
        dot(c,x,y,1+(i%5)*.17,'#fff5be')
      }
      c.restore()
    }
  }
  // 底图保留书脊、票根和信纸的独立结构。所有纹线由当前名片宽高推导。
  function edging(c,id,w,h,ink){
    const unit=min(w,h)
    const m=unit*.031
    c.save();c.strokeStyle=ink;c.globalAlpha=.84;c.lineWidth=unit*.004
    const bind=id==='forest',stub=id==='ice'||id==='postcard'
    const edge=bind?m*2.5:m
    c.beginPath();rounded(c,edge,m,w-edge-m,h-2*m,id==='rose'?1:unit*.03);c.stroke()
    if(stub){
      const x=w*.875
      c.fillStyle='#00182a58';c.fillRect(x,0,w-x,h)
      c.setLineDash([unit*.026,unit*.017]);c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke()
      c.setLineDash([])
      const mid=w*.938
      c.save();c.translate(mid,h*.28)
      for(let i=0;i<(id==='ice'?6:8);i++){
        c.beginPath();c.moveTo(0,-.018*unit);c.lineTo(0,-.063*unit)
        c.moveTo(-.012*unit,-.04*unit);c.lineTo(0,-.05*unit);c.lineTo(.012*unit,-.04*unit)
        c.stroke();c.rotate(turn/(id==='ice'?6:8))
      }
      c.restore()
      for(let i=0;i<14;i++){
        c.fillStyle=ink
        c.fillRect(mid-unit*.042,h*(.51+.021*i),.084*unit,unit*(i%3===0?.009:.004))
      }
    }else if(bind){
      c.fillStyle='#132516a0';c.fillRect(0,0,m*2,h)
      const brass=c.createLinearGradient(0,0,m*2,0)
      brass.addColorStop(0,'#8b460e');brass.addColorStop(.43,'#fffdaa');brass.addColorStop(1,'#ad6a19')
      for(let i=0;i<6;i++){
        const y=h*(.125+i*.15)
        dot(c,m*1.7,y,m*.6,'#05190b')
        c.beginPath();rounded(c,-m,y-m*.22,m*2.86,m*.44,m);c.fillStyle=brass;c.fill()
      }
    }else{
      for(let i=0;i<4;i++){
        c.save();c.translate(i%2?w-m:m,i>1?h-m:m);c.scale(i%2?-1:1,i>1?-1:1)
        c.beginPath();c.moveTo(m*.6,m*3.8);c.lineTo(m*.6,m*.6);c.lineTo(m*3.8,m*.6);c.stroke()
        c.beginPath();c.moveTo(m*1.4,m*1.4);c.quadraticCurveTo(m*4.3,m*1.8,m*5,m*5)
        c.quadraticCurveTo(m*1.85,m*4.1,m*1.4,m*1.4);c.stroke()
        dot(c,m*2.3,m*2.3,m*.27,ink);c.restore()
      }
    }
    c.restore()
  }
  // Coordinates are local to the selected 621 x 412 landscape, before the
  // aspect crop. These layers are painted under the account name and portrait.
  function story(c,id,t){
    c.save()
    if(id==='postcard'){
      const a=cos(1.68*t)
      c.save();c.translate(473,65);c.scale(a,1)
      c.beginPath();c.moveTo(0,-3);c.lineTo(312,-42);c.lineTo(312,50);c.lineTo(0,4);c.closePath()
      const ray=c.createLinearGradient(0,0,312,0)
      ray.addColorStop(0,'#fff1a8b3');ray.addColorStop(.6,'#fffed938');ray.addColorStop(1,'#fff4d000')
      c.fillStyle=ray;c.fill();c.restore()
      glow(c,473,65,38,'#ffce69',.32+.55*abs(a))
      for(let i=0;i<22;i++){
        const u=(t*.29+i*.47)%1
        const x=205+68*sin(i*72)+u*43,y=248+(i*23)%151
        c.globalAlpha=.64*sin(PI*u);c.fillStyle='#fffcda'
        c.fillRect(x,y,4+(i%7)*1.6,1.6)
      }
    }else if(id==='forest'){
      for(let i=0;i<10;i++){
        const p=(t*.3+i/10)%1
        glow(c,543+10*sin(p*5)+p*20,52-61*p,8+16*p,'#ffebc9',.15*(1-p))
      }
      const flicker=.38+.14*sin(t*4)+.12*cos(t*5.71)
      for(const [x,y,s] of [[362,222,32],[523,192,37],[433,227,22]])glow(c,x,y,s,'#ffb43b',flicker)
      for(let i=0;i<7;i++){
        const x=317+i*42+32*cos(.8*t+i),y=303+41*sin(i*.9+t)
        const f=.43+.42*cos(3.2*t+i*12)
        glow(c,x,y,15,'#ffe737',f);dot(c,x,y,2.65*f,'#fff4a3')
      }
    }else if(id==='ice'){
      c.save();c.globalCompositeOperation='screen'
      for(let i=0;i<104;i++){
        const x=50+3.8*i
        const y=87+40*sin(x*.011+t*.7)+24*sin(x*.032-t)
        const high=77+24*cos(x*.55+t)
        const g=c.createLinearGradient(0,y-high,0,y)
        g.addColorStop(0,'#6ef8ff00');g.addColorStop(.85,'#48efbe88');g.addColorStop(1,'#72dcff00')
        c.globalAlpha=.24+.16*sin(i*.26+t);c.fillStyle=g;c.fillRect(x,y-high,4,high)
      }
      c.restore();glow(c,540,242,63,'#ffb535',.32+.12*sin(t*3.8))
      for(let i=0;i<19;i++){
        const u=(t*.17+i*.61)%1,x=272+(i*43)%330+14*sin(u*5+i)
        c.globalAlpha=.68*sin(PI*u);dot(c,x,u*370,1.4+i%3*.52,'#faffff')
      }
    }else if(id==='rose'){
      for(const [j,[x,y]] of [[201,121],[255,74],[363,11],[374,42],[435,7],[525,25]].entries()){
        glow(c,x,y,28,'#ffb447',.39+.32*cos(t*2.75-j*.87))
      }
      for(let i=0;i<4;i++){
        const u=(i*.24+t*.146)%1
        c.globalAlpha=.84*sin(PI*u)
        petal(c,292+87*i+29*sin(u*7+i),u*430,10+i%2*4,t*1.86+i,true)
      }
    }else if(id==='bunny'){
      const blink=t%4.83
      if(blink>1.36&&blink<1.56){
        const k=sin(PI*(blink-1.36)/.20)
        c.save();c.beginPath();arcEllipse(c,448,184,5,5,0,0,turn);c.clip()
        c.fillStyle='#d2a086';c.fillRect(443,179,10,k*10)
        c.strokeStyle='#835448';c.lineWidth=1.4;c.beginPath();c.arc(448,178+k*7,4,0,PI);c.stroke();c.restore()
      }
      for(let j=0;j<7;j++){
        const u=(.7*t+j*.139)%1
        const x=573+sin(j*1.24)*6
        c.globalAlpha=.48*sin(u*PI);c.fillStyle='#fffcdb';c.fillRect(x,193+u*47,1.55,14)
      }
      c.globalAlpha=1
      for(let i=0;i<6;i++)gem(c,305+i*54,45+34*sin(i*17),6.6,.38+.38*sin(t*2.1+i*1.1),'#ffea88')
      glow(c,379,85,115,'#ffce76',.13+.06*sin(t*1.48))
    }
    c.restore()
  }
  function folio(c,slot,t,w,h){
    const {id,img,moving}=slot,[k,wash,gold]=cards[id]
    const x=k%2*627+3,y=Math.floor(k/2)*418+3
    // 竖窄小图取中间主体，横向名片以渐变的同色纸张承接左侧文字。
    const pw=min(w,h*621/412)
    const crop=min(621,412*pw/h)
    const px=w-pw
    c.fillStyle=wash;c.fillRect(0,0,w,h)
    c.drawImage(img,x+(621-crop)*.81,y,crop,412,px,0,pw,h)
    const g=c.createLinearGradient(0,0,w,0)
    g.addColorStop(0,wash+'ed');g.addColorStop(px/w,wash+(px?'ff':'dc'))
    g.addColorStop(min(.89,max(.36,px/w+.09)),wash+'b0')
    g.addColorStop(min(1,max(.61,px/w+.36)),'#05041000')
    c.fillStyle=g;c.fillRect(0,0,w,h)
    if(moving){
      c.save();c.beginPath();c.rect(px,0,pw,h);c.clip()
      c.translate(px-(621-crop)*.81*pw/crop,0);c.scale(pw/crop,h/412)
      story(c,id,t)
      c.restore()
    }
    edging(c,id,w,h,gold)

  }

function files(kind,id,motion) {
  if (kind==='setting') return ['jewels-settings']
  if (kind==='card') return ['jewels-landscapes']
  if (id==='koi'&&!motion) return ['jewels-dawn']
  return ['jewels-'+fit[id][0],...(id==='koi'?['fish-ring']:[])]
}
function create({kind,id,cv,images,motion,mode}) {
  const portrait=kind==='frame'
  const moving=motion&&(kind==='card'||frames[id]<6)
  const job={id,img:images[0],moving,live:mode==='live',large:mode==='detail',canvas:cv}
  if (portrait&&id==='koi') {
    job.staticKoi=images[0]
    if (images[1]) job.school=school(images[1])
  }
  const w=portrait?600:800,h=portrait?600:800*cv.height/cv.width
  const render=portrait?frame:kind==='card'?folio:setting
  return {moving,draw(c,t){
    c.setTransform(cv.width/w,0,0,cv.height/h,0,0)
    if (portrait && !job.large) {
      const [x,y,scale]=inlay[id]
      const z=scale/1.2
      c.translate(300+x/1.2,300+y/1.2)
      c.scale(z,z)
      c.translate(-300,-300)
    }
    render(c,job,t,w,h)
  }}
}
module.exports={files,create,frames}
