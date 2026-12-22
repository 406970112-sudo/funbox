const { request } = require("./request");
const { catalog } = require("./template-contract");
const { getAccessToken } = require("./auth");
const { resolveTemplateEntry } = require("./feature-entries");
const { createTemplateLoader } = require("./template-loader");

// The host owns these bindings. Neither a share URL nor a remote template
// can select a more permissive feature or placement.
function pageEntry(pageKey, placement = "discover") {
  if (pageKey === "meetups.list" && ["home", "discover", "recent"].includes(placement)) {
    return { id: "meetups", placement, requiresLogin: false };
  }
  if (pageKey === "feedback.history") return { id: "feedback", placement: "profile", requiresLogin: true };
  if (typeof pageKey === "string" && /^feedback\.guide\.[a-z][a-z0-9-]{0,39}$/.test(pageKey)) {
    return { id: "feedback", placement: "profile", requiresLogin: false };
  }
  const page = catalog[pageKey];
  if (!page || !page.positions) return null;
  if (page.origins && Object.prototype.hasOwnProperty.call(page.origins, placement)) {
    const gate = page.origins[placement];
    return { id: gate.feature, placement: gate.position, requiresLogin: gate.login };
  }
  if (!page.positions.includes(placement)) return null;
  return { id: page.feature, placement, requiresLogin: page.login, permission: page.permission };
}

async function access(entry, token) {
  if (entry.id) return resolveTemplateEntry(entry.id, entry.placement, entry.requiresLogin);
  if (entry.requiresLogin && !token) return "expired";
  if (!entry.permission) return "visible";
  try {
    const response = await request({ path: "/mini-admin/session", bearerToken: token });
    const info = typeof response === "string" ? JSON.parse(response) : response;
    const rights = Array.isArray(info.permissions) ? info.permissions : [];
    const allowed = info.owner || (entry.permission === "any" && rights.length > 0) ||
      (entry.permission === "templates.read" && rights.some(r => r === "templates.edit" || r === "templates.publish")) ||
      (entry.permission !== "owner" && rights.includes(entry.permission));
    return allowed ? "visible" : "hidden";
  } catch (error) {
    if (error.statusCode === 401) return "expired";
    if (error.statusCode === 403) return "hidden";
    return "failed";
  }
}

function createTemplatePage({ pageKey, placement, fetchTemplate, render, clear }) {
  const entry = pageEntry(pageKey, placement);
  let session = null;
  let check = 0;
  const loader = createTemplateLoader({
    isCurrent: () => session !== null && getAccessToken() === session,
    fetchTemplate: current => fetchTemplate(pageKey, current),
    render, clear,
  });

  function hide() {
    check++;
    session = null;
    loader.stop();
  }

  async function refresh() {
    if (session === null) return;
    if (!entry) return loader.stop("hidden");
    if (session !== getAccessToken()) return hide();
    const id = ++check;
    let status;
    try {
      status = await access(entry, session);
    } catch {
      status = "failed";
    }
    if (id !== check) return;
    if (session !== getAccessToken()) return hide();
    return loader.apply(status);
  }

  function show() {
    check++;
    session = getAccessToken();
    loader.stop("checking");
    return refresh();
  }
  // Only a guest already inside a public game may attach a wallet in place.
  // Recheck the feature gate for the new account without tearing down the clock.
  function guestGameLogin() {
    if (session !== "" || !getAccessToken() ||
      !["game.gomoku","game.xiangqi","game.threeCard","game.holdem"].includes(pageKey)) return;
    session = getAccessToken();
    return refresh();
  }
  return { show, refresh, guestGameLogin, hide, revoke: status => loader.stop(status) };
}

module.exports = { createTemplatePage };
