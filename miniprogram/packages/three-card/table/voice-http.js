const { request } = require("../../../utils/request");

// One pending receive and one ordered upload, independent of game polling.
// The ticket is single use. Only this connection keeps the returned session.
function openVoiceHTTP(ticket, receive, fail, path = "/miniprogram/three-card/voice") {
  const post = (data, onTask) => request({ path, method: "POST", data, onTask });
  let session, receiver, sender, mic;
  let closed = false;
  const pending = [];
  const release = () => post({ action: "close", session }).catch(() => {});
  function close() {
    if (closed) return;
    closed = true;
    pending.length = 0;
    clearTimeout(sender?.timer);
    receiver?.abort?.();
    sender?.task?.abort?.();
    // An in-flight open will release its session when the response arrives.
    if (session) release();
  }
  function failed(error) {
    if (closed) return;
    close();
    fail(error);
  }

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
    while (!closed && (mic || pending.length)) {
      const control = mic;
      let data;
      if (control) {
        data = { mic: control.enabled };
        mic = null;
      } else {
        const frames = pending.splice(0).filter(p => Date.now() - p.at <= 200).map(p => wx.arrayBufferToBase64(p.data));
        if (!frames.length) return;
        data = { frames };
      }
      // A successful poll says nothing about the upload. Bound each send
      // separately and keep it serialized even without a native request task.
      sender = { timer: setTimeout(() => failed(Error("Voice upload timeout")), 3000) };
      await post({ action: "send", session, ...data }, task => { sender.task = task; });
      clearTimeout(sender.timer);
      if (!closed) control?.success?.();
      sender = null;
    }
  }

  listen().catch(failed);
  return {
    send({ data, success }) {
      if (closed || data === "ping") return;
      if (typeof data === "string") {
        mic = { enabled: data === "on", success };
        if (!mic.enabled) pending.length = 0;
      } else {
        if (pending.length === 4) pending.shift();
        pending.push({ data, at: Date.now() });
      }
      if (!sender) flush().catch(failed);
    },
    close,
  };
}

module.exports = { openVoiceHTTP };
