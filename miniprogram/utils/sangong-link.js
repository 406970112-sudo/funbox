const PAGE = "/packages/three-card/sangong/index";
const ORIGINS = { h: "home", d: "discover", r: "recent" };

function inviteFrom(value) {
  let text;
  try { text = decodeURIComponent(String(value || "")); } catch { return null; }
  const match = /^(?:\/?packages\/three-card\/sangong\/index\?(?:scene|invite)=)?sg_([hdr])_([\w-]{22})(?:&|$)/.exec(text);
  return match ? { from: ORIGINS[match[1]], invite: match[2] } : null;
}

function invitePath(invite, from = "home") {
  return PAGE + "?invite=sg_" + from[0] + "_" + invite + "&from=" + from;
}

function resumePath(code) {
  return PAGE + "?from=home&resume=" + encodeURIComponent(code);
}

module.exports = { PAGE, inviteFrom, invitePath, resumePath };
