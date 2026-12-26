// 单独的透明画布只绘制环境光点。调用方设置 DPR 变换，并传入画布内的逻辑坐标。
const { PI, sin, cos, floor, min, max, abs, pow } = Math;
const TAU = 2 * PI;
const palettes = {
  naruto:  ["#159bde", "#80f2ff", "#e76916"],
  sasuke:  ["#b999ff", "#ede4ff", "#74acff"],
  sakura:  ["#ee74a6", "#fff1f4", "#d63679"],
  kakashi: ["#4dccf5", "#c6f8ff", "#a4f6f0"],
  itachi:  ["#fa685b", "#ffd4b0", "#28162c"],
  gaara:   ["#c07510", "#ffdd75", "#9e502b"],
  minato:  ["#fbae0c", "#fff2a0", "#e9730a"],
  jiraiya: ["#2a9b68", "#cbefa3", "#df5824"],
  madara:  ["#ff5726", "#ffcf6a", "#ff3838"],
  obito:   ["#37e0c4", "#adfff5", "#f99540"],
  pain:    ["#b5a4ff", "#e9f1ff", "#88bdff"],
  hinata:  ["#9e7cdb", "#f1e6ff", "#27bfe7"],
};

const clamp = value => min(1, max(0, value));
const easeOut = value => 1 - pow(1 - clamp(value), 3);
const pulse = (t, peak) => clamp(t / peak) * clamp((1 - t) / (1 - peak));
const polar = (x, y, r, angle) => [x + r * cos(angle), y + r * sin(angle)];

// 每个粒子的轨迹只取决于编号、种子和时间，暂停后无需重放中间帧。
function random(index) {
  const value = sin(index * 417.574 + 5.325) * 29832.128;
  return value - floor(value);
}

function rgba(color, alpha) {
  const rgb = parseInt(color.slice(1), 16);
  return `rgba(${rgb >> 16},${rgb >> 8 & 255},${rgb & 255},${alpha})`;
}

function fill(ctx, color, alpha) {
  ctx.globalAlpha = clamp(alpha);
  ctx.fillStyle = color;
  ctx.fill();
}

function line(ctx, color, width, alpha) {
  ctx.globalAlpha = clamp(alpha);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function path(ctx, points) {
  ctx.beginPath();
  // 显式设定起点，并保留原稿在起点的零长线段，避免不同画布的圆角端点偏差。
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 0; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
}

function dot(ctx, x, y, r, color, alpha) {
  if (alpha <= 0 || r <= 0) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  fill(ctx, color, alpha);
}

function halo(ctx, x, y, r, color, alpha) {
  if (alpha <= 0 || r <= 0) return;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
  glow.addColorStop(0, color);
  glow.addColorStop(.34, rgba(color, 146 / 255));
  glow.addColorStop(1, rgba(color, 0));
  ctx.globalAlpha = clamp(alpha);
  ctx.fillStyle = glow;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

function ring(ctx, x, y, r, color, width, alpha, ratio = 1, angle = 0, start = 0, length = TAU) {
  if (alpha <= 0 || r <= 0) return;
  ctx.beginPath();
  if (typeof ctx.ellipse === "function") {
    ctx.ellipse(x, y, r, r * ratio, angle, start, start + length);
  } else {
    // 在不支持 ellipse 的基础库中先变换路径，恢复坐标系后再描边，保持线宽。
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(1, ratio);
    ctx.arc(0, 0, r, start, start + length);
    ctx.restore();
  }
  line(ctx, color, width, alpha);
}

function star(ctx, x, y, r, color, alpha, angle, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, 1);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  for (let i = 0; i < 4; i++) {
    const end = i * PI / 2;
    ctx.quadraticCurveTo(...polar(0, 0, r * .053, end - PI / 4), ...polar(0, 0, r, end));
  }
  fill(ctx, color, alpha);
  ctx.restore();
}

function spark(ctx, x, y, r, alpha, color) {
  if (alpha <= .005) return;
  halo(ctx, x, y, r * 1.8, color, alpha * .62);
  star(ctx, x, y, r, color, alpha, .15, .91);
  star(ctx, x, y, r * .65, "#fffffa", alpha, .15, .91);
}

function streak(ctx, x1, y1, x2, y2, color, alpha, width) {
  const beam = ctx.createLinearGradient(x1, y1, x2, y2);
  const transparent = rgba(color, 0);
  beam.addColorStop(0, transparent);
  beam.addColorStop(.56, color);
  beam.addColorStop(1, transparent);
  path(ctx, [[x1, y1], [x2, y2]]);
  line(ctx, beam, width, alpha);
}

function petal(ctx, x, y, r, angle, alpha, [main, light, accent]) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(r, r * (.69 + .19 * sin(angle * 3)));
  ctx.beginPath();
  ctx.moveTo(-.98, 0);
  ctx.bezierCurveTo(-.36, -.92, .68, -1.01, 1, -.36);
  ctx.lineTo(.64, -.02);
  ctx.lineTo(1, .37);
  ctx.bezierCurveTo(.43, 1.08, -.45, .69, -.98, 0);
  const gradient = ctx.createLinearGradient(-1, 0, 1, 0);
  gradient.addColorStop(0, accent);
  gradient.addColorStop(.51, main);
  gradient.addColorStop(1, light);
  fill(ctx, gradient, alpha);
  line(ctx, main, .06, alpha * .51);
  ctx.restore();
}

function leaf(ctx, x, y, r, angle, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(r, r);
  ctx.beginPath();
  ctx.moveTo(-1, 0);
  ctx.quadraticCurveTo(.08, -1, 1, .14);
  ctx.quadraticCurveTo(-.06, .98, -1, 0);
  fill(ctx, color, alpha);
  path(ctx, [[-1.26, -.11], [.36, .03]]);
  line(ctx, "#fff0ae", .09, alpha);
  ctx.restore();
}

function feather(ctx, x, y, r, angle, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(r, r);
  ctx.beginPath();
  ctx.moveTo(-1, .5);
  ctx.bezierCurveTo(-.7, -.55, .22, -.74, 1, -.22);
  ctx.lineTo(.35, .02);
  ctx.lineTo(.6, .02);
  ctx.quadraticCurveTo(.14, .36, -.35, .28);
  ctx.lineTo(-.17, .41);
  ctx.closePath();
  fill(ctx, "#0e0b1a", alpha);
  line(ctx, color, .048, alpha * .9);
  ctx.beginPath();
  ctx.moveTo(-1.24, .75);
  ctx.quadraticCurveTo(-.51, -.11, .54, -.19);
  line(ctx, "#ca6367", .05, alpha * .89);
  ctx.restore();
}

function maple(ctx, x, y, r, angle, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(r, r);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const point = polar(0, 0, i % 2 ? .39 : 1, PI * i / 5 - PI * .5);
    if (i === 0) ctx.moveTo(...point);
    ctx.lineTo(...point);
  }
  ctx.closePath();
  fill(ctx, color, alpha);
  path(ctx, [[0, 1.25], [0, -.52]]);
  line(ctx, color, .15, alpha);
  ctx.restore();
}

function swirl(ctx, x, y, radius, angle, color, alpha) {
  for (let i = 0; i < 3; i++) {
    const end = angle + i * TAU / 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(...polar(x, y, radius * .81, end + 1.45), ...polar(x, y, radius, end));
    line(ctx, color, .75, alpha);
  }
}

function motif(ctx, key, x, y, r, angle, alpha, index, near, noise) {
  if (alpha < .014) return;
  const [main, highlight, accent] = palettes[key];
  switch (key) {
    case "naruto":
      if (index % 3 === 1) {
        swirl(ctx, x, y, r, angle, main, alpha);
        dot(ctx, x, y, 1, main, alpha);
      } else leaf(ctx, x, y, r, angle, accent, alpha);
      break;
    case "sasuke":
      if (near) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle * .13);
        ctx.scale(r, r);
        path(ctx, [[.54, -1], [-.52, .13], [.01, .1], [-.45, 1], [.54, -.16], [.05, -.13]]);
        fill(ctx, main, alpha);
        ctx.restore();
      } else {
        path(ctx, [[x, y - r], [x + r * .5, y], [x, y + r], [x - r * .5, y], [x, y - r]]);
        line(ctx, main, .86, alpha);
      }
      break;
    case "sakura":
      petal(ctx, x, y, r, angle, alpha, palettes[key]);
      break;
    case "kakashi":
      path(ctx, [[x - 2.1, y + 4], [x + .2, y - .4], [x + 1.55, y - 3]]);
      line(ctx, index % 2 ? main : highlight, .87, alpha);
      if (near) star(ctx, x, y, r * .76, highlight, alpha, .37, .73);
      break;
    case "itachi":
      if (near) feather(ctx, x, y, r, angle, main, alpha);
      else {
        dot(ctx, x, y, r * .51, main, alpha);
        dot(ctx, x + 2.5, y - r, .85, highlight, alpha * .9);
      }
      break;
    case "gaara":
      for (let i = 0; i < 5; i++) {
        dot(ctx, ...polar(x, y, r * random(i + 2), angle + i * 1.81),
          .96 + noise(i) * .39, i % 2 ? main : accent, alpha * .89);
      }
      break;
    case "minato":
      star(ctx, x, y, r, near ? main : accent, alpha, .18, .74);
      if (near) star(ctx, x, y, .58 * r, accent, alpha * .64, .96, .7);
      break;
    case "jiraiya":
      if (near) maple(ctx, x, y, r * .91, angle, index % 3 ? main : accent, alpha);
      else leaf(ctx, x, y, r, angle, main, alpha);
      break;
    case "madara":
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(.28 * sin(angle));
      ctx.scale(r, r);
      ctx.beginPath();
      ctx.moveTo(0, .87);
      ctx.quadraticCurveTo(-.75, .22, .16, -1.27);
      ctx.bezierCurveTo(-.09, -.21, .84, .19, 0, .87);
      fill(ctx, index % 2 ? main : "#ff974e", alpha);
      ctx.restore();
      dot(ctx, x, y + .86, r * .21, highlight, alpha * .95);
      break;
    case "obito":
      swirl(ctx, x, y, r, angle, index % 3 ? main : accent, alpha);
      ring(ctx, x, y, r * .54, highlight, .64, alpha * .8);
      break;
    case "pain":
      path(ctx, [[x + 1.4, y - r * 1.35], [x - .45, y + r * .55]]);
      line(ctx, index % 2 ? highlight : accent, .91, alpha);
      dot(ctx, x - .4, y + r * .55, .82, highlight, alpha);
      break;
    case "hinata":
      if (near) {
        ring(ctx, x, y, r * .71, main, .76, alpha);
        star(ctx, x, y, r * .64, accent, alpha, .22);
      } else petal(ctx, x, y, r * .85, angle, alpha, palettes[key]);
      break;
  }
}

// 文字、图标等避让区域外保留 7 个逻辑像素的渐隐过渡带。
function clearance(zones, x, y, radius) {
  let alpha = 1;
  for (const [left, top, right, bottom] of zones) {
    const distance = max(left - x, x - right, top - y, y - bottom) - radius;
    if (distance <= 0) return 0;
    if (distance < 7) alpha = min(alpha, distance / 7);
  }
  return alpha;
}

const layers = [
  { duration: 13, step: 1.6, cycle: 5, sway: 6, spin: .08, radius: 1.08, spread: .75, opacity: .53 },
  { duration: 9.2, step: 1.3, cycle: 4, sway: 10, spin: .23, radius: 3.2, spread: 1.65, opacity: .61 },
  { duration: 7.6, step: 1.1, cycle: 3, sway: 15, spin: .34, radius: 5.7, spread: 1.9, opacity: .75 },
];

function drawSky({ ctx, key, W, H, light, seed = 11, zones = [] }, t, noise, boost) {
  const count = light ? 14 : 30;
  const [main, highlight, accent] = palettes[key];
  for (let i = 0; i < count; i++) {
    // 沿用初雪的远、中、近三层分布，远景只绘制双色小点。
    const tier = i % 10 < 5 ? 0 : i % 10 < 8 ? 1 : 2;
    const layer = layers[tier];
    const period = layer.duration + (i % layer.cycle) * layer.step;
    const progress = (t + seed * .071 + i * 1.73) / period;
    const q = progress - floor(progress);
    const rising = key === "madara" || (key === "minato" && i % 2 === 0) ||
      (key === "gaara" && i % 3 !== 1) || (key === "obito" && i % 2 === 1);
    const sway = key === "pain" ? 3 : key === "kakashi" ? 7 : layer.sway;
    const start = W * (i + .5) / count + ((i * 37) % 19 - 9) * 1.55;
    const tilt = sin((t / (3.4 + (i % 5) * .65) + .83 * i) * PI);
    const angle = noise(i + 42) * TAU + .94 * tilt + t * layer.spin;
    const x = 7 + abs((start + sway * tilt + (W - 14) * 3) % (2 * (W - 14)) - (W - 14));
    const y = (rising ? 1 - q : q) * (H + 34) - 17;
    const r = (layer.radius + noise(i) * layer.spread) * (light ? .83 : 1);
    const radius = tier === 2 ? r + 1 : tier === 1 ? r * 1.24 : r * 1.45;
    const allowed = clearance(zones, x, y, radius);
    const alpha = (light ? .65 : 1) * clamp((.83 + .17 * tilt) * layer.opacity + .06 * boost) *
      allowed * clamp(min(q, 1 - q) * 14);
    if (alpha < .01) continue;
    if (tier === 0) {
      dot(ctx, x, y, r, i % 3 === 1 ? accent : main, alpha * .79);
      dot(ctx, x - .25, y - .35, r * .55, i % 3 === 1 ? main : highlight, alpha);
    } else motif(ctx, key, x, y, r, angle, alpha, i, tier === 2, noise);
  }
}

// 首页、发现及选择器的局部景物。个人页的留白较小，只使用后面的微光粒子。
function drawScenery({ ctx, key, W, H, light }, state) {
  const { x, rx, local, phase, noise, boost, burst, elapsed, strength } = state;
  const highlight = palettes[key][1];
  const shimmer = (period, delay) => pow((1 + sin(phase(period, delay) * TAU)) * .5, 2);
  const flux = .32 + .24 * shimmer(3.8) + burst * .49;
  const y = H * .47;
  switch (key) {
    case "naruto": {
      const cx = x + .014 * W, cy = H * .99, radius = H * .31;
      halo(ctx, cx, cy, radius * 1.77, "#3cb8ff", flux);
      for (let i = 0; i < (light ? 3 : 9); i++) {
        const angle = local * (1.4 + noise(i) * 1.7) + i * 1.37 + 2 * easeOut(elapsed / 1.42);
        const r = radius * (.44 + noise(i + 17) * .9);
        ring(ctx, cx, cy, r, i % 2 ? "#60eaff" : "#e1fdff", .74 + noise(i), .59 * strength,
          .66, .6 * i, angle, .9 + noise(i) * 2);
        dot(ctx, ...polar(cx, cy, r, angle), .88, highlight, .82 * strength);
      }
      halo(ctx, cx, cy, radius * .69, "#d3fcff", min(1, flux + .35));
      break;
    }
    case "sasuke":
    case "kakashi": {
      const cross = key === "kakashi";
      const glow = shimmer(cross ? 4.5 : 3.8, .1) * .61 + burst * .59;
      const color = cross ? "#57f6ff" : "#bd8bff";
      halo(ctx, x, y, .53 * H, color, glow * .36);
      for (let j = 0; j < (cross ? 2 : 3); j++) {
        const points = [];
        for (let i = 0; i <= 13; i++) {
          const u = i / 13;
          const offset = (random(j * 61 + i) - .5) * .155 + .03 * sin(local * 3 + i * 1.17);
          const px = x + (cross ? u - .6 : u * .56 - .3 + .27 * j - .23) * rx * 1.7 + offset * .45 * rx;
          const py = H * ((cross ? .08 + (u + j * .36) * .72 : u) + offset);
          points.push([px, py]);
        }
        const alpha = strength * (glow + .07) * (.96 - j * .18);
        path(ctx, points);
        line(ctx, color, .97 * 8, .095 * alpha);
        line(ctx, color, .97 * 3.1, .29 * alpha);
        line(ctx, color, .97 * 1.65, .8 * alpha);
        line(ctx, "#fffdf0", .97 * .63, .94 * alpha);
        const [sx, sy] = points[floor(phase(3.15, j * .36) * 12)];
        halo(ctx, sx, sy, 8, color, glow * strength);
      }
      if (cross) streak(ctx, x - rx, H, x + rx, H * .34, "#91feff", glow, .8);
      break;
    }
    case "sakura": {
      halo(ctx, x, H * .88, H * .52, "#fc89aa", flux * .58);
      for (let i = 0; i < 5; i++) {
        const q = phase(5.8 + i * .47, i * .217);
        const px = x + (random(i + 327) - .5) * 1.8 * rx + 17 * sin(q * 5 + i);
        petal(ctx, px, H * q, 2 + noise(i + 32) * 3.3, q * 6 + i, .9 * sin(PI * q) * strength, palettes[key]);
      }
      break;
    }
    case "itachi": {
      halo(ctx, x - .007 * W, H * .25, H * .48, "#ef270e", flux * .92);
      for (let i = 0; i < 3; i++) {
        const q = phase(8.3, 1.04 - i * .075);
        const px = x + (q - .47) * rx * 1.94;
        const py = H * (.38 + i * .109 + .09 * sin(q * 5 + i) - q * .19);
        const flap = sin(local * 6 + i) * .73, r = 1.9 + i * .95;
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(r, r);
        ctx.beginPath();
        ctx.moveTo(-1.3, -.63 - flap);
        ctx.quadraticCurveTo(-.66, -.12 - flap, 0, 0);
        ctx.quadraticCurveTo(.45, -.18 - flap, 1.4, -.61 - flap);
        ctx.quadraticCurveTo(.49, -.22, 0, .4);
        ctx.quadraticCurveTo(-.66, -.18, -1.3, -.63 - flap);
        fill(ctx, "#170d1d", sin(q * PI) * strength);
        ctx.restore();
      }
      break;
    }
    case "gaara": {
      const cy = H * .71;
      for (let i = 0; i < (light ? 15 : 41); i++) {
        const q = phase(4.9 + noise(i) * 1.7, i * .618);
        const py = cy + sin(q * 4.7 - local * .62) * 9 + (noise(i + 1) - .5) * 21;
        dot(ctx, x + (q - .5) * rx * 2.44, py, random(i + 63) * 1.1 + .48, "#ffdc82", .85 * sin(q * PI) * strength);
      }
      for (let j = 0; j < 3; j++) {
        ctx.beginPath();
        for (let i = 0; i <= 33; i++) {
          const q = i / 33;
          const px = x + (q - .5) * rx * 2.53;
          const py = cy + sin(q * 4.7 - local * .62 + j * .21) * 9 + j * 1.52;
          if (i === 0) ctx.moveTo(px, py);
          ctx.lineTo(px, py);
        }
        line(ctx, "#ffda7e", .64, strength * (j === 0 ? .61 : .28));
      }
      break;
    }
    case "minato": {
      const sx = x + rx * .37, sy = H * .345;
      halo(ctx, sx, sy, 35, "#ffbf34", flux * .66);
      const q = phase(4.3);
      const dx = x + rx * (q * 2.45 - 1.26), dy = H * (.98 - q * .63);
      const alpha = strength * pow(sin(q * PI), 2);
      spark(ctx, dx, dy, 6.4, alpha, "#ffef89");
      streak(ctx, dx - 42, dy + 21, dx + 30, dy - 15, highlight, alpha, .95);
      const shine = burst * .85 + shimmer(4.6) * .51;
      streak(ctx, x - 44, sy + 3, x + 94, sy - 1, "#ffce4f", shine, 1);
      spark(ctx, sx, sy, 9 + 3 * boost, shine, "#fff582");
      break;
    }
    case "jiraiya": {
      const cy = H * .84;
      for (let i = 0; i < 13; i++) {
        const q = phase(1.38 + noise(i), random(i));
        const px = x + rx * (.24 + noise(i) * .14) + sin(q * TAU + i) * 2;
        streak(ctx, px, cy - H * .65 + q * H * .35, px + 1, cy + 2 + q * 3, "#ddfff9", sin(PI * q) * .24 * strength, .83);
      }
      for (let i = 0; i < 2; i++) {
        const q = phase(4.7, i * .46);
        ring(ctx, x + rx * .28, cy, rx * .48 * (.22 + q), "#d6fae8", .76, strength * pulse(q, .28) * .83, .17);
      }
      break;
    }
    case "madara": {
      for (let i = 0; i < 8; i++) {
        const q = phase(1.85 + random(i) * 1.4, random(i + 2));
        const px = x + rx * (random(i + 24) - .42) * 1.6;
        const height = H * (.12 + .34 * random(i)) * (.94 + .26 * sin(local * 3 + i));
        const alpha = strength * sin(q * PI);
        halo(ctx, px, H - 5 - height * .2, height * .92, "#ff4a0d", alpha * .44);
        ctx.beginPath();
        ctx.moveTo(px - 5, H + 4);
        ctx.bezierCurveTo(px - 7, H - height * .5, px + 6, H - height * .43, px + 8 * sin(local * 2 + i), H - height);
        ctx.quadraticCurveTo(px + 11, H - height * .37, px + 5, H);
        fill(ctx, i % 2 ? "#ff8413" : "#ffe083", alpha * .58);
      }
      break;
    }
    case "obito": {
      const cx = x + rx * .06, cy = H * .38, r = H * .31;
      halo(ctx, cx, cy, r * 1.6, "#43dfde", flux * .53);
      for (let j = 0; j < 6; j++) {
        const angle = j * TAU / 6 + local * 1.92 + easeOut(elapsed) * 1.2;
        const points = [];
        for (let i = 0; i < 22; i++) {
          const u = i / 21;
          points.push(polar(cx, cy, r * .14 + u * r, angle - 2.9 * u));
        }
        path(ctx, points);
        line(ctx, j % 2 ? "#79fff0" : "#23babc", 1.09, strength * (.59 + .18 * sin(local * .89)));
        const q = phase(3.43, random(j));
        const p = polar(cx, cy, r * .14 + (1 - q) * r, angle - 2.9 * (1 - q));
        dot(ctx, ...p, 1.23, "#d4ffff", strength * sin(q * PI));
      }
      halo(ctx, cx, cy, r * .33, "#ebffff", min(1, flux + .31));
      break;
    }
    case "pain": {
      for (let i = 0; i < 19; i++) {
        const q = phase(1.55 + random(i) * 1.25, random(i + 49));
        const px = x + rx * (noise(i) * 2.15 - 1) - q * 7, py = q * (H + 23) - 9;
        streak(ctx, px + 2, py - 22, px, py + 3, "#a6c8ff", strength * min(1, .35 + noise(i) * .69), .73 + noise(i) * .59);
      }
      for (let j = 0; j < 3; j++) {
        const q = phase(5.9, j / 3);
        ring(ctx, x + rx * .16, H * .75, 9 + q * 30, "#c6c2ff", .76, sin(PI * q) * strength * .62, .24);
      }
      break;
    }
    case "hinata": {
      halo(ctx, x + rx * .07, H * .37, H * .36, "#b8dfff", flux * .58);
      for (const dir of [-1, 1]) {
        const q = phase(6.7, dir === 1 ? .4 : 0);
        const trajectory = u => [x + sin(u * 4.3 + dir * .57) * rx * .52 * dir, H * (1.05 - u)];
        for (let i = 0; i < 5; i++) {
          const u = q - i * .038;
          if (u > 0) dot(ctx, ...trajectory(u), 1.88 - i * .28, dir === 1 ? "#8ffaff" : "#e2b5ff",
            (.94 - i * .16) * strength * sin(q * PI));
        }
        spark(ctx, ...trajectory(q), 6.4, sin(PI * q) * .8 * strength, dir > 0 ? "#98eeff" : "#ebceff");
      }
      break;
    }
  }
}

const heroEnd = { madara: .565, itachi: .585, sakura: .602, gaara: .612, jiraiya: .622, hinata: .654 };

// 柔边蒙版限定景物位置，再挖掉卡片上按钮、文字等实际占用区域。
function maskCard({ ctx, mode, key, W, H, zones = [] }) {
  const profile = mode === "profile", picker = mode === "picker";
  const start = profile ? .766 : picker ? .34 : .231;
  const end = profile ? 1 : picker ? .72 : heroEnd[key] || .658;
  const mask = ctx.createLinearGradient(0, 0, W, 0);
  const clear = "rgba(255,255,255,0)";
  mask.addColorStop(0, clear);
  mask.addColorStop(start, clear);
  mask.addColorStop(start + (end - start) * .25, "#ffffff");
  if (!profile) mask.addColorStop(end - .057, "#ffffff");
  mask.addColorStop(end, profile ? "#ffffff" : clear);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = mask;
  ctx.fillRect(-1, -1, W + 2, H + 2);
  if (zones.length) {
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#ffffff";
    for (const [left, top, right, bottom] of zones) {
      ctx.fillRect(left - 1, top - 1, right - left + 2, bottom - top + 2);
    }
  }
}

function drawCard(stage, t, noise, boost, elapsed) {
  const { ctx, key, mode, W, H, seed = 11, light } = stage;
  const [main, highlight] = palettes[key];
  const profile = mode === "profile", picker = mode === "picker";
  const x = (profile ? .888 : picker ? .565 : .518) * W;
  const rx = (profile ? .212 : picker ? .33 : .377) * W * .5;
  const strength = light ? .6 : 1;
  const local = t + seed * .177;
  const burst = (light ? .26 : 1) * boost;
  const phase = (period, delay = 0) => (local / period + delay) % 1;
  if (!profile) drawScenery(stage, { x, rx, local, phase, noise, boost, burst, elapsed, strength });

  const count = light ? 6 : profile ? 13 : 17;
  const rising = key === "madara" || key === "gaara" || key === "minato";
  const sway = key === "pain" ? -2 : key === "kakashi" ? -9 : 9;
  for (let i = 0; i < count; i++) {
    const q = phase(3.5 + noise(i + 31) * 3.1, noise(i + 1));
    const angle = local * .86 + i * 2.31;
    const px = x + rx * (noise(i + 31) * 2.4 - 1.2) + sin(q * 5 + i) * sway;
    const py = (H + 16) * (rising ? 1 - q : q) - 8;
    const alpha = strength * sin(q * PI) * (.68 + .32 * random(i + 3));
    if (i % 4 !== 2) {
      const size = .48 + noise(i + 18) * 1.16;
      const color = i % 3 ? highlight : "#fff9e9";
      halo(ctx, px, py, size * 3.6, color, alpha * .49);
      dot(ctx, px, py, size, color, alpha);
    } else if (key === "naruto" || key === "jiraiya") {
      leaf(ctx, px, py, noise(i) * 3 + 2.2, angle, key === "jiraiya" ? "#ff9132" : "#ffc25a", alpha);
    } else if (key === "sakura" || key === "hinata") {
      petal(ctx, px, py, 3.1 + noise(i) * 3, angle, alpha, palettes[key]);
    } else if (key === "itachi") {
      feather(ctx, px, py, 3.7 + noise(i) * 3.3, angle, main, alpha);
    } else if (key === "pain") {
      streak(ctx, px, py, px + 1.8, py - 14, "#a4c4ff", alpha, 1.1);
    } else spark(ctx, px, py, 2.5 + noise(i) * 3.4, alpha, highlight);
  }

  if (burst > 0) {
    for (let i = 0; i < 9; i++) {
      const q = clamp((elapsed - i * .044) / 1.22);
      const dx = (1.6 * random(i) - .8) * rx;
      const px = x + dx * (.15 + easeOut(q)), py = H * (.6 + (.96 * random(i + 15) - .54) * easeOut(q));
      const alpha = burst * sin(q * PI);
      if (key === "sakura" || key === "hinata") petal(ctx, px, py, 3.5 + noise(i) * 2, q * 5 + i, alpha, palettes[key]);
      else spark(ctx, px, py, 2.5 + noise(i) * 4.4, alpha * .89, highlight);
    }
  }
  maskCard(stage);
}

// now 与 started 使用同一个毫秒时钟。轻量只降低常驻粒子的速度和密度，入场仍为 1.65 秒。
function drawEffects(stage, now) {
  const { ctx, key, mode, light, W, H, seed = 11, started = 0 } = stage;
  if (!ctx || !(W > 0 && H > 0)) return;
  ctx.clearRect(-1, -1, W + 2, H + 2);
  if (!Object.prototype.hasOwnProperty.call(palettes, key)) return;
  const elapsed = max(0, now - started) / 1000;
  const boost = pulse(elapsed / 1.65, .24);
  const t = now * .001 * (light ? .72 : 1);
  const noise = index => random(index + seed + 1);
  ctx.save();
  try {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (mode === "sky" && W > 14) drawSky(stage, t, noise, boost);
    else if (mode === "hero" || mode === "profile" || mode === "picker") drawCard(stage, t, noise, boost, elapsed);
  } finally {
    ctx.restore();
  }
}

module.exports = { drawEffects, palettes };
