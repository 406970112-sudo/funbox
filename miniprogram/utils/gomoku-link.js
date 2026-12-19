const page = "/packages/gomoku/table/index";
const origins = { h: "home", d: "discover", r: "recent" };

function inviteFrom(value) {
  try {
    const text = decodeURIComponent(String(value || ""));
    const match = text.match(/^(?:\/?packages\/gomoku\/table\/index\?(?:scene|invite)=)?gm([hdr])_([\w-]{22})(?:&|$)/);
    return match ? { from: origins[match[1]], invite: match[2] } : null;
  } catch {
    return null;
  }
}

function invitePath(invite, from) {
  return page + "?invite=gm" + from[0] + "_" + invite;
}

function resumePath(code) {
  return page + "?from=home&resume=" + encodeURIComponent(code);
}

module.exports = { page, inviteFrom, invitePath, resumePath };
