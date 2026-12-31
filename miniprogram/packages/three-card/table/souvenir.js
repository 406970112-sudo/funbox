// One redeemed room unlocks all four editions. The preview and exported image
// are the same PNG. Only the public fields of the existing score model are drawn.
const { buildPosterModel } = require("../../../utils/score-poster");
const { loadAsset } = require("../../../utils/online-assets");
const editions = ["荣誉殿堂", "千里江山", "上元灯火", "星河天马"];
const posterData = {
  atEditions:editions, atEdition:0, atMoney:false, atFlow:false, atPreview:"", atReportError:false,
};
function report(final, money, transfers) {
  const m = buildPosterModel({ room:final.posterRoom, settlementRows:final.rows,
    settlementTransfers:final.transfers, settlementRateText:final.rateText,
    options:{ showMoney:money, showTransfers:money && transfers } });
  m.height = 695 + m.rows.length * 65 + (m.showTransfersBox ? 96 + m.transfers.length * 46 : 0);
  return m;
}
function paint(c, m, image, edition) {
  const w = m.width, h = m.height, u = image.width/2, v = image.height/2;
  const x = (edition % 2)*u+3, y = Math.floor(edition/2)*v+3;
  const cream = "#fff0c5", paper = "#fffaf1";
  function rect(x,y,width,height,ink,r=0) {
    c.fillStyle=ink;
    if (!r) return c.fillRect(x,y,width,height);
    c.beginPath();c.moveTo(x+r,y);c.arcTo(x+width,y,x+width,y+height,r);
    c.arcTo(x+width,y+height,x,y+height,r);c.arcTo(x,y+height,x,y,r);c.arcTo(x,y,x+width,y,r);c.fill();
  }
  function text(str,x,y,size,color=paper,bold=false,right=false,limit=690) {
    const chars=Array.from(String(str).replace(/[\r\n\uFE0E\uFE0F]/g," "));
    c.font=(bold?"bold ":"")+size+"px sans-serif";
    c.textAlign=right?"right":"left";c.fillStyle=color;
    let label=chars.join("");
    while(chars.length && c.measureText(label).width>limit){chars.pop();label=chars.join("")+"…";}
    c.fillText(label,x,y);
  }
  const scenicHeight = w*(v-6)/(u-6);
  rect(0,0,w,h,"#0b1229");
  c.drawImage(image,x,y,u-6,v-6,0,0,w,scenicHeight);
  const shade=c.createLinearGradient(0,0,0,scenicHeight);
  for(const [position,color] of [[0,"rgba(2,7,30,.56)"],[.15,"rgba(2,7,30,.05)"],[.29,"rgba(6,9,33,.62)"],
    [.48,"rgba(7,12,36,.83)"],[1,"#0b1229"]])shade.addColorStop(position,color);
  rect(0,0,w,scenicHeight,shade);
  text(editions[edition]+"   ·   全桌纪念",42,65,28,cream,true);
  text(m.dateText,w-42,65,25,paper,false,true);
  text(m.roomTitle,44,329,52,paper,true,false,656);
  text(m.metaLine,45,377,27,cream,false,false,660);
  const panelHeight=h-525;
  rect(31,415,688,panelHeight,"rgba(6,14,32,.77)",24);
  text("本场战绩榜",58,472,32,cream,true);
  text(m.commentary,685,472,24,cream,false,true,365);
  let line=535;
  for(const r of m.rows){
    const ink=r.positive?"#ffdf9b":r.negative?"#91e6db":"#ebedf8";
    rect(61,line-29,37,37,r.rank===1?"#ffe2a6":"#33405d",18);
    text(r.rank,parseInt(r.rank,10)>=10?65:72,line-2,23,r.rank===1?"#472714":"#fff",true);
    text(r.name,118,line,29,paper,false,false,228);
    rect(363,line-15,108,9,"#33415c",4);
    rect(363,line-15,1.08*r.barPct,9,ink,4);
    text(r.valueText,685,line,27,ink,true,true,202);
    line+=65;
  }
  if(m.showTransfersBox){
    text(m.transfers.length ? "积分流向（共 "+m.totalTransferCount+" 条）" : "积分流向 · 本场无记录",59,line+21,29,cream,true);
    line+=76;
    for(const tr of m.transfers) {
      text(tr.fromName,59,line,25,paper,false,false,161);
      text("→",225,line,27,cream);
      text(tr.toName,263,line,25,paper,false,false,185);
      text(tr.amountText,685,line,25,cream,false,true,208);
      line+=46;
    }
  }
  text("你的功能盒   ·   相聚记分",46,h-49,25,cream,true);
  text("好友对战",704,h-49,24,cream,false,true);
}
function getCanvas(page) {
  return new Promise((resolve,reject) => page.createSelectorQuery().select("#atelierReport")
    .fields({ node:true }).exec(r => r?.[0]?.node ? resolve(r[0].node) : reject(Error("canvas missing"))));
}
function decode(canvas,path) {
  return new Promise((resolve,reject) => {
    if (!path) return reject(Error("asset unavailable"));
    const source=canvas.createImage();
    const timeout = setTimeout(() => reject(Error("decode timeout")),5000);
    source.onload = () => { clearTimeout(timeout); resolve(source); };
    source.onerror = () => { clearTimeout(timeout); reject(Error("decode failed")); };
    source.src = path;
  });
}
function save(path) {
  wx.saveImageToPhotosAlbum({ filePath:path,
    success() { wx.showToast({title:"战报已保存",icon:"none"}); },
    fail(err) {
      if (/cancel/i.test(err?.errMsg)) return;
      if (/auth|deny|authorize/i.test(err?.errMsg)) return wx.showModal({title:"需要相册权限",
        content:"请在设置中允许保存图片，再保存这份战报。",confirmText:"去设置",
        success:r=>{if(r.confirm)wx.openSetting?.({});}});
      wx.showToast({title:"保存失败，请重试",icon:"none"});
    },
  });
}
const posterMethods={
  openAtelierPoster(){
    if (!this.data.atExtras || !this.room?.final || !this.data.final?.personal || this.data.atAccess!=="visible" || !this.api.token) return;
    this.setData({ sheet:"atelier", atTab:"report", atIssue:"", atFilm:null, atLoading:true, atPreview:"" },
      () => this.renderAtelierPoster());
    this.readAtelier(true);
  },
  changeAtelierPoster(e){
    if (this.data.atTab!=="report") return;
    const { edition, field }=e.currentTarget.dataset;
    const patch={atPreview:""};
    if(field==="money") Object.assign(patch,{atMoney:e.detail.value,atFlow:false});
    else if(field==="flow"&&this.data.atMoney)patch.atFlow=e.detail.value;
    else if(editions[edition])patch.atEdition=Number(edition);
    else return;
    this._atPosterRender=null;
    this.setData(patch,()=>this.renderAtelierPoster());
  },
  renderAtelierPoster(){
    const { atEdition:i,final,atMoney,atFlow }=this.data;
    if(!final)return;
    const mark=this._atPosterRender={};
    const active=()=>this._atPosterRender===mark && this.data.sheet==="atelier" && this.data.atTab==="report";
    this.setData({atPreview:"",atReportError:false});
    // Serialise use of the native canvas. A stale render must never restore
    // hidden coin amounts after either privacy switch has changed.
    this._atExport=(this._atExport || Promise.resolve()).then(async()=>{
      if(!active())return;
      const m=report(final,atMoney,atFlow);
      const [canvas,path]=await Promise.all([getCanvas(this),loadAsset("atelier/folio-record.png")]);
      if(!active())return;
      const image=await decode(canvas,path);
      if(!active())return;
      const scale=2;
      canvas.width=m.width*scale;canvas.height=m.height*scale;
      const c=canvas.getContext("2d");
      c.scale(scale,scale);paint(c,m,image,i);
      const file=await new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvas,fileType:"png",
        destWidth:m.width*scale,destHeight:m.height*scale,success:r=>resolve(r.tempFilePath),fail:reject}));
      if(active())this.setData({atPreview:file});
    }).catch(()=>{if(active())this.setData({atReportError:true});});
    return this._atExport;
  },
  deliverAtelierPoster(e){
    const {atPreview:path,atPoster,atTab,sheet,atAccess}=this.data;
    if (!path || !atPoster || sheet!=="atelier" || atTab!=="report" || atAccess!=="visible" || !this.room?.final || !this.live()) return;
    if (e.currentTarget.dataset.action==="save") return save(path);
    if (!wx.showShareImageMenu) return wx.showToast({title:"请先保存后转发",icon:"none"});
    wx.showShareImageMenu({path,fail(err){if(!/cancel/i.test(err?.errMsg))wx.showToast({title:"转发失败，请重试",icon:"none"});}});
  },
  openClassicPoster(){
    this.dismiss();
    this.poster();
  },
};
module.exports={posterData,posterMethods,report,paint};
