const { session: battleSession, errorText, requestId } = require("../../../utils/battle-api");
const { connectScoreRealtime } = require("../../../utils/score-realtime");

function session(placement) {
  const api = battleSession(placement);
  function watch(code, onInvalidate, onStatus) {
    return connectScoreRealtime({
      roomId: code,
      eventType: "battle.updated",
      onStatus,
      onInvalidate,
      issueTicket: async () => (await api.send({ action: "ticket", code })).ticket,
    });
  }
  return { ...api, watch };
}

module.exports = { session, errorText, requestId };
