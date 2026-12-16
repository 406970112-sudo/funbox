const CAPTION_STYLES = [
  { id: "banner", label: "白边黑字" },
  { id: "stroke", label: "白字描边" },
  { id: "yellow", label: "醒目黄字" },
  { id: "red", label: "红字吐槽" },
];

const CAPTION_POSITIONS = [
  { id: "bottom", label: "底部" },
  { id: "top", label: "顶部" },
  { id: "both", label: "上下双行" },
];

const CAPTION_PHRASES = [
  "收到！",
  "已经麻了",
  "好的老板",
  "算我一个",
  "雀神附体",
  "马上到",
  "问题不大",
  "笑不活了",
];

const CANVAS_BASE_WIDTH = 720;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function estimateCharWidth(ch, fontSize) {
  return /[\u0000-\u00ff]/.test(ch) ? fontSize * 0.58 : fontSize;
}

function wrapCaptionLines(text, maxWidth, fontSize, measureWidth, maxLines = 2) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const measure = typeof measureWidth === "function"
    ? s => measureWidth(s)
    : s => Array.from(s).reduce((sum, ch) => sum + estimateCharWidth(ch, fontSize), 0);
  const lines = [];
  let current = "";
  for (const ch of Array.from(cleaned)) {
    const candidate = current + ch;
    if (measure(candidate) > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = candidate;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function computeCaptionLayout(options = {}) {
  const rawW = Number(options.imageWidth) || 640;
  const rawH = Number(options.imageHeight) || 640;
  const style = CAPTION_STYLES.some(item => item.id === options.style) ? options.style : "banner";
  const position = CAPTION_POSITIONS.some(item => item.id === options.position) ? options.position : "bottom";
  const fontSize = clamp(Math.round(Number(options.fontSize) || 38), 24, 58);

  const canvasWidth = CANVAS_BASE_WIDTH;
  const scaledImageH = clamp(Math.round((canvasWidth * rawH) / Math.max(1, rawW)), 360, 1020);
  const scalePx = fontSize * (canvasWidth / 480);
  const maxTextWidth = canvasWidth - 56;

  const hasTop = position === "top" || position === "both";
  const hasBottom = position === "bottom" || position === "both";
  const topLines = hasTop ? wrapCaptionLines(options.topText, maxTextWidth, scalePx, options.measureWidth, 2) : [];
  const bottomLines = hasBottom ? wrapCaptionLines(options.bottomText, maxTextWidth, scalePx, options.measureWidth, 2) : [];

  const lineHeight = Math.round(scalePx * 1.24);
  const bannerPadY = 26;
  const topBannerHeight = style === "banner" && topLines.length ? topLines.length * lineHeight + bannerPadY * 2 : 0;
  const bottomBannerHeight = style === "banner" && bottomLines.length ? bottomLines.length * lineHeight + bannerPadY * 2 : 0;
  const canvasHeight = scaledImageH + topBannerHeight + bottomBannerHeight;

  // Preview box fits cleanly inside 540rpx x 560rpx while preserving exact aspect ratio.
  const maxBoxW = 540;
  const maxBoxH = 560;
  const ratio = canvasWidth / canvasHeight;
  let previewWidthRpx = maxBoxW;
  let previewHeightRpx = Math.round(previewWidthRpx / ratio);
  if (previewHeightRpx > maxBoxH) {
    previewHeightRpx = maxBoxH;
    previewWidthRpx = Math.round(previewHeightRpx * ratio);
  }

  return {
    style,
    position,
    fontSize,
    scalePx: Math.round(scalePx),
    lineHeight,
    maxTextWidth,
    canvasWidth,
    canvasHeight,
    topBannerHeight,
    bottomBannerHeight,
    imageRect: { x: 0, y: topBannerHeight, width: canvasWidth, height: scaledImageH },
    topLines,
    bottomLines,
    previewWidthRpx,
    previewHeightRpx,
  };
}

function drawCaptionBlock(ctx, lines, centerY, layout) {
  if (!lines || !lines.length) return;
  const fs = layout.scalePx;
  const lineH = layout.lineHeight;
  const startY = centerY - ((lines.length - 1) * lineH) / 2;
  ctx.font = `900 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < lines.length; i += 1) {
    const y = startY + i * lineH;
    const text = lines[i];
    if (layout.style === "banner") {
      ctx.fillStyle = "#172139";
      ctx.fillText(text, layout.canvasWidth / 2, y);
    } else {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(8, Math.round(fs * 0.2));
      ctx.strokeStyle = layout.style === "red" ? "#ffffff" : "#111827";
      ctx.strokeText(text, layout.canvasWidth / 2, y);
      ctx.fillStyle = layout.style === "yellow" ? "#fde047"
        : layout.style === "red" ? "#e53935"
        : "#ffffff";
      ctx.fillText(text, layout.canvasWidth / 2, y);
    }
  }
}

function drawCaptionedMeme(ctx, img, layout) {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.canvasWidth, layout.canvasHeight);

  if (img) {
    const { x, y, width, height } = layout.imageRect;
    ctx.drawImage(img, x, y, width, height);
  }

  // Re-measure with actual Canvas font when available for exact wrapping.
  const fs = layout.scalePx;
  ctx.font = `900 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  const topLines = layout.topLines;
  const bottomLines = layout.bottomLines;

  if (topLines.length) {
    const centerY = layout.style === "banner"
      ? layout.topBannerHeight / 2
      : layout.imageRect.y + Math.max(54, Math.round((topLines.length * layout.lineHeight) / 2) + 22);
    drawCaptionBlock(ctx, topLines, centerY, layout);
  }

  if (bottomLines.length) {
    const centerY = layout.style === "banner"
      ? layout.imageRect.y + layout.imageRect.height + layout.bottomBannerHeight / 2
      : layout.imageRect.y + layout.imageRect.height - Math.max(54, Math.round((bottomLines.length * layout.lineHeight) / 2) + 22);
    drawCaptionBlock(ctx, bottomLines, centerY, layout);
  }

  ctx.restore();
}

module.exports = {
  CAPTION_STYLES,
  CAPTION_POSITIONS,
  CAPTION_PHRASES,
  CANVAS_BASE_WIDTH,
  wrapCaptionLines,
  computeCaptionLayout,
  drawCaptionedMeme,
};
