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
export const VIEW_SOURCES = ["order", "register", "receive", "mywork"];
export function viewHref(id, from) {
  const source = VIEW_SOURCES.includes(from) ? `&from=${from}` : "";
  return `saraban-view.html?id=${encodeURIComponent(id)}${source}`;
}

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

const RECEIPT_TYPES = {
  pdf: { mime:"application/pdf", icon:"file-text", label:"PDF" },
  jpg: { mime:"image/jpeg", icon:"image", label:"รูป" },
  png: { mime:"image/png", icon:"image", label:"รูป" },
  doc: { mime:"application/msword", icon:"file-text", label:"Word", download:true },
  docx: { mime:"application/vnd.openxmlformats-officedocument.wordprocessingml.document", icon:"file-text", label:"Word", download:true },
  xls: { mime:"application/vnd.ms-excel", icon:"file-spreadsheet", label:"Excel", download:true },
  xlsx: { mime:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", icon:"file-spreadsheet", label:"Excel", download:true }
};
const ATTACH_BATCH = 20;
const ATTACH_TOTAL = 30;
const receiptExtension = name => name.match(/\.([^.]+)$/)?.[1].toLowerCase().replace(/^jpeg$/, "jpg");
const receiptType = name => Object.hasOwn(RECEIPT_TYPES, receiptExtension(name)) ? RECEIPT_TYPES[receiptExtension(name)] : null;
const fileSize = size => size >= 1024 ** 2 ? `${(size / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB`;

const fileIcons = {
  "file-text": '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  "file-spreadsheet": '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8v6H8zm4 0v6m-4-3h8"/>'
};
function attachmentDetails(name, size, type) {
  return `<strong>${html(name)}</strong>
    <span class="meta"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">${fileIcons[type?.icon || "file-text"]}</svg>
    ${type?.label || "ไฟล์"} · ${fileSize(size)}</span>`;
}

export function receiptAttachmentPicker(root, { id, canPromote = () => false, onPromote, onChange = () => {} }) {
  root.innerHTML = `<div class="field">
    <label for="${id}" data-label>ไฟล์แนบ (ถ้ามี)</label>
    <input type="file" id="${id}" multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" aria-describedby="${id}-help ${id}-error">
    <p id="${id}-help" class="hint">รายละเอียด ประกาศ แบบฟอร์ม · PDF รูป Word Excel · ไฟล์ละไม่เกิน 20 MB</p>
    <p id="${id}-error" class="error" role="alert" hidden></p>
    <p class="hint" role="status" data-count></p>
    <ol class="receipt-files" aria-label="ไฟล์แนบที่เลือก"></ol>
  </div>`;
  const input = root.querySelector("input");
  const list = root.querySelector("ol");
  const count = root.querySelector("[data-count]");
  const label = root.querySelector("[data-label]");
  const selected = [];
  let attachedCount = 0;
  let promoting = false;
  const limit = () => Math.min(ATTACH_BATCH, ATTACH_TOTAL - attachedCount);
  const showError = message => fieldError(input, `${id}-error`, message);
  function render() {
    list.innerHTML = selected.map((file,index) => {
      const type = receiptType(file.name);
      const action = (name, actionName, disabled = false) =>
        `<button type="button" class="ghost" data-action="${actionName}"
          aria-label="${name} ${html(file.name)}" ${disabled ? "disabled" : ""}>${name}</button>`;
      return `<li class="entry" data-index="${index}">${attachmentDetails(file.name, file.size, type)}
        <div class="actions">
          ${action("ขึ้น", "up", index === 0)}
          ${action("ลง", "down", index === selected.length - 1)}
          ${action("เอาออก", "remove")}
          ${type?.label === "PDF" && !promoting && canPromote() ? action("ใช้เป็นไฟล์หลัก", "main") : ""}
        </div></li>`;
    }).join("");
    list.hidden = !selected.length;
    const summary = limit() > 0
      ? `เลือกแล้ว ${selected.length}/${limit()} ไฟล์`
      : "หนังสือฉบับนี้มีไฟล์แนบครบ 30 ไฟล์แล้ว";
    if (summary !== count.textContent) count.textContent = summary;
    input.disabled = limit() === 0;
    onChange(selected.length);
  }
  input.addEventListener("change", () => {
    const rejected = [];
    for (const file of input.files) {
      let reason;
      if (!receiptType(file.name)) reason = "รองรับ PDF รูป JPG/PNG Word และ Excel";
      else if (!file.size || file.size > MAX_FILE) reason = "ขนาดต้องมากกว่า 0 และไม่เกิน 20 MB";
      else if ([...file.name.trim()].length > 200) reason = "ชื่อไฟล์ต้องไม่เกิน 200 ตัวอักษร";
      else if (selected.some(saved => saved.name === file.name && saved.size === file.size)) reason = "เลือกไฟล์นี้ไว้แล้ว";
      else if (selected.length >= limit()) reason = `เลือกเพิ่มได้ครั้งละไม่เกิน ${limit()} ไฟล์`;
      else selected.push(file);
      if (reason) rejected.push(`${file.name} (${reason})`);
    }
    input.value = "";
    showError(rejected.join(" · "));
    render();
  });
  list.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");
    if (!button || promoting) return;
    const index = Number(button.closest("li").dataset.index);
    const action = button.dataset.action;
    const file = selected[index];
    let next = index;
    if (action === "main") {
      promoting = true;
      if (await onPromote(file) && selected.includes(file)) selected.splice(selected.indexOf(file), 1);
      promoting = false;
      render();
      return;
    }
    if (action === "remove") selected.splice(index, 1);
    else {
      next += action === "up" ? -1 : 1;
      [selected[index], selected[next]] = [selected[next], selected[index]];
    }
    showError("");
    render();
    const row = list.children[Math.min(next, selected.length - 1)];
    (row?.querySelector(`[data-action="${action}"]:not(:disabled)`) || row?.querySelector("[data-action=remove]") || input).focus();
  });
  render();
  return {
    get files() { return [...selected]; },
    render,
    reset() { selected.length = 0; input.value = ""; showError(""); render(); },
    setAttached(count, editing = true) {
      attachedCount = count;
      label.textContent = editing ? "เพิ่มไฟล์แนบ" : "ไฟล์แนบ (ถ้ามี)";
      render();
    }
  };
}

// ใช้ UUID ใหม่ทุกรอบและเก็บกวาดไฟล์ที่ยังไม่ผูกเมื่ออัปโหลดหรือบันทึกไม่สำเร็จ
export async function uploadReceiptFiles(sb, { main, files, progress, save }) {
  const storage = sb.storage.from(FILES);
  const paths = [];
  const attachments = [];
  const total = files.length + Number(Boolean(main));
  async function upload(path, file, mime) {
    progress(`อัปโหลด ${paths.length + 1}/${total} · ${file.name}`);
    paths.push(path);
    // Supabase ส่ง Blob เป็น multipart จึงกำหนด MIME ที่ตัว Blob ด้วย
    valueOf(await storage.upload(path, new Blob([file], { type:mime }), { contentType:mime }));
  }
  try {
    progress("กำลังตรวจไฟล์…");
    for (const file of files) {
      const ext = receiptExtension(file.name);
      const name = file.name.trim();
      const sha256 = await sha256Hex(await file.arrayBuffer());
      const path = `att/${crypto.randomUUID()}.${ext}`;
      attachments.push({ path, name, sha256, size:file.size });
    }
    if (main) await upload(main.path, main.file, "application/pdf");
    for (const [index, file] of files.entries()) {
      await upload(attachments[index].path, file, receiptType(file.name).mime);
    }
    return valueOf(await save(attachments));
  } catch (error) {
    if (paths.length) {
      // ถ้าฐานผูกไฟล์แล้วแต่คำตอบขาดหาย นโยบาย Storage จะกันการลบไว้
      try { await storage.remove(paths); } catch { /* แสดงข้อผิดพลาดเดิม */ }
    }
    throw error;
  }
}

export function addReceiptAttachments(sb, id, files, progress) {
  return uploadReceiptFiles(sb, { files, progress, save: attachments => {
    progress("กำลังบันทึกไฟล์แนบ…");
    return sb.rpc("saraban_add_attachments", { p_receipt:id, p_files:attachments });
  }});
}

export function receiptAttachmentList(root, sb, onChange = () => {}) {
  root.innerHTML = `<h3 hidden></h3><ol class="receipt-files" hidden></ol>
    <p class="hint" role="status"></p><p class="error" role="alert" hidden></p>
    <button type="button" class="ghost" data-retry-attachments hidden>ลองโหลดไฟล์แนบอีกครั้ง</button>`;
  const heading = root.querySelector("h3");
  const list = root.querySelector("ol");
  const status = root.querySelector("[role=status]");
  const errorBox = root.querySelector("[role=alert]");
  const retry = root.querySelector("[data-retry-attachments]");
  let id, request = 0, rows = [];
  function showError(message = "") {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }
  async function load(receiptId) {
    const current = ++request;
    id = receiptId;
    rows = [];
    heading.hidden = list.hidden = retry.hidden = true;
    list.innerHTML = "";
    showError();
    status.textContent = id ? "กำลังโหลดไฟล์แนบ…" : "";
    onChange(id ? null : 0);
    if (!id) return;
    try {
      const files = valueOf(await sb.from("saraban_attachments").select("id,file_path,file_name,file_size")
        .eq("receipt_id", id).order("sort_no"));
      if (current !== request) return;
      rows = files;
      heading.textContent = `ไฟล์แนบ (${rows.length})`;
      heading.hidden = list.hidden = !rows.length;
      list.innerHTML = rows.map(file => {
        const type = receiptType(file.file_path);
        const action = type?.download ? "ดาวน์โหลด" : "เปิด";
        return `<li class="entry">${attachmentDetails(file.file_name, file.file_size, type)}
          <button class="ghost" type="button" data-file="${file.id}" aria-label="${action} ${html(file.file_name)}">${action}</button></li>`;
      }).join("");
      onChange(rows.length);
    } catch (error) {
      if (current !== request) return;
      showError(userError(error, "โหลดไฟล์แนบไม่ได้ ตรวจการเชื่อมต่อแล้วลองอีกครั้ง"));
      retry.hidden = false;
    } finally {
      if (current === request) status.textContent = "";
    }
  }
  retry.addEventListener("click", () => void load(id));
  list.addEventListener("click", async event => {
    const button = event.target.closest("[data-file]");
    if (!button) return;
    const file = rows.find(row => row.id === button.dataset.file);
    const download = receiptType(file.file_path)?.download;
    const label = button.textContent;
    const current = request;
    let tab;
    showError();
    try {
      tab = openFileTab();
      button.disabled = true;
      button.textContent = download ? "กำลังดาวน์โหลด…" : "กำลังเปิด…";
      const signed = valueOf(await sb.storage.from(FILES).createSignedUrl(file.file_path, 300,
        download ? { download:file.file_name } : {}));
      const url = new URL(signed.signedUrl);
      if (download) {
        // SDK เข้ารหัส URL ทั้งเส้นหลังสร้าง query จึงตั้งชื่อไฟล์ใหม่ให้ URL เข้ารหัสเพียงชั้นเดียว
        url.searchParams.set("download", file.file_name);
        tab.document.body.textContent = "ส่งคำขอดาวน์โหลดแล้ว ปิดแท็บนี้ได้";
      }
      tab.location.replace(url.href);
    } catch (error) {
      tab?.close();
      if (current === request) showError(userError(error, "เปิดไฟล์แนบไม่ได้ ตรวจการเชื่อมต่อแล้วลองอีกครั้ง"));
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
  return { load };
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
export function receiveBox(receipt) {
  if (receipt?.receive_x == null || receipt?.receive_y == null) return RECEIVE_BOX;
  return {
    ...RECEIVE_BOX,
    x:clamp(receipt.receive_x, 1 - RECEIVE_BOX.width),
    y:clamp(receipt.receive_y, 1 - RECEIVE_BOX.height)
  };
}

function placeBox(x, y, { width, height }, obstacle, label) {
  const maxX = 1 - width;
  const maxY = 1 - height;
  let left = clamp(x, maxX);
  let top = clamp(y, maxY);
  const reasons = [];
  if (Math.abs(left - x) > 1e-9 || Math.abs(top - y) > 1e-9) reasons.push("ปรับกรอบให้อยู่ในขอบกระดาษ");
  if (obstacle) {
    const gap = .01;
    const before = obstacle.x - width - gap;
    const after = obstacle.x + obstacle.width + gap;
    const above = obstacle.y - height - gap;
    const below = obstacle.y + obstacle.height + gap;
    if (left > before + 1e-9 && left < after - 1e-9 && top > above + 1e-9 && top < below - 1e-9) {
      const places = [
        [before, top], [left, below], [after, top], [left, above]
      ].filter(([x,y]) => x >= 0 && x <= maxX && y >= 0 && y <= maxY);
      places.sort(([ax,ay], [bx,by]) => Math.hypot(ax - left, ay - top) - Math.hypot(bx - left, by - top));
      [left, top] = places[0];
      reasons.push(`ขยับกรอบเพื่อเว้นที่ให้${label}`);
    }
  }
  return { x:left, y:top, width, height, message:reasons.join(" · ") };
}

export function stampPlacement(page, x, y, receipt, size = { width:ORDER_WIDTH, height:ORDER_HEIGHT }) {
  return placeBox(x, y, size, Number(page) === 1 ? receiveBox(receipt) : null, "ตรารับ");
}

export function receivePlacement(x, y, stamp) {
  return placeBox(x, y, RECEIVE_BOX, Number(stamp.page) === 1 ? stamp : null, "กรอบเกษียน");
}

export function stampPositionText(label, page, box) {
  return `${label} หน้า ${page} · จากซ้าย ${Math.round(box.x * 100)}% · จากบน ${Math.round(box.y * 100)}%`;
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

async function drawStamp(pageSize, box, rows, { image = null, centered = false, fontSize = 13, place } = {}) {
  const maxHeight = pageSize.height * box.height;
  const base = Math.min(pageSize.width / 595, pageSize.height / 595);
  const padding = Math.min(9 * base, maxHeight / 12);
  const fontSample = rows.map(row => row.text).join(" ").slice(0, 1000) || "ตรารับ";
  await Promise.all([400, 600].map(weight => document.fonts.load(`${weight} 16px Sarabun`, fontSample)));
  const canvas = document.createElement("canvas");
  const scale = 3;
  const ctx = canvas.getContext("2d");
  let width = pageSize.width * box.width;
  if (place) {
    // วัดด้วยหน่วยของ PDF เพื่อให้ตัวอย่างและไฟล์พิมพ์มีขนาดเท่ากัน
    const widths = rows.filter(row => !row.image).flatMap(row => {
      ctx.font = `${row.bold ? 600 : 400} ${fontSize * base}px Sarabun, sans-serif`;
      return row.text.split(/\r?\n/).map(line => ctx.measureText(line).width);
    });
    const signatureWidth = image ? Math.min(54, fontSize * 4.8) * base * image.naturalWidth / image.naturalHeight : 0;
    width = Math.min(width, Math.max(.26 * pageSize.width, Math.max(signatureWidth, ...widths) + padding * 2));
  }
  const textWidth = width - padding * 2;
  let size = fontSize * base;
  let height, lines, lineHeight, imageHeight;
  for (;;) {
    lineHeight = size * 1.55;
    imageHeight = image ? Math.min(54 * base, size * 4.8) : 0;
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
        const ratio = Math.min(textWidth * .80 / image.naturalWidth, imageHeight / image.naturalHeight);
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
  const dimensions = { width:width / pageSize.width, height:height / pageSize.height };
  return { canvas, box:place ? place(dimensions) : { ...box, ...dimensions } };
}

export function drawReceiveStamp(pageSize, receipt) {
  return drawStamp(pageSize, receiveBox(receipt), [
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
  return drawStamp(pageSize, { width:ORDER_WIDTH, height:ORDER_HEIGHT }, [
    { text:order.order_text || "ข้อความเกษียน", bold:true },
    ...people,
    ...(image ? [{ image:true, text:"" }] : []),
    { text:`(${order.director_name})`, center:true },
    { text:`${order.director_position} · ${thaiDate(order.ordered_at)}`, center:true }
  ], { image, place:size => stampPlacement(receipt.stamp_page, receipt.stamp_x, receipt.stamp_y, receipt, size) });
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
  let changePage = () => {}, afterPaint = () => {};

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
    afterPaint(stamps);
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
      overlay.replaceChildren();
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
    get ready() { return Boolean(size && !paper.hidden); },
    onPage(listener) { changePage = listener; },
    onPaint(listener) { afterPaint = listener; },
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
