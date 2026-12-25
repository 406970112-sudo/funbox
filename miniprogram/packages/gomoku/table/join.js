// The native numeric input strips the labels and separators in a copied room token.
// Return only the code to the visible input. Never store the pasted text in page data.
function editRoomToken({ detail: { value } }) {
  const { busy, closingSheet, sheet, joinCode } = this.data;
  if (busy || closingSheet || sheet !== "join") return joinCode;
  const text = value.trim();
  const pair = /^\D*(\d{6})\D+(\d{4,6})\D*$/.exec(text);
  if (pair) {
    this.setData({ joinCode: pair[1], joinPassword: pair[2], error: "", errorField: "" });
    return pair[1];
  }
  if (/^\d{0,6}$/.test(text)) {
    this.setData({ joinCode: text, error: "", errorField: "" });
    if (text !== value) return text;
    return;
  }
  // Ignore an extra keystroke just as the old six-digit input did.
  if (text.length === joinCode.length + 1 && text.startsWith(joinCode)) return joinCode;
  this.setData({ joinCode: "", error: "请输入 6 位数字房间码，或粘贴完整口令", errorField: "joinCode" });
  return "";
}

module.exports = { editRoomToken };
