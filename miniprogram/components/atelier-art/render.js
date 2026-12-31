const jewels = require("./jewels");
const labels = require("./labels");
const { cover } = require("../../utils/atelier-art/brush");
const toolSlots = {
  notebook: ["letters",0], trip: ["letters",1], ledger: ["letters",2], people: ["letters",3],
  meetup: ["journeys",0], picnic: ["journeys",1], year: ["journeys",2], rank: ["journeys",3],
  week: ["treasury",0], month: ["treasury",1], set: ["treasury",2], poster: ["record",0],
};
function slot(id) {
  if (/^tool-poster-[0-3]$/.test(id)) return ["record", Number(id.slice(-1))];
  return toolSlots[id.split("-").pop()];
}
const tools = {
  files(_, id) { return ["folio-" + slot(id)[0]]; },
  create({cv, images, id, motion}) {
    const index = slot(id)[1], w=cv.width, h=cv.height;
    return { moving: motion, draw(c,t) {
      cover(c,images[0],0,0,w,h,2,2,index);
      if (!motion) return;
      // Only the gilding and the outer 8% take the moving glint.
      const angle=t*.48;
      c.globalCompositeOperation="screen";
      for(let i=0;i<6;i++) {
        const a=angle+i*Math.PI/3;
        const x=w*(.5+.46*Math.cos(a)/Math.max(.001,Math.abs(Math.cos(a)),Math.abs(Math.sin(a))));
        const y=h*(.5+.46*Math.sin(a)/Math.max(.001,Math.abs(Math.cos(a)),Math.abs(Math.sin(a))));
        const r=w*.014*(1+.25*Math.sin(a*5));
        const g=c.createRadialGradient(x,y,0,x,y,r);
        g.addColorStop(0,"#fff9deae");g.addColorStop(1,"#ffcc7500");
        c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
      }
    }};
  },
};
function painter(kind,id) {
  switch(kind) {
    case "frame": case "card": return jewels;
    case "setting": return Object.prototype.hasOwnProperty.call(jewels.frames,id) ? jewels : labels;
    case "nick": case "bubble": case "box": return labels;
    case "gift": return require("./gifts");
    case "entry": case "win": return require("./dress");
    case "game": return require("../../utils/atelier-art/games");
    case "table": return Number(id)===7 ? require("./pond") : require("./scenes");
    case "tool": return tools;
    default: throw Error("Unknown artwork");
  }
}
function back(id) {
  const n=Number(id);
  if (n===7) return {src:"atelier/silk.png",style:"width:100%;height:100%"};
  if (!Number.isInteger(n)||n<1||n>12) return null;
  const i=n<7?n-1:n-8;
  return {src:"atelier/decks-"+(n<7?"porcelain":"midnight")+".png",
    style:"width:302%;height:202%;left:"+(-1-100*(i%3))+"%;top:"+(-1-100*Math.floor(i/3))+"%"};
}
module.exports={painter,back};
