const test = require("node:test");
const assert = require("node:assert/strict");
const { dismissSheet, finishSheetClose } = require("../utils/sheet-motion");

function page() {
  return {
    data: { sheet: "comparePay" },
    setData(patch) { Object.assign(this.data, patch); },
  };
}
const tap = { type: "tap" };

test("only manual full motion dismissals animate and the same tap cannot queue two closes", t => {
  let finish;
  const timer = t.mock.method(global, "setTimeout", (cb, delay) => {
    assert.equal(delay, 250);
    finish = cb;
    return 0;
  });
  const p = page();
  dismissSheet(p, tap, "sheet", { sheet: "" });
  dismissSheet(p, tap, "sheet", { sheet: "" });
  assert.equal(p.data.sheet, "comparePay");
  assert.equal(p.data.closingSheet, "sheet");
  assert.equal(timer.mock.callCount(), 1);
  finish();
  assert.equal(p.data.sheet, "");
  assert.equal(p.data.closingSheet, "");
  for (const motionClass of ["motion-reduced motion-light", "motion-reduced motion-off", ""]) {
    p.data.sheet = "settings";
    p.data.motionClass = motionClass;
    dismissSheet(p, motionClass ? tap : undefined, "sheet", { sheet: "" });
    assert.equal(p.data.sheet, "");
  }
  assert.equal(timer.mock.callCount(), 1);
});

test("a new sheet from a server update survives an old close, and hiding settles an exit", () => {
  const p = page();
  dismissSheet(p, tap, "sheet", { sheet: "" });
  p.data.sheet = "compare";
  finishSheetClose(p);
  assert.equal(p.data.sheet, "compare");
  assert.equal(p.data.closingSheet, "");
  dismissSheet(p, tap, "sheet", { sheet: "" });
  finishSheetClose(p);
  assert.equal(p.data.sheet, "");
  assert.equal(p._sheetExit, null);
});
