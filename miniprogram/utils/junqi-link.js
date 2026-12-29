const page = "/packages/junqi/table/index";
const origins = { h: "home", d: "discover", r: "recent" };

function inviteFrom(value) {
  try {
    const text = decodeURIComponent(String(value || ""));
    const match = text.match(/^(?:\/?packages\/junqi\/table\/index\?(?:scene|invite)=)?jq([hdr])_([\w-]{22})(?:&|$)/);
    return match ? { from: origins[match[1]], invite: match[2] } : null;
  } catch {
    return null;
  }
}

function invitePath(invite, from) {
  return page + "?invite=jq" + from[0] + "_" + invite;
}

function resumePath(code) {
  return page + "?from=home&resume=" + encodeURIComponent(code);
}

module.exports = { page, inviteFrom, invitePath, resumePath };
