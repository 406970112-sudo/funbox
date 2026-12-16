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
  return null;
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
      status = await resolveTemplateEntry(entry.id, entry.placement, entry.requiresLogin);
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
  return { show, refresh, hide, revoke: status => loader.stop(status) };
}

module.exports = { createTemplatePage };
