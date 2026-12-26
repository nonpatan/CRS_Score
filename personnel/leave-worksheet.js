import { openFileTab, valueOf } from "../general-affairs/saraban-core.js?v=20261215-2";

export const WORKSHEET_BUCKET = "staff-worksheets";
export const WORKSHEET_MAX_BYTES = 10 * 1024 * 1024;
export const WORKSHEET_ACCEPT = "application/pdf,image/jpeg,image/png,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.jpg,.jpeg,.png,.docx";

const MIME_TO_EXT = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx"
};

const EXT_TO_MIME = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  png: "image/png",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

const NAME_EXT = {
  pdf: "pdf",
  jpg: "jpg",
  jpeg: "jpg",
  png: "png",
  docx: "docx"
};

export function worksheetExt(file) {
  if (!file) return null;
  const mime = String(file.type || "").trim().toLowerCase();
  if (mime) return MIME_TO_EXT[mime] || null;
  const match = /\.([a-z0-9]+)$/i.exec(String(file.name || "").trim());
  return match ? (NAME_EXT[match[1].toLowerCase()] || null) : null;
}

export function worksheetMime(file) {
  const ext = worksheetExt(file);
  return ext ? EXT_TO_MIME[ext] : "";
}

export function worksheetFileError(file) {
  if (!file) return "";
  if (!worksheetExt(file) || !file.size || file.size > WORKSHEET_MAX_BYTES) {
    return "เลือกไฟล์ PDF, รูป หรือ Word (.docx) ขนาดไม่เกิน 10 MB";
  }
  return "";
}

export function worksheetNoteError(note, hasFile = false) {
  if (hasFile) return "";
  const text = String(note ?? "");
  if (!text.trim()) return "พิมพ์ว่าให้นักเรียนทำอะไร หรือแนบไฟล์ใบงาน";
  const stripped = text
    .replace(/^\s*งาน\s*(อยู่ที่|อยู่กับ)\s*(นักเรียน|เด็ก)\s*(แล้ว)?/, "")
    .replace(/^[ \t\r\n·:.-]+|[ \t\r\n·:.-]+$/g, "");
  if (!stripped) return "เขียนด้วยว่างานอะไร เช่น แบบฝึกหัดหน้า 45";
  return "";
}

export function worksheetLabel(path) {
  const match = /\.([a-z0-9]+)$/i.exec(String(path || "").trim());
  const ext = match ? match[1].toLowerCase() : "";
  if (ext === "pdf") return "PDF";
  if (ext === "jpg" || ext === "jpeg" || ext === "png") return "รูป";
  if (ext === "docx") return "Word";
  return "ไฟล์";
}

export async function openWorksheet(sb, path) {
  const isDocx = /\.docx$/i.test(String(path || ""));
  let tab = null;
  try {
    if (!isDocx) tab = openFileTab();
    const { signedUrl } = valueOf(await sb.storage.from(WORKSHEET_BUCKET).createSignedUrl(
      path, 120, isDocx ? { download: "ใบงาน.docx" } : undefined
    ));
    if (isDocx) {
      const link = document.createElement("a");
      link.href = signedUrl;
      link.download = "ใบงาน.docx";
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
    } else {
      tab.location.replace(signedUrl);
    }
  } catch (error) {
    tab?.close();
    throw error;
  }
}
