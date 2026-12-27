// 生日贺卡只在本机绘制。画布尺寸使用导出像素，不随屏幕密度二次放大。
const width = 1080, center = width / 2, inset = 82, content = width - inset * 2;
const font = (size, bold) => (bold ? "bold " : "") + size + "px sans-serif";

function gradient(g, colors) {
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

function oval(c, x, y, w, h, color) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  c.beginPath();
  c.arc(0, 0, 1, 0, Math.PI * 2);
  c.restore();
  c.fillStyle = color;
  c.fill();
}

function outline(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
  c.stroke();
}

function sparkle(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x + 2, y - 2, x + r, y);
  c.quadraticCurveTo(x + 2, y + 2, x, y + r);
  c.quadraticCurveTo(x - 2, y + 2, x - r, y);
  c.quadraticCurveTo(x - 2, y - 2, x, y - r);
  c.fill();
}

function berry(c, x, y, angle, size) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(size, size);
  oval(c, 1, 27, 30, 10, "rgba(192,67,37,.2)");
  c.fillStyle = gradient(c.createRadialGradient(-14, -18, 2, -9, -13, 52),
    ["#ffbbac", "#ff546e", "#d6254c", "#a6294b"]);
  c.beginPath();
  c.moveTo(0, -37);
  c.bezierCurveTo(-33, -37, -51, 33, 0, 33);
  c.bezierCurveTo(51, 33, 33, -37, 0, -37);
  c.fill();
  for (const [dx, dy] of [[-17, 0], [-2, -10], [14, -5], [3, 14], [-12, 16], [20, 11]]) {
    oval(c, dx, dy, 2.4, 4, "#ffd9a4");
  }
  for (const turn of [-1.2, .25, 1.5]) {
    c.save();
    c.translate(0, -32);
    c.rotate(turn);
    oval(c, 0, -8, 5, 12, gradient(c.createLinearGradient(0, -19, 0, 0), ["#a8de63", "#389550"]));
    c.restore();
  }
  c.restore();
}

// 和页面上的草莓奶油蛋糕使用相同的层次与配色。
function cake(c) {
  c.save();
  c.translate(center, 164);
  sparkle(c, -163, -45, 28, "#ffad42");
  sparkle(c, 158, 26, 22, "#ff8c90");
  sparkle(c, 113, -77, 12, "#ffd06a");
  oval(c, 0, 102, 154, 35, "rgba(155,67,50,.08)");
  oval(c, 0, 88, 131, 43, "#d7c6c5");
  oval(c, 0, 81, 132, 43, gradient(c.createLinearGradient(0, 40, 0, 124), ["#ebd9d1", "#fffdfb", "#f2e8e0"]));
  oval(c, 0, 77, 113, 34, "rgba(183,69,37,.26)");
  const sponge = gradient(c.createLinearGradient(-108, 0, 108, 0), ["#ff8261", "#ffc19a", "#ffa081", "#df624f"]);
  c.beginPath();
  c.moveTo(-108, -16);
  c.lineTo(-108, 70);
  c.bezierCurveTo(-108, 117, 108, 117, 108, 70);
  c.lineTo(108, -16);
  c.fillStyle = sponge;
  c.fill();
  c.beginPath();
  c.moveTo(-108, 24);
  c.bezierCurveTo(-108, 72, 108, 72, 108, 24);
  c.lineTo(108, 46);
  c.bezierCurveTo(108, 94, -108, 94, -108, 46);
  c.fillStyle = "#fff0d6";
  c.fill();
  const cream = gradient(c.createLinearGradient(-111, 0, 111, 0), ["#fff2de", "#fffbf4", "#ffe8d1", "#ffd9bb"]);
  oval(c, 0, -12, 111, 42, cream);
  for (const [x, y] of [[-91, 14], [-56, 30], [-18, 23], [20, 29], [58, 19], [92, 13]]) {
    oval(c, x, y - 13, 18, 29, cream);
  }
  oval(c, 0, -24, 112, 38, gradient(c.createLinearGradient(0, -62, 0, 14), ["#fffdfa", "#fff1eb", "#fffefa"]));
  berry(c, -60, -44, -.31, .95);
  berry(c, 60, -44, .31, .95);
  berry(c, 0, -46, .09, 1.22);
  c.restore();
}

function lines(c, value, style) {
  c.font = style;
  const rows = [];
  const paragraphs = value.trim().replace(/\r\n?/g, "\n").split("\n");
  // 避免大量手动换行生成超长图片，保留全部祝福文字。
  for (const paragraph of paragraphs.length > 20 ? [paragraphs.join(" ")] : paragraphs) {
    // 居中的短句尽量均匀分行，避免最后一行只剩一个字。
    const length = c.measureText(paragraph).width;
    const count = Math.max(1, Math.ceil(length / content));
    const limit = Math.min(content, length / count + c.measureText("字").width);
    let line = "";
    for (const ch of Array.from(paragraph)) {
      if (line && c.measureText(line + ch).width > limit) {
        const parts = Array.from(line);
        const carry = /[，。！？、；：”’）》]/.test(ch) || /[“‘（《]$/.test(line) ? parts.pop() : "";
        rows.push(parts.join(""));
        line = carry;
      }
      line += ch;
    }
    rows.push(line);
  }
  return rows;
}

function draw(canvas, { name, text, date, age }) {
  const measure = canvas.getContext("2d");
  const title = lines(measure, "给" + name.trim().replace(/\s+/g, " "), font(64, true));
  const body = lines(measure, text, font(48));
  const first = 392 + 84 * title.length;
  const rule = first + 84 * body.length;
  const height = rule + 154;
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d");
  c.fillStyle = gradient(c.createRadialGradient(center, 190, 0, center, 190, Math.max(760, height - 80)),
    ["#fffdf6", "#fff3e8", "#ffe1e7"]);
  c.fillRect(0, 0, width, height);
  c.lineWidth = 4;
  c.strokeStyle = "rgba(255,255,255,.8)";
  outline(c, 20, 20, width - 40, height - 40, 42);
  cake(c);

  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#773f43";
  c.font = font(64, true);
  title.forEach((line, i) => c.fillText(line, center, 366 + i * 84));
  c.fillStyle = "#6a4746";
  c.font = font(48);
  body.forEach((line, i) => c.fillText(line, center, first + i * 84));

  c.fillStyle = "rgba(213,150,152,.45)";
  c.fillRect(inset, rule, content, 2);
  const y = rule + 69;
  c.fillStyle = c.strokeStyle = "#956068";
  c.lineCap = "round";
  outline(c, inset, y - 19, 44, 42, 8);
  c.beginPath();
  c.moveTo(inset, y - 6);
  c.lineTo(inset + 44, y - 6);
  for (const offset of [11, 33]) {
    c.moveTo(inset + offset, y - 25);
    c.lineTo(inset + offset, y - 14);
  }
  c.stroke();
  c.textAlign = "right";
  c.font = font(41, true);
  if (age) c.fillText(age, width - inset, y);
  const space = content - 64 - (age ? c.measureText(age).width + 24 : 0);
  c.font = font(41);
  c.textAlign = "left";
  c.fillText(date, inset + 64, y, space);
}

function exportPNG(canvas, payload) {
  draw(canvas, payload);
  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas, fileType: "png", width, height: canvas.height, destWidth: width, destHeight: canvas.height,
      success: res => res.tempFilePath ? resolve(res.tempFilePath) : reject(new Error("导出贺卡失败")),
      fail: reject,
    });
  });
}

async function makePoster(payload, page) {
  if (typeof wx.createOffscreenCanvas === "function") {
    try {
      const canvas = wx.createOffscreenCanvas({ type: "2d", width, height: 80 });
      return await exportPNG(canvas, payload);
    } catch (err) {
      if (!page) throw err;
    }
  }
  // 部分微信版本只支持将页面的 type="2d" 组件导出为临时文件。
  if (!page || !page.createSelectorQuery) throw new Error("当前微信版本不支持贺卡导出");
  const canvas = await new Promise((resolve, reject) => {
    page.createSelectorQuery().select("#daysPoster").node(res => {
      if (res && res.node) resolve(res.node);
      else reject(new Error("贺卡画布尚未就绪"));
    }).exec();
  });
  return exportPNG(canvas, payload);
}

module.exports = { makePoster };
