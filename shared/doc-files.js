export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const DOC_UPLOAD_ERROR = 'อัปโหลดไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดบันทึกอีกครั้ง';

export function pdfFileError(file, maxBytes = MAX_PDF_BYTES) {
  if (!file) return 'เลือกไฟล์ PDF';
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return 'เลือกไฟล์ PDF เท่านั้น';
  if (file.size === 0) return 'ไฟล์ว่าง เลือกไฟล์ PDF ใหม่';
  if (file.size > maxBytes) return 'ไฟล์ใหญ่เกิน 20 MB ลดขนาดไฟล์แล้วเลือกใหม่';
  return null;
}
export function driveFileId(url) {
  try {
    const { origin, pathname, searchParams } = new URL(url);
    if (origin !== 'https://drive.google.com') return null;
    const id = pathname === '/open' ? searchParams.get('id') : pathname.match(/^\/file\/d\/([^/]+)/)?.[1];
    return id && /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const BUCKET = 'school-docs';
const DOC_PATH = '/storage/v1/object/authenticated/school-docs/';
const KINDS = ['lesson-plan', 'training-report', 'project', 'okr'];
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const DOC_NAME = new RegExp(`^(?:${KINDS.join('|')})/${UUID}/${UUID}\\.pdf$`);
const SESSION_ERROR = 'เซสชันหมดอายุ ออกจากระบบแล้วเข้าใหม่';
const OPEN_ERROR = 'เปิดไฟล์ไม่ได้ ไฟล์อาจถูกลบหรือบัญชีนี้ไม่มีสิทธิ์เปิด';

export async function docUploadEnabled(getSetting) {
  try {
    return await getSetting('doc_upload') === 'on';
  } catch {
    return false;
  }
}

export function docName(url, sb) {
  try {
    const { origin, pathname } = new URL(url);
    if (origin !== new URL(sb.supabaseUrl).origin || !pathname.startsWith(DOC_PATH)) return null;
    const name = pathname.slice(DOC_PATH.length);
    return DOC_NAME.test(name) ? name : null;
  } catch {
    return null;
  }
}

export async function uploadDoc(sb, kind, file) {
  const validation = pdfFileError(file);
  if (validation) throw new Error(validation);
  if (!KINDS.includes(kind)) throw new Error(DOC_UPLOAD_ERROR);
  let signature;
  try {
    signature = await file.slice(0, 5).text();
  } catch {
    throw new Error('อ่านไฟล์ไม่สำเร็จ เลือกไฟล์แล้วกดบันทึกอีกครั้ง');
  }
  if (signature !== '%PDF-') throw new Error('ไฟล์นี้ไม่ใช่ PDF ที่เปิดได้ เลือกไฟล์ใหม่');

  let session;
  try {
    const { data, error } = await sb.auth.getSession();
    if (!error) session = data?.session;
  } catch {
    // ให้ข้อความสำหรับเซสชันด้านล่าง
  }
  if (!session?.user?.id || !session.access_token) throw new Error(SESSION_ERROR);

  const name = `${kind}/${session.user.id.toLowerCase()}/${crypto.randomUUID()}.pdf`;
  if (!DOC_NAME.test(name)) throw new Error(SESSION_ERROR);
  // Storage SDK ใช้ MIME ของ Blob สำหรับ multipart
  const pdf = new Blob([file], { type: 'application/pdf' });
  let error;
  try {
    ({ error } = await sb.storage.from(BUCKET).upload(name, pdf, { contentType: 'application/pdf' }));
  } catch (failure) {
    error = failure || true;
  }
  if (error) {
    const unauthorized = Number(error.statusCode ?? error.status) === 401;
    throw new Error(unauthorized ? SESSION_ERROR : DOC_UPLOAD_ERROR);
  }
  return { name, url: new URL(DOC_PATH + name, sb.supabaseUrl).href };
}

export async function removeDocs(sb, names) {
  if (!names.length) return;
  try {
    await sb.storage.from(BUCKET).remove([...new Set(names)]);
  } catch {
    // การลบไฟล์ชั่วคราวไม่ขวางการทำงาน และ Storage กันไฟล์ที่มีแถวอ้างถึง
  }
}

const wiredDocuments = new WeakSet();

export function wireDocLinks(sb, onError) {
  if (wiredDocuments.has(document)) return;
  wiredDocuments.add(document);
  const opening = new Set();
  const open = async event => {
    if (event.defaultPrevented || event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    const anchor = event.target.closest?.('a[href]');
    const name = docName(anchor?.href, sb);
    if (!name) return;
    event.preventDefault();
    if (opening.has(name)) return;
    opening.add(name);
    let tab;
    try {
      tab = window.open('', '_blank');
      if (tab === null) {
        onError('เบราว์เซอร์ปิดกั้นแท็บใหม่ โปรดอนุญาตแล้วกดเปิดอีกครั้ง');
        return;
      }
      tab.opener = null;
      const status = tab.document.createElement('p');
      status.setAttribute('role', 'status');
      status.textContent = 'กำลังเปิดไฟล์…';
      tab.document.body?.append(status);
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(name, 300);
      if (error || !data?.signedUrl) throw new Error(OPEN_ERROR);
      if (!tab.closed) tab.location.replace(data.signedUrl);
    } catch {
      tab?.close();
      onError(OPEN_ERROR);
    } finally {
      opening.delete(name);
    }
  };
  document.addEventListener('click', open);
  document.addEventListener('auxclick', open);
}
