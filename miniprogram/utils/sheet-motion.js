// Leave the original sheet mounted during its exit. A live update can replace
// it (e.g. after paying to compare cards), so only close the exact same sheet.
function finishSheetClose(page) {
  const exit = page._sheetExit;
  if (!exit) return;
  clearTimeout(exit.timer);
  page._sheetExit = null;
  const patch = page.data[exit.field] === exit.value ? exit.patch : {};
  page.setData({ ...patch, closingSheet: "" });
}

function dismissSheet(page, event, field, patch) {
  if (event?.type !== "tap" || !page.data[field] || page.data.reducedMotion ||
      page.data.motionClass?.includes("motion-reduced")) {
    if (page._sheetExit) finishSheetClose(page);
    page.setData(patch);
    return;
  }
  if (page._sheetExit) return;
  const exit = { field, value: page.data[field], patch };
  page._sheetExit = exit;
  page.setData({ closingSheet: field });
  exit.timer = setTimeout(() => {
    if (page._sheetExit === exit) finishSheetClose(page);
  }, 250);
}

module.exports = { dismissSheet, finishSheetClose };
