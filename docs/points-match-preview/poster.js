// 移植自 miniprogram/utils/score-poster.js，保留扑克战报的三套配色与双倍高清画布。
(() => {
  "use strict";

  const POSTER_WIDTH = 750;

  const POSTER_THEMES = {
    blue: {
      bgStops: ["#254df5", "#1d39b8", "#12247a"],
      glow: "rgba(255, 255, 255, 0.22)",
      tagBg: "rgba(255, 255, 255, 0.18)",
      mvpBg: "rgba(254, 243, 199, 0.22)",
      mvpAccent: "#fde047",
      textMain: "#ffffff",
      textSub: "rgba(255, 255, 255, 0.78)",
    },
    gold: {
      bgStops: ["#432818", "#7c3f14", "#b45309"],
      glow: "rgba(253, 224, 71, 0.22)",
      tagBg: "rgba(253, 224, 71, 0.18)",
      mvpBg: "rgba(254, 243, 199, 0.24)",
      mvpAccent: "#fef08a",
      textMain: "#ffffff",
      textSub: "rgba(255, 247, 237, 0.8)",
    },
    dark: {
      bgStops: ["#111827", "#1e293b", "#0f172a"],
      glow: "rgba(96, 165, 250, 0.22)",
      tagBg: "rgba(148, 163, 184, 0.2)",
      mvpBg: "rgba(245, 158, 11, 0.18)",
      mvpAccent: "#fbbf24",
      textMain: "#f8fafc",
      textSub: "rgba(226, 232, 240, 0.75)",
    },
  };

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

  function championGold(ctx, y, height) {
    const gold = ctx.createLinearGradient(0, y, 0, y + height);
    gold.addColorStop(0, "#ffe687");
    gold.addColorStop(0.46, "#ffd152");
    gold.addColorStop(1, "#ffb127");
    return gold;
  }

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
      ctx.fillText(model.mvp.initial, x, y);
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
    ctx.fillStyle = "#713501";
    drawBadgeSpade(ctx, badgeX + 22, y + 44);
    ctx.font = "bold 24px -apple-system, PingFang SC, sans-serif";
    ctx.fillText(model.championTitle, badgeX + 63, y + 44);
    return height + 18;
  }

  function drawPosterOnCanvas(ctx, model, themeKey = "blue", assets = {}) {
    const theme = POSTER_THEMES[themeKey] || POSTER_THEMES.blue;
    const W = model.width || POSTER_WIDTH;
    const H = model.height || 920;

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

    const padX = 30;
    let y = padX;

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
    y += 60;

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = "bold 38px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textMain;
    ctx.fillText(truncateText(ctx, model.roomTitle, W - padX * 2), padX, y);
    y += 56;

    ctx.font = "500 23px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = theme.textSub;
    ctx.fillText(truncateText(ctx, model.metaLine, W - padX * 2), padX, y);
    y += 44;

    if (model.mvp) {
      y += drawChampion(ctx, model, theme, assets, padX, y, W - padX * 2);
    }

    const boardH = 56 + model.rows.length * 64 + 14;
    roundRectPath(ctx, padX, y, W - padX * 2, boardH, 28);
    ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    ctx.fill();

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = "bold 24px -apple-system, PingFang SC, sans-serif";
    ctx.fillStyle = "#64748b";
    ctx.fillText("本场战绩榜", padX + 26, y + 20);

    const barX = padX + 202;
    ctx.font = "bold 26px -apple-system, PingFang SC, sans-serif";
    const widest = Math.max(112, ...model.rows.map((row) => ctx.measureText(row.valueText).width));
    const barW = W - padX - 38 - barX - Math.min(270, widest);
    let rowY = y + 62;
    model.rows.forEach((row, idx) => {
      const centerY = rowY + 26;
      const top = row.rank === 1 && !!model.mvp;
      const green = model.holdem ? row.positive : row.negative;
      if (top) {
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
      ctx.fillStyle = top ? championGold(ctx, centerY - 17, 34) : "#eef2f8";
      ctx.fill();
      ctx.fillStyle = top ? "#793900" : "#64748b";
      ctx.font = "bold 20px -apple-system, PingFang SC, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(row.rank), padX + 42, centerY + 1);

      // Player name
      ctx.textAlign = "left";
      ctx.font = "bold 25px -apple-system, PingFang SC, sans-serif";
      ctx.fillStyle = "#172139";
      ctx.fillText(truncateText(ctx, row.name, 116), padX + 74, centerY);

      // Progress bar
      const barH = 12;
      roundRectPath(ctx, barX, centerY - barH / 2, barW, barH, 6);
      ctx.fillStyle = "#eef2f8";
      ctx.fill();
      const fillW = Math.max(12, Math.round((barW * row.barPct) / 100));
      roundRectPath(ctx, barX, centerY - barH / 2, fillW, barH, 6);
      const bar = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
      bar.addColorStop(0, green ? "#34d399" : "#f97316");
      bar.addColorStop(1, green ? "#10b981" : "#ef4444");
      ctx.fillStyle = bar;
      ctx.fill();

      // Net points
      ctx.textAlign = "right";
      ctx.font = "bold 26px -apple-system, PingFang SC, sans-serif";
      ctx.fillStyle = green ? "#059669" : row.positive || row.negative ? "#dc2626" : "#475569";
      ctx.fillText(row.valueText, W - padX - 26, centerY, 270);

      if (idx < model.rows.length - 1) {
        ctx.fillStyle = "#edf1f8";
        ctx.fillRect(padX + 26, rowY + 58, W - padX * 2 - 52, 2);
      }
      rowY += 64;
    });

    y += boardH + 22;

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

  // 使用结算页给出的名次。积分赛里净分相同不一定并列，第一名也未必净赢最多。
  function buildModel(rows, game, holdem, anonymous, completed, title, dateText) {
    const maxNet = Math.max(1, ...rows.map(row => Math.abs(row.net)));
    const standings = rows.map(({ name, rank, net }, i) => ({
      name: anonymous || !name ? '玩家 ' + (i + 1) : name,
      rank,
      positive: net > 0,
      negative: net < 0,
      valueText: (net > 0 ? '+' : '') + net + ' 分',
      barPct: net === 0 ? 6 : Math.max(12, Math.round(Math.abs(net) * 100 / maxNet)),
    }));
    const winner = standings[0];
    const leaders = standings.filter(row => row.rank === 1).length;
    const tied = leaders > 1;
    return {
      width: POSTER_WIDTH,
      height: Math.max(760, 416 + (winner ? 136 : 0) + standings.length * 64),
      holdem,
      gameTag: game + ' · 积分赛',
      dateText,
      roomTitle: anonymous || !title ? game + '战报' : title,
      metaLine: standings.length + ' 位玩家 · 共 ' + completed + (holdem ? ' 手' : ' 局'),
      championTitle: '赌神',
      mvp: winner && {
        initial: anonymous || tied ? '♠' : Array.from(winner.name)[0],
        name: tied ? '并列第一' : winner.name,
        primaryValue: tied ? leaders + ' 人' : winner.valueText,
        secondaryValue: tied ? '并列榜首' : '本场净分',
      },
      commentary: tied ? '平分秋色，并列领先' : '本场第 1 名',
      rows: standings,
    };
  }

  // 只把允许跨域绘制的图像放上画布。加载慢、断网或权限不足时仍可导出首字版。
  function loadImage(src) {
    return new Promise(resolve => {
      const image = new Image();
      const finish = result => {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), 1800);
      image.crossOrigin = 'anonymous';
      image.referrerPolicy = 'no-referrer';
      image.onload = () => finish(image);
      image.onerror = () => finish(null);
      image.src = src;
    });
  }

  window.mountPoster = function({ doc, root, rows, holdem, anonymous, completed, title, exited, asset, toast, onClose }) {
    const trigger = doc.activeElement;
    const game = holdem ? '德州扑克' : '炸金花';
    const now = new Date();
    const [month, day, hour, minute] = [now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()]
      .map(n => String(n).padStart(2, '0'));
    const dateText = month + '-' + day + ' ' + hour + ':' + minute;
    root.innerHTML = `
      <div class="poster-mask" tabindex="-1">
        <section class="poster-sheet" role="dialog" aria-modal="true" aria-labelledby="poster-title">
          <div class="poster-sheet-handle"></div>
          <div class="poster-sheet-head">
            <div>
              <div id="poster-title" class="poster-sheet-title">牌局战报海报</div>
              <div class="poster-sheet-sub">只分享名次和净分，可保存高清长图</div>
            </div>
            <button class="poster-close-btn" aria-label="关闭战报海报">×</button>
          </div>
          <div class="poster-theme-seg" role="group" aria-label="海报主题">
            <div class="poster-theme-thumb" aria-hidden="true"></div>
            <button class="poster-theme-tab" data-theme="blue">经典爽蓝</button>
            <button class="poster-theme-tab" data-theme="gold">赌神流金</button>
            <button class="poster-theme-tab" data-theme="dark">极夜霓虹</button>
          </div>
          <div class="poster-scroll">
            <canvas class="poster-image" role="img"></canvas>
            <button class="poster-option-row" role="switch">
              <span>隐藏昵称、头像和房名</span>
              <span class="poster-switch" aria-hidden="true"></span>
            </button>
          </div>
          <div class="poster-actions">
            <button class="poster-btn-primary" disabled>发给好友 / 微信群</button>
            <button class="poster-btn-secondary" disabled>保存图片</button>
          </div>
        </section>
      </div>`;
    const mask = root.firstElementChild;
    const get = name => mask.querySelector('.poster-' + name);
    const canvas = get('image'), hide = get('option-row');
    const tabs = [...mask.querySelectorAll('.poster-theme-tab')];
    const save = get('btn-secondary'), share = get('btn-primary');
    let theme = 'blue', file, revision = 0, sharing = false;
    const images = {};
    const live = () => mask.parentNode === root && mask.isConnected;

    // 可点击时已经备好与当前预览完全相同的 PNG，避免等待编码导致系统分享手势过期。
    function render() {
      const id = ++revision;
      file = null;
      save.disabled = share.disabled = true;
      hide.setAttribute('aria-checked', String(!!anonymous));
      tabs.forEach((tab, i) => {
        const active = theme === tab.dataset.theme;
        tab.setAttribute('aria-pressed', String(active));
        if (active) get('theme-thumb').style.transform = 'translateX(' + 100 * i + '%)';
      });
      const model = buildModel(rows, game, holdem, anonymous, completed, title, dateText);
      if (exited) {
        model.gameTag = game + ' · 离场时排名';
        model.championTitle = '暂列首位';
        model.commentary = '离场时第 1 名';
      }
      canvas.setAttribute('aria-label', [model.roomTitle, ...model.rows.map(row =>
        '第 ' + row.rank + ' 名 ' + row.name + ' ' + row.valueText)].join('，'));
      const draw = assets => {
        canvas.width = model.width * 2;
        canvas.height = model.height * 2;
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        drawPosterOnCanvas(ctx, model, theme, assets);
        canvas.toBlob(blob => {
          if (id !== revision || !live()) return;
          if (!blob) return toast('生成失败，请切换主题重试');
          file = new File([blob], game + '-积分赛战报-' + month + day + '-' + theme + '.png', { type: 'image/png' });
          save.disabled = share.disabled = false;
        }, 'image/png');
      };
      try {
        draw({ frameImage: images.frameImage, avatarImage: anonymous ? null : images.avatarImage });
      } catch {
        draw({});
      }
    }

    const close = () => {
      if (!live() || sharing) return;
      mask.remove();
      trigger?.focus({ preventScroll: true });
      onClose(anonymous);
    };
    get('close-btn').onclick = close;
    mask.onclick = e => { if (e.target === mask) close(); };
    mask.onkeydown = e => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key !== 'Tab') return;
      const buttons = [...mask.querySelectorAll('button:enabled')];
      if (e.shiftKey && (doc.activeElement === buttons[0] || doc.activeElement === mask)) {
        e.preventDefault();
        buttons.at(-1).focus();
      } else if (!e.shiftKey && doc.activeElement === buttons.at(-1)) {
        e.preventDefault();
        buttons[0].focus();
      }
    };
    tabs.forEach(tab => {
      tab.onclick = () => { theme = tab.dataset.theme; render(); };
    });
    hide.onclick = () => { anonymous = !anonymous; render(); };
    save.onclick = () => {
      if (!file) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(file);
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast('已请求下载高清战报');
    };
    share.onclick = async () => {
      if (!file || sharing) return;
      const data = { files: [file], title: game + '积分赛战报' };
      const unavailable = () => toast('此浏览器不支持分享图片，请先保存战报');
      sharing = true;
      try {
        if (!navigator.share || !navigator.canShare?.(data)) return unavailable();
        await navigator.share(data);
      } catch (e) {
        if (e.name !== 'AbortError' && live()) unavailable();
      } finally {
        sharing = false;
      }
    };
    render();
    mask.focus({ preventScroll: true });
    const preset = rows[0]?.presetKey;
    if (preset && rows[1]?.rank !== 1 && asset) {
      Promise.all([loadImage(asset(preset)), loadImage(asset('three-card/champion.png'))])
        .then(([avatarImage, frameImage]) => {
          if (!live() || (!avatarImage && !frameImage)) return;
          Object.assign(images, { avatarImage, frameImage });
          render();
        });
    }
  };
})();
