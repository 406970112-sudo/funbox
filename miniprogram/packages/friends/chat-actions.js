const { api } = require("../../utils/friends");
const { openCard } = require("../../utils/friend-cards");
const { query, toast, uid, go, confirm, reason } = require("./chat-common");
const { stickerItem, view, activity, merge } = require("./chat-model");

const canForward = m => m?.id && !m.revoked && !["chain", "poll", "recap"].includes(m.kind);
const toggle = (arr, v) => arr.includes(v) ? arr.filter(x => x !== v) : arr.concat(v);
const marked = (rows, ids) => rows.map(item => ({ ...item, selected: ids.includes(item.key) }));
const sameSticker = (a,b) => a.art.id === b.art.id && a.caption === b.caption &&
  a.captionStyle === b.captionStyle && a.captionSize === b.captionSize;

module.exports = {
  message(id) { return this.messages.find(m => m.id === id) || this.searchResults.find(m => m.id === id); },
  tapMessage(e) {
    const id = Number(e.currentTarget.dataset.id);
    const m = this.message(id);
    if (this.data.selecting) return this.pickMessage(id);
    if (!m || m.revoked) return;
    if (["image", "file", "voice"].includes(m.kind)) return this.openMedia(m);
    if (m.kind === "sticker") return this.previewSticker(m);
    if (m.kind === "contact") return go("person", { id: m.contactId });
    if (["poll", "chain"].includes(m.kind)) return this.showActivity(m);
    if (m.kind === "text") return this.menu(e);
    openCard(m);
  },
  menu(e) {
    const { id, key } = e.currentTarget.dataset;
    const m = this.message(Number(id));
    if (!m || m.revoked) {
      const stamp = this.session;
      const local = this.outbox.find(i => i.clientId === key && i.failed);
      if (local) wx.showActionSheet({ itemList: ["重发","删除"], success: r => {
        if (!this.live(stamp)) return;
        if (r.tapIndex === 0) this.submit(local);
        else { this.outbox = this.outbox.filter(i => i !== local); this.renderRows(); }
      } });
      return;
    }
    if (this.data.selecting) return this.pickMessage(m.id);
    const mine = this.data.me.id === m.senderId;
    const focus = view(m, this.context());
    this.setData({ panel: "menu", drawer: "", focus,
      starred: !!focus.art && this.data.saved.some(item => sameSticker(item, focus)),
      forwardable: !!canForward(m), revocable: mine && !this.data.archive && Date.now() - m.createdAt < 120000 });
  },
  async operation(e) {
    const stamp = this.session;
    const { key } = e.currentTarget.dataset;
    const m = this.message(this.data.focus.id);
    if (!m || m.revoked) { this.close(); return toast("消息已失效"); }
    this.close();
    if (key === "copy") return wx.setClipboardData({ data: m.text });
    if (key === "quote") return this.setData({ reply: this.data.focus, voice: false });
    if (key === "forward") return this.startForward([m.id]);
    if (key === "select") return this.select([m.id]);
    if (key === "delete" && !await confirm("删除消息？","仅删除你这边的记录。","删除",true)) return;
    if (!this.live(stamp)) return;
    this.run(async s => {
      await this.action(key, { messageId: m.id, enabled: !m.featured });
      if (!this.live(s)) return;
      this.historyRevision++;
      if (key === "delete") this.messages = this.messages.filter(i => i.id !== m.id);
      if (key === "revoke") {
        if (m.kind === "text") this.originals[m.id] = m.text;
        m.revoked = true;
      }
      if (key === "feature") { m.featured = !m.featured; toast(m.featured ? "已设为群精华" : "已移出群精华"); }
      if (this.data.reply?.id === m.id && key !== "feature") this.unquote();
      this.renderRows();
      this.load();
    });
  },
  async restore(e) {
    const stamp = this.session;
    const { id } = e.currentTarget.dataset, text = this.originals[id];
    if (!text) return;
    if (this.data.draft && !await confirm("保留现有草稿？","将撤回的消息另起一行，追加到草稿。","追加")) return;
    if (!this.live(stamp)) return;
    const draft = this.data.draft ? this.data.draft + "\n" + text : text;
    if (draft.length > 500) return toast("请先缩短草稿，最多 500 字");
    this.saveDraft(draft);
    delete this.originals[id];
    this.renderRows();
  },
  select(ids) { this.setData({ selected: ids, selecting: true, drawer: "" }); this.renderRows(); },
  cancelSelect() { this.setData({ selecting: false, selected: [] }); this.renderRows(); },
  pickMessage(id) {
    if (!canForward(this.message(id))) return toast("此消息无法转发");
    const ids = toggle(this.data.selected, id);
    if (ids.length > 10) return toast("一次最多转发 10 条");
    this.select(ids);
  },
  forwardSelected() { this.startForward(this.data.selected); },
  startForward(ids) {
    if (!ids.length || ids.some(id => !canForward(this.message(id)))) return toast("请重新选择可转发的消息");
    this.run(async s => {
      const [book, result] = await Promise.all([api("/contacts"), api("/threads")]);
      if (!this.live(s)) return;
      const options = (book.friends || []).map(f => ({ key: "u" + f.id, title: f.alias || f.name, target: { toPeerId: f.id } }));
      for (const t of result.threads) if (t.groupId && t.group && !t.group.archived) {
        options.push({ key: "g" + t.groupId, group: true, title: t.group.name, target: { toGroupId: t.groupId } });
      }
      this.forward = { ids: ids.slice().sort((a,b) => a - b), options, sent: new Set(), attempts: new Map() };
      this.setData({ panel: "targets", recipients: options, picking: [], note: "", transferCount: ids.length, failed: "" });
    });
  },
  pickTarget(e) {
    const picking = toggle(this.data.picking, e.currentTarget.dataset.key);
    if (picking.length > 10) return toast("一次最多选择 10 个会话");
    this.setData({ picking, recipients: marked(this.data.recipients, picking) });
  },
  checkForward() {
    const list = this.data.recipients.filter(i => i.selected);
    this.setData({ panel: "forward", shortlist: list, destNames: list.map(i => i.title).join("、") });
  },
  sendForward() {
    this.run(async s => {
      const task = this.forward, failed = [], note = this.data.note.trim();
      if (!task || task.ids.some(id => !canForward(this.message(id)))) {
        this.setData({ panel: "" });
        return toast("原消息已删除或撤回");
      }
      for (const row of this.data.shortlist) {
        if (!this.live(s)) return;
        if (task.sent.has(row.key)) continue;
        const hash = row.key + ":" + note;
        if (!task.attempts.has(hash)) task.attempts.set(hash, uid());
        try {
          await api("/messages/forward", { ...this.to, ...row.target, messageIds: task.ids, text: note, clientId: task.attempts.get(hash) });
          task.sent.add(row.key);
        } catch (err) {
          failed.push(row);
          task.error = reason(err);
        }
      }
      if (!this.live(s)) return;
      if (!failed.length) {
        this.setData({ panel: "" });
        this.cancelSelect();
        toast("已发送到 " + task.sent.size + " 个会话");
        this.load();
        return;
      }
      const picking = failed.map(i => i.key);
      this.setData({ recipients: marked(task.options.filter(row => !task.sent.has(row.key)), picking), picking,
        shortlist: failed, destNames: failed.map(i => i.title).join("、"), failed: failed.length + " 个会话未送达，" + task.error });
    });
  },
  reselect() { this.setData({ panel: "targets" }); },
  async sendContact(e) {
    const stamp = this.session;
    const { id } = e.currentTarget.dataset, friend = this.data.friends.find(f => f.id === id);
    if (friend && await confirm("发送好友名片？","将发送「" + friend.name + "」的公开昵称和头像，不包含私人备注。","发送")) {
      if (this.live(stamp)) this.enqueue({ kind: "contact", contactId: id, text: friend.name });
    }
  },
  pickSticker(e) {
    const { id, caption, style, size } = e.currentTarget.dataset;
    this.previewSticker({ sticker: id, caption, captionStyle: style, captionSize: size });
  },
  previewSticker(m) {
    const item = stickerItem(m);
    if (!item) return toast("请更新小程序后查看该表情");
    this.setData({ panel: "sticker", ...item, starred: this.data.saved.some(i => sameSticker(i, item)) });
  },
  captionChange(e) {
    if (!this.live() || this.data.panel !== "sticker") return;
    const { field, value } = e.currentTarget.dataset;
    const patch = { [field]: value ?? e.detail.value };
    const { captionTop, captionBottom } = { ...this.data, ...patch };
    patch.caption = captionTop.trim() ? captionTop.trim() + "\n" + captionBottom.trim() : captionBottom.trim();
    const item = stickerItem({ ...this.data, ...patch });
    this.setData({ ...patch, starred: this.data.saved.some(i => sameSticker(i, item)) });
  },
  toggleSaved() {
    if (!this.live()) return;
    const menu = this.data.panel === "menu";
    const item = stickerItem(menu ? this.data.focus : this.data);
    if (!item) return;
    const saved = this.data.saved.filter(i => !sameSticker(i, item));
    const add = saved.length === this.data.saved.length;
    if (add) saved.unshift(item);
    this.setData({ saved: saved.slice(0, 100), starred: add, ...(menu ? { panel: "" } : {}) });
    this.store("saved", this.data.saved);
    toast(add ? "已收藏表情" : "已取消收藏");
  },
  sendSticker(e) {
    const id = e.currentTarget.dataset.id;
    const source = id ? this.message(Number(id)) : this.data;
    const item = stickerItem(source);
    if (!item || source.revoked) return;
    const { art, caption, captionStyle, captionSize } = item;
    if (!this.enqueue({ kind: "sticker", sticker: art.id, caption, captionStyle, captionSize })) return;
    const recent = [item, ...this.data.recent.filter(i => !sameSticker(i, item))].slice(0, 20);
    this.setData({ recent });
    this.store("recent", recent);
  },
  search() { this.openSearch(""); },
  openSearch(kind, searchText = "") {
    this.searchResults = [];
    this.setData({ panel: "search", drawer: "", searchKind: kind, searchText, results: [], moreResults: false });
    this.find();
  },
  find(e) {
    const more = e?.currentTarget?.dataset?.more;
    this.run(async s => {
      const before = more ? this.searchResults[0]?.id : undefined;
      const data = await api("/messages?" + query({ ...this.to, kind: this.data.searchKind, q: this.data.searchText.trim(), limit: 50, before }));
      if (!this.live(s)) return;
      this.searchResults = (data.messages || []).filter(m => !m.revoked).concat(more ? this.searchResults : []);
      const results = this.searchResults.map(m => view(m, this.context())).reverse();
      this.setData({ results, moreResults: data.hasMore });
      this.loadImages(results);
    });
  },
  result(e) {
    const m = this.message(Number(e.currentTarget.dataset.id));
    if (!m || m.revoked) return toast("消息已失效");
    if (this.data.searchKind) {
      if (m.kind === "text") return wx.showModal({ title: m.sender.name, content: m.text, showCancel: false });
      return this.tapMessage(e);
    }
    this.close();
    this.locate(e);
  },
  locate(e) {
    const id = +e.currentTarget.dataset.id;
    return this.run(async s => {
      const pos = this.searchResults.findIndex(i => i.id === id);
      if (!this.messages.some(m => m.id === id)) {
        const data = await api("/messages?" + query({ ...this.to, before: id + 1, limit: 30 }));
        if (!this.live(s)) return;
        if (!(data.messages || []).some(m => m.id === id && !m.revoked)) return toast("本机记录已清除");
        this.messages = merge(this.messages, data.messages, true);
        this.renderRows();
      }
      this.setData({ anchor: "", find: pos < 0 ? null : { pos, count: this.searchResults.length } }, () =>
        this.setData({ anchor: "m" + id, highlight: id }));
    });
  },
  step(e) {
    const next = this.searchResults[this.data.find.pos + Number(e.currentTarget.dataset.step)];
    if (next) this.locate({ currentTarget: { dataset: { id: next.id } } });
  },
  endSearch() { this.setData({ find: null, highlight: 0, searchKind: "" }); },
  updateOption(e) { this.setData({ ["options[" + e.currentTarget.dataset.index + "]"]: e.detail.value }); },
  addOption() { if (this.data.options.length < 8) this.setData({ options: this.data.options.concat("") }); },
  minusOption(e) { this.setData({ options: this.data.options.filter((v, i) => i !== +e.currentTarget.dataset.index) }); },
  publish() {
    const { panel, writing, multiple } = this.data, text = writing.trim();
    if (!text) return toast("请填写主题");
    const options = this.data.options.map(i => i.trim());
    if (panel === "poll" && (options.includes("") || new Set(options).size !== options.length)) return toast("请填写不同的选项");
    this.enqueue(panel === "poll" ? { kind: "poll", text, multiple, options } : { kind: "chain", text });
  },
  activityView(m, people = this.data.people, me = this.data.me) {
    const item = activity(m, people, me.id);
    item.rows.forEach((row, i) => { row.checked = this.data.choices.includes(i); });
    return item;
  },
  showActivity(m) {
    this.setData({ choices: m.votes?.[this.data.me.id] || [], chainEntry: m.entries?.[this.data.me.id] || "" });
    this.setData({ activity: this.activityView(m), panel: "activity" });
  },
  vote(e) {
    const { activity, choices } = this.data;
    if (activity.kind !== "poll" || activity.closed || this.data.archive) return;
    const n = +e.currentTarget.dataset.index;
    this.setData({ choices: activity.multiple ? toggle(choices, n) : [n] });
    this.setData({ activity: this.activityView(activity) });
  },
  async updateActivity(e) {
    const stamp = this.session;
    const m = this.data.activity, key = e.currentTarget.dataset.key;
    if (!m || m.closed) return;
    const text = key === "leave" ? "" : this.data.chainEntry.trim();
    if (key === "chain" && !text) return toast("请填写接龙内容");
    if (key === "vote" && !this.data.choices.length) return toast("请至少选择一项");
    if (key === "close" && !await confirm("结束这项活动？","结束后不能继续参与或修改。","结束")) return;
    if (!this.live(stamp)) return;
    this.run(async s => {
      await this.action(key === "leave" ? "chain" : key, { messageId: m.id, text, choices: this.data.choices });
      if (!this.live(s)) return;
      this.setData({ panel: "", activity: null });
      toast(key === "close" ? "已结束" : "已更新");
      this.load();
    });
  },
};
