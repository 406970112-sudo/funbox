// Shares, redirects and login returns have no reliable parent in the page stack.
function withPlacement(path, placement) {
  if (!["home", "discover", "profile", "recent"].includes(placement)) return path;
  const separator = path ? (path.includes("?") ? "&" : "?") : "";
  return path + separator + "from=" + placement;
}

module.exports = { withPlacement };
