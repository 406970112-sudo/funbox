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

function allowedAdmin(entry, info) {
  const rights = Array.isArray(info.permissions) ? info.permissions : [];
  return info.owner === true || (entry.permission === "any" && rights.length > 0) ||
      (entry.permission === "templates.read" && rights.some(r => r === "templates.edit" || r === "templates.publish")) ||
      (entry.permission !== "owner" && rights.includes(entry.permission));
}

async function access(entry, token) {
  if (entry.id) return resolveTemplateEntry(entry.id, entry.placement, entry.requiresLogin);
  if (entry.requiresLogin && !token) return "expired";
  if (!entry.permission) return "visible";
  try {
    const response = await request({ path: "/mini-admin/session", bearerToken: token });
    const info = typeof response === "string" ? JSON.parse(response) : response;
    return allowedAdmin(entry, info) ? "visible" : "hidden";
  } catch (error) {
    if (error.statusCode === 401) return "expired";
    if (error.statusCode === 403) return "hidden";
    return "failed";
  }
}

function createTemplatePage({ pageKey, placement, openEntry, fetchTemplate, render, clear, defer }) {
  const entry = pageEntry(pageKey, placement);
  let session = null;
  let check = 0;
  let opening, loaded = false, switching = false;
  const loader = createTemplateLoader({
    isCurrent: () => !switching && session !== null && getAccessToken() === session,
    fetchTemplate: (current, data) => fetchTemplate(pageKey, current, data),
    render(result) { loaded = true; return render(result); },
    clear(status) { loaded = false; clear(status); },
  });

  function revoke(status) {
    if (loaded && !switching && defer?.(status)) return;
    check++;
    switching = false;
    const old = opening;
    opening = null;
    loader.stop(status);
    old?.abort?.();
  }

  function hide(preserve = false) {
    if (preserve && loaded) {
      // Ignore an outstanding recheck without detaching the current game's view.
      check++;
      return;
    }
    session = null;
    revoke("inactive");
  }

  async function refresh() {
    if (session === null) return;
    if (!entry) return revoke("hidden");
    if (session !== getAccessToken()) return hide();
    if (opening) return opening.promise;
    const id = ++check;
    let status, body;
    try {
      if (openEntry && !loaded) {
        const task = openEntry(entry, session);
        opening = task;
        const result = await task.promise;
        if (id !== check) return;
        opening = null;
        if (session !== getAccessToken()) return hide();
        ({ status, body } = task.decision(result));
      } else {
        status = await access(entry, session);
      }
    } catch {
      status = "failed";
    }
    if (id !== check) return;
    if (session !== getAccessToken()) return hide();
    switching = false;
    if (status !== "visible") return revoke(status);
    return loader.apply(status, body);
  }

  function show() {
    session = getAccessToken();
    revoke("checking");
    return refresh();
  }
  // Preserve the guest seat but suspend actions until the new identity is admitted.
  function guestGameLogin() {
    const token = getAccessToken();
    if (session !== "" || !token || !loaded || !require("./battle-links").byPage.has(pageKey)) return;
    switching = true;
    session = token;
    return refresh();
  }
  return { entry, show, refresh, guestGameLogin, hide, revoke };
}

module.exports = { createTemplatePage, allowedAdmin };
