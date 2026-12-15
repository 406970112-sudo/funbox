const { giftDraft } = require("./score-ux");
const { parsePoints, formatScore } = require("./score-format");

function calculateDraft(people) {
  const entries = people.filter(p => p.pointsInput);
  const draft = giftDraft(people);
  return {
    ...draft, count: entries.length,
    error: entries.length && !draft.valid ? "请输入有效的正整数，总分不能超过 2147483647。" : "",
    allocations: entries.map(p => ({ toParticipantId: p.id, points: parsePoints(p.pointsInput) })),
  };
}

function draftFields(draft) {
  return { giftTotal: draft.total, giftCount: draft.count, giftPreview: draft.preview };
}

function boardRows(participants, recipients, previous, freeze) {
  const inputs = new Map(recipients.map(r => [r.id, r.pointsInput]));
  const rows = participants.map(p => ({ ...p, editable: inputs.has(p.id),
    pointsInput: inputs.get(p.id) || "", pendingText: formatScore(inputs.get(p.id)) }));
  if (freeze && previous?.length) {
    const order = new Map(previous.map((p,i) => [p.id,i]));
    rows.sort((a,b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
  return rows;
}

function storageKey(room, actor) {
  if (!room?.id || !actor) return "";
  return "funboxGiftDraftV1:" + room.id + ":" + actor;
}
function writeDraft(page, people) {
  const key = page._draftKey;
  if (!key || page.data.giftPending || page.data.restoreDraft || page.giftOperation) return;
  const values = people.filter(p => p.pointsInput).map(p => [p.id,p.pointsInput]);
  try {
    if (!values.length) wx.removeStorageSync(key);
    else wx.setStorageSync(key, {
      values, roster: people.map(p => p.id), needsReview: !!page.data.giftRosterReview,
    });
  } catch (_) {
    if (values.length && !page._storageWarned) {
      page._storageWarned = true;
      page.showRoomToast("草稿仅在本页保留", "warn");
    }
  }
}
function readDraft(page, room, actor, people, pending) {
  const key = storageKey(room, actor);
  const first = page._draftKey !== key;
  page._draftKey = key;
  if (!key) return null;
  if (room.status !== "active" || !people.length || pending) {
    try { wx.removeStorageSync(key); } catch (_) {}
    return null;
  }
  if (!first && !page.data.restoreDraft) return null;
  try {
    const stored = wx.getStorageSync(key);
    // An old delegated draft must never become a transfer from the current user.
    if (stored?.managed || stored?.giverId) {
      wx.removeStorageSync(key);
      return null;
    }
    if (!Array.isArray(stored?.values) || !Array.isArray(stored.roster)) return null;
    const ids = new Set(people.map(r => r.id));
    const values = stored.values.filter(([id,value]) => ids.has(id) && typeof value === "string" && parsePoints(value));
    return { values, changed: !!stored.needsReview || stored.roster.length !== ids.size || stored.roster.some(id => !ids.has(id)) };
  } catch (_) { return null; }
}

function receiptDetails(op,people) {
  const changes = new Map();
  for (const a of op.allocations) {
    changes.set(op.actor,(changes.get(op.actor)||0) - a.points);
    changes.set(a.toParticipantId,(changes.get(a.toParticipantId)||0) + a.points);
  }
  return { details: people.filter(p => p.id !== op.actor && changes.has(p.id))
    .map(p => p.displayName + " " + formatScore(changes.get(p.id))).join(" · "),
    selfDelta: changes.get(op.actor) || 0 };
}
module.exports = { calculateDraft, draftFields, boardRows, readDraft, writeDraft, receiptDetails };
