// Canvas 2D on older clients has no Path2D, roundRect or conic gradient.
// Masks in the painted atlases only use absolute M/L/H/V/Q/C/Z commands.
function clip(c, path, outer) {
  c.beginPath();
  if (outer) c.rect(...outer);
  let x=0,y=0;
  for (const [op, ...a] of path) {
    switch (op) {
      case "M": c.moveTo(x=a[0], y=a[1]); break;
      case "L": c.lineTo(x=a[0], y=a[1]); break;
      case "H": c.lineTo(x=a[0], y); break;
      case "V": c.lineTo(x, y=a[0]); break;
      case "C": c.bezierCurveTo(a[0],a[1],a[2],a[3],x=a[4],y=a[5]); break;
      case "Q": c.quadraticCurveTo(a[0],a[1],x=a[2],y=a[3]); break;
      case "Z": c.closePath(); break;
    }
  }
  if (outer || path.multi) c.clip("evenodd");
  else c.clip();
}
const paths=new Map();
function mask(d) {
  if (paths.has(d)) return paths.get(d);
  const path=[];
  let starts=0;
  const length={M:2,L:2,H:1,V:1,Q:4,C:6,Z:0};
  for (const s of d.match(/[A-Za-z][^A-Za-z]*/g)) {
    let op=s[0], n=length[op];
    if (n === undefined) throw new Error("Invalid atlas contour " + op);
    if (op === "M") starts++;
    if (!n) { path.push([op]); continue; }
    const values=s.slice(1).match(/-?(?:\d+\.?\d*|\.\d+)/g).map(Number);
    if (values.length % n) throw new Error("Invalid contour coordinates");
    for (let i=0;i<values.length;i+=n) {
      path.push([op,...values.slice(i,i+n)]);
      if (op==="M") op="L";
    }
  }
  path.multi=starts>1;
  paths.set(d,path);
  return path;
}
function arcEllipse(c,x,y,rx,ry,angle,start,end,anti=false) {
  if (typeof c.ellipse === "function") return c.ellipse(x,y,rx,ry,angle,start,end,anti);
  if (!rx || !ry) return;
  c.save();
  c.translate(x,y);
  if (angle) c.rotate(angle);
  c.scale(rx,ry);
  c.arc(0,0,1,start,end,anti);
  c.restore();
}
function rounded(c,x,y,w,h,r) {
  const d=Math.min(r,w/2,h/2);
  c.moveTo(x+d,y); c.arcTo(x+w,y,x+w,y+h,d); c.arcTo(x+w,y+h,x,y+h,d);
  c.arcTo(x,y+h,x,y,d); c.arcTo(x,y,x+w,y,d); c.closePath();
}
function surface(width,height) {
  return wx.createOffscreenCanvas({type:"2d",width:Math.ceil(width),height:Math.ceil(height)});
}
// The table and its choreography share a 1000 × 1400 coordinate space.
// Center the visible slice around each scene's subject, including wide banners.
function tableView(c,cv,focus) {
  const z=Math.max(cv.width/1000,cv.height/1400);
  const visible=cv.height/z;
  const top=Math.max(0,Math.min(1400-visible,focus-visible/2));
  c.translate((cv.width-1000*z)/2,-top*z);
  c.scale(z,z);
}
function cover(c,img,x,y,w,h,cols=1,rows=1,index=0) {
  const sw=img.width/cols-6,sh=img.height/rows-6,k=Math.max(w/sw,h/sh);
  c.drawImage(img,(index%cols)*img.width/cols+3+(sw-w/k)/2,
    Math.floor(index/cols)*img.height/rows+3+(sh-h/k)/2,w/k,h/k,x,y,w,h);
}
// Two 24-pose cycles exported from the articulated dorsal model. The phase
// and trajectory are independent so the fins also articulate at low speeds.
function school(sheet) {
  return { render(c,t,fish) {
    for (const f of fish) {
      const i=Math.floor((t*3.05+.46*Math.sin(t*1.4))*24/(2*Math.PI))%24;
      const k=f.length/333;
      c.save();
      c.translate(f.x,f.y); c.rotate(f.angle); c.scale(k,k);
      c.drawImage(sheet,i%6*252,(4*f.index+Math.floor(i/6))*252,252,252,-577,-175,640,640);
      c.restore();
    }
  }};
}
module.exports={tableView,arcEllipse,clip,mask,rounded,surface,cover,school};
