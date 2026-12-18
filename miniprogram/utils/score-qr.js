const QRCode = require("../libs/qrcode/index");

function drawScoreQRCode(page, canvasId, content, size) {
  const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M);
  qr.addData(content);
  qr.make();
  const count = qr.getModuleCount();
  const quietZone = 4;
  const cellSize = size / (count + quietZone * 2);
  const context = wx.createCanvasContext(canvasId, page);
  context.setFillStyle("#ffffff");
  context.fillRect(0, 0, size, size);
  context.setFillStyle("#16221d");
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (qr.isDark(row, column)) {
        context.fillRect(
          Math.round((column + quietZone) * cellSize),
          Math.round((row + quietZone) * cellSize),
          Math.ceil(cellSize),
          Math.ceil(cellSize)
        );
      }
    }
  }
  context.draw();
}

function formatRoomCode(code) {
  const raw = String(code == null ? "" : code).trim();
  return /^[A-Za-z0-9]{6}$/.test(raw) ? `${raw.slice(0, 3)} ${raw.slice(3)}` : raw;
}

function writeQrImageFile(imageBase64, roomId, mediaType) {
  return new Promise((resolve, reject) => {
    const extension = mediaType === "image/png" ? "png" : mediaType === "image/jpeg" ? "jpg" : "img";
    const filePath = `${wx.env.USER_DATA_PATH}/score-invite-${roomId}-${Date.now()}.${extension}`;
    wx.getFileSystemManager().writeFile({
      filePath,
      data: imageBase64,
      encoding: "base64",
      success: () => resolve(filePath),
      fail: reject,
    });
  });
}

function removeQrImageFile(filePath) {
  if (!filePath || !wx.getFileSystemManager) return;
  try {
    wx.getFileSystemManager().unlink({ filePath, fail: () => undefined });
  } catch (error) {
    // Temporary image cleanup is best effort.
  }
}

module.exports = {
  formatRoomCode,
  writeQrImageFile,
  removeQrImageFile,
  drawScoreQRCode,
};
