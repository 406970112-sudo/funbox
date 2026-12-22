const { getInteractionPreferences } = require("./ui-motion");

function vibrate(type, preference = "haptics") {
  if (!getInteractionPreferences()[preference]) return false;
  try {
    if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
      wx.vibrateShort({ type });
      return true;
    }
  } catch (error) {
    // Some devices do not support short vibrations.
  }
  return false;
}

function tapLight() { vibrate("light"); }
function tapMedium() { vibrate("medium"); }
function notifyWarn() { vibrate("heavy"); }
function remindTurn() { return vibrate("light", "turnReminder"); }

function notifySuccess() {
  if (vibrate("light")) setTimeout(tapMedium, 70);
}

module.exports = { tapLight, tapMedium, notifySuccess, notifyWarn, remindTurn };
