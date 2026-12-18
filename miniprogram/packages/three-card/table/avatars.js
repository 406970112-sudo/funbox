const { avatarGroups } = require("../../../utils/avatar-presets");
const { resolveAvatarUrl } = require("../../../utils/profile-avatar");

function battleAvatarIds(groups) {
  return groups
    .filter(group => group.label !== "男生" && group.label !== "女生")
    .flatMap(group => group.items.map(item => item.id));
}

const presets = battleAvatarIds(avatarGroups);

function seatAvatar(player) {
  // 老房间只有座位编号。新版本的预设也必须在当前分包的可分配列表中。
  const id = presets.includes(player.avatarPreset) ? player.avatarPreset : presets[player.avatar] || presets[0];
  const preset = "/packages/three-card/art/" + id + ".jpg";
  const url = resolveAvatarUrl(player.avatarUrl);
  return { image: url || preset, fallbackImage: url ? preset : "" };
}

module.exports = { battleAvatarIds, seatAvatar };
