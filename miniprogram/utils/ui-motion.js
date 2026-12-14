// Device-wide settings, shared by guests, signed-in users and all subpackages.
const KEY = "funboxInteractionPreferencesV1";
const LEVELS = ["full", "light", "off"];
const DEFAULTS = { motion: "full", haptics: true, turnReminder: true, celebration: true };

function normalize(input, defaults) {
  const result = { ...defaults };
  if (LEVELS.includes(input.motion)) result.motion = input.motion;
  for (const key of ["haptics", "turnReminder", "celebration"]) {
    if (typeof input[key] === "boolean") result[key] = input[key];
  }
  return result;
}

function getInteractionPreferences() {
  try {
    const saved = wx.getStorageSync(KEY);
    if (saved && typeof saved === "object" && !Array.isArray(saved)) return normalize(saved, DEFAULTS);
    // Keep previous opt-outs until the first explicit change. Reads never write.
    const reduced = wx.getStorageSync("funboxMahjongReducedMotionV1") === true;
    const poker = wx.getStorageSync("funboxPokerFeedback") || {};
    return {
      motion: reduced || poker.reducedMotion === true ? "light" : "full",
      haptics: !reduced,
      turnReminder: poker.vibrate !== false,
      celebration: true,
    };
  } catch (error) {
    return { ...DEFAULTS };
  }
}

function setInteractionPreferences(patch) {
  const current = getInteractionPreferences();
  const next = normalize(patch || {}, current);
  try {
    wx.setStorageSync(KEY, next);
    return next;
  } catch (error) {
    if (typeof wx !== "undefined" && wx.showToast) {
      wx.showToast({ title: "偏好未保存，请稍后重试", icon: "none" });
    }
    return current;
  }
}

function reduceMotionEnabled() {
  return getInteractionPreferences().motion !== "full";
}

function setReduceMotionEnabled(enabled) {
  return setInteractionPreferences({ motion: enabled ? "light" : "full" });
}

function motionClass(preferences = getInteractionPreferences()) {
  const level = preferences.motion;
  return level === "full" ? "" : "motion-reduced motion-" + level;
}

function shouldCelebrate() {
  const preferences = getInteractionPreferences();
  return preferences.motion === "full" && preferences.celebration;
}

module.exports = {
  getInteractionPreferences, setInteractionPreferences,
  reduceMotionEnabled, setReduceMotionEnabled, motionClass, shouldCelebrate,
};
