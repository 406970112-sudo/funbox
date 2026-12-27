const { query } = require("./chat-common");

// Persist only a preset key. Unavailable photos keep their plain colour.
const walls = [
  { id: "default", name: "默认浅灰蓝", color: "#f1f5fa" },
  { id: "mint", name: "雾绿", color: "#e2f2ec" },
  { id: "apricot", name: "杏色", color: "#faefdf" },
  { id: "lilac", name: "淡紫", color: "#eeeafb" },
  { id: "island", name: "海岛", color: "#e9f5fc", src: "avatars/island.jpg" },
  { id: "sakura", name: "晚樱", color: "#fff0f4", src: "avatars/sakura.jpg" },
  { id: "peak", name: "雪山", color: "#f1f5f9", src: "avatars/snow-peak.jpg" },
  { id: "sunset", name: "日落", color: "#fff1e5", src: "avatars/sunset.jpg" },
];
const wallKey = (account, to) => "friend-chat-" + account + "-wall-" + query(to);
function readWall(account, to) {
  try {
    const id = wx.getStorageSync(wallKey(account, to));
    return walls.find(w => w.id === id) || walls[0];
  } catch { return walls[0]; }
}
function saveWall(account, to, wall) {
  const key = wallKey(account, to);
  if (wall.id === walls[0].id) wx.removeStorageSync(key);
  else wx.setStorageSync(key, wall.id);
}
module.exports = { walls, readWall, saveWall };
