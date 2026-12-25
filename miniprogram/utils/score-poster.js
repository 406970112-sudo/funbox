const { rankedSettlementRows } = require("./score-visuals");

const POSTER_WIDTH = 750;

const POSTER_THEMES = {
  blue: {
    key: "blue",
    label: "经典爽蓝",
    bgStops: ["#254df5", "#1d39b8", "#12247a"],
    glow: "rgba(255, 255, 255, 0.22)",
    tagBg: "rgba(255, 255, 255, 0.18)",
    mvpBg: "rgba(254, 243, 199, 0.22)",
    mvpBorder: "rgba(253, 224, 71, 0.5)",
    mvpAccent: "#fde047",
    transferBg: "rgba(255, 255, 255, 0.12)",
    transferBorder: "rgba(255, 255, 255, 0.18)",
    textMain: "#ffffff",
    textSub: "rgba(255, 255, 255, 0.78)",
  },
  gold: {
    key: "gold",
    label: "雀神流金",
    bgStops: ["#432818", "#7c3f14", "#b45309"],
    glow: "rgba(253, 224, 71, 0.22)",
    tagBg: "rgba(253, 224, 71, 0.18)",
    mvpBg: "rgba(254, 243, 199, 0.24)",
    mvpBorder: "rgba(253, 224, 71, 0.6)",
    mvpAccent: "#fef08a",
    transferBg: "rgba(255, 255, 255, 0.12)",
    transferBorder: "rgba(253, 224, 71, 0.26)",
    textMain: "#ffffff",
    textSub: "rgba(255, 247, 237, 0.8)",
  },
  dark: {
    key: "dark",
    label: "极夜霓虹",
    bgStops: ["#111827", "#1e293b", "#0f172a"],
    glow: "rgba(96, 165, 250, 0.22)",
    tagBg: "rgba(148, 163, 184, 0.2)",
    mvpBg: "rgba(245, 158, 11, 0.18)",
    mvpBorder: "rgba(251, 191, 36, 0.52)",
    mvpAccent: "#fbbf24",
    transferBg: "rgba(148, 163, 184, 0.12)",
    transferBorder: "rgba(148, 163, 184, 0.24)",
    textMain: "#f8fafc",
    textSub: "rgba(226, 232, 240, 0.75)",
  },
};

function gameBadgeText(gameType, battle) {
  if (gameType === "holdem") return "德州扑克 · 已结算";
  if (gameType === "sangong") return "比三公 · 已结算";
  if (gameType === "sichuan") return "四川麻将 · 已结算";
  if (gameType === "mahjong") return "麻将记分 · 已结算";
  if (gameType === "zhajinhua") return battle ? "扑克计分 · 已结算" : "炸金花记分 · 已结算";
  return "通用计分 · 已结算";
}

function formatSettledTime(room) {
  const raw = (room && (room.settledAt || room.updatedAt || room.createdAt)) || "";
  const d = raw ? new Date(raw) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

function countRounds(room) {
  if (!room) return 0;
  if (room.gameType === "sichuan") return room.handCount || room.rounds?.length || 0;
  if (room.gameType === "holdem" || room.pointsMatch) return room.handCount || 0;
  if (Array.isArray(room.zhaJinHuaHands) && room.zhaJinHuaHands.length) {
    return room.zhaJinHuaHands.filter((h) => h && h.status !== "cancelled").length;
  }
  if (Array.isArray(room.giftBatches) && room.giftBatches.length) {
    return room.giftBatches.filter((b) => b && b.kind !== "reversal" && !b.reversesBatchId).length;
  }
  if (Array.isArray(room.rounds) && room.rounds.length) return room.rounds.length;
  return 0;
}

function deriveCommentary(rows) {
  if (!rows || !rows.length) return "旗鼓相当，下次再战";
  const top = rows[0];
  const second = rows[1];
  const maxAbs = Math.max(...rows.map((r) => Math.abs(Number(r.totalPoints) || 0)), 0);
  if (maxAbs === 0) return "和气生财，全场平局收官";
  if (top && top.totalPoints > 0 && second && second.totalPoints > 0) {
    if (top.totalPoints === second.totalPoints) return "平分秋色，并列领先";
    if (top.totalPoints >= second.totalPoints * 2) return "手气拉满，一骑绝尘";
    return "势均力敌，险胜登顶";
  }
  if (top && top.totalPoints > 0) return "独领风骚，全场焦点";
  return "有来有往，开心最重要";
}

function buildPosterModel({
  room = null,
  settlementRows = [],
  settlementTransfers = [],
  settlementRateText = "",
  options = {},
} = {}) {
  // 线下记分也使用 zhajinhua，只有好友对战会传入分包头像和皇冠。
  const gameType = room?.gameType;
  const holdem = gameType === "holdem";
  const sichuan = gameType === "sichuan";
  const poker = gameType === "zhajinhua" || gameType === "sangong" || holdem;
  const pointsMatch = (poker || sichuan) && !!room.pointsMatch;
  const scoreOnly = holdem || sichuan || pointsMatch;
  const anonymous = sichuan && room.anonymous;
  const showTransfers = options.showTransfers !== false;
  const showMoney = !scoreOnly && options.showMoney !== false;
  const championTitle = gameType === "mahjong" || sichuan ? "雀神" : poker ? "赌神" : "";
  const battle = (poker || sichuan) && !anonymous && room.battle;
  const balances = Array.isArray(settlementRows) ? settlementRows : [];
  // 积分赛按剩余积分排好名次，海报只接收净分，不能据此重新排名。
  const rowsSource = battle || scoreOnly ? balances : rankedSettlementRows(gameType, balances);
  // A Sichuan points table can include the current wallet balance as totalPoints.
  const publicScore = row => Number(sichuan ? row.net ?? row.totalPoints : row.totalPoints) || 0;
  const maxAbsPoints = Math.max(1, ...rowsSource.map(row => Math.abs(publicScore(row))));

  const rows = (gameType === "holdem" ? rowsSource : rowsSource.slice(0, 12)).map((row, idx) => {
    const pts = publicScore(row);
    const cents = scoreOnly ? 0 : Number(row.amountCents) || 0;
    const barPct = pts === 0 ? 6 : Math.max(12, Math.round((Math.abs(pts) / maxAbsPoints) * 100));
    const scoreText = !sichuan && row.scoreText != null ? String(row.scoreText) : (pts > 0 ? `+${pts}` : String(pts));
    let amountText = row.amountText || (cents === 0 ? "0.00 金币" : `${cents > 0 ? "+" : "-"}${(Math.abs(cents) / 100).toFixed(2)} 金币`);
    if (championTitle && cents > 0 && !amountText.startsWith("+")) amountText = "+" + amountText;
    return {
      rank: scoreOnly ? row.rank || idx + 1 : idx + 1,
      name: anonymous ? "玩家 " + (idx + 1) : String(row.name || "玩家"),
      totalPoints: pts,
      ...(scoreOnly ? {} : { amountCents: cents, amountText }),
      scoreText: `${scoreText} 分`,
      valueText: showMoney ? amountText : `${scoreText} 分`,
      positive: pts > 0 || cents > 0,
      negative: pts < 0 || cents < 0,
      barPct,
    };
  });

  const tied = scoreOnly && rows[1]?.rank === 1;
  const mvpCandidate = rows[0] && (scoreOnly || rows[0].totalPoints > 0 || (!battle && rows[0].amountCents > 0)) ? rows[0] : null;
  const commentary = pointsMatch ? (tied ? "平分秋色，并列领先" : "本场第 1 名") : deriveCommentary(rows);
  const transfers = showTransfers && showMoney && Array.isArray(settlementTransfers)
    ? settlementTransfers.slice(0, 8).map((t) => ({
      fromName: String(t.fromName || "玩家"),
      toName: String(t.toName || "玩家"),
      amountText: String(t.amountText || ""),
    }))
    : [];

  const roundCount = countRounds(room);
  const metaParts = [`${rowsSource.length || 0} 位玩家`];
  if (roundCount > 0) metaParts.push(`共 ${roundCount} ${holdem ? "手" : poker || sichuan ? "局" : "笔"}`);
  if (showMoney && settlementRateText) metaParts.push(`1分 = ${settlementRateText}`);

  // Calculate dynamic canvas height (width = 750)
  let h = 196; // top badge + title + meta
  if (mvpCandidate) h += 136;
  h += 56 + rows.length * 64 + 28; // standings board
  if (transfers.length > 0) {
    h += 62 + transfers.length * 44 + 24;
  } else if (showTransfers && showMoney) {
    h += 92;
  }
  h += 136; // footer + bottom padding

  return {
    ...(battle ? { battle } : {}),
    ...(holdem ? { holdem: true } : {}),
    championTitle,
    width: POSTER_WIDTH,
    height: Math.max(760, h),
    gameTag: pointsMatch ? (sichuan ? "四川麻将" : holdem ? "德州扑克" : gameType === "sangong" ? "比三公" : "炸金花") + " · 积分赛" : gameBadgeText(gameType, battle),
    roomTitle: anonymous ? "四川麻将战报" : String((room && room.name) || "你的功能盒 · 牌局战报"),
    dateText: formatSettledTime(room),
    metaLine: metaParts.join(" · "),
    commentary,
    mvp: pointsMatch && mvpCandidate ? {
      name: tied ? "并列第一" : mvpCandidate.name,
      primaryValue: tied ? rows.filter(row => row.rank === 1).length + " 人" : mvpCandidate.scoreText,
      secondaryValue: tied ? "并列榜首" : "本场净分",
      initial: tied || room.anonymous ? (sichuan ? "麻" : "♠") : "",
    } : mvpCandidate
      ? {
        name: tied ? "并列第一" : mvpCandidate.name,
        primaryValue: showMoney ? mvpCandidate.amountText : mvpCandidate.scoreText,
        secondaryValue: tied ? "并列最高净分" : showMoney ? mvpCandidate.scoreText : "本场净胜领先",
      }
      : null,
    rows,
    transfers,
    showTransfersBox: showTransfers && showMoney,
    totalTransferCount: !scoreOnly && Array.isArray(settlementTransfers) ? settlementTransfers.length : 0,
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  // 部分真机 Canvas 会把变体选择符画成方框，测宽和绘制都用去掉它们的文本。
  const str = String(text || "").replace(/[\uFE0E\uFE0F]/g, "");
  if (!ctx || typeof ctx.measureText !== "function") return str;
  if (ctx.measureText(str).width <= maxWidth) return str;
  let out = "";
  for (const ch of Array.from(str)) {
    if (ctx.measureText(`${out}${ch}…`).width > maxWidth) break;
    out += ch;
  }
  return `${out}…`;
}

function transferNames(ctx, transfer, maxWidth) {
  const arrow = "  →  ";
  const available = maxWidth - ctx.measureText(arrow).width;
  // 给双方各留半行，短昵称剩下的空间让给另一方。
  const fromWidth = Math.max(available / 2, available - ctx.measureText(transfer.toName).width);
  const from = truncateText(ctx, transfer.fromName, fromWidth);
  const to = truncateText(ctx, transfer.toName, available - ctx.measureText(from).width);
  return from + arrow + to;
}

function championGold(ctx, y, height) {
  const gold = ctx.createLinearGradient(0, y, 0, y + height);
  gold.addColorStop(0, "#ffe687");
  gold.addColorStop(0.46, "#ffd152");
  gold.addColorStop(1, "#ffb127");
  return gold;
}

// 记分页在主包，直接绘制头像框，首次分享无需加载好友对战分包。
function drawCrown(ctx, x, y) {
  ctx.fillStyle = championGold(ctx, y - 42, 28);
  ctx.beginPath();
  ctx.moveTo(x - 34, y - 27);
  ctx.lineTo(x - 22, y - 27);
  ctx.lineTo(x - 19, y - 39);
  ctx.lineTo(x - 10, y - 32);
  ctx.lineTo(x, y - 40);
  ctx.lineTo(x + 2, y - 23);
  ctx.lineTo(x - 24, y - 12);
  ctx.closePath();
  ctx.fill();
  for (const [dx, dy] of [[-34, -27], [-19, -39], [0, -40]]) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#df4716";
  ctx.beginPath();
  ctx.arc(x - 14, y - 26, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawChampionPortrait(ctx, model, assets, x, y) {
  const avatar = assets.avatarImage;
  ctx.beginPath();
  ctx.arc(x, y, 30, 0, Math.PI * 2);
  if (avatar && avatar.width && avatar.height) {
    const side = Math.min(avatar.width, avatar.height);
    ctx.save();
    ctx.clip();
    ctx.drawImage(avatar, (avatar.width - side) / 2, (avatar.height - side) / 2, side, side, x - 30, y - 30, 60, 60);
    ctx.restore();
  } else {
    ctx.fillStyle = "#fff1c5";
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 26px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = "#713501";
    ctx.fillText(model.battle?.initial || model.mvp.initial || (model.holdem && !model.battle ? "♠" : Array.from(model.mvp.name)[0]), x, y);
  }
  if (assets.frameImage) {
    ctx.drawImage(assets.frameImage, x - 40, y - 45, 80, 80);
  } else {
    ctx.strokeStyle = "#ffcf57";
    ctx.lineWidth = 4;
    ctx.stroke();
    drawCrown(ctx, x, y);
  }
}

function drawBadgeTile(ctx, x, y) {
  roundRectPath(ctx, x - 10, y - 12, 20, 24, 4);
  ctx.fillStyle = "#fffbeb";
  ctx.fill();
  ctx.strokeStyle = "#945016";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = "bold 17px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = "#c02319";
  ctx.fillText("中", x, y);
}

function drawBadgeSpade(ctx, x, y) {
  ctx.beginPath();
  ctx.moveTo(x, y - 11);
  ctx.bezierCurveTo(x - 3, y - 6, x - 10, y - 3, x - 10, y + 2);
  ctx.bezierCurveTo(x - 10, y + 7, x - 4, y + 9, x - 1, y + 4);
  ctx.bezierCurveTo(x - 1, y + 7, x - 3, y + 9, x - 5, y + 10);
  ctx.lineTo(x + 5, y + 10);
  ctx.bezierCurveTo(x + 3, y + 9, x + 1, y + 7, x + 1, y + 4);
  ctx.bezierCurveTo(x + 4, y + 9, x + 10, y + 7, x + 10, y + 2);
  ctx.bezierCurveTo(x + 10, y - 3, x + 3, y - 6, x, y - 11);
  ctx.closePath();
  ctx.fill();
}

function drawChampion(ctx, model, theme, assets, x, y, width) {
  const { mvp, commentary } = model;
  const height = 120;
  roundRectPath(ctx, x, y, width, height, 22);
  ctx.fillStyle = theme.mvpBg;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffdc75";
  ctx.stroke();
  drawChampionPortrait(ctx, model, assets, x + 52, y + height / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "24px sans-serif";
  ctx.fillStyle = "#fff8bb";
  ctx.fillText("✦", x + width - 38, y);

  // 先给数值和称号留位，长昵称只在剩余空间里省略。
  const right = x + width - 22;
  const nameX = x + 98;
  const badgeW = 100;
  const maxValueWidth = 268;
  ctx.font = "bold 34px -apple-system, PingFang SC, sans-serif";
  ctx.textAlign = "right";
  ctx.fillStyle = theme.mvpAccent;
  const valueWidth = Math.min(maxValueWidth, ctx.measureText(mvp.primaryValue).width);
  ctx.fillText(mvp.primaryValue, right, y + 44, maxValueWidth);
  ctx.font = "600 21px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = theme.textSub;
  ctx.fillText(mvp.secondaryValue, right, y + 84);
  ctx.textAlign = "left";
  ctx.fillText(commentary, nameX, y + 84);
  ctx.font = "bold 29px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = theme.textMain;
  const name = truncateText(ctx, mvp.name, right - nameX - valueWidth - badgeW - 28);
  ctx.fillText(name, nameX, y + 44);

  const badgeX = nameX + ctx.measureText(name).width + 10;
  roundRectPath(ctx, badgeX, y + 24, badgeW, 40, 20);
  ctx.fillStyle = championGold(ctx, y + 24, 40);
  ctx.fill();
  ctx.textAlign = "center";
  if (model.championTitle === "雀神") drawBadgeTile(ctx, badgeX + 22, y + 44);
  else {
    ctx.fillStyle = "#713501";
    drawBadgeSpade(ctx, badgeX + 22, y + 44);
  }
  ctx.fillStyle = "#713501";
  ctx.font = "bold 24px -apple-system, PingFang SC, sans-serif";
  ctx.fillText(model.championTitle, badgeX + 63, y + 44);
  return height + 18;
}

function drawPosterOnCanvas(ctx, model, themeKey = "blue", assets = {}) {
  const theme = POSTER_THEMES[themeKey] || POSTER_THEMES.blue;
  const championLayout = !!model.championTitle;
  const W = model.width || POSTER_WIDTH;
  const H = model.height || 920;

  // 1. Background gradient
  const grad = ctx.createLinearGradient(0, 0, W * 0.4, H);
  grad.addColorStop(0, theme.bgStops[0]);
  grad.addColorStop(0.55, theme.bgStops[1]);
  grad.addColorStop(1, theme.bgStops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Decorative glow circle top-right
  const glow = ctx.createRadialGradient(W - 80, 60, 10, W - 80, 60, 260);
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(W - 360, 0, 360, 360);

  const padX = championLayout ? 30 : 44;
  let y = padX;

  // 2. Top row: game badge & timestamp
  ctx.font = "bold 22px -apple-system, PingFang SC, sans-serif";
  const tagText = model.gameTag;
  const tagW = Math.min(340, ctx.measureText(tagText).width + 36);
  roundRectPath(ctx, padX, y, tagW, 42, 21);
  ctx.fillStyle = theme.tagBg;
  ctx.fill();
  ctx.fillStyle = theme.textMain;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(tagText, padX + 18, y + 21);

  if (model.dateText) {
    ctx.font = "600 22px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textSub;
    ctx.textAlign = "right";
    ctx.fillText(model.dateText, W - padX, y + 21);
  }
  y += championLayout ? 60 : 66;

  // 3. Room title & meta line
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = championLayout ? "bold 38px -apple-system, PingFang SC, sans-serif" : "bold 42px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = theme.textMain;
  ctx.fillText(truncateText(ctx, model.roomTitle, W - padX * 2), padX, y);
  y += 56;

  ctx.font = "500 23px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = theme.textSub;
  ctx.fillText(truncateText(ctx, model.metaLine, W - padX * 2), padX, y);
  y += 44;

  // 4. MVP Spotlight Box
  if (championLayout && model.mvp) {
    y += drawChampion(ctx, model, theme, assets, padX, y, W - padX * 2);
  } else if (model.mvp) {
    const boxH = 114;
    roundRectPath(ctx, padX, y, W - padX * 2, boxH, 26);
    ctx.fillStyle = theme.mvpBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.mvpBorder;
    ctx.stroke();

    // Crown circle
    ctx.beginPath();
    ctx.arc(padX + 48, y + boxH / 2, 28, 0, Math.PI * 2);
    ctx.fillStyle = "#f59e0b";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 26px -apple-system, PingFang SC, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("榜", padX + 48, y + boxH / 2 + 1);

    // Name + badge
    const nameX = padX + 94;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = "bold 30px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textMain;
    const mvpName = truncateText(ctx, model.mvp.name, 220);
    ctx.fillText(mvpName, nameX, y + 22);

    const badgeX = nameX + ctx.measureText(mvpName).width + 12;
    roundRectPath(ctx, badgeX, y + 24, 108, 30, 15);
    ctx.fillStyle = "#ea580c";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 19px -apple-system, PingFang SC, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("本场榜首", badgeX + 54, y + 39);

    // Commentary
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = "500 22px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textSub;
    ctx.fillText(truncateText(ctx, model.commentary, 340), nameX, y + 66);

    // Value right
    ctx.textAlign = "right";
    ctx.font = "bold 36px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.mvpAccent;
    ctx.fillText(model.mvp.primaryValue, W - padX - 22, y + 22);
    ctx.font = "600 21px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textSub;
    ctx.fillText(model.mvp.secondaryValue, W - padX - 22, y + 68);

    y += boxH + 22;
  }

  // 5. Standings Card
  const boardH = 56 + model.rows.length * 64 + 14;
  roundRectPath(ctx, padX, y, W - padX * 2, boardH, 28);
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = "bold 24px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("本场战绩榜", padX + 26, y + 20);

  const barX = padX + (championLayout ? 202 : 236);
  let barW = 216;
  if (championLayout) {
    ctx.font = "bold 26px -apple-system, PingFang SC, sans-serif";
    const widest = Math.max(112, ...model.rows.map((row) => ctx.measureText(row.valueText).width));
    barW = W - padX - 38 - barX - Math.min(270, widest);
  }
  let rowY = y + 62;
  model.rows.forEach((row, idx) => {
    const centerY = rowY + 26;
    const top = row.rank === 1 && (!championLayout || !!model.mvp);
    const green = model.holdem ? row.positive : row.negative;
    if (championLayout && top) {
      const tint = ctx.createLinearGradient(padX, rowY, W - padX, rowY);
      tint.addColorStop(0, "#ffe8ab");
      tint.addColorStop(0.64, "#fff9e6");
      tint.addColorStop(1, "#fff0c6");
      roundRectPath(ctx, padX + 10, centerY - 29, W - 2 * padX - 20, 58, 14);
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.strokeStyle = "#efc666";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    // Rank badge
    ctx.beginPath();
    ctx.arc(padX + 42, centerY, 17, 0, Math.PI * 2);
    ctx.fillStyle = top ? (championLayout ? championGold(ctx, centerY - 17, 34) : "#fef3c7") : "#eef2f8";
    ctx.fill();
    ctx.fillStyle = top ? (championLayout ? "#793900" : "#b45309") : "#64748b";
    ctx.font = "bold 20px -apple-system, PingFang SC, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(row.rank), padX + 42, centerY + 1);

    // Player name
    ctx.textAlign = "left";
    ctx.font = "bold 25px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = "#172139";
    ctx.fillText(truncateText(ctx, row.name, championLayout ? 116 : 150), padX + 74, centerY);

    // Progress bar
    const barH = 12;
    roundRectPath(ctx, barX, centerY - barH / 2, barW, barH, 6);
    ctx.fillStyle = "#eef2f8";
    ctx.fill();
    const fillW = Math.max(12, Math.round((barW * row.barPct) / 100));
    roundRectPath(ctx, barX, centerY - barH / 2, fillW, barH, 6);
    if (championLayout) {
      const bar = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
      bar.addColorStop(0, green ? "#34d399" : "#f97316");
      bar.addColorStop(1, green ? "#10b981" : "#ef4444");
      ctx.fillStyle = bar;
    } else {
      ctx.fillStyle = row.negative ? "#10b981" : "#ef4444";
    }
    ctx.fill();

    // Score / Amount text
    ctx.textAlign = "right";
    ctx.font = "bold 26px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = green ? "#059669" : row.positive || row.negative ? "#dc2626" : "#475569";
    if (championLayout) ctx.fillText(row.valueText, W - padX - 26, centerY, 270);
    else ctx.fillText(row.valueText, W - padX - 26, centerY);

    if (idx < model.rows.length - 1) {
      ctx.fillStyle = "#edf1f8";
      ctx.fillRect(padX + 26, rowY + 58, W - padX * 2 - 52, 2);
    }
    rowY += 64;
  });

  y += boardH + 22;

  // 6. Transfer Suggestions
  if (model.showTransfersBox) {
    const trH = model.transfers.length > 0 ? 58 + model.transfers.length * 44 + 14 : 76;
    roundRectPath(ctx, padX, y, W - padX * 2, trH, 24);
    ctx.fillStyle = theme.transferBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.transferBorder;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = "bold 22px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textSub;
    const header = model.transfers.length > 0
      ? `积分流向（共 ${model.totalTransferCount} 条）`
      : "积分流向 · 本场无记录";
    ctx.fillText(header, padX + 24, y + 20);

    let ty = y + 58;
    model.transfers.forEach((tr) => {
      ctx.textAlign = "right";
      ctx.font = "bold 25px -apple-system, PingFang SC, sans-serif";
      ctx.fillStyle = theme.mvpAccent;
      const amountW = Math.min(270, ctx.measureText(tr.amountText).width);
      ctx.fillText(tr.amountText, W - padX - 24, ty, 270);
      ctx.font = "600 24px -apple-system, PingFang SC, sans-serif";
      ctx.fillStyle = theme.textMain;
      ctx.textAlign = "left";
      ctx.fillText(transferNames(ctx, tr, W - 2 * (padX + 24) - amountW - 18), padX + 24, ty);
      ty += 44;
    });
    y += trH + 22;
  }

  // 7. Brand Footer
  ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(W - padX, y);
  ctx.stroke();

  y += 22;
  const logoSize = 62;
  const logoX = padX;
  const logoY = y + 2;
  if (assets && assets.logoImage && typeof ctx.drawImage === "function") {
    ctx.save();
    roundRectPath(ctx, logoX, logoY, logoSize, logoSize, 15);
    ctx.clip();
    ctx.drawImage(assets.logoImage, logoX, logoY, logoSize, logoSize);
    ctx.restore();
    roundRectPath(ctx, logoX, logoY, logoSize, logoSize, 15);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    roundRectPath(ctx, logoX, logoY, logoSize, logoSize, 15);
    ctx.fillStyle = "#2d5bff";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 28px -apple-system, PingFang SC, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("盒", logoX + logoSize / 2, logoY + logoSize / 2 + 1);
  }

  const brandX = padX + logoSize + 18;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = "bold 28px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = theme.textMain;
  ctx.fillText("你的功能盒 · 相聚记分", brandX, y + 4);

  ctx.font = "500 20px -apple-system, PingFang SC, sans-serif";
  ctx.fillStyle = theme.textSub;
  ctx.fillText("微信搜一搜「你的功能盒」扫码开局", brandX, y + 40);

  // Brand Stamp right
  const stampW = 148;
  const stampH = 62;
  const stampX = W - padX - stampW;
  const stampY = y + 2;
  roundRectPath(ctx, stampX, stampY, stampW, stampH, 16);
  ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = theme.textSub;
  ctx.font = "600 17px -apple-system, PingFang SC, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("微信搜一搜", stampX + stampW / 2, stampY + 20);
  ctx.fillStyle = theme.textMain;
  ctx.font = "bold 21px -apple-system, PingFang SC, sans-serif";
  ctx.fillText("你的功能盒", stampX + stampW / 2, stampY + 44);
}

module.exports = {
  POSTER_WIDTH,
  POSTER_THEMES,
  buildPosterModel,
  drawPosterOnCanvas,
  deriveCommentary,
};
