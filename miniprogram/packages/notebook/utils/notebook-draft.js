// A page only owns the revision it read or wrote. A late acknowledgement
// must not delete a newer draft from another editor instance.
function draftSlot(storage, userId, noteId) {
  if (!userId) return null;
  const key = "funbox.notebook.draft.v1." + encodeURIComponent(userId) + "." + (noteId || "new");
  let revision;
  function read() {
    try {
      const draft = storage.getStorageSync(key);
      revision = draft?.revision;
      const content = draft?.payload;
      if (!revision || !content || content.encrypted !== false ||
          typeof content.title !== "string" || typeof content.body !== "string" ||
          !Array.isArray(content.checklist) || !Array.isArray(content.tags)) return null;
      return draft;
    } catch (_) { return null; }
  }
  function write(payload, updatedAt) {
    if (payload.encrypted !== false) return false;
    try {
      if (storage.getStorageSync(key)?.revision !== revision) return false;
      const next = Date.now() + "-" + Math.random().toString(36).slice(2);
      storage.setStorageSync(key, { revision: next, updatedAt, payload });
      revision = next;
      return true;
    } catch (_) { return false; }
  }
  function clear() {
    try {
      const current = storage.getStorageSync(key);
      if (current && current.revision !== revision) return false;
      if (current) storage.removeStorageSync(key);
      revision = undefined;
      return true;
    } catch (_) { return false; }
  }
  return { read, write, clear };
}

module.exports = { draftSlot };
