// 画布由页面持有，坐标均为物理像素。1044 × 909 里底部的 129 是结果区留白。
const ROLL_RESOLUTION = 396;
const REST_RESOLUTION = 1024;
const buffers = new WeakMap();

// 每颗依次为中心位置（宽高比例）、平面转角、两个俯仰角。
const layouts = [
  [],
  [[0.5, 0.48, -0.19, 0.33, -0.29]],
  [
    [0.303, 0.53, -0.23, 0.33, -0.28],
    [0.695, 0.445, 0.24, 0.26, 0.24],
  ],
  [
    [0.262, 0.722, 0.317, 0.29, 0.148],
    [0.511, 0.263, -0.164, 0.352, -0.15],
    [0.739, 0.739, -0.196, 0.323, -0.155],
  ],
  [
    [0.323, 0.275, -0.17, 0.263, -0.285],
    [0.678, 0.256, 0.184, 0.32, 0.18],
    [0.307, 0.714, 0.19, 0.265, -0.245],
    [0.666, 0.714, -0.204, 0.266, 0.236],
  ],
  [
    [0.213, 0.275, -0.15, 0.242, -0.212],
    [0.505, 0.246, 0.092, 0.265, 0.148],
    [0.79, 0.283, 0.224, 0.24, 0.229],
    [0.345, 0.704, 0.207, 0.227, -0.215],
    [0.65, 0.713, -0.192, 0.257, 0.219],
  ],
  [
    [0.214, 0.27, -0.164, 0.26, -0.24],
    [0.5, 0.254, 0.092, 0.266, 0.124],
    [0.785, 0.272, 0.186, 0.215, 0.232],
    [0.21, 0.701, 0.175, 0.219, -0.22],
    [0.5, 0.714, -0.155, 0.25, 0.155],
    [0.788, 0.704, -0.175, 0.237, 0.255],
  ],
];

const adjacentFaces = [null, [2, 3], [6, 3], [6, 2], [2, 1], [3, 1], [5, 3]];
const { sin, cos, abs, sqrt, PI } = Math;

function placeDice(values, t, W, H) {
  const n = values.length;
  const size = Math.min(
    W * [0, 0.395, 0.316, 0.259, 0.224, 0.216, 0.205][n],
    H * [0, 0.575, 0.48, 0.346, 0.334, 0.33, 0.324][n],
  );
  const seed = values.reduce((a, b) => a * 7 + b, 0);
  const dice = layouts[n].map(([x, y, rz, rx, ry], i) => {
    const dir = i % 2 ? 1 : -1;
    const p = Math.min(1, t * (1 + 0.043 * ((i * 2) % 4)));
    const seg = p < 0.49 ? 0 : p < 0.75 ? 1 : p < 0.91 ? 2 : 3,
      times = [0, 0.49, 0.75, 0.91, 1];
    const u = (p - times[seg]) / (times[seg + 1] - times[seg]);
    const lift = 4 * u * (1 - u) * [1, 0.403, 0.126, 0.028][seg];
    const remain = (1 - p) * (1 - p),
      inertia = remain * (1 + 0.38 * p);
    const jitter = sin(seed * 32.61 + i * 48.67);
    const radius = (size * (1 - 0.135 * remain + 0.074 * lift)) / 2;
    const safeY = Math.max(y * H - radius * 1.58, 0);
    const dx = dir * sin(p * PI * 3.75 + 0.65 * i) * size * remain * 0.69 + (x - 0.5) * size * remain * 0.56;
    const dy =
      (0.5 - y) * size * inertia + 0.21 * size * remain - Math.min(0.51 * size, safeY + 0.055 * size) * lift;
    const X = Math.max(radius * 1.47, Math.min(W - radius * 1.47, x * W + dx));
    const Y = Math.max(radius * 1.38, Math.min(H - radius * 1.36, y * H + dy));
    return {
      x: X,
      y: Y,
      r: radius,
      z: lift,
      face: values[i],
      ax: rx + inertia * PI * (2.6 + 0.33 * jitter) + 0.065 * lift,
      ay: ry + dir * inertia * PI * (2.05 + 0.34 * i) - dir * 0.12 * lift,
      az: rz + jitter * 0.054 + dir * inertia * PI * (1.5 + 0.42 * jitter),
    };
  });
  // 在台面上做四次分离，避免落定后的骰子互相遮挡。
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = dice[i],
          b = dice[j],
          dx = b.x - a.x,
          dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01,
          push = ((a.r + b.r) * 1.28 - dist) * 0.5;
        if (push <= 0) continue;
        const px = (dx * push) / dist,
          py = (dy * push) / dist;
        a.x = Math.max(a.r * 1.4, a.x - px);
        b.x = Math.min(W - b.r * 1.4, b.x + px);
        a.y = Math.max(a.r * 1.4, Math.min(H - a.r * 1.4, a.y - py));
        b.y = Math.max(b.r * 1.4, Math.min(H - b.r * 1.4, b.y + py));
      }
  dice.sort((a, b) => (a.z - b.z) * H + a.y - b.y);
  return { dice, size };
}

function drawShadows(ctx, dice) {
  if (!ctx.createRadialGradient) return;
  function shade(x, y, a, b, opacity, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(a, b);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, "rgba(5,4,32," + opacity + ")");
    g.addColorStop(0.53, "rgba(9,5,36," + opacity * 0.65 + ")");
    g.addColorStop(1, "rgba(8,5,32,0)");
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  for (const d of dice) {
    const r = d.r,
      x = d.x,
      y = d.y,
      z = d.z;
    shade(x + r * 0.17, y + r * (0.53 + z * 0.39), r * (1.83 + 0.5 * z), r * 1.54, 0.68 - 0.37 * z, d.az);
    shade(x + r * 0.06, y + r * (0.48 + z * 0.65), r * 1.39, r * 1.06, 0.88 * (1 - z), d.az);
  }
}

function pipAt(face, column, row) {
  return (
    (!column && !row && face % 2 === 1) ||
    (column && row && (face > 3 || (face > 1 && column === -row))) ||
    (face === 6 && !row && column)
  );
}

function fourth(x) {
  const squared = x * x;
  return squared * squared;
}

// 正交光线与圆角立方体求交，在物体坐标中定位凹点、相邻面与反光。
// 内层全在本地缓冲区运行，使用乘法链计算整数次幂，避免每个像素调用多次 pow。
function rasterize(d, buf, side, quality) {
  buf.fill(0);
  const ca = cos(d.ax),
    sa = sin(d.ax),
    cb = cos(d.ay),
    sb = sin(d.ay),
    cc = cos(d.az),
    sc = sin(d.az);
  // Local axes in camera coordinates.
  const A = cb * cc,
    B = cb * sc,
    C = -sb;
  const D = sa * sb * cc - ca * sc,
    E = sa * sb * sc + ca * cc,
    F = sa * cb;
  const G = ca * sb * cc + sa * sc,
    J = ca * sb * sc - sa * cc,
    K = ca * cb;
  const ic = 1 / (C || 1e-10),
    iff = 1 / (F || 1e-10),
    ik = 1 / (K || 1e-10);
  const ac = abs(ic),
    af = abs(iff),
    ak = abs(ik);
  const vf = d.face,
    vx = adjacentFaces[vf][0],
    vy = adjacentFaces[vf][1];
  const faceX = C > 0 ? vx : 7 - vx,
    faceY = F > 0 ? vy : 7 - vy,
    faceZ = K > 0 ? vf : 7 - vf;
  const step = 1 / (d.r * quality),
    half = side * 0.5,
    h = 0.624,
    rho = 1 - h;
  for (let j = 0; j < side; j++) {
    const y = (j + 0.5 - half) * step;
    for (let i = 0; i < side; i++) {
      const x = (i + 0.5 - half) * step;
      if (x * x + y * y > 2.13) continue;
      const a = A * x + B * y,
        b = D * x + E * y,
        c = G * x + J * y;
      const e1 = -a * ic,
        e2 = -b * iff,
        e3 = -c * ik;
      let z = Math.min(e1 + ac, e2 + af, e3 + ak);
      const far = Math.max(e1 - ac, e2 - af, e3 - ak);
      if (z <= far) continue;
      let u,
        v,
        w,
        ox,
        oy,
        oz,
        dist,
        hit = false;
      for (let k = 0; k < 8; k++) {
        u = a + z * C;
        v = b + z * F;
        w = c + z * K;
        ox = u > h ? u - h : u < -h ? u + h : 0;
        oy = v > h ? v - h : v < -h ? v + h : 0;
        oz = w > h ? w - h : w < -h ? w + h : 0;
        dist = sqrt(ox * ox + oy * oy + oz * oz);
        if (dist <= rho + 0.00012) {
          hit = true;
          break;
        }
        const along = ox * C + oy * F + oz * K;
        if (along <= 0.000001) break;
        z -= ((dist - rho) * dist) / along;
        if (z < far) break;
      }
      if (!hit) continue;
      const nx = (A * ox + D * oy + G * oz) / dist,
        ny = (B * ox + E * oy + J * oz) / dist,
        nz = (C * ox + F * oy + K * oz) / dist;
      const facing = Math.min(1, Math.max(0, nz));
      const light = Math.max(0, -0.37 * nx - 0.575 * ny + 0.729 * facing);
      const glint = Math.max(0, -0.226 * nx - 0.328 * ny + 0.917 * facing);
      const rim = (1 - facing) * (1 - facing) * (1 - facing);
      const strip = fourth(Math.max(0, -0.15 * nx - 0.848 * ny + 0.507 * facing));
      const back = fourth(Math.max(0, 0.784 * nx - 0.35 * ny + 0.51 * facing));
      const g4 = fourth(glint),
        g8 = g4 * g4;
      const spec =
        27 * fourth(g8) * g8 * glint * glint * glint + 67 * fourth(strip) * strip + 41 * back * back * back;
      const top = 85 + 115 * facing + 72 * light - 12 * y - 9 * x + spec;
      const bounce = 39 * (1 - light) * (0.53 + Math.max(0, ny) * 0.47);
      const sideShade = (1 - facing) * (17 + 56 * (0.58 * y + 0.42 * x));
      const rolloff = 7 * x * x + 12 * y * y + sideShade;
      let redChannel = top - 7 + 9 * (1 - facing) + rim * 33 + bounce - rolloff;
      let greenChannel = top - 5 + rim * 36 + bounce - rolloff;
      let blueChannel =
        125 + 90 * facing + 37 * light - 11 * y - 8 * x + spec + 36 * rim + 0.36 * bounce - rolloff * 0.74;
      let pu, pv, Q, tx, ty, bx, by;
      if (!ox && !oy) {
        pu = u;
        pv = v;
        Q = faceZ;
        tx = A;
        ty = B;
        bx = D;
        by = E;
      } else if (!ox && !oz) {
        pu = u;
        pv = w;
        Q = faceY;
        tx = A;
        ty = B;
        bx = G;
        by = J;
      } else if (!oy && !oz) {
        pu = w;
        pv = v;
        Q = faceX;
        tx = G;
        ty = J;
        bx = D;
        by = E;
      }
      if (Q) {
        const k = Q === 6 ? 0.45 : 0.427;
        const column = pu > k * 0.5 ? 1 : pu < -0.5 * k ? -1 : 0,
          row = pv > k * 0.5 ? 1 : pv < -0.5 * k ? -1 : 0;
        if (pipAt(Q, column, row)) {
          const radius = Q === 1 ? 0.218 : Q === 4 ? 0.171 : Q === 6 ? 0.144 : 0.166;
          const dx = (pu - column * k) / radius,
            dy = (pv - row * k) / radius,
            rr = dx * dx + dy * dy;
          if (rr < 1.56) {
            const rr1 = sqrt(rr),
              dr = dx * (tx * 0.44 + ty * 0.83) + dy * (bx * 0.44 + by * 0.83);
            const red = Q === 1 || Q === 4;
            const occl = 1 - 0.44 * Math.max(0, 1 - facing);
            const edge = Math.min(1, Math.max(0, ((1.015 - rr1) * radius) / step + 0.51));
            const shine = Math.max(0, 1 - ((dx + 0.24) ** 2 + (dy + 0.45) ** 2) * 10);
            const cup = dr * 22 - rr * 16 + shine * 19;
            const lip = (dr * 78 - 12) * Math.max(0, 1 - abs(rr1 - 1.048) * 6);
            const rp = (red ? 222 + cup * 1.95 : 32 + cup * 0.89) * occl;
            const gp = (red ? 44 + cup * 1.54 : 29 + cup * 0.89) * occl;
            const bp = (red ? 42 + cup * 1.35 : 53 + cup * 1.03) * occl;
            redChannel = (redChannel + lip) * (1 - edge) + rp * edge;
            greenChannel = (greenChannel + lip) * (1 - edge) + gp * edge;
            blueChannel = (blueChannel + lip) * (1 - edge) + bp * edge;
          }
        }
      }
      const offset = 4 * (j * side + i);
      buf[offset] = redChannel;
      buf[offset + 1] = greenChannel;
      buf[offset + 2] = blueChannel;
      buf[offset + 3] = 255;
    }
  }
}

function makePixels(surface, ctx, width, height) {
  if (!ctx.putImageData) return null;
  if (ctx.createImageData) return ctx.createImageData(width, height);
  if (surface.createImageData) return surface.createImageData(width, height);
  if (ctx.getImageData) return ctx.getImageData(0, 0, width, height);
  return null;
}

// 离屏只需容纳一颗骰子。每帧复用同一张 ImageData，一次上传整颗，
// 画布销毁后 WeakMap 不再持有它，避免切换页面时积累像素缓存。
function paintSprites(ctx, cache, dice, side, quality) {
  if (!cache.surface) {
    cache.surface = wx.createOffscreenCanvas({ type: "2d", width: side, height: side });
    cache.painter = cache.surface.getContext("2d");
  }
  const { surface, painter } = cache;
  if (cache.side !== side) {
    if (surface.width !== side) surface.width = side;
    if (surface.height !== side) surface.height = side;
    cache.sprite = makePixels(surface, painter, side, side);
    cache.side = side;
  }
  if (!cache.sprite) return false;
  drawShadows(ctx, dice);
  const length = side / quality;
  for (const d of dice) {
    rasterize(d, cache.sprite.data, side, quality);
    painter.putImageData(cache.sprite, 0, 0);
    ctx.drawImage(surface, d.x - length * 0.5, d.y - length * 0.5, length, length);
  }
  return true;
}

// 无离屏画布时复用同一光照模型，在本地合成整帧，避免逐像素跨桥。
// 仅在上述路径不可用时才申请这个缓冲区。
function paintFrame(canvas, ctx, cache, dice, side, quality) {
  const { width, height } = canvas;
  if (cache.width !== width || cache.height !== height) {
    cache.frame = makePixels(canvas, ctx, width, height);
    cache.width = width;
    cache.height = height;
  }
  if (!cache.frame) return false;
  if (cache.side !== side) {
    cache.sprite = { data: new Uint8ClampedArray(side * side * 4) };
    cache.side = side;
  }
  const data = cache.sprite.data,
    frame = cache.frame.data;
  const dest = new Uint32Array(frame.buffer, frame.byteOffset, width * height);
  const src = new Uint32Array(data.buffer);
  dest.fill(0);
  const half = side / (2 * quality);
  for (const d of dice) {
    rasterize(d, data, side, quality);
    const left = d.x - half,
      top = d.y - half;
    const x1 = Math.max(0, Math.ceil(left - 0.5)),
      x2 = Math.min(width, Math.ceil(d.x + half - 0.5));
    const y1 = Math.max(0, Math.ceil(top - 0.5)),
      y2 = Math.min(height, Math.ceil(d.y + half - 0.5));
    for (let y = y1; y < y2; y++) {
      const row = Math.floor((y + 0.5 - top) * quality) * side;
      for (let x = x1; x < x2; x++) {
        const color = src[row + Math.floor((x + 0.5 - left) * quality)];
        if (color) dest[y * width + x] = color;
      }
    }
  }
  ctx.putImageData(cache.frame, 0, 0);
  ctx.globalCompositeOperation = "destination-over";
  drawShadows(ctx, dice);
  return true;
}

// 某些低版本实现连 ImageData 也不可用，至少保证点数和红黑配色可识别。
function paintSimple(ctx, dice) {
  drawShadows(ctx, dice);
  for (const d of dice) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.az);
    ctx.scale(d.r, d.r);
    ctx.fillStyle = "#f7f8ff";
    ctx.beginPath();
    ctx.moveTo(-0.55, -1);
    ctx.lineTo(0.55, -1);
    ctx.quadraticCurveTo(1, -1, 1, -0.55);
    ctx.lineTo(1, 0.55);
    ctx.quadraticCurveTo(1, 1, 0.55, 1);
    ctx.lineTo(-0.55, 1);
    ctx.quadraticCurveTo(-1, 1, -1, 0.55);
    ctx.lineTo(-1, -0.55);
    ctx.quadraticCurveTo(-1, -1, -0.55, -1);
    ctx.fill();
    ctx.fillStyle = d.face === 1 || d.face === 4 ? "#de2c2a" : "#201d35";
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        if (!pipAt(d.face, i, j)) continue;
        ctx.beginPath();
        ctx.arc(i * 0.54, j * 0.54, d.face === 1 ? 0.235 : 0.165, 0, 2 * PI);
        ctx.fill();
      }
    ctx.restore();
  }
}

function paintDice(canvas, values, progress = 1, resolution = REST_RESOLUTION) {
  if (!canvas || !canvas.width || !canvas.height || !Array.isArray(values)) return false;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const { width, height } = canvas;
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
  ctx.save();
  try {
    if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!values.length) return false;
    const faces = values
      .slice(0, 6)
      .map((value) => (Number.isInteger(value) && value >= 1 && value <= 6 ? value : 1));
    const { dice, size } = placeDice(faces, t, width, height * (780 / 909));
    const quality = Math.min(1, resolution / width, (t < 1 ? ROLL_RESOLUTION : REST_RESOLUTION) / width);
    const side = Math.ceil(size * 1.76 * quality);
    let cache = buffers.get(canvas);
    if (!cache) {
      cache = {
        offscreen:
          typeof wx !== "undefined" && typeof wx.createOffscreenCanvas === "function" && !!ctx.drawImage,
      };
      buffers.set(canvas, cache);
    }
    if (cache.offscreen) {
      try {
        if (paintSprites(ctx, cache, dice, side, quality)) return true;
      } catch {
        // 部分真机可创建离屏画布，但不能将其作为 drawImage 的来源。
        ctx.clearRect(0, 0, width, height);
      }
      cache = { offscreen: false };
      buffers.set(canvas, cache);
    }
    if (!cache.simple) {
      try {
        if (paintFrame(canvas, ctx, cache, dice, side, quality)) return true;
      } catch {
        // 回退后不再访问失败的像素接口。
      }
      buffers.set(canvas, { simple: true });
    }
    paintSimple(ctx, dice);
    return true;
  } finally {
    ctx.restore();
  }
}

function fillEllipse(ctx, x, y, a, b, fill, stroke, weight = 2) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(a, b);
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, 2 * PI);
  ctx.restore();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
}

function cupFinish(ctx, x, y, width, height, blue = false) {
  if (!ctx.createLinearGradient) return blue ? "#407cfe" : "#c7dcfb";
  // 原稿的渐变使用元素边界坐标，横纵缩放不一致时需要换算颜色轴。
  const dx = (blue ? 0.96 : 0.93) / width,
    dy = (blue ? 0.15 : 0.24) / height;
  const d = dx * dx + dy * dy;
  const g = ctx.createLinearGradient(x, y, x + dx / d, y + dy / d);
  const stops = blue
    ? [
        [0, "#0d3089"],
        [0.12, "#2c64e0"],
        [0.32, "#77acff"],
        [0.54, "#407cfe"],
        [0.87, "#1241bf"],
        [1, "#2750b5"],
      ]
    : [
        [0, "#86aceb"],
        [0.28, "#ffffff"],
        [0.55, "#c7dcfb"],
        [0.84, "#b0ccff"],
        [1, "#84a2eb"],
      ];
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  return g;
}

function cupEmblem(ctx) {
  fillEllipse(ctx, 118, 136, 44, 44, "#194bbf", cupFinish(ctx, 74, 92, 88, 88));
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#c2ddff";
  ctx.beginPath();
  if (ctx.setLineDash) ctx.setLineDash([2, 4]);
  ctx.arc(118, 136, 39, 0, 2 * PI);
  ctx.stroke();
  if (ctx.setLineDash) ctx.setLineDash([]);
  ctx.translate(93, 111);
  ctx.scale(50 / 24, 50 / 24);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(10.6, 2.1);
  ctx.quadraticCurveTo(12, 1.3, 13.4, 2.1);
  ctx.lineTo(20.4, 6.1);
  ctx.quadraticCurveTo(21.7, 6.9, 21.7, 8.4);
  ctx.lineTo(21.7, 15.8);
  ctx.quadraticCurveTo(21.7, 17.35, 20.35, 18.12);
  ctx.lineTo(13.35, 22.12);
  ctx.quadraticCurveTo(12, 22.9, 10.65, 22.12);
  ctx.lineTo(3.65, 18.12);
  ctx.quadraticCurveTo(2.3, 17.34, 2.3, 15.8);
  ctx.lineTo(2.3, 8.3);
  ctx.quadraticCurveTo(2.3, 6.75, 3.65, 6);
  ctx.closePath();
  ctx.moveTo(2.9, 7);
  ctx.lineTo(12, 12.25);
  ctx.lineTo(21.1, 7);
  ctx.moveTo(12, 12.25);
  ctx.lineTo(12, 22.25);
  ctx.stroke();
  for (const [x, y, a, b] of [
    [8.4, 7, 1.35, 0.85],
    [12, 5, 1.35, 0.85],
    [12, 9, 1.35, 0.85],
    [15.6, 7, 1.35, 0.85],
    [5.6, 12.1, 0.9, 1.25],
    [8.6, 17, 0.9, 1.25],
    [16.9, 14.6, 1, 1.45],
  ]) {
    fillEllipse(ctx, x, y, a, b, "#ffffff");
  }
}

function paintCup(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return false;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const { width, height } = canvas;
  const scale = (width * 0.578) / 236;
  ctx.save();
  try {
    if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(width * 0.5 - 118 * scale, height * 0.07);
    ctx.scale(scale, scale);
    ctx.save();
    ctx.shadowColor = "rgba(0,20,53,.68)";
    ctx.shadowOffsetY = 11 * scale;
    ctx.shadowBlur = 20 * scale;
    fillEllipse(ctx, 120, 220, 108, 24, "rgba(7,23,51,.7)");
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(43, 32);
    ctx.quadraticCurveTo(118, -12, 193, 32);
    ctx.lineTo(220, 201);
    ctx.bezierCurveTo(219, 245, 18, 245, 16, 201);
    ctx.closePath();
    ctx.fillStyle = cupFinish(ctx, 16, 10, 204, 224, true);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#a1c7ff";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(18, 185);
    ctx.bezierCurveTo(15, 224, 220, 224, 218, 185);
    ctx.lineTo(220, 201);
    ctx.bezierCurveTo(219, 240, 15, 240, 16, 201);
    ctx.closePath();
    ctx.fillStyle = cupFinish(ctx, 16, 185, 204, 45.25);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(21, 173);
    ctx.bezierCurveTo(21, 213, 215, 213, 215, 173);
    ctx.moveTo(40, 54);
    ctx.bezierCurveTo(40, 91, 196, 91, 196, 54);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#bedaff";
    ctx.stroke();
    fillEllipse(ctx, 118, 34, 77, 24, cupFinish(ctx, 41, 10, 154, 48));
    fillEllipse(ctx, 118, 31, 75, 22, "#568efa", "#f8fcff");
    fillEllipse(ctx, 118, 32, 65, 16.5, "#194acc", "#96caff");
    cupEmblem(ctx);
    return true;
  } finally {
    ctx.restore();
  }
}

// The texture belongs to the tray. It stays still while the cup and dice move.
function paintFelt(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 550;
    canvas.height = 580;
    const ctx = canvas.getContext("2d");
    const pixels = makePixels(canvas, ctx, canvas.width, canvas.height);
    if (!pixels) return;
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const level = Math.random();
      data[i] = 196 * level;
      data[i + 1] = 223 * level;
      data[i + 2] = 255 * level;
      data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  } catch { /* The radial felt gradient remains visible without ImageData. */ }
}

module.exports = { paintDice, paintCup, paintFelt };
