// Use the settled pattern and transfers. A points match can pay less than
// the listed unit, including zero, so the unit is never a source of net scores.
function ledgerInfo({ table, seats, me, rules, log = [] }, index = me) {
  const seat = seats?.[index];
  const total = table?.net?.[index];
  if (!table?.done || !seat || !table.players?.[index] || !Number.isSafeInteger(total)) return null;

  const i = Number(index);
  const who = (j) => (j === me ? "你" : seats[j].name);
  const rows = [];
  let received = 0;
  let paid = 0;
  log.forEach(({ from, to, score, label }, k) => {
    if (from !== i && to !== i) return;
    if (to === i) received += score;
    else paid += score;
    const expected = table.log?.[k]?.expected;
    const note = expected > score ? `（应付 ${expected} 分）` : "";
    rows.push({
      label: who(from) + "付给" + who(to) + " · " + label.replace(/\s+/g, "") + note,
      amount: to === i || !score ? score : -score,
    });
  });

  let subtitle = seat.result;
  let formula = rows.length ? `共收 ${received} 分 · 共付 ${paid} 分` : "本局暂无收付记录";
  const pat = table.players[i].won?.pat;
  if (pat) {
    const action = seat.result.split(" · ")[0].replace(/\s+/g, "");
    const parts = (pat.text || "").split(/\s*·\s*/).filter((name) => name && !action.startsWith(name));
    const fan = pat.rawFan > pat.fan ? `${pat.rawFan} 番，按 ${pat.fan} 番封顶` : `${pat.fan} 番`;
    subtitle = [action, ...parts, fan].join(" · ");
    const { cost, unit } = pat;
    if (cost > 0 && unit >= cost && rules?.base > 0) {
      const extra = unit > cost ? ` + 自摸加底 ${unit - cost}` : "";
      const payer = pat.point ? "点杠方" : pat.self ? "每家" : "点炮方";
      formula = `底分 ${rules.base} × ${cost / rules.base}${extra} = ${payer} ${unit} 分`;
    }
  }
  return { title: seat.name + "的本局明细", subtitle, formula, rows, total };
}

module.exports = { ledgerInfo };
