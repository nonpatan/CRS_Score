export function slipRemaining(slip) {
  // คิดเป็นสตางค์ก่อนลบ เพื่อให้เทียบยอดได้ถึงทศนิยมสองตำแหน่ง
  const amount = Math.round(Number(slip.amount) * 100);
  const used = Math.round(Number(slip.receipted_amount ?? 0) * 100);
  return Math.max(0, amount - used) / 100;
}

export function slipAmountExceeded(slip, amount) {
  return Math.round(Number(amount) * 100) > Math.round(slipRemaining(slip) * 100);
}

export function paymentSlipProblem(slip, studentId) {
  if (!slip) return "ไม่พบสลิป";
  if (slip.status !== "ยืนยันแล้ว") return "สลิปยังไม่ได้ยืนยันเงินเข้า";
  if (!studentId || !slip.students?.some(student => student.id === studentId)) return "นักเรียนคนนี้ไม่อยู่ในสลิป";
  return "";
}

export function needsSlipReceipt(slip) {
  return slip.status === "ยืนยันแล้ว" && slipRemaining(slip) > 0;
}

export function filterPaymentSlips(rows, filter) {
  if (filter === "receipts") return rows.filter(needsSlipReceipt);
  if (filter === "recent") return rows;
  return rows.filter(slip => slip.status === "รอตรวจ")
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

export function countPaymentSlips(rows) {
  return {
    pending: rows.filter(slip => slip.status === "รอตรวจ").length,
    receipts: rows.filter(needsSlipReceipt).length
  };
}

export async function loadPaymentSlips(sb, since) {
  const { data, error } = since
    ? await sb.rpc("payment_slip_queue", { p_since: since })
    : await sb.rpc("payment_slip_queue");
  if (error) throw error;
  return data ?? [];
}

export async function signPaymentSlipImage(sb, path) {
  const { data, error } = await sb.storage.from("payment-slips").createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw new Error("เปิดรูปไม่ได้");
  return data.signedUrl;
}
