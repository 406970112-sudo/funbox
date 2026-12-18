// 复用实际 WXML、WXSS、语音控制器。模拟微信设备和同桌连接，不访问麦克风。
(() => {
  document.title = "炸金花 · 房间语音";
  $("aside").prepend($("#review"));
  wx.vibrateShort = () => {};
  wx.setStorageSync("funbox.three-card.audio.v1", { music: false, effects: false });

  const peers = () => Number($("#peers").value);
  let socket, granted, size = 3;
  const recorder = {
    onStart(fn) { this.begin = fn; },
    onStop(fn) { this.finish = fn; },
    onFrameRecorded(fn) { this.frame = fn; },
    onError() {},
    start() {
      this.begin();
      this.until = Date.now() + 3000;
      this.timer = setInterval(() => {
        const samples = new Int16Array(1024);
        if (Date.now() < this.until) samples.fill(1600);
        this.frame({ frameBuffer: samples.buffer });
      }, 100);
    },
    stop() {
      clearInterval(this.timer);
      this.finish({});
    },
  };
  wx.getRecorderManager = () => recorder;
  wx.getSetting = ({ success }) => success({ authSetting: { "scope.record": granted || undefined } });
  wx.authorize = ({ success }) => { granted = true; success({}); };
  wx.showModal = opts => {
    if (opts.cancelText) {
      opts.content += "（演示不会使用设备麦克风）";
      dialog.querySelector("[value=cancel]").textContent = opts.cancelText;
    }
    showModal(opts);
  };
  wx.createWebAudioContext = () => ({
    get currentTime() { return performance.now() / 1000; },
    close() {},
    createBuffer(_, n) { return { getChannelData: () => new Float32Array(n) }; },
    createBufferSource() { return { connect() {}, stop() {}, start() { this.onended(); } }; },
  });
  wx.connectSocket = () => {
    const task = {
      onError(fn) { this.fail = fn; },
      onClose() {},
      onMessage(fn) { this.receive = data => fn({ data }); this.roster(); },
      send({ data }) {
        if (data === "ping") this.receive("pong");
        if (data === "on" || data === "off") {
          this.mic = data === "on";
          this.roster();
        }
      },
      close() { if (socket === this) socket = null; },
      roster() {
        this.receive(JSON.stringify(Array.from({ length: peers() + 1 }, (_, seat) => ({
          seat, mic: seat ? seat === 1 : !!this.mic,
        }))));
      },
    };
    socket = task;
    return task;
  };
  const send = demo.send;
  demo.send = command => {
    if (command.action === "voice") return { ticket: "demo" };
    const game = demo.room?.game;
    if (game && !game.result) game.deadline = Date.now() + 30000;
    return { ...send(command), voiceCount: peers() };
  };
  setInterval(() => {
    const { joined, mic, connecting, speaking } = page.data.voice;
    if (socket && peers() && !speaking[0]) socket.receive(new Uint8Array([1, 24, 24, 24]).buffer);
    const scene = page.data.voicePanel ? "members" : !joined ? "before" : mic ? "talk" : "listen";
    for (const b of document.querySelectorAll("[data-scene]")) b.setAttribute("aria-pressed", b.dataset.scene === scene);
    $("#reconnect").disabled = !joined;
    $("#reconnect").textContent = connecting ? "正在连接…" : "模拟语音断线";
  }, 160);
  function startTable(count) {
    size = count;
    $("#peers").replaceChildren(...Array.from({ length: count }, (_, n) => new Option(n + " 人", n)));
    $("#peers").value = count - 1;
    mount();
    demo.send({ action: "create", ...page.data.draft, name: "小北", limit: count });
    for (let i = 1; i < count; i++) {
      demo.addFriend();
      demo.step(i, { action: "ready", yes: true });
    }
    demo.step(0, { action: "start" });
    choose(0);
    clearInterval(page.clock);
    page.tick = () => {};
  }
  function scene(name) {
    if (!page.room?.hand || page.data.sheet || page.data.moreOpen || page.data.hand.ended) startTable(size);
    page.voiceExit();
    page.chat.observe(page.room, peers());
    granted = name === "talk";
    if (name !== "before") page.voiceRoom();
    const current = page;
    setTimeout(() => {
      if (current !== page || !page.data.voice.joined) return;
      if (name === "members") page.voiceRoom();
      if (name === "talk") page.voiceMic();
    }, 0);
    $("aside").classList.remove("open");
  }
  for (const b of document.querySelectorAll("[data-scene]")) b.onclick = () => scene(b.dataset.scene);
  $("#players").onchange = e => {
    const { voice, voicePanel } = page.data;
    startTable(Number(e.target.value));
    scene(voicePanel ? "members" : voice.mic ? "talk" : voice.joined ? "listen" : "before");
  };
  $("#skin").onchange = e => use("utils/theme").setUserThemeChoice(e.target.value);
  $("#peers").onchange = () => {
    if (socket) socket.roster();
    else if (page.room) page.chat.observe(page.room, peers());
    $("aside").classList.remove("open");
  };
  $("#reconnect").onclick = () => {
    socket?.fail();
    $("aside").classList.remove("open");
  };
  $("#restart").onclick = () => { startTable(size); scene("before"); };
  $("#restart").click();
})();
