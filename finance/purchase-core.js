import {
  sb, fetchAllRows, formatMoney, thaiShortDateText
} from "../supabase-client.js?v=20261214-13";

export const STATUS_TEXT = Object.freeze({
  draft:"ร่าง", waiting:"รออนุมัติ", returned:"ส่งกลับให้แก้", approved:"อนุมัติแล้ว รอซื้อ",
  rejected:"ไม่อนุมัติ", bought:"ซื้อแล้ว", received:"ได้รับของแล้ว", cancelled:"ยกเลิก"
});
export const PURCHASE_BUCKET = "purchase-files";
export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const FILE_LIMIT = 10 * 1024 * 1024;
const extensions = new Map([["image/jpeg","jpg"], ["image/png","png"], ["application/pdf","pdf"]]);
const timeFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Bangkok"
});
const errorMessages = {
  42501:"คุณไม่มีสิทธิ์ทำรายการนี้", 55000:"สถานะใบขอซื้อเปลี่ยนแล้ว",
  22023:"กรุณาตรวจข้อมูลที่กรอก", P0002:"ไม่พบใบขอซื้อหรือไฟล์แนบ"
};

export function reqLabel(request) {
  return request.req_no == null ? "ร่าง ยังไม่มีเลข" : `ขซ. ${request.req_no}/${request.req_year}`;
}

export function itemsEstimate(items) {
  let total = 0;
  let missing = 0;
  for (const item of items) {
    if (item.est_price == null || item.est_price === "") missing++;
    else total += Math.round(Number(item.qty) * 100) * Math.round(Number(item.est_price) * 100);
  }
  return { total:total / 10000, missing };
}

export function neededState(neededBy, today) {
  if (!neededBy) return null;
  const days = (Date.parse(neededBy) - Date.parse(today)) / 86400000;
  return days < 0 ? "late" : days <= 3 ? "soon" : null;
}

export function purchaseFilePath(requestId, file) {
  const ext = extensions.get(file.type);
  if (!ext) throw new Error("แนบไฟล์ได้เฉพาะ JPG, PNG หรือ PDF");
  const id = String(requestId).toLowerCase();
  if (!UUID.test(id)) throw new Error("รหัสใบขอซื้อไม่ถูกต้อง");
  return `${id}/${crypto.randomUUID()}.${ext}`;
}

export function eventText(event) {
  const detail = event.detail || {};
  const text = {
    submit:"ส่งขอ", approve:"ผู้จัดการอนุมัติ", return:`ส่งกลับให้แก้: ${detail.note || ""}`,
    reject:`ไม่อนุมัติ: ${detail.note || ""}`, bought:`ซื้อแล้ว ${formatMoney(detail.total)}`,
    received:"ได้รับของแล้ว", cancel:`ยกเลิก: ${detail.reason || ""}`
  }[event.action];
  return [text, event.actor_name, event.at && timeFormat.format(new Date(event.at))].filter(Boolean).join(" · ");
}

export function esc(value) {
  const entities = { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

export function valueOf({ data, error }) {
  if (error) throw error;
  return data;
}

export function purchaseError(error, fallback) {
  // แสดงข้อความไทยของ RPC โดยไม่แสดงรายละเอียดภายในของ PostgREST/Storage
  return /[ก-๙]/.test(error?.message || "") ? error.message : errorMessages[error?.code] || fallback;
}

let managerAccess;
export function isPurchaseManager() {
  managerAccess ??= Promise.resolve(sb.rpc("purchase_is_manager")).then(valueOf);
  return managerAccess;
}

export async function getPurchaseAccess(roles) {
  const result = await isPurchaseManager().catch(() => null);
  const manager = result === true;
  return {
    manager,
    view:manager || (!roles.failed && roles.read === true),
    failed:result === null || roles.failed === true
  };
}

export function statusChip(request) {
  return `<span class="chip" data-status="${esc(request.status)}">${STATUS_TEXT[request.status] || ""}</span>`;
}

export function neededMarkup(request, today) {
  if (!request.needed_by) return "";
  const state = ["draft","waiting","returned","approved"].includes(request.status)
    ? neededState(request.needed_by, today) : null;
  const chip = state ? ` <span class="chip" data-status="${state}">${state === "late" ? "เลยกำหนด" : "ใกล้ถึง"}</span>` : "";
  return `<p class="due meta">ต้องการภายใน ${esc(thaiShortDateText(request.needed_by))}${chip}</p>`;
}

export function hasUnitLetters(unit) {
  return /\p{L}/u.test(unit ?? "");
}

export function unitLabel(unit) {
  return hasUnitLetters(unit) ? unit.trim() : "หน่วย";
}

export function itemText(item) {
  const unit = unitLabel(item.unit);
  const price = item.est_price == null ? "" : ` · ประมาณ ${formatMoney(item.est_price)} / ${unit}`;
  return `${item.description} × ${Number(item.qty)} ${unit}${price}`;
}

export function itemsMarkup(items) {
  if (!items.length) return '<p class="empty">ยังไม่มีรายการของ</p>';
  const list = rows => `<ul class="purchase-items">${rows.map(item => `<li>${esc(itemText(item))}</li>`).join("")}</ul>`;
  const extra = items.length > 5
    ? `<details><summary>อีก ${items.length - 5} รายการ</summary>${list(items.slice(5))}</details>` : "";
  const { total, missing } = itemsEstimate(items);
  const estimate = [
    items.length > missing ? `ประมาณ ${formatMoney(total)}` : "",
    missing ? `ไม่ระบุราคา ${missing} รายการ` : ""
  ].filter(Boolean).join(" · ");
  return list(items.slice(0, 5)) + extra + `<p class="meta">${estimate}</p>`;
}

export async function loadDetails(request) {
  const byRequest = (table, order) => fetchAllRows(() => sb.from(table).select("*")
    .eq("request_id", request.id), order).then(valueOf);
  const [items, events, files] = await Promise.all([
    byRequest("purchase_items", ["sort_no","id"]),
    byRequest("purchase_events"),
    request.bought_at ? byRequest("purchase_files") : []
  ]);
  return { request, items, events, files };
}

export function timelineMarkup(events) {
  return events.length ? `<details><summary>ประวัติการดำเนินการ (${events.length})</summary>
    <ol class="purchase-items">${events.map(event => `<li>${esc(eventText(event))}</li>`).join("")}</ol></details>` : "";
}

export function detailsMarkup({ request, items, events, files }, today) {
  const cancelled = request.status === "cancelled" && request.cancel_reason;
  const decision = request.status === "rejected" && request.decision_note;
  const note = cancelled || decision;
  const bought = request.bought_total == null ? "" : `
    <h3>การจัดซื้อ</h3>
    <p>ยอดซื้อจริง <strong>${formatMoney(request.bought_total)}</strong></p>
    ${request.bought_note ? `<p class="multiline">${esc(request.bought_note)}</p>` : ""}
    ${files.length ? `<ul class="receipt-list">${files.map((file, index) =>
      `<li><button type="button" class="ghost" data-receipt="${index}">${file.file_path.endsWith(".pdf") ? "เปิด PDF" : "ดูภาพ"} ${index + 1}</button></li>`
    ).join("")}</ul><p class="notice" data-file-error role="alert" hidden></p>` : ""}`;
  return `
    <p class="chips">${statusChip(request)} ${request.self_approved ? '<span class="chip">อนุมัติใบของตนเอง</span>' : ""}</p>
    <p class="multiline purpose">${esc(request.purpose)}</p>
    ${neededMarkup(request, today)}
    ${note ? `<p class="notice multiline">${cancelled ? "เหตุผลที่ยกเลิก" : "เหตุผลที่ไม่อนุมัติ"} · ${esc(note)}</p>` : ""}
    ${request.status === "approved" ? '<p class="hint">ผู้จัดการอนุมัติแล้ว กำลังจัดซื้อ</p>' : ""}
    <h3>รายการของ</h3>${itemsMarkup(items)}${bought}
    ${timelineMarkup(events)}`;
}

export function bindReceipts(container, files, preview) {
  const body = preview.querySelector("[data-preview]");
  const close = preview.querySelector("button");
  close.onclick = () => preview.close();
  preview.onclose = () => body.replaceChildren();
  container.querySelectorAll("[data-receipt]").forEach(button => {
    button.onclick = async () => {
      if (button.disabled) return;
      const file = files[Number(button.dataset.receipt)];
      const problem = container.querySelector("[data-file-error]");
      const label = button.textContent;
      problem.hidden = true;
      button.disabled = true;
      button.textContent = "กำลังเปิดไฟล์…";
      try {
        const { signedUrl } = valueOf(await sb.storage.from(PURCHASE_BUCKET).createSignedUrl(file.file_path, 300));
        if (!button.isConnected || preview.open) return;
        const link = document.createElement("a");
        link.href = signedUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "ghost";
        link.textContent = file.file_path.endsWith(".pdf") ? "เปิด PDF ในแท็บใหม่" : "เปิดภาพขนาดเต็ม";
        body.replaceChildren(link);
        if (!file.file_path.endsWith(".pdf")) {
          const image = document.createElement("img");
          image.src = signedUrl;
          image.alt = `ภาพประกอบการจัดซื้อ ${Number(button.dataset.receipt) + 1}`;
          image.onerror = () => { image.replaceWith(document.createTextNode("โหลดภาพตัวอย่างไม่สำเร็จ")); };
          body.prepend(image);
        }
        button.disabled = false;
        button.focus();
        preview.showModal();
      } catch (error) {
        problem.textContent = purchaseError(error, "เปิดไฟล์แนบไม่สำเร็จ ลองเปิดอีกครั้ง");
        problem.hidden = false;
      } finally {
        button.textContent = label;
        button.disabled = false;
      }
    };
  });
}

export async function preparePurchaseFile(file) {
  if (!extensions.has(file.type)) throw new Error("แนบไฟล์ได้เฉพาะ JPG, PNG หรือ PDF");
  if (file.type === "application/pdf") {
    if (file.size > FILE_LIMIT) throw new Error("PDF เกิน 10 MB กรุณาถ่ายภาพใบเสร็จแทน");
    return file;
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= 2000 && file.size <= FILE_LIMIT) return file;
    const canvas = document.createElement("canvas");
    const encode = maxSide => {
      const ratio = Math.min(1, maxSide / longest);
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return new Promise(resolve => canvas.toBlob(resolve, file.type, 0.85));
    };
    const resized = await encode(2000);
    // PNG รายละเอียดสูงอาจยังเกินเพดานที่ 2,000px ลดย่ออีกครั้งโดยคงชนิดไฟล์และความโปร่งใส
    const blob = resized?.size > FILE_LIMIT ? await encode(1500) : resized;
    if (!blob || blob.size > FILE_LIMIT) throw new Error("รูปยังเกิน 10 MB กรุณาเลือกรูปที่เล็กลง");
    return blob;
  } catch (error) {
    throw new Error(purchaseError(error, "เปิดรูปไม่ได้ กรุณาเลือกรูป JPG หรือ PNG ใหม่"));
  } finally {
    bitmap?.close();
  }
}
