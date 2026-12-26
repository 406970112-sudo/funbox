// 权益商城沿用小程序 packages/points 的布局。演示钱包仅在当前页面内生效。
window.themeStore = (() => {
  const groups = ["节日主题", "鬼灭之刃", "互动道具"];
  const coin = () => media("points/coin.png", "shop-coin", "★");
  const lookup = id => items.find(item => item.id === id);
  const visible = item => item && (item.enabled || owned.has(item.id));
  const layer = () => root.querySelector(".shop-layer");
  let root, items = [], draft = false;
  let group, owned, activeId, balance, stack, trialTimer;

  function reset() {
    clearInterval(trialTimer);
    draft = false;
    group = groups[0];
    owned = new Set(["womens-day"]);
    activeId = "";
    balance = 1280;
    stack = [{ view: "权益商城", scroll: 0 }];
    if (root) draw();
  }

  function card(item) {
    const ownedLabel = item.id === activeId ? "使用中" : "已拥有";
    const price = !owned.has(item.id) ? item.price ? coin() + item.price + " 积分" : "免费" : ownedLabel;
    return `<button class="fb-card shop-product" data-store-action="detail" data-store-id="${item.id}">
      <span class="shop-thumb">${cover(item)}</span>
      <span class="shop-name">${item.title}</span>
      <span class="shop-line shop-price ${price === "已拥有" ? "shop-muted" : ""}">${price}</span>
    </button>`;
  }

  function catalog(mine) {
    const list = items.filter(item => mine ? owned.has(item.id) : item.group === group && item.enabled);
    const head = mine
      ? `<div class="shop-line shop-heading">已解锁主题 <span class="shop-muted">${list.length} 款</span></div>`
      : `<div class="fb-card shop-line shop-wallet">
          ${coin()}<span class="shop-balance">${balance}</span><span class="shop-grow shop-muted">可用积分</span>
          <button class="shop-line shop-owned" data-store-action="owned">我的权益<span class="shop-arrow"></span></button>
        </div>
        <div class="shop-tabs" role="tablist" aria-label="商城分类">
          ${groups.map(name => `<button role="tab" aria-selected="${name === group}" data-store-action="group" data-store-group="${name}">${name}</button>`).join("")}
        </div>`;
    return `<div class="shop-content ${mine ? "shop-mine" : ""}">${head}
      ${list.length ? `<div class="shop-grid">${list.map(card).join("")}</div>` :
        `<div class="shop-empty shop-muted">${mine ? "还没有解锁主题" : "暂时没有上架的主题"}</div>`}
    </div>`;
  }

  function detail(item) {
    const has = owned.has(item.id);
    const active = activeId === item.id;
    const remaining = balance - item.price;
    const hint = !item.price ? "免费解锁，不扣积分" : remaining < 0 ? `还差 ${-remaining} 积分` : `兑换后剩余 ${remaining} 积分`;
    const label = draft ? "草稿预览" : active ? "正在使用" : has ? "使用主题" :
      remaining < 0 ? "积分不足" : item.price ? "确认兑换" : "免费领取";
    const note = draft ? "草稿仅供预览，发布后可在商城兑换" :
      !has ? "试用不扣积分，1 分钟后自动恢复原主题" :
      item.enabled ? "可在「交互偏好 → 外观主题」随时切换" : "主题已下架，已解锁的用户仍可使用";
    return `<div class="shop-content">
      <div class="fb-card shop-showcase">
        <button class="shop-picture" data-store-action="zoom" aria-label="查看主题大图">
          ${cover(item, "", true)}<span class="shop-expand">查看大图</span>
        </button>
        <div class="shop-line shop-description">
          <div class="shop-grow">
            <div class="shop-title">${item.title}</div>
            <div class="shop-muted">${item.group === groups[1] ? "鬼灭之刃 · " : ""}${item.caption}</div>
          </div>
          <span class="shop-tag">${active ? "使用中" : has ? "已永久解锁" : "永久有效"}</span>
        </div>
      </div>
      ${has ? "" : `<div class="fb-card shop-unlock">
        <div class="shop-line"><span class="shop-heading shop-grow">解锁方式</span><span class="shop-muted">可用 ${balance} 积分</span></div>
        <div class="shop-line shop-option">${coin()}<span class="shop-grow">积分兑换</span>${item.price ? item.price + " 积分" : "免费"}</div>
        <div class="shop-muted shop-hint">${hint}</div>
      </div>`}
      <div class="shop-line shop-actions">
        ${has ? "" : '<button class="shop-trial" data-store-action="trial">免费试用 1 分钟</button>'}
        <button data-store-action="${has ? "use" : "purchase"}" ${draft || active || (!has && remaining < 0) ? "disabled" : ""}>${label}</button>
      </div>
      <div class="shop-muted shop-note">${note}</div>
    </div>`;
  }

  function draw() {
    clearInterval(trialTimer);
    const { view, id, scroll } = stack.at(-1);
    setNavTitle("store", view);
    root.innerHTML = id ? detail(lookup(id)) : catalog(view === "我的权益");
    root.scrollTop = scroll;
  }

  function push(view, id) {
    stack.at(-1).scroll = root.scrollTop;
    stack.push({ view, id, scroll: 0 });
    draw();
  }

  function back() {
    if (!root) return false;
    const modal = layer();
    if (modal) {
      clearInterval(trialTimer);
      modal.remove();
      root.firstElementChild.inert = false;
      return true;
    }
    if (stack.length === 1) return false;
    stack.pop();
    draw();
    return true;
  }

  function overlay(html, label) {
    const top = root.scrollTop;
    root.firstElementChild.inert = true;
    root.insertAdjacentHTML("beforeend", `<div role="dialog" aria-modal="true" aria-label="${label}" class="shop-layer" style="top:${top}px">${html}</div>`);
    layer().querySelector("button").focus({ preventScroll: true });
  }

  function confirmPurchase(item, success) {
    const title = success ? "已永久解锁" : item.price ? "确认兑换" : "免费领取";
    const cost = item.price ? `使用 ${item.price} 演示积分，剩余 ${balance - item.price} 积分。` : "不扣积分。";
    const body = success ? `已加入我的权益，立即使用「${item.title}」？` : `${cost}永久解锁「${item.title}」。`;
    overlay(`<div class="shop-dialog">
      <strong>${title}</strong><p>${body}</p>
      <div><button data-store-action="back">${success ? "稍后再说" : "取消"}</button>
      <button data-store-action="${success ? "use" : "redeem"}">${success ? "立即使用" : title}</button></div>
    </div>`, title);
  }

  function enlarge(item, trial) {
    overlay(`<button class="shop-zoom" data-store-action="back" aria-label="关闭预览">
      ${cover(item, "", true)}
      <span class="shop-zoom-hint">双指或滚轮缩放 · 轻触关闭</span>
    </button>`, item.title);
    const zoom = layer().querySelector(".shop-zoom");
    const picture = zoom.querySelector(".cover");
    let scale = 1, distance = 0;
    function resize(ratio) {
      scale = Math.min(5, Math.max(1, scale * ratio));
      picture.style.transform = `scale(${scale})`;
    }
    zoom.onwheel = event => {
      event.preventDefault();
      resize(Math.exp(-event.deltaY * 0.003));
    };
    zoom.ontouchmove = ({ touches }) => {
      if (touches.length !== 2) return;
      const dist = Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
      if (distance) resize(dist / distance);
      distance = dist;
    };
    zoom.ontouchend = () => { distance = 0; };
    if (trial) {
      const end = Date.now() + 60000;
      function tick() {
        const remaining = Math.ceil((end - Date.now()) / 1000);
        if (remaining > 0) {
          zoom.querySelector(".shop-zoom-hint").textContent = `试用中 · 剩余 ${remaining} 秒 · 轻触结束`;
        } else {
          back();
          showToast("store", "试用结束，已恢复原主题");
        }
      }
      tick();
      trialTimer = setInterval(tick, 1000);
    }
  }

  function click(event) {
    const button = event.target.closest("[data-store-action]");
    if (!button || button.disabled) return;
    const { storeAction: action, storeGroup, storeId } = button.dataset;
    const item = lookup(storeId || stack.at(-1).id);
    if (action === "back") return back();
    if (action === "owned") return push("我的权益");
    if (action === "group") {
      if (storeGroup === groups[2]) return showToast("store", "本次仅预览主题，互动道具保持原样");
      group = storeGroup;
      stack[0].scroll = 0;
      draw();
      return;
    }
    if (!visible(item)) return;
    if (action === "detail") return push("主题详情", item.id);
    if (action === "zoom" || action === "trial") return enlarge(item, action === "trial");
    if (draft) return;
    if (action === "use" && owned.has(item.id)) {
      activeId = item.id;
      draw();
      showToast("store", "主题已使用");
      return;
    }
    if (owned.has(item.id) || balance < item.price || !item.enabled) return;
    if (action === "purchase") return confirmPurchase(item, false);
    if (action === "redeem") {
      balance -= item.price;
      owned.add(item.id);
      draw();
      confirmPurchase(item, true);
    }
  }

  function render(element, data, options = {}) {
    if (element !== root) {
      root?.removeEventListener("click", click);
      root = element;
      root.addEventListener("click", click);
    }
    items = data;
    const target = lookup(options.focusId);
    const current = stack.at(-1);
    if (target || draft !== !!options.draft || (current.id && !visible(lookup(current.id)))) {
      stack = [{ view: "权益商城", scroll: 0 }];
    } else {
      current.scroll = root.scrollTop;
    }
    draft = !!options.draft;
    if (target) group = target.group;
    draw();
    if (!target) return;
    if (!target.enabled) return showToast("store", `「${target.title}」已下架，商城不再展示`);
    const tile = root.querySelector(`[data-store-id="${target.id}"]`);
    function locate() {
      if (!tile?.isConnected) return;
      const rect = tile.getBoundingClientRect();
      const page = root.getBoundingClientRect();
      if (rect.bottom > page.bottom - 24) root.scrollTop += rect.top - page.top - (page.height - rect.height) / 2;
      tile.classList.add("shop-highlight");
    }
    // 单屏模式下，切换到商城之前手机容器可能仍处在 hidden 状态。
    if (root.clientHeight) locate();
    else requestAnimationFrame(locate);
  }

  reset();
  return { render, back, reset };
})();
