const { reduceMotionEnabled } = require("./ui-motion");

function vibrate(type = "light") {
  if (reduceMotionEnabled()) return;
  try {
    if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
      wx.vibrateShort({ type });
    }
  } catch (error) {
    // Ignore unsupported devices or test environments.
  }
}

function tapLight() {
  vibrate("light");
}

function tapMedium() {
  vibrate("medium");
}

function notifySuccess() {
  if (reduceMotionEnabled()) return;
  vibrate("light");
  setTimeout(() => vibrate("medium"), 70);
}

function notifyWarn() {
  vibrate("heavy");
}

module.exports = {
  tapLight,
  tapMedium,
  notifySuccess,
  notifyWarn,
};
