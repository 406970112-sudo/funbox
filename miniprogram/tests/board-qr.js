function captureCodes(links) {
  const drawn = [];
  wx.createCanvasContext = id => {
    const size = id === "chess-invite" ? 225 : 90;
    const pixels = new Uint8ClampedArray(size * size * 4);
    let shade;
    return {
      setFillStyle(color) { shade = color === "#ffffff" ? 255 : 0; },
      fillRect(x, y, w, h) {
        for (let row = y; row < y + h; row++)
          for (let col = x; col < x + w; col++)
            pixels.set([shade, shade, shade, 255], (row * size + col) * 4);
      },
      draw() { drawn.push([id, links.inviteFrom(require("jsqr")(pixels, size, size)?.data)]); },
    };
  };
  return drawn;
}

module.exports = { captureCodes };
