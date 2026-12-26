// 交互稿只发起静态资源请求。保留首字占位，断网时也可以完成管理流程。
function media(key, className, fallback) {
  return `<span class="media ${className}" aria-hidden="true">
    <span class="media-fallback">${fallback}</span><img alt="" draggable="false" src="${mediaUrls[key]}">
  </span>`;
}

function cover(item, className = "", hd = false) {
  const role = item.group === "鬼灭之刃";
  const file = (role && hd ? "role-covers/" : "theme-covers/") + item.id + ".jpg";
  return media(file, `cover cover-${item.id} ${role ? "role-cover" : "festival-cover"} ${className}`, item.title[0]);
}

document.addEventListener("load", ({ target }) => {
  if (target.matches?.(".media img")) target.parentElement.classList.add("ready");
}, true);
document.addEventListener("error", ({ target }) => {
  if (!target.matches?.(".media img")) return;
  if (target.src.includes("/role-covers/")) {
    const id = target.src.split("/").pop().split(".")[0];
    target.src = mediaUrls["theme-covers/" + id + ".jpg"];
  } else target.parentElement.classList.add("failed");
}, true);

function retryMedia() {
  for (const image of document.querySelectorAll(".failed img")) {
    image.parentElement.classList.remove("failed");
    image.src = image.src;
  }
}
window.addEventListener("online", retryMedia);

const pages = { bench:"管理工作台", admin:"主题管理", store:"权益商城" };
const panel = key => document.getElementById(key);
const phone = key => panel(key).closest(".device");
const narrow = matchMedia("(max-width:1023px)");
const initials = new URLSearchParams(location.search);
let current = Object.hasOwn(pages, initials.get("page")) ? initials.get("page") : "admin";
let single = initials.has("single");

panel("logo").innerHTML = media("brand/funbox-logo.png", "brand", "盒");
for (const [key, title] of Object.entries(pages)) {
  const node = panel("phone").content.firstElementChild.cloneNode(true);
  node.dataset.key = key;
  node.setAttribute("aria-label", title);
  node.querySelector(".page").id = key;
  node.querySelector("nav h2").textContent = title;
  panel("devices").append(node);
}
function setNavTitle(key, title) {
  phone(key).querySelector("h2").textContent = title;
}

function layout() {
  for (const key in pages) phone(key).hidden = (single || narrow.matches) && key !== current;
  document.querySelector('[data-action="single"]').setAttribute("aria-pressed", String(single));
  document.querySelector('[data-action="multi"]').setAttribute("aria-pressed", String(!single));
}
layout();
narrow.addEventListener("change", layout);
function visit(key) {
  current = key;
  layout();
  if (single || narrow.matches) return;
  const node = phone(key);
  node.classList.remove("locate");
  void node.offsetWidth;
  node.classList.add("locate");
}

function showToast(key, text) {
  const toast = phone(key).querySelector(".toast");
  clearTimeout(toast.timer);
  toast.hidden = false;
  toast.textContent = text;
  toast.timer = setTimeout(() => {toast.hidden = true}, 2050);
}

function button(action, label, type = "", value = "", disabled = false) {
  return `<button data-action="${action}" class="${type}" data-value="${value}" ${disabled ? "disabled" : ""}>${label}</button>`;
}

let activeSheet;
function closeSheet() {
  if (!activeSheet) return;
  const { key, focus } = activeSheet;
  const node = phone(key);
  node.querySelector(".mask").hidden = true;
  node.querySelector(".sheet").replaceChildren();
  for (const child of node.children) child.inert = false;
  for (const id in pages) phone(id).inert = false;
  document.querySelector(".reset").disabled = false;
  activeSheet = null;
  focus?.focus({ preventScroll:true });
}

function sheet(key, title, body, footer = "", name = "") {
  closeSheet();
  current = key;
  activeSheet = { key, focus:document.activeElement, name };
  const node = phone(key);
  const dialog = node.querySelector(".sheet");
  for (const id in pages) phone(id).inert = id !== key;
  document.querySelector(".reset").disabled = true;
  node.querySelector(".toast").hidden = true;
  node.querySelector(".mask").hidden = false;
  for (const child of node.children) child.inert = !child.matches(".mask, .toast");
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<div class="sheet-head"><h3>${title}</h3>
    <button data-action="close" class="close" aria-label="关闭">×</button></div>
    <div class="sheet-body">${body}</div>${footer ? '<div class="sheet-buttons">' + footer + '</div>' : ''}`;
  dialog.focus({ preventScroll:true });
  return dialog;
}

function explain(key, title, body) {
  sheet(key, title, `<p class="description-text">${body}</p>`,
    button("close","知道了","secondary") + button("open-admin","进入主题管理","primary"));
}

function menu(key) {
  const options = Object.entries(pages).map(([id, title]) =>
    button("visit", title + '<i class="chev right"></i>', "choice", id)).join("");
  const retry = document.querySelector(".media.failed") ? button("retry", "重新加载图片", "choice") : "";
  sheet(key,"你的功能盒", `<div class="info">主题管理交互稿 · 数据仅在本页模拟</div>${options}${retry}`,
    button("reset","重置演示","secondary") + button("close","继续体验","primary"));
}

function back(key) {
  if (activeSheet) return closeSheet();
  if (key === "admin" && themeAdmin.back()) return;
  if (key === "store" && themeStore.back()) return;
  if (key === "store") {
    themeAdmin.endPreview();
    visit("admin");
  } else if (key === "admin") visit("bench");
  else menu("bench");
}
document.addEventListener("keydown", event => {
  if (event.key === "Escape") back(current);
});
// 先记录交互发生在哪一屏，避免详情切换 DOM 后丢失目标。
document.addEventListener("click", event => {
  const device = event.target.closest(".device");
  if (device) current = device.dataset.key;
}, true);

document.addEventListener("click", event => {
  const device = event.target.closest(".device");
  const key = device?.dataset.key || current;
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action, value } = target.dataset;
  switch (action) {
    case "multi": single = false; layout(); break;
    case "single": single = true; visit(activeSheet?.key || current); break;
    case "menu": menu(key); break;
    case "visit": closeSheet(); visit(value); break;
    case "back": back(key); break;
    case "home": closeSheet(); visit("bench"); break;
    case "close": closeSheet(); break;
    case "retry": retryMedia(); closeSheet(); break;
    case "open-admin": closeSheet(); visit("admin"); break;
    case "outside": showToast(key, `交互稿暂未开放「${value}」`); break;
    case "identity": explain(key, "负责人", "演示账号 · FB-1024<br>可管理商城主题、调整积分价格和发布变更。"); break;
    case "xpay": explain(key, "微信虚拟支付", "收款状态为待验证。开通后，符合条件的节日主题可按 ¥0.10 购买。本次仅演示积分定价。"); break;
    case "appearance": explain(key, "主题外观", "当前默认主题为「默认晴日」，供首次使用和选择「跟随系统」的用户使用。商城上下架不会改变全局默认主题。"); break;
    case "reset":
      sheet(key, "重置演示？", '<p class="description-text">将恢复初始价格、上架状态和示例账户，清空这次的修改及发布记录。</p>',
        button("close","取消","secondary") + button("reset-all","确认重置","primary"));
      break;
    case "reset-all":
      closeSheet();
      themeStore.reset();
      themeAdmin.reset();
      visit("admin");
      showToast("admin", "已恢复初始数据");
      break;
    default: themeAdmin.act(action, value, target);
  }
});
