const PAGE = "/packages/three-card/table/index";
const ORIGINS = { h: "home", d: "discover", r: "recent" };
function inviteFrom(value) {
  let text = String(value || "");
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  const match = text.match(
    /^(?:\/?packages\/three-card\/table\/index\?(?:scene|invite)=)?([hdr])_([\w-]{22})(?:&|$)/,
  );
  return match ? { from: ORIGINS[match[1]], invite: match[2] } : null;
}
function invitePath(invite, from) {
  return PAGE + "?invite=" + from[0] + "_" + invite + "&from=" + from;
}
function resumePath(code) {
  return PAGE + "?from=home&resume=" + encodeURIComponent(code);
}
module.exports = { inviteFrom, invitePath, resumePath };
