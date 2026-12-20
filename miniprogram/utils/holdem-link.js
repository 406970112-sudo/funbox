const PAGE = "/packages/three-card/holdem/index";
const ORIGINS = { h: "home", d: "discover", r: "recent" };

function inviteFrom(value) {
  let text;
  try { text = decodeURIComponent(String(value || "")); } catch { return null; }
  const match = /^(?:\/?packages\/three-card\/holdem\/index\?(?:scene|invite)=)?th_([hdr])_([\w-]{22})(?:&|$)/.exec(text);
  return match ? { from: ORIGINS[match[1]], invite: match[2] } : null;
}
function invitePath(invite, from = "home") {
  return PAGE + "?invite=th_" + from[0] + "_" + invite + "&from=" + from;
}
function resumePath(code, roomId, from = "home") {
  return PAGE + "?from=" + from + "&resume=" + encodeURIComponent(code) + "&roomId=" + encodeURIComponent(roomId);
}
module.exports = { PAGE, inviteFrom, invitePath, resumePath };
