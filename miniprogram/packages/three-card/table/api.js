const { session: battleSession, errorText, requestId } = require("../../../utils/battle-api");
const { connectScoreRealtime } = require("../../../utils/score-realtime");

function session(placement, game) {
  const api = battleSession(placement, game);
  function watch(code, onInvalidate, onStatus) {
    return connectScoreRealtime({
      roomId: code,
      eventType: "battle.updated",
      onStatus,
      onInvalidate,
      issueTicket: async () => (await api.send({ action: "ticket", code })).ticket,
    });
  }
  // Only the open table can claim a seat. Home also syncs recent rooms in the background.
  const send = data => api.send(data.action === "sync" ? { ...data, autoSeat: true } : data);
  return { ...api, send: game ? api.send : send, watch };
}

module.exports = { session, errorText, requestId };
