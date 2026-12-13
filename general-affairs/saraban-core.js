// ตรรกะทะเบียนและการจัดวางตรารับ/เกษียน ใช้ร่วมกันทั้งจอและ PDF
export const STATUS_TEXT = {
  waiting: "รอ ผอ. สั่งการ",
  assigned: "กำลังดำเนินการ",
  closed: "ปิดเรื่อง",
  cancelled: "ยกเลิก"
};
export const SPEEDS = ["ปกติ", "ด่วน", "ด่วนมาก", "ด่วนที่สุด"];
export const FILES = "saraban-files";
export const SIGNATURES = "saraban-signatures";
export const MAX_FILE = 20 * 1024 ** 2;
export const MAX_SIGNATURE = 1024 ** 2;
export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const DAY = 86400000;
const ZONE = "Asia/Bangkok";
const isoFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, dateStyle:"short" });
const shortFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: ZONE, day:"numeric", month:"short", year:"2-digit"
});
const timeFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: ZONE, hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});

export function todayInBangkok(value = new Date()) { return isoFormatter.format(new Date(value)); }
export function thaiDate(value) { return value ? shortFormatter.format(new Date(value)) : "—"; }
export function thaiTime(value) { return timeFormatter.format(new Date(value)); }
export function thaiDateTime(value) { return value ? `${thaiDate(value)} · ${thaiTime(value)} น.` : "—"; }
export function dayBoundary(date) { return `${date}T00:00:00+07:00`; }
export function offsetDay(date, days) {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}
export function regLabel(r) { return `${r.reg_no}/${r.reg_year}`; }
export function viewHref(id) { return `saraban-view.html?id=${encodeURIComponent(id)}`; }

export function practiceText(receipt, order, assignees = []) {
  if (receipt.status === "cancelled") return `ยกเลิก: ${receipt.cancel_reason}`;
  if (order?.kind === "know") return "ผอ. ทราบ";
  if (order?.kind === "assign") {
    return "มอบ " + [...assignees].sort((a,b) => a.sort_no - b.sort_no).map(a => a.staff_name).join(", ");
  }
  return STATUS_TEXT[receipt.status] || "";
}
export function statusText(receipt, assignees = []) {
  if (receipt.status !== "assigned") return STATUS_TEXT[receipt.status] || "";
  return `กำลังดำเนินการ (รายงานแล้ว ${assignees.filter(row => row.reported_at).length}/${assignees.length})`;
}
export function assignmentText(assignment) {
  if (assignment.reported_at) return "✓ รายงานผลแล้ว";
  return assignment.acknowledged_at ? "กำลังดำเนินการ" : "● รอรับทราบ";
}

function dueDays(due, today) { return (Date.parse(due) - Date.parse(today)) / DAY; }
export function dueState(due, today, reported = false) {
  if (!due || reported) return null;
  const days = dueDays(due, today);
  return days < 0 ? "late" : days <= 3 ? "soon" : null;
}
export function dueText(due, today) {
  const days = dueDays(due, today);
  if (days < 0) return `เลยกำหนด ${-days} วัน`;
  return days === 0 ? "ครบกำหนดวันนี้" : `เหลือ ${days} วัน`;
}
export function incomingPath(id = crypto.randomUUID()) { return `in/${id.toLowerCase()}.pdf`; }
export function reportPath(receipt, staff, ext, id = crypto.randomUUID()) {
  return `report/${receipt}/${staff}/${id}.${ext}`.toLowerCase();
}
export function signaturePath(staff, id = crypto.randomUUID()) {
  return `${staff}/${id}.png`.toLowerCase();
}
export async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}
export function html(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
}
export function valueOf(result) {
  if (result.error) throw result.error;
  return result.data;
}
export function userError(error, fallback) {
  const message = String(error?.message || "");
  return /[\u0e01-\u0e5b]/.test(message) ? message : fallback;
}

export async function getRoles(sb) {
  const results = await Promise.all([sb.rpc("saraban_is_clerk"), sb.rpc("saraban_is_director")]);
  return { isClerk: !!valueOf(results[0]), isDirector: !!valueOf(results[1]) };
}
export async function schoolName(sb) {
  const row = valueOf(await sb.from("app_settings").select("value").eq("key", "receipt_school_name").maybeSingle());
  return row?.value?.trim() || "ตรารับหนังสือ";
}
export async function fileBytes(sb, bucket, path) {
  return (await valueOf(await sb.storage.from(bucket).download(path)).arrayBuffer());
}
export async function uploadAndSave(sb, bucket, path, file, contentType, save) {
  const storage = sb.storage.from(bucket);
  valueOf(await storage.upload(path, file, { contentType }));
  try {
    return valueOf(await save());
  } catch (error) {
    // SQL อนุญาตให้เก็บกวาดเฉพาะไฟล์ที่ยังไม่ผูก ถ้าคำขอสำเร็จไปแล้วไฟล์จะยังอยู่
    try { await storage.remove([path]); } catch { /* แสดงข้อผิดพลาดเดิมให้ผู้ใช้ลองใหม่ */ }
    throw error;
  }
}
export function attachmentType(file) {
  const types = { "application/pdf":"pdf", "image/png":"png", "image/jpeg":"jpg" };
  return types[file.type] || (file.type ? null : ({ pdf:"pdf", png:"png", jpg:"jpg", jpeg:"jpg" })[file.name.split(".").pop()?.toLowerCase()]);
}
export function openFileTab() {
  const tab = window.open("", "_blank");
  if (!tab) throw new Error("เบราว์เซอร์ปิดกั้นแท็บใหม่ โปรดอนุญาตแล้วกดเปิดอีกครั้ง");
  tab.opener = null;
  const status = tab.document.createElement("p");
  status.textContent = "กำลังเปิดไฟล์…";
  tab.document.body?.append(status);
  return tab;
}

export function fieldError(field, messageId, message = "") {
  const note = document.getElementById(messageId);
  note.textContent = message;
  note.hidden = !message;
  if (message) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
}
export function makeToast(box) {
  let timer;
  return (message, ok = true) => {
    clearTimeout(timer);
    box.className = `toast ${ok ? "ok" : "err"}`;
    box.textContent = message;
    box.hidden = false;
    timer = setTimeout(() => { box.hidden = true; }, ok ? 4500 : 6500);
  };
}
export function wireCancel(dialog, onCancel) {
  const form = dialog.querySelector("form");
  const reason = form.elements.reason;
  const errorBox = dialog.querySelector("[role=alert]");
  let receipt;
  let busy = false;
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.querySelector("[data-dismiss]").addEventListener("click", () => dialog.close());
  reason.addEventListener("input", () => fieldError(reason, errorBox.id));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const text = reason.value.trim();
    if (!text) {
      fieldError(reason, errorBox.id, "ระบุเหตุผลที่ยกเลิก");
      reason.focus();
      return;
    }
    busy = true;
    const button = form.querySelector("[type=submit]");
    const controls = [...form.elements];
    controls.forEach(control => { control.disabled = true; });
    button.textContent = "กำลังยกเลิก…";
    try {
      await onCancel(receipt, text);
      dialog.close();
    } catch (error) {
      fieldError(reason, errorBox.id, userError(error, "ยกเลิกไม่สำเร็จ ลองยืนยันอีกครั้ง"));
    } finally {
      busy = false;
      controls.forEach(control => { control.disabled = false; });
      button.textContent = "ยืนยันยกเลิก";
    }
  });
  return row => {
    receipt = row;
    form.reset();
    fieldError(reason, errorBox.id);
    dialog.querySelector("[data-cancel-effect]").textContent =
      `เลขรับ ${regLabel(row)} จะถูกข้าม ไม่นำกลับมาใช้ ระบบเก็บเหตุผลและประวัติการยกเลิก`;
    dialog.showModal();
  };
}

export const RECEIVE_BOX = { x:.70, y:.03, width:.26, height:.17 };
const ORDER_WIDTH = .46;
const ORDER_HEIGHT = .28;
const clamp = (value, max) => Math.min(max, Math.max(0, Number(value) || 0));
export function stampPlacement(page, x, y) {
  let left = clamp(x, 1 - ORDER_WIDTH);
  let top = clamp(y, 1 - ORDER_HEIGHT);
  const reasons = [];
  if (Math.abs(left - x) > 1e-9 || Math.abs(top - y) > 1e-9) reasons.push("ปรับกรอบให้อยู่ในขอบกระดาษ");
  const clearLeft = .69 - ORDER_WIDTH;
  const clearTop = .21;
  if (Number(page) === 1 && left > clearLeft + 1e-9 && top < clearTop) {
    if (left - clearLeft < clearTop - top) left = clearLeft;
    else top = clearTop;
    reasons.push("ขยับกรอบเพื่อเว้นที่ให้ตรารับ");
  }
  return { x:left, y:top, width:ORDER_WIDTH, height:ORDER_HEIGHT, message:reasons.join(" · ") };
}

let pdfjsPromise;
let pdfLibPromise;
async function loadPdfJs() {
  return pdfjsPromise ??= import("https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.mjs")
    .then(module => {
      module.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.mjs";
      return module;
    }).catch(error => { pdfjsPromise = null; throw error; });
}
async function loadPdfLib() {
  return pdfLibPromise ??= import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.esm.min.js")
    .catch(error => { pdfLibPromise = null; throw error; });
}
export async function openPdf(bytes) {
  const pdfjs = await loadPdfJs();
  // PDF.js อาจโอน buffer เข้า worker จึงส่งสำเนาเพื่อให้ต้นฉบับพร้อมใช้กับ SHA และฉบับพิมพ์
  const task = pdfjs.getDocument({ data:new Uint8Array(bytes).slice(), isEvalSupported:false });
  try { return await task.promise; }
  catch (error) {
    await task.destroy().catch(() => {});
    throw new Error(error.name === "PasswordException"
      ? "PDF นี้มีรหัสผ่าน กรุณาเลือก PDF ที่เปิดได้โดยไม่ใช้รหัสผ่าน"
      : "เปิด PDF ไม่ได้ กรุณาดาวน์โหลดไฟล์ใหม่แล้วเลือกอีกครั้ง");
  }
}
export function closePdf(pdf) { return pdf.loadingTask.destroy(); }
export async function renderPreview(canvas, pdfBytes, page) {
  const ownsDocument = !pdfBytes.getPage;
  const pdf = ownsDocument ? await openPdf(pdfBytes) : pdfBytes;
  try {
    const sheet = await pdf.getPage(page);
    const size = sheet.getViewport({ scale:1 });
    const viewport = sheet.getViewport({ scale: Math.min(2.5, 1600 / Math.max(size.width, size.height)) });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await sheet.render({ canvas, canvasContext:canvas.getContext("2d"), viewport }).promise;
    return size;
  } finally {
    if (ownsDocument) await closePdf(pdf);
  }
}

const segmentWords = new Intl.Segmenter("th", { granularity:"word" });
const segmentLetters = new Intl.Segmenter("th", { granularity:"grapheme" });
function wrapText(ctx, text, width) {
  return text.split(/\r?\n/).flatMap(paragraph => {
    const lines = [];
    let line = "";
    for (const { segment } of segmentWords.segment(paragraph)) {
      if (ctx.measureText(line + segment).width <= width) {
        line += segment;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = segment.trimStart();
      if (ctx.measureText(line).width <= width) continue;
      const letters = line;
      line = "";
      for (const { segment:letter } of segmentLetters.segment(letters)) {
        if (line && ctx.measureText(line + letter).width > width) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    lines.push(line.trimEnd());
    return lines;
  });
}

async function drawStamp(pageSize, box, rows, { image = null, centered = false, fontSize = 13 } = {}) {
  const width = pageSize.width * box.width;
  const maxHeight = pageSize.height * box.height;
  const base = Math.min(pageSize.width / 595, pageSize.height / 595);
  const padding = Math.min(9 * base, maxHeight / 12);
  const fontSample = rows.map(row => row.text).join(" ").slice(0, 1000) || "ตรารับ";
  await Promise.all([400, 600].map(weight => document.fonts.load(`${weight} 16px Sarabun`, fontSample)));
  const canvas = document.createElement("canvas");
  const scale = 3;
  const ctx = canvas.getContext("2d");
  const textWidth = width - padding * 2;
  let size = fontSize * base;
  let height, lines, lineHeight, imageHeight;
  for (;;) {
    lineHeight = size * 1.55;
    imageHeight = image ? Math.min(27 * base, size * 2.4) : 0;
    lines = rows.flatMap(row => {
      if (row.image) return [{ image:true }];
      ctx.font = `${row.bold ? 600 : 400} ${size}px Sarabun, sans-serif`;
      return wrapText(ctx, row.text, textWidth).map(text => ({ ...row, text }));
    });
    height = padding * 2 + lines.reduce((sum, line) => sum + (line.image ? imageHeight : lineHeight), 0);
    if (height <= maxHeight) break;
    size *= .9;
  }
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  ctx.scale(canvas.width / width, canvas.height / height);
  const style = getComputedStyle(document.documentElement);
  ctx.fillStyle = style.getPropertyValue("--white").trim();
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = ctx.fillStyle = style.getPropertyValue("--blue").trim();
  ctx.lineWidth = 1.2 * base;
  const edge = ctx.lineWidth / 2;
  ctx.strokeRect(edge, edge, width - edge * 2, height - edge * 2);
  let y = padding;
  for (const line of lines) {
    if (line.image) {
      if (image) {
        const ratio = Math.min(textWidth * .55 / image.naturalWidth, imageHeight / image.naturalHeight);
        const w = image.naturalWidth * ratio, h = image.naturalHeight * ratio;
        ctx.drawImage(image, (width - w) / 2, y + (imageHeight - h) / 2, w, h);
      }
      y += imageHeight;
    } else {
      ctx.font = `${line.bold ? 600 : 400} ${size}px Sarabun, sans-serif`;
      ctx.textAlign = centered || line.center ? "center" : "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(line.text, centered || line.center ? width / 2 : padding, y + lineHeight * .70);
      y += lineHeight;
    }
  }
  return { canvas, box:{ ...box, height:height / pageSize.height } };
}

export function drawReceiveStamp(pageSize, receipt) {
  return drawStamp(pageSize, RECEIVE_BOX, [
    { text:receipt.schoolName || "ตรารับหนังสือ", bold:true },
    { text:`เลขรับ ${receipt.reg_no ? regLabel(receipt) : "…"}`, bold:true },
    { text:`วันที่ ${thaiDate(receipt.received_at)}` },
    { text:receipt.received_at ? `เวลา ${thaiTime(receipt.received_at)} น.` : "เวลา —" }
  ], { centered:true, fontSize:11 });
}
export function drawOrderStamp(pageSize, receipt, order, assignees, image) {
  const people = order.kind === "assign"
    ? [...assignees].sort((a,b) => a.sort_no - b.sort_no)
      .map((person,i) => ({ text:`${i + 1}. ${person.staff_name} ดำเนินการ` })) : [];
  return drawStamp(pageSize, stampPlacement(receipt.stamp_page, receipt.stamp_x, receipt.stamp_y), [
    { text:order.order_text || "ข้อความเกษียน", bold:true },
    ...people,
    ...(image ? [{ image:true, text:"" }] : []),
    { text:`(${order.director_name})`, center:true },
    { text:`${order.director_position} · ${thaiDate(order.ordered_at)}`, center:true }
  ], { image });
}
export async function decodeImage(bytes, type = "") {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    return image;
  } finally { URL.revokeObjectURL(url); }
}
export async function signaturePng(file) {
  const img = await decodeImage(await file.arrayBuffer(), file.type);
  const ratio = Math.min(1, 1100 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob || blob.size > MAX_SIGNATURE) reject(new Error("รูป PNG ที่ได้เกิน 1 MB กรุณาเลือกรูปขนาดเล็กลง"));
    else resolve(blob);
  }, "image/png"));
}

// แปลงมุมซ้ายบนของภาพบนจอเป็นมุมซ้ายล่างของภาพในพิกัด PDF รวมหน้าที่หมุนและครอป
export function pdfStampGeometry(page, box) {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  let x = Math.max(media.x, crop.x), y = Math.max(media.y, crop.y);
  let w = Math.min(media.x + media.width, crop.x + crop.width) - x;
  let h = Math.min(media.y + media.height, crop.y + crop.height) - y;
  if (w <= 0 || h <= 0) ({ x, y, width:w, height:h } = media);
  const angle = (page.getRotation().angle % 360 + 360) % 360;
  const size = angle % 180 ? { width:h, height:w } : { width:w, height:h };
  if (!box) return size;
  const left = size.width * box.x, bottom = size.height * (box.y + box.height);
  const origin = {
    0:[x + left, y + h - bottom], 90:[x + bottom, y + left],
    180:[x + w - left, y + bottom], 270:[x + w - bottom, y + h - left]
  }[angle];
  return { x:origin[0], y:origin[1], width:size.width * box.width, height:size.height * box.height, angle };
}
export async function buildStampedPdf(originalBytes, receipt, order, assignees, signatureBytes) {
  const { PDFDocument, degrees } = await loadPdfLib();
  const pdf = await PDFDocument.load(originalBytes);
  const receivePage = pdf.getPage(0);
  const receive = await drawReceiveStamp(pdfStampGeometry(receivePage), receipt);
  async function embed(page, stamp) {
    const png = await pdf.embedPng(stamp.canvas.toDataURL("image/png"));
    const { angle, ...geometry } = pdfStampGeometry(page, stamp.box);
    page.drawImage(png, { ...geometry, rotate:degrees(angle) });
  }
  await embed(receivePage, receive);
  if (order) {
    const page = pdf.getPage(receipt.stamp_page - 1);
    const image = signatureBytes ? await decodeImage(signatureBytes) : null;
    const stamp = await drawOrderStamp(pdfStampGeometry(page), receipt, order, assignees, image);
    await embed(page, stamp);
  }
  return pdf.save();
}

// แยกภาพหน้าเอกสารกับชั้นตราเพื่ออัปเดตเกษียนสดโดยไม่วาด PDF ซ้ำ
export function pdfViewer(root) {
  const paper = root.querySelector(".pdf-paper");
  const overlay = root.querySelector(".pdf-overlays");
  const status = root.querySelector("[data-pdf-status]");
  const pages = root.querySelector("[data-pdf-pages]");
  const pageInput = root.querySelector("[data-pdf-page]");
  const previous = root.querySelector("[data-pdf-prev]");
  const next = root.querySelector("[data-pdf-next]");
  let documentPdf, size, painter, page = 1, generation = 0, paintGeneration = 0;
  let changePage = () => {};

  function loading(message) {
    paper.hidden = true;
    paper.querySelector("canvas")?.remove();
    pages.hidden = true;
    overlay.replaceChildren();
    status.textContent = message;
  }
  async function refresh() {
    if (!size || paper.hidden || !painter) return;
    const version = ++paintGeneration;
    const stamps = await painter(size, page);
    if (version !== paintGeneration) return;
    overlay.replaceChildren(...stamps.filter(Boolean).map(({ canvas, box }) => {
      Object.assign(canvas.style, {
        left:`${box.x * 100}%`, top:`${box.y * 100}%`, width:`${box.width * 100}%`, height:`${box.height * 100}%`
      });
      return canvas;
    }));
  }
  async function show(number) {
    if (!documentPdf) return;
    const version = ++generation;
    ++paintGeneration;
    size = null;
    page = Math.min(documentPdf.numPages, Math.max(1, Number(number) || 1));
    pageInput.value = page;
    previous.disabled = page <= 1;
    next.disabled = page >= documentPdf.numPages;
    status.textContent = `กำลังเปิดหน้า ${page}…`;
    changePage(page);
    try {
      const canvas = document.createElement("canvas");
      const viewport = await renderPreview(canvas, documentPdf, page);
      if (version !== generation) return;
      size = viewport;
      paper.querySelector("canvas")?.remove();
      paper.prepend(canvas);
      paper.hidden = false;
      status.textContent = `หน้า ${page} / ${documentPdf.numPages}`;
      await refresh();
    } catch {
      if (version === generation) {
        paper.hidden = true;
        status.textContent = "แสดงตัวอย่างหน้านี้ไม่ได้ ลองเลือกหน้าอีกครั้ง";
      }
    }
  }
  previous.addEventListener("click", () => void show(page - 1));
  next.addEventListener("click", () => void show(page + 1));
  pageInput.addEventListener("change", () => void show(Math.trunc(Number(pageInput.value))));
  return {
    paper, refresh, show,
    get page() { return page; },
    onPage(listener) { changePage = listener; },
    clear(message) {
      ++generation;
      ++paintGeneration;
      documentPdf = size = null;
      loading(message);
    },
    set(pdf, initial, paint) {
      loading("กำลังเปิดหนังสือ…");
      documentPdf = pdf;
      painter = paint;
      pageInput.max = pdf.numPages;
      pages.hidden = pdf.numPages <= 1;
      return show(initial);
    }
  };
}
