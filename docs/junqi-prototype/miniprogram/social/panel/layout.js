// 棋桌只覆盖聊天和按钮区域。全部道具展开后给回合提醒和动画预览留出空间。
function railOffset(rail, top) {
  return Math.round(Math.max(0, Math.min(rail.travel, top * rail.ratio)));
}
function panelSize({mode, tab, quick, library, pairs}) {
  const {windowHeight:h, windowWidth:w, screenHeight, safeArea} = wx.getWindowInfo();
  const safe = safeArea && screenHeight ? Math.max(0,screenHeight-safeArea.bottom) : 0;
  const total = Math.floor(Math.max(216+safe,Math.min(h-154,h*.71,530+safe)));
  const body = total-safe, tiny = body<265, short = body<326;
  const compact = mode==="quick", mini = h<=640 ? 104 : h<=700 ? 110 : 119;
  const count = Math.max(4, quick.length);
  const grip = compact ? 8 : tiny ? 9 : short ? 11 : 15;
  const head = compact ? (h<=700 ? 30 : 34) : tiny ? 32 : short ? 35 : 41;
  const bar = tiny ? 30 : short ? 33 : 39;
  const foot = tiny ? 42 : short ? 49 : 57;
  const room = body-grip-head-bar-foot-8;
  const rows = room<132 && tab!=="组合技" ? 1 : body>=436 ? 3 : 2;
  const cell = Math.floor(room/rows*2)/2;
  const icon = compact ? Math.min(mini-grip-head-43,(w-19)/count-5) : Math.min(cell-41,w*.158,61);
  const art = Math.max(23,Math.floor(icon));
  const label = tiny ? 11 : short ? 12 : 13.5;
  const sizes = `--safe:${safe}px;--mini:${mini}px;--total:${total}px;--head:${head}px;--grip:${grip}px;--bar:${bar}px;--foot:${foot}px;--cellH:${cell}px;--art:${art}px;--label:${label}px;--count:${count}`;
  let rail = null;
  if (mode==="all") {
    const content = tab==="组合技" ? (Math.min(84,Math.max(61,cell*.8))+1)*pairs.length-1 :
      Math.ceil(library.length/4)*cell;
    if (room>20 && content>room+1) {
      const height = Math.max(20,Math.round(room*room/content));
      const travel = room-height;
      rail = { height, travel, ratio:travel/(content-room) };
    }
  }
  return {sizes,short,tiny,rail,railTop:0,sheetHeight:total};
}
module.exports = { panelSize, railOffset };
