const { request } = require("../../../utils/request");

// One pending receive and one ordered upload, independent of game polling.
// The ticket is single use. Only this connection keeps the returned session.
function openVoiceHTTP(ticket, receive, fail, path = "/miniprogram/three-card/voice") {
  const post = (data, onTask) => request({ path, method: "POST", data, onTask });
  let session, receiver, sender, mic;
  let closed = false;
  const pending = [];
  const release = () => post({ action: "close", session }).catch(() => {});
  const failed = error => { if (!closed) fail(error); };

  async function listen() {
    const result = await post({ action: "open", ticket });
    session = result.session;
    if (!session) throw Error("Missing voice session");
    if (closed) return release();
    while (!closed) {
      const { members, frames } = await post({ action: "poll", session }, task => { receiver = task; });
      receiver = null;
      if (closed) return;
      if (members) receive({ data: JSON.stringify(members) });
      for (const frame of frames || []) {
        if (closed) return;
        receive({ data: wx.base64ToArrayBuffer(frame) });
      }
      if (!members && !frames?.length) receive({ data: "pong" });
    }
  }

  async function flush() {
    while (!closed && (mic !== undefined || pending.length)) {
      let data;
      if (mic !== undefined) {
        data = { mic };
        mic = undefined;
      } else {
        const frames = pending.splice(0).filter(p => Date.now() - p.at <= 200).map(p => wx.arrayBufferToBase64(p.data));
        if (!frames.length) return;
        data = { frames };
      }
      await post({ action: "send", session, ...data }, task => { sender = task; });
      sender = null;
    }
  }

  listen().catch(failed);
  return {
    send({ data }) {
      if (closed || data === "ping") return;
      if (typeof data === "string") {
        mic = data === "on";
        if (!mic) pending.length = 0;
      } else {
        if (pending.length === 4) pending.shift();
        pending.push({ data, at: Date.now() });
      }
      if (!sender) flush().catch(failed);
    },
    close() {
      if (closed) return;
      closed = true;
      pending.length = 0;
      receiver?.abort?.();
      sender?.abort?.();
      // An in-flight open will release its session when the response arrives.
      if (session) release();
    },
  };
}

module.exports = { openVoiceHTTP };
