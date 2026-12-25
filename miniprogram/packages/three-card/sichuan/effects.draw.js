// Canvas choreography from the approved v17 table. Positions are in a 1000 × 500 scene.
// Only the renderer owns transforms. The caller supplies the tile, seat and decoded online sprites.
const actions = {
  pung: { title: "碰", duration: 480 },
  kong: { title: "明杠", subtitle: "刮风", duration: 790 },
  dark: { title: "暗杠", subtitle: "下雨", duration: 860 },
  add: { title: "补杠", subtitle: "刮风", duration: 790 },
  hu: { title: "胡", duration: 650 },
  self: { title: "自摸", duration: 740 },
  two: { title: "一炮双响", duration: 2040 },
  three: { title: "一炮三响", duration: 2040 },
  moon: { title: "海底捞月", subtitle: "最后一张 · 自摸", duration: 2890 },
  bloom: { title: "杠上开花", subtitle: "杠后补牌 · 自摸", duration: 2730 },
  point: { title: "点杠花", subtitle: "杠后补牌 · 点杠方付分", duration: 2730 },
};
const kongs = ["kong", "dark", "add"];

// At rest the face uses 9 × 3 cells. During a flip the last eight frames each
// own three rows of ink. Never reveal the suit on the concealed frames.
function drawTile(g, { images, n }, frame) {
  if (!(n >= 1 && n <= 29 && n % 10 > 0)) frame = 0;
  const col = (n % 10) - 1,
    row = Math.floor(n / 10);
  const open = frame >= 8;
  const { turn, turnInk, rack, cap, rackInk } = images;
  const flip = frame >= 0 && turn && (!open || turnInk);
  const body = open || frame < 0 ? rack : cap;
  if (flip) g.drawImage(turn, (frame % 4) * 88, Math.floor(frame / 4) * 106, 88, 106, -44, -53, 88, 106);
  else if (body) g.drawImage(body, -31, -48, 62, 96);
  else {
    g.fillStyle = open || frame < 0 ? "#fff9eb" : "#198a4c";
    g.fillRect(-30, -45, 60, 90);
  }
  g.shadowColor = "transparent";
  g.shadowBlur = g.shadowOffsetY = 0;
  if (!open && frame >= 0) return;
  if (flip) g.drawImage(turnInk, col * 88, (3 * (frame - 8) + row) * 106, 88, 106, -44, -53, 88, 106);
  else if (rackInk) {
    const w = rackInk.width / 9,
      h = rackInk.height / 3;
    g.drawImage(rackInk, col * w, row * h, w, h, -31, -48, 62, 96);
  } else {
    g.fillStyle = ["#ac1b18", "#164f9f", "#077048"][row];
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 32px sans-serif";
    g.fillText(String(col + 1), 0, -10);
    g.fillText("万筒条"[row], 0, 21);
  }
}

function drawTitle(g, kind, t, text) {
  const blue = kind === "pung" || kind === "dark";
  const headline = actions[kind].title,
    n = headline.length;
  const compact = ["pung", "kong", "dark", "add", "hu", "self"].includes(kind);
  const fs = compact ? (n === 1 ? 99 : 90) : 75,
    y = compact ? 210 : 215;
  const enter = Math.min(1, Math.max(0, (t - 0.17) / 0.165));
  const exit = Math.min(1, Math.max(0, (t - 0.79) / 0.21));
  if (!enter || exit === 1) return;
  g.save();
  g.translate(500, y);
  g.globalAlpha *= Math.min(1, enter * 3) * (1 - exit ** 2);
  const z = 0.72 + 0.28 * (1 - (1 - enter) ** 3);
  g.scale(z, z);
  g.transform(1, -0.034, -0.09, 1, 0, 0);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.font = "900 " + fs + 'px "STKaiti","Kaiti SC","KaiTi","Songti SC","Noto Serif CJK SC","PingFang SC",serif';
  const ink = g.createLinearGradient(0, -fs * 0.48, 0, fs * 0.49);
  (blue ? ["#ffffff", "#ecffff", "#8cf3ff", "#efffff", "#70e5ff"] : ["#fffaaf", "#fffef2", "#ffeb82", "#ffb524", "#ffe783"]).forEach(
    (c, i) => ink.addColorStop([0, 0.28, 0.51, 0.82, 1][i], c),
  );
  g.shadowOffsetY = 6;
  g.shadowColor = "#041546a6";
  g.shadowBlur = 10;
  const type = (col, w, y) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.strokeText(headline, 0, y);
  };
  type(blue ? "#143994" : "#6f2505", fs * 0.168, 5);
  g.shadowColor = "transparent";
  type(blue ? "#1183db" : "#d76a07", fs * 0.12, 2);
  type(blue ? "#11509d" : "#9f3d05", fs * 0.1, -1);
  type(blue ? "#f6fdff" : "#fff9cf", fs * 0.045, -1);
  type(ink, fs * 0.027, 0);
  g.fillStyle = ink;
  g.fillText(headline, 0, 0);
  if (t < 0.62) {
    const shine = g.createLinearGradient(-n * fs * 0.85 + fs * n * t * 2.29, -40, -n * fs * 0.85 + fs * n * t * 2.29 + 73, -13);
    shine.addColorStop(0, "#ffffff00");
    shine.addColorStop(0.5, "#ffffffdd");
    shine.addColorStop(1, "#ffffff00");
    g.fillStyle = shine;
    g.fillText(headline, 0, 0);
  }
  g.restore();
  if (text && enter > 0.6) {
    g.save();
    g.globalAlpha = Math.min(1, (enter - 0.6) * 3) * (1 - exit);
    g.translate(500, y + 61);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = '700 18px "PingFang SC","Microsoft YaHei",sans-serif';
    const w = g.measureText(text).width / 2 + 45;
    const shadow = g.createLinearGradient(-w, 0, w, 0);
    [0, 0.23, 0.78, 1].forEach((p, i) => shadow.addColorStop(p, i === 0 || i === 3 ? "#02184300" : "#071d52ec"));
    g.fillStyle = shadow;
    g.fillRect(-w, -15, w * 2, 30);
    g.fillStyle = "#fff6d0";
    g.shadowBlur = 5;
    g.shadowColor = "#06163c";
    g.fillText(text, 0, 0);
    g.restore();
  }
}

// Flower petals, moonlit waves, the three-tile collision and the lanterns share
// the same pen, timing functions and deterministic particle seeds.
function drawCelebration(g, kind, t, src) {
  const tau = 2 * Math.PI,
    C = Math.cos,
    S = Math.sin,
    sea = kind === "moon",
    u = t * tau;
  const clamp = (x) => Math.min(1, Math.max(0, x)),
    rise = (start, end) => 1 - (1 - clamp((t - start) / (end - start))) ** 3;
  const rnd = (n) => {
    const a = S(n * 12.455 + 6.72) * 26715.441;
    return a - Math.floor(a);
  };
  const hold = (x, y, sx = 1, sy = sx, angle = 0, a = 1) => {
    g.save();
    g.translate(x, y);
    if (angle) g.rotate(angle);
    g.scale(sx, sy);
    g.globalAlpha *= clamp(a);
  };
  const end = () => g.restore(),
    fade = clamp(t / 0.115) * clamp((1 - t) / 0.17),
    open = rise(0, 0.3);
  const stops = (gr, colors) => {
    colors.forEach((c, i) => gr.addColorStop(i / (colors.length - 1), c));
    return gr;
  };
  const grad = (y1, y2, ...colors) => stops(g.createLinearGradient(0, y1, 0, y2), colors);
  const shape = (fill, stroke, w, x, y, ...segs) => {
    g.beginPath();
    g.moveTo(x, y);
    for (const p of segs) {
      if (p.length === 6) g.bezierCurveTo(...p);
      else if (p.length === 4) g.quadraticCurveTo(...p);
      else g.lineTo(...p);
    }
    if (fill) {
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = w;
      g.stroke();
    }
  };
  const line = (c, w, ...pts) => shape(null, c, w, ...pts),
    area = (c, ...pts) => shape(c, null, 0, ...pts);
  const dot = (x, y, r, c) => {
    g.beginPath();
    g.arc(x, y, r, 0, tau);
    g.fillStyle = c;
    g.fill();
  };
  const haze = (x, y, w, h, ...colors) => {
    hold(x, y, w, h);
    dot(0, 0, 1, stops(g.createRadialGradient(0, 0, 0, 0, 0, 1), colors));
    end();
  };
  const arc = (x, y, r, a, b, c, w) => {
    g.beginPath();
    g.arc(x, y, r, a, b);
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke();
  };
  function star(x, y, r, c = "#fff7c9", spin = 0) {
    hold(x, y, r, r, spin);
    area(
      c,
      0,
      -1.24,
      [0.09, -0.2, 0.16, -0.12, 0.78, 0],
      [0.16, 0.12, 0.09, 0.2, 0, 1.24],
      [-0.09, 0.2, -0.16, 0.12, -0.78, 0],
      [-0.16, -0.12, -0.09, -0.2, 0, -1.24],
    );
    end();
  }
  function twinkles(n, offset) {
    for (let i = 1; i <= n; i++) {
      const f = i + offset,
        k = rnd(f),
        a = rnd(f * 7) * tau,
        r = 0.43 + 0.57 * rnd(f * 3);
      let x = 500 + C(a) * r * 368 * open,
        y = 177 + S(a) * r * 159 - 14 * t + 7 * S(u + f);
      if (Math.abs(x - 500) < 181 && y > 172 && y < 268) continue;
      const pulse = 0.52 + 0.47 * S(u * (2 + rnd(f * 2)) + f);
      if (i % 5 === 0) star(x, y, (3 + k * 5.1) * pulse, sea ? "#ffefa8" : "#fffadb", 0.25 * S(u + f));
      else dot(x, y, (0.6 + k * 1.6) * pulse, k > 0.55 ? "#ffdf80" : sea ? "#e9ffff" : "#ff9c4b");
    }
  }
  function cloud(x, y, s, flipped) {
    hold(x, y, s * (flipped ? -1 : 1), s);
    const gold = "#ffe599";
    area(
      "#ffb44132",
      -86,
      3,
      [-51, 2, -47, -7, -26, -6],
      [-16, -7, -12, -1, -4, -4],
      [1, -8, 11, -23, 31, -17],
      [47, -14, 50, -5, 97, -5],
      [62, 1, 49, 1, 40, 5],
      [2, 13, -15, -1, -86, 3],
    );
    line(gold, 1.25, -111, 4, [-58, 5, -47, -8, -26, -6], [-15, -6, -7, 0, 2, -7], [21, -30, 33, -11, 49, -9], [63, -6, 95, -6, 108, -8]);
    line("#ffdc7499", 0.95, -30, 2, [25, 4, 11, -17, 34, -9], [45, -5, 65, -3, 86, -4]);
    line("#fff9ce", 1.5, -55, 8, [-37, 8, -14, 6, 2, 7]);
    end();
  }
  function wave(x, y, scale, side, phase) {
    const f = rise(0.04 + phase * 0.024, 0.36 + phase * 0.02);
    hold(
      x + side * (1 - f) * -42,
      y + (1 - f) * 100 + 4 * S(u * 1.55 + phase),
      side * scale * 0.9,
      scale * (0.55 + 0.45 * f + 0.035 * S(u * 2 + phase)),
      0,
      f,
    );
    const deep = grad(-27, 164, "#9dfffd", "#15b4e3", "#1160bb", "#132d74", "#0d214a00");
    area(
      deep,
      -154,
      144,
      [-99, 100, -126, 32, -58, -3],
      [-27, -23, 30, -31, 54, 1],
      [69, 21, 54, 41, 40, 38],
      [55, 23, 38, 8, 21, 19],
      [-21, 51, 55, 123, 186, 153],
      [124, 175, -99, 182, -154, 144],
    );
    area("#055292b5", -108, 129, [-63, 75, -90, 18, 3, -4], [-50, 16, -39, 88, 19, 127], [-29, 126, -65, 142, -108, 129]);
    area("#23c9f473", -104, 132, [-40, 69, -100, 38, -13, 3], [-57, 34, -50, 83, -23, 103], [-57, 87, -37, 100, -104, 132]);
    for (let i = 0; i < 11; i++) {
      const d = i * 8,
        yy = 140 + 8 * S(u + i);
      line(i % 4 === 0 ? "#ffdc8ecd" : i % 2 ? "#9deaffbd" : "#2cd8fa85", i % 3 === 0 ? 1.9 : 1, 26 - d * 0.48, 6 + i * 1.3, [
        -15 - d * 0.71,
        2 + d * 0.22,
        -45 - d * 0.4,
        98 - d * 0.22,
        133 - d * 3.05,
        yy,
      ]);
    }
    line("#cefaffac", 2.6, 24, 16, [-12, 34, 25, 106, 129, 133]);
    line("#36ccfdd9", 3.6, 12, 22, [-18, 58, 41, 126, 145, 148]);
    line("#ffca66", 1.7, -153, 144, [-100, 101, -131, 29, -58, -5], [-20, -29, 40, -29, 57, 4]);
    const foam = grad(-26, 54, "#fffdea", "#dbffff", "#64dcff", "#13afed");
    area(
      foam,
      -130,
      103,
      [-113, 77, -123, 57, -102, 43],
      [-104, 32, -95, 28, -89, 23],
      [-88, 11, -79, 9, -71, 8],
      [-70, -3, -58, -10, -46, -9],
      [-42, -22, -23, -21, -16, -19],
      [-2, -27, 15, -24, 20, -19],
      [35, -24, 49, -12, 48, -7],
      [62, -9, 70, 8, 67, 15],
      [73, 27, 57, 41, 43, 40],
      [57, 29, 50, 15, 41, 17],
      [35, 9, 25, 9, 17, 16],
      [6, 12, -8, 24, -6, 36],
      [-13, 35, -19, 28, -16, 16],
      [-34, 26, -35, 43, -32, 51],
      [-42, 49, -47, 34, -45, 28],
      [-59, 32, -64, 45, -62, 56],
      [-67, 55, -70, 53, -72, 47],
      [-86, 50, -88, 74, -85, 81],
      [-95, 73, -95, 67, -96, 62],
      [-107, 83, -116, 87, -130, 103],
    );
    line(
      "#fffdf1",
      2.5,
      -97,
      44,
      [-95, 23, -78, 25, -70, 13],
      [-59, -1, -36, -3, -26, -8],
      [-9, -17, 7, -11, 21, -14],
      [58, -13, 64, 11, 56, 21],
    );
    line("#fff7cd", 1.5, -12, 25, [4, -13, 42, 2, 50, 14], [58, 26, 46, 43, 38, 36]);
    line("#0d91bb", 2, 0, 15, [14, -4, 45, -2, 52, 13]);
    for (let i = 0; i < 37; i++) {
      const a = -2.87 + rnd(i + 31) * 2.97,
        r = 1.06 + rnd(i + 78) * 0.46;
      const dx = 1 + C(a) * 67 * r,
        dy = 18 + S(a) * 36 * r - 4 * S(i + u);
      dot(dx, dy, 0.7 + rnd(i + 8) * 2.8, i % 2 ? "#f5ffff" : "#91e6ff");
    }
    for (let i = 1; i <= 12; i++) {
      const q = (t * 1.26 + rnd(i * phase + 1)) % 1;
      const dx = rnd(i * 55) * 160 - 81,
        xx = dx + q * dx * 0.5,
        yy = 2 - (1 - (dx * dx) / 6000) * 23 - q * (1 - q) * (85 + 100 * rnd(i + 44));
      hold(xx, yy, 1.45 + rnd(i * 13) * 2.55, 1.85 + rnd(i * 13) * 3.3, dx * 0.011 + (q - 0.5) * 2, Math.min(1, (1 - q) * 5, q * 7));
      area("#a9f9ff", 0, -2.15, [0.18, -0.77, 1, -0.13, 1, 0.5], [1, 1.75, -1, 1.75, -1, 0.5], [-1, -0.1, -0.27, -0.71, 0, -2.15]);
      dot(-0.28, 0.56, 0.49, "white");
      end();
    }
    end();
  }
  function moon() {
    haze(500, 171, 380, 177, "#193a97f7", "#0d398be6", "#1142819c", "#2064af00");
    haze(500, 153, 264, 160, "#1760cbea", "#17318793", "#0a267100");
    const f = rise(0.018, 0.35),
      y = 118 + (1 - f) * 140 + 3 * C(u * 1.1),
      r = 77 + 2 * S(u);
    haze(500, y, 175, 128, "#ffffcbdd", "#fff08d99", "#ffbb461f", "#fff59500");
    for (let j = 0; j < 3; j++) {
      const a = -2.93 + 0.38 * j + 0.19 * u;
      arc(500, y, r + 6 + j * 6, a, a + 3.3, j === 1 ? "#fff8bde0" : "#ffeaa368", j === 1 ? 1.25 : 0.7);
      star(500 + (r + 6 + j * 6) * C(a), y + (r + 6 + j * 6) * S(a), 5 + j * 1.6);
    }
    const disk = stops(g.createRadialGradient(488, y - 26, 12, 500, y, 79), ["#fffde5", "#fff8c3", "#ffe685", "#ffcc46", "#ff9d2a"]);
    dot(500, y, r + 1.9, "#fff5af");
    dot(500, y, r, disk);
    arc(500, y, r - 4, 0, tau, "#fffcba", 1.3);
    g.save();
    g.clip();
    for (let j = 1; j < 28; j++) {
      const a = rnd(j) * tau,
        d = rnd(j * 55) * r,
        x = 500 + C(a) * d;
      dot(x, y + d * S(a), rnd(j * 7) * 13 + 2, j % 2 ? "#ffae2512" : "#fffbca35");
    }
    for (let j = 0; j < 6; j++) {
      const a = -2 + 0.39 * j;
      arc(473, y - 17, 69 + j * 4, a, a + 0.76, "#fff7b475", 0.85);
    }
    end();
    cloud(370 - 12 * t, y + 1, 0.91, false);
    cloud(634 + 14 * t, y - 20, 0.84, true);
    for (let j = 0; j < 2; j++) {
      const side = j ? 1 : -1;
      hold(500, 198, side, 1);
      line("#58ccffa6", 1.4, 80, -79, [164, -72, 180, -193, 330, -75]);
      line("#ffc458cd", 1, 78, -50, [134, -76, 226, -132, 317, -50]);
      end();
    }
    haze(500, 231, 341, 103, "#17437dff", "#0c478fff", "#163479c5", "#12316600");
    wave(269, 136, 1, 1, 1);
    wave(726, 145, 1, -1, 2);
    haze(500, 224, 280, 77, "#061733fa", "#091f4fe8", "#092e6600");
    for (let j = 0; j < 25; j++) {
      const yy = 257 + j * 2.87 + S(j + u) * 1.3,
        x = 500 + S(j * 9 + u) * 18,
        w = (0.1 + rnd(24 * j)) * Math.max(6, 70 - j * 1.8);
      hold(x, yy, 1, 1, 0, (1 - j / 26) * 0.8);
      area(j % 3 ? "#ffd65b" : "#fff9bf", -w, 0, [-w * 0.5, -1.1, w * 0.2, -0.7, w, 0], [w * 0.18, 1.5, -w * 0.3, 2, -w, 0]);
      end();
    }
    wave(224, 221, 0.54, 1, 3);
    wave(766, 224, 0.52, -1, 4);
    for (let j = 0; j < 2; j++) {
      hold(500, 289, j ? 1 : -1, 1);
      for (let i = 0; i < 6; i++) {
        const yy = i * 3 + 4 * S(u + i * 0.5);
        line(
          i === 2 ? "#ffe689cb" : i % 2 ? "#16add3bb" : "#9effffbb",
          i === 0 ? 2 : 1,
          1 + i * 16,
          11 + yy,
          [116, 28 + yy, 137, -36 + yy, 203, -14 + yy],
          [250 + i * 4, 4 + yy, 280, -5 + yy, 317, -42 + yy],
        );
      }
      end();
    }
    for (let j = 0; j < 6; j++) star(451 + rnd(j * 45) * 98, 261 + j * 8, 2 + 3 * Math.abs(S(u * 2 + j)));
    twinkles(67, 74);
  }
  function blossom(x, y, r, index, cream) {
    const f = rise(0.016 * index, 0.24 + 0.02 * index);
    if (!f) return;
    hold(x, y + (1 - f) * 34 + 3 * S(u + index), r / 100, (r * 0.91) / 100, (1 - f) * 0.25 + 0.04 * S(u + index), f);
    haze(0, 0, 151, 149, "#fff49d", "#ffaf2a8a", "#ff705900");
    const colors = cream
      ? [
          ["#ff614d", "#ff9a5c", "#ffd7a0", "#fffce1"],
          ["#df402a", "#ff8b48", "#fff2c0", "#fffceb"],
          ["#e43f2b", "#ff8a45", "#ffdb8d", "#fffad0"],
          ["#ea5e2a", "#ffb033", "#ffe886", "#fffcd3"],
        ]
      : [
          ["#b51549", "#e62843", "#ff614d", "#ffcca5"],
          ["#cb1235", "#f63537", "#ff8c60", "#fff4cd"],
          ["#d02728", "#f84927", "#ffae50", "#fff5b7"],
          ["#da4510", "#ff7a0e", "#ffcf32", "#ffffc4"],
        ];
    for (let layer = 0; layer < 4; layer++) {
      if (r < 55 && layer === 2) continue;
      const n = (r < 55 ? [8, 7, 5, 4] : r < 90 ? [10, 8, 7, 5] : [12, 10, 8, 6])[layer],
        z = [1, 0.81, 0.59, 0.39][layer] * rise(0.008 * index + 0.032 * layer, 0.23 + 0.036 * layer + 0.008 * index);
      if (z < 0.01) continue;
      const paint = grad(-2, -100, ...colors[layer]);
      for (let j = 0; j < n; j++) {
        const k = 44 * layer + j + 13 * index,
          a = (tau * j) / n + layer * 0.32 + index * 1.1 + rnd(k) * 0.115;
        const len = z * (0.9 + 0.16 * rnd(k + 53) + 0.033 * S(2 * u + k)),
          w = (1 + layer * 0.21) * z * (r < 55 ? 1.4 : r < 90 ? 1.17 : 1);
        hold(0, 0, w, len, a);
        const dx = 6 * S(k * 55);
        shape(
          paint,
          r < 55 ? null : "#ffe7a6",
          0.94,
          1,
          0,
          [-15, -16, -39, -44, -34, -74],
          [-32, -92, -27, -99, -13, -94],
          [-9, -101, -2 + dx, -101, 3 + dx, -96],
          [18, -107, 36, -95, 35, -79],
          [39, -47, 23, -22, 1, 0],
        );
        area(
          "#fff5b966",
          -34,
          -74,
          [-32, -95, -26, -98, -13, -94],
          [-10, -101, -3 + dx, -101, 3 + dx, -96],
          [21, -108, 33, -91, 33, -83],
          [17, -99, 11, -79, 0, -84],
          [-15, -89, -22, -76, -28, -62],
        );
        if (r > 55) area("#b813322e", 1, 0, [-11, -25, 18, -60, 31, -73], [37, -42, 19, -20, 1, 0]);
        if (r > 55)
          area(
            "#fffdd049",
            1,
            0,
            [-6, -20, -27, -48, -18, -75],
            [-17, -48, -8, -49, -5, -38],
            [1, -62, 14, -66, 18, -76],
            [3, -46, 6, -33, 1, 0],
          );
        if (r > 90) line("#fffdd1a6", 1.05, -5, -13, [-12, -37, -23, -51, -21, -81]);
        if (r > 55) line("#ffefb7c1", 0.9, -4, -4, [3, -43, 14, -72, 20, -77]);
        end();
      }
    }
    const core = rise(0.115, 0.36);
    if (core > 0) {
      hold(0, 0, core, core);
      dot(0, 0, 18, "#ce3213");
      haze(0, 0, 33, 33, "#ff7500", "#ffcc49ba", "#ffd43c00");
      for (let i = 0; i < (r < 55 ? 11 : r < 90 ? 19 : 29); i++) {
        const a = i * 2.4,
          d = 6 + 22 * rnd(i + index);
        line("#fff786", 1, 0, 0, [C(a - 0.18) * d * 0.65, S(a - 0.18) * d * 0.65, C(a) * d, S(a) * d]);
        dot(C(a) * d, S(a) * d, 1.3 + rnd(i * 20) * 1.7, i % 2 ? "#ffffcf" : "#ffdf53");
      }
      end();
    }
    end();
  }
  function leaf(x, y, d, a, red) {
    hold(x, y, d / 100, d / 100, a);
    const p = stops(
      g.createLinearGradient(0, -23, 0, 34),
      red ? ["#ffe9a6", "#ff7425", "#b00c1e", "#710e32"] : ["#fff9a8", "#ffc150", "#ee771b", "#c94324"],
    );
    shape(p, "#ffda67", 1.6, 0, 0, [34, -5, 61, -42, 101, -17], [69, -14, 53, 26, 0, 0]);
    line("#fff596", 1.6, 2, 0, [32, 5, 76, -29, 100, -17]);
    end();
  }
  function bloom() {
    haze(500, 178, 375, 168, "#8b0a36ed", "#931836cb", "#c4402e77", "#ee532800");
    haze(500, 152, 253, 151, "#fff69dff", "#ff9c14ce", "#fb681800");
    for (let i = 0; i < 52; i++) {
      const a = i * 2.4,
        r = (0.74 + 0.26 * rnd(i * 47)) * open;

      const dx = 350 * C(a),
        dy = 160 * S(a);
      const gold = stops(g.createLinearGradient(500, 176, 500 + dx * r, 176 + dy * r), [
        "#ffe69600",
        "#ffb83080",
        "#ffdb78a3",
        "#fffaaa00",
      ]);
      const w = (i % 3 ? 1.3 : rnd(i) * 8) * (0.8 + 0.35 * S(u * 1.7 + i));
      area(gold, 500, 176, [500 + dx * r - w * S(a), 176 + dy * r + w * C(a)], [500 + dx * r + w * S(a), 176 + dy * r - w * C(a)]);
    }
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1;
      hold(500, 185, side * open, open, 0.011 * S(u + k * 2));
      for (let i = 0; i < 3; i++) {
        const yy = i * 6;
        line(
          i === 1 ? "#fff4a4" : "#ffb14c9c",
          i === 0 ? 3 : 1,
          6,
          92 + yy,
          [90, 91 + yy, 206, 147 + yy, 306, -5 + yy],
          [344, -62 + yy, 295, -92 + yy, 252, -85 + yy],
        );
        line("#ffd968bd", 1.6, 57, -93 + yy, [99, -116 + yy, 168, -114 + yy, 217, -33 + yy]);
      }
      line("#ffd151", 3.5, 12, 93, [138, 45, 226, 56, 313, -65]);
      line("#ffe286", 1.8, 261, -10, [304, -65, 345, -45, 332, -72], [325, -90, 310, -64, 325, -65]);
      for (let i = 0; i < 11; i++) {
        const a = i * 1.51;
        leaf(83 + 17 * i, 28 - 0.038 * i * i * i, 62 + 29 * rnd(i + 11), -0.74 + 0.7 * C(a) - (0.23 * i) / 10, i % 3);
      }
      leaf(95, -41, 80, -1.3, 0);
      leaf(100, -39, 94, -0.74, 1);
      leaf(235, -21, 89, -1.1, 1);
      leaf(252, 12, 104, -0.19, 0);
      leaf(249, 29, 102, 0.15, 1);
      leaf(282, -22, 75, -0.68, 1);
      for (let j = 0; j < 14; j++) {
        const a = j * 0.12,
          x = 242 + 70 * S(a),
          y = -18 + 70 * C(a);
        dot(x, y, j % 3 ? 1.6 : 3.5, "#fee385");
      }
      end();
    }
    blossom(225, 218, 43, 5, false);
    blossom(775, 207, 46, 6, false);
    blossom(337, 161, 78, 2, true);
    blossom(675, 155, 81, 3, true);
    blossom(404, 148, 53, 4, false);
    blossom(596, 144, 54, 4, false);
    blossom(500, 142, 119, 1, false);
    haze(500, 227, 297, 87, "#400b29fa", "#65122efa", "#991434c9", "#b12a3700");
    haze(500, 220, 241, 55, "#54172dff", "#54132bba", "#8b103500");
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1;
      hold(500, 267, side, 1);
      line("#ffb633", 2.5, 0, 17, [90, 5, 182, 62, 269, -11]);
      line("#fff8aa", 1, 0, 23, [80, 14, 182, 69, 284, -20]);
      line("#ffe57a", 1.5, 95, 22, [159, 34, 199, 9, 182, -1], [175, -6, 165, 4, 175, 6]);
      for (let j = 0; j < 4; j++) leaf(164 + j * 15, 20 - j, 34 + j * 4, j % 2 ? -0.85 : 0.4, j % 2);
      end();
    }
    star(500, 284, 10 + 1.8 * S(3 * u));
    star(489, 285, 3);
    star(511, 285, 3);
    for (let i = 1; i < 5; i++) {
      const q = (t * 1.2 + (i % 2) * 0.5) % 1;
      star(500 + (i % 3 === 0 || i === 1 ? -1 : 1) * (218 * q), 286 + 8 * S(q * 2.5) - 8 * q * q, 6 * S(q * Math.PI));
    }
    for (let j = 1; j <= 24; j++) {
      const f = (t * 0.93 + rnd(j * 40)) % 1,
        a = j * 2.4 + u * 0.11;
      const x = 500 + (133 + 234 * f) * C(a) + 10 * S(u + j);
      const y = 148 + S(a) * (97 + 41 * f) + f * 58 - 47 * S(f * 3);
      if (y > 174 && y < 260 && Math.abs(x - 500) < 182) continue;
      const d = 4 + rnd(j + 62) * 12;
      hold(x, y + Math.max(0, 23 - y), d * (0.18 + 0.82 * Math.abs(C(u + j))), d, a + u + j, S(Math.PI * f) * clamp((y - 9) / 20));
      const p = grad(-1, 1, "#ffeed0", j % 2 ? "#ff8380" : "#ffa328", "#c52b32");
      area(p, 0, 1, [-1.45, 0.13, -0.77, -1.3, 0, -0.84], [0.81, -1.17, 1, 0.05, 0, 1]);
      line("#ffefb7c0", 0.07, 0, 1, [-0.55, 0.39, -0.17, -0.51]);
      end();
    }
    twinkles(69, 108);
  }
  if (sea || kind === "bloom" || kind === "point") {
    hold(500, 201, 0.81 + 0.19 * open, 0.81 + 0.19 * open, 0, fade);
    g.translate(-500, -201);
    g.lineCap = "round";
    g.lineJoin = "round";
    if (sea) moon();
    else bloom();
    end();
    return;
  }
  const hit = kind === "pung",
    w = hit ? 245 : 381,
    pi = Math.PI;
  const white = "#fff9dc",
    gold = "#ffda78",
    light = hit ? "#acf3ff" : gold;
  const horiz = (x, X, ...cs) => stops(g.createLinearGradient(x, 0, X, 0), cs);
  const mirror = (x, y, fn) => {
    for (const side of [-1, 1]) {
      hold(x, y, side, 1);
      fn(side);
      end();
    }
  };
  const move = (start, dur) => clamp((t - start) / dur);
  function tile(x, y, w, a) {
    const h = (w * 96) / 62;
    hold(x, y, 1, 1, a);
    haze(0, 2, w * 1.03, h * 0.79, "#fff8b399", "#e0fcff32", "#fff7bc00");
    g.shadowColor = "#04173d90";
    g.shadowBlur = 5;
    g.shadowOffsetY = 4;
    g.save();
    g.scale(w / 62, w / 62);
    drawTile(g, src, -1);
    g.restore();
    const d = -w + t * w * 2.8;
    if (d < w) {
      g.beginPath();
      g.rect(-w * 0.47, -h * 0.39, w * 0.94, h * 0.78);
      g.clip();
      g.fillStyle = stops(g.createLinearGradient(d - 16, 0, d + 12, 12), ["#ffffff00", "#ffffff83", "#ffffff00"]);
      g.fillRect(-w / 2, -h / 2, w, h);
    }
    end();
  }
  function rays(n, hue, x, y, W, H) {
    hold(x, y, W, H);
    for (let i = 1; i <= n; i++) {
      const a = i * 2.4 + u * 0.042,
        b = (0.31 + rnd(i + 55) * 0.68) * open,
        k = 0.004 + 0.038 * rnd(i + 77) ** 3;
      const p = stops(g.createLinearGradient(0, 0, b * C(a), b * S(a)), [hue + "00", hue + "43", hue + "00"]);
      area(p, 0.08 * C(a), 0.08 * S(a), [b * C(a + k), b * S(a + k)], [b * C(a - k), b * S(a - k)]);
    }
    end();
  }
  function bracket(x, y, z, c1, c2) {
    hold(x, y, z, z);
    const f = rise(0.07, 0.42),
      lift = 5 * S(u) * f;
    hold(0, 0, f, 0.82 + 0.18 * f);
    for (let j = 0; j < 3; j++) {
      const yy = j * 4;
      line(
        horiz(0, 260, c1 + "00", c1, c2, c1 + "00"),
        j === 0 ? 2.3 : 0.95,
        0,
        yy,
        [63, yy + 2, 132, yy + 23 + lift, 202, yy - 28],
        [227, yy - 46, 262, yy - 85, 242, yy - 108],
      );
    }
    line(c1, 1.25, 96, 5, [120, 4, 149, 1, 144, -12], [140, -24, 126, -16, 133, -10], [136, -8, 139, -12, 136, -13]);
    shape(grad(-42, -6, white, c2), c1, 1, 148, -2, [172, -14, 166, -24, 192, -35], [177, -19, 184, -15, 148, -2]);
    area(c1, 152, -3, [184, -4, 188, -17, 216, -11], [192, -10, 192, -1, 152, -3]);
    for (let j = 0; j < 8; j++) dot(178 + j * 7, -20 - j ** 2 * 0.9, 1.35 - j * 0.07, c1);
    star(119 + 26 * S(u), 6 + lift * 0.43, 5, white, 0.26 * S(u));
    end();
    end();
  }
  function gleam(x, y, z) {
    haze(x, y, z * 2, z * 1.22, "#fffff8ee", "#fff1a75d", "#ffca3700");
    star(x, y, z, white, 0.14 * S(u));
    star(x, y, z * 0.49, gold, pi * 0.25);
  }
  function ribbon(x, y, k, angle, cc, flip = 1, phase = 0) {
    const r = rise(0.024, 0.37),
      dy = S(u + phase) * 7;
    hold(x, y, k * r, k * flip, angle, r);
    const p = grad(-68, 56, ...cc);
    area(
      p,
      0,
      0,
      [83, -14 + dy, 150, -84 + dy, 215, -58],
      [270, -34, 248, 31, 205, 22],
      [169, 14, 185, -30, 209, -18],
      [223, -11, 212, 4, 206, -4],
      [227, -23, 184, -23, 204, 0],
      [226, 14, 239, -24, 212, -30],
      [161, -51 + dy, 98, 28, 0, 0],
    );
    line(cc[0], 1.65, 0, 0, [80, -15 + dy, 148, -85 + dy, 215, -58], [270, -34, 248, 31, 205, 22], [173, 15, 181, -23, 202, -20]);
    line(cc[2], 1.65, 7, 3, [82, 19 + dy, 175, -61, 212, -30], [238, -8, 206, 17, 198, -10]);
    for (let j = 0; j < 5; j++) {
      let a = j * 3.7;
      line(
        j === 1 ? white + "ab" : cc[0] + "75",
        1,
        6 + a,
        0,
        [106 + a, dy - 4 + a, 148, -75 + dy + a, 210, -53 + a],
        [232, -45 + a, 252 - a, 4 - a, 211, 12 - a],
      );
    }
    line(gold, 1.05, 53, -21, [153, -67 + dy, 215, -108, 262, -31]);
    gleam(214, 20, 4 + 1.2 * S(u));
    end();
  }
  function spray() {
    const f = rise(0.1, 0.41);
    const ink = [white, "#95faff", "#23b2e1", "#224fbd", "#13379500"];
    haze(500, 169, 268, 143, "#34cdeadb", "#1269d496", "#12276500");
    rays(47, "#a0fcff", 500, 164, 297, 144);
    mirror(500, 190, (side) => {
      hold(0, 0, f, 1, 0, f);
      ribbon(24, 18, 0.79, 0.105, ink, 1, side);
      ribbon(30, 24, 0.62, 0.014, ink, -1, side);
      line(gold, 1.2, 40, 42, [126, 73, 173, 44, 232, -24]);
      line("#95faff", 1, 49, 52, [141, 71, 177, 22, 255, -47]);
      for (let i = 0; i < 17; i++) {
        const k = i * side + 32,
          v = (t * 1.5 + rnd(k)) % 1;
        const x = 74 + 132 * v + 19 * rnd(k + 10),
          y = -8 - 39 * rnd(k * 13) - v * (1 - v) * (183 + rnd(k) * 111) + 43 * v * v;
        hold(x, y, 1, 1, 0.3 + v, Math.min(1, v * 8, (1 - v) * 4));
        if (i % 3) dot(0, 0, 2 * rnd(k + 1) + 0.5, "#b5faff");
        else star(0, 0, 3 + 4 * rnd(k + 25), white);
        end();
      }
      end();
    });
    const delta = 170 * (1 - rise(0, 0.144)),
      bump = Math.max(0, S((t - 0.144) * 38)) * 11 * clamp(1 - (t - 0.144) * 5);
    for (const side of [-1, 1])
      tile(500 + side * (59 + delta + Math.max(0, bump)), 128 + 5 * S(u + 0.7), 58, side * (0.19 + 0.35 * (1 - f)));
    tile(500, 113 + 15 * (1 - f) + 3 * S(u), 64, 0);
    const pulse = clamp(1 - Math.abs(t - 0.155) / 0.145);
    if (pulse > 0) {
      hold(500, 143, 1, 1, 0, pulse);
      haze(0, 0, 196, 92, "#ffffffe0", "#74edff6b", "#6fdfff00");
      end();
    }
    gleam(476, 76, 7 + 2 * S(u * 2));
    gleam(583, 111, 4 + S(u));
  }

  function silk(x, y, z, angle, length) {
    hold(x, y, z, z, angle);
    const a = horiz(-10, 10, "#b72632", "#fe6728", "#ffe88a", "#ff7624", "#b40126");
    dot(0, 0, 6, gold);
    dot(0, -1, 4, "#e94829");
    line("#faec91", 2, 0, 2, [0, 11]);
    shape(
      a,
      "#ffc563",
      0.9,
      -4,
      11,
      [-10, length * 0.46, 2, length * 0.66, -12, length],
      [5, length + 2],
      [12, length - 5],
      [3, length * 0.68, 14, length * 0.42, 4, 11],
    );
    for (let j = -3; j < 4; j++)
      line(j % 2 ? "#ffcb60" : "#dd3720", 0.8, j, 11, [j * 2 - 3, length * 0.44, j * 3 + 6, length * 0.72, j * 3 - 2, length]);
    area(gold, -6, 8, [6, 8], [7, 14], [-7, 14]);
    end();
  }
  function lantern(x, y, z, angle) {
    hold(x, y, z, z, angle);
    haze(0, 0, 126, 124, "#ffae18ef", "#fb3b1a7b", "#fa4b1800");
    const edge = horiz(-24, 22, "#ce4b0d", "#ffe68b", "#ffa41c", "#fff3a7", "#d5471c");
    const body = horiz(-64, 64, "#bc1323", "#fd4422", "#ff7d32", "#ef2225", "#a2042b");
    line(gold, 2, 0, -54, [0, -68]);
    dot(0, -68, 6, gold);
    dot(0, -68, 4, "#db2a1c");
    for (let sign of [-1, 1]) {
      hold(0, 0, 1, sign);
      area(edge, -24, -58, [24, -58], [24, -45], [-24, -45]);
      line(white, 1.7, -25, -56, [25, -56]);
      line("#8e2608", 1.4, -23, -52, [23, -52]);
      end();
    }
    shape(body, gold, 2, 0, -49, [88, -54, 88, 54, 0, 49], [-88, 54, -88, -54, 0, -49]);
    haze(0, 0, 66, 47, "#fff79aba", "#ffd46482", "#ff660000");
    for (let v = -2; v <= 2; v++) {
      line("#ffcc5b", 1.72, v * 7, -48, [v * 26, -41, v * 26, 41, v * 7, 48]);
      line("#fffabc8c", 1, v * 7 - 3, -48, [v * 26 - 4, -41, v * 26 - 4, 41, v * 7 - 3, 48]);
    }
    for (let k of [-1, 1]) {
      hold(0, 0, 1, k);
      line("#ffd66c", 1.3, -45, -37, [-2, -27, 30, -33, 45, -37]);
      end();
    }
    silk(0, 57, 1.1, 0.09 * S(u * 1.71), 62);
    gleam(-38, -33, 6.6);
    end();
  }
  function festival() {
    haze(500, 187, 380, 165, "#ff9226eb", "#d0202caf", "#8a002700");
    rays(52, "#ffcc76", 500, 185, 346, 161);
    for (const side of [-1, 1]) {
      let lag = side > 0 ? 0.116 : 0,
        x = 500 + side * 110,
        y = 98;
      for (let burst = 0; burst < 2; burst++) {
        const k = move(lag + 0.036 + burst * 0.302, 0.678);
        if (k <= 0 || k >= 1) continue;
        const r = (burst ? 84 : 138) * (1 - (1 - k) ** 2.1);
        hold(x, y + (burst ? 12 : 0), 1, 0.73, 0, Math.min(1, k * 8, (1 - k) * 3));
        haze(0, 0, 96, 96, "#ffec8fec", "#ff931669", "#fb942900");
        for (let n = 0; n < 33; n++) {
          let a = (tau * n) / 33 + side * 0.31 * burst,
            L = r * (0.6 + rnd(n * 19 + 2) * 0.48),
            px = C(a) * L,
            py = S(a) * L,
            dy = k * k * 80;
          const c = n % 2 === 0 ? "#fff8bd" : "#ffb849";
          line(stops(g.createLinearGradient(0, 0, px, py + dy), [c + "00", c + "66", c]), 1.6, px * 0.08, py * 0.08, [
            px * 0.74,
            py * 0.74 + dy * 0.21,
            px,
            py + dy,
          ]);
          dot(px, py + dy, rnd(n) * 2.2 + 0.8, c);
          if (n % 5 === 0) star(px, py + dy, 3 + 3 * C(n + u), white);
        }
        end();
      }
      const f = rise(0.06 + lag, 0.36 + lag);
      lantern(500 + side * (233 + 98 * (1 - f)), 137 - (1 - f) * 130 + 4 * S(u + side), 0.94, side * (-0.15 + 0.11 * C(u * 1.6)));
      cloud(500 + side * (311 - 12 * S(u)), 183, 0.78, side === 1);
      cloud(500 + side * 319, 111, 0.59, side === 1);
    }
  }
  hold(500, 201, 0.81 + 0.19 * open, 0.81 + 0.19 * open, 0, fade);
  g.translate(-500, -201);
  g.lineCap = "round";
  g.lineJoin = "round";

  haze(500, 176, w + 38, 167, hit ? "#153e92ff" : "#891b28ee", hit ? "#123a90d9" : "#991f2baf", "#20246800");
  if (hit) spray();
  else festival();
  const color = hit ? "#08285c" : "#65142c",
    sw = hit ? 151 : 285;
  haze(500, 215, sw, 85, color + "ff", color + "e8", color + "91", color + "00");
  haze(500, 219, sw * 0.81, 58, color + "ed", color + "a7", color + "00");

  mirror(500, hit ? 264 : 287, () => bracket(0, 0, hit ? 0.72 : 1.23, light, white));
  if (hit) gleam(500, 264, 8 + 1.1 * S(u * 2));
  hold(500, 174, w / 375, 1);
  g.translate(-500, -174);
  twinkles(hit ? 39 : 64, hit ? 13 : 55);
  end();
  end();
}

// A call enters from its source seat. The stamp, fan, wind and rain stay
// above the dial so they don't cover the active player's hand.
function drawCall(g, kind, t, src) {
  const { sin: S, cos: C, PI } = Math,
    tau = 2 * PI,
    hu = kind === "hu";
  const clamp = (n) => Math.min(1, Math.max(0, n));
  const prog = (a, b) => clamp((t - a) / (b - a)),
    ease = (a, b) => 1 - (1 - prog(a, b)) ** 3;
  const smooth = (p) => p * p * (3 - 2 * p);
  const random = (i) => {
    let v = S(i * 17.791 + 67.03) * 72813;
    return v - Math.floor(v);
  };
  const group = (x, y, z, a, angle, fn) => {
    if (a <= 0 || z <= 0) return;
    g.save();
    g.translate(x, y);
    g.globalAlpha *= clamp(a);
    if (angle) g.rotate(angle);
    g.scale(z, z);
    fn();
    g.restore();
  };
  const shade = (gr, cs) => {
    cs.forEach((c, i) => gr.addColorStop(i / (cs.length - 1), c));
    return gr;
  };
  const grad = (x1, y1, x2, y2, ...cs) => shade(g.createLinearGradient(x1, y1, x2, y2), cs);
  const paint = (fill, stroke, w) => {
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.lineWidth = w;
      g.strokeStyle = stroke;
      g.stroke();
    }
  };
  const path = (fill, stroke, w, x, y, ...segs) => {
    g.beginPath();
    g.moveTo(x, y);
    for (const p of segs) {
      if (p.length === 6) g.bezierCurveTo(...p);
      else if (p.length === 4) g.quadraticCurveTo(...p);
      else g.lineTo(...p);
    }
    if (fill) g.closePath();
    paint(fill, stroke, w);
  };
  const line = (c, w, ...pts) => path(null, c, w, ...pts);
  const glow = (x, y, rx, ry, ...cs) => {
    if (rx <= 0 || ry <= 0) return;
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    g.fillStyle = shade(g.createRadialGradient(0, 0, 0, 0, 0, 1), cs);
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  const dot = (x, y, r, c) => {
    g.beginPath();
    g.arc(x, y, r, 0, tau);
    paint(c);
  };
  const star = (x, y, r, rot = 0) => {
    group(x, y, r, 1, rot, () => {
      glow(0, 0, 1.85, 1.85, "#ffffe4e6", "#ffcc5880", "#ffb94500");
      path(
        "#fffde0",
        null,
        0,
        0,
        -1.38,
        [0.15, -0.24, 0.2, -0.14, 1.12, 0],
        [0.18, 0.13, 0.16, 0.23, 0, 1.38],
        [-0.15, 0.23, -0.16, 0.12, -1.12, 0],
        [-0.16, -0.14, -0.15, -0.22, 0, -1.38],
      );
    });
  };
  const word = (x, y, size, angle, p) =>
    group(x, y, size / (hu ? 99 : 90), 1, angle, () => {
      g.translate(-500, -210);
      drawTitle(g, kind, 0.17 + 0.61 * clamp(p), "");
    });
  const tile = (x, y, size, angle, frame, opacity) => {
    const j = Math.max(0, Math.min(15, Math.round(frame)));
    group(x, y, size / 62, opacity, angle, () => {
      g.shadowColor = "#0a161ba1";
      g.shadowOffsetY = 1.6;
      g.shadowBlur = 2.4;
      drawTile(g, src, j);
    });
  };
  const trail = (points, progress, red) => {
    const [a, b, c, d, e, f] = points;
    const at = (p) => [(1 - p) * (1 - p) * a + 2 * p * (1 - p) * c + p * p * e, (1 - p) * (1 - p) * b + 2 * p * (1 - p) * d + p * p * f];
    const start = Math.max(0, progress - 0.36);
    if (progress > 0 && progress < 1.36) {
      const end = Math.min(1, progress);
      const head = at(end);
      for (let j = 0; j < 2; j++) {
        const pts = [];
        for (let k = 0; k <= 12; k++) pts.push(at(start + ((end - start) * k) / 12));
        const tail = pts[0];
        line(
          grad(...tail, ...head, "#fff8bc00", j === 0 ? (red ? "#fb42209d" : "#ffcb5480") : "#ffdb84bb", j === 0 ? "#ffae2499" : "#ffffde"),
          j === 0 ? 6 : j === 1 ? 1.45 : 0.6,
          ...tail,
          ...pts.slice(1),
        );
      }
    }
    return at(clamp(progress));
  };
  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.lineJoin = "round";
  g.lineCap = "round";
  g.globalAlpha *= 1 - smooth(prog(0.803, 1));
  if (kongs.includes(kind)) drawKong();
  else if (hu) seal();
  else drawFan();
  // Older mini-program canvases have arc() but no ellipse().
  function ellipse(rx, ry, angle, start, end) {
    g.save();
    g.rotate(angle);
    g.scale(rx, ry);
    g.arc(0, 0, 1, start, end);
    g.restore();
  }
  function drawKong() {
    const rain = kind === "dark",
      lift = kind === "add",
      dir = src.seat === 3 ? -1 : 1,
      impact = lift ? 0.34 : rain ? 0.29 : 0.26;
    const burst = S(PI * prog(impact, impact + 0.33)),
      arc = prog(0, 1);
    const ink = rain ? "#83cbff" : lift ? "#ffdb6e" : "#6affcf",
      wash = rain ? "#0d3b96" : lift ? "#cc5b09" : "#008982";
    const a = ease(0, 0.136);
    g.globalAlpha *= a;
    glow(500, 164, 107, 60, wash + "eb", wash + "ae", wash + "00");
    glow(500, 150, 84 + burst * 16, 30 + burst * 12, ink + "eb", ink + "45", ink + "00");
    if (rain) {
      for (let j = 0; j < 32; j++) {
        const seed = random(j + 7),
          p = (2.5 * t + random(j + 3)) % 1,
          x = 421 + 157 * seed,
          y = 97 + 82 * p;
        group(x, y, 0.55 + random(j + 20) * 0.86, 0.84 * S(p * PI), 0.2, () => {
          line(grad(0, -23, 0, 1, "#a3eaff00", "#82deff", "#fff"), 1.4, 0, -23, [0, 0]);
          dot(0, 0, 1.35, "#d1f6ff");
        });
      }
      for (let j = 0; j < 4; j++) {
        let u = prog(impact + 0.04 * j, 0.81 + 0.04 * j);
        group(500 + [-59, 49, -28, 63][j], 172 + (j % 2) * 9, 1, S(u * PI), 0, () => {
          g.beginPath();
          ellipse(26 * u, 6 * u, 0, 0, tau);
          paint(null, "#98f5ff", 1.4);
          for (let h = -2; h <= 2; h++) if (h) dot(h * 12 * u, -S(u * PI) * (Math.abs(h) == 1 ? 20 : 11), 1.8 * (1 - u * 0.38), "#e6fdff");
        });
      }
    } else {
      for (let j = 0; j < 3; j++) {
        const dx = lift ? 0 : dir * (53 - 89 * ease(0, 0.43));
        group(500 + dx, 148 + j * 7, 1, 1, lift ? -0.17 : -0.078 * dir, () => {
          const c = grad(-97, 0, 97, 0, ink + "00", ink + "a3", "#ffffec", ink + "00");
          if (lift) {
            const radius = 56 + 12 * j;
            g.beginPath();
            ellipse(radius, 14 + j * 3, 0.02, arc * 8 + j * 2, arc * 8 + j * 2 + 4.23);
            paint(null, c, j === 1 ? 3 : 1.6);
          } else {
            g.scale(dir, 1);
            line(c, 1.2 + j * 0.73, -93, -8, [-42, 12, 16, -8, 35, -20], [74, -49, 70, -9, 54, -11], [45, -12, 50, -22, 56, -18]);
          }
        });
      }
      for (let j = 0; j < 10; j++) {
        let p = (t + random(j)) % 1,
          theta = 5.2 * t + j * 2.4,
          scale = 0.6 + 0.54 * random(8 + j);
        const x = lift ? 500 + C(theta) * 66 : 500 + dir * (102 - p * 221),
          y = lift ? 185 - p * 72 : 156 + 28 * S(4 * p + j);
        group(x, y, scale, S(PI * p), theta, () => {
          if (lift) star(0, 0, 3.3);
          else {
            path(grad(-5, 0, 6, 0, "#4dcf88", "#e9ff9d"), null, 0, -7, 0, [0, -6, 4, -3, 8, 0], [-1, 5, -5, 2, -7, 0]);
            line("#ffffdb", 0.62, -7, 0, [3, 0]);
          }
        });
      }
    }
    const snap = 1 - ease(0, impact),
      width = 22.7,
      baseY = lift ? 159 : 148;
    if (lift) {
      for (let j = -1; j < 2; j++) tile(500 + j * 23, baseY + burst * 2, 22, 0, 15, 1);
      const p = prog(0, 0.34),
        y = baseY - 15 - 47 * (1 - p * p) - 3 * burst;
      tile(500 + 14 * (1 - p), y, 22 + 3 * (1 - p), 0.28 * (1 - p), 15 * ease(0, 0.29), 1);
      if (p === 1) {
        for (let k of [-1, 1])
          group(500, 145, 1, 0.89, 0, () => {
            g.scale(k, 1);
            line(grad(10, 0, 76, 0, "#fffbc4", "#ffdb5d", "#fff09b00"), 1.7, 11, 1, [26, 10, 44, 11, 68, -4]);
          });
      }
    } else if (rain) {
      for (let j = 0; j < 4; j++) {
        const x = 500 + (j - 1.5) * width,
          edge = j === 0 || j === 3,
          p = ease(0.045, impact);
        tile(x, baseY - (edge ? (1 - p) * 29 : 0) + 2 * burst, 22, 0, edge ? 15 * (1 - p) : 15, 1);
      }
    } else {
      for (let j = -1; j < 2; j++) tile(500 + width * j - (dir * (1 - snap) * width) / 2, baseY, 22, 0, 15, 1);
      const [vx, vy] = [
        [0, 55],
        [89, -13],
        [0, -48],
        [-89, -13],
      ][src.seat];
      tile(500 + dir * width * 1.5 + vx * snap, baseY + snap * vy - 10 * S(PI * snap), 22 + 5 * snap, 0.58 * snap * dir, 15, 1);
    }
    if (burst > 0) {
      const x = lift ? 500 : rain ? 500 : 500 + dir * 24;
      glow(x, baseY, burst * 46, burst * 28, "#ffffebde", ink + "35", ink + "00");
      for (const k of [-1, 1]) star(x + k * (rain ? 44 : lift ? 13 : 8), baseY - 12 - 6 * burst, burst * 7, 0.36);
    }
    group(500, 188 - 4 * prog(0.82, 1), 1, prog(0.135, 0.27), 0, () => {
      glow(0, 0, 76, 24, "#001b47ee", "#09243c99", "#071c4100");
      const paint17 = grad(-81, 0, 81, 0, ink + "00", ink, "#fffcd3", ink, ink + "00");
      if (rain) {
        line(paint17, 1.65, -80, 5, [-65, -6, -53, 14, -38, 3]);
        line(paint17, 1.65, 38, 3, [50, 14, 68, -6, 80, 5]);
      } else if (lift) {
        line(paint17, 1.7, -72, 10, [-16, 24, 42, 18, 74, -3]);
      } else {
        line(paint17, 1.5, -83, -5, [-53, -1, -38, 17, -3, 17], [24, 17, 56, 8, 83, 2]);
      }
      word(0, 0, 33, -0.028, prog(0.14, 0.55));
      star(31, -11, 3.35 + S(t * 19));
    });
  }

  g.restore();

  function seal() {
    const dir = src.seat === 3 ? -1 : 1,
      hit = 0.235,
      b = prog(hit, 1),
      land = 1 - (1 - prog(0, hit)) ** 1.55;
    const scale = 1 - 0.12 * ease(0.8, 1);
    const [tx, ty] = trail([src.x, src.y, 500 + dir * 77, src.seat === 0 ? 202 : 123, 500 + dir * 33, 171], t / hit, true);
    if (t < hit)
      group(src.x, src.y, 1, 1 - prog(0.055, hit), 0, () => {
        glow(0, 0, 31, 30, "#fff6c700", "#ff99004c", "#f6531300");
        star(11, -11, 4.45 * clamp(t / 0.045), t * 3);
      });
    const deckAngle = [0, PI / 2, PI, -PI / 2][src.seat];
    const impulse = Math.exp(-square((t - hit) / 0.064));
    const press = (t - hit) / 0.185;
    const settle = 1 + (press > 0 ? -0.088 * S(press * 6) * Math.exp(-press * 2) : 0.55 * clamp(-press * 2));
    const open = ease(0.155, 0.35),
      impact = ease(0.21, 0.53);
    const cx = 500 - 10 * dir,
      cy = 172;
    if (t < 0.29) {
      glow(tx, ty, 32, 28, "#fffccadd", "#ff613d73", "#a9191800");
      star(tx + dir * 12, ty - 6, 3 + 6 * impulse, t * 5);
    }
    group(cx, cy, scale, open, 0, () => {
      glow(0, 0, 98, 47, "#ffb63bee", "#e03b0ee6", "#a3121566", "#73061800");
      group(0, 0, 1, 1, -0.123, () => {
        g.save();
        g.scale(dir * (0.06 + 0.94 * impact), 1);
        const swipe = grad(-93, 12, 96, -6, "#64102700", "#a41110ed", "#de3217", "#fa6530cf", "#ff9b3700");
        path(
          swipe,
          null,
          0,
          -89,
          18,
          [-70, 3],
          [-80, 4],
          [-36, -11, 21, -21, 101, -9],
          [83, -6],
          [94, -3],
          [57, 5, 20, 13, -80, 18],
          [-62, 13],
        );
        const lacquer = grad(-83, 0, 90, 0, "#ca151000", "#ed451aff", "#bf1115", "#ec4714cb", "#fd721800");
        path(
          lacquer,
          null,
          0,
          -83,
          10,
          [-54, 5, -53, -2, -32, -11],
          [-46, -9],
          [-5, -24, 42, -21, 88, -3],
          [53, -5, 35, 0, 6, 9],
          [-20, 17, -40, 13, -72, 17],
          [-57, 10],
        );
        for (let k = 0; k < 10; k++) {
          const y = k < 5 ? 3 - k * 1.82 : 13 + (k - 5) * 1.71,
            off = 14 * random(k + 18),
            dist = k < 5 ? -13 : 5;
          const x = -86 + off + 0.65 * y;
          const col = grad(x, 0, -12, 0, "#ffaf4d00", k % 4 ? "#fb6339b5" : "#ffc457ed", "#de290d00");
          path(col, null, 0, x, y + 4, [-57, y + 2, -28, y + dist, -7, y + dist - 5], [-37, y + dist + 6, -49, y, x, y + 4]);
        }
        line(grad(-94, 0, 84, 0, "#fff79200", "#ffe783", "#ff9b31", "#fff1b4", "#ff9c2800"), 1.32, -94, 17, [-53, -5, -5, 33, 86, -9]);
        line(grad(-79, 0, 75, 0, "#ffeab500", "#ffad30", "#ffeb8e", "#ffd97d00"), 0.93, -81, 9, [-51, -7, -19, -32, 82, -8]);
        line(grad(-90, 0, -9, 0, "#ffba1400", "#ffeda5", "#ff8c1200"), 0.75, -90, -1, [-66, -1, -37, -15, -9, -14]);
        g.restore();
      });
      const dash = prog(0.2, 0.86);
      for (let i = 0; i < 36; i++) {
        const x = random(i + 21),
          angle = (i % 2 ? PI : 0) + (random(5 * i + 3) - 0.5) * 1.42;
        const r = 23 + (21 + 48 * x) * (1 - (1 - dash) ** 2),
          X = C(angle) * r,
          Y = S(angle) * r * 0.67;
        const weight = clamp(1.8 - 1.84 * dash);
        group(X, Y, 1, weight, angle, () => {
          const length = (3 + 14 * random(i + 88)) * (1 - dash);
          if (i % 4 === 0) star(0, 0, (1.85 + x * 2.08) * weight, 0.1 - t * 0.34);
          else path(i % 3 === 1 ? "#fff5b4" : "#ffab30", null, 0, -length, 0, [0, -0.57 - x * 0.35], [2, 0], [0, 0.75]);
        });
      }
    });
    const angle = deckAngle * (1 - land) + dir * (0.146 + 0.065 * S(b * 10) * Math.exp(-b * 5));
    tile(tx, ty, (24 + 7 * land) * scale, angle, 15, prog(0, 0.055));
    if (t < 0.14) return;
    group(
      cx,
      cy + (t < hit ? -9 * (1 - prog(0.14, hit)) : 1.4 * S(b * 24) * Math.exp(-8 * b)),
      settle * scale,
      prog(0.14, hit),
      -0.107 * dir,
      () => {
        const frame = (r, y, c, stroke, w) => {
          const z = r - 5;
          path(
            c,
            stroke,
            w,
            -z,
            -r + y,
            [z, -r + y],
            [r, y - z],
            [r, y + z],
            [z, y + r],
            [-z, y + r],
            [-r, y + z],
            [-r, y - z],
            [-z, y - r],
          );
        };
        g.shadowColor = "#35080ebe";
        g.shadowBlur = 5;
        g.shadowOffsetY = 2.7;
        frame(28.3, 2, "#6c1422", "#5f1524", 1);
        g.shadowColor = "transparent";
        g.shadowBlur = g.shadowOffsetY = 0;
        frame(28.6, 0, grad(-24, -27, 19, 27, "#fff6bc", "#ffc153", "#a9470a", "#ffd568", "#ffffdb"), "#ffe5a1", 0.82);
        frame(26.4, 0, grad(-8, -22, 7, 25, "#fb5d2e", "#cf2015", "#9c0b16", "#ae1610"), "#a43712", 1.15);
        frame(23.7, 0, null, "#ffd493", 0.78);
        for (let i = 0; i < 4; i++)
          group(0, 0, 1, 1, (i * PI) / 2, () => {
            line("#fff3b4", 1, -22, -15, [-22, -18], [-18, -18], [-18, -22], [-14, -22]);
            dot(-21, -21, 1.1, "#ffe593");
          });
        word(0.5, 0.8, 38.5, 0.033, prog(0.118, 0.65));
        star(-21, -22, 3.45 + 1.35 * C(26 * t));
        star(22, 20, 2.1 + 1.6 * S(22 * t));
        if (impulse > 0.05) glow(0, 0, 46 * impulse, 35 * impulse, "#fffddab0", "#ffec712e", "#fff08d00");
      },
    );
  }
  function square(n) {
    return n * n;
  }

  function drawFan() {
    const r = prog(0.01, 0.327),
      q = smooth(r),
      flight = prog(0.005, 0.244);
    const startX = src.x,
      startY = src.y,
      side = src.seat === 3 ? -1 : 1;
    const [x, y] = trail([startX, startY, 500 + side * 56, src.seat === 2 ? 106 : 147, 500, 151], t / 0.244, false);
    const k = ease(0.137, 0.48),
      a = prog(0.087, 0.31),
      z = 0.88 + 0.12 * k;
    const lift = 3.1 * S((t - 0.244) * 17) * Math.exp(-4 * Math.max(0, t - 0.244));
    const yy = y - (t > 0.244 ? lift : 0) - ease(0.81, 1) * 7;
    group(500, 196 - 4 * prog(0.81, 1), z, a, 0, () => {
      glow(0, -25, 95, 58, "#fff293c4", "#db9711ad", "#047a5173", "#00402f00");
      const span = 1.335 * k;
      const gold = grad(-66, -30, 64, -30, "#aa4907", "#ffda6e", "#fffad4", "#ffbb28", "#ffef93");
      for (let i = 0; i < 23; i++) {
        const th = (i - 11) * 0.138,
          lo = 23 + random(i) * 6,
          hi = lo + (22 + 29 * random(i + 39)) * k;
        const o = 0.49 + 0.48 * C(i * 1.4 + t * 12);
        group(0, 0, 1, o, th, () => {
          path(grad(0, -lo, 0, -hi, "#fffeba19", "#fff4a878", "#ffcd5600"), null, 0, 0, -lo, [-2.5, -hi], [2.5, -hi]);
        });
      }
      // A pleated, gilded semicircle opens behind the tile as its face comes up.
      const R = 63.8 + 1.1 * S(9 * t),
        pieces = 18;
      const edge = (theta, d) => [d * 1.075 * S(theta), -d * C(theta)];
      for (let i = 0; i < pieces; i++) {
        const a0 = -span + (span * 2 * i) / pieces,
          a1 = -span + (span * 2 * (i + 1)) / pieces,
          mid = (a0 + a1) / 2;
        const p = edge(a0, R - 2),
          v = edge(a1, R - 2),
          u = edge(mid, R + 1.4);
        const color1 = grad(0, 0, ...p, "#002d32", "#026254", "#03885e", "#3ec98e", "#ffdd70");
        const color2 = grad(0, 0, ...u, "#002023", "#00493d", "#0b6742", "#209068", "#fff7ac");
        path(color1, "#efbe4f", 0.42, 0, 1, p, u);
        path(color2, "#e8ae39", 0.32, 0, 1, u, v);
        line("#ffe6a0", 1, ...p, u, v);
        line("#ffdc6d88", 0.53, ...edge(a0, R * 0.44), p);
        line("#fff69ecc", 0.73, ...edge(a0, R - 6), edge(mid, R - 3.65), edge(a1, R - 6));
        const [fx, fy] = edge(mid, R - 10);
        dot(fx, fy, 0.9, "#ffe299");
      }
      for (const side of [-1, 1]) {
        const theta = side * span;
        line("#77400b", 3.4, 0, 0, edge(theta, R + 3));
        line(gold, 2, 0, -1, edge(theta, R + 3));
        const [px, py] = edge(theta, R + 3);
        star(px, py, 3.5 + 1.4 * S(15 * t + side), side * 0.34);
      }
      glow(0, -9, 58, 23, "#014637", "#02402de5", "#062c2200");
      for (let i = 1; i <= 29; i++) {
        const p = (prog(0.09, 0.97) * 1.25 + random(i * 43)) % 1;
        const b = (i % 2 ? 1 : -1) * (22 + 48 * random(9 * i + 12) + p * 8),
          h = -7 - p * (47 + 28 * random(3 * i + 9));
        group(b, h, 1, S(PI * p), 0, () => {
          if (i % 3 === 0) star(0, 0, 1.5 + 2.3 * random(i), 0.25 * S(t * 6 + i));
          else line(grad(0, 0, 0, 8, "#fffcba", "#ffca3900"), 0.9, 0, 0, [0, 3 + 8 * random(i)]);
        });
      }
    });
    glow(x, yy, 17 + 8 * q, 23 + 8 * q, "#fff5bacc", "#ffd83e70", "#fffeb100");
    const flash = Math.max(0, 1 - Math.abs(t - 0.309) / 0.1);
    if (flash > 0) glow(500, yy, 42 * flash, 32, "#fffde8f8", "#ffdb65a5", "#ffb52000");
    tile(
      x,
      yy,
      (20 + 8.3 * q + 2.25 * S(PI * r)) * (1 - 0.13 * prog(0.82, 1)),
      side * (-0.31 * (1 - flight) + 0.06 * S(2 * PI * t) * (1 - q)),
      15 * q,
      prog(0, 0.066),
    );
    if (t > 0.21) {
      if (flash > 0) star(x - 13, yy + 1 - 21 * prog(0.21, 0.395), 4.6 * flash, 0.1);
      star(x + 13, yy - 14, 2.65 + 1.5 * S(18 * t));
      group(500, 190 - 6 * prog(0.82, 1), 1, prog(0.196, 0.32), 0, () => {
        const base = grad(-59, 0, 59, 0, "#ffe99e00", "#ffc24a", "#ffffe5", "#ffbc26", "#ffe68000");
        line(base, 1.1, -63, 2, [-53, 12, -35, 18, 0, 18], [36, 18, 53, 12, 63, 2]);
        word(0, -0.8 + 6 * (1 - ease(0.21, 0.42)), 34.5, 0, prog(0.204, 0.685));
        star(-37, 7, 2 + 1.45 * S(t * 16));
        star(37, -7, 3.7 + 1.03 * C(t * 14));
      });
    }
  }
}

function drawAction(g, kind, t, n, seat, images, subtitle) {
  if (!(t > 0 && t < 1)) return;
  const source =
    kind === "self"
      ? [
          [932, 337],
          [832, 186],
          [495, 47],
          [168, 186],
        ]
      : [
          [500, 241],
          [666, 160],
          [502, 105],
          [334, 160],
        ];
  const [x, y] = source[seat];
  const src = { x, y, seat, n, images };
  if (kind === "hu" || kind === "self" || kongs.includes(kind)) {
    drawCall(g, kind, t, src);
    return;
  }
  g.save();
  g.translate(500, 172);
  const z = kind === "pung" ? 0.34 : 0.74;
  g.scale(z, z);
  g.translate(-500, -177);
  drawCelebration(g, kind, t, src);
  drawTitle(g, kind, t, subtitle || actions[kind].subtitle);
  g.restore();
}

module.exports = { actions, drawAction };
