// A socket carries invalidations only. It never grants access or supplies a layout.
const { API_BASE_URL } = require("../config/index");
const { featureHeaders } = require("./feature-version");
const { onSessionChange } = require("./auth");
const { discardPendingChecks, hasActiveEntryWatchers, invalidateFeatureEntries, refreshActiveEntries } = require("./feature-entries");
const { cancelPending } = require("./page-entry");
const listeners = new Map();
let foreground = false, socket, retry, poll, backoff, connectedBefore, offline, stopSession;
let socketReady = false;

function listen(listener, refresh) {
  listeners.set(listener, refresh);
  return () => {
    listeners.delete(listener);
    // The next page may already have prefetched its own admission. Release
    // only the shared /features request when its last consumer leaves.
    if (!listeners.size && !hasActiveEntryWatchers()) discardPendingChecks({ keepNavigation: true });
  };
}

// Start all live checks in the same turn, so cards, the add-guide panel and
// the active feature can share one /features request.
function refreshVisible({ reconnected = false } = {}) {
  if (!foreground || offline) return;
  if (reconnected) {
    cancelPending();
    discardPendingChecks();
  }
  refreshActiveEntries();
  for (const refresh of listeners.values()) refresh({ reconnected });
}

// While push delivery is unavailable, a tab switch still checks for changes
// without clearing the current cards or waiting for the next scheduled poll.
function onTabSwitch() {
  if (foreground && !offline && !socketReady) refreshActiveEntries();
}

function invalidate(id, accountChanged = false) {
  cancelPending();
  const resume = [];
  for (const listener of [...listeners.keys()]) {
    const restart = listener(id, offline, accountChanged);
    if (restart) resume.push(restart);
  }
  invalidateFeatureEntries(id, !offline);
  for (const restart of resume) restart();
}

function disconnect() {
  const old = socket;
  socket = null;
  socketReady = false;
  clearTimeout(retry);
  try { old?.close?.({}); } catch { /* The network may already be down. */ }
}

function connect() {
  if (!foreground || offline || socket || !wx.connectSocket) return;
  let task;
  const lost = () => {
    if (socket !== task || !foreground) return;
    connectedBefore = true;
    disconnect();
    retry = setTimeout(connect, backoff);
    retry?.unref?.();
    backoff = Math.min(30000, backoff * 2);
  };
  try {
    task = wx.connectSocket({
      header: featureHeaders(),
      url: API_BASE_URL.replace(/^https:/, "wss:").replace(/^http:/, "ws:") + "/miniprogram/feature-events",
      timeout: 10000, fail() { Promise.resolve().then(lost); },
    });
    socket = task;
    if (!task?.onMessage) return lost();
    task.onClose(lost);
    task.onError(lost);
    task.onMessage(({ data }) => {
      if (!foreground || socket !== task) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (message?.type === "ready") {
        socketReady = true;
        backoff = 1000;
        // Reconnecting may have missed a change, but does not itself revoke access.
        if (connectedBefore) refreshVisible({ reconnected: true });
        connectedBefore = true;
      } else if (message?.type === "features-changed") {
        if (message.featureId === "home-layout") refreshActiveEntries({ layoutChanged: true });
        else invalidate(Array.isArray(message.featureIds) && message.featureIds.length ? message.featureIds : message.featureId);
      }
    });
  } catch { socket = task; lost(); }
}

function show() {
  if (foreground) return;
  foreground = true;
  offline = connectedBefore = false;
  stopSession = onSessionChange(() => invalidate(undefined, true));
  backoff = 1000;
  poll = setInterval(refreshVisible, 30000);
  poll?.unref?.();
  connect();
}

function hide() {
  foreground = false;
  stopSession?.();
  clearInterval(poll);
  disconnect();
  cancelPending();
  // Never let a request from the last foreground visit unlock a returning room.
  discardPendingChecks();
}

function network(online) {
  if (!foreground) return;
  const wasOffline = offline;
  offline = !online;
  disconnect();
  if (online && !wasOffline) refreshVisible({ reconnected: true });
  else invalidate();
  if (online) { connectedBefore = false; connect(); }
}

module.exports = { listen, show, hide, network, onTabSwitch, isOffline: () => foreground && offline };
