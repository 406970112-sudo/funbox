const { request } = require("./request");
const { featureVersion } = require("./feature-version");

const PATH = "pages/index/index";
const API = "/miniprogram/points/share/";
const valid = code => typeof code === "string" && /^[A-Za-z0-9_-]{24}$/.test(code);
let pending;
let sender;
let visit = 0;

// The button needs a synchronous share path. Keep the code only for the
// current session and share one in-flight lookup between both entry points.
function prepareShare(token) {
  if (!token) return Promise.resolve("");
  const version = featureVersion();
  if (sender?.token === token && sender.version === version) return sender.ready;
  const current = { token, version, code: "" };
  sender = current;
  current.ready = request({ path: API + "code", method: "POST", bearerToken: token })
    .then(result => {
      if (!valid(result?.code)) throw new Error("分享暂时不可用");
      current.code = result.code;
      return current.code;
    }).catch(error => {
      if (sender === current) sender = null;
      throw error;
    });
  return current.ready;
}

function rewardSharePath(event, token) {
  if (event?.from !== "button" || !event.target?.dataset?.shareReward) return "";
  if (!token || sender?.token !== token || !sender.code || sender.version !== featureVersion()) return "";
  return "/" + PATH + "?shareInvite=" + sender.code;
}

function endVisit() {
  visit++;
  pending = null;
}

function resetShareSession() {
  endVisit();
  sender = null;
}

function loginInvite() {
  return pending && pending.version === featureVersion() ? { header: { "X-Funbox-Share": pending.code } } : {};
}

// Both cold and warm card opens reach App.onShow. Do not persist a guest
// referral across visits or count returning from the background as a tap.
async function acceptShare(options, token) {
  endVisit();
  const current = visit;
  const code = options?.query?.shareInvite;
  if (options?.path !== PATH || !valid(code)) return;
  if (options.scene && ![1007, 1008, 1044, 1096].includes(Number(options.scene))) return;
  const invite = { code, version: featureVersion() };
  if (!token) {
    pending = invite;
    return;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await request({ path: API + "accept", method: "POST", bearerToken: token, data: { code } });
      return;
    } catch (error) {
      if (current !== visit) return;
      // The cached credential expired. A successful login in this visit
      // can still qualify, but a late response must never replace a newer card.
      if (error.statusCode === 401) pending = invite;
      if (!error.isNetworkError && error.statusCode < 500) return;
    }
  }
}

module.exports = { prepareShare, rewardSharePath, acceptShare, loginInvite, endVisit, resetShareSession };
