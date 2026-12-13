// AW4 · แยก PDF ในเครื่องและบันทึกทีละใบตามสัญญาของ Storage/RPC
const bucket = "award-certificates";
const pdfJsRoot = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
const maxCertificateBytes = 5 * 1024 * 1024;
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const pathFormat = new RegExp(`^${uuid}/${uuid}\\.pdf$`);

export function certificatePath(awardId, studentId) {
  const path = `${awardId}/${studentId}.pdf`.toLowerCase();
  if (!pathFormat.test(path)) throw new Error("ระบุไฟล์เกียรติบัตรไม่ได้");
  return path;
}

export function defaultCertificateMatches(pageCount, students) {
  return Array.from({ length:pageCount }, (_, index) => students[index]?.student_id ?? "");
}

export function duplicateCertificateMatches(matches) {
  const seen = new Set(), duplicates = new Set();
  for (const id of matches) {
    if (!id) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return duplicates;
}

export async function loadCertificateLibraries() {
  const [pdfJs, pdfLib] = await Promise.all([
    import(pdfJsRoot + "legacy/build/pdf.mjs"),
    import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.esm.min.js")
  ]);
  pdfJs.GlobalWorkerOptions.workerSrc = pdfJsRoot + "legacy/build/pdf.worker.mjs";
  return { pdfJs, pdfLib };
}

export function certificateRenderTask(pdfJs, bytes) {
  return pdfJs.getDocument({
    data:bytes.slice(),
    cMapUrl:pdfJsRoot + "cmaps/",
    cMapPacked:true,
    standardFontDataUrl:pdfJsRoot + "standard_fonts/",
    wasmUrl:pdfJsRoot + "wasm/",
    iccUrl:pdfJsRoot + "iccs/"
  });
}

export async function renderCertificatePage(pdf, index, canvas, width) {
  const page = await pdf.getPage(index + 1);
  const original = page.getViewport({ scale:1 });
  const viewport = page.getViewport({ scale:Math.min(width / original.width, width * 2 / original.height) });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport, annotationMode:0 }).promise;
  } finally {
    page.cleanup();
  }
}

export async function copyCertificatePage(pdfLib, source, index) {
  const output = await pdfLib.PDFDocument.create();
  // ตัด annotation และ action ที่อาจอ้างถึงหน้าอื่นในไฟล์รวม
  const original = source.getPage(index).node;
  const removed = ["Annots", "AA"].map(name => pdfLib.PDFName.of(name))
    .filter(key => original.has(key)).map(key => [key, original.get(key)]);
  for (const [key] of removed) original.delete(key);
  try {
    const [page] = await output.copyPages(source, [index]);
    output.addPage(page);
    return await output.save();
  } finally {
    for (const [key, value] of removed) original.set(key, value);
  }
}

async function setCertificate(sb, awardId, studentId, attached) {
  const { data, error } = await sb.rpc("set_award_certificate", {
    p_award_id:awardId, p_student_id:studentId, p_attached:attached
  });
  if (error) throw new Error(error.message || "บันทึกสถานะเกียรติบัตรไม่สำเร็จ");
  return data;
}

export async function attachCertificate(sb, awardId, studentId, bytes) {
  if (bytes.byteLength > maxCertificateBytes) throw new Error("หน้านี้ไฟล์ใหญ่เกิน 5 MB");
  const path = certificatePath(awardId, studentId);
  const { error } = await sb.storage.from(bucket).upload(path, bytes, {
    contentType:"application/pdf", upsert:true, cacheControl:"0"
  });
  if (error) throw new Error("อัปโหลดไฟล์ไม่สำเร็จ");
  const attachedPath = await setCertificate(sb, awardId, studentId, true);
  if (attachedPath !== path) throw new Error("บันทึกสถานะเกียรติบัตรไม่สำเร็จ");
  return attachedPath;
}

export async function removeCertificateFiles(sb, paths) {
  if (!paths.length) return;
  const { error } = await sb.storage.from(bucket).remove(paths);
  if (error) throw new Error("ลบไฟล์เกียรติบัตรไม่สำเร็จ");
}

export async function detachCertificate(sb, awardId, studentId, path) {
  await setCertificate(sb, awardId, studentId, false);
  try {
    await removeCertificateFiles(sb, [path]);
    return true;
  } catch {
    return false;
  }
}

export async function removeAwardCertificateFiles(sb, awardId) {
  const files = sb.storage.from(bucket);
  const paths = [];
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await files.list(awardId, { limit, offset, sortBy:{ column:"name", order:"asc" } });
    if (error) throw new Error("ตรวจไฟล์เกียรติบัตรก่อนลบผลงานไม่สำเร็จ");
    paths.push(...data.map(file => `${awardId}/${file.name}`).filter(path => pathFormat.test(path)));
    if (data.length < limit) break;
  }
  for (let start = 0; start < paths.length; start += limit) {
    await removeCertificateFiles(sb, paths.slice(start, start + limit));
  }
}

export async function awardCertificateUrl(sb, path) {
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("เปิดเกียรติบัตรไม่สำเร็จ ลองใหม่อีกครั้ง");
  return data.signedUrl;
}
