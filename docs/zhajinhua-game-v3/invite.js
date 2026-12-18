// 邀请链接、相机和图片走同一个解析入口。二维码内容只用于找房，不跳转外部网页。
const FriendInvites=(()=>{
  const base=location.protocol==='file:'?'funbox://friends':location.origin;
  function link(room) {
    return base+ScoreInvite.buildInviteContent(room.invite);
  }
  function parse(text) {
    const bad='未识别到本次试玩的好友邀请';
    let url;
    try {url=new URL(text.trim())} catch {throw Error(bad)}
    const invite=ScoreInvite.extractInviteToken(url.href);
    if(!invite || invite.length>100 || url.href!==link({invite})) throw Error(bad);
    return {invite};
  }
  function draw(canvas,text) {
    const qr=new QRCode(0,QRCode.QRErrorCorrectLevel.M);
    qr.addData(text);
    qr.make();
    const n=qr.getModuleCount(),scale=10;
    canvas.width=canvas.height=(n+8)*scale;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#172139';
    for(let y=0;y<n;y++) for(let x=0;x<n;x++)
      if(qr.isDark(y,x)) ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  }
  function decode(image){
    const w=image.videoWidth || image.naturalWidth || image.width;
    const h=image.videoHeight || image.naturalHeight || image.height;
    if(!w || !h) return;
    const s=Math.min(1,1400/Math.max(w,h));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(w*s);
    canvas.height=Math.round(h*s);
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
    return jsQR(frame.data,frame.width,frame.height)?.data;
  }
  let stream,interval,job=0;
  function stop(){
    ++job;
    clearInterval(interval);
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
  }
  async function camera(video,success,fail) {
    stop();
    const current=job;
    try {
      const feed=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
      if(current!==job) {feed.getTracks().forEach(track=>track.stop());return;}
      stream=feed;
      video.srcObject=feed;
      await video.play();
      if(current!==job)return;
      interval=setInterval(()=>{
        if(video.readyState<2)return;
        const value=decode(video);
        if(value){stop();success(value);}
      },240);
    } catch {
      if(job===current) {stop();fail('无法打开相机，请检查权限或选择二维码图片');}
    }
  }
  async function fromFile(file) {
    const src=URL.createObjectURL(file);
    try {
      const img=new Image();
      img.src=src;
      await img.decode();
      const value=decode(img);
      if(value) return value;
    } finally {URL.revokeObjectURL(src)}
    throw Error('未识别到二维码，请换一张清晰的图片');
  }
  window.addEventListener('pagehide',stop);
  return {link,parse,draw,decode,camera,stop,fromFile};
})();
