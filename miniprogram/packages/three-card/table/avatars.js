const { avatarGroups } = require("../../../utils/avatar-presets");
const { resolveAvatarUrl } = require("../../../utils/profile-avatar");
const { assetUrl } = require("../../../utils/online-assets");

function battleAvatarIds(groups) {
  return groups
    .filter(group => group.label !== "男生" && group.label !== "女生")
    .flatMap(group => group.items.map(item => item.id));
}

const presets = battleAvatarIds(avatarGroups);
const profilePresets = new Set(avatarGroups.flatMap(group => group.items.map(item => item.id)));

function seatAvatar(player) {
  const url = resolveAvatarUrl(player.avatarUrl);
  // 只有账号图片经服务端核对后才能使用完整预设库，包括男生和女生。
  const selected = url && profilePresets.has(player.avatarPreset);
  const id = (selected || presets.includes(player.avatarPreset)) ? player.avatarPreset : presets[player.avatar] || presets[0];
  const presetKey = "avatars/" + id + ".jpg";
  const preset = assetUrl(presetKey);
  const photo = !!url && !selected;
  return { presetKey, photo, image: photo ? url : preset, fallbackImage: photo ? preset : url };
}

module.exports = { battleAvatarIds, seatAvatar };
