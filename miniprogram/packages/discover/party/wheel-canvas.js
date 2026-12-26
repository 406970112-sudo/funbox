const { WHEEL_COLORS } = require("../utils/party-logic");

const TAU = 2 * Math.PI;
const SIZE = 350;
const FACE = 160.7;
const FONT = '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
const cache = new WeakMap();
const segmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("zh-CN", { granularity: "grapheme" })
  : null;

function gradient(value, stops) {
  stops.forEach(([offset, color]) => value.addColorStop(offset, color));
  return value;
}

function disk(ctx, x, y, radius, color) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawRim(ctx) {
  const vertical = stops => ctx.createLinearGradient
    ? gradient(ctx.createLinearGradient(-22, -170, 22, 170), stops)
    : stops[1][1];
  disk(ctx, 0, 0.55, 174, vertical([[0, "#76acff"], [0.42, "#2c6afb"], [1, "#144be7"]]));
  disk(ctx, 0, 0, 173.1, vertical([[0, "#3881ff"], [0.55, "#2265fe"], [1, "#2b71ff"]]));
  if (ctx.createRadialGradient) {
    disk(ctx, 0, 0, 173.1, gradient(ctx.createRadialGradient(0, 0, 159, 0, 0, 173.1), [
      [0, "rgba(18,57,185,0.529)"], [0.28, "rgba(27,80,188,0.078)"],
      [0.74, "rgba(255,255,255,0)"], [1, "rgba(123,183,255,0.271)"],
    ]));
  }
  for (let i = 0; i < 12; i += 1) {
    const a = TAU * i / 12;
    const x = 167.3 * Math.sin(a), y = -167.3 * Math.cos(a);
    disk(ctx, x, y + 0.9, 5, "rgba(13,58,174,0.349)");
    disk(ctx, x, y, 4.55, "#ffffff");
    disk(ctx, x, y, 3.8, "#f6fbff");
  }
}

function makeRim(size) {
  if (typeof wx === "undefined" || typeof wx.createOffscreenCanvas !== "function") return null;
  try {
    const rim = wx.createOffscreenCanvas({ type: "2d", width: size, height: size });
    const ctx = rim.getContext("2d");
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / SIZE, size / SIZE);
    drawRim(ctx);
    return rim;
  } catch (error) {
    // 旧基础库中离屏画布可能只支持 WebGL，改在主画布直接绘制。
    return null;
  }
}

function makeSurface(ctx, size) {
  const light = ctx.createLinearGradient && gradient(ctx.createLinearGradient(-26, -160, 26, 160), [
    [0, "rgba(255,255,255,0.075)"], [0.5, "rgba(255,255,255,0)"], [1, "rgba(255,237,228,0.016)"],
  ]);
  const edge = ctx.createRadialGradient && gradient(ctx.createRadialGradient(0, 0, 0, 0, 0, FACE), [
    [0, "rgba(73,85,134,0.133)"], [0.25, "rgba(73,85,134,0.133)"],
    [0.35, "rgba(73,85,134,0)"], [0.94, "rgba(48,82,190,0)"], [1, "rgba(38,77,171,0.059)"],
  ]);
  return { size, rim: ctx.drawImage && makeRim(size), shades: [light, edge].filter(Boolean) };
}

// 文字始终水平。各行的角点必须落在扇区内切圆内，这样转动到任意角度都不会串行。
function fitLabel(text, width, limit, maxSize) {
  const chars = segmenter ? Array.from(segmenter.segment(text), s => s.segment) : Array.from(text);
  let best = { score: -Infinity, lines: [text], px: 16 };
  function consider(parts) {
    const lines = parts.map(s => s.trim());
    if (lines.some(s => !s)) return;
    const widths = lines.map(width);
    const diameter = Math.max(...widths.map((w, j) => Math.hypot(w, 1 + 1.1 * Math.abs(2 * j + 1 - lines.length))));
    const px = Math.min(maxSize, 2 * limit / diameter);
    const cuts = lines.slice(0, -1).filter((s, i) => /[A-Za-z0-9]$/.test(s) && /^[A-Za-z0-9]/.test(lines[i + 1])).length;
    const imbalance = Math.max(...widths) - Math.min(...widths);
    const score = px - (lines.length - 1) * 0.75 - imbalance * 0.55 - cuts * 2.2;
    if (score > best.score) best = { score, lines, px };
  }
  if (/^玩家 [1-6] 买单$/.test(text)) {
    consider([text.slice(0, 4), "买单"]);
    return best;
  }
  consider([text]);
  if (chars.length < 4) return best;
  for (let i = 1; i < chars.length; i += 1) {
    const first = chars.slice(0, i).join("");
    consider([first, chars.slice(i).join("")]);
    if (chars.length < 7) continue;
    for (let j = i + 1; j < chars.length; j += 1) {
      consider([first, chars.slice(i, j).join(""), chars.slice(j).join("")]);
    }
  }
  return best;
}

function layoutLabels(ctx, items) {
  const halfArc = Math.PI / items.length;
  const radius = Math.min(122, Math.max(108, 155 / (1 + Math.sin(halfArc))));
  const limit = Math.min(radius * Math.sin(halfArc) - 2.6, 155 - radius, radius - 47);
  const widths = new Map();
  ctx.font = "800 100px " + FONT;
  function width(s) {
    if (!widths.has(s)) {
      const measured = ctx.measureText && ctx.measureText(s);
      widths.set(s, measured && measured.width > 0 ? measured.width / 100 : Array.from(s).length);
    }
    return widths.get(s);
  }
  const tracks = items.map(name => fitLabel(String(name).trim(), width, limit, items.length <= 4 ? 24 : 21.7));
  return { radius, tracks, items: items.slice() };
}

function wedge(ctx, center, arc) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, FACE, center - arc / 2, center + arc / 2);
  ctx.closePath();
}

function drawFace(ctx, surface, start, hit) {
  const { tracks, radius } = surface.layout;
  const count = tracks.length, arc = TAU / count;
  disk(ctx, 0, 0, FACE, "#ffffff");
  ctx.clip();
  for (let i = 0; i < count; i += 1) {
    wedge(ctx, start + i * arc, arc);
    ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
    ctx.fill();
  }
  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const a = start + (i - 0.5) * arc;
    ctx.moveTo(0, 0);
    ctx.lineTo(FACE * Math.cos(a), FACE * Math.sin(a));
  }
  ctx.strokeStyle = "rgba(255,255,255,0.93)";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  surface.shades.forEach(shade => {
    ctx.fillStyle = shade;
    ctx.fillRect(-FACE, -FACE, 2 * FACE, 2 * FACE);
  });
  if (hit >= 0 && hit < count) {
    wedge(ctx, start + hit * arc, arc);
    ctx.fillStyle = "rgba(255,255,255,0.23)";
    ctx.fill();
    ctx.strokeStyle = "#3065ff";
    ctx.lineWidth = 3.4;
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (let i = 0; i < count; i += 1) {
    const { px, lines } = tracks[i];
    const a = start + i * arc;
    const x = radius * Math.cos(a), y = radius * Math.sin(a);
    ctx.font = "800 " + px + "px " + FONT;
    ctx.fillStyle = ctx.strokeStyle = i === hit ? "#133997" : "#111b38";
    ctx.lineWidth = px * 0.018;
    for (let j = 0; j < lines.length; j += 1) {
      const baseline = y + px * ((j - (lines.length - 1) / 2) * 1.1 + 0.05);
      ctx.fillText(lines[j], x, baseline);
      if (ctx.strokeText) ctx.strokeText(lines[j], x, baseline);
    }
  }
}

function paintWheel(canvas, items, angle = 0, hit = -1) {
  if (!canvas || !canvas.width || !canvas.height || !Array.isArray(items) || items.length < 2) return false;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return false;
  const size = Math.min(canvas.width, canvas.height);
  ctx.save();
  try {
    if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(size / SIZE, size / SIZE);
    let surface = cache.get(canvas);
    if (!surface || surface.size !== size) {
      surface = makeSurface(ctx, size);
      cache.set(canvas, surface);
    }
    const previous = surface.layout && surface.layout.items;
    if (!previous || previous.length !== items.length || items.some((name, i) => name !== previous[i])) {
      surface.layout = layoutLabels(ctx, items);
    }
    if (surface.rim) {
      try {
        ctx.drawImage(surface.rim, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
      } catch (error) {
        // 部分真机可以创建离屏画布，却不能直接将其作为 drawImage 的来源。
        surface.rim = null;
      }
    }
    if (!surface.rim) drawRim(ctx);
    // angle 为顺时针角度，零度时第一个选项的中心对准顶部指针。
    drawFace(ctx, surface, (angle % 360) * Math.PI / 180 - Math.PI / 2, hit);
    return true;
  } finally {
    ctx.restore();
  }
}

module.exports = { paintWheel };
