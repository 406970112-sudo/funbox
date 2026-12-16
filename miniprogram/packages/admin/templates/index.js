const { adminPage, hasPermission, confirm, toast, formatDate } = require("../utils/admin");
const studio = require("../utils/template-studio");

const labels = { save: "已保存草稿", publish: "已发布", restore: "已恢复为新草稿" };
function preview(view) {
  const check = studio.inspect(view);
  const spec = check.spec ? { blocks: check.spec.blocks.map((b, slot) => ({ ...b, slot, summary: studio.sectionPreview(b) })) } : null;
  return { ...check, spec, contract: check.contract || 0 };
}

adminPage({
  templateKey: "admin.templates",
  required: ["templates.edit", "templates.publish"],
  data: { pages: [], key: studio.pages[0].key, view: null, check: {}, sample: true, versions: [] },
  async load({ api, active, session }) {
    const edit = hasPermission(session, "templates.edit");
    const pages = studio.pagesFor(session).map(p => ({ ...p, label: p.group + " · " + p.title }));
    const key = pages.some(p => p.key === this.data.key) ? this.data.key : pages[0].key;
    if (key !== this.data.key) this.setData({ key, view: null, check: {}, versions: [] });
    this.setData({ pages, edit, publish: hasPermission(session, "templates.publish"), busy: false });
    // The photo picker may send the page through onHide/onShow.
    if (edit && this.data.view && (this.data.check.dirty || this.data.view.note || this.picking)) return;
    const view = await studio.open(api, this.data.key);
    if (active()) this.showView(view);
  },
  showView(view) {
    this.history = { releases: view.releases, revisions: view.revisions };
    const releases = new Map(view.releases.map(item => [item.revision, item]));
    const versions = view.revisions.map(r => {
      const release = releases.get(r.revision);
      return { revision: r.revision, note: r.note, author: r.author,
        date: formatDate(r.savedAt) || "内置", release: release || null };
    });
    // Keep the history out of setData. Only the current source and one image cross the bridge.
    const { key, live, selected, source, image, cover, note } = view;
    const pageIndex = this.data.pages.findIndex(p => p.key === key);
    const current = this.data.pages[pageIndex];
    this.setData({ key, pageIndex, sections: studio.usesSections(key), noCover: !!current.noCover,
      movable: (current.movable || []).join("、"), view: { key, live, selected, source, image, cover, note, compareId: live.revision },
      versions, check: preview(view), error: "" });
  },
  change(patch) {
    const view = { ...this.history, ...this.data.view, ...patch };
    this.setData({ ...Object.fromEntries(Object.keys(patch).map(k => ["view." + k, patch[k]])), check: preview(view) });
  },
  compare(event) { this.change({ compareId: event.currentTarget.dataset.revision }); },
  editSource(event) { this.change({ source: event.detail.value }); },
  editNote(event) { this.setData({ "view.note": event.detail.value }); },
  toggleSample() { this.setData({ sample: !this.data.sample }); },
  pickPage(event) {
    const next = this.data.pages[Number(event.detail.value)];
    if (next && next.key !== this.data.key) return this.switchView({ currentTarget: { dataset: { key: next.key } } });
  },
  async switchView(event) {
    const { key, revision } = event.currentTarget.dataset;
    if ((this.data.check.dirty || this.data.view.note) && !await confirm("放弃未保存的改动？", "切换后将加载所选版本。")) return;
    return this.action(async ({ api, active }) => {
      const view = await studio.open(api, key || this.data.key, revision, revision ? this.history : undefined);
      if (active()) this.showView(view);
    });
  },
  async submit(event) {
    const operation = event.currentTarget.dataset.operation;
    const view = { ...this.history, ...this.data.view };
    if (operation !== "save" && !await confirm(operation === "publish" ? "确认发布 V" + view.selected.revision + "？" : "恢复所选版本？",
      operation === "publish" ? "已检查差异和服务类目。用户下次打开页面时生效。" : "将生成待发布的草稿，线上版本保持不变。")) return;
    return this.action(async ({ api, active }) => {
      await studio.submit(api, view, operation);
      if (!active()) return;
      const next = await studio.open(api, view.key);
      if (active()) { this.showView(next); toast(labels[operation], "success"); }
    });
  },
  clearCover() { this.change({ cover: "", image: "" }); },
  chooseCover() {
    this.picking = true;
    const token = this.token;
    const { key, selected } = this.data.view;
    wx.chooseMedia({
      count: 1, mediaType: ["image"], sizeType: ["compressed"],
      success: ({ tempFiles }) => {
        if (tempFiles[0].size > 262144) return toast("图片请控制在 256 KB 内");
        wx.getFileSystemManager().readFile({
          filePath: tempFiles[0].tempFilePath, encoding: "base64",
          success: ({ data }) => {
            const mime = data.startsWith("iVBOR") ? "png" : data.startsWith("UklGR") ? "webp" : "jpeg";
            if (this.token !== token || !this.data.view || this.data.key !== key || this.data.view.selected.revision !== selected.revision) return;
            this.action(async ({ api, active }) => {
              const patch = await studio.upload(api, key, "data:image/" + mime + ";base64," + data);
              if (active()) this.change(patch);
            });
          },
          fail: () => toast("图片读取失败"),
        });
      },
      complete: () => { this.picking = false; },
    });
  },
});
