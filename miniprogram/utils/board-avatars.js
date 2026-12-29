const { systemAvatarIds } = require("./avatar-presets");
const { resolveAvatarUrl } = require("./profile-avatar");

const pool = systemAvatarIds();
const key = id => "avatars/" + id + ".jpg";

// 按房间座位计算，双方视角、聊天和重连都不影响结果。旧房间没有服务端预设时
// 用房间号做种子，人机练习则在开局时生成并保存种子。
function boardAvatars(members, seed) {
  const seats = [0, 1].map(i => {
    const p = members[i];
    return { image: resolveAvatarUrl(p?.avatarUrl), id: p?.avatarPreset };
  });
  const [host, guest] = seats;
  if (host.image && guest.image && (host.image === guest.image || (host.id && host.id === guest.id))) {
    guest.image = guest.id = "";
  }
  // 先排除账号自选图，再保留服务端分配的图，最后为每个座位单独选替代图。
  const available = pool.filter(id => !seats.some(seat => seat.image && seat.id === id));
  for (const seat of seats) {
    const index = available.indexOf(seat.id);
    if (!seat.image && index >= 0) seat.presetKey = key(available.splice(index, 1)[0]);
  }
  let n = Number(seed) >>> 0;
  function draw() {
    const index = n % available.length;
    n = Math.floor(n / available.length);
    return key(available.splice(index, 1)[0]);
  }
  return seats.map(seat => ({
    image: seat.image, presetKey: seat.presetKey || draw(), backupKey: draw(),
  }));
}

function practicePreview() {
  const seed = Math.floor(Math.random() * 0x100000000);
  return { seed, ...boardAvatars([], seed)[1] };
}

module.exports = { boardAvatars, practicePreview };
