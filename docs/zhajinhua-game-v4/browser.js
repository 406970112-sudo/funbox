// 仅适配微信容器、事件和组件生命周期。页面结构来自 wcc，样式来自同一份 WXSS。
const $ = (q) => document.querySelector(q);
const frame = $("iframe"),
  doc = frame.contentDocument;
doc.documentElement.lang = "zh-CN";
doc.body.innerHTML = '<div id="root"></div><div id="toast" role="status" hidden></div>';
const style = doc.createElement("style");
doc.head.append(style);
$("#title").textContent = bundle.nav.navigationBarTitleText;
const root = doc.getElementById("root");
const runtime = {},
  registered = {},
  storage = new Map();
let page, registering, definition, toastTimer;
function Page(spec) {
  definition = spec;
}
function Component(spec) {
  registered[registering] = spec;
}
function use(id) {
  if (runtime[id]) return runtime[id].exports;
  const module = (runtime[id] = { exports: {} });
  const local = (path) => {
    const parts = id.split("/").slice(0, -1);
    for (const s of path.split("/")) {
      if (s === "..") parts.pop();
      else if (s !== ".") parts.push(s);
    }
    return use(parts.join("/"));
  };
  modules[id](local, module, module.exports);
  return module.exports;
}
const dialog = $("#dialog");
dialog.querySelector("[value=cancel]").onclick = () => dialog.close("cancel");
function showModal({ title, content = "", editable = false, confirmText = "确定", confirmColor, success, image }) {
  const input = dialog.querySelector("input"),
    ok = dialog.querySelector("[value=ok]");
  dialog.querySelector("h1").textContent = title;
  dialog.querySelector("p").textContent = editable ? "" : content;
  dialog.querySelector("img").hidden = !image;
  if (image) dialog.querySelector("img").src = image;
  input.hidden = !editable;
  input.value = editable ? content : "";
  ok.textContent = confirmText;
  ok.style.color = confirmColor || "";
  dialog.returnValue = "";
  dialog.onclose = () => success?.({ confirm: dialog.returnValue === "ok", content: input.value });
  dialog.showModal();
  if (editable) input.select();
}
function showToast({ title }) {
  const box = doc.getElementById("toast");
  clearTimeout(toastTimer);
  box.textContent = title;
  box.hidden = false;
  toastTimer = setTimeout(() => (box.hidden = true), 1800);
}
function download(href) {
  const link = document.createElement("a");
  link.href = href;
  link.download = "牌局战报.png";
  link.click();
}
const wx = {
  getStorageSync: (key) => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: (key) => storage.delete(key),
  vibrateShort: ({ type }) => navigator.vibrate?.({ light: 10, medium: 20, heavy: 35 }[type]),
  createInnerAudioContext() {
    const audio = new Audio();
    return {
      get src() { return this.path; },
      set src(path) { this.path = path; audio.src = bundle.assets[path]; },
      set loop(value) { audio.loop = value; },
      set volume(value) { audio.volume = value; },
      get paused() { return audio.paused; },
      get currentTime() { return audio.currentTime; },
      set startTime(value) { audio.currentTime = value; },
      set playbackRate(value) { audio.playbackRate = value; },
      onError(fn) { audio.onerror = fn; },
      play() { audio.play().catch(() => {}); },
      stop() { audio.pause(); audio.currentTime = 0; },
      destroy() { audio.pause(); audio.removeAttribute("src"); audio.load(); },
    };
  },
  showToast,
  showModal,
  setNavigationBarColor: ({ backgroundColor }) => ($("article").style.background = backgroundColor),
  async setClipboardData({ data }) {
    try {
      await navigator.clipboard.writeText(data);
      showToast({ title: "已复制" });
    } catch {
      showModal({ title: "长按复制", content: data });
    }
  },
  navigateTo() {
    const guest = storage.get("demoGuest");
    showModal({
      title: "仅切换演示身份",
      content: guest ? "切换到模拟账号「小北」？" : "切换到游客身份？",
      success({ confirm }) {
        if (confirm) {
          storage.set("demoGuest", !guest);
          mount();
        }
      },
    });
  },
  reLaunch: () => mount(),
  scanCode({ success }) {
    const result = use("utils/battle-link").invitePath(demo.sample.invite, "home");
    showModal({
      title: "模拟扫码",
      content: "识别演示房间 683291 的邀请码",
      confirmText: "扫码加入",
      success: ({ confirm }) => {
        if (confirm) success({ result });
      },
    });
  },
  createCanvasContext(id) {
    const canvas = doc.getElementById(id);
    canvas.width = canvas.height = id === "battlePreview" ? 90 : 225;
    const ctx = canvas.getContext("2d");
    return {
      setFillStyle(color) {
        ctx.fillStyle = color;
      },
      fillRect: (...args) => ctx.fillRect(...args),
      draw() {},
    };
  },
  canvasToTempFilePath({ canvas, success }) {
    success({ tempFilePath: canvas.toDataURL() });
  },
  saveImageToPhotosAlbum({ filePath, success }) {
    download(filePath);
    success();
  },
  showShareImageMenu({ path }) {
    showModal({
      title: "战报预览",
      image: path,
      confirmText: "保存图片",
      success: ({ confirm }) => {
        if (confirm) download(path);
      },
    });
  },
};
function share() {
  const info = page.onShareAppMessage();
  showModal({
    title: info.title,
    content: "模拟微信邀请，仅在本页有效",
    image: bundle.assets[info.imageUrl],
    confirmText: "模拟好友打开",
    success: ({ confirm }) => {
      if (!confirm) return;
      demo.inviteGuest();
      storage.set("demoGuest", true);
      storage.delete("funbox.three-card.last.guest");
      mount({ invite: new URLSearchParams(info.path.split("?")[1]).get("invite") });
    },
  });
}
const demo = use("utils/request").demo;
const templates = {};
for (const name of bundle.components) {
  registering = name;
  const route = "components/" + name + "/index";
  use(route);
  templates[name] = $gwx("./" + route + ".wxml");
}
use(bundle.route);
const renderWxml = $gwx("./" + bundle.route + ".wxml");
const sheetCss = bundle.stylesheets
  .map((css, i) => (i < 2 ? css : "@scope (" + bundle.components[i - 2] + "){" + css + "}"))
  .join("\n")
  .replace(/(?<![\w-])image(?=\s*[{,:.>])/g, "img");
const scale = (s) =>
  s.replace(/(-?[\d.]+)rpx/g, (_, v) => {
    const px = (Math.abs(v) * frame.clientWidth) / 750;
    return Math.sign(+v) * (Math.floor(px) || 0.5) + "px";
  });
function resize() {
  style.textContent = `
    body{margin:0} page,view,scroll-view,button{display:block}
    [hidden]{display:none!important}
    scroll-view{overflow:auto;overscroll-behavior:contain}
    ::-webkit-scrollbar{display:none}
    img{display:inline-block}img[mode=aspectFit]{object-fit:contain}img[mode=aspectFill]{object-fit:cover}
    input{background:none;padding:0;border:0;outline:none;font:inherit;height:1.4em;color:inherit}
    input[role=switch]{appearance:none;cursor:pointer;border-radius:22px;background:#d4dce8;width:40px;height:24px;margin:0}
    input[role=switch]::before{content:"";display:block;width:20px;height:20px;background:white;border-radius:50%;margin:2px}
    input[role=switch]:checked{background:#2d5bff}
    input[role=switch]:checked::before{transform:translateX(16px)}
    input[role=switch]:focus-visible{outline:2px solid #172139;outline-offset:2px}
    button,[role=button]{cursor:pointer;-webkit-tap-highlight-color:transparent}
    button:disabled{cursor:default}button:active:not(:disabled){opacity:.85}
    #toast{position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);z-index:10000;
      font:14px/1.5 -apple-system,sans-serif;padding:14px 20px;background:#16191be6;color:white;border-radius:10px;
      white-space:pre-wrap;width:max-content;max-width:80vw;text-align:center}
    ${scale(sheetCss).replaceAll("env(safe-area-inset-bottom)", matchMedia("(min-width:701px)").matches ? "34px" : "env(safe-area-inset-bottom)")}
  `;
  if (page) render();
}
new ResizeObserver(resize).observe(frame);
function setData(patch, callback) {
  for (const [path, v] of Object.entries(patch)) {
    const keys = path.split("."),
      last = keys.pop();
    keys.reduce((value, k) => value[k], this.data)[last] = v;
  }
  if (!rendering && (this === page || this.host?.isConnected)) render();
  callback?.();
}
function canvasQuery() {
  return {
    select(s) {
      this.selector = s;
      return this;
    },
    fields() {
      return this;
    },
    exec(cb) {
      const canvas = doc.querySelector(this.selector);
      canvas.createImage = () => {
        const img = new Image();
        Object.defineProperty(img, "src", {
          set(src) {
            img.setAttribute("src", bundle.assets[src]);
          },
        });
        return img;
      };
      cb([{ node: canvas }]);
    },
  };
}
function updateComponent(el, name, attrs, parent) {
  const spec = registered[name];
  const c = (el.component ||= {
    host: el,
    data: structuredClone(spec.data || {}),
    properties: {},
    ...spec.methods,
    setData,
    createSelectorQuery: canvasQuery,
    triggerEvent: (k) => parent[attrs["bind" + k]]?.(),
  });
  const prev = c.properties;
  const props = {};
  for (const [k, def] of Object.entries(spec.properties || {})) props[k] = attrs[k] ?? def.value;
  c.properties = props;
  Object.assign(c.data, props);
  for (const [watch, fn] of Object.entries(spec.observers || {})) {
    const fields = watch.split(/,\s*/);
    if (fields.some((f) => props[f] !== prev[f]))
      fn.apply(
        c,
        fields.map((f) => props[f]),
      );
  }
  patch(el, templates[name](c.data, {}, {}).children, c);
}
function bind(el, a, ctx, fresh) {
  const args = () => ({ currentTarget: el, detail: el.localName === "input" ? { value: el.value } : {} });
  if (!fresh) {
    for (const k of el.getAttributeNames()) {
      if (k.startsWith("data-") && !(k in a)) el.removeAttribute(k);
    }
    if (el.rawStyle !== undefined && a.style === undefined) {
      el.removeAttribute("style");
      el.rawStyle = undefined;
    }
  }
  for (const [k, v] of Object.entries(a)) {
    if (
      k.startsWith("data-") ||
      k === "id" ||
      k === "mode" ||
      k === "placeholder" ||
      k === "maxlength" ||
      k === "role"
    )
      el.setAttribute(k, v);
    if (k.startsWith("aria"))
      el.setAttribute(
        k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()),
        v,
      );
  }
  if (el.className !== (a.class || "")) el.className = a.class || "";
  if (el.hidden !== !!a.hidden) el.hidden = !!a.hidden;
  if (a.style !== undefined && el.rawStyle !== a.style) {
    el.style.cssText = scale(a.style);
    el.rawStyle = a.style;
  }
  if (a.src && el.source !== a.src) {
    el.src = bundle.assets[a.src] || a.src;
    el.source = a.src;
  }
  if (a.canvasId) el.id = a.canvasId;
  if ("disabled" in el) el.disabled = !!a.disabled;
  const method = a.catchtap || a.bindtap;
  el.onclick = null;
  if (method || a.openType === "share") {
    if (el.localName !== "button" && method !== "noop" && !a.catchtouchmove) {
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.onkeydown = (e) => {
        if (e.target === el && ["Enter", " "].includes(e.key)) {
          e.preventDefault();
          el.click();
        }
      };
    }
    el.onclick = (e) => {
      if (a.catchtap) e.stopPropagation();
      if (method) ctx[method](args());
      else share();
    };
  }
  if (a.bindchange && el.localName === "input") {
    el.type = "checkbox";
    el.setAttribute("role", "switch");
    el.checked = !!a.checked;
    el.onchange = () => ctx[a.bindchange]({ currentTarget: el, detail: { value: el.checked } });
  } else if (el.localName === "input") {
    if (el.value !== String(a.value ?? "")) el.value = a.value ?? "";
    el.inputMode = a.type === "number" ? "numeric" : a.type === "digit" ? "decimal" : "text";
    el.oninput = () => ctx[a.bindinput](args());
    el.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing && a.bindconfirm) ctx[a.bindconfirm](args());
    };
    if (fresh && a.focus)
      queueMicrotask(() => {
        el.focus();
        el.select();
      });
  }
}
// 保留输入焦点、滚动位置和正在播放的动画。只在节点类型或该条播报改变时替换。
function patch(parent, list, ctx) {
  list.forEach((item, i) => {
    let el = parent.childNodes[i];
    if (typeof item !== "object") {
      if (el?.nodeType !== 3) {
        const text = doc.createTextNode(String(item));
        if (el) el.replaceWith(text);
        else parent.append(text);
      } else if (el.data !== String(item)) el.data = String(item);
      return;
    }
    const name = item.tag === "wx-fb-asset" ? "image" : item.tag.slice(3),
      a = item.attr || {};
    if (item.tag === "wx-fb-asset") a.src = use("utils/online-assets").assetUrl(a.src);
    const tag = name === "image" ? "img" : name === "switch" ? "input" : name;
    let key = tag + " " + (a.class || "").split(" ")[0];
    if (/\b(table-fx|broadcast|counting)\b/.test(a.class)) key += " " + page.data.banners[0]?.key;
    const fresh = el?.renderKey !== key;
    if (fresh) {
      const next = doc.createElement(tag);
      next.renderKey = key;
      if (el) el.replaceWith(next);
      else parent.append(next);
      el = next;
    }
    if (registered[name]) {
      el.style.display = "contents";
      return updateComponent(el, name, a, ctx);
    }
    bind(el, a, ctx, fresh);
    patch(el, item.children || [], ctx);
    if (tag === "scroll-view" && a.scrollIntoView && el.anchor !== a.scrollIntoView) {
      el.anchor = a.scrollIntoView;
      queueMicrotask(() => doc.getElementById(el.anchor)?.scrollIntoView({ block: "nearest" }));
    }
  });
  while (parent.childNodes.length > list.length) parent.lastChild.remove();
}
let rendering = false,
  lastMode,
  lastSheet;
function render() {
  rendering = true;
  try {
    const d = page.data;
    patch(root, [renderWxml(d, {}, {})], page);
    const sheet = d.sheet || d.editingField;
    if (sheet !== lastSheet) {
      const body = doc.querySelector(".sheet .body");
      if (body) body.scrollTop = 0;
      lastSheet = sheet;
    }
    if (lastMode !== d.mode) {
      frame.contentWindow.scrollTo(0, 0);
      lastMode = d.mode;
    }
    doc.body.style.overflow = sheet || d.posterOpen ? "hidden" : "";
    const stage = d.mode === "entry" ? d.tab : d.hand?.ended ? "result" : d.mode;
    for (const b of document.querySelectorAll("[data-go]")) b.setAttribute("aria-pressed", b.dataset.go === stage);
    $("#seats").hidden = !page.room;
    $("#add").hidden = !d.canInvite || d.mode !== "lobby";
    if (page.room) {
      const select = $("#seat");
      const options = d.members.map((p, i) => p.name + (i ? "" : " · 房主"));
      if (select.dataset.list !== JSON.stringify(options)) {
        select.replaceChildren(...options.map((text, i) => new Option(text, i)));
        select.dataset.list = JSON.stringify(options);
      }
      select.value = d.me;
    }
  } finally {
    rendering = false;
  }
}
function mount(options = {}) {
  page?.onUnload();
  root.replaceChildren();
  page = { ...definition, data: structuredClone(definition.data), setData };
  page.onLoad(options);
  page.onShow();
  page.onReady();
  frame.contentWindow.scrollTo(0, 0);
}
function choose(i) {
  const snapshot = demo.choose(i);
  mount();
  page.localPassword = i ? "" : demo.room.password;
  const account = snapshot.members[i];
  page.setData({
    accountName: account.name,
    accountInitial: account.name[0],
    avatarUrl: use("packages/three-card/table/avatars").seatAvatar(account).image,
  });
  page.receive(snapshot);
  page.subscribe();
}
function jump(stage) {
  $("aside").classList.remove("open");
  if (stage === "create" || stage === "join") {
    mount();
    page.switchMode({ currentTarget: { dataset: { mode: stage } } });
    return;
  }
  if (stage === "lobby" && page.data.mode === "lobby") {
    page.dismiss();
    return;
  }
  if (stage === "table" && page.room?.hand && !page.room.hand.reason) {
    page.dismiss();
    return;
  }
  if (stage === "result" && page.data.hand?.ended) {
    page.setData({ sheet: "result" });
    return;
  }
  if (stage === "final" && page.data.rounds.length && page.data.host && !page.data.final) {
    page.open({ currentTarget: { dataset: { sheet: "rate" } } });
    return;
  }
  mount();
  demo.send({ action: "create", ...page.data.draft, name: "小北" });
  demo.addFriend();
  demo.addFriend();
  for (const i of [1, 2]) demo.step(i, { action: "ready", yes: true });
  if (stage !== "lobby") demo.step(0, { action: "start" });
  if (stage === "result" || stage === "final") {
    const g = demo.room.game;
    [
      [12, 25, 38],
      [1, 14, 6],
      [10, 18, 34],
    ].forEach((cards, i) => (g.players[i].cards = cards));
    demo.step(0, { action: "raise", price: 5 });
    for (const i of [1, 2]) demo.step(i, { action: "call" });
    demo.step(0, { action: "propose" });
    for (const i of [1, 2]) demo.step(i, { action: "vote", yes: true, poll: g.vote.id });
    if (stage === "final") demo.step(0, { action: "settle", cents: 100 });
  }
  choose(0);
}
$("#auto").onchange = (e) => demo.automatic(e.target.checked);
$("#seat").onchange = (e) => choose(Number(e.target.value));
$("#theme").onchange = (e) => use("utils/theme").setUserThemeChoice(e.target.value);
$("#add").onclick = () => demo.addFriend();
$("#menu").onclick = () => {
  if (matchMedia("(max-width:700px)").matches) $("aside").classList.toggle("open");
  else $("aside").hidden = !$("aside").hidden;
};
$("#close-tools").onclick = () => $("aside").classList.remove("open");
$("#reset").onclick = () => location.reload();
for (const b of document.querySelectorAll("[data-go]")) b.onclick = () => jump(b.dataset.go);
document.addEventListener("visibilitychange", () => document.hidden ? page.onHide() : page.onShow());
resize();
mount();
