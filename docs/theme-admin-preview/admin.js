// 模拟发布的版本和编辑草稿使用独立快照，不接入小程序管理、支付或账号接口。
window.themeAdmin = (() => {
  const root = panel("admin");
  const offline = new Set(["womens-day", "mothers-day", "halloween", "role-nakime", "role-kaigaku"]);
  const initial = themeCatalog.map(item => ({...item, enabled:!offline.has(item.id)}));
  const groups = [...new Set(initial.map(item => item.group))];
  const statuses = ["全部", "已上架", "已下架", "已修改"];
  const fees = ["不限积分", "免费", "积分兑换"];
  const selected = new Set();
  const filters = { search:"", group:"", status:0, fee:0 };
  const byId = (items, id) => items.find(item => item.id === id);
  const onSale = items => items.filter(item => item.enabled).length;
  const cost = value => value ? value + " 积分" : "免费";
  const state = item => item.enabled ? "上架" : "下架";
  const tick = selected => `<i class="check${selected ? ' checked' : ''}"></i>`;
  const chevron = '<i class="chev"></i>';
  const primary = (action, text, disabled) => button(action, text, "primary", "", disabled);
  const cancel = button("close", "取消", "secondary");
  let published, draft, history, preview, grid, batch, rows, changes, last, publishedFocus, undo, undoTimer;
  let editor, sorting;

  root.innerHTML = `<div class="search-line">
    <div class="search-box fb-card"><i class="magnify"></i>
      <input id="search" placeholder="搜索主题名称或节日" aria-label="搜索主题名称或节日" enterkeyhint="search" autocomplete="off">
      <button class="clear" data-action="clear" aria-label="清空搜索" hidden>×</button>
    </div>
    <button data-action="fee" class="fb-card filter"><i class="funnel"></i><span>筛选</span></button>
    <button data-action="history" class="fb-card history" title="发布记录" aria-label="发布记录"><i></i></button>
  </div>
  <div class="tabs" role="tablist" aria-label="上架状态"></div>
  <div class="toolbar"></div>
  <div class="directory" aria-label="主题列表" tabindex="0"></div>
  <div class="undo-bar" hidden></div>
  <div class="actions"></div>`;

  const find = selector => root.querySelector(selector);
  const directory = find(".directory");
  const search = find("#search");
  search.addEventListener("input", () => {filters.search = search.value.trim().toLowerCase(); draw(true)});
  search.addEventListener("keydown", event => {if (event.key === "Enter") search.blur()});

  function resetFilters() {
    search.value = filters.search = filters.group = "";
    filters.status = filters.fee = 0;
  }
  function reset() {
    resetFilters();
    clearUndo();
    history = [{ items:initial, entries:[], date:"初始配置" }];
    batch = preview = grid = false;
    draft = published = initial;
    last = publishedFocus = "";
    selected.clear();
    syncPublished();
    draw(true);
  }

  function syncPublished(focusId) {
    renderBench(panel("bench"), onSale(published), published.length);
    preview = false;
    updateStore(focusId);
  }
  function updateStore(focusId) {
    phone("store").querySelector(".draft-banner").hidden = !preview;
    themeStore.render(panel("store"), preview ? draft : published, {draft:preview, focusId});
  }
  function endPreview() {
    if (preview) {preview = false; updateStore()}
  }
  function showPreview() {
    visit("store");
    preview = changes.length > 0;
    const target = byId(draft, last) || changes[0]?.item || byId(rows, publishedFocus) || rows[0] || draft[0];
    updateStore(target.id);
  }

  // 上架、价格以单款为单位复核。顺序按商城分组整体撤销，避免产生重复位置。
  function differences(before, after) {
    const entries = [];
    for (const item of after) {
      const old = byId(before, item.id);
      const lines = [];
      if (item.enabled !== old.enabled) lines.push([state(old), state(item)]);
      if (item.price !== old.price) lines.push([cost(old.price), cost(item.price)]);
      if (lines.length) entries.push({ item, lines });
    }
    for (const group of groups) {
      const groupItems = data => data.filter(item => item.group === group);
      const old = groupItems(before);
      const next = groupItems(after);
      const moved = next.filter((item, index) => item.id !== old[index].id);
      if (moved.length) {
        const lines = moved.map(item => [item.title + " · 第 " + (old.findIndex(x => x.id === item.id) + 1) + " 位",
          "第 " + (next.indexOf(item) + 1) + " 位"]);
        entries.push({group, lines, moved});
      }
    }
    return entries;
  }

  function switchButton(action, item) {
    return `<button class="switch" role="switch" aria-checked="${item.enabled}" data-action="${action}"
      data-value="${item.id}" aria-label="${item.title}上架"><i></i></button>`;
  }

  function renderItem(item, changed) {
    const { title, caption, id, price } = item;
    const original = byId(published, id);
    const picked = selected.has(id);
    const marking = (changed ? " marked" : "") + (batch && picked ? " picked" : "");
    const art = cover(item, "thumb");
    const identity = `${art}<span class="title-block"><strong>${title}</strong><small>${caption}</small></span>`;
    const check = batch ? tick(picked) : "";
    const checkAttr = batch ? `role="checkbox" aria-checked="${picked}"` : "";
    if (grid) {
      return `<button class="tile${marking}" data-action="item" data-value="${id}" ${checkAttr}>
        ${identity}${check}<span class="grid-price">${cost(price)}${item.enabled ? "" : " · 已下架"}</span></button>`;
    }
    if (batch) {
      return `<button class="list-row${marking}" data-action="item" data-value="${id}" ${checkAttr}>
        <span class="identity">${check}${identity}</span>
        <span>${price || "免费"}</span><span class="${item.enabled ? 'blue' : 'muted'}">${state(item)}</span></button>`;
    }
    return `<div class="list-row${marking}">
      ${button("item", identity, "identity", id)}
      <button class="price-cell" data-action="price" data-value="${id}" aria-label="${title}价格，${cost(price)}">
        <span class="value${price === original.price ? '' : ' dirty'}">${price || "免费"}</span></button>
      ${switchButton("toggle", item)}</div>`;
  }

  function draw(top = false) {
    changes = differences(published, draft);
    const dirty = new Set(changes.flatMap(entry => entry.item ? [entry.item.id] : entry.moved.map(item => item.id)));
    const scoped = draft.filter(item => (!filters.group || item.group === filters.group)
      && (!filters.fee || (filters.fee === 1 ? item.price === 0 : item.price > 0))
      && [item.title, item.caption, item.group, item.id].some(text => text.includes(filters.search)));
    const tabs = [scoped, scoped.filter(item => item.enabled), scoped.filter(item => !item.enabled),
      scoped.filter(item => dirty.has(item.id))];
    rows = tabs[filters.status];
    find(".clear").hidden = !search.value;
    find(".filter").classList.toggle("blue", !!filters.fee);
    find(".filter span").textContent = filters.fee ? fees[filters.fee] : "筛选";
    find(".tabs").innerHTML = tabs.map((items, index) => `<button role="tab" data-action="status" data-value="${index}"
      aria-selected="${index === filters.status}">${statuses[index]} <span>${items.length}</span></button>`).join("");
    const all = rows.length && rows.every(item => selected.has(item.id));
    const commands = batch
      ? button("all", (all ? "取消全选" : "全选") + " (" + rows.length + ")", "blue", "", !rows.length) + button("cancel-batch", "取消", "blue")
      : button("grid", grid ? '<i class="list-icon"></i>列表' : '<i class="grid-icon"></i>宫格')
        + button("sort", '<span class="sort-icon">⇅</span>排序')
        + button("batch", '<i class="pen"></i>批量编辑', "batch");
    find(".toolbar").innerHTML = button("group", (filters.group || "全部分组") + chevron, "group-trigger")
      + `<div class="commands">${commands}</div>`;
    const heading = `<div class="list-row thead"><span>主题 (${rows.length})</span><span>价格 (积分)</span><span>${batch ? "状态" : "上架"}</span></div>`;
    const empty = filters.status === 3 && !dirty.size ? "还没有修改过的主题" : "没有符合条件的主题";
    directory.innerHTML = rows.length
      ? `<div class="${grid ? 'tiles' : 'fb-card table'}">${grid ? '' : heading}
        ${rows.map(item => renderItem(item, dirty.has(item.id))).join("")}</div>
        <div class="note">${batch ? "跨分组保留选择" : "填 0 表示免费 · 版本 #" + history.length}</div>`
      : `<div class="empty fb-card">${empty}${button("clear-all", "查看全部主题", "blue")}</div>`;
    if (top) directory.scrollTop = 0;
    setNavTitle("admin", batch ? "批量编辑" : "主题管理");
    find(".actions").innerHTML = batch
      ? button("selected", `已选 <b>${selected.size}</b> 款` + chevron, "selected-count", "", !selected.size)
        + primary("batch-set", "批量设置", !selected.size)
      : button("preview", "商城预览", "secondary")
        + primary("review", "保存并发布" + (changes.length ? `（${changes.length}）` : ""), !changes.length);
  }

  function clearUndo() {
    clearTimeout(undoTimer);
    undo = null;
    find(".undo-bar").hidden = true;
  }

  function apply(next, message, focusId) {
    clearUndo();
    if (message) {
      undo = { draft, last };
      find(".undo-bar").hidden = false;
      find(".undo-bar").innerHTML = `<span>${message}</span>` + button("undo","撤销");
      undoTimer = setTimeout(clearUndo, 4500);
    }
    draft = next;
    draw();
    const affected = changes.flatMap(entry => entry.item ? [entry.item] : entry.moved);
    last = (byId(affected, focusId) || affected.find(item => item.enabled) || affected[0])?.id;
    if (preview) {
      if (!changes.length) endPreview();
      else updateStore(last);
    }
  }

  function picker(title, options, current, action) {
    sheet("admin", title, options.map((option, index) =>
      button(action, option + (current === index ? '<i class="tick"></i>' : ""),
        "choice" + (current === index ? " blue" : ""), index)).join(""));
  }
  function pickedList() {
    const list = draft.filter(item => selected.has(item.id));
    if (!list.length) return closeSheet();
    sheet("admin", `已选 ${list.length} 款主题`, list.map(item =>
      button("remove", cover(item, "mini") + `<span>${item.title}</span><small>${cost(item.price)}</small>×`, "choice", item.id)).join(""),
      button("clear-selected","清空选择","secondary") + primary("batch-set","批量设置"));
  }

  function openEditor(id, focus) {
    const item = byId(draft, id);
    const count = selected.size;
    editor = { item, enabled:item?.enabled, value:item ? String(item.price) : "" };
    const intro = item
      ? `<div class="edit-head">${cover(item, "detail-cover")}<span>${item.title}<small>${item.group} · ${item.caption}</small></span></div>`
      : `<div class="info">${groups.map(g => [g, draft.filter(i => i.group === g && selected.has(i.id)).length])
          .filter(([, n]) => n).map(([group, n]) => group + " " + n + " 款").join("　")} </div>`;
    const controls = item ? switchButton("editor-switch", item) :
      `<div class="segments">${["不修改","上架","下架"].map((s, i) => button("editor-state", s, "", i)).join("")}</div>`;
    const dialog = sheet("admin", item ? "编辑主题" : `批量设置 ${count} 款主题`, `${intro}
      <div class="choice"><span>上架状态</span>${controls}</div>
      <label class="choice edit-price"><span>兑换价格<small>永久解锁，填 0 免费</small></span>
        <span class="number-box"><input aria-label="兑换价格" id="amount" inputmode="numeric" autocomplete="off"
          placeholder="不修改" value="${editor.value}">积分</span></label>
      <div class="presets">${[0,10,20,30,50,100].map(value => button("preset", value || "免费", "", value)).join("")}</div>
      <div class="advice" aria-live="polite"></div>`,
      cancel + primary("apply", item ? "完成" : "应用到所选主题"), "editor");
    const input = dialog.querySelector("#amount");
    input.oninput = () => {editor.value = input.value.trim(); validateEditor()};
    input.onkeydown = event => {if (event.key === "Enter") dialog.querySelector(".primary").click()};
    validateEditor();
    if (focus) {input.focus(); input.select()}
  }

  function validateEditor() {
    const dialog = phone("admin").querySelector(".sheet");
    const { item, value, enabled } = editor;
    const keep = !item && value === "";
    const invalid = !keep && (!/^\d+$/.test(value) || Number(value) > 100000);
    const affected = draft.filter(row => (item ? item.id === row.id : selected.has(row.id))
      && ((!keep && Number(value) !== row.price) || (enabled !== undefined && enabled !== row.enabled)));
    for (const preset of dialog.querySelectorAll(".presets button")) {
      preset.setAttribute("aria-pressed", String(value !== "" && Number(value) === Number(preset.dataset.value)));
    }
    for (const segment of dialog.querySelectorAll(".segments button")) {
      segment.setAttribute("aria-pressed", String([undefined,true,false][segment.dataset.value] === enabled));
    }
    dialog.querySelector(".switch")?.setAttribute("aria-checked", String(enabled));
    const tip = dialog.querySelector(".advice");
    tip.classList.toggle("invalid", invalid);
    dialog.querySelector("#amount").setAttribute("aria-invalid", String(invalid));
    tip.textContent = invalid ? "请输入 0 至 100000 之间的整数" :
      enabled === false ? "下架后商城不再展示，已解锁的用户仍可使用。" :
      value !== "" && !Number(value) ? "发布后可免费领取，不扣积分。" :
      item ? "发布后新价格生效，已解锁的用户无需再次兑换。" : "价格留空时保留原价。仅更新所选主题。";
    dialog.querySelector(".primary").disabled = invalid || !affected.length;
  }

  function applyEditor() {
    const { item, value, enabled } = editor;
    const ids = item ? new Set([item.id]) : new Set(selected);
    const next = draft.map(row => ids.has(row.id) ? {...row, enabled:enabled ?? row.enabled, price:value === "" ? row.price : Number(value)} : row);
    const updated = next.filter((row, i) => row.enabled !== draft[i].enabled || row.price !== draft[i].price);
    closeSheet();
    batch = false;
    selected.clear();
    apply(next, item ? "已修改「" + item.title + "」" : "已修改 " + updated.length + " 款主题", (updated.find(row => row.enabled) || updated[0])?.id);
  }

  function showSorting(group = filters.group || rows[0]?.group || groups[0]) {
    sorting = { group, list:[...draft] };
    const tabs = groups.map(group => button("sort-group", group, "", group)).join("");
    sheet("admin", "商城排序", `<div class="segments sort-groups">${tabs}</div><div id="sort-rows"></div>`,
      cancel + primary("finish-sort", "完成排序"), "sort");
    sortRows();
  }
  function sortRows() {
    for (const tab of document.querySelectorAll(".sort-groups button")) {
      tab.setAttribute("aria-pressed", String(tab.dataset.value === sorting.group));
    }
    const list = sorting.list.filter(item => item.group === sorting.group);
    const index = id => draft.findIndex(item => item.id === id);
    panel("sort-rows").innerHTML = list.map((item, i) => `<div class="sort-row" data-id="${item.id}">
      <small>${i + 1}</small>${cover(item, "mini")}<span>${item.title}</span>
      ${button("move-top", "置顶", "blue", item.id, !i)}
      <button data-action="move-up" data-value="${item.id}" aria-label="上移${item.title}" ${i ? "" : "disabled"}><i class="chev up"></i></button>
      <button data-action="move-down" data-value="${item.id}" aria-label="下移${item.title}" ${i === list.length - 1 ? "disabled" : ""}>${chevron}</button></div>`).join("");
    phone("admin").querySelector(".sheet-buttons .primary").disabled = sorting.list.every((item,i) => index(item.id) === i);
  }
  function move(action, id) {
    const { group, list } = sorting;
    const from = list.findIndex(item => item.id === id);
    const to = action === "move-top" ? list.findIndex(item => item.group === group) : from + (action === "move-up" ? -1 : 1);
    if (list[to]?.group !== group) return;
    list.splice(to, 0, list.splice(from,1)[0]);
    sortRows();
    document.querySelector(`#sort-rows [data-id="${id}"]`).scrollIntoView({ block:"nearest" });
  }

  function changeRows(entries, review = false) {
    return entries.map(({item, group, lines}, index) => `<div class="diff-row">
      ${item ? cover(item, "mini") : ""}
      <div><b>${item?.title || group + "排序"}</b>
        ${lines.map(([from, to]) => `<small>${from} → <strong>${to}</strong></small>`).join("")}
      </div>${review ? button("revert", "撤销", "blue", index) : ""}</div>`).join("");
  }
  function review() {
    clearUndo();
    if (!changes.length) return closeSheet();
    sheet("admin", `确认发布 ${changes.length} 项变更`,
      `<div class="info">已上架 ${onSale(published)} 款 → ${onSale(draft)} 款</div>
        ${changeRows(changes,true)}
        <p class="advice">发布后商城立即更新。下架或调价不影响已解锁的主题。</p>`,
      button("discard","放弃修改","secondary") + primary("publish","确认发布"), "review");
  }
  function revert(index) {
    const { item, group } = changes[index];
    let next;
    if (item) {
      next = draft.map(row => row.id === item.id ? byId(published, item.id) : row);
    } else {
      next = draft.map((row, i) => row.group === group ? byId(draft, published[i].id) : row);
    }
    apply(next);
    review();
  }
  function publish() {
    if (!changes.length) return;
    closeSheet();
    history.push({items:draft, entries:changes, date:new Date().toLocaleString("zh-CN", { hour12:false })});
    published = draft;
    publishedFocus = last || changes[0].item?.id;
    if (filters.status === 3) filters.status = 0;
    last = "";
    draw();
    syncPublished(publishedFocus);
    showToast("admin", "发布成功 · 商城已更新");
  }
  function showHistory() {
    const versions = history.map(({ items, entries, date }, i) =>
      `<div class="version">
        <div><strong>版本 #${i + 1}${i === history.length - 1 ? " · 当前" : ""}</strong>
          ${i === history.length - 1 ? "" : button("restore", "恢复为草稿", "blue", i)}</div>
        <small>${date}　${onSale(items)}/${items.length} 已上架</small>
        ${changeRows(entries)}
      </div>`).reverse();
    sheet("admin", "发布记录", versions.join(""));
  }
  function restore(index) {
    const update = history[index].items;
    closeSheet();
    resetFilters();
    batch = false;
    selected.clear();
    apply(update, "已恢复版本 #" + (index + 1) + " 为草稿");
    directory.scrollTop = 0;
  }
  function back() {
    if (batch) {
      act("cancel-batch");
      return true;
    }
    return false;
  }
  function act(action, value) {
    const item = byId(draft, value);
    switch (action) {
      case "clear": search.value = filters.search = ""; draw(true); search.focus(); break;
      case "clear-all": resetFilters(); draw(true); break;
      case "group": return picker("选择分组", ["全部分组", ...groups], groups.indexOf(filters.group) + 1, "set-group");
      case "fee": return picker("筛选积分条件", fees, filters.fee, "set-fee");
      case "set-group": filters.group = groups[Number(value)-1] || ""; closeSheet(); draw(true); break;
      case "set-fee": filters.fee = Number(value); closeSheet(); draw(true); break;
      case "status": filters.status = Number(value); draw(true); break;
      case "grid": grid = !grid; draw(true); break;
      case "price": return openEditor(value,true);
      case "item":
        if (!batch) return openEditor(value);
        if (selected.has(value)) selected.delete(value);
        else selected.add(value);
        draw();
        break;
      case "toggle":
        return apply(draft.map(row => row === item ? {...row, enabled:!item.enabled} : row),
          `${item.title} · 待${item.enabled ? "下架" : "上架"}`, item.id);
      case "undo": {
        const previous = undo;
        if (previous) apply(previous.draft, "", previous.last);
        break;
      }
      case "batch": case "cancel-batch":
        clearUndo(); batch = action === "batch"; selected.clear(); draw(); break;
      case "all": {
        const all = rows.every(row => selected.has(row.id));
        for (const row of rows) all ? selected.delete(row.id) : selected.add(row.id);
        draw();
        break;
      }
      case "selected": return pickedList();
      case "remove": selected.delete(value); draw(); return pickedList();
      case "clear-selected": selected.clear(); closeSheet(); draw(); break;
      case "batch-set": return openEditor();
      case "preset": panel("amount").value = editor.value = value; return validateEditor();
      case "editor-switch": editor.enabled = !editor.enabled; return validateEditor();
      case "editor-state": editor.enabled = [undefined,true,false][value]; return validateEditor();
      case "apply": return applyEditor();
      case "sort": return showSorting();
      case "sort-group": sorting.group = value; sortRows(); break;
      case "move-top": case "move-up": case "move-down": return move(action, value);
      case "finish-sort": {
        closeSheet();
        const target = sorting.list.find((row, index) => row !== draft[index]);
        apply(sorting.list, "已调整商城排序", target?.id);
        break;
      }
      case "preview": return showPreview();
      case "end-preview": endPreview(); visit("admin"); break;
      case "review": return review();
      case "revert": return revert(Number(value));
      case "discard":
        return sheet("admin", "放弃全部修改？", '<div class="advice">商城将保留当前已发布的配置。</div>',
          button("review","继续核对","secondary") + primary("discard-now","放弃修改"));
      case "discard-now":
        closeSheet();
        if (filters.status === 3) filters.status = 0;
        apply(published);
        showToast("admin", "已放弃修改");
        break;
      case "publish": return publish();
      case "history": return showHistory();
      case "restore":
        if (!changes.length) return restore(Number(value));
        return sheet("admin", "替换当前草稿？", `<div class="advice">将用版本 #${Number(value)+1} 覆盖未发布的修改，发布后才对用户生效。</div>`,
          button("history", "取消", "secondary") + button("restore-now", "替换草稿", "primary", value));
      case "restore-now": return restore(Number(value));
    }
  }

  reset();
  return { act, back, reset, endPreview };
})();
