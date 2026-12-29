// This sandbox has no authenticated account or business API. These choices apply only to preview pages.
const KEY = 'jokerPreviewGateV1';
const defaults = { enabled:true, home:true, discover:true, recent:true, guests:true, maintenance:false };
function settings() {
  try { return { ...defaults, ...wx.getStorageSync(KEY) }; } catch (_) { return { ...defaults }; }
}
function gate(place, flags = settings()) {
  if (!flags.enabled || !flags.guests || (place !== 'share' && !flags[place])) return '该入口暂未对游客开放';
  return flags.maintenance ? '小丑牌维护中，请稍后重试' : '';
}
function save(flags) { wx.setStorageSync(KEY, flags); }
module.exports = { gate, settings, save };
