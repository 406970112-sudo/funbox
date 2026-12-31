// 只在滚动时更新滑块位移，不把整个道具库重新传到视图层。
function railOffset(rail, top) {
  return Math.round(Math.max(0,Math.min(rail.travel,top*rail.ratio)));
}

// 与 .turn-notice 的高度和底部间距对应。横屏麻将使用桌面坐标。
const noticeInset = ({turn,desk}) => turn ? (desk ? 40 : 56) : 0;

// 坐标、尺寸均用逻辑像素。牌桌的常用栏占原操作区，展开时以最下方玩家为上界。
function panelSize({board, xiangqi, mode, reply, tab, quick, desk, library, pairs, scrollTop, turn}, bounds) {
  const count = Math.max(4, quick.length);
  if (desk) return { sizes:'--safe:0px;--count:'+count, short:false, tiny:false, smallDock:false, rail:null };
  const {windowHeight:h, windowWidth:w, screenHeight, safeArea} = wx.getWindowInfo();
  const safe = safeArea && screenHeight ? Math.max(0,screenHeight-safeArea.bottom) : 0;
  const dock = bounds?.height || 132+safe;
  const available = (bounds?.bottom || h)-(bounds?.seat || 0)-noticeInset({turn});
  const space = board ? Math.min(h-154,h*.71,530+safe) : Math.min(available-8,h*.54,405+safe);
  // 多人桌的下排倒计时比普通短屏更靠下，不能强制撑到两行。
  const minimum = 221+safe;
  const total = Math.floor(Math.max(space, available>=minimum ? minimum : Math.min(dock,minimum)));
  const body = total-safe, tiny = body<265, short = body<326;
  const compact = mode==="quick", direct = !board && mode==="all" && tab!=="组合技";
  const replying = mode==="reply" && !reply?.trial;
  const demo = mode==="result" || (mode==="reply" && !!reply?.trial);
  const demoHeight = h<=705 ? 146 : 164;
  const fitHand = bounds?.handSpace != null;
  let mini = Math.max(120,Math.min(150,dock-safe)), smallDock = false;
  if (board) {
    // 象棋的己方头像在棋盘下方，常用和回敬只覆盖语音、操作栏及两行间距。
    mini = xiangqi || turn ? (h<=640 ? 112 : h<=700 ? 118 : 146) : (h<=700 && safe ? 146 : 153);
  } else if (fitHand) {
    // 仅金花和三公按牌角以下的净高度排版。展开的道具库仍按最下方座位计算。
    mini = Math.max(90,Math.min(demo ? demoHeight : 150,bounds.handSpace));
    smallDock = (compact && mini<120) || (replying && mini<134) || (demo && mini<demoHeight);
  }
  const snug = compact && smallDock;
  const grip = snug ? 6 : compact ? 9 : direct ? 10 : tiny ? 9 : short ? 11 : 15;
  const quickHead = snug ? Math.min(36,28+Math.floor((mini-90)/3)) : Math.min(42,mini-83);
  const head = compact ? quickHead : tiny ? 32 : short ? 35 : 41;
  const bar = tiny ? 30 : short ? 33 : 39;
  const foot = direct ? 0 : tiny ? 42 : short ? 49 : 57;
  const room = body-grip-head-bar-foot-8;
  const rows = room<132 && tab!=="组合技" ? 1 : (board && body>=436 || direct && body>=308) ? 3 : 2;
  const cell = Math.floor(room/rows*2)/2;
  // 除去拉手和标题后，紧凑栏为两行文字与间距留 34px，常规栏留 49px。
  const quickIcon = snug ? Math.min(35,mini-grip-head-34) :
    board || fitHand ? mini-grip-head-49 : Math.min(54,mini-87);
  const icon = compact ? Math.min(quickIcon,(w-19)/count-5)
    : direct ? Math.min(cell-37,w*.131,54) : Math.min(cell-41,w*.158,61);
  const art = Math.max(compact && fitHand ? 22 : 27,Math.floor(icon));
  const label = direct ? Math.min(12.5,w/29) : tiny ? 11 : short ? 12 : 13.5;
  const sizes = `--safe:${safe}px;--mini:${mini}px;--total:${total}px;--head:${head}px;--grip:${grip}px;--bar:${bar}px;--foot:${foot}px;--cellH:${cell}px;--art:${art}px;--label:${label}px;--count:${count}`;
  let rail = null;
  if (mode==="all") {
    const combos = tab==="组合技";
    const viewport = room - (combos && !board ? 4 : 0);
    const content = combos ? (Math.min(84,Math.max(61,cell*.8))+1)*pairs.length-1 :
      Math.ceil(library.length/(board ? 4 : 5))*cell;
    if (viewport>20 && content>viewport+1) {
      const height = Math.max(20,Math.round(viewport*viewport/content));
      const travel = viewport-height;
      rail = { height, travel, ratio:travel/(content-viewport) };
    }
  }
  const tray = compact ? mini : replying ? Math.min(mini,142) : smallDock ? mini : demoHeight;
  // 提醒可能在道具飞行中途出现，画布要随当前面板变化，不能沿用起飞时的手牌落点。
  const panel = mode==="all" ? total : tray+safe;
  const turnTop = turn ? Math.max(1,h-panel-noticeInset({turn})) : 0;
  return {sizes,short,tiny,smallDock,rail,railTop:rail ? railOffset(rail,scrollTop || 0) : 0,boardDock:board ? tray+safe : 0,turnTop};
}

function actionText(d,p,reply) {
  if (!p) return "选择道具";
  if (d.guest && (p.locked || p.usePrice)) return p.locked ? "登录后解锁" : "登录后发送";
  if (p.locked) return "解锁 · "+p.unlockPrice+" 积分";
  if (p.usePrice>d.balance) return d.board ? "积分不足，换道具" : "积分不足，换免费";
  if (!reply && d.cooling) return "稍后可发送";
  const label = reply ? "用"+p.brief+"回敬" : "发给"+d.name;
  return label+" · "+(p.usePrice ? p.usePrice+" 积分" : "免费");
}

function panelData(d,bounds) {
  const {reply,chosen,receipt} = d;
  return {
    ...panelSize(d,bounds),
    reactionLine:reply ? reply.line.slice(d.name.length).trim() : "",
    replyText:actionText(d,d.replyItem,true),
    primaryText:actionText(d,chosen,false),
    repeatable:!!(!d.board && d.mode==="quick" && receipt && chosen && receipt.id===chosen.id && !d.saved && !chosen.locked),
    walletChange:receipt?.price ? "−"+receipt.price+" 分" : "已送达",
  };
}

module.exports = {panelSize,panelData,railOffset,noticeInset};
