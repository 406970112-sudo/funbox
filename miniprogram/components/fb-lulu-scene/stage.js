const { paintActors } = require("./actors");
const { sin, PI } = Math;

// WeChat's 2D canvas does not always provide Path2D, ellipse or roundRect.
function fill(g, color) {
  g.fillStyle = color;
  g.fill();
}

function stroke(g, color, width) {
  g.lineWidth = width;
  g.strokeStyle = color;
  g.stroke();
}

function tint(gradient, colors) {
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
  return gradient;
}

function glow(g, x, y, r, ...colors) {
  return tint(g.createRadialGradient(x, y, 0, x, y, r), colors);
}

function wash(g, top, bottom, ...colors) {
  return tint(g.createLinearGradient(0, top, 0, bottom), colors);
}

function oval(g, x, y, rx, ry, color) {
  g.save();
  g.beginPath();
  g.translate(x, y);
  g.scale(rx, ry);
  g.arc(0, 0, 1, 0, PI * 2);
  g.restore();
  fill(g, color);
}

function box(g, x, y, w, h, r, color) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  fill(g, color);
}

function flower(g, x, y, size) {
  g.save();
  g.translate(x, y);
  g.scale(size, size);
  for (let k = 0; k < 5; k++) {
    g.rotate(PI * 2 / 5);
    oval(g, 0, -5.4, 4.3, 5.9, wash(g, -12, 0, "#fffef1", "#ffefe2", "#ffa390"));
    stroke(g, "rgba(213,134,98,.33)", .8);
  }
  oval(g, 0, 0, 4.2, 4.2, glow(g, -1, -2, 6, "#fff6c6", "#ffbf32", "#ed7c10"));
  g.restore();
}

function tub(g, t) {
  g.beginPath();
  g.moveTo(-149, 138);
  g.quadraticCurveTo(-114, 182, 149, 138);
  g.lineTo(138, 170);
  g.bezierCurveTo(113, 196, -113, 196, -138, 170);
  g.closePath();
  fill(g, tint(g.createLinearGradient(-148, 0, 148, 0), ["#945133", "#e49559", "#f5b875", "#d08a4a", "#865335"]));
  g.save();
  g.clip();
  for (let j = -7; j <= 7; j++) {
    const x = 146 * sin(j * .21);
    g.beginPath();
    g.moveTo(x, 140);
    g.quadraticCurveTo(x * .97, 181, x * .93, 191);
    stroke(g, "rgba(129,73,38,.53)", 2.1);
  }
  g.beginPath();
  g.moveTo(-146, 156);
  g.quadraticCurveTo(0, 202, 146, 156);
  stroke(g, "rgba(105,54,38,.53)", 4);
  g.restore();
  g.beginPath();
  g.moveTo(-149, 138);
  g.bezierCurveTo(-138, 167, 138, 167, 149, 138);
  g.lineTo(145, 148);
  g.bezierCurveTo(120, 177, -120, 177, -145, 148);
  g.closePath();
  fill(g, wash(g, 138, 167, "#f9c689", "#f9cb8f", "#bb6937"));
  g.beginPath();
  g.moveTo(-139, 141);
  g.quadraticCurveTo(-102, 129, -69, 139);
  g.quadraticCurveTo(-36, 149, -3, 140);
  g.quadraticCurveTo(30, 131, 55, 139);
  g.quadraticCurveTo(80, 147, 139, 140);
  g.bezierCurveTo(111, 163, -100, 164, -139, 141);
  fill(g, "#61caba");
  for (let i = 0; i < 8; i++) {
    const x = -113 + 32 * i, y = 144 + sin(t * 2 + i) * 2;
    g.beginPath();
    g.moveTo(x - 10, y);
    g.quadraticCurveTo(x, y + 4, x + 12, y - 1);
    stroke(g, "#c5fff1", 2.6);
  }
}

function props(g, scene, t, front) {
  const { skin, solo, panel } = scene;
  const rx = solo ? 92 : 149;
  if (!front) {
    oval(g, 0, 171, rx, 15, glow(g, 0, 171, rx, "rgba(73,39,25,.27)", "rgba(92,54,25,.27)", "rgba(89,56,30,0)"));
    if (skin === "citrus") {
      oval(g, 0, 139, rx, 29, "#c4753f");
      oval(g, 0, 138, rx - 4, 26, "#ffdd9d");
      oval(g, 0, 139, rx - 11, 22, "#78ddd0");
    }
    return;
  }
  if (skin === "citrus") {
    tub(g, t);
  } else if (skin === "sakura") {
    oval(g, 0, 169, rx, 17, "#da6765");
    oval(g, 0, 166, rx - 2, 15, "#ffb6b6");
    for (let i = -4; i <= 4; i++) flower(g, i * 32, 167 + sin(i) * 5, i % 2 ? 1.12 : 1.44);
  } else if (skin === "dream") {
    for (let i = -4; i <= 4; i++) {
      const y = 165 + sin(i * 9.2) * 6;
      oval(g, i * 29, y, 36, 20, glow(g, i * 29 - 8, y - 15, 38, "#fffdfb", "#c1c4ff", "#8280c9"));
    }
    for (let i = -3; i <= 3; i += 2) oval(g, 34 * i, 168 - 3 * sin(i), 4, 4, "#fff1a3");
  } else if (skin === "surf") {
    for (let i = -5; i <= 5; i++) {
      const x = i * 15;
      oval(g, x, 160 - 13 * (x / rx) ** 2, 21, 16, glow(g, x, 151, 29, "#fff", "#9ee9ea", "#27bdbb"));
    }
    for (let i = -3; i <= 3; i++) oval(g, i * 25, 173 + 2 * sin(t * 3 + i), 20, 6, "#cbfffa");
  } else {
    box(g, -84, 148, 168, 35, 15, wash(g, 147, 183, "#fff2d1", "#f99195", "#ffd9ba", "#ed9365"));
    for (let x = -70; x <= 70; x += 14) {
      oval(g, x, 155, 10, 10, glow(g, x - 4, 151, 14, "#fff", "#ffeadc", "#f7b18f"));
    }
    for (let x = -52; x <= 52; x += 52) {
      g.beginPath();
      g.moveTo(x, 174);
      g.bezierCurveTo(x - 14, 165, x - 5, 155, x, 162);
      g.bezierCurveTo(x + 5, 155, x + 14, 165, x, 174);
      fill(g, "#fa6274");
    }
  }
  if (!panel && !solo) {
    g.translate(0, 164);
    g.rotate(-.13);
    box(g, -14, -15, 28, 35, 6, "#348961");
    box(g, -14, -18, 28, 34, 6, wash(g, -17, 16, "#fffffb", "#f3ead9"));
    stroke(g, "rgba(159,157,98,.31)", 1.4);
    oval(g, 0, -1, 8, 8, "#d9413d");
    oval(g, 0, -1, 4.5, 4.5, "#fff");
  }
}

function render(canvas, g, scene, elapsed) {
  const { width, height } = canvas;
  // Anchor at the bottom and use one scale on both axes, including on tablets.
  const scale = Math.min(width / (scene.solo ? 626 : 934), height / 520);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, width, height);
  g.save();
  g.translate(width / 2, height - 520 * scale);
  g.scale(scale, scale);
  g.lineCap = g.lineJoin = "round";
  const layer = front => {
    g.save();
    g.translate(0, 117);
    g.scale(scene.solo ? 2.98 : 2.94, 2.12);
    props(g, scene, elapsed / (scene.light ? 1450 : 1000), front);
    g.restore();
  };
  layer(false);
  paintActors(g, scene, elapsed);
  layer(true);
  g.restore();
}

module.exports = { render };
