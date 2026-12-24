const { assetUrl, cachedAsset, loadAsset, subscribeAssets } = require("../../../utils/online-assets");

// 一桌最多有 144 枚筹码。每张图只解析一次，所有原生 image 共用已校验的路径。
const images = {
  card: "card", chip: "chip", felt: "blue-table", pot: "pot", share: "share",
  dealer: "dealer-crown", alarm: "turn-alarm", hammer: "turn-hammer", digits: "turn-digits",
  tools: "voice-tools", icons: "voice-icons", champion: "champion", look: "look-eye", chat: "chat",
  chatShock: "shocked-cat", chatFaces: "chat-faces", chatBluff: "chat-bluff",
};

function watchTableArt(page, overrides = {}, only) {
  let active = true;
  function refresh() {
    const art = {};
    for (const [name, file] of Object.entries({ ...images, ...overrides })) {
      if (only && !only.includes(name)) continue;
      const key = (file.includes("/") ? file : "three-card/" + file) + ".png";
      const url = assetUrl(key);
      art[name] = cachedAsset(key);
      loadAsset(key).then(path => {
        if (active && path && url === assetUrl(key) && path !== page.data.art[name]) {
          page.setData({ ["art." + name]: path });
        }
      });
    }
    page.setData({ art });
  }
  refresh();
  const unsubscribe = subscribeAssets(refresh);
  return () => {
    active = false;
    unsubscribe();
  };
}

module.exports = { watchTableArt };
