// A template revision references a content-addressed cover and a fixed action set.
// The demo stores one journal per pageKey. Releases are separate in production.
const FunBoxVersions = (() => {
  const compiler = typeof module !== 'undefined' ? require('./compiler.js') : FunBoxTemplate;
  const prefix = 'funbox.template.demo.v2.';
  const imageLimit = 256 * 1024;
  function capabilities(spec, cover) {
    const actions = new Set();
    for (const block of spec.blocks) {
      for (const key of ['onSelect', 'onPrev', 'onNext', 'onTap']) {
        if (block[key]) actions.add(block[key]);
      }
    }
    return { contract: actions.has('ui.toggle') || cover ? 2 : 1, actions: [...actions].sort() };
  }
  function newJournal(pageKey) {
    return { pageKey, revisions: [], images: {} };
  }
  function same(a, b) {
    return a && b && a.cover === b.cover &&
      JSON.stringify(a.spec) === JSON.stringify(b.spec);
  }
  function canonical(spec) {
    return compiler.compile(compiler.print(spec));
  }
  function checkRevision(journal, entry) {
    if (!entry || entry.spec.pageKey !== journal.pageKey) throw new Error('版本与页面不匹配');
    canonical(entry.spec);
    if (entry.cover && (!/^[a-f0-9]{64}$/.test(entry.cover) || !journal.images[entry.cover])) {
      throw new Error('版本缺少绑定的配图');
    }
    const { contract, actions } = capabilities(entry.spec, entry.cover);
    if (entry.contract !== contract || JSON.stringify(entry.actions) !== JSON.stringify(actions)) {
      throw new Error('该版本的组件或动作与当前编辑器不兼容');
    }
  }
  function append(journal, baseRevision, spec, image, note, restoredFrom = null) {
    const previous = journal.revisions.at(-1);
    if (baseRevision !== (previous?.revision || 0)) throw new Error('已有更新的版本，请导出当前修改，再重新打开');
    const cover = image?.digest || null;
    const entry = {
      revision: baseRevision + 1, parent: baseRevision || null, restoredFrom,
      savedAt: new Date().toISOString(), note: note.trim().slice(0, 80),
      spec: canonical(spec), cover, ...capabilities(spec, cover)
    };
    if (restoredFrom !== null) {
      const target = journal.revisions.find(r => r.revision === restoredFrom);
      checkRevision(journal, target);
      if (!same(entry, target)) throw new Error('恢复内容与历史版本不匹配');
    }
    const images = image ? { ...journal.images, [cover]: image.data } : journal.images;
    const next = { ...journal, images, revisions: [...journal.revisions, entry] };
    checkRevision(next, entry);
    return same(previous, entry) ? journal : next;
  }
  function read(store, pageKey) {
    const raw = store.getItem(prefix + pageKey);
    if (!raw) return newJournal(pageKey);
    const journal = JSON.parse(raw);
    if (journal.pageKey !== pageKey || !Array.isArray(journal.revisions) ||
        !journal.images || journal.revisions.some((r, i) => r.revision !== i + 1 || r.spec.pageKey !== pageKey)) {
      throw new Error('版本记录异常，已停止写入');
    }
    return journal;
  }
  function migrate(store) {
    for (const kind of ['history', 'guide']) {
      const raw = store.getItem('funbox.template.demo.v1.' + kind);
      if (!raw) continue;
      const spec = JSON.parse(raw);
      if (store.getItem(prefix + spec.pageKey) !== null) continue;
      const journal = append(newJournal(spec.pageKey), 0, spec, null, '从旧版单份存档迁入');
      store.setItem(prefix + spec.pageKey, JSON.stringify(journal));
    }
  }
  function keys(store) {
    const result = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key?.startsWith(prefix + 'feedback.guide.')) result.push(key.slice(prefix.length));
    }
    return result.sort();
  }
  async function digestImage(data) {
    if (typeof data !== 'string' || data.length > 350000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new Error('请选择 256 KiB 以内的 PNG、JPEG 或 WebP');
    }
    const bytes = Uint8Array.from(atob(data.split(',')[1]), s => s.charCodeAt(0));
    if (bytes.length > imageLimit) throw new Error('配图超过 256 KiB');
    const image = new Image();
    image.src = data;
    await image.decode();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return { digest: Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join(''), data };
  }
  async function verify(image) {
    if (!image) return;
    const computed = await digestImage(image.data);
    if (computed.digest !== image.digest) throw new Error('配图校验失败，已取消操作');
  }
  function imageOf(journal, entry) {
    checkRevision(journal, entry);
    return entry.cover ? { digest: entry.cover, data: journal.images[entry.cover] } : null;
  }
  function diff(a, b) {
    const changes = [];
    function visit(left, right, path) {
      if (left === right) return;
      if (left && right && typeof left === 'object' && typeof right === 'object') {
        for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
          visit(left[key], right[key], Array.isArray(left) ? path + '[' + key + ']' : path ? path + '.' + key : key);
        }
      } else changes.push({ path, left, right });
    }
    visit(a.spec, b.spec, '');
    visit(a.cover, b.cover, '配图 SHA-256');
    return changes;
  }
  return { prefix, append, newJournal, canonical, read, migrate, keys, verify, digestImage, imageOf, diff, checkRevision };
})();
if (typeof module !== 'undefined') module.exports = FunBoxVersions;
