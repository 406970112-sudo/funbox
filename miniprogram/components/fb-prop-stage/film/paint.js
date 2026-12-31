'use strict'
// 物理坐标统一用场景内的 CSS 像素，画布按设备像素比输出。时间均为毫秒。
const pt=(x,y)=>({x,y})
const shift=(p,x,y)=>pt(p.x+x,p.y+y)
const mix=(a,b,u)=>a+(b-a)*u
const middle=(a,b,u=.5)=>pt(mix(a.x,b.x,u),mix(a.y,b.y,u))
const clamp=(v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v))
const progress=(ms,start,duration)=>clamp((ms-start)/duration)
const ease=u=>1-(1-u)**3
const smooth=u=>u*u*(3-2*u)
const tau=2*Math.PI
const {sin,cos}=Math
const arc=(a,b,u,h,bend=0)=>shift(middle(a,b,u),4*bend*u*(1-u),-4*h*u*(1-u))
const palette={spark:['#fffdd5','#ffbc24','#ff7334'],party:['#ff6688','#ffcf3e','#52def5','#d49bff','#fff'],water:['#dafaff','#59cbff','#38a9ff'],red:['#fc4420','#e9201c','#fe7547']}

const { ids, item, atlas } = require("../../../utils/table-props");
// 移动、裁切、重绘同一件道具时只取图集元数据，避免每帧反复生成入口样式。
const art = new Map(ids.map(id=>{
  const {name,art:n}=item(id)
  return [id,{name,n}]
}))
const sheet = n=>'table-props/'+atlas(n)+'.png'
const auxiliary = ['安全帽','金币','火苗','花衫','小鱼','砖块','海绵','钞票','衣夹']

// 开场就并行请求这一幕要用的主图及晚些才出现的部件，不等待下载、不预热无关图集。
const parts = {
  wash:[93], extinguisher:[89], magnet:[88], counter:[94], rod:[91], bricks:[87], clothes:[90], chili:[89],
  match:[art.get('crackers').n]
}
const pairParts = { wash:[90], wall:[87,art.get('bow').n], match:[89] }
function pendingLabel(action,picture){
  const combo=typeof action!=='string'
  const id=combo?action.from:action
  const first=art.get(id)
  if(combo?action.id<8:first.n<60)return ''
  const units=combo?pairParts[id]:parts[id]
  let ready=!!picture(sheet(first.n))
  if(combo&&!picture(sheet(art.get(action.to).n)))ready=false
  if(units)for(const n of units)if(!picture(sheet(n)))ready=false
  if(ready)return ''
  return combo?action.name:first.name
}
function brush(g,t,picture,people){
  function group(p,angle,fn,scale=1,sy=scale){
    g.save()
    g.translate(p.x,p.y)
    g.rotate(angle)
    g.scale(scale,sy)
    fn()
    g.restore()
  }
  function fade(a,fn){
    if(a<=0)return
    g.save()
    g.globalAlpha*=clamp(a)
    fn()
    g.restore()
  }
  function paint(fill,stroke,w=1.5){
    if(fill){g.fillStyle=fill;g.fill()}
    if(stroke){g.strokeStyle=stroke;g.lineWidth=w;g.stroke()}
  }
  function oval(p,x,y,color,edge,w,angle=0){
    g.beginPath()
    g.save()
    g.translate(p.x,p.y)
    g.rotate(angle)
    g.scale(Math.max(.001,Math.abs(x)),Math.max(.001,Math.abs(y)))
    g.arc(0,0,1,0,tau)
    g.restore()
    paint(color,edge,w)
  }
  function rectAt(p,w,h,r,fill,edge,weight){
    g.beginPath()
    const x=p.x-w/2,y=p.y-h/2
    r=Math.min(r,w/2,h/2)
    g.moveTo(x+r,y)
    g.arcTo(x+w,y,x+w,y+h,r)
    g.arcTo(x+w,y+h,x,y+h,r)
    g.arcTo(x,y+h,x,y,r)
    g.arcTo(x,y,x+w,y,r)
    g.closePath()
    paint(fill,edge,weight)
  }
  function path(points,stroke,w,fill){
    g.beginPath()
    for(const [i,p] of points.entries())i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y)
    if(fill)g.closePath()
    paint(fill,stroke,w)
  }
  function textAt(label,p,size,fill='#fff',edge='#503124',weight=3){
    g.font='900 '+size+'px "PingFang SC","Microsoft Yahei",sans-serif'
    g.textAlign='center'
    g.textBaseline='middle'
    if(edge){g.strokeStyle=edge;g.lineWidth=weight;g.strokeText(label,p.x,p.y)}
    g.fillStyle=fill
    g.fillText(label,p.x,p.y)
  }
  // 裁取图集中的单个部件。各部件拥有独立的转轴和轨迹。
  function sprite(id,p,size,angle=0,options={}){
    if(size<.1)return
    const {flip=false,crop,pose=2}=options
    const n=typeof id==='number'?id:art.get(id).n
    const grid=n<48||n>=60
    const i=grid?n%12:n<56?n-48:4*(n-56)+pose
    const img=picture(sheet(n))
    group(p,angle,()=>{
      if(!img){
        rectAt(pt(0,0),size*.85,size*.51,8,'#f4faff','#689bef')
        textAt(art.get(id)?.name||auxiliary[n-87]||['炒蛋','爱心','鸡笼','狐狸','牛角','爆炸','小鸡'][n-41]||'互动',pt(0,0),size*.16,'#2755ae',null)
        return
      }
      if(flip)g.scale(-1,1)
      const w=img.width/4,h=img.height/(grid?3:n<56?2:4)
      const [x,y,dx,dy]=crop||(n===21||n===30?[.035,.02,.93,.96]:n===69?[0,0,.96,1]:[0,0,1,1])
      g.drawImage(img,(i%4+x)*w,(Math.floor(i/4)+y)*h,w*dx,h*dy,(x-.5)*size,(y-.5)*size,dx*size,dy*size)
    })
  }
  function halo(p,r,rgba='255,212,85',alpha=.75){
    if(r<=0)return
    const gradient=g.createRadialGradient(p.x,p.y,0,p.x,p.y,r)
    gradient.addColorStop(0,'rgba('+rgba+','+alpha+')')
    gradient.addColorStop(1,'rgba('+rgba+',0)')
    oval(p,r,r,gradient)
  }
  function star(p,r,angle=0,n=5,color='#ffdb31'){
    const points=Array.from({length:n*2},(_,i)=>{
      const a=i*Math.PI/n+angle,rad=r*(i%2?.42:1)
      return shift(p,sin(a)*rad,-cos(a)*rad)
    })
    path(points,'#fff8d1',1.3,color)
  }
  function shine(p,w,h,count=6){
    for(let i=0;i<count;i++){
      const a=i*tau/count
      const r=3+4*sin(t/128+i*8)
      if(r>1)star(shift(p,w*cos(a),h*sin(a)),r,.18,4,'#fff7ad')
    }
  }
  function hearts(p,dt,count=5,spread=47){
    for(let i=0;i<count;i++){
      const u=progress(dt,i*123,830)
      const q=shift(p,(sin(i*4.6)*spread+sin(u*6+i)*7)*ease(u),-78*u)
      fade(Math.min(u*5,(1-u)*4),()=>textAt('♥',q,18+6*(i%2),'#ff5384','#fff2df',2.7))
    }
  }
  // 水珠、碎屑和纸屑采用不同初速与重力，尾段按各自的速度方向绘制。
  function spray(p,dt,colors=palette.water,count=16,speed=1,shape='drop'){
    for(let i=0;i<count;i++){
      const u=progress(dt,(i%4)*18,590+i%5*65)
      if(u<=0||u>=1)continue
      const vx=(i%2?1:-1)*(21+Math.abs(sin(i*8))*58)*speed,vy=(34+Math.abs(cos(i*13))*108)*speed
      const q=shift(p,vx*u,140*speed*u*u-vy*u)
      fade((1-u)*3,()=>group(q,shape==='drop'?Math.atan2(280*speed*u-vy,vx):u*(6+i),()=>{
        const col=colors[i%colors.length]
        if(shape==='paper')rectAt(pt(0,0),4,8,1,col)
        else if(shape==='shard')path([pt(-6,-4),pt(8,0),pt(-3,9)],'#dffaff',1,col)
        else oval(pt(0,0),3+i%5,2+i%2,col,'#ffffffa1',.8)
      }))
    }
  }
  function vapor(p,dt,color='#ffffff',height=44,count=3){
    if(dt<0)return
    for(let i=0;i<count;i++){
      const u=(dt/880+i*.31)%1
      const wave=Array.from({length:18},(_,j)=>shift(p,(i-(count-1)/2)*13+4*sin(j*.4+u*6),-height*(u*.7+j/28)))
      fade(.82*sin(u*Math.PI),()=>{
        path(wave,'#17244435',5)
        path(wave,color,3)
      })
    }
  }
  function avatar(p,n,r,label){
    const person=people[n]||{}
    const name=Array.from(person.name||'好友').slice(0,5).join('')
    const photo=person.presetKey&&picture(person.presetKey)
    g.save()
    g.shadowColor='#00184666'
    g.shadowBlur=9
    oval(p,r+3,r+3,'#e8f5ff',n?'#558bff':'#ffa73e',2.5)
    g.restore()
    if(photo){
      g.save()
      oval(p,r,r,'#e8f5ff')
      g.clip()
      g.drawImage(photo,p.x-r,p.y-r,2*r,2*r)
      g.restore()
    }else textAt(name[0],p,21,'#204679',null)
    if(label){
      const tag=shift(p,0,r+16)
      rectAt(tag,name.length*15+16,21,10,'#122d5ee6')
      textAt(name,tag,13,'#fff',null)
    }
  }
  return {g,t,group,fade,oval,rectAt,path,textAt,sprite,halo,star,shine,hearts,spray,vapor,avatar}
}

module.exports = {brush,pt,shift,mix,middle,clamp,progress,ease,smooth,tau,sin,cos,arc,palette,pendingLabel}
