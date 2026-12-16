const { compile, print } = require("./template-compiler");
const { validate, diff } = require("../../../utils/template-contract");

const pages = [
  { key: "feedback.history", title: "我的反馈" },
  { key: "meetups.list", title: "好友组局" },
];

async function open(api, key, revision, history) {
  const { revisions, releases } = history || await api("/templates/" + key + "/revisions");
  const selected = revision ? revisions.find(r => r.revision === revision) : revisions[0];
  const live = revisions.find(r => r.revision === releases[0].revision);
  const image = selected.cover ? (await api("/template-assets/" + key + "/" + selected.cover)).data : "";
  return { key, revisions, releases, live, selected, image, source: print(selected.spec), cover: selected.cover, note: "" };
}

function inspect(view) {
  const { selected, source, cover, live, key } = view;
  const old = view.revisions[0].revision !== selected.revision;
  const dirty = print(selected.spec) !== source || cover !== selected.cover;
  try {
    const { spec, actions, contract } = validate(key, compile(source, key), !!cover);
    const compare = view.revisions.find(r => r.revision === view.compareId) || live;
    const changes = diff(compare, { spec, cover });
    return { dirty, old, spec, changes, actions, contract, error: "",
      canSave: !old && !!diff(selected, { spec, cover }).length,
      canPublish: compare.revision === live.revision && !old && !dirty && selected.revision !== live.revision };
  } catch (err) {
    return { dirty, old, error: err.message, changes: [], actions: [], canSave: false, canPublish: false };
  }
}

async function submit(api, view, operation) {
  const check = inspect(view);
  const { key, selected, note, cover } = view;
  const baseRevision = view.revisions[0].revision;
  const path = "/templates/" + key;
  if (operation === "save" && check.canSave) {
    return api(path + "/draft", { method: "PUT", data: { baseRevision, spec: check.spec, cover, note } });
  }
  if (operation === "publish" && check.canPublish) {
    return api("/template-releases", { method: "POST",
      data: { pageKey: key, revision: selected.revision, baseReleaseId: view.releases[0].releaseId } });
  }
  if (operation === "restore" && check.old && !check.dirty) {
    return api(path + "/restore", { method: "POST",
      data: { baseRevision, sourceRevision: selected.revision, reason: note || "恢复 V" + selected.revision } });
  }
  throw Error("请先检查版本和未保存的改动");
}

async function upload(api, key, image) {
  const result = await api("/template-assets/" + key + "/versions", { method: "POST", data: { data: image } });
  return { cover: result.digest, image };
}
module.exports = { pages, open, inspect, submit, upload };
