// fb-prop-stage 的牌局模式。示例账号已解锁全部道具，按后台初始单次价格计费。
// 前 8 项用 props-icons，后 41 项依照 prop-catalog 的图集顺序，最后 4 项是免费贴纸。
(() => {
  const items = [
    ["tomato","砸番茄","搞怪",1], ["cappuccino","倒卡布奇诺","友好",2], ["rose","献玫瑰","友好",1],
    ["egg","扔鸡蛋","搞怪",1], ["splash","泼冷水","搞怪",2], ["bomb","小炸弹","搞怪",3],
    ["cheers","干杯碰杯","友好",1], ["chicken","抓小鸡","搞怪",2],
    ["slipper","飞拖鞋","搞怪",1], ["pan","平底锅","搞怪",2], ["glove","弹簧拳套","搞怪",2],
    ["award","影帝奖杯","牌桌",2], ["tissue","递纸巾","牌桌",1], ["abacus","送算盘","牌桌",1],
    ["storm","雷劈","搞怪",3], ["koi","送锦鲤","友好",2], ["shield","盾牌","搞怪",1],
    ["crown","戴皇冠","友好",3], ["umbrella","雨伞","搞怪",1], ["ice","冰封","搞怪",2],
    ["poop","臭便便","搞怪",1], ["sock","臭袜子","搞怪",1], ["swat","苍蝇拍","搞怪",1],
    ["crackers","放鞭炮","搞怪",2], ["fish","咸鱼拍脸","搞怪",2], ["turtle","送乌龟","牌桌",1],
    ["alarm","闹钟","牌桌",1], ["cage","送鸡笼","牌桌",1], ["ox","你真牛","牌桌",1],
    ["mirror","照妖镜","牌桌",2], ["luck","吸欧气","牌桌",2], ["ace","赌神降临","牌桌",3],
    ["milk","喝口奶","牌桌",1], ["lemon","柠檬精","牌桌",1], ["clap","鼓掌","友好",0],
    ["fireworks","放烟花","友好",2], ["fortune","送福气","友好",1], ["boba","请喝奶茶","友好",1],
    ["leg","加鸡腿","友好",1], ["handshake","握个手","友好",0], ["hug","抱抱","友好",1],
    ["bow","甘拜下风","友好",0], ["fan","诸葛扇","棋局",1], ["seal","妙手盖章","棋局",1],
    ["scroll","下战书","棋局",1], ["salute","抱拳","棋局",0], ["candle","点蜡烛","棋局",1],
    ["horse","送木马","棋局",1], ["gongfu","功夫茶","棋局",1],
    ["catch","抓鸡","搞怪",0], ["tea","递茶","友好",0], ["hurry","催一下","搞怪",0], ["heart","比心","友好",0]
  ].map(([id, name, tag, cost], i) => ({
    id, name, tag, cost,
    src: i < 8 ? "props-icons" : i < 49 ? "atlas-" + "abcd"[Math.floor((i - 8) / 12)] : "friends",
    rows: i < 8 ? 2 : i < 49 ? 3 : 4,
    cell: i < 8 ? i : i < 49 ? (i - 8) % 12 : [1, 6, 10, 14][i - 49]
  }));
  const quick = ["heart","hurry","slipper","pan","award","egg"].map(id => items.find(p => p.id === id));
  const tabs = ["全部","免费","友好","搞怪","牌桌","棋局"];

  window.mountProps = function ({ doc, root, target, balance, holdem, asset, onSend, onClose, toast }) {
    const win = doc.defaultView;
    const make = (tag, cls, text) => {
      const el = doc.createElement(tag);
      el.className = "pt-" + cls;
      if (text != null) el.textContent = text;
      if (tag === "button") el.type = "button";
      return el;
    };
    const picture = (key, cls) => {
      const img = make("img", cls);
      img.alt = "";
      img.draggable = false;
      img.onerror = () => img.remove();
      img.onload = () => img.previousElementSibling?.remove();
      img.src = asset(key);
      return img;
    };
    function icon(p) {
      const box = make("span", "icon");
      box.setAttribute("aria-hidden", "true");
      const sprite = picture("table-props/" + p.src + ".png", "atlas");
      sprite.style.cssText = `left:${-100 * (p.cell % 4)}%;top:${-100 * Math.floor(p.cell / 4)}%;height:${p.rows * 100}%`;
      box.append(make("span", "fallback", p.name), sprite);
      return box;
    }

    const tray = make("section", "tray");
    const header = make("div", "header");
    const face = make("span", "face");
    face.append(make("span", "initial", Array.from(target.name)[0]));
    if (target.presetKey) face.append(picture(target.presetKey, "photo"));
    const counter = make("span", "counter");
    counter.setAttribute("aria-live", "polite");
    const toggle = make("button", "toggle");
    const close = make("button", "close", "×");
    close.setAttribute("aria-label", "关闭互动");
    header.append(face, make("span", "name", "发给 " + target.name), counter, toggle, close);
    const categories = make("div", "tabs");
    const list = make("div", "list");
    tray.append(header, categories, list);
    root.replaceChildren(tray);
    tray.onclick = e => e.stopPropagation();

    // 依照小程序 measureTray，使用原操作区高度，展开时不遮挡下排对手。
    const height = Math.max(120, doc.querySelector(".dock")?.getBoundingClientRect().height || 124);
    const bottom = Math.max(0, ...Array.from(doc.querySelectorAll(".h-holding, .holding, .turns"),
      el => el.getBoundingClientRect().bottom));
    const full = Math.max(height, Math.min(win.innerHeight * .49, win.innerHeight - bottom - 7, 366));
    const headerHeight = full <= 217 ? 37 : Math.min(50, Math.max(41, win.innerHeight * .065));
    const tabHeight = full <= 217 ? 33 : 39;
    const space = full - headerHeight - tabHeight - 3;
    const rows = space >= 216 ? 3 : space >= 101 ? 2 : 1;
    const row = Math.max(49, (space - 2 * (rows - 1) - .5) / rows);
    const size = Math.min(47, Math.max(22, row - (win.innerHeight <= 700 ? 28 : 33)));
    tray.style.cssText = `--dock:${height}px;--full:${full}px;--header:${headerHeight}px;--tabs:${tabHeight}px;--row:${row}px;--icon:${size}px`;

    function fly(p) {
      const seat = id => doc.querySelector(`[data-prop-seat="${id}"]`)?.getBoundingClientRect();
      const from = seat(0) || doc.querySelector(holdem ? ".h-mine" : ".my-hand")?.getBoundingClientRect() || tray.getBoundingClientRect();
      const to = seat(target.id);
      if (!to || !tray.animate || win.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const fx = make("div", "flight");
      fx.append(icon(p));
      root.append(fx);
      const dx = to.left + to.width / 2 - from.left - from.width / 2;
      const dy = to.top + to.height / 2 - from.top - from.height / 2;
      fx.style.left = (from.left + from.width / 2) + "px";
      fx.style.top = (from.top + from.height / 2) + "px";
      const spin = ["egg","tomato","slipper","pan"].includes(p.id) ? 360 : 0;
      const keyframes = Array.from({length: 19}, (_, i) => {
        const t = i / 18;
        return { offset:t * .78, transform:`translate(${dx*t}px,${dy*t - 300*t*(1-t)}px) rotate(${spin*t}deg) scale(${.65 + .5*t})` };
      });
      keyframes.push({ transform:`translate(${dx}px,${dy}px) scale(1.4)`, opacity:0 });
      const animation = fx.animate(keyframes, {duration:spin ? 1280 : 860});
      animation.onfinish = () => fx.remove();
    }

    let expanded = false, category = "全部", receipt = null, idle, sentTimer;
    const dismiss = () => {
      clearTimeout(idle);
      clearTimeout(sentTimer);
      if (!root.contains(tray)) return;
      root.replaceChildren();
      onClose();
    };
    function send(p) {
      clearTimeout(idle);
      if (p.cost > balance) return toast("牌桌积分不足，可以换个免费道具");
      const next = onSend({name:p.name, cost:p.cost, id:p.id});
      if (next === false || !root.contains(tray)) return;
      balance = next;
      receipt = p.id;
      expanded = false;
      render();
      fly(p);
      clearTimeout(sentTimer);
      sentTimer = setTimeout(() => {
        receipt = null;
        counter.classList.remove("pt-success");
        counter.textContent = "桌上余 " + balance + " 积分";
        tray.querySelector(".pt-sent")?.remove();
      }, 1100);
      idle = setTimeout(dismiss, 3000);
    }
    function choice(p) {
      const price = p.cost ? p.cost + " 积分" : "免费";
      const btn = make("button", "pick");
      btn.classList.toggle("pt-free", !p.cost);
      btn.append(icon(p), make("span", "label", p.name), make("span", "cost", price));
      btn.setAttribute("aria-label", p.name + "，" + price);
      btn.dataset.prop = p.id;
      if (receipt === p.id) btn.append(make("span", "sent", "已发送"));
      btn.onclick = () => send(p);
      return btn;
    }
    function render() {
      tray.classList.toggle("pt-expanded", expanded);
      counter.textContent = receipt ? "已发 · 桌上余 " + balance : "桌上余 " + balance + " 积分";
      counter.classList.toggle("pt-success", !!receipt);
      toggle.textContent = expanded ? "收起" : "全部互动";
      categories.replaceChildren();
      if (expanded) {
        tabs.forEach(tab => {
          const button = make("button", "tab", tab);
          button.setAttribute("aria-pressed", tab === category);
          button.onclick = () => { category = tab; render(); };
          categories.append(button);
        });
      }
      const visible = expanded ? items.filter(p => category === "全部" || (category === "免费" ? !p.cost : p.tag === category)) : quick;
      list.replaceChildren(...visible.map(choice));
      list.scrollTop = 0;
    }
    toggle.onclick = () => { clearTimeout(idle); expanded = !expanded; render(); };
    close.onclick = dismiss;
    render();
    return next => {
      if (!root.contains(tray)) return;
      balance = next;
      counter.textContent = "桌上余 " + balance + " 积分";
    };
  };
})();
