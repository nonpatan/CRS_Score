export const KIND_TEXT = Object.freeze({
  opening: "ยอดยกมา",
  in: "รับเข้า",
  out: "จ่ายออก",
  adjust: "ปรับยอด"
});

const quantityFormat = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });

export function formatQty(n) {
  return quantityFormat.format(Number(n)).replace(/^-/, "−");
}

export function moveText(move, unit) {
  const qty = move.kind === KIND_TEXT.out ? Math.abs(move.qty) : move.qty;
  const title = `${move.kind} ${formatQty(qty)} ${unit}`;
  const recipient = move.recipient_name ? ` → ${move.recipient_name}` : "";
  const note = move.note ? ` · ${move.note}` : "";
  return title + recipient + note;
}

export function countPreview(balance, counted, hasMoves) {
  if (!hasMoves) return { kind: KIND_TEXT.opening, diff: Number(counted), needReason: false };
  // คิดส่วนต่างเป็นหน่วยย่อยเพื่อเลี่ยงเศษจากการลบเลขทศนิยมใน JavaScript
  const diff = (Math.round(Number(counted) * 100) - Math.round(Number(balance) * 100)) / 100;
  return { kind: diff ? KIND_TEXT.adjust : "ตรง", diff, needReason: diff !== 0 };
}

export function stockState(row) {
  if (!row.active) return "inactive";
  if (row.low) return "low";
  if (Number(row.balance) === 0) return "empty";
  return row.counted ? "ok" : "uncounted";
}
