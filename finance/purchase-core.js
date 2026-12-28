import {
  sb, fetchAllRows, formatMoney, thaiShortDateText
} from "../supabase-client.js?v=20261227-7";

export const STATUS_TEXT = Object.freeze({
  draft:"ร่าง", waiting:"รออนุมัติ", returned:"ส่งกลับให้แก้", approved:"อนุมัติแล้ว รอซื้อ",
  rejected:"ไม่อนุมัติ", issued:"จ่ายจากคลังแล้ว", bought:"ซื้อแล้ว", received:"ได้รับของแล้ว", cancelled:"ยกเลิก"
});
export const PURCHASE_BUCKET = "purchase-files";
export const PURCHASE_DOC_TYPES = Object.freeze(["ใบเสร็จ", "ใบวางบิล", "อื่น ๆ"]);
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

export function reqLabel(request, withChip = false) {
  const label = request.req_no == null ? "ร่าง ยังไม่มีเลข" : `ขซ. ${request.req_no}/${request.req_year}`;
  if (withChip) return esc(label) + (request.for_stock ? ' <span class="chip">ใบเติมคลัง</span>' : "");
  return label + (request.for_stock ? " · ใบเติมคลัง" : "");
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

export function receiptGroups(files) {
  const ordered = [...files].sort((a, b) =>
    (Date.parse(a.uploaded_at) || 0) - (Date.parse(b.uploaded_at) || 0) || a.id.localeCompare(b.id));
  return {
    current:ordered.filter(file => file.replaced_at == null),
    replaced:ordered.filter(file => file.replaced_at != null)
  };
}

export function receiptLabels(files) {
  const counts = new Map();
  return files.map(file => {
    const type = file.doc_type ?? null;
    const count = (counts.get(type) || 0) + 1;
    counts.set(type, count);
    const name = type === null ? `ไฟล์แนบ ${count} (ไม่ระบุชนิด)`
      : `${type === "อื่น ๆ" ? "ภาพของ/อื่น ๆ" : type} ${count}`;
    return name + (isPdf(file) ? " · PDF" : "");
  });
}

function isPdf(file) {
  return file.file_path.toLowerCase().endsWith(".pdf");
}

export function receiptTypeSummary(types = []) {
  return PURCHASE_DOC_TYPES.map(type => {
    const count = types.filter(value => value === type).length;
    return count ? `${type} ${count}` : "";
  }).filter(Boolean).join(" · ");
}

export function purchaseQuantityText({ description, qty, unit }) {
  return `${description} ${Number(qty)} ${unitLabel(unit)}`;
}

function splitEventText(detail) {
  const moved = detail.items?.map(purchaseQuantityText).join(" · ");
  const dropped = detail.dropped?.map(purchaseQuantityText).join(" · ");
  const split = detail.to ? `แยกส่วนที่เหลือไป ${detail.to}${moved ? `: ${moved}` : ""}`
    : detail.from ? `แยกมาจาก ${detail.from}` : "";
  return [split, dropped && `ไม่ซื้อแล้ว: ${dropped}`].filter(Boolean).join(" · ");
}

export function eventText(event) {
  const detail = event.detail || {};
  const text = event.action === "split" ? splitEventText(detail) : {
    submit:"ส่งขอ", approve:"ผู้จัดการอนุมัติ", return:`ส่งกลับให้แก้: ${detail.note || ""}`,
    reject:`ไม่อนุมัติ: ${detail.note || ""}`, bought:`ซื้อแล้ว ${formatMoney(detail.total)}`,
    received:"ได้รับของแล้ว", cancel:`ยกเลิก: ${detail.reason || ""}`,
    files:Number(detail.replaced) > 0 ? `เปลี่ยนไฟล์แนบ: ${detail.reason || ""}`
      : `แนบเพิ่ม: ${receiptTypeSummary(detail.types ?? [])}`,
    issue:`จ่ายจากคลัง ${Number(detail.lines) || 0} รายการ${detail.complete ? " · ครบทั้งใบ" : ""}`
  }[event.action];
  return [text && text + (detail.restock ? " (ใบเติมคลัง)" : ""), event.actor_name,
    event.at && timeFormat.format(new Date(event.at))].filter(Boolean).join(" · ");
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

export function splitSourceChip(request) {
  return request.split_from_label
    ? `<span class="chip split-source">ส่วนที่เหลือจาก ${esc(request.split_from_label)}</span>` : "";
}

export function splitDestination(events) {
  return events.find(event => event.action === "split" && UUID.test(event.detail?.to_id) && event.detail.to)?.detail;
}

export function splitLinksMarkup(request, events, route = "?id=") {
  const destination = splitDestination(events);
  const link = (text, id) => `<p class="meta split-link"><a href="${route}${id}">${esc(text)}</a></p>`;
  return (UUID.test(request.split_from) && request.split_from_label
    ? link(`ส่วนที่เหลือจาก ${request.split_from_label}`, request.split_from) : "")
    + (destination ? link(`แยกส่วนที่เหลือไป ${destination.to}`, destination.to_id) : "");
}

export function splitReceiptHint(destination) {
  return destination ? `ได้รับของตามรายการในใบนี้ครบแล้วกดปุ่มนี้ ส่วนที่เหลืออยู่ใน ${destination.to}` : "";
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
  const fromStock = Number(item.qty_from_stock) > 0 ? ` · จากคลัง ${Number(item.qty_from_stock)}` : "";
  const bought = item.qty_bought == null ? "" : ` · ซื้อจริง ${Number(item.qty_bought)}`;
  return `${item.description} × ${Number(item.qty)} ${unit}${price}${fromStock}${bought}`;
}

export function stockFlow(item, forStock) {
  const fromStock = Number(item.qty_from_stock ?? 0);
  const toBuy = (Math.round(Number(item.qty) * 100) - Math.round(fromStock * 100)) / 100;
  const bought = Number(item.qty_bought ?? toBuy);
  return { fromStock, toBuy, bought, intoStock:item.stock_item_id ? bought : 0, toRequester:forStock ? 0 : toBuy };
}

export async function loadStockCatalog() {
  const rows = valueOf(await fetchAllRows(() => sb.rpc("supply_stock"), "item_id"));
  return rows.sort((a, b) => a.name.localeCompare(b.name, "th"));
}

export function sameStockUnit(left, right) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function stockAvailability(row) {
  return `มีในคลัง ${Number(row.balance)} ${row.unit}`;
}

export function itemsMarkup(items, status) {
  if (!items.length) return '<p class="empty">ยังไม่มีรายการของ</p>';
  const list = rows => `<ul class="purchase-items">${rows.map(item => {
    const { fromStock, toBuy } = stockFlow(item);
    const partial = status === "approved" && fromStock > 0
      ? `<div class="meta">ได้รับจากคลังแล้ว ${fromStock} ${esc(unitLabel(item.unit))}${toBuy > 0 ? " · ที่เหลือรอซื้อ" : ""}</div>` : "";
    return `<li>${esc(itemText(item))}${item.is_asset ? ' <span class="chip">ครุภัณฑ์</span>' : ""}${partial}</li>`;
  }).join("")}</ul>`;
  const extra = items.length > 5
    ? `<details><summary>อีก ${items.length - 5} รายการ</summary>${list(items.slice(5))}</details>` : "";
  const { total, missing } = itemsEstimate(items);
  const estimate = [
    items.length > missing ? `ประมาณ ${formatMoney(total)}` : "",
    missing ? `ไม่ระบุราคา ${missing} รายการ` : ""
  ].filter(Boolean).join(" · ");
  return list(items.slice(0, 5)) + extra + `<p class="meta">${estimate}</p>`;
}

export function loadPurchaseEvents(id) {
  return fetchAllRows(() => sb.from("purchase_events").select("*").eq("request_id", id)).then(valueOf);
}

export async function loadDetails(request) {
  const byRequest = (table, order) => fetchAllRows(() => sb.from(table).select("*")
    .eq("request_id", request.id), order).then(valueOf);
  const [items, events, files] = await Promise.all([
    byRequest("purchase_items", ["sort_no","id"]),
    loadPurchaseEvents(request.id),
    request.bought_at ? byRequest("purchase_files", ["uploaded_at","id"]) : []
  ]);
  return { request, items, events, files };
}

export function timelineMarkup(events) {
  return events.length ? `<details><summary>ประวัติการดำเนินการ (${events.length})</summary>
    <ol class="purchase-items">${events.map(event => `<li>${esc(eventText(event))}</li>`).join("")}</ol></details>` : "";
}

export function detailsMarkup({ request, items, events, files, received = [] }, today, canReplaceFiles = false) {
  const cancelled = request.status === "cancelled" && request.cancel_reason;
  const decision = request.status === "rejected" && request.decision_note;
  const note = cancelled || decision;
  const { current, replaced } = receiptGroups(files);
  const receiptList = (rows, offset, old = false) => `<ul class="receipt-list">${receiptLabels(rows).map((label, index) => {
    const file = rows[index];
    return `<li><button type="button" class="ghost" data-receipt="${offset + index}">${esc(label)}</button>
      ${old ? `<p class="meta multiline">${esc([file.replace_reason, file.replaced_by_name,
        timeFormat.format(new Date(file.replaced_at))].filter(Boolean).join(" · "))}</p>` : ""}</li>`;
  }).join("")}</ul>`;
  const bought = request.bought_total == null ? "" : `
    <h3>การจัดซื้อ</h3>
    <p>ยอดซื้อจริง <strong>${formatMoney(request.bought_total)}</strong></p>
    ${request.bought_note ? `<p class="multiline">${esc(request.bought_note)}</p>` : ""}
    ${current.length ? receiptList(current, 0) : ""}
    ${canReplaceFiles ? `<div class="actions"><button type="button" class="ghost" id="replace-receipts">${current.length ? "เปลี่ยน" : "แนบ"}ใบเสร็จ/ใบวางบิล</button></div>` : ""}
    ${replaced.length ? `<details><summary>ไฟล์เดิมที่ถูกแทน (${replaced.length})</summary>${receiptList(replaced, current.length, true)}</details>` : ""}
    ${files.length ? '<p class="notice" data-file-error role="alert" hidden></p>' : ""}`;
  const keptInStock = received.length ? `
    <h3>เก็บเข้าคลังโรงเรียน</h3>
    <ul class="purchase-items">${received.map(move => `<li class="multiline">${esc(
      [`${move.item_name} ${Number(move.qty)} ${move.unit}`, thaiShortDateText(move.move_date), move.created_by_name]
        .filter(Boolean).join(" · ")
    )}</li>`).join("")}</ul>` : "";
  return `
    <p class="chips">${statusChip(request)} ${request.self_approved ? '<span class="chip">อนุมัติใบของตนเอง</span>' : ""}</p>
    ${splitLinksMarkup(request, events)}
    <p class="multiline purpose">${esc(request.purpose)}</p>
    ${neededMarkup(request, today)}
    ${note ? `<p class="notice multiline">${cancelled ? "เหตุผลที่ยกเลิก" : "เหตุผลที่ไม่อนุมัติ"} · ${esc(note)}</p>` : ""}
    ${request.status === "approved" ? `<p class="hint">${request.for_stock ? "ผู้จัดการกำลังจัดซื้อเพื่อเติมคลัง" : "ผู้จัดการอนุมัติแล้ว กำลังจัดซื้อ"}</p>` : ""}
    ${request.status === "issued" ? '<p class="hint">ได้รับของจากคลังแล้ว</p>' : ""}
    <h3>รายการของ</h3>${itemsMarkup(items, request.status)}${bought}${keptInStock}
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
        link.textContent = isPdf(file) ? "เปิด PDF ในแท็บใหม่" : "เปิดภาพขนาดเต็ม";
        body.replaceChildren(link);
        if (!isPdf(file)) {
          const image = document.createElement("img");
          image.src = signedUrl;
          image.alt = label;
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
