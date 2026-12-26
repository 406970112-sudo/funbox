const { FESTIVALS } = require("./festivals");
const { ROLE_THEMES } = require("./role-themes");

const roleIds = ROLE_THEMES.map(item => item.id);
const THEME_STORE_IDS = ["new-year", ...FESTIVALS.map(item => item.id), ...roleIds];

// Keep known artwork available to its owners even if a newer server no longer
// lists it. Only servers predating the catalog get the legacy storefront.
function normalizedThemeItems(catalog) {
  const items = [];
  const missing = new Set(THEME_STORE_IDS);
  if (Array.isArray(catalog?.items)) {
    for (const item of catalog.items) {
      if (!item || typeof item.enabled !== "boolean" || !Number.isInteger(item.price) ||
          item.price < 0 || item.price > 100000 || !missing.delete(item.id)) continue;
      items.push({ id: item.id, enabled: item.enabled, price: item.price });
    }
  }
  for (const id of missing) {
    items.push({ id, enabled: catalog == null, price: roleIds.includes(id) ? 50 : 10 });
  }
  return items;
}

// Only the next page in the same session may consume a draft. No prices or
// credentials in links, persistent storage, or the public theme cache.
let pending;
let serial = 0;
function previewThemeStore(items, focusId, view = "store") {
  const { navigateTo } = require("./page-entry");
  const { getAccessToken } = require("./auth");
  const id = THEME_STORE_IDS.includes(focusId) ? focusId : "";
  let url = "/packages/points/index?view=" + view;
  if (view === "detail") url += "&id=" + encodeURIComponent(id);
  if (view === "store" && id) url += "&category=" + (roleIds.includes(id) ? "roles" : "festival") + "&focusId=" + id;
  pending = null;
  let key;
  if (items != null) {
    const token = getAccessToken();
    if (!token) return;
    key = Date.now().toString(36) + "-" + (++serial);
    pending = { key, until: Date.now() + 60000, token, focusId: id, items: normalizedThemeItems({ items }) };
    url += "&themePreview=" + key;
  }
  const fail = () => { if (pending?.key === key) pending = null; };
  try {
    return navigateTo(wx, { url, fail });
  } catch (error) {
    fail();
    throw error;
  }
}

function takeThemePreview(key) {
  if (!pending || !key || key !== pending.key) return null;
  const { token, focusId, items, until } = pending;
  pending = null;
  if (Date.now() >= until || token !== require("./auth").getAccessToken()) return null;
  return { token, focusId, items };
}

module.exports = { THEME_STORE_IDS, normalizedThemeItems, previewThemeStore, takeThemePreview };
