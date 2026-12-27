import {
  MS_RETAKE_RATIO, MS_MAKEUP_RATIO, MS_MAKEUP_GRADE_CAP, msMakeupCutoff, isLateMakeup,
  MS_WARN_PERCENT_SECONDARY, MS_WARN_PERCENT_PRIMARY, PRIMARY_SCHOOL_DAYS, PRIMARY_MAX_MISSED_DAYS, computePrimaryDailyAttendance,
  percentToGrade, computeMissedPeriods, computeAttendanceRisk, gradeWeightFor, PRIMARY_HALVES,
  isKindergartenSubject, isPrimaryLikeSubject, isKindergartenGrade,
  computePrimaryHalves, computeSubjectResult, computeIntegratedResult, pickCountableSubjects, subjectCodeKey, pickOnePerCode, subjectCreditInfo,
  externalSubjectEntry, mergeExternalHalf, assembleStudentResults, computeGpa, fromGradeRpc, subjectTotalScore, subjectCurrentScore,
} from "./shared/grades.js?v=20261127-1";
export {
  MS_RETAKE_RATIO, MS_MAKEUP_RATIO, MS_MAKEUP_GRADE_CAP, msMakeupCutoff, isLateMakeup,
  MS_WARN_PERCENT_SECONDARY, MS_WARN_PERCENT_PRIMARY, PRIMARY_SCHOOL_DAYS, PRIMARY_MAX_MISSED_DAYS, computePrimaryDailyAttendance,
  percentToGrade, computeMissedPeriods, computeAttendanceRisk, gradeWeightFor, PRIMARY_HALVES,
  isKindergartenSubject, isPrimaryLikeSubject, isKindergartenGrade,
  computePrimaryHalves, computeSubjectResult, computeIntegratedResult, pickCountableSubjects, subjectCodeKey, pickOnePerCode, subjectCreditInfo,
  externalSubjectEntry, mergeExternalHalf, assembleStudentResults, computeGpa, fromGradeRpc, subjectTotalScore, subjectCurrentScore,
};

// ============================================================
// ตั้งค่า Supabase ที่เดียว ใช้ร่วมกันทุกหน้า (index/attendance/summary/manage)
// ============================================================
import { computeSavingsBalance, TRANSPORT_CHARGE_STATUSES, computeTransportCharges, computeTransportOutstanding, computeFeeOutstanding, chargeLineRemaining } from "./shared/money.js?v=20261121-2";
export { computeSavingsBalance, TRANSPORT_CHARGE_STATUSES, computeTransportCharges, computeTransportOutstanding, computeFeeOutstanding, chargeLineRemaining };

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm";

const SUPABASE_URL = "https://cbfblvsasamxuwgcpmtj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_EEGLPPMa3fIX1aRR6GA3Xw_mF4mh5X0";

// ============================================================
// 🕐 กัน "JWT issued at future" — นาฬิกาภายในของ Supabase คลาดกันเอง
// ------------------------------------------------------------
// อาการ: ล็อกอินหรือ token ต่ออายุเสร็จแล้วยิงคำขอทันที · GoTrue (ตัวออก token)
// นาฬิกาเร็วกว่า PostgREST (ตัวตรวจ) เสี้ยววินาที ⟶ PostgREST เห็น iat เป็นอนาคต
// แล้วตอบ 401 · ครูเจอเป็นข้อความ "โหลด...ไม่สำเร็จ: JWT issued at future"
// (ยืนยันแล้ว 2026-08-22 ว่านาฬิกาเครื่องกับ Supabase ตรงกันเป๊ะ ไม่ใช่ฝั่งเรา)
//
// 🔑 ทำไม retry อัตโนมัติถึงปลอดภัยแม้กับคำสั่งเขียน:
//    คำขอถูกปัดตั้งแต่**ด่านตรวจ token ยังไม่ถึงฐานข้อมูล** จึงไม่มีทางเกิดผลซ้ำ
//    ⛔ ห้ามขยายเงื่อนไขนี้ไปจับ error อื่น — 401 ตัวอื่นหรือ 5xx อาจถึงฐานแล้ว
//    การ retry จะกลายเป็นเขียนซ้ำเงียบ ๆ (เช่นรับเวรซ้อน จ่ายเงินซ้ำ)
const CLOCK_SKEW_RETRY_DELAYS = [800, 2000];

async function fetchRetryingClockSkew(input, init = {}) {
  // body ที่เป็น stream ส่งซ้ำไม่ได้ · supabase-js ส่ง string เสมอ แต่กันไว้ก่อน
  const bodyIsReplayable = !init.body || typeof init.body === "string";
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(input, init);
    if (response.status !== 401 || !bodyIsReplayable ||
        attempt >= CLOCK_SKEW_RETRY_DELAYS.length) return response;
    let body = "";
    try { body = await response.clone().text(); } catch { return response; }
    if (!/issued at future/i.test(body)) return response;
    await new Promise(resolve => setTimeout(resolve, CLOCK_SKEW_RETRY_DELAYS[attempt]));
  }
}

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: fetchRetryingClockSkew }
});

// เปลือกหนังสือถึงผู้ปกครองใช้ร่วมกันทุกหน้า เพื่อให้แก้รูปแบบเอกสารเพียงจุดเดียว
export const SCHOOL_LETTER_CSS = `
    .retention-letter { width: 186mm; color: #111; background: #fff; font-size: 14px; line-height: 1.55; }
    .school-heading { display: flex; justify-content: center; align-items: center; gap: 5mm; border-bottom: 1px solid #111; padding-bottom: 3mm; text-align: center; }
    .school-logo { width: 18mm; height: 18mm; object-fit: contain; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    .school-name { font-size: 19px; font-weight: 600; }
    .school-address { white-space: pre-line; }
    .letter-meta { display: flex; justify-content: space-between; gap: 8mm; margin: 4mm 0; }
    .letter-line { margin: 2mm 0; }
    .letter-body { margin: 3mm 0; text-indent: 10mm; }
    .letter-table { width: 100%; border-collapse: collapse; margin: 3mm 0; }
    .letter-table th, .letter-table td { border: 1px solid #111; padding: 1.5mm 2mm; text-align: left; }
    .letter-table th:first-child, .letter-table td:first-child { width: 12mm; text-align: center; }
    .letter-table th:last-child, .letter-table td:last-child { width: 28mm; text-align: center; }
    .letter-summary { border: 1px solid #111; padding: 2.5mm 3mm; margin: 3mm 0; }
    .letter-signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm; margin: 6mm 0 3mm; text-align: center; }
    .letter-signatures.signatures-1 { grid-template-columns: 1fr; }
    .letter-signature-line { margin-top: 6mm; }
    .letter-reply { border-top: 1px dashed #111; margin-top: 4mm; padding-top: 3mm; }
    .letter-reply h3 { margin: 0 0 2mm; text-align: center; font-size: 15px; }
    .letter-check { margin: 2mm 0; }
    .letter-parent-signature { margin-top: 6mm; text-align: right; }
  `;

export function renderSchoolLetter({
  schoolName = "", schoolAddress = "", logoSrc,
  subject, recipientName, bodyHtml = "", tableHtml = "", summaryHtml = "", closingHtml = "",
  replyOptionsHtml = "", docNoText = "", issuedDateText = "", homeroomName = "",
  academicHeadName = "", directorName = "", signatures
}) {
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[ch]);
  const hideSchoolText = schoolName || schoolAddress ? "" : " hidden";
  const docNoCell = docNoText ? `ที่ ${escapeHtml(docNoText)}` : "ที่ ...../.....";
  const dateCell = issuedDateText ? `วันที่ ${escapeHtml(issuedDateText)}` : "วันที่ ..... เดือน ......... พ.ศ. .....";
  const signerBlank = "....................................";
  const signatureCell = (name, role) =>
    `<div><div class="letter-signature-line">ลงชื่อ ${signerBlank}</div>` +
    `<div>( ${name ? escapeHtml(name) : signerBlank} )</div><div>${role}</div></div>`;
  const customSignatures = Array.isArray(signatures) ? signatures : null;
  const signatureClass = customSignatures?.length === 1 ? " signatures-1" : "";
  const signatureHtml = customSignatures
    ? customSignatures.map(item => signatureCell(item?.name || "", escapeHtml(item?.role || ""))).join("\n      ")
    : `${signatureCell(homeroomName, "ครูประจำชั้น")}\n      ${signatureCell(academicHeadName, "หัวหน้าฝ่ายวิชาการ")}\n      ${signatureCell(directorName, "ผู้อำนวยการโรงเรียน")}`;

  // schoolName/schoolAddress/subject/recipientName ถูก escape ที่นี่
  // ส่วนพารามิเตอร์ลงท้าย Html เป็น HTML ที่ผู้เรียกต้อง escape ข้อมูลมาแล้ว ฟังก์ชันนี้จึงไม่แตะ
  return `<article class="retention-letter">
    <div class="school-heading">
      <img class="school-logo" src="${escapeHtml(logoSrc)}" alt="ตราโรงเรียน">
      <div class="school-text"${hideSchoolText}>
        <div class="school-name">${escapeHtml(schoolName)}</div>
        <div class="school-address">${escapeHtml(schoolAddress)}</div>
      </div>
    </div>
    <div class="letter-meta"><span>${docNoCell}</span><span>${dateCell}</span></div>
    <div class="letter-line"><b>เรื่อง</b> ${escapeHtml(subject)}</div>
    <div class="letter-line"><b>เรียน</b> ผู้ปกครองของ ${escapeHtml(recipientName)}</div>
    ${bodyHtml}
    ${tableHtml}
    ${summaryHtml}
    ${closingHtml}
    <div class="letter-signatures${signatureClass} avoid-break">
      ${signatureHtml}
    </div>
    <section class="letter-reply avoid-break">
      <h3>แบบตอบรับของผู้ปกครอง</h3>
      <div>ข้าพเจ้า ผู้ปกครองของ ${escapeHtml(recipientName)} ได้รับหนังสือฉบับนี้แล้ว และขอแจ้งว่า</div>
      ${replyOptionsHtml}
      <div class="letter-parent-signature">ลงชื่อ .................................... ผู้ปกครอง &nbsp;&nbsp; โทร. ........................</div>
    </section>
  </article>`;
}

// ไฟล์กลางนี้อยู่รากเว็บเสมอ ใช้เป็นฐาน URL เพื่อให้หน้าที่อยู่ในโฟลเดอร์ย่อย
// เด้งกลับ login ที่รากเว็บได้ถูกต้องทั้งบน GitHub Pages และ local server
const APP_ROOT_URL = new URL("./", import.meta.url);

// ครู 3 คนกรอกปี พ.ศ. ลงช่องวันที่ ได้ 9 แถวที่เก็บเป็น ค.ศ. 2569 แล้วแสดงออกมาเป็น 3112
// เพราะ fmtDate() บวก 543 ให้อีกรอบ ⟹ แถวพวกนี้หลุดจากทุกรายงานที่กรองตามวันที่ โดยไม่มี error
// ต้นเหตุ: input type="date" ตามสเปกเป็น ค.ศ. เสมอ Chrome ภาษาไทยจึงขึ้น 18/05/2026
// ทั้งที่หน้าจอรอบ ๆ เป็น พ.ศ. หมด ครูเลยคิดว่าช่องผิดแล้วพิมพ์แก้เอง
export const DATE_PICK_ONLY_NOTE = "เลือกจากปฏิทินเท่านั้น พิมพ์เองไม่ได้ · ปีในช่องนี้เป็น ค.ศ. (2026) ถูกต้องแล้ว ระบบจะแปลงเป็น พ.ศ. ให้เองตอนแสดงผล";
export const TIME_PICK_ONLY_NOTE = "เลือกเวลาจากช่องเท่านั้น พิมพ์เองไม่ได้ · เป็นเวลาแบบ 24 ชั่วโมง";
// แป้นที่ยังต้องผ่าน ไม่งั้นแท็บออกจากช่องไม่ได้ ปิดปฏิทินไม่ได้ และส่งฟอร์มด้วยคีย์บอร์ดไม่ได้
const DATE_ALLOWED_KEYS = ["Tab", "Escape", "Enter"];
// ใช้ได้ทั้ง input type="date" และ type="time" ไม่ต้องสร้างตัวล็อกเวลาแยก
// ⛔ ห้ามเปลี่ยนไปใช้ readonly/disabled — ทดสอบบนเบราว์เซอร์จริงแล้วพังทั้ง 2 ทาง:
//    showPicker() โยน InvalidStateError (ครูเปิดปฏิทินไม่ได้เลย) และ willValidate เป็น false
//    ⟹ required ตายสนิท ครูเว้นว่างแล้วบันทึกผ่านไปโดน not null ของ DB เด้ง error ดิบใส่หน้า
export function bindDatePickOnly(input) {
  input.addEventListener("keydown", event => {
    if (DATE_ALLOWED_KEYS.includes(event.key)) return;
    event.preventDefault();
    // p-end เว้นว่างได้ตามดีไซน์เดิม ถ้าล้างไม่ได้ครูที่เผลอใส่วันสิ้นสุดจะติดกับถาวร
    if (event.key === "Backspace" || event.key === "Delete") {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  // เดิมต้องคลิกไอคอนปฏิทินเล็ก ๆ ทางขวาเท่านั้น พอพิมพ์ไม่ได้แล้ว
  // คลิกกลางช่องแล้วเงียบจะดูเหมือนหน้าเว็บเสีย · try/catch เพราะ showPicker โยนได้
  // ทั้งตอนเบราว์เซอร์ไม่รองรับและตอนปฏิทินเปิดค้างอยู่แล้ว
  input.addEventListener("click", () => {
    try { input.showPicker(); } catch { /* ปฏิทินเปิดอยู่แล้วหรือเบราว์เซอร์ไม่รองรับ — ปล่อยผ่าน */ }
  });
}

const THAI_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const THAI_SHORT_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

function thaiDateParts(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year: year + 543, month: month - 1, day };
}

export function thaiLetterDateText(dateStr) {
  const parts = thaiDateParts(dateStr);
  return parts ? `${parts.day} เดือน ${THAI_MONTHS[parts.month]} พ.ศ. ${parts.year}` : "";
}

export function thaiShortDateText(dateStr) {
  const parts = thaiDateParts(dateStr);
  return parts ? `${parts.day} ${THAI_SHORT_MONTHS[parts.month]} ${parts.year}` : "";
}

export async function loadLetterSigners(year, gradeLevel, classroom) {
  const { data, error } = await sb.rpc("get_letter_signers", {
    p_year: year, p_grade_level: gradeLevel, p_classroom: classroom
  });
  if (error) throw new Error("อ่านชื่อผู้ลงนามไม่สำเร็จ: " + error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    homeroomName: row?.homeroom_name || "",
    academicHeadName: row?.academic_head_name || "",
    directorName: row?.director_name || ""
  };
}

export async function listHomeroomTeachers(year, gradeLevel, classroom) {
  const { data, error } = await sb.rpc("list_homeroom_teachers", {
    p_year: year, p_grade_level: gradeLevel, p_classroom: classroom
  });
  if (error) throw new Error("อ่านรายชื่อครูประจำชั้นไม่สำเร็จ: " + error.message);
  return (data || []).map(row => ({ staffId: row.staff_id, fullName: row.full_name }));
}

export async function issueStudentLetter({ studentId, year, kind, gradeLevel, classroom, term, meetDate, meetTime, homeroomStaffId, inviteMeeting }) {
  const { data, error } = await sb.rpc("get_or_create_student_letter", {
    p_student_id: studentId, p_year: year, p_letter_kind: kind,
    p_grade_level: gradeLevel, p_classroom: classroom,
    p_term: term || null, p_meet_date: meetDate || null, p_meet_time: meetTime || null,
    p_homeroom_staff_id: homeroomStaffId || null,
    p_invite_meeting: inviteMeeting === true
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data[0] : data;
}

export async function loadIssuedLetters(year, kind, gradeLevel) {
  const { data, error } = await fetchAllRows(() => sb.from("student_letters")
    .select("student_id,year,doc_no,term,issued_date,meet_date,meet_time,homeroom_staff_id,invite_meeting")
    .eq("year", year)
    .eq("letter_kind", kind)
    .eq("grade_level", gradeLevel), ["doc_no", "id"]);
  if (error) throw new Error("อ่านทะเบียนหนังสือไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function issueAbsenceLetter({ studentId, year, gradeLevel, classroom,
  absentDays, absentFrom, absentTo, letterRound = 1, meetDate, meetTime, inviteMeeting }) {
  const { data, error } = await sb.rpc("get_or_create_absence_letter", {
    p_student_id: studentId,
    p_year: year,
    p_grade_level: gradeLevel,
    p_classroom: classroom,
    p_absent_days: absentDays,
    p_absent_from: absentFrom,
    p_absent_to: absentTo,
    p_letter_round: letterRound,
    p_meet_date: meetDate || null,
    p_meet_time: meetTime || null,
    p_invite_meeting: inviteMeeting === true
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data[0] : data;
}

export async function loadIssuedAbsenceLetters(year) {
  const { data, error } = await fetchAllRows(() => sb.from("absence_letters")
    .select("student_id,year,doc_no,letter_round,grade_level,classroom,absent_days,absent_from,absent_to,issued_date,meet_date,meet_time,invite_meeting")
    .eq("year", year), ["doc_no", "id"]);
  if (error) throw new Error("อ่านทะเบียนหนังสือเตือนไม่สำเร็จ: " + error.message);
  return data || [];
}

function appRelativeLocation() {
  const rootPath = APP_ROOT_URL.pathname;
  if (location.pathname.startsWith(rootPath)) {
    return location.pathname.slice(rootPath.length) + location.search;
  }
  return location.pathname.split("/").pop() + location.search;
}

let sessionListenersRegistered = false;
let revokedSessionHandled = false;
let verifyingSession = false;
let lastSessionVerification = null;

function skipSessionCheck() {
  return location.pathname === new URL("login.html", APP_ROOT_URL).pathname ||
    signingOut || window.crsLeavingConfirmed === true;
}

async function handleRevokedSession() {
  if (skipSessionCheck() || revokedSessionHandled) return;
  revokedSessionHandled = true;
  const dirty = typeof window.crsHasUnsavedChanges === "function" && window.crsHasUnsavedChanges() === true;
  if (dirty && typeof window.crsAskConfirm === "function") {
    const ok = await window.crsAskConfirm({
      title: "เซสชันหมดอายุ",
      message: "บัญชีนี้ออกจากระบบจากที่อื่นแล้ว — ข้อมูลที่ยังไม่ได้บันทึกในหน้านี้บันทึกไม่ได้ เข้าสู่ระบบใหม่แล้วกรอกอีกครั้ง",
      okLabel: "ไปหน้าเข้าสู่ระบบ",
      cancelLabel: "อยู่หน้านี้ก่อน",
      danger: false
    });
    if (!ok) return;
  }
  window.crsLeavingConfirmed = true;
  try {
    await sb.auth.signOut({ scope: "local" });
  } catch { /* เซสชันใช้ไม่ได้แล้ว — ยังไปเข้าสู่ระบบได้แม้ล้างผ่านเซิร์ฟเวอร์ไม่สำเร็จ */ }
  const loginUrl = new URL("login.html", APP_ROOT_URL);
  loginUrl.searchParams.set("next", appRelativeLocation());
  location.href = loginUrl.href;
}

async function verifySessionWithServer() {
  const now = Date.now();
  if (skipSessionCheck() || revokedSessionHandled || verifyingSession ||
      (lastSessionVerification !== null && now - lastSessionVerification < 60000)) return;
  verifyingSession = true;
  lastSessionVerification = now;
  try {
    let error;
    try { ({ error } = await sb.auth.getUser()); }
    catch (caught) { error = caught; }
    if (error && !/issued at future/i.test(error.message || "") && ([401, 403].includes(error.status) ||
        ["session_not_found", "bad_jwt", "user_not_found"].includes(error.code))) {
      await handleRevokedSession();
    }
  } finally {
    verifyingSession = false;
  }
}

function registerSessionListeners() {
  if (skipSessionCheck() || sessionListenersRegistered) return;
  sessionListenersRegistered = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void verifySessionWithServer();
  });
  sb.auth.onAuthStateChange(event => {
    if (event !== "SIGNED_OUT" || skipSessionCheck()) return;
    // ออกจาก callback ก่อนเรียก Auth ซ้ำ เพื่อไม่รอ lock ของ supabase-js ตัวเอง
    setTimeout(() => { void handleRevokedSession(); }, 0);
  });
}

// เช็คว่าล็อกอินอยู่ไหม ถ้าไม่ได้ล็อกอิน เด้งไปหน้า login (จำหน้าปัจจุบันไว้ กลับมาได้หลังล็อกอิน)
// เรียกตอนต้นสคริปต์ของทุกหน้าที่ต้องล็อกอินก่อนใช้งาน
export async function requireAuth() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const loginUrl = new URL("login.html", APP_ROOT_URL);
    loginUrl.searchParams.set("next", appRelativeLocation());
    location.href = loginUrl.href;
    return null;
  }
  registerSessionListeners();
  void verifySessionWithServer();
  return session;
}

// ถามก่อนตัดเซสชัน และกันกดซ้ำตั้งแต่กล่องยืนยันยังเปิดอยู่
let signingOut = false;
export async function signOut() {
  if (signingOut) return;
  signingOut = true;
  try {
    const dirty = typeof window.crsHasUnsavedChanges === "function" && window.crsHasUnsavedChanges() === true;
    if (typeof window.crsAskConfirm === "function") {
      const ok = await window.crsAskConfirm({
        title: "ออกจากระบบ?",
        message: dirty
          ? "หน้านี้มีข้อมูลที่ยังไม่ได้บันทึก — ถ้าออกตอนนี้ ข้อมูลที่แก้ไว้จะหายทั้งหมด"
          : "ต้องเข้าสู่ระบบใหม่ก่อนใช้งานครั้งถัดไป",
        okLabel: "ออกจากระบบ",
        cancelLabel: dirty ? "กลับไปบันทึกก่อน" : "ยกเลิก",
        danger: true
      });
      if (!ok) { signingOut = false; return; }
    }
    window.crsLeavingConfirmed = true;
    await sb.auth.signOut({ scope: "local" });
    location.href = new URL("login.html", APP_ROOT_URL).href;
  } catch (error) {
    signingOut = false;
    window.crsLeavingConfirmed = false;
    throw error;
  }
}

// โปรไฟล์ของผู้ใช้ที่ล็อกอินอยู่ (มี role: admin/teacher)
export async function getProfile(userId) {
  const { data, error } = await sb.from("profiles").select("*").eq("id", userId).single();
  if (error) return null;
  return data;
}

// ------------------------------------------------------------
// สิทธิ์ระดับฝ่าย (user_departments) — ต้องรัน migration "ระบบสิทธิ์ระดับฝ่าย" ท้าย schema.sql ก่อน
// โมเดล: (อยู่ฝ่ายไหน) + (admin กดอนุญาต granted=true) → มีอำนาจเท่า admin เฉพาะหน้าฝ่ายนั้น
// ⚠ ฟังก์ชันฝั่งนี้ใช้ "ซ่อน/แสดงปุ่ม" เท่านั้น ความจริงบังคับที่ RLS ในฐานข้อมูลเสมอ
// ------------------------------------------------------------
export const DEPARTMENTS = ["วิชาการ", "บุคลากร", "การเงิน", "บริหารทั่วไป"];
export const REQUESTABLE_DEPARTMENTS = DEPARTMENTS.filter(department => department !== "การเงิน");

// ฝ่ายที่ผู้ใช้คนนี้ได้รับอนุญาตแล้วจริง (ยังไม่อนุญาต = ไม่คืนมา)
export async function getMyDepartments(userId) {
  const { data, error } = await sb
    .from("user_departments")
    .select("department")
    .eq("user_id", userId)
    .eq("granted", true);
  if (error) return [];
  return (data || []).map(r => r.department);
}

// admin ถือว่ามีสิทธิ์ทุกฝ่ายเสมอ (ตรงกับฟังก์ชัน has_department() ในฐานข้อมูล)
export async function canUseDepartment(userId, department, profile = null) {
  const p = profile || await getProfile(userId);
  if (p && p.role === "admin") return true;
  const mine = await getMyDepartments(userId);
  return mine.includes(department);
}

// สิทธิ์หน้าอนุบาล: เจ้าของแก้เฉพาะวิชาของตน ฝ่ายวิชาการเห็นวิชาอื่นแบบอ่านอย่างเดียว
export async function getKgEntryAccess(userId) {
  const profile = await getProfile(userId);
  if (profile?.role === "admin") return { isAdmin: true, isHead: true, canViewAll: true };
  const [departments, head] = await Promise.all([getMyDepartments(userId), isAcademicHead()]);
  return { isAdmin: false, isHead: head, canViewAll: head || departments.includes("วิชาการ") };
}

export async function getKgHealthAccess(userId) {
  const profile = await getProfile(userId);
  if (profile?.role === "admin") return { isAdmin: true, isHead: true, canViewAll: true };
  const [departments, isHead] = await Promise.all([getMyDepartments(userId), isAcademicHead()]);
  return { isAdmin: false, isHead, canViewAll: isHead || departments.includes("วิชาการ") || departments.includes("บริหารทั่วไป") };
}

export const KG_LEVELS = [{ v:3, label:"ดี" }, { v:2, label:"พอใช้" }, { v:1, label:"ควรเสริม" }];
export const KG_HALF_LABEL = { "กลางปี":"ภาค 1", "ปลายปี":"ภาค 2" };
export const kgCodeOf = name => (String(name || "").match(/^(\d+(?:\.\d+)+)\s/) || [])[1] || "";
export const kgIsGrowthState = code => code === "1.1.1";

// นับเฉพาะระดับที่กรอกจริง และคืนทุกระดับที่มีความถี่สูงสุดเมื่อเสมอ
export function kgMode(levels) {
  const counts = new Map(KG_LEVELS.map(({ v }) => [v, 0]));
  for (const level of levels || []) {
    if (counts.has(level)) counts.set(level, counts.get(level) + 1);
  }
  const max = Math.max(...counts.values());
  if (!max) return { level: null };
  const tied = KG_LEVELS.map(({ v }) => v).filter(v => counts.get(v) === max);
  return tied.length === 1 ? { level: tied[0] } : { tied };
}

export function kgStateTermResult(scoresOfState, tieChoice) {
  const { level = null, tied = [] } = kgMode(scoresOfState);
  const validChoice = tied.includes(tieChoice);
  return { level: validChoice ? tieChoice : level, tied, needsChoice: tied.length > 0 && !validChoice };
}

const KG_STANDARD_SUGGESTIONS = { 3:"ปฏิบัติได้คล่องแคล่ว", 2:"ปฏิบัติได้บางครั้ง", 1:"ควรส่งเสริม" };

export function kgStandardSuggestion(stateResults) {
  const results = stateResults.filter(result => !kgIsGrowthState(result.code));
  if (results.some(result => result.needsChoice)) return { text:null, reason:"unresolved" };
  if (!results.length || results.some(result => !Number.isInteger(result.level) || !Object.hasOwn(KG_STANDARD_SUGGESTIONS, result.level))) {
    return { text:null, reason:"incomplete" };
  }
  const { level } = kgMode(results.map(result => result.level));
  if (!level) return { text:null, reason:"tied" };
  const counts = { 3:0, 2:0, 1:0 };
  for (const result of results) counts[result.level]++;
  return { text:KG_STANDARD_SUGGESTIONS[level], counts };
}

// สรุปจากผลภาค 2 ที่ตัดสินแล้วของทุกสภาพฯ ในด้านเดียวกัน
export function kgDomainYearResult(stateResults, tieChoice) {
  const results = stateResults.filter(result => !kgIsGrowthState(result.code));
  if (results.some(result => result.needsChoice)) return { level:null, tied:[], reason:"unresolved" };
  if (!results.length || results.some(result => !KG_LEVELS.some(({ v }) => v === result.level))) {
    return { level:null, tied:[], reason:"incomplete" };
  }
  const result = kgStateTermResult(results.map(({ level }) => level), tieChoice);
  return { ...result, reason:result.needsChoice ? "tied" : null };
}

// นับเฉพาะวันที่มีการเช็คชื่อของห้อง และเก็บวันที่ไม่มีแถวของเด็กแยกจากวันไม่มา
export function kgMonthlyAttendance(roomDays, studentRows, yearRange) {
  const months = Array.from({ length:11 }, (_, i) => ({
    month:(i + 4) % 12 + 1, full:0, present:0, absent:0, missing:0
  }));
  const total = { full:0, present:0, absent:0, missing:0 };
  const byMonth = new Map(months.map(row => [String(row.month).padStart(2, "0"), row]));
  const byDate = new Map(studentRows.map(row => [row.attend_date, row.status]));
  if (!yearRange) return { months, total };
  for (const date of new Set(roomDays)) {
    if (date < yearRange.start || date > yearRange.end) continue;
    const month = byMonth.get(date.slice(5, 7));
    if (!month) continue;
    const status = byDate.get(date);
    const field = !byDate.has(date) ? "missing" : status === "มา" || status === "มาสาย" ? "present"
      : ABSENCE_STATUSES.includes(status) ? "absent" : null;
    month.full++;
    total.full++;
    if (field) {
      month[field]++;
      total[field]++;
    }
  }
  return { months, total };
}

// ตารางในสมุดใช้วันที่วัดครั้งแรกและครั้งล่าสุดของแต่ละภาค
export function kgGrowthTableColumns(measurements, term2Start) {
  const columns = { กลางปี:[], ปลายปี:[] };
  if (!term2Start) return columns;
  const ordered = [...measurements].sort((a, b) => a.measured_on.localeCompare(b.measured_on));
  for (const half of Object.keys(columns)) {
    const inHalf = ordered.filter(row => (row.measured_on < term2Start) === (half === "กลางปี"));
    const first = inHalf[0], last = inHalf.at(-1);
    if (first) columns[half].push(first);
    if (last && last.measured_on !== first.measured_on) columns[half].push(last);
  }
  return columns;
}

export const KG_GROWTH_BANDS = {
  "น้ำหนัก": ["น้อยกว่าเกณฑ์", "ค่อนข้างน้อย", "ตามเกณฑ์", "ค่อนข้างมาก", "มากเกินเกณฑ์"],
  "ส่วนสูง": ["เตี้ย", "ค่อนข้างเตี้ย", "ตามเกณฑ์", "ค่อนข้างสูง", "สูง"]
};
export const KG_GROWTH_FIELDS = { "น้ำหนัก": "weight_kg", "ส่วนสูง": "height_cm" };

// เทียบวันในเดือนก่อนนับเดือนสุดท้าย ไม่ปัดอายุขึ้นแม้เป็นวันสิ้นเดือน
export function kgAgeMonths(birthDate, onDate) {
  const birth = thaiDateParts(birthDate);
  const date = thaiDateParts(onDate);
  if (!birth || !date) return null;
  return (date.year - birth.year) * 12 + date.month - birth.month - Number(date.day < birth.day);
}

export function kgGrowthBand(refRows, { sex, measure, ageMonths, value }) {
  if (ageMonths == null) return { band: null, reason: "ไม่มีวันเกิด" };
  if (!sex) return { band: null, reason: "ไม่มีเพศ" };
  if (value == null || value === "" || !Number.isFinite(Number(value))) {
    return { band: null, reason: "ไม่มีค่าวัด" };
  }
  const references = refRows.filter(row => row.sex === sex && row.measure === measure);
  const reference = references.find(row => row.age_months === ageMonths);
  if (!reference) {
    const ages = references.map(row => row.age_months);
    if (ages.length && (ageMonths < Math.min(...ages) || ageMonths > Math.max(...ages))) {
      const ageLabel = months => Math.floor(months / 12) + " ปี " + months % 12 + " เดือน";
      return { band: null, reason: `อายุนอกช่วงตาราง (${ageLabel(Math.min(...ages))} – ${ageLabel(Math.max(...ages))})` };
    }
    return { band: null, reason: "ไม่พบเกณฑ์อ้างอิงสำหรับอายุและเพศนี้" };
  }
  const tenths = Math.round(Number(value) * 10);
  const band = 1 + [reference.b2, reference.b3, reference.b4, reference.b5]
    .filter(boundary => tenths >= Math.round(Number(boundary) * 10)).length;
  return { band, label: KG_GROWTH_BANDS[measure][band - 1] };
}

export function kgGrowthTermResult(measurements, profile, refRows, half, term2Start) {
  const results = {};
  for (const [measure, field] of Object.entries(KG_GROWTH_FIELDS)) {
    if (!term2Start || !Object.hasOwn(KG_HALF_LABEL, half)) {
      results[field] = { meets: null, measuredOn: null, reason: "ยังไม่ได้ตั้งวันเริ่มภาค 2" };
      continue;
    }
    let latest;
    for (const row of measurements) {
      const inHalf = (row.measured_on < term2Start) === (half === "กลางปี");
      if (inHalf && row[field] != null && (!latest || row.measured_on > latest.measured_on)) latest = row;
    }
    if (!latest) {
      results[field] = { meets: null, measuredOn: null, reason: "ยังไม่มีค่าวัดในภาคนี้" };
      continue;
    }
    const { band, reason } = kgGrowthBand(refRows, {
      sex: profile?.gender, measure, ageMonths: kgAgeMonths(profile?.birth_date, latest.measured_on), value: latest[field]
    });
    results[field] = { meets: band == null ? null : band === 3, measuredOn: latest.measured_on, reason };
  }
  return results;
}

export const KG_GROWTH_COLUMNS = "id,student_id,measured_on,weight_kg,height_cm,created_at,updated_at,updated_by";

export async function loadKgGrowthReference() {
  const { data, error } = await fetchAllRows(() => sb.from("growth_reference")
    .select("sex,measure,age_months,b2,b3,b4,b5").eq("source", "DOH2543"), ["sex", "measure", "age_months"]);
  if (error) throw error;
  return data;
}

export const GROWTH_WFH_BANDS = ["ผอม", "ค่อนข้างผอม", "สมส่วน", "ท้วม", "เริ่มอ้วน", "อ้วน"];

export async function loadGrowthWfhReference() {
  const { data, error } = await fetchAllRows(() => sb.from("growth_wfh_reference")
    .select("sex,height_cm,b2,b3,b4,b5,b6").eq("source", "DOH2543"), ["sex", "height_cm"]);
  if (error) throw error;
  return data;
}

export function growthWfhBand(wfhRows, { sex, heightCm, weightKg }) {
  if (!sex) return { band: null, reason: "ไม่มีเพศ" };
  const hasValue = value => value != null && String(value).trim() !== "" && Number.isFinite(Number(value));
  if (!hasValue(heightCm) || !hasValue(weightKg)) {
    return { band: null, reason: "ต้องมีทั้งน้ำหนักและส่วนสูง" };
  }

  // ส่วนสูงที่บันทึกมีทศนิยมหนึ่งหลัก ปัดครึ่งขึ้นเป็นเซนติเมตรเต็มก่อนค้นแถว
  const height = Math.round(Math.round(Number(heightCm) * 10) / 10);
  const references = wfhRows.filter(row => row.sex === sex);
  const reference = references.find(row => row.height_cm === height);
  if (!reference) {
    const heights = references.map(row => row.height_cm);
    const min = Math.min(...heights), max = Math.max(...heights);
    if (heights.length && (height < min || height > max)) {
      return { band: null, reason: `ส่วนสูงนอกช่วงตาราง (${min}–${max} ซม.)` };
    }
    return { band: null, reason: "ไม่พบเกณฑ์อ้างอิงสำหรับส่วนสูงและเพศนี้" };
  }

  const tenths = Math.round(Number(weightKg) * 10);
  const band = 1 + [reference.b2, reference.b3, reference.b4, reference.b5, reference.b6]
    .filter(boundary => tenths >= Math.round(Number(boundary) * 10)).length;
  return { band, label: GROWTH_WFH_BANDS[band - 1] };
}

export async function loadKgGrowthData(year, studentIds) {
  const [profiles, measurements] = await Promise.all([
    fetchAllRowsByIds(ids => sb.from("student_profiles").select("student_id,gender,birth_date")
      .in("student_id", ids), studentIds, "student_id"),
    fetchAllRowsByIds(ids => sb.from("kg_growth").select(KG_GROWTH_COLUMNS)
      .eq("year", year).in("student_id", ids), studentIds)
  ]);
  if (profiles.error || measurements.error) throw profiles.error || measurements.error;
  return {
    profiles: new Map(profiles.data.map(row => [row.student_id, row])),
    measurements: measurements.data
  };
}

// ------------------------------------------------------------
// คุมการมองเห็นเมนู/หน้าของฝ่ายบุคคล
// app-shell.js ซ่อนลิงก์ที่เป็นงานฝ่ายบุคคลไว้ก่อนเสมอ (data-restricted + hidden)
// หน้าเว็บต้องเรียกฟังก์ชันนี้เพื่อเปิดให้คนที่มีสิทธิ์ — ถ้าไม่มีสิทธิ์จะถูกลบทิ้งจาก DOM
// ⚠ นี่คือชั้น "ซ่อนปุ่ม" เท่านั้น ตัวจริงที่กันข้อมูลคือ RLS (staff/work_attendance/staff_leaves
//   อ่านได้เฉพาะฝ่ายบุคคลหรือแถวของตัวเอง)
// ------------------------------------------------------------
// keepHrefs = ลิงก์ที่ยังให้เห็นแม้ไม่ได้สิทธิ์เต็มของฝ่าย (เช่น ครูประจำชั้นเห็น "ตั้งค่าค่ารถ"
// ลิงก์เดียว) · ⚠ ต้องส่งตอนเรียก เพราะฟังก์ชันนี้ "ลบ" ทิ้งจาก DOM ไม่ใช่แค่ซ่อน
// จึงเอากลับมาทีหลังไม่ได้ · ครอบทั้งลิงก์ในเมนูและการ์ดในหน้า (คิวรีทั้งเอกสาร)
export function applyRestrictedMenuAccess(allowed, keepHrefs = [], root = document) {
  const links = root.querySelectorAll('a[data-restricted]');
  links.forEach(a => {
    const href = a.getAttribute("href") || "";
    if (allowed || keepHrefs.some(keep => href.includes(keep))) a.removeAttribute("hidden");
    else a.remove();
  });
  if (allowed) return;
  // กลุ่มเมนูที่ไม่เหลือลิงก์แล้ว ต้องซ่อนด้วย ไม่งั้นจะเห็นหัวข้อกลุ่มลอย ๆ
  root.querySelectorAll("header .nav .nav-group").forEach(group => {
    if (!group.querySelector(".nav-group-links a")) group.remove();
  });
}

// เป็นครูประจำชั้นของ "ปีปัจจุบัน" ไหม — ใช้ตัดสินว่าจะโชว์ลิงก์ตั้งค่าค่ารถให้หรือไม่
// ยึดเงื่อนไขเดียวกับที่ RLS ใช้ (student_transport_*_homeroom + is_my_own_homeroom)
// จึงไม่มีทางโชว์ปุ่มที่กดแล้วฐานข้อมูลปฏิเสธ
export async function isHomeroomTeacherNow(userId) {
  if (!userId) return false;
  const me = await sb.from("staff").select("id").eq("user_id", userId).maybeSingle();
  if (me.error || !me.data) return false;
  const years = await getAcademicYears();
  const year = academicYearOf(toDateStr(bangkokNow()), years);
  if (!year) return false;
  const result = await sb.from("homeroom_teachers")
    .select("staff_id").eq("year", year).eq("staff_id", me.data.id).limit(1);
  if (result.error) return false;
  return (result.data || []).length > 0;
}

// ลิงก์ฝ่ายการเงินที่ครูประจำชั้นเห็นได้ — ต้องตรงกับสิ่งที่ RLS ยอมให้อ่านจริงเท่านั้น
// ⛔ ห้ามใส่หน้าที่ถือเงินสด/ภาพรวมทั้งโรงเรียน (savings-payout · savings-remit ·
//    savings-opening · transport-remit · transport-opening) เด็ดขาด
// index.html ใส่ได้เพราะคนที่ไม่มีสิทธิ์ read เห็นเฉพาะการ์ดห้องตัวเองจาก loadTeacher()
export const HOMEROOM_FINANCE_LINKS = [
  "transport-settings.html", "savings-report.html", "transport-report.html", "fee-report.html",
  "scholarship-report.html", "index.html"
];

export function applyPersonnelMenuAccess(canManageHr) {
  applyRestrictedMenuAccess(canManageHr);
}

// การ์ดแจ้งเตือนสำหรับหน้าที่ครูทั่วไปเข้าไม่ได้ (ใช้ข้อความเดียวกันทุกหน้า)
export function personnelAccessDeniedHtml() {
  return '<div class="banner warn"><b>หน้านี้สำหรับฝ่ายบุคลากรเท่านั้น</b><br>' +
    'ข้อมูลของบุคลากรคนอื่นเป็นข้อมูลส่วนบุคคล จึงเปิดให้เฉพาะผู้ที่ได้รับสิทธิ์ฝ่ายบุคลากร<br>' +
    'ดูข้อมูลการทำงานของคุณเองได้ที่หน้า <a href="my-work.html">ข้อมูลการทำงานของฉัน</a></div>';
}

// ถามฐานข้อมูลตรง ๆ ว่ามีสิทธิ์ในฝ่ายนี้ไหม — ใช้ฟังก์ชันตัวเดียวกับที่ RLS ใช้ตัดสิน
// จึงตรงกับความจริงเสมอ (ต่างจาก canUseDepartment ที่ประกอบจากหลาย query ฝั่งเว็บ)
export async function checkDepartment(department) {
  const { data, error } = await sb.rpc("has_department", { p_department: department });
  if (error) return false;
  return data === true;
}

let financeRolesPromise;

// อ่านผลตัดสินจากฐานและใช้คำตอบเดียวกันตลอดการเปิดหน้านี้
export async function getFinanceRoles() {
  financeRolesPromise ??= (async () => {
    try {
      const { data, error } = await sb.rpc("my_finance_roles");
      const { cash, acc, head, audit, read } = data ?? {};
      if (!error && [cash, acc, head, audit, read].every(value => typeof value === "boolean")) {
        return { cash, acc, head, audit, read };
      }
    } catch { /* เครือข่ายผิดพลาด ให้ถือว่ายังตรวจสอบสิทธิ์ไม่ได้ */ }
    return { cash: false, acc: false, head: false, audit: false, read: false, failed: true };
  })();
  return financeRolesPromise;
}

// เรียกจากการ์ดปฏิเสธในโฟลเดอร์ finance หลังตรวจสิทธิ์เข้าหน้าแล้ว
export async function financeAdminRoleHint(userId) {
  try {
    const profile = await getProfile(userId);
    if (profile?.role !== "admin") return "";
    return `<span class="finance-admin-role-hint">
      คุณเป็นผู้ดูแลระบบ แต่ยังไม่มีบทบาทการเงิน ถ้าต้องทำงานนี้ ให้เพิ่มบทบาทให้ตัวเองก่อน ระบบจะบันทึกว่าใครให้สิทธิ์และเมื่อไร
      <a href="../permissions.html#finance-roles">ไปที่บทบาทการเงิน →</a>
    </span>`;
  } catch {
    return "";
  }
}

// สิทธิ์เปิดและแก้ไขรายหน้า ตรงกับตารางใน finance/PLAN.md
export const FINANCE_PAGES = {
  "savings-payout.html": { view:["cash","audit"], write:["cash"] },
  "savings-remit.html": { view:["cash","audit"], write:["cash"] },
  "transport-remit.html": { view:["cash","audit"], write:["cash"] },
  "fee-assign.html": { view:["cash","audit"], write:["cash"] },
  "fee-payment.html": { view:["cash","audit"], write:["cash"] },
  "fee-receipt.html": { view:["cash","audit"], write:["cash"] },
  "fee-slips.html": { view:["cash","audit"], write:["cash"] },
  "special-orders.html": { view:["cash","audit"], write:["cash"] },
  "scholarship-grant.html": { view:["cash","audit"], write:["cash"] },
  "acc-entry.html": { view:["acc","audit"], write:["acc"] },
  "acc-book.html": { view:["acc","audit"], write:[] },
  "acc-report.html": { view:["acc","audit"], write:[] },
  "acc-accounts.html": { view:["acc","audit"], write:["head"] },
  "savings-opening.html": { view:["head","audit"], write:["head"] },
  "transport-opening.html": { view:["head","audit"], write:["head"] },
  "fee-settings.html": { view:["head","audit"], write:["head"] },
  "fee-stock.html": { view:["head","audit"], write:["head"] },
  "scholarship-sources.html": { view:["head","audit"], write:["head"] },
  "transport-settings.html": { view:["cash","audit"], write:["head"] },
  "savings-report.html": { view:["read"], write:[] },
  "transport-report.html": { view:["read"], write:[] },
  "fee-report.html": { view:["read"], write:[] },
  "scholarship-report.html": { view:["read"], write:[] },
  "fee-profit.html": { view:["read"], write:[] },
  "index.html": { view:["read"], write:[] }
};

// ใช้หัวหน้าการเงินระหว่างรอมติข้อ 6
export const FINANCE_VOID_ROLE = "head";

export function financePageAccess(roles, page) {
  if (!roles || roles.failed || !Object.hasOwn(FINANCE_PAGES, page)) return { view:false, write:false, readOnly:false };
  const rule = FINANCE_PAGES[page];
  const view = rule.view.some(role => roles[role] === true);
  const write = view && rule.write.some(role => roles[role] === true);
  return { view, write, readOnly:view && rule.write.length > 0 && !write };
}

export async function financeVisibleHrefs(roles, userId) {
  const visible = Object.keys(FINANCE_PAGES).filter(page => financePageAccess(roles, page).view);
  if (HOMEROOM_FINANCE_LINKS.every(page => visible.includes(page))) return visible;
  if (await isHomeroomTeacherNow(userId).catch(() => false)) {
    return [...new Set([...visible, ...HOMEROOM_FINANCE_LINKS])];
  }
  return visible;
}

export function applyFinanceReadOnly(root = document.querySelector("main")) {
  if (!root || document.body.hasAttribute("data-fin-readonly")) return;
  document.body.setAttribute("data-fin-readonly", "");
  const notice = document.createElement("p");
  notice.className = "finance-readonly";
  notice.setAttribute("role", "status");
  notice.textContent = "ดูอย่างเดียว — บทบาทของคุณแก้ไขหน้านี้ไม่ได้";
  root.prepend(notice);
}

export function explainFinanceVoidAccess(target) {
  const role = FINANCE_VOID_ROLE === "head" ? "หัวหน้าการเงิน" : "ผู้รับ-จ่ายเงินสด";
  target.textContent = `เฉพาะ${role}ยกเลิกรายการที่รับเงินแล้วได้`;
  target.hidden = false;
}

// สำหรับหน้าจัดการสิทธิ์ (admin): ดึงสิทธิ์ทุกคนมาแสดง
export async function listAllUserDepartments() {
  const { data, error } = await sb.from("user_departments").select("*");
  if (error) return [];
  return data || [];
}

// admin กำหนด/แก้สิทธิ์ของคนหนึ่งในฝ่ายหนึ่ง (มีอยู่แล้วให้ทับ)
export async function setUserDepartment(userId, department, granted, grantedBy) {
  return await sb.from("user_departments").upsert({
    user_id: userId,
    department,
    granted,
    granted_by: granted ? (grantedBy || null) : null,
    granted_at: granted ? new Date().toISOString() : null
  }, { onConflict: "user_id,department" });
}

// admin ถอดคนออกจากฝ่าย (ต่างจากตั้ง granted=false ตรงที่ลบแถวทิ้งเลย)
export async function removeUserDepartment(userId, department) {
  return await sb.from("user_departments")
    .delete()
    .eq("user_id", userId)
    .eq("department", department);
}

// ------------------------------------------------------------
// ซิงก์ข้อมูลจาก Jibble ผ่าน Edge Function "jibble-sync"
// key ของ Jibble อยู่ใน Supabase secrets ฝั่ง server — หน้าเว็บไม่เคยเห็น
// invoke() แนบ access token ของผู้ใช้ให้อัตโนมัติ ฝั่ง function จึงเช็ค has_department() ได้
// ------------------------------------------------------------
export async function syncJibble(scope, options = {}) {
  const { data, error } = await sb.functions.invoke("jibble-sync", {
    body: { scope, ...options }
  });
  if (error) {
    // ข้อความจริงของ error มักอยู่ในเนื้อ response ไม่ใช่ error.message ("non-2xx status")
    let detail = error.message || String(error);
    try {
      const body = await error.context?.json();
      if (body?.error) detail = body.error;
    } catch { /* อ่านเนื้อไม่ได้ก็ใช้ข้อความเดิม */ }
    const syncError = new Error(detail);
    if (error.context?.status === 401) syncError.sessionExpired = true;
    throw syncError;
  }
  if (data && data.ok === false) throw new Error(data.error || "ซิงก์ไม่สำเร็จ");
  return data;
}

// ------------------------------------------------------------
// ปิด/เปิดการล็อกอินของบัญชีครูที่ลาออก ผ่าน Edge Function "disable-user"
// service_role key อยู่ฝั่ง server เท่านั้น — หน้าเว็บไม่เคยเห็น (repo เป็น public)
//
// การแบนเกิดที่ชั้น Auth ซึ่งอยู่ "ก่อน" RLS → ไม่ต้องแก้ policy ของตารางไหนเลย
// enabled = true  → เปิดให้ล็อกอินได้ตามปกติ
// enabled = false → ล็อกอินไม่ได้ทันที (กดคืนได้เสมอ ไม่ใช่การลบบัญชี)
// ------------------------------------------------------------
export async function setUserLoginEnabled(userId, enabled) {
  const { data, error } = await sb.functions.invoke("disable-user", {
    body: { userId, action: enabled ? "enable" : "disable" }
  });
  if (error) {
    // ข้อความจริงของ error อยู่ในเนื้อ response ไม่ใช่ error.message ("non-2xx status")
    let detail = error.message || String(error);
    try {
      const body = await error.context?.json();
      if (body?.error) detail = body.error;
    } catch { /* อ่านเนื้อไม่ได้ก็ใช้ข้อความเดิม */ }
    throw new Error(detail);
  }
  if (data && data.ok === false) throw new Error(data.error || "ทำรายการไม่สำเร็จ");
  return data;
}

// สถานะการซิงก์ล่าสุด — serverless พังเงียบได้ หน้าเว็บต้องแสดงให้เห็น
export async function getLastSyncLog(scope = null) {
  let q = sb.from("jibble_sync_log").select("*").order("started_at", { ascending: false }).limit(1);
  if (scope) q = q.eq("scope", scope);
  const { data, error } = await q;
  if (error) return null;
  return (data && data[0]) || null;
}

// ข้อมูลส่วนตัวที่เจ้าของบัญชีแก้ได้เอง แยกจาก profiles เพื่อไม่ให้ครูแก้ role/email ได้
// ตารางนี้จะมีหลังรัน migration "ข้อมูลส่วนตัวและรูปโปรไฟล์" ท้าย schema.sql
export async function getMyProfileDetails(userId) {
  const { data, error } = await sb
    .from("user_profile_details")
    .select("user_id,display_name,avatar_path,updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  return { data: data || null, error };
}

export function profileInitials(nameOrEmail) {
  const text = String(nameOrEmail || "ผู้ใช้").trim();
  if (!text) return "ผ";
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return text.slice(0, 2).toUpperCase();
}

// รูปใน Storage เป็น private เสมอ จึงต้องสร้าง signed URL ก่อนแสดง และใช้เฉพาะของบัญชีที่ล็อกอิน
// ชื่อจากทะเบียนบุคลากร (ผูกผ่าน staff.user_id) — ใช้เป็น "ชื่อตั้งต้น" ของบัญชี
// ฝ่ายบุคคลกรอกชื่อจริงไว้แล้ว จึงไม่ควรให้ครูต้องมาพิมพ์ชื่อตัวเองซ้ำอีกรอบ
// ตารางนี้จะมีหลังรัน migration "โมดูลฝ่ายบุคคล" — ถ้ายังไม่มีก็คืนค่าว่างไป ไม่ทำให้หน้าพัง
export async function getStaffNameForUser(userId) {
  const { data, error } = await sb
    .from("staff").select("full_name").eq("user_id", userId).maybeSingle();
  if (error) return "";
  return (data && data.full_name) || "";
}

// ชื่อจากทะเบียนบุคลากรของหลายบัญชีพร้อมกัน (ใช้ที่หน้าจัดการสิทธิ์) → Map(userId → ชื่อ)
export async function getStaffNamesByUser() {
  const { data, error } = await sb
    .from("staff").select("user_id,full_name").not("user_id", "is", null);
  const map = new Map();
  if (error) return map;
  (data || []).forEach(r => map.set(r.user_id, r.full_name));
  return map;
}

export async function getMyProfilePresentation(user) {
  const [profile, detailResult, staffName] = await Promise.all([
    getProfile(user.id),
    getMyProfileDetails(user.id),
    getStaffNameForUser(user.id)
  ]);
  const details = detailResult.data;
  // ลำดับ: ชื่อที่เจ้าตัวตั้งเอง → ชื่อจากทะเบียนบุคลากร → profiles.name → metadata → อีเมล
  const displayName = (details && details.display_name) || staffName || (profile && profile.name) ||
    (user.user_metadata && user.user_metadata.full_name) || (user.email || "ผู้ใช้");
  let avatarUrl = "";

  if (details && details.avatar_path) {
    const { data } = await sb.storage.from("profile-avatars")
      .createSignedUrl(details.avatar_path, 60 * 60);
    avatarUrl = (data && data.signedUrl) || "";
  }

  return {
    profile,
    details,
    detailsError: detailResult.error,
    displayName,
    staffName,                  // หน้าโปรไฟล์ใช้เทียบว่าผู้ใช้แก้ชื่อเองหรือยัง
    initials: profileInitials(displayName),
    avatarUrl
  };
}

// ============================================================
// ปีการศึกษาที่ทำงานอยู่ (active year) — เก็บใน localStorage เพื่อให้ทุกหน้า "จำ" ปีเดียวกัน
// (ผู้ใช้เลือกปีครั้งเดียว แล้วทุกหน้ากรอง dropdown วิชาด้วยปีนั้นเหมือนกันหมด) — ยืนยันแล้ว
// สำคัญมาก: กันครูกรอกคะแนน/เช็คชื่อผิดปีเมื่อขึ้นปีการศึกษาใหม่แล้วมีวิชาชื่อซ้ำหลายปี
// ============================================================
const ACTIVE_YEAR_KEY = "crs_active_year";

// อ่านปีที่เลือกไว้ (คืน "" ถ้ายังไม่เคยเลือก = โหมด "ทุกปี")
export function getActiveYear() {
  return localStorage.getItem(ACTIVE_YEAR_KEY) || "";
}

// บันทึกปีที่เลือก (ส่ง "" มา = ล้างค่า กลับไปโหมด "ทุกปี")
export function setActiveYear(y) {
  if (y) localStorage.setItem(ACTIVE_YEAR_KEY, y);
  else localStorage.removeItem(ACTIVE_YEAR_KEY);
}

// รวบรวมปีการศึกษาที่มีจริงจากรายการวิชา (ไม่ซ้ำ เรียงจากใหม่ไปเก่า) — ใช้เติม dropdown ปี
export function distinctYears(subjects) {
  const years = [];
  for (const s of (subjects || [])) {
    if (s.year && years.indexOf(s.year) === -1) years.push(s.year);
  }
  years.sort();
  years.reverse();
  return years;
}

// สร้างแผนก๊อปโครงสร้างคะแนนโดยไม่แตะฐานข้อมูล เพื่อให้หน้าเว็บตรวจและเทสต์ invariant ได้ก่อนเขียนจริง
// ก๊อปครั้งที่เดิมเพียงตัวที่ลำดับน้อยที่สุด และรับประกันว่าทุกตัวชี้วัดมีครั้งที่ 1 อย่างน้อยหนึ่งรายการ
export function buildStructureCopyPlan(sourceUnits, options = {}) {
  const startSeq = Number.isFinite(Number(options.startSeq)) ? Number(options.startSeq) : 0;
  const bySeq = (a, b) => Number(a?.seq || 0) - Number(b?.seq || 0);
  const allowedKinds = new Set(["วิชา", "สมรรถนะหลัก"]);

  return (sourceUnits || [])
    .filter(unit => unit && allowedKinds.has(unit.kind))
    .slice()
    .sort(bySeq)
    .map((unit, unitIndex) => {
      const sourceSeq = Number(unit.seq);
      const indicators = (unit.indicators || []).slice().sort(bySeq).map((indicator, indicatorIndex) => {
        const firstCollection = (indicator.collections || []).slice().sort(bySeq)[0];
        return {
          name: indicator.name,
          max_score: indicator.max_score,
          seq: Number.isFinite(Number(indicator.seq)) ? Number(indicator.seq) : indicatorIndex + 1,
          counts_score: indicator.counts_score === false ? false : true,
          core_competency_element_id: indicator.core_competency_element_id ?? null,
          collections: [{
            seq: 1,
            max_score: firstCollection ? firstCollection.max_score : indicator.max_score
          }]
        };
      });
      return {
        kind: unit.kind,
        name: unit.name,
        max_score: unit.max_score,
        counts_score: unit.counts_score === false ? false : true,
        core_competency_id: unit.core_competency_id ?? null,
        seq: startSeq + (Number.isFinite(sourceSeq) ? sourceSeq : unitIndex + 1),
        indicators
      };
    });
}

// ============================================================
// ค่าตั้งค่าส่วนกลาง (app_settings) + ตรรกะลำดับชั้น/เลื่อนชั้น — ใช้ที่หน้า rollover (ขึ้นปีใหม่)
// ============================================================

// ลำดับชั้นเรียน อ.1 → ม.6 (ใช้หา "ชั้นถัดไป" ตอนเลื่อนชั้น และใช้เรียงลำดับชั้นทุกหน้า)
// 🪤 ลำดับนี้ห้ามมีใครเอา index ไปแปลงความหมาย (เช่นช่วงชั้น) — ดู STAGE_BY_GRADE
export const GRADE_ORDER = ["อ.1","อ.2","อ.3","ป.1","ป.2","ป.3","ป.4","ป.5","ป.6","ม.1","ม.2","ม.3","ม.4","ม.5","ม.6"];

// ชั้นนอกหลักสูตร (ฝากเลี้ยง) — ห้ามเติมใน GRADE_ORDER ซึ่งใช้กับหลักสูตรและการเลื่อนชั้นปกติ
export const PRE_SCHOOL_GRADE = "เตรียมอนุบาล";
export function isTempStudentNo(no) {
  return /^ต\d{3,}$/.test(String(no || ""));
}
export function nextTempStudentNos(existingNos, count) {
  const highest = (existingNos || []).reduce((max, no) =>
    isTempStudentNo(no) ? Math.max(max, Number(String(no).slice(1))) : max, 0);
  return Array.from({ length: Math.max(0, count) }, (_, i) => "ต" + String(highest + i + 1).padStart(3, "0"));
}

// ช่วงชั้นของนักเรียน ใช้เลือกองค์ประกอบสมรรถนะหลักมาตรฐาน
// รองรับถึง ม.6 แต่ช่วงชั้น 4 จะยังไม่มีองค์ประกอบจนกว่าจะได้เอกสาร สพฐ. ตัวจริง
// ผูกกับ "ชื่อชั้น" ตรง ๆ ห้ามกลับไปใช้ index ของ GRADE_ORDER อีก
// เหตุผล: GRADE_ORDER ขยายหัวแถวได้ (เพิ่ม อ.1–อ.3 เมื่อ 2026-08-20) การอิง index
// ทำให้ช่วงชั้นของทั้งโรงเรียนเลื่อนตามแบบเงียบ ๆ — พลาดแล้วคะแนนสมรรถนะผิดชั้นทั้งระบบ
export const KG_COMPETENCY_STAGE = "ช่วงชั้นอนุบาล";
export const KG_COMPETENCY_LEVELS = [4, 3, 2, 1];

const STAGE_BY_GRADE = {
  "อ.1":KG_COMPETENCY_STAGE, "อ.2":KG_COMPETENCY_STAGE, "อ.3":KG_COMPETENCY_STAGE,
  "ป.1":"ช่วงชั้น 1", "ป.2":"ช่วงชั้น 1", "ป.3":"ช่วงชั้น 1",
  "ป.4":"ช่วงชั้น 2", "ป.5":"ช่วงชั้น 2", "ป.6":"ช่วงชั้น 2",
  "ม.1":"ช่วงชั้น 3", "ม.2":"ช่วงชั้น 3", "ม.3":"ช่วงชั้น 3",
  "ม.4":"ช่วงชั้น 4", "ม.5":"ช่วงชั้น 4", "ม.6":"ช่วงชั้น 4"
};
export function competencyStageForGrade(grade) {
  return STAGE_BY_GRADE[grade] || "";
}

// ช่วงชั้นที่โรงเรียนเปิดสอนจริง — คำนวณจาก highest_grade ไม่ใช้รายการตายตัวในแต่ละหน้า
// ถ้ายังไม่ได้ตั้งค่า/ค่าไม่รู้จัก ให้คืนครบทุกช่วงชั้นเหมือน isGradeAllowed() เพื่อไม่ล็อกข้อมูลออก
export function availableCompetencyStages(highestGrade) {
  const stages = [KG_COMPETENCY_STAGE, "ช่วงชั้น 1", "ช่วงชั้น 2", "ช่วงชั้น 3", "ช่วงชั้น 4"];
  const highestStage = competencyStageForGrade(highestGrade);
  const lastIndex = stages.indexOf(highestStage);
  return lastIndex === -1 ? stages : stages.slice(0, lastIndex + 1);
}

// ============================================================
// ตรรกะสรุปสมรรถนะ 3 แหล่ง ใช้ร่วมกันจากหน้ารายงาน
// แยกไว้ที่ไฟล์กลางเพื่อไม่ให้สูตรถ่วงน้ำหนัก/การเช็คข้อมูลครบกระจายหลายหน้า
// ============================================================

// สรุปคะแนนสมรรถนะจากรายวิชา 1 ด้าน:
// unitsTree ต้องเป็นหน่วย kind='สมรรถนะหลัก' พร้อม indicators > collections
// และ scoreRows เป็นคะแนนของนักเรียนคนเดียวเท่านั้น
export function computeSubjectCompetencySource(competencyId, unitsTree, scoreRows) {
  const units = (unitsTree || []).filter(u => u.core_competency_id === competencyId);
  const scoreByCollection = new Map((scoreRows || []).map(s => [s.collection_id, Number(s.raw_score)]));
  let expectedCount = 0, scoredCount = 0, scaledSum = 0, maxSum = 0;
  let structureComplete = units.some(unit => unit.counts_score !== false);
  // เก็บว่าค้างที่วิชาไหนบ้าง — เกณฑ์ความครบเข้มโดยตั้งใจ (ผู้ใช้เลือกทางเลือก A)
  // แต่ถ้าไม่บอกว่าค้างที่ไหน ฝ่ายวิชาการจะตามครูไม่ถูก ทั้งโรงเรียนค้างโดยหาต้นตอไม่เจอ
  const bySubject = new Map();
  const subjectStat = subjectId => {
    if (!bySubject.has(subjectId)) bySubject.set(subjectId, { subjectId, expected: 0, scored: 0, structureIncomplete: false });
    return bySubject.get(subjectId);
  };

  for (const unit of units) {
    if (unit.counts_score === false) continue;
    const indicators = unit.indicators || [];
    if (!indicators.length) continue;
    let unitRaw = 0, unitCap = 0;
    for (const indicator of indicators) {
      if (indicator.counts_score === false) continue;
      const collections = indicator.collections || [];
      // ยังไม่มีครั้งที่ = ยังไม่ใช้องค์ประกอบนี้ (มติ 2026-10-12)
      if (!collections.length) continue;
      let indicatorRaw = 0, indicatorCap = 0;
      for (const collection of collections) {
        const stat = subjectStat(unit.subject_id);
        expectedCount++;
        stat.expected++;
        indicatorCap += Number(collection.max_score) || 0;
        if (scoreByCollection.has(collection.id)) {
          scoredCount++;
          stat.scored++;
          indicatorRaw += scoreByCollection.get(collection.id);
        }
      }
      const indicatorScaled = indicatorCap > 0
        ? (indicatorRaw / indicatorCap) * Number(indicator.max_score)
        : 0;
      unitRaw += indicatorScaled;
      unitCap += Number(indicator.max_score) || 0;
    }
    const unitMax = Number(unit.max_score) || 0;
    const unitScaled = unitCap > 0 ? (unitRaw / unitCap) * unitMax : 0;
    if (unitCap > 0) {
      scaledSum += unitScaled;
      maxSum += unitMax;
    }
  }

  const complete = structureComplete && expectedCount > 0 && scoredCount === expectedCount && maxSum > 0;
  return {
    complete,
    percent: complete ? (scaledSum / maxSum) * 100 : null,
    expectedCount,
    scoredCount,
    // เฉพาะวิชาที่ยังไม่ครบ — ผู้เรียกเอา subjectId ไปแปลงเป็นชื่อวิชาเอง
    pending: [...bySubject.values()].filter(s => s.scored < s.expected)
  };
}

// สรุปคะแนนจากกิจกรรมหรือกิจวัตร 1 ด้าน รายการหนึ่งแทนหนึ่งครั้งประเมินที่นักเรียนอยู่ใน snapshot
// raw_score=null แปลว่ายังไม่ได้กรอก (ต่างจาก 0 ซึ่งเป็นคะแนนจริงและถือว่ากรอกแล้ว)
//
// ⚠️ ต้อง normalize ที่ชั้น "องค์ประกอบ" ก่อนถ่วงน้ำหนัก — ห้ามบวกคะแนนดิบรวมทั้งด้านแล้วหาร
// (สูตรเดิมทำแบบนั้นจนถึง 2026-08) เพราะ**จำนวนครั้งที่ประเมินจะรั่วไปเป็นน้ำหนัก**:
//   องค์ประกอบ A เต็ม 10 ประเมิน 5 ครั้งได้เต็ม · B เต็ม 10 ประเมินครั้งเดียวได้ 0
//   → สูตรเดิม 50/60 = 83.3 ("เหนือความคาดหวัง") · ที่ถูกคือ 50.0 ("เริ่มต้น") ต่างกัน 2 ระดับ
// จัดกลุ่มด้วย element_id ไม่ใช่ target_id — target มี 1 แถวต่อ (กิจกรรม × องค์ประกอบ) แต่หน้าสรุป
// รวมทุกกิจกรรมในปีเข้าด้วยกัน ถ้าใช้ target_id องค์ประกอบที่ถูกเลือกไว้ใน 3 กิจกรรมจะได้น้ำหนัก
// 10+10+10 = 30 ทั้งที่ครูตั้งไว้ 10 (ผู้ใช้เคาะ 2026-08-07: ครูตั้ง 10 ต้องได้ 10 เสมอ)
export function computeAssessmentCompetencySource(competencyId, expectedItems) {
  const items = (expectedItems || []).filter(i => i.competency_id === competencyId);
  const scored = items.filter(i => i.raw_score !== null && i.raw_score !== undefined);

  const groups = new Map();
  for (const item of items) {
    const key = item.element_id ?? item.competency_id;  // ไม่มี element_id = ข้อมูลรุ่นเก่า ถอยไปพฤติกรรมเดิม
    if (!groups.has(key)) groups.set(key, { raw: 0, cap: 0, weights: [] });
    const group = groups.get(key);
    group.cap += Number(item.max_score) || 0;
    if (item.raw_score !== null && item.raw_score !== undefined) group.raw += Number(item.raw_score);
    // เก็บน้ำหนักที่แต่ละกิจกรรมตั้งไว้ แล้วเฉลี่ยตอนท้าย — ห้ามบวกสะสม ไม่งั้นบั๊กเดิมกลับมา
    group.weights.push(Number(item.element_weight ?? item.max_score) || 0);
  }

  let weightedSum = 0, weightSum = 0;
  for (const group of groups.values()) {
    const weight = group.weights.reduce((sum, w) => sum + w, 0) / group.weights.length;
    if (group.cap <= 0 || weight <= 0) continue;
    weightedSum += (group.raw / group.cap) * weight;
    weightSum += weight;
  }

  // ค้างที่กิจกรรม/กิจวัตรรายการไหน — จัดกลุ่มตามชื่อรายการเพื่อให้ครูตามได้ถูกตัว
  const byAssessment = new Map();
  for (const item of items) {
    const label = item.assessment_name || "ไม่ระบุชื่อรายการ";
    if (!byAssessment.has(label)) byAssessment.set(label, { label, expected: 0, scored: 0 });
    const stat = byAssessment.get(label);
    stat.expected++;
    if (item.raw_score !== null && item.raw_score !== undefined) stat.scored++;
  }

  const complete = items.length > 0 && scored.length === items.length && weightSum > 0;
  return {
    complete,
    percent: complete ? (weightedSum / weightSum) * 100 : null,
    expectedCount: items.length,   // ยังนับเป็น "ครั้ง" เหมือนเดิม — หน้าจอใช้โชว์ "กรอกแล้ว n/m"
    scoredCount: scored.length,
    pending: [...byAssessment.values()].filter(stat => stat.scored < stat.expected)
  };
}

// รวมแหล่งคะแนนตามน้ำหนักของสมรรถนะด้านนั้น โดยตรวจความครบเฉพาะแหล่งที่น้ำหนักมากกว่า 0
// (แหล่งน้ำหนัก 0% ไม่จำเป็นต้องมีคะแนน) จากนั้นเทียบช่วงคะแนนกับเกณฑ์กลางที่ตั้งไว้
export function computeCombinedCompetencyResult(weight, sources, levels) {
  if (!weight) return { complete: false, reason: "ยังไม่ได้กำหนดน้ำหนัก" };
  const weightedSources = [
    { source: sources.subject, weight: Number(weight.subject_weight) },
    { source: sources.activity, weight: Number(weight.activity_weight) },
    { source: sources.routine, weight: Number(weight.routine_weight) }
  ];
  const totalWeight = weightedSources.reduce((sum, item) => sum + item.weight, 0);
  if (!Number.isFinite(totalWeight) || Math.abs(totalWeight - 100) > 0.000001) {
    return { complete: false, reason: "น้ำหนักรวมไม่เท่ากับ 100%" };
  }
  const required = weightedSources.filter(item => item.weight > 0);
  if (required.some(item => !item.source || !item.source.complete)) {
    return { complete: false, reason: "ข้อมูลยังไม่ครบ — ไม่สามารถสรุปคะแนนได้" };
  }
  const score = required.reduce((sum, item) => sum + item.source.percent * item.weight / 100, 0);
  // จับคู่ด้วยขอบล่างอย่างเดียว เรียงจากระดับสูงสุด แล้วเอาช่วงแรกที่คะแนนถึง
  // กันคะแนนทศนิยมตกร่องระหว่างช่วงจำนวนเต็ม; max_score เก็บไว้แสดงช่วงให้ครูอ่านเท่านั้น
  const orderedLevels = (levels || []).slice()
    .sort((a, b) => Number(b.min_score) - Number(a.min_score));
  const level = orderedLevels.find(item => score >= Number(item.min_score));
  return {
    complete: true,
    score,
    level: level ? level.label : null,
    reason: level ? "" : "คะแนนไม่อยู่ในช่วงเกณฑ์แปลผลที่กำหนด"
  };
}

// โหลดค่าตั้งสมรรถนะของปีเดียว — ไม่มี fallback ข้ามปีโดยตั้งใจ
// คืนค่าดิบให้หน้าเว็บตรวจความครบและบอกชื่อปี/ด้านที่ยังไม่ได้ตั้งเอง
export async function loadCompetencySettings(year) {
  const normalizedYear = String(year == null ? "" : year).trim();
  if (!normalizedYear) throw new Error("กรุณาเลือกปีการศึกษาก่อนโหลดค่าตั้งสมรรถนะ");
  const [weightResult, levelResult, kgWeightResult] = await Promise.all([
    sb.from("competency_source_weights").select("*").eq("year", normalizedYear),
    sb.from("competency_interpretation_levels").select("*").eq("year", normalizedYear).order("seq"),
    sb.from("kg_competency_source_weights").select("*").eq("year", normalizedYear)
  ]);
  if (weightResult.error || levelResult.error) {
    throw new Error(
      "โหลดค่าตั้งสมรรถนะปีการศึกษา " + normalizedYear + " ไม่สำเร็จ: " +
      (weightResult.error || levelResult.error).message
    );
  }
  return { weights: weightResult.data || [], levels: levelResult.data || [],
    kgWeights: kgWeightResult.data || [], kgWeightError: kgWeightResult.error?.message || "" };
}

// รูบริกอนุบาล เก็บตาม id องค์ประกอบและระดับเพื่อใช้ร่วมกันในหน้ากรอกทั้งสองแหล่ง
export async function loadCompetencyRubrics(elementIds) {
  const { data, error } = await fetchAllRowsByIds(ids => sb.from("core_competency_rubrics")
    .select("element_id,level,body").in("element_id", ids), elementIds, ["element_id", "level"]);
  if (error) throw error;
  const rubrics = new Map();
  for (const row of data || []) {
    if (!rubrics.has(row.element_id)) rubrics.set(row.element_id, {});
    rubrics.get(row.element_id)[row.level] = row.body;
  }
  return rubrics;
}

// อ่านค่าตั้งค่าส่วนกลาง 1 ตัว (เช่น highest_grade) — คืน null ถ้าไม่มี
export async function getSetting(key) {
  const { data, error } = await sb.from("app_settings").select("value").eq("key", key).maybeSingle();
  if (error || !data) return null;
  return data.value;
}

// บันทึกค่าตั้งค่าส่วนกลาง (upsert ตาม key) — admin เท่านั้น (บังคับด้วย RLS)
export async function setSetting(key, value) {
  const { error } = await sb.from("app_settings").upsert({ key, value }, { onConflict: "key" });
  return !error;
}

const CUTOFF_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// ระดับของชั้น ตัดจาก "คำนำหน้า" ยกเว้นเตรียมอนุบาลซึ่งใช้เวลาอนุบาล
// ปีหน้าเปิด ม.4-ม.6 หรือเพิ่มห้องได้โดยไม่ต้องตามแก้ · ชั้นอื่นที่ไม่รู้จักคืน ""
export function levelOfGrade(gradeLevel) {
  const text = String(gradeLevel || "").trim();
  if (text === "เตรียมอนุบาล") return "อ.";
  for (const prefix of ["อ.", "ป.", "ม."]) {
    if (text.startsWith(prefix)) return prefix;
  }
  return "";
}

// เวลาที่ใช้ตัดสินของห้องนั้น — คืนรูปแบบเดียวกับ cutoff เดิมเสมอ ({ time, start })
// เพื่อให้ classifyCheckTiming() ไม่ต้องรู้จักคำว่า "ชั้น" เลย
export function cutoffForGrade(cutoff, gradeLevel) {
  if (!cutoff) return null;
  const byLevel = cutoff.byLevel || {};
  const time = byLevel[levelOfGrade(gradeLevel)] || cutoff.time;
  return { time, start: cutoff.start };
}

// เกณฑ์เวลาเช็คชื่อรายวันเปิดได้ต่อเมื่อเวลาตั้งต้นและวันเริ่มถูกต้องทั้งคู่ เพื่อให้การล้าง
// ค่าใดค่าหนึ่งเป็นทางถอยที่ปิดฟีเจอร์ได้ทั้งระบบโดยไม่ต้อง deploy ใหม่
// · `byLevel` เป็นข้อยกเว้นรายระดับ — ไม่มี/พังรูปแบบ = ใช้ `time` ตัวเดิมทุกระดับ
//   (พฤติกรรมเท่ากับก่อนมีค่ารายระดับเป๊ะ ๆ ซึ่งเป็นทางถอยอีกชั้น)
export async function getDailyAttendanceCutoff() {
  const [time, start, byLevelRaw] = await Promise.all([
    getSetting("daily_attendance_cutoff_time"),
    getSetting("daily_attendance_cutoff_start"),
    getSetting("daily_attendance_cutoff_time_by_level")
  ]);
  return parseDailyAttendanceCutoff(time, start, byLevelRaw);
}

export function parseDailyAttendanceCutoff(time, start, byLevelRaw) {
  const normalizedTime = String(time || "").trim();
  const normalizedStart = String(start || "").trim();
  const validTime = CUTOFF_TIME_PATTERN.test(normalizedTime);
  const startTimestamp = Date.parse(normalizedStart + "T00:00:00Z");
  const validStart = /^\d{4}-\d{2}-\d{2}$/.test(normalizedStart)
    && Number.isFinite(startTimestamp)
    && new Date(startTimestamp).toISOString().slice(0, 10) === normalizedStart;
  if (!validTime || !validStart) return null;

  // รูปแบบ "อ.=09:45|ป.=09:15" — รายการไหนพังทิ้งเฉพาะรายการนั้น ไม่ใช่ทิ้งทั้งก้อน
  const byLevel = {};
  for (const part of String(byLevelRaw || "").split("|")) {
    const [levelRaw, valueRaw] = String(part).split("=");
    const level = levelOfGrade(String(levelRaw || "").trim());
    const value = String(valueRaw || "").trim();
    if (level && CUTOFF_TIME_PATTERN.test(value)) byLevel[level] = value;
  }
  return { time: normalizedTime, start: normalizedStart, byLevel };
}

// หาชั้นถัดไปตอนเลื่อนชั้น — คืน null ถ้าถึงชั้นสูงสุดที่เปิดสอนแล้ว (= จบการศึกษา)
// highestGrade มาจากค่าตั้งค่า highest_grade (เช่น 'ม.3' สำหรับโรงเรียนขยายโอกาส)
export function nextGrade(grade, highestGrade) {
  if (grade === highestGrade) return null; // ชั้นสูงสุด = จบ ไม่มีชั้นถัดไป
  const idx = GRADE_ORDER.indexOf(grade);
  if (idx === -1 || idx + 1 >= GRADE_ORDER.length) return null;
  return GRADE_ORDER[idx + 1];
}

// เลื่อน "ห้อง" ตามชั้นที่เลื่อนขึ้น เช่น 'ม.2/1' + เลื่อนเป็น 'ม.3' → 'ม.3/1'
// (ถ้าห้องขึ้นต้นด้วยชื่อชั้นเดิม ก็แทนที่ส่วนหน้าด้วยชั้นใหม่ ไม่งั้นคืนห้องเดิมไปเลย)
export function promoteClassroom(classroom, oldGrade, newGrade) {
  if (!classroom) return classroom;
  if (classroom.indexOf(oldGrade) === 0) return newGrade + classroom.slice(oldGrade.length);
  return classroom;
}

// เกณฑ์เดียวของรายงานและการ์ดขาดเรียนติดต่อกัน — สองหน้าต้อง import ค่านี้ ห้ามแยกเลขไว้รายหน้า
export const MIN_ABSENT_DAYS = 5;

export function buildAbsenceStreaks(rows, { minDays = MIN_ABSENT_DAYS } = {}) {
  const byStudent = new Map();
  for (const row of rows || []) {
    const studentId = String(row?.student_id || "");
    if (!studentId || !row?.attend_date) continue;
    if (!byStudent.has(studentId)) byStudent.set(studentId, []);
    byStudent.get(studentId).push(row);
  }

  const streaks = [];
  for (const [studentId, studentRows] of byStudent) {
    const ordered = [...studentRows].sort((a, b) =>
      String(a.attend_date).localeCompare(String(b.attend_date))
    );
    const latest = ordered[ordered.length - 1];
    let days = 0;
    let fromDate = "";
    const dates = [];
    for (let index = ordered.length - 1; index >= 0; index--) {
      const row = ordered[index];
      if (row.status !== "ขาด") break;
      days++;
      fromDate = row.attend_date;
      dates.push(row.attend_date);
    }
    if (days < minDays) continue;
    dates.reverse();
    streaks.push({
      studentId,
      days,
      fromDate,
      toDate: latest.attend_date,
      dates,
      gradeLevel: latest.grade_level,
      classroom: latest.classroom
    });
  }

  return streaks.sort((a, b) =>
    b.days - a.days || String(a.fromDate).localeCompare(String(b.fromDate))
  );
}

export async function loadAbsenceStreaks(year, {
  minDays = MIN_ABSENT_DAYS,
  asOf = toDateStr(bangkokNow()),
  years = null
} = {}) {
  const academicYears = years ?? await getAcademicYears();
  const range = academicYearRange(year, academicYears);
  if (!range) throw new Error("ไม่พบช่วงปีการศึกษาที่เลือก");
  const to = range.end < asOf ? range.end : asOf;
  if (to < range.start) return [];

  const candidateFromRaw = addDaysStr(asOf, -60);
  const candidateFrom = candidateFromRaw < range.start ? range.start : candidateFromRaw;
  const candidateResult = await fetchAllRows(() => sb.from("daily_attendance")
    .select("student_id,attend_date")
    .eq("status", "ขาด")
    .gte("attend_date", candidateFrom)
    .lte("attend_date", to), ["student_id", "attend_date"]);
  if (candidateResult.error) {
    throw new Error("โหลดข้อมูลคัดกรองการขาดเรียนไม่สำเร็จ: " + candidateResult.error.message);
  }

  const absentCounts = new Map();
  for (const row of candidateResult.data || []) {
    absentCounts.set(row.student_id, (absentCounts.get(row.student_id) || 0) + 1);
  }
  const candidateIds = [...absentCounts]
    .filter(([, count]) => count >= minDays)
    .map(([studentId]) => studentId);
  if (candidateIds.length === 0) return [];

  const detailResult = await fetchAllRowsByIds(ids => sb.from("daily_attendance")
    .select("student_id,attend_date,status,grade_level,classroom")
    .gte("attend_date", range.start)
    .lte("attend_date", to)
    .in("student_id", ids), candidateIds, ["student_id", "attend_date"]);
  if (detailResult.error) {
    throw new Error("โหลดประวัติการขาดเรียนไม่สำเร็จ: " + detailResult.error.message);
  }

  const recentCutoff = addDaysStr(asOf, -14);
  const streaks = buildAbsenceStreaks(detailResult.data || [], { minDays })
    .filter(item => item.toDate >= recentCutoff);
  if (streaks.length === 0) return [];

  const activeStudents = await getActiveStudents();
  const activeById = new Map(activeStudents.map(student => [String(student.id), student]));
  return streaks.flatMap(item => {
    const student = activeById.get(String(item.studentId));
    if (!student) return [];
    return [{
      studentId: item.studentId,
      name: student.name,
      studentNo: student.student_no,
      gradeLevel: item.gradeLevel,
      classroom: item.classroom,
      days: item.days,
      fromDate: item.fromDate,
      toDate: item.toDate,
      dates: item.dates
    }];
  });
}

// ประวัติเฉพาะช่วงขาดที่มีสถานะอื่นตามหลังแล้ว — ช่วงท้ายที่ยังขาดเป็นของรายงานเดิม
export function buildAbsenceEpisodes(rows, { minDays = MIN_ABSENT_DAYS } = {}) {
  const byStudent = new Map();
  for (const row of rows || []) {
    const studentId = String(row?.student_id || "");
    if (!studentId || !row?.attend_date) continue;
    if (!byStudent.has(studentId)) byStudent.set(studentId, []);
    byStudent.get(studentId).push(row);
  }

  const history = [];
  for (const [studentId, studentRows] of byStudent) {
    const ordered = [...studentRows].sort((a, b) =>
      String(a.attend_date).localeCompare(String(b.attend_date))
    );
    const latest = ordered[ordered.length - 1];
    const episodes = [];
    let dates = [];
    for (const row of ordered) {
      if (row.status === "ขาด") {
        dates.push(row.attend_date);
        continue;
      }
      if (dates.length >= minDays) {
        episodes.push({
          fromDate: dates[0],
          toDate: dates[dates.length - 1],
          days: dates.length,
          endDate: row.attend_date,
          endStatus: row.status
        });
      }
      dates = [];
    }
    if (!episodes.length) continue;
    history.push({
      studentId,
      gradeLevel: latest.grade_level,
      classroom: latest.classroom,
      episodes: episodes.reverse(),
      latest: { date: latest.attend_date, status: latest.status },
      trailingAbsent: { days: dates.length, dates }
    });
  }
  return history;
}

export async function loadAbsenceHistory(year, {
  minDays = MIN_ABSENT_DAYS,
  asOf = toDateStr(bangkokNow()),
  years = null
} = {}) {
  try {
    const range = academicYearRange(year, years ?? await getAcademicYears());
    if (!range) throw new Error("ไม่พบช่วงปีการศึกษาที่เลือก");
    const to = range.end < asOf ? range.end : asOf;
    if (to < range.start) return [];

    const candidateResult = await fetchAllRows(() => sb.from("daily_attendance")
      .select("student_id,attend_date")
      .eq("status", "ขาด")
      .gte("attend_date", range.start)
      .lte("attend_date", to), ["student_id", "attend_date"]);
    if (candidateResult.error) throw candidateResult.error;
    const absentCounts = new Map();
    for (const row of candidateResult.data || []) {
      absentCounts.set(row.student_id, (absentCounts.get(row.student_id) || 0) + 1);
    }
    const candidateIds = [...absentCounts]
      .filter(([, count]) => count >= minDays)
      .map(([studentId]) => studentId);
    if (!candidateIds.length) return [];

    const detailResult = await fetchAllRowsByIds(ids => sb.from("daily_attendance")
      .select("student_id,attend_date,status,grade_level,classroom")
      .gte("attend_date", range.start)
      .lte("attend_date", to)
      .in("student_id", ids), candidateIds, ["student_id", "attend_date"]);
    if (detailResult.error) throw detailResult.error;
    const episodes = buildAbsenceEpisodes(detailResult.data || [], { minDays });
    if (!episodes.length) return [];
    const activeStudents = await getActiveStudents();
    const activeById = new Map(activeStudents.map(student => [String(student.id), student]));
    return episodes.flatMap(item => {
      const student = activeById.get(item.studentId);
      if (!student) return [];
      return [{
        studentId: item.studentId,
        name: student.name,
        studentNo: student.student_no,
        gradeLevel: item.gradeLevel,
        classroom: item.classroom,
        episodes: item.episodes,
        latest: item.latest,
        trailingAbsent: item.trailingAbsent
      }];
    });
  } catch (error) {
    throw new Error("โหลดประวัติการขาดเรียนไม่สำเร็จ: " + (error.message || error));
  }
}

// ห้องประจำชั้นของบัญชี แยกตามปี — ใช้ร่วมกันทั้งหน้ารายงานเต็มและการ์ดภาพรวม
// ค่าใน Set ใช้รูป grade_level + NUL + classroom ให้ตรงกับคีย์ห้องของทั้งสองหน้า
export async function loadMyHomeroomRooms(userId, { activeOnly = false } = {}) {
  const byYear = new Map();
  if (!userId) return byYear;
  const staff = sb.from("staff").select("id").eq("user_id", userId);
  const me = await (activeOnly ? staff.eq("is_active", true) : staff).maybeSingle();
  if (me.error) throw new Error("ตรวจข้อมูลครูประจำชั้นไม่สำเร็จ: " + me.error.message);
  if (!me.data) return byYear;
  const result = await sb.from("homeroom_teachers")
    .select("year,grade_level,classroom")
    .eq("staff_id", me.data.id);
  if (result.error) throw new Error("อ่านห้องครูประจำชั้นไม่สำเร็จ: " + result.error.message);
  for (const row of result.data || []) {
    const year = String(row.year);
    if (!byYear.has(year)) byYear.set(year, new Set());
    byYear.get(year).add(String(row.grade_level || "") + "\u0000" + String(row.classroom || ""));
  }
  return byYear;
}

export async function getActiveStudents() {
  const { data, error } = await fetchAllRows(() => sb.from("students")
    .select("*")
    .eq("graduated", false)
    .eq("left_school", false), ["grade_level", "classroom", "student_no", "id"]);
  if (error) return [];
  return data || [];
}

// ประวัติชั้น/ห้องของนักเรียนในปีการศึกษาที่ระบุ
// ไม่กรอง graduated/left_school เพราะรายงานย้อนหลังต้องเห็นรายชื่อในปีนั้นครบ
// studentIds ส่งมาเฉพาะเมื่ออยากอ่าน placement ของรายชื่อบางกลุ่ม (เช่น roster ของรายวิชา)
const studentPlacementsInFlight = new Map();

export async function getStudentPlacements(year, studentIds = null) {
  if (!year) return { data: [], error: null };

  const columns = "id,student_id,year,grade_level,classroom,student:student_id(id,student_no,name,graduated,left_school,student_type,created_at)";
  const order = ["grade_level", "classroom", "id"];
  if (Array.isArray(studentIds)) {
    const { data, error } = await fetchAllRowsByIds(ids => sb.from("student_year_placements")
      .select(columns).eq("year", year).in("student_id", ids), studentIds, order);
    const rows = data || [];
    // เรียงทั้งผลลัพธ์เมื่อรวมจากหลายก้อน เพื่อให้ลำดับชั้นและห้องต่อเนื่อง
    if (studentIds.length > ID_CHUNK) {
      rows.sort((a, b) => a.grade_level.localeCompare(b.grade_level) ||
        a.classroom.localeCompare(b.classroom) || a.id.localeCompare(b.id));
    }
    return { data: rows, error };
  }
  const load = () => fetchAllRows(() => sb.from("student_year_placements")
    .select(columns).eq("year", year), order);
  if (studentIds !== null) {
    const { data, error } = await load();
    return { data: data || [], error };
  }

  // รวมเฉพาะคำขอปีเดียวกันที่ยังไม่จบ ไม่เก็บข้อมูลข้ามการโหลดหลังบันทึก
  const key = String(year);
  let request = studentPlacementsInFlight.get(key);
  if (!request) {
    request = load().finally(() => studentPlacementsInFlight.delete(key));
    studentPlacementsInFlight.set(key, request);
  }
  const { data, error } = await request;
  // ผู้เรียกแต่ละรายจัดเรียง/เพิ่ม/ลบสมาชิก array ของตัวเองได้
  return { data: (data || []).slice(), error };
}

// รูปแบบจำนวนเงินกลาง — หน้าการเงินใช้ทศนิยม 2 ตำแหน่งตามค่าเริ่มต้น
// จุดที่ต้องการแบบกระชับ (เช่นงบประมาณบน dashboard) ส่ง minimumFractionDigits:0 ได้
export function formatMoney(value, {
  minimumFractionDigits = 2,
  maximumFractionDigits = 2
} = {}) {
  const amount = Number(value);
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits,
    maximumFractionDigits
  }).format(Number.isFinite(amount) ? amount : 0) + " บาท";
}

const THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const THAI_PLACES = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

function thaiNumberUnderMillion(value) {
  const digits = String(Math.trunc(value));
  let text = "";
  for (let index = 0; index < digits.length; index++) {
    const digit = Number(digits[index]);
    if (!digit) continue;
    const place = digits.length - index - 1;
    if (place === 1 && digit === 1) text += "สิบ";
    else if (place === 1 && digit === 2) text += "ยี่สิบ";
    else if (place === 0 && digit === 1 && digits.length > 1) text += "เอ็ด";
    else text += THAI_DIGITS[digit] + THAI_PLACES[place];
  }
  return text;
}

function thaiIntegerText(value) {
  const integer = Math.trunc(value);
  if (integer < 1000000) return thaiNumberUnderMillion(integer);
  const millions = Math.floor(integer / 1000000);
  const remainder = integer % 1000000;
  return thaiIntegerText(millions) + "ล้าน" + (remainder ? thaiNumberUnderMillion(remainder) : "");
}

export function bahtText(value) {
  const parsed = Number(String(value ?? "").replaceAll(",", ""));
  if (!Number.isFinite(parsed)) return "ศูนย์บาทถ้วน";
  const negative = parsed < 0;
  const totalSatang = Math.round(Math.abs(parsed) * 100);
  const baht = Math.floor(totalSatang / 100);
  const satang = totalSatang % 100;
  if (!baht && !satang) return "ศูนย์บาทถ้วน";
  let text = negative ? "ลบ" : "";
  if (baht) text += thaiIntegerText(baht) + "บาท";
  if (satang) text += thaiIntegerText(satang) + "สตางค์";
  else text += "ถ้วน";
  return text;
}

// ---------- ออมทรัพย์นักเรียน ----------
// จัดกลุ่มยอดคงเหลือทั้งห้อง → Map(student_id -> ยอด) เรียกครั้งเดียวไม่ต้องวน query รายคน
export function summarizeSavingsByStudent(txns) {
  const grouped = new Map();
  for (const txn of (Array.isArray(txns) ? txns : [])) {
    if (!txn?.student_id) continue;
    if (!grouped.has(txn.student_id)) grouped.set(txn.student_id, []);
    grouped.get(txn.student_id).push(txn);
  }
  return new Map([...grouped].map(([studentId, rows]) => [studentId, computeSavingsBalance(rows)]));
}

// ---------- ทุนการศึกษา ----------
// ยอดคงเหลือ = ยอดยกมา + รับทุน − จ่ายค่าใช้จ่าย − คืนเงินคงเหลือ
// ข้ามรายการที่ยกเลิกและชนิดที่ไม่รู้จัก เพื่อไม่ให้ข้อมูลผิดรูปเปลี่ยนยอดเงินจริง
export function computeScholarshipBalance(txns) {
  return (Array.isArray(txns) ? txns : []).reduce((balance, txn) => {
    if (txn?.voided_at) return balance;
    const amount = Number(txn?.amount);
    if (!Number.isFinite(amount)) return balance;
    if (txn.kind === "ยอดยกมา" || txn.kind === "รับทุน") return balance + amount;
    if (txn.kind === "จ่ายค่าใช้จ่าย" || txn.kind === "คืนเงินคงเหลือ") return balance - amount;
    return balance;
  }, 0);
}

// จัดกลุ่มยอดทุน → Map(student_id -> ยอด) โดยใช้สูตรกลางเดียวกับรายคน
export function summarizeScholarshipByStudent(txns) {
  const grouped = new Map();
  for (const txn of (Array.isArray(txns) ? txns : [])) {
    if (!txn?.student_id) continue;
    if (!grouped.has(txn.student_id)) grouped.set(txn.student_id, []);
    grouped.get(txn.student_id).push(txn);
  }
  return new Map([...grouped].map(([studentId, rows]) => [studentId, computeScholarshipBalance(rows)]));
}

// ---------- ค่าใช้จ่ายนักเรียน ----------
// amount ของส่วนลด/เงินอุดหนุนเป็นลบจาก generated column ในฐานอยู่แล้ว
// ฟังก์ชันชุดนี้จึงรวม amount ตรง ๆ และไม่กลับเครื่องหมายซ้ำ
export function computeStockBalance(moves) {
  return (Array.isArray(moves) ? moves : []).reduce((sum, move) => {
    const qty = Number(move?.qty);
    return Number.isFinite(qty) ? sum + qty : sum;
  }, 0);
}

export function summarizeFeeByRoom(charges, placements, payments = []) {
  const chargesByStudent = new Map();
  for (const charge of (Array.isArray(charges) ? charges : [])) {
    if (charge?.voided_at || !charge?.student_id) continue;
    if (!chargesByStudent.has(charge.student_id)) chargesByStudent.set(charge.student_id, []);
    chargesByStudent.get(charge.student_id).push(charge);
  }
  const roomMap = new Map();
  for (const placement of (Array.isArray(placements) ? placements : [])) {
    if (!placement?.student_id || !placement?.grade_level || !placement?.classroom) continue;
    const key = [placement.year || "", placement.grade_level, placement.classroom].join("\u0000");
    if (!roomMap.has(key)) roomMap.set(key, {
      year:placement.year || "", grade_level:placement.grade_level, classroom:placement.classroom,
      students:[], charged:0, credited:0, paid:0, outstanding:0
    });
    const studentCharges = chargesByStudent.get(placement.student_id) || [];
    const studentPayments = (Array.isArray(payments) ? payments : []).filter(payment => payment?.student_id === placement.student_id);
    const summary = computeFeeOutstanding(studentCharges, studentPayments);
    const room = roomMap.get(key);
    room.students.push({ placement, charges:studentCharges, ...summary });
    room.charged += summary.charged;
    room.credited += summary.credited;
    room.paid += summary.paid;
    room.outstanding += summary.outstanding;
  }
  return [...roomMap.values()].sort((a, b) => {
    const yearDiff = String(b.year).localeCompare(String(a.year), "th", { numeric:true });
    if (yearDiff) return yearDiff;
    const gradeDiff = GRADE_ORDER.indexOf(a.grade_level) - GRADE_ORDER.indexOf(b.grade_level);
    return gradeDiff || String(a.classroom).localeCompare(String(b.classroom), "th", { numeric:true });
  });
}

// ยอดที่เบิกได้จริง = ยอดคงเหลือ − คำขอที่ยังรอจ่าย
// รับรายการของนักเรียนคนเดียว; คำขอที่จ่ายแล้ว/ยกเลิกไม่กันยอดไว้
export function computeAvailableToWithdraw(txns, pendingRequests) {
  const pending = (Array.isArray(pendingRequests) ? pendingRequests : []).reduce((total, request) => {
    if (request?.status !== "รอจ่าย") return total;
    const amount = Number(request.amount);
    return Number.isFinite(amount) ? total + amount : total;
  }, 0);
  return computeSavingsBalance(txns) - pending;
}

// ยอดค้างส่ง = เฉพาะเงินฝากที่ยังไม่ถูกผูกกับรอบส่งเงิน
// รายการถอน/ยอดยกมาไม่เกี่ยว เพราะฝ่ายการเงินเป็นผู้จ่ายเงินถอนเอง
export function computeUnremitted(txns) {
  return (Array.isArray(txns) ? txns : []).reduce((total, txn) => {
    if (txn?.kind !== "ฝาก" || txn.remittance_id != null) return total;
    const amount = Number(txn.amount);
    return Number.isFinite(amount) ? total + amount : total;
  }, 0);
}

// ค่ารถที่ครูรับเงินสดไว้แล้วแต่ยังไม่ได้ส่งฝ่ายการเงิน — เกณฑ์เดียวกับ transport-remit.html
export function computeTransportUnremitted(payments) {
  return (Array.isArray(payments) ? payments : []).reduce((total, row) => {
    if (row?.method !== "เงินสด" || row.remittance_id != null) return total;
    const amount = Number(row.amount);
    return Number.isFinite(amount) ? total + amount : total;
  }, 0);
}

// สรุปรายงานออมทรัพย์: รายรับ/ถอนอิงช่วงวันที่ แต่ยอดคงเหลือและค้างส่งเป็นยอดสะสมตลอดกาล
export function summarizeSavingsReport(txns, { from, to } = {}) {
  const rows = Array.isArray(txns) ? txns : [];
  const inRange = txn => (!from || txn?.txn_date >= from) && (!to || txn?.txn_date <= to);
  let collectedInRange = 0;
  let withdrawnInRange = 0;

  for (const txn of rows) {
    const amount = Number(txn?.amount);
    if (!Number.isFinite(amount) || !inRange(txn)) continue;
    if (txn.kind === "ฝาก") collectedInRange += amount;
    if (txn.kind === "ถอน") withdrawnInRange += amount;
  }

  return {
    collectedInRange,
    withdrawnInRange,
    balanceLifetime: computeSavingsBalance(rows),
    unremitted: computeUnremitted(rows)
  };
}

// รายชื่อนักเรียนที่ลงทะเบียนในวิชานี้ (ผ่านตาราง enrollments) เรียงตามเลขที่
// ใช้แทนการดึง "นักเรียนทั้งหมด" แบบเดิม — วิชาไหนยังไม่มีใครลงทะเบียนจะได้ [] เปล่าๆ
// หมายเหตุ: ไม่กรอง graduated ออก เพราะเป็น "รายชื่อในวิชานั้นๆ" (ผูกปีอยู่แล้ว) เด็กจบไปแล้ว
// แต่ต้องยังเห็นในวิชาปีเก่าที่เคยเรียน เพื่อดูคะแนนย้อนหลังได้
export async function getRosterForSubject(subjectId) {
  const { data, error } = await sb
    .from("enrollments")
    .select("student:student_id(*)")
    .eq("subject_id", subjectId);
  if (error) return [];
  return (data || [])
    .map(e => e.student)
    .filter(Boolean)
    .sort((a, b) => (a.student_no || "").localeCompare(b.student_no || ""));
}

// ความคืบหน้าหน้ากรอกคะแนนนับเฉพาะนักเรียนที่อยู่ใน roster และห้องที่เลือก
export function computeEntryProgress({ units = [], roster = [], examScores = [], roomFilter = "", half = null }) {
  const visible = (roster || []).filter(student => !roomFilter || attendanceRoomLabel(student.grade_level, student.classroom) === roomFilter);
  const ids = new Set(visible.map(student => student.id));
  const kinds = { "วิชา": [], "สมรรถนะหลัก": [] };
  let collectDone = 0, collectTotal = 0, partCount = 0;
  for (const unit of (units || []).filter(u => u.counts_score !== false)) {
    const indicators = [];
    for (const indicator of (unit.indicators || []).slice().sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0)).filter(i => i.counts_score !== false)) {
      const collections = (indicator.collections || []).filter(collection => !half || collection.half === half)
        .slice().sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0)).map(collection => {
        const filled = new Set((collection.scores || []).filter(score => ids.has(score.student_id)).map(score => score.student_id)).size;
        const total = visible.length;
        const state = total > 0 && filled === total ? "done" : filled > 0 ? "part" : "empty";
        if (unit.kind === "วิชา") {
          collectTotal++;
          if (state === "done") collectDone++;
          if (state === "part") partCount++;
        }
        return { ...collection, collectionId: collection.id, seq: collection.seq, max: Number(collection.max_score), filled, total, state };
      });
      if (!half || collections.length) indicators.push({ ...indicator, collections, doneCount:collections.filter(c => c.state === "done").length, collectionCount:collections.length });
    }
    if (kinds[unit.kind] && (!half || indicators.length)) kinds[unit.kind].push({ ...unit, indicators });
  }
  const scored = new Set((examScores || []).filter(score => ids.has(score.student_id) && (!half || score.half === half)).map(score => score.student_id));
  return { kinds, units:kinds, collectDone, collectTotal, partCount, exam:{ filled:scored.size, total:visible.length } };
}

// ห้องจาก roster จริงเท่านั้น เด็กเรียนซ้ำอยู่ในห้องของตัวเอง
export function buildEntryRooms(roster = [], subject = {}) {
  const byRoom = new Map();
  for (const student of roster || []) {
    if (!String(student.classroom || "").trim()) continue;
    const classroom = attendanceRoomLabel(student.grade_level, student.classroom);
    const row = byRoom.get(classroom) || { classroom, count:0, retakeCount:0 };
    row.count++;
    if (student.grade_level && subject.grade_level && student.grade_level !== subject.grade_level) row.retakeCount++;
    byRoom.set(classroom, row);
  }
  const rank = classroom => {
    const grade = classroom.match(/^(อ\.[1-3]|ป\.[1-6]|ม\.[1-6])\//)?.[1] || classroom;
    const index = GRADE_ORDER.indexOf(grade);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...byRoom.values()].sort((a, b) => rank(a.classroom) - rank(b.classroom) ||
    a.classroom.localeCompare(b.classroom, "th", { numeric:true }));
}

// คำนวณการเปลี่ยนคะแนนโดยไม่ทำให้เลข 0 กลายเป็นช่องว่าง
export function diffScoreInputs({ original = new Map(), next = new Map(), max }) {
  const upserts = [], deletes = [], invalid = [];
  for (const [key, raw] of next) {
    const value = String(raw ?? "").trim();
    const previous = String(original.get(key) ?? "").trim();
    if (value === "") {
      if (previous !== "") deletes.push(key);
      continue;
    }
    const number = Number(value);
    const reason = !Number.isFinite(number) ? "nan" : number < 0 ? "negative" : number > Number(max) ? "over" : null;
    if (reason) { invalid.push({ key, reason }); continue; }
    if (previous === "" || Number(previous) !== number) upserts.push({ key, value:number });
  }
  return { upserts, deletes, invalid };
}

// ============================================================
// บันทึกหลังสอน — 1 บันทึกผูกได้หลายครั้งที่เช็คชื่อ
// ------------------------------------------------------------
// หน้าเช็คชื่อเป็นจุดเขียนใน Slice 1; หน้ารวม/พิมพ์เป็น Slice ถัดไป
// RLS เป็นตัวตัดสินสิทธิ์ทั้งหมด ผู้เรียกไม่ต้องส่งข้อมูลผู้สร้างหรือเวลาแก้ไข
// ============================================================

function lessonSessionFromLink(row) {
  const nested = row?.attendance_sessions;
  const session = Array.isArray(nested) ? nested[0] : nested;
  if (!session) return null;
  return { ...session, attendance_records:session.attendance_records || [] };
}

// สูตรเดียวสำหรับหน้าเช็คชื่อและหลักฐานพิมพ์ รวมครึ่งคาบโดยไม่ปัด
export function summarizeLessonLogSessions(sessions, plannedPeriods = null) {
  const rows = Array.isArray(sessions) ? sessions.filter(Boolean) : [];
  const dates = rows.map(row => String(row.session_date || "")).filter(Boolean).sort();
  const totalPeriods = rows.reduce((sum, row) => sum + (Number(row.periods_covered) || 0), 0);
  const plannedText = String(plannedPeriods ?? "").trim();
  const planned = plannedText ? Number(plannedText) : null;
  const difference = Number.isFinite(planned) ? totalPeriods - planned : null;
  return {
    totalPeriods,
    sessionCount: rows.length,
    firstDate: dates[0] || null,
    lastDate: dates[dates.length - 1] || null,
    plannedPeriods: Number.isFinite(planned) ? planned : null,
    difference,
    matchesPlanned: difference === null ? null : Math.abs(difference) < 0.0001
  };
}

// “ลา” ไม่ใช่ “ขาด” — หลักฐานนิเทศต้องแยกสองสถานะนี้
export function lessonSessionAttendanceCounts(sessionRow) {
  const records = sessionRow?.attendance_records || [];
  let present = 0, leave = 0, absent = 0;
  for (const row of records) {
    if (row.status === "มา" || row.status === "มาสาย") present++;
    else if (row.status === "ลาป่วย" || row.status === "ลากิจ") leave++;
    else absent++;
  }
  return { present, leave, absent };
}

// หลักฐานทุกคาบของบันทึก ไม่ตัดคาบนอกช่วงค้นหาออกจากยอดบนกระดาษ
export function summarizeLessonLogForPrint(log) {
  const sessions = log?.sessions || [];
  const summary = summarizeLessonLogSessions(sessions, log?.planned_periods);
  const days = summary.firstDate && summary.lastDate
    ? Math.round((Date.parse(summary.lastDate + "T00:00:00Z") - Date.parse(summary.firstDate + "T00:00:00Z")) / 86400000) + 1
    : 0;
  const counts = sessions.reduce((total, row) => {
    const count = lessonSessionAttendanceCounts(row);
    total.present += count.present;
    total.leave += count.leave;
    total.absent += count.absent;
    return total;
  }, { present:0, leave:0, absent:0 });
  return { ...summary, weeks:Math.ceil(days / 7), ...counts };
}

export async function loadLessonLogs({ createdBy, year, term, subjectId, from, to } = {}) {
  if (typeof createdBy !== "string" || !createdBy.trim()) throw new Error("ต้องระบุครูผู้สอนของบันทึกหลังสอน");
  createdBy = createdBy.trim();
  if (from && to && from > to) throw new Error("วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด");
  const rows = [];
  // แบ่งหน้าเพื่อให้ปุ่มพิมพ์ทั้งหมดไม่ตกหล่นเมื่อเกินเพดานต่อคำขอ
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    let query = sb.from("lesson_logs")
      .select("*,subject:subjects!inner(id,name,code,grade_level,year,term,level,owner_id),plan:lesson_plans!lesson_logs_plan_id_fkey(seq),lesson_log_sessions(attendance_sessions(id,subject_id,session_date,periods_covered,attendance_records(status)))");
    if (createdBy !== "all") query = query.eq("created_by", createdBy);
    if (year) query = query.eq("subject.year", year);
    if (term) query = query.eq("subject.term", term);
    if (subjectId) query = query.eq("subject_id", subjectId);
    const { data, error } = await query.order("created_at", { ascending:false })
      .order("id", { ascending:false }).range(offset, offset + pageSize - 1);
    if (error) throw new Error("โหลดบันทึกหลังสอนไม่สำเร็จ: " + error.message);
    rows.push(...(data || []));
    if ((data || []).length < pageSize) break;
  }
  const logs = rows.map(row => {
    const { lesson_log_sessions, ...log } = row;
    return {
      ...log,
      subject:Array.isArray(row.subject) ? row.subject[0] : row.subject,
      sessions:(lesson_log_sessions || []).map(lessonSessionFromLink).filter(Boolean)
        .sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)))
    };
  });
  const inRange = date => (!from || date >= from) && (!to || date <= to);
  const matchingPlans = new Set(logs.filter(log => {
    if (!from && !to) return true;
    // อนุบาลใช้วันเขียนบันทึกตามเวลาไทย เพราะไม่มีวันที่เช็คชื่อ
    if (log.subject?.level === "อนุบาล") return log.created_at && inRange(new Date(log.created_at).toLocaleDateString("en-CA", { timeZone:"Asia/Bangkok" }));
    return log.sessions.some(row => inRange(row.session_date));
  }).map(log => log.continues_log_id || log.id));
  return logs.filter(log => matchingPlans.has(log.continues_log_id || log.id)).sort((a, b) =>
    String(summarizeLessonLogSessions(b.sessions).lastDate || "")
      .localeCompare(String(summarizeLessonLogSessions(a.sessions).lastDate || ""))
  );
}

// โหลดคาบแยกจากใบ เพื่อแบ่งหน้าได้ครบ รวมแผนที่มีรอบ/คาบเกินเพดานคำขอ
async function lessonLogPlansFromRoots(roots) {
  if (!roots.length) return [];
  const rounds = [...roots];
  for (let offset = 0; offset < roots.length; offset += 100) {
    const result = await fetchAllRows(() => sb.from("lesson_logs").select("*")
      .in("continues_log_id", roots.slice(offset, offset + 100).map(row => row.id)));
    if (result.error) throw new Error("โหลดรอบของแผนไม่สำเร็จ: " + result.error.message);
    rounds.push(...(result.data || []));
  }
  const byId = new Map(rounds.map(row => [row.id, { ...row, sessions:[] }]));
  const ids = [...byId.keys()];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const result = await fetchAllRows(() => sb.from("lesson_log_sessions")
      .select("log_id,attendance_sessions(id,subject_id,session_date,periods_covered,attendance_records(status))")
      .in("log_id", ids.slice(offset, offset + 100)), ["log_id", "session_id"]);
    if (result.error) throw new Error("โหลดคาบของแผนไม่สำเร็จ: " + result.error.message);
    for (const link of result.data || []) {
      const session = lessonSessionFromLink(link);
      if (session && byId.has(link.log_id)) byId.get(link.log_id).sessions.push(session);
    }
  }
  for (const round of byId.values()) round.sessions.sort((a, b) =>
    String(a.session_date || "").localeCompare(String(b.session_date || "")) || String(a.id).localeCompare(String(b.id)));
  return roots.map(root => ({ ...root, rounds:[...byId.values()]
    .filter(row => (row.continues_log_id || row.id) === root.id)
    .sort((a, b) => String(summarizeLessonLogSessions(a.sessions).firstDate || "")
      .localeCompare(String(summarizeLessonLogSessions(b.sessions).firstDate || "")) ||
      String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.id).localeCompare(String(b.id))) }));
}

export async function loadLessonLogPlanOptions(subjectId, { excludeLogId } = {}) {
  if (!subjectId) return [];
  const { data:{ session }, error } = await sb.auth.getSession();
  if (error) throw new Error("ตรวจบัญชีผู้บันทึกไม่สำเร็จ: " + error.message);
  if (!session) throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนเลือกแผน");
  const result = await fetchAllRows(() => {
    let query = sb.from("lesson_logs").select("*").eq("subject_id", subjectId)
      .eq("created_by", session.user.id).is("continues_log_id", null);
    if (excludeLogId) query = query.neq("id", excludeLogId);
    return query;
  });
  if (result.error) throw new Error("โหลดแผนเดิมไม่สำเร็จ: " + result.error.message);
  const plans = await lessonLogPlansFromRoots(result.data || []);
  return plans.sort((a, b) => String(summarizeLessonLogSessions(b.rounds.flatMap(row => row.sessions)).lastDate || "")
    .localeCompare(String(summarizeLessonLogSessions(a.rounds.flatMap(row => row.sessions)).lastDate || "")) ||
    String(b.created_at || "").localeCompare(String(a.created_at || "")) || String(b.id).localeCompare(String(a.id))).slice(0, 20);
}

export async function loadLessonLogPlan(rootId) {
  if (!rootId) return null;
  const result = await sb.from("lesson_logs").select("*").eq("id", rootId).is("continues_log_id", null).maybeSingle();
  if (result.error) throw new Error("โหลดแผนเดิมไม่สำเร็จ: " + result.error.message);
  if (!result.data) return null;
  return (await lessonLogPlansFromRoots([result.data]))[0];
}

// นับคาบของเจ้าของวิชา ไม่ขึ้นกับว่าใครเป็นคนเช็คชื่อหรือเขียนบันทึก
export async function loadLessonLogCoverage({ userId, year, term, subjectId, from, to, includeKindergarten = false } = {}) {
  if (typeof userId !== "string" || !userId.trim()) throw new Error("ไม่พบเจ้าของคาบที่ต้องตรวจสอบ");
  if (from && to && from > to) throw new Error("วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด");
  const sessionResult = await fetchAllRows(() => {
    let query = sb.from("attendance_sessions")
      .select("id,subject_id,session_date,periods_covered,subject:subjects!inner(id,name,grade_level,year,term),lesson_log_sessions(session_id)")
      .eq("subject.owner_id", userId);
    if (year) query = query.eq("subject.year", year);
    if (term) query = query.eq("subject.term", term);
    if (subjectId) query = query.eq("subject_id", subjectId);
    if (from) query = query.gte("session_date", from);
    if (to) query = query.lte("session_date", to);
    return query;
  });
  if (sessionResult.error) throw new Error("ตรวจสอบคาบในบันทึกไม่สำเร็จ: " + sessionResult.error.message);
  const sessions = (sessionResult.data || []).map(row => ({
    ...row, subject:Array.isArray(row.subject) ? row.subject[0] : row.subject
  }));
  const linked = row => Array.isArray(row.lesson_log_sessions)
    ? row.lesson_log_sessions.length > 0 : !!row.lesson_log_sessions;
  const written = sessions.filter(linked);
  const missing = sessions.filter(row => !linked(row))
    .sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)) || String(a.id).localeCompare(String(b.id)));
  const coverageByDay = new Map();
  if (missing.length) {
    const subjectIds = [...new Set(missing.map(row => row.subject_id))];
    const dates = missing.map(row => row.session_date).sort();
    // จำกัดวิชาและวันก่อนอ่านบริบท แบ่งทั้งรายวิชาและแถวเพื่อไม่ตกหล่นหรือได้ URL ยาวเกินไป
    for (let offset = 0; offset < subjectIds.length; offset += 100) {
      const ids = subjectIds.slice(offset, offset + 100);
      const result = await fetchAllRows(() => sb.from("coverage_assignments")
        .select("id,subject_id,cover_date,source,worksheet_note,arrangement")
        .eq("kind", "วิชา").eq("arrangement", "สอนแทน").in("subject_id", ids)
        .gte("cover_date", dates[0]).lte("cover_date", dates.at(-1)));
      if (result.error) throw new Error("โหลดบริบทสอนแทนไม่สำเร็จ: " + result.error.message);
      for (const row of result.data || []) {
        const key = row.subject_id + "|" + row.cover_date;
        const previous = coverageByDay.get(key);
        if (!previous || (!previous.worksheet_note && row.worksheet_note)) {
          coverageByDay.set(key, { source:row.source, worksheet_note:row.worksheet_note });
        }
      }
    }
  }
  const result = {
    total:summarizeLessonLogSessions(sessions).totalPeriods,
    written:summarizeLessonLogSessions(written).totalPeriods,
    missing:missing.map(row => ({
      session_id:row.id, subject_id:row.subject_id, subject_name:row.subject?.name || "ไม่พบชื่อวิชา",
      grade_level:row.subject?.grade_level || "", session_date:row.session_date,
      periods_covered:Number(row.periods_covered) || 0,
      coverage:coverageByDay.get(row.subject_id + "|" + row.session_date) || null
    })),
    // ให้หน้าเติมปี/วิชาได้แม้ยังไม่มีบันทึกสักใบ โดยไม่ต้องโหลดข้อมูลครูอื่น
    subjects:[...new Map(sessions.filter(row => row.subject).map(row => [row.subject.id, row.subject])).values()]
  };
  if (includeKindergarten && !term) {
    const kg = await fetchAllRows(() => {
      let query = sb.from("lesson_plans")
        .select("id,seq,title,planned_periods,submitted_at,subject:subjects!inner(id,name,grade_level,year,term,level),lesson_logs!lesson_logs_plan_id_fkey(id)")
        .eq("subject.owner_id",userId).eq("subject.level","อนุบาล");
      if (year) query = query.eq("subject.year",year);
      if (subjectId) query = query.eq("subject_id",subjectId);
      // ตัวกรองของแผนใช้วันที่ส่งตามเวลาไทย
      if (from) query = query.gte("submitted_at",from+"T00:00:00+07:00");
      if (to) query = query.lt("submitted_at",addDaysStr(to,1)+"T00:00:00+07:00");
      return query;
    });
    if (kg.error) throw new Error("ตรวจสอบบันทึกรายสัปดาห์ไม่สำเร็จ: " + kg.error.message);
    const weekly = kg.data || [];
    result.missingPlans = weekly.filter(row => !row.lesson_logs?.length)
      .sort((a,b) => a.seq - b.seq || a.id.localeCompare(b.id));
    const subjects = new Map(result.subjects.map(row => [row.id,row]));
    for (const row of weekly) if (row.subject) subjects.set(row.subject.id,row.subject);
    result.subjects = [...subjects.values()];
  }
  return result;
}

export async function loadLessonLogBySession(sessionId) {
  if (!sessionId) return null;
  const linkRes = await sb.from("lesson_log_sessions")
    .select("log_id")
    .eq("session_id", sessionId)
    .maybeSingle();
  if (linkRes.error) throw new Error("โหลดบันทึกหลังสอนไม่สำเร็จ: " + linkRes.error.message);
  if (!linkRes.data?.log_id) return null;

  const [logRes, sessionsRes] = await Promise.all([
    sb.from("lesson_logs").select("*").eq("id", linkRes.data.log_id).single(),
    sb.from("lesson_log_sessions")
      .select("session_id,attendance_sessions(id,subject_id,session_date,periods_covered,attendance_records(status))")
      .eq("log_id", linkRes.data.log_id)
  ]);
  if (logRes.error) throw new Error("โหลดบันทึกหลังสอนไม่สำเร็จ: " + logRes.error.message);
  if (sessionsRes.error) {
    throw new Error("โหลดครั้งที่อยู่ในบันทึกหลังสอนไม่สำเร็จ: " + sessionsRes.error.message);
  }
  const sessions = (sessionsRes.data || []).map(lessonSessionFromLink).filter(Boolean)
    .sort((a, b) => String(b.session_date || "").localeCompare(String(a.session_date || "")));
  return { ...logRes.data, sessions };
}

export async function loadUnlinkedSessions(subjectIds, { withinDays = 60 } = {}) {
  const ids = [...new Set((Array.isArray(subjectIds) ? subjectIds : []).filter(Boolean))];
  if (!ids.length) return [];
  const days = Math.max(1, Math.floor(Number(withinDays) || 60));
  const fromDate = addDaysStr(toDateStr(bangkokNow()), -(days - 1));
  const sessionsRes = await sb.from("attendance_sessions")
    .select("id,subject_id,session_date,periods_covered,attendance_records(status)")
    .in("subject_id", ids)
    .gte("session_date", fromDate)
    .order("session_date", { ascending:false })
    .order("created_at", { ascending:false });
  if (sessionsRes.error) {
    throw new Error("โหลดครั้งที่เช็คชื่อย้อนหลังไม่สำเร็จ: " + sessionsRes.error.message);
  }
  const sessions = sessionsRes.data || [];
  if (!sessions.length) return [];
  const linksRes = await sb.from("lesson_log_sessions")
    .select("session_id")
    .in("session_id", sessions.map(row => row.id));
  if (linksRes.error) {
    throw new Error("ตรวจสอบครั้งที่มีบันทึกหลังสอนแล้วไม่สำเร็จ: " + linksRes.error.message);
  }
  const linked = new Set((linksRes.data || []).map(row => row.session_id));
  return sessions.filter(row => !linked.has(row.id));
}

export async function saveLessonLog({ logId = null, subjectId, sessionIds, fields = {} } = {}) {
  const selectedIds = [...new Set((sessionIds || []).filter(Boolean))];
  if (!subjectId) throw new Error("ไม่พบวิชาของบันทึกหลังสอน");
  if (!selectedIds.length) throw new Error("ต้องเลือกอย่างน้อย 1 ครั้ง");

  const textOrNull = value => String(value ?? "").trim() || null;
  const plannedText = String(fields.planned_periods ?? "").trim();
  const payload = {
    subject_id: subjectId,
    continues_log_id: fields.continues_log_id || null,
    plan_name: fields.continues_log_id ? null : textOrNull(fields.plan_name),
    planned_periods: fields.continues_log_id ? null : plannedText ? Number(plannedText) : null,
    learning_outcome: String(fields.learning_outcome ?? "").trim(),
    problem: String(fields.problem ?? "").trim(),
    improvement: textOrNull(fields.improvement),
    assigned_work: textOrNull(fields.assigned_work)
  };

  // ใบเก่าที่ไม่ได้เลือกแผนไม่ส่งคีย์นี้ เพื่อไม่ล้างแผนที่ฐานผูกไว้แล้ว
  if (fields.plan_id) payload.plan_id = fields.plan_id;

  let savedLog;
  let created = false;
  if (logId) {
    const result = await sb.from("lesson_logs").update(payload).eq("id", logId).select("*").single();
    if (result.error) throw new Error("แก้ไขบันทึกหลังสอนไม่สำเร็จ: " + result.error.message);
    savedLog = result.data;
  } else {
    const result = await sb.from("lesson_logs").insert(payload).select("*").single();
    if (result.error) throw new Error("สร้างบันทึกหลังสอนไม่สำเร็จ: " + result.error.message);
    savedLog = result.data;
    created = true;
  }

  const linksRes = await sb.from("lesson_log_sessions").select("session_id").eq("log_id", savedLog.id);
  if (linksRes.error) throw new Error("โหลดรายการครั้งเดิมไม่สำเร็จ: " + linksRes.error.message);
  const oldIds = new Set((linksRes.data || []).map(row => row.session_id));
  const wantedIds = new Set(selectedIds);
  const toAdd = selectedIds.filter(id => !oldIds.has(id));
  const toRemove = [...oldIds].filter(id => !wantedIds.has(id));

  if (toAdd.length) {
    const addRes = await sb.from("lesson_log_sessions")
      .insert(toAdd.map(session_id => ({ log_id:savedLog.id, session_id })));
    if (addRes.error) {
      if (created) await sb.from("lesson_logs").delete().eq("id", savedLog.id);
      throw new Error("ผูกครั้งที่เช็คชื่อกับบันทึกไม่สำเร็จ: " + addRes.error.message);
    }
  }
  // เพิ่มของใหม่ก่อนลบของเก่าเสมอ ไม่ให้ trigger เห็นบันทึกว่างชั่วคราวแล้วลบทั้งใบ
  if (toRemove.length) {
    const removeRes = await sb.from("lesson_log_sessions")
      .delete().eq("log_id", savedLog.id).in("session_id", toRemove);
    if (removeRes.error) {
      throw new Error("ถอดครั้งที่เช็คชื่อจากบันทึกไม่สำเร็จ: " + removeRes.error.message);
    }
  }
  return { ...savedLog, sessionIds:selectedIds };
}

// บันทึกอนุบาลผูกแผนรายสัปดาห์โดยตรงและไม่มีคาบเช็คชื่อ
export async function saveKgLessonLog({ logId = null, plan, fields = {} } = {}) {
  if (!plan?.id || !plan.subject_id) throw new Error("ไม่พบแผนรายสัปดาห์ของบันทึก");
  const text = key => String(fields[key] ?? "").trim();
  const payload = {
    learning_outcome:text("learning_outcome"), problem:text("problem"),
    improvement:text("improvement") || null, assigned_work:text("assigned_work") || null
  };
  if (!payload.learning_outcome) throw new Error("กรอกผลการจัดประสบการณ์ก่อนบันทึก");
  if (!payload.problem) throw new Error("กรอกปัญหา/อุปสรรค ถ้าไม่มีให้พิมพ์ “ไม่มี”");
  const table = sb.from("lesson_logs");
  // เก็บชื่อและจำนวนวัน ณ วันที่เขียนใบแรก
  const query = logId ? table.update(payload).eq("id",logId).eq("plan_id",plan.id).eq("subject_id",plan.subject_id)
    : table.insert({...payload,subject_id:plan.subject_id,plan_id:plan.id,plan_name:plan.title,planned_periods:plan.planned_periods});
  const {data,error} = await query.select("*").single();
  if (error) throw new Error("บันทึกหลังการจัดประสบการณ์ไม่สำเร็จ: " + error.message);
  return data;
}

// แผนที่ส่งแล้วของวิชาในบันทึก — สิทธิ์อ่านคุมด้วย RLS เดิม
export async function loadLessonPlanChoices(subjectIds) {
  const ids = [...new Set((Array.isArray(subjectIds) ? subjectIds : []).filter(Boolean))];
  if (!ids.length) return [];
  const { data, error } = await sb.from("lesson_plans")
    .select("id,subject_id,seq,title,planned_periods,plan_url,plan_status,assessment_status")
    .in("subject_id", ids).order("subject_id").order("seq");
  if (error) throw new Error("โหลดแผนการสอนไม่สำเร็จ: " + error.message);
  return data || [];
}

// ============================================================
// สูตรเกรด/ร./มส. อยู่ใน shared/grades.js และ re-export ที่นี่ให้หน้าเดิมใช้ชื่อเดิม
// ส่วนนี้คงเฉพาะการโหลดฐานข้อมูลและการแสดงแถบเลือกช่วงคะแนน
// ============================================================

// โหลดข้อมูลเต็มของวิชา 1 ตัว (โครงสร้างคะแนน + ร. + เช็คชื่อ + ชั่วโมงชดเชย) — ใช้ได้ทั้งวิชาพื้นฐานเดี่ยว
// และวิชาพื้นฐานที่เป็นสมาชิกของวิชาบูรณาการ
export async function loadGradeWeights() {
  const { data, error } = await sb.from("grade_weights")
    .select("year, level, collect_weight, exam_weight, updated_at")
    .order("year")
    .order("level");
  if (error) throw new Error("โหลดอัตราส่วนคะแนนไม่สำเร็จ: " + error.message);
  return data || [];
}

const SUBJECT_UNITS_SELECT = "*, indicators(id,unit_id,name,max_score,seq,counts_score,collections(*, scores(student_id, raw_score)))";
const SUBJECT_SESSIONS_SELECT = "*, attendance_records(*)";
const SUBJECT_EXAM_SCORES_SELECT = "id, subject_id, student_id, half, raw_score, updated_at";

export async function loadSubjectData(subjectId, sharedGradeWeights = null) {
  const weightsPromise = sharedGradeWeights
    ? Promise.resolve({ data: sharedGradeWeights, error: null })
    : sb.from("grade_weights")
      .select("year, level, collect_weight, exam_weight, updated_at")
      .order("year")
      .order("level");
  const [subjectResult, unitResult, remarkResult, sessionResult, makeupResult, examResult, weightsResult] = await Promise.all([
    sb.from("subjects").select("*").eq("id", subjectId).single(),
    sb.from("units")
      .select(SUBJECT_UNITS_SELECT)
      .eq("subject_id", subjectId)
      .order("seq")
      .order("seq", { referencedTable: "indicators" })
      .order("seq", { referencedTable: "indicators.collections" }),
    sb.from("remarks").select("*").eq("subject_id", subjectId),
    sb.from("attendance_sessions")
      .select(SUBJECT_SESSIONS_SELECT)
      .eq("subject_id", subjectId),
    sb.from("makeup_hours").select("*").eq("subject_id", subjectId),
    sb.from("exam_scores").select(SUBJECT_EXAM_SCORES_SELECT).eq("subject_id", subjectId),
    weightsPromise
  ]);
  const namedResults = [
    ["รายวิชา", subjectResult],
    ["โครงสร้างคะแนน", unitResult],
    ["สถานะ ร.", remarkResult],
    ["การเข้าเรียน", sessionResult],
    ["ชั่วโมงชดเชย", makeupResult],
    ["คะแนนสอบ", examResult],
    ["อัตราส่วนคะแนน", weightsResult]
  ];
  const failed = namedResults.find(([, result]) => result.error);
  if (failed) throw new Error("โหลด" + failed[0] + "ไม่สำเร็จ: " + failed[1].error.message);
  const gradeWeights = weightsResult.data || [];
  return {
    subject: subjectResult.data,
    units: unitResult.data || [],
    remarksData: remarkResult.data || [],
    sessions: sessionResult.data || [],
    makeupHours: makeupResult.data || [],
    examScores: examResult.data || [],
    gradeWeight: gradeWeightFor(subjectResult.data, gradeWeights)
  };
}

// รายงานหลายวิชาโหลดแต่ละตารางเป็นก้อน แล้วคืนรูปข้อมูลเดียวกับ loadSubjectData()
export async function loadSubjectsData(subjectIds, sharedGradeWeights = null) {
  const ids = [...new Set((subjectIds || []).map(id => String(id || "").trim()).filter(Boolean))];
  const loaded = new Map();
  if (ids.length === 0) return loaded;

  const weightsPromise = sharedGradeWeights
    ? Promise.resolve({ data: sharedGradeWeights, error: null })
    : sb.from("grade_weights")
      .select("year, level, collect_weight, exam_weight, updated_at")
      .order("year")
      .order("level");
  const groupBySubject = rows => {
    const grouped = new Map();
    for (const row of (rows || [])) {
      if (!grouped.has(row.subject_id)) grouped.set(row.subject_id, []);
      grouped.get(row.subject_id).push(row);
    }
    return grouped;
  };

  for (let start = 0; start < ids.length; start += 40) {
    const chunk = ids.slice(start, start + 40);
    const [subjectResult, unitResult, remarkResult, sessionResult, makeupResult, examResult] = await Promise.all([
      sb.from("subjects").select("*").in("id", chunk),
      fetchAllRows(() => sb.from("units")
        .select(SUBJECT_UNITS_SELECT)
        .in("subject_id", chunk)
        .order("seq", { referencedTable: "indicators" })
        .order("seq", { referencedTable: "indicators.collections" }), ["seq", "id"]),
      fetchAllRows(() => sb.from("remarks").select("*").in("subject_id", chunk), "id"),
      fetchAllRows(() => sb.from("attendance_sessions")
        .select(SUBJECT_SESSIONS_SELECT).in("subject_id", chunk), "id"),
      fetchAllRows(() => sb.from("makeup_hours").select("*").in("subject_id", chunk), "id"),
      fetchAllRows(() => sb.from("exam_scores")
        .select(SUBJECT_EXAM_SCORES_SELECT).in("subject_id", chunk), "id")
    ]);
    const namedResults = [
      ["รายวิชา", subjectResult], ["โครงสร้างคะแนน", unitResult],
      ["สถานะ ร.", remarkResult], ["การเข้าเรียน", sessionResult],
      ["ชั่วโมงชดเชย", makeupResult], ["คะแนนสอบ", examResult]
    ];
    const failed = namedResults.find(([, result]) => result.error);
    if (failed) throw new Error("โหลด" + failed[0] + "ไม่สำเร็จ: " + failed[1].error.message);

    const subjectsById = new Map((subjectResult.data || []).map(subject => [subject.id, subject]));
    for (const id of chunk) {
      if (!subjectsById.has(id)) throw new Error("โหลดรายวิชาไม่สำเร็จ: ไม่พบวิชา " + id);
    }
    const unitsBySubject = groupBySubject(unitResult.data);
    const remarksBySubject = groupBySubject(remarkResult.data);
    const sessionsBySubject = groupBySubject(sessionResult.data);
    const makeupBySubject = groupBySubject(makeupResult.data);
    const examsBySubject = groupBySubject(examResult.data);
    for (const id of chunk) {
      const subject = subjectsById.get(id);
      loaded.set(id, {
        subject,
        units: unitsBySubject.get(id) || [],
        remarksData: remarksBySubject.get(id) || [],
        sessions: sessionsBySubject.get(id) || [],
        makeupHours: makeupBySubject.get(id) || [],
        examScores: examsBySubject.get(id) || []
      });
    }
  }

  const weightsResult = await weightsPromise;
  if (weightsResult.error) throw new Error("โหลดอัตราส่วนคะแนนไม่สำเร็จ: " + weightsResult.error.message);
  for (const data of loaded.values()) data.gradeWeight = gradeWeightFor(data.subject, weightsResult.data || []);
  return loaded;
}

// ---------- คำนวณคะแนนของนักเรียน: shared/grades.js · แถบเลือกช่วงยังอยู่ที่นี่ ----------
// แถบเลือกช่วงใช้หน้าตาและพฤติกรรมเดียวกันในหน้าจัดการโครงสร้างกับหน้ากรอกคะแนน
export function renderPrimaryHalfBar(container, half, summary, onChange) {
  if (!document.getElementById("crs-primary-half-style")) {
    const style = document.createElement("style");
    style.id = "crs-primary-half-style";
    style.textContent = `.primary-half-bar{display:grid;gap:8px;padding:12px 14px;margin-bottom:14px;background:var(--white);border:1px solid var(--line);border-radius:12px}` +
      `.primary-half-pick{display:flex;border:1px solid var(--line);border-radius:12px;overflow:hidden}` +
      `.primary-half-pick button{flex:1;font:inherit;font-size:17px;font-weight:600;min-height:48px;border:0;border-radius:0;background:var(--white);color:var(--muted);cursor:pointer}` +
      `.primary-half-pick button+button{border-left:1px solid var(--line)}` +
      `.primary-half-pick button[aria-pressed=true][data-half='กลางปี']{background:var(--teal);color:var(--white)}` +
      `.primary-half-pick button[aria-pressed=true][data-half='ปลายปี']{background:var(--end,#3d4f8a);color:var(--white)}` +
      `.primary-half-pick button:focus-visible{outline:3px solid var(--amber);outline-offset:-3px}` +
      `.primary-half-summary{font-size:14px;color:var(--muted);line-height:1.5;overflow-wrap:anywhere}` +
      `.primary-half-link{font:inherit;color:var(--teal);background:none;border:0;text-decoration:underline;min-height:44px;padding:6px;cursor:pointer}`;
    document.head.appendChild(style);
  }
  container.innerHTML = `<div class="primary-half-pick" role="group" aria-label="เลือกช่วงคะแนน">` +
    PRIMARY_HALVES.map(value => `<button type="button" data-half="${value}" aria-pressed="${value === half}">${value}</button>`).join("") +
    `</div><div class="primary-half-summary" role="status">${summary}</div>`;
  container.classList.add("primary-half-bar");
  container.querySelectorAll("[data-half]").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.half !== half) onChange(button.dataset.half);
  }));
}

let islamicCurriculaRequest;
let islamicIdsRequest;

export function loadIslamicCurricula() {
  islamicCurriculaRequest ??= fetchAllRows(() => sb.from("curricula")
    .select("id,name,edition,active,seq").eq("kind", "อิสลามศึกษา"))
    .then(({ data, error }) => {
      if (error) throw new Error("โหลดหลักสูตรอิสลามศึกษาไม่สำเร็จ: " + error.message);
      return data;
    })
    .catch(error => {
      islamicCurriculaRequest = undefined;
      throw error;
    });
  return islamicCurriculaRequest;
}

export function loadIslamicCurriculumIds() {
  islamicIdsRequest ??= loadIslamicCurricula()
    .then(rows => new Set(rows.map(row => row.id)))
    .catch(error => {
      islamicIdsRequest = undefined;
      throw error;
    });
  return islamicIdsRequest;
}

let curriculumTrackingRequest;

function loadCurriculumTracking() {
  curriculumTrackingRequest ??= fetchAllRows(() => sb.from("curricula")
    .select("id,active,track_lesson_plans,track_theme_works,uses_competency"))
    .then(({ data, error }) => {
      if (error) throw new Error("โหลดการตั้งค่าติดตามหลักสูตรไม่สำเร็จ: " + error.message);
      return data || [];
    })
    .catch(error => {
      curriculumTrackingRequest = undefined;
      throw error;
    });
  return curriculumTrackingRequest;
}

export async function loadUntrackedCurriculumIds(field) {
  if (field !== "track_lesson_plans" && field !== "track_theme_works" && field !== "uses_competency") {
    throw new Error("ฟิลด์ติดตามหลักสูตรไม่ถูกต้อง: " + field);
  }
  const rows = await loadCurriculumTracking();
  return new Set(rows.filter(row => row[field] === false).map(row => row.id));
}

export async function hasActiveCompetencyCurriculum() {
  const rows = await loadCurriculumTracking();
  return rows.some(row => row.active !== false && row.uses_competency !== false);
}

export function subjectUsesCompetency(subject, offIds) {
  return !subject?.curriculum_id || !offIds?.has(subject.curriculum_id);
}

export function gradeUsesCompetency(subjects, grade, offIds, islamicIds) {
  const general = (subjects || []).filter(subject =>
    subject?.grade_level === grade && !(islamicIds?.has(subject?.curriculum_id)));
  if (!general.length) return true;
  return general.some(subject => subjectUsesCompetency(subject, offIds));
}

export function isIslamicSubject(subject, islamicIds) {
  return islamicIds.has(subject?.curriculum_id);
}

export function subjectNameWithCurriculum(subject, islamicIds) {
  return isIslamicSubject(subject, islamicIds) ? subject.name + " · อิสลามศึกษา" : subject.name;
}

// ---------- รวมผลทุกวิชาของนักเรียนทุกคน ในชั้น + ปีการศึกษา (+ เทอม ถ้าส่งมา) ----------
// ใช้ร่วมกันระหว่าง retention.html (เกณฑ์เรียนซ้ำชั้น — ไม่ส่ง term = รวมทั้งปี) และ
// summary.html แท็บ "ผลการเรียนรายคน" (มัธยมส่ง term = คิดรายเทอม, ประถมไม่ส่ง = คิดรายปี)
// กติกาวิชาบูรณาการ: นับวิชาบูรณาการเป็น 1 รายวิชา ไม่นับวิชาพื้นฐานสมาชิกซ้ำอีกที (ยืนยันแล้ว)
// คืน Map<studentId, { student, subjects: [{ subject, result }] }>  (result รูปทรงเดียวกับ
// computeSubjectResult().result / computeIntegratedResult().overall) — โยน Error ถ้าโหลดไม่สำเร็จ
export async function computeStudentSubjectResults({ grade, year, term, curriculumScope = "สามัญ" } = {}) {
  const out = new Map();
  if (!grade || !year || isKindergartenGrade(grade)) return out;

  const islamicIds = await loadIslamicCurriculumIds();
  const inScope = subject => isIslamicSubject(subject, islamicIds) === (curriculumScope === "อิสลามศึกษา");
  const { data: allSubj, error: subjErr } = await sb
    .from("subjects").select("*").eq("grade_level", grade).eq("year", year);
  if (subjErr) throw new Error("โหลดวิชาไม่สำเร็จ: " + subjErr.message);
  // มัธยมส่ง term มา = คิดเฉพาะเทอมนั้น; ประถมไม่ส่ง term จึงรวมทั้งปี
  const scopedSubj = (allSubj || []).filter(s => !isKindergartenSubject(s) && inScope(s) && (!term || s.term === term));
  if (scopedSubj.length === 0) return out;

  // วิชาบูรณาการในชุดนี้ + วิชาพื้นฐานสมาชิกของมัน (นับที่วิชาบูรณาการตัวเดียว กันนับซ้ำ)
  const integratedIds = scopedSubj.filter(s => s.subject_type === "บูรณาการ").map(s => s.id);
  let memberLinks = [];
  if (integratedIds.length > 0) {
    const { data } = await sb.from("integration_members")
      .select("*,member:member_subject_id(level,curriculum_id)").in("integrated_subject_id", integratedIds);
    memberLinks = (data || []).filter(link => !isKindergartenSubject(link.member) && inScope(link.member));
  }
  const memberSubjectIds = new Set(memberLinks.map(m => m.member_subject_id));
  const countableSubjects = pickCountableSubjects(scopedSubj, memberLinks);

  // โหลดข้อมูลเต็มของวิชาพื้นฐานที่ต้องใช้จริง (นับตรง ๆ + ที่เป็นสมาชิกบูรณาการ)
  const plainIdsToLoad = new Set();
  for (const s of countableSubjects) if (s.subject_type === "พื้นฐาน") plainIdsToLoad.add(s.id);
  for (const id of memberSubjectIds) plainIdsToLoad.add(id);

  const gradeWeights = await loadGradeWeights();
  const loadedData = await loadSubjectsData([...plainIdsToLoad], gradeWeights);

  // รายชื่อนักเรียน = ผ่าน enrollments ของวิชาพื้นฐานเท่านั้น (วิชาบูรณาการไม่มี enrollments ของตัวเอง)
  const enrollSubjectIds = [...plainIdsToLoad];
  const enrollRows = [];
  for (let start = 0; start < enrollSubjectIds.length; start += 40) {
    const chunk = enrollSubjectIds.slice(start, start + 40);
    const { data, error } = await fetchAllRows(() => sb.from("enrollments")
      .select("student_id, subject_id, student:student_id(*)")
      .in("subject_id", chunk), ["subject_id", "student_id"]);
    if (error) throw new Error("โหลดรายชื่อนักเรียนไม่สำเร็จ: " + error.message);
    enrollRows.push(...(data || []));
  }

  const enrolledBySubject = new Map();
  const studentsMap = new Map();
  for (const row of enrollRows) {
    if (!enrolledBySubject.has(row.subject_id)) enrolledBySubject.set(row.subject_id, new Set());
    enrolledBySubject.get(row.subject_id).add(row.student_id);
    if (row.student) studentsMap.set(row.student_id, row.student);
  }
  const externalBySubject = new Map();
  const { data: externalRows, error: externalError } = await fetchAllRows(() => sb.from("external_subject_results")
    .select("id,student_id,subject_id,part,pct,grade,source,student:student_id(*)")
    .in("subject_id", countableSubjects.map(subject => subject.id)), "id");
  if (externalError) throw new Error("โหลดผลการเรียนภายนอกไม่สำเร็จ: " + externalError.message);
  for (const row of externalRows || []) {
    if (!externalBySubject.has(row.subject_id)) externalBySubject.set(row.subject_id, []);
    externalBySubject.get(row.subject_id).push(row);
    if (row.student && !studentsMap.has(row.student_id)) studentsMap.set(row.student_id, row.student);
  }
  if (studentsMap.size === 0) return out;

  return assembleStudentResults({ scopedSubjects:scopedSubj, memberLinks, loadedData,
    enrolledBySubject, students:studentsMap, externalBySubject });
}

// ---------- ลงทะเบียนครบทั้งปีหรือยัง — ตัวชี้ว่าผลซ้ำชั้นเป็น "คำตัดสิน" ได้ไหม ----------
// เกณฑ์ข้อ 2 นับ "เกินครึ่งของรายวิชาที่ลงทะเบียนเรียนทั้งปี" ⟹ ถ้ารายการยังไม่ครบก็ตัดสินไม่ได้
// 🪤 วิชาบูรณาการไม่มี enrollments ของตัวเอง — ห้ามเช็คจากตาราง enrollments ตรง ๆ
//    ให้เทียบกับ "วิชาที่นักเรียนคนนั้นถูกนับจริง" ที่ computeStudentSubjectResults() คืนมาแล้ว
// catalog         = pickCountableSubjects() ของ grade+year นั้น
// countedSubjects = subjList.map(x => x.subject) ของนักเรียน 1 คน (หรือ union ทั้งห้องสำหรับแถบเตือน)
export function retentionCoverage(catalog, countedSubjects) {
  const catalogList = catalog || [];
  const countedList = countedSubjects || [];
  const countedIds = new Set(countedList.map(subject => subject.id));
  const missing = catalogList.filter(subject => !countedIds.has(subject.id));
  const missingTerms = [...new Set(missing
    .filter(subject => subject && subject.term !== null && subject.term !== undefined)
    .map(subject => String(subject.term).trim())
    .filter(Boolean))].sort();
  const countedTerms = [...new Set(countedList
    .filter(subject => subject && subject.term !== null && subject.term !== undefined)
    .map(subject => String(subject.term).trim())
    .filter(Boolean))].sort();
  const ready = catalogList.length > 0 && missing.length === 0;
  const scopeLabel = countedTerms.length === 1 ? "ของภาคเรียน " + countedTerms[0] : "";

  let reason = "";
  if (catalogList.length === 0) {
    reason = "ยังไม่มีวิชาของชั้น/ปีการศึกษานี้";
  } else if (!ready && missingTerms.length === 1) {
    reason = "ยังไม่ได้ลงทะเบียนเรียนวิชาภาคเรียน " + missingTerms[0] + " อีก " + missing.length +
      " วิชา — เกณฑ์เรียนซ้ำชั้นวัดผลทั้งปี";
  } else if (!ready) {
    reason = "ยังไม่ได้ลงทะเบียนเรียนอีก " + missing.length +
      " วิชาของปีนี้ — เกณฑ์เรียนซ้ำชั้นวัดผลทั้งปี";
  }

  return { ready, missing, missingTerms, reason, scopeLabel };
}

// ---------- ผลของวิชานี้ "ชี้ขาด" แล้วหรือยัง ----------
// ใช้ตอบว่าผลซ้ำชั้นของเด็กคนนี้เป็น "ผลตัดสิน" ได้หรือยัง — ไม่ใช่ตัวตัดสินเข้าเกณฑ์
// ร./มส. ถือว่าชี้ขาด (เกณฑ์ข้อ 2 นับเป็น "ติด" อยู่แล้ว) ส่วนวิชาที่ยังกรอกคะแนนไม่ครบ = ยังไม่ชี้ขาด
export function isSubjectResultDecided(item) {
  if (!item || !item.result) return false;
  if (item.result.type === "มส." || item.result.type === "ร.") return true;
  return !!(item.scoring && item.scoring.complete);
}

// เกณฑ์เลื่อนชั้นประถม 1.3 และข้อมูลผ่อนผัน 1.4 — แสดงให้คณะกรรมการพิจารณา
// activities = รายการที่ลงทะเบียน [{ name, passed: true/false/null }]
export function computePrimaryPromotion(subjects, attendance, activities, coverage) {
  const list = Array.isArray(subjects) ? subjects : [];
  const activityList = Array.isArray(activities) ? activities : [];
  const timeStatus = attendance.below80 ? "ไม่ผ่าน" : "ผ่าน";
  const unfinished = !coverage?.ready || !list.length || list.some(item => !isSubjectResultDecided(item));
  const failedSubjects = list.filter(item => isSubjectResultDecided(item) && item.result.type === "grade" && item.result.grade < 1);
  const subjectStatus = failedSubjects.length ? "ไม่ผ่าน" : unfinished ? "รอผล" : "ผ่าน";
  const activityStatus = activityList.some(item => item.passed === false) ? "ไม่ผ่าน"
    : !activityList.length || activityList.some(item => item.passed !== true) ? "รอผล" : "ผ่าน";
  const statuses = [timeStatus, subjectStatus, activityStatus];
  const overall = statuses.includes("ไม่ผ่าน") ? "ส่งคณะกรรมการ"
    : statuses.includes("รอผล") ? "รอผล" : "ผ่านเกณฑ์เลื่อนชั้น";
  const essentials = [
    { label: "ภาษาไทย", items: list.filter(item => item.subject?.subject_type !== "บูรณาการ" && String(item.subject?.code || "").startsWith("ท")) },
    { label: "คณิตศาสตร์", items: list.filter(item => item.subject?.subject_type !== "บูรณาการ" && String(item.subject?.code || "").startsWith("ค")) },
    { label: "วิชาบูรณาการ", items: list.filter(item => item.subject?.subject_type === "บูรณาการ") }
  ].map(group => ({
    label: group.label,
    status: !group.items.length ? "หาวิชาไม่พบ"
      : group.items.some(item => isSubjectResultDecided(item) && item.result.type === "grade" && item.result.grade < 1) ? "ไม่ผ่าน"
      : group.items.some(item => !isSubjectResultDecided(item)) ? "รอผล" : "ผ่าน"
  }));
  return { timeStatus, subjectStatus, activityStatus, overall, failedSubjects,
    essentials, attendance, activities: activityList,
    concessions: overall === "ส่งคณะกรรมการ" };
}

// ============================================================
// ภาพรวมฝ่ายวิชาการ — ใช้ร่วมกันระหว่าง academic/index.html กับ dashboard.html
// ------------------------------------------------------------
// ก่อนหน้านี้ตรรกะ "ใครเสี่ยงขาดเรียน" ถูกเขียนแยกกัน 2 ชุด (dashboard.html กับ
// academic/warning.html) การเพิ่มหน้าภาพรวมจึงย้ายมารวมไว้ที่นี่ ไม่ก๊อปเป็นชุดที่ 3
//
// แบ่งเป็น 2 ส่วนตั้งใจ:
//   loadAcademicOverviewData(year)  = ยิง query อย่างเดียว (ต้องมี network)
//   buildAcademicOverview(raw, opt) = คำนวณล้วน ไม่แตะ sb/DOM เลย → เขียนสคริปต์ทดสอบได้
//
// เกณฑ์ (ยืนยันกับผู้ใช้ 2026-07-25):
//   มัธยม → เสี่ยงติด มส. เมื่อขาดสุทธิ >= 10% ของคาบวิชา (เกณฑ์เดิมของ computeAttendanceRisk)
//   ประถม → "ขาดบ่อย" เมื่อขาดดิบ >= 5% ของคาบรายวิชา เป็นข้อมูลประกอบเท่านั้น
//   เวลาเรียนเพื่อเลื่อนชั้นประถมมาจาก daily_attendance รายคนทั้งปี
// ============================================================

// ชั้นประถมหรือไม่ — ดูจากคำนำหน้าชั้นของ "นักเรียน" (subjects.level ใช้กับวิชา ไม่ใช่คน)
export function isPrimaryGrade(grade) {
  return String(grade || "").startsWith("ป.");
}

// ⚠ Supabase/PostgREST คืนได้สูงสุด 1000 แถวต่อคำขอ — **เกินกว่านั้นถูกตัดทิ้งเงียบ ๆ ไม่มี error**
// ตารางที่โตตามจำนวน (นักเรียน × วิชา) เช่น enrollments/attendance_sessions ทะลุ 1000 ได้ง่ายมาก
// ถ้าไม่ไล่ดึงเป็นหน้า ๆ รายงานจะ "นับขาดน้อยกว่าจริง" แบบดูไม่ออก (เคยเจอกับดักนี้มาแล้วตอนดึงรายชื่อห้อง)
// ต้อง order ด้วยคีย์ที่ไม่ซ้ำเสมอ ไม่งั้นการแบ่งหน้าอาจได้แถวซ้ำ/ตกหล่น
const PAGE_SIZE = 1000;
export async function fetchAllRows(makeQuery, orderColumn = "id") {
  // รับได้ทั้ง "id" และ ["duty_date","duty_type","staff_id"]
  // 🪤 ตารางที่ไม่มีคีย์เดี่ยว ต้องเรียงให้ครบคีย์หลัก ไม่งั้นแถวคาบรอยต่อหน้าจะหายหรือซ้ำ
  const columns = Array.isArray(orderColumn) ? orderColumn : [orderColumn];
  const out = [];
  for (let page = 0; ; page++) {
    let query = makeQuery();
    for (const col of columns) query = query.order(col);
    const { data, error } = await query.range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) return { data: null, error };
    const rows = data || [];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return { data: out, error: null };
}

// แบ่ง id กัน URL ยาวเกิน และแบ่งหน้าในแต่ละก้อนกันเพดาน 1,000 แถว
// UUID ราว 680 ค่าเคยตอบ 400 จึงใช้ก้อนละ 200 เพื่อเผื่อความยาวคอลัมน์และตัวกรอง
// makeQuery(ids) ต้องสร้าง query ใหม่ทุกครั้ง · ลำดับผลเป็นลำดับก้อนแล้วจึงเรียงตามคีย์ในแต่ละก้อน
export const ID_CHUNK = 200;
export async function fetchAllRowsByIds(makeQuery, ids, orderColumn = "id", chunkSize = ID_CHUNK) {
  if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > ID_CHUNK) {
    throw new RangeError("ขนาดก้อน id ต้องเป็นจำนวนเต็มระหว่าง 1 ถึง " + ID_CHUNK);
  }
  const list = [...new Set((ids || []).filter(id => id !== null && id !== undefined && id !== ""))];
  const out = [];
  for (let start = 0; start < list.length; start += chunkSize) {
    const chunk = list.slice(start, start + chunkSize);
    const { data, error } = await fetchAllRows(() => makeQuery(chunk), orderColumn);
    if (error) return { data: null, error };
    for (const row of data) out.push(row);
  }
  return { data: out, error: null };
}

// ข้อมูลเช็คชื่อเป็นก้อนที่ใหญ่ที่สุดของหน้าภาพรวม (ครั้งที่เช็คทั้งปี × นักเรียนต่อครั้ง)
// แต่สูตรคิด "คาบขาด" ใช้แค่ 3 สถานะนี้ — 'มา'/'มาสาย' คิดเป็นขาด 0 คาบอยู่แล้ว และ
// computeMissedPeriods() ข้ามคนที่ "ไม่มีแถว" ด้วยผลเท่ากันเป๊ะ จึงกรองทิ้งตั้งแต่ฝั่งเซิร์ฟเวอร์ได้
// (ปกติ 'มา' เป็นสัดส่วนมากที่สุดของตาราง — ตัดออกแล้วข้อมูลที่ต้องโหลดลดลงมาก)
//
// 🪤 เคยถูกถอดตัวกรองนี้ออกชั่วคราว (2026-08-20) ตอนทำเช็คชื่อแยกห้อง เพราะการ์ด
// "ความคืบหน้าการเช็คชื่อ" จะคิดคาบเฉลี่ยต่อห้อง จึงต้องเห็น record ของทุกคน
// วัดจริงแล้วโหลดจาก 1,959 เป็น 17,323 แถว (0.52 → 1.13 วิ) และโตตามทั้งปี
// **ผู้ใช้เคาะให้ถอดเรื่องห้องออกจากหน้าภาพรวมทั้งหมด** — หน้านี้มีไว้ดูว่าเด็กคนไหน
// ขาดเยอะใกล้ มส. ซึ่งเป็นตัวเลขรายคน ไม่เกี่ยวกับห้องเลย (computeMissedPeriods()
// ไม่มีคำว่าห้องในสูตร) ส่วนการ์ดความคืบหน้าเป็นแค่เครื่องมือตามครูที่ยังไม่เริ่มเช็คชื่อ
// → กลับมาใช้ผลรวมคาบตรง ๆ เหมือนเดิม **ห้ามกลับไปดึง record ทุกสถานะเพื่อหาห้องอีก**
const ABSENCE_STATUSES = ["ขาด", "ลาป่วย", "ลากิจ"];

// ดึงแถวรายวันทั้งปีให้ครบทุกหน้า เด็กย้ายห้องกลางปีต้องนับด้วย student_id เท่านั้น
export async function loadPrimaryDailyAttendance(studentIds, year) {
  if (!year) return [];
  const { data, error } = await fetchAllRowsByIds(ids => sb.from("daily_attendance")
    .select("student_id,status").eq("year", year).in("student_id", ids), studentIds);
  if (error) throw new Error("โหลดเวลาเรียนรายวันไม่สำเร็จ: " + error.message);
  return data;
}

async function fetchAttendanceSessions(subjectIds) {
  const base = () => sb.from("attendance_sessions")
    .select("id,subject_id,periods_covered,attendance_records(student_id,status)")
    .in("subject_id", subjectIds);

  const filtered = await fetchAllRows(() => base().in("attendance_records.status", ABSENCE_STATUSES));
  if (!filtered.error) return filtered;
  // ถ้าเซิร์ฟเวอร์ไม่รับการกรองที่ตารางลูก ให้ถอยไปดึงทั้งหมด — ผลลัพธ์เท่ากัน แค่หนักกว่า
  // (ยอมช้าดีกว่าหน้าพังหรือได้ข้อมูลไม่ครบ)
  return fetchAllRows(base);
}

export async function loadAcademicOverviewData(year) {
  const emptyIslamic = { subjects: [], enrollments: [], members: [], sessions: [], makeupRows: [], remarks: [] };
  const empty = {
    year, subjects: [], enrollments: [], members: [], sessions: [],
    makeupRows: [], remarks: [], placements: [], yearlessSubjects: [], activeStudents: [],
    islamic: emptyIslamic
  };
  if (!year) return empty;

  const islamicIds = await loadIslamicCurriculumIds();
  const isGeneral = subject => !isKindergartenSubject(subject) && !isIslamicSubject(subject, islamicIds);
  const { data: yearSubjects, error: subjErr } = await sb.from("subjects")
    .select("id,name,code,level,grade_level,subject_type,total_periods,owner_id,year,term,curriculum_id")
    .eq("year", year);
  if (subjErr) throw new Error("โหลดรายวิชาไม่สำเร็จ: " + subjErr.message);
  const subjects = (yearSubjects || []).filter(isGeneral);
  const islamicSubjects = (yearSubjects || []).filter(s => !isKindergartenSubject(s) && isIslamicSubject(s, islamicIds));
  if (subjects.length === 0) return empty;

  const subjectIds = subjects.map(s => s.id);
  const islamicSubjectIds = islamicSubjects.map(s => s.id);
  const emptyRes = Promise.resolve({ data: [], error: null });
  const [
    enrollRes, memberRes, sessionRes, makeupRes, remarkRes, placementRes, yearlessRes, activeStudents,
    islEnrollRes, islMemberRes, islSessionRes, islMakeupRes, islRemarkRes
  ] = await Promise.all([
    // 4 ตารางนี้โตตามจำนวนนักเรียน × วิชา จึงต้องไล่ดึงเป็นหน้า ๆ (ดูหมายเหตุ 1000 แถวด้านบน)
    fetchAllRows(() => sb.from("enrollments").select("id,subject_id,student_id").in("subject_id", subjectIds)),
    sb.from("integration_members").select("integrated_subject_id,member_subject_id").in("integrated_subject_id", subjectIds),
    fetchAttendanceSessions(subjectIds),
    fetchAllRows(() => sb.from("makeup_hours").select("id,subject_id,student_id,periods").in("subject_id", subjectIds)),
    fetchAllRows(() => sb.from("remarks").select("id,student_id,subject_id,code,reason,created_at").in("subject_id", subjectIds)),
    getStudentPlacements(year),
    // วิชาที่ยังไม่กรอกปีการศึกษา — หาไม่เจอด้วย query ที่กรองด้วยปี จึงต้องถามแยก
    sb.from("subjects").select("id,name,code,grade_level,level,curriculum_id").is("year", null),
    getActiveStudents(),
    // ก้อนอิสลามศึกษาแยกต่างหาก — ใช้เฉพาะความเสี่ยง มส. และติด ร. ไม่ปนยอดวิชา/ความพร้อม/ความคืบหน้าเช็คชื่อ
    islamicSubjectIds.length ? fetchAllRows(() => sb.from("enrollments").select("id,subject_id,student_id").in("subject_id", islamicSubjectIds)) : emptyRes,
    islamicSubjectIds.length ? sb.from("integration_members").select("integrated_subject_id,member_subject_id").in("integrated_subject_id", islamicSubjectIds) : emptyRes,
    islamicSubjectIds.length ? fetchAttendanceSessions(islamicSubjectIds) : emptyRes,
    islamicSubjectIds.length ? fetchAllRows(() => sb.from("makeup_hours").select("id,subject_id,student_id,periods").in("subject_id", islamicSubjectIds)) : emptyRes,
    islamicSubjectIds.length ? fetchAllRows(() => sb.from("remarks").select("id,student_id,subject_id,code,reason,created_at").in("subject_id", islamicSubjectIds)) : emptyRes
  ]);

  for (const res of [enrollRes, memberRes, sessionRes, makeupRes, remarkRes, yearlessRes,
    islEnrollRes, islMemberRes, islSessionRes, islMakeupRes, islRemarkRes]) {
    if (res.error) throw new Error("โหลดข้อมูลภาพรวมไม่สำเร็จ: " + res.error.message);
  }
  return {
    year,
    subjects,
    enrollments: enrollRes.data || [],
    members: memberRes.data || [],
    sessions: sessionRes.data || [],
    makeupRows: makeupRes.data || [],
    remarks: remarkRes.data || [],
    placements: placementRes.data || [],
    yearlessSubjects: (yearlessRes.data || []).filter(isGeneral),
    activeStudents: activeStudents || [],
    islamic: {
      subjects: islamicSubjects,
      enrollments: islEnrollRes.data || [],
      members: islMemberRes.data || [],
      sessions: islSessionRes.data || [],
      makeupRows: islMakeupRes.data || [],
      remarks: islRemarkRes.data || []
    }
  };
}

function attendanceRoomKey(grade, classroom) {
  const g = String(grade || "").trim();
  const c = String(classroom || "").trim();
  return g && c ? g + "\u0000" + c : "";
}

export function attendanceRoomLabel(grade, classroom) {
  const g = String(grade || "").trim();
  const c = String(classroom || "").trim();
  if (!g && !c) return "ไม่ระบุห้อง";
  if (!g) return c;
  if (!c) return g;
  return c.startsWith(g) ? c : g + "/" + c;
}

// เทียบวันปฏิทินไทยกับเวลาที่ฝ่ายทะเบียนเพิ่มนักเรียนเข้าระบบ
export function studentRegisteredByDate(student, date) {
  const timestamp = Date.parse(student.created_at);
  if (!Number.isFinite(timestamp)) return true;
  return new Date(timestamp + 7 * 60 * 60 * 1000).toISOString().slice(0, 10) <= date;
}

export function enrollmentSiblingKey(subject) {
  return JSON.stringify([subjectCodeKey(subject), subject.grade_level, String(subject.year), String(subject.term ?? "")]);
}

// ผู้เรียกเลือกปีและภาคปัจจุบันก่อน ส่วนวันที่ใช้เฉพาะหน้าเช็คชื่อที่ย้อนวันได้
export function findUnenrolledStudents({ subjects, enrollments, placements, date = null }) {
  const roomsByGrade = new Map();
  for (const placement of placements) {
    const { year, grade_level, classroom, student } = placement;
    if (!student || student.graduated || student.left_school || !isRegularStudent(student) ||
        !attendanceRoomKey(grade_level, classroom) || (date && !studentRegisteredByDate(student, date))) continue;
    const gradeKey = JSON.stringify([String(year), grade_level]);
    if (!roomsByGrade.has(gradeKey)) roomsByGrade.set(gradeKey, new Map());
    const rooms = roomsByGrade.get(gradeKey);
    if (!rooms.has(classroom)) rooms.set(classroom, new Map());
    rooms.get(classroom).set(student.id, student);
  }

  const eligibleSubjects = subjects.filter(s => s.subject_type !== "บูรณาการ" && !isKindergartenSubject(s));
  const studentsBySubject = new Map(eligibleSubjects.map(s => [s.id, new Set()]));
  for (const { subject_id, student_id } of enrollments) studentsBySubject.get(subject_id)?.add(student_id);

  const studentsBySibling = new Map();
  for (const subject of eligibleSubjects) {
    const key = enrollmentSiblingKey(subject);
    if (!studentsBySibling.has(key)) studentsBySibling.set(key, new Set());
    for (const id of studentsBySubject.get(subject.id)) studentsBySibling.get(key).add(id);
  }

  const missing = [];
  for (const subject of eligibleSubjects) {
    const rooms = roomsByGrade.get(JSON.stringify([String(subject.year), subject.grade_level]));
    if (!rooms) continue;
    const enrolled = studentsBySubject.get(subject.id);
    if (!enrolled.size) continue;
    const siblings = studentsBySibling.get(enrollmentSiblingKey(subject));
    for (const [classroom, room] of rooms) {
      const students = [...room.values()];
      const count = students.filter(student => enrolled.has(student.id)).length;
      if (!count || count * 2 < students.length) continue;
      const unenrolled = students.filter(student => !siblings.has(student.id));
      if (unenrolled.length) missing.push({
        subject, grade_level: subject.grade_level, classroom, students: unenrolled
      });
    }
  }
  return missing;
}

// ห้องของ session อ่านจากห้องรายวันของวันนั้นก่อน แล้วค่อยถอยไป placement ของปี
// dailyRoomByDateStudent ใช้คีย์ `${session_date}\0${student_id}` · placementByStudent ใช้ student_id
export function attendanceSessionRooms(session, dailyRoomByDateStudent, placementByStudent) {
  const rooms = new Map();
  const date = String(session?.session_date || "");
  for (const record of (session?.attendance_records || [])) {
    const daily = dailyRoomByDateStudent?.get(date + "\u0000" + record.student_id);
    const placement = placementByStudent?.get(record.student_id);
    const source = attendanceRoomKey(daily?.grade_level, daily?.classroom) ? daily : placement;
    const key = attendanceRoomKey(source?.grade_level, source?.classroom);
    if (!key || rooms.has(key)) continue;
    rooms.set(key, {
      key,
      grade_level: String(source.grade_level || "").trim(),
      classroom: String(source.classroom || "").trim(),
      label: attendanceRoomLabel(source.grade_level, source.classroom)
    });
  }
  return [...rooms.values()].sort((a, b) => a.label.localeCompare(b.label, "th", { numeric: true }));
}

// คำนวณล้วน — รับผลจาก loadAcademicOverviewData() แล้วสรุปเป็นข้อมูลพร้อมแสดงผล
export function buildAcademicOverview(raw, options = {}) {
  const primaryWarn = Number(options.primaryWarnPercent ?? MS_WARN_PERCENT_PRIMARY);
  const secondaryWarn = Number(options.secondaryWarnPercent ?? MS_WARN_PERCENT_SECONDARY);

  const data = raw || {};
  const subjects = data.subjects || [];
  const subjectById = new Map(subjects.map(s => [s.id, s]));
  const gradeOrderIndex = grade => {
    const idx = GRADE_ORDER.indexOf(grade);
    return idx === -1 ? GRADE_ORDER.length : idx;
  };

  // ---------- วิชาบูรณาการกับสมาชิก (นับที่วิชาบูรณาการตัวเดียว กันนับซ้ำ เหมือน retention/summary) ----------
  const membersOf = new Map();
  const memberSubjectIds = new Set();
  for (const link of (data.members || [])) {
    const member = subjectById.get(link.member_subject_id);
    if (!member) continue;
    if (!membersOf.has(link.integrated_subject_id)) membersOf.set(link.integrated_subject_id, []);
    membersOf.get(link.integrated_subject_id).push(member);
    memberSubjectIds.add(member.id);
  }
  const countableSubjects = subjects.filter(s => s.subject_type === "บูรณาการ" || !memberSubjectIds.has(s.id));

  // ---------- จัดข้อมูลเป็น map เพื่อคำนวณต่อ ----------
  const enrolledBySubject = new Map();
  for (const row of (data.enrollments || [])) {
    if (!enrolledBySubject.has(row.subject_id)) enrolledBySubject.set(row.subject_id, new Set());
    enrolledBySubject.get(row.subject_id).add(row.student_id);
  }
  const sessionsBySubject = new Map();
  for (const row of (data.sessions || [])) {
    if (!sessionsBySubject.has(row.subject_id)) sessionsBySubject.set(row.subject_id, []);
    sessionsBySubject.get(row.subject_id).push(row);
  }
  const makeupBySubject = new Map();
  for (const row of (data.makeupRows || [])) {
    if (!makeupBySubject.has(row.subject_id)) makeupBySubject.set(row.subject_id, []);
    makeupBySubject.get(row.subject_id).push(row);
  }

  // ---------- รายชื่อนักเรียน + ชั้นของ "ปีที่เลือก" ----------
  // ใช้ student_year_placements เป็นหลักตามกติกาว่ารายงานต้องอิงชั้นของปีนั้น
  // (students.grade_level คือชั้นปัจจุบัน จะเพี้ยนทันทีเมื่อดูปีเก่าหลังเลื่อนชั้นไปแล้ว)
  const placements = data.placements || [];
  const activeStudents = data.activeStudents || [];
  const placementFallback = placements.length === 0;
  const allRoster = [];
  if (!placementFallback) {
    for (const p of placements) {
      const stu = p.student || { id: p.student_id };
      allRoster.push({ student: stu, grade: p.grade_level, classroom: p.classroom });
    }
  } else {
    for (const stu of activeStudents) {
      allRoster.push({ student: stu, grade: stu.grade_level, classroom: stu.classroom });
    }
  }
  // ภาพรวมวิชาการนับเฉพาะชั้นที่มีวิชาในปีนั้น — อนุบาลยังไม่มีวิชา/เกรด/มส.
  // ห้ามคัดด้วย enrollment เพราะจะกลืนสัญญาณ "มีวิชาแต่ยังไม่ลงทะเบียน" หายไป
  const subjectGrades = new Set(subjects.map(s => String(s.grade_level || "").trim()).filter(Boolean));
  const gradesWithoutSubjects = [...new Set(
    allRoster.map(entry => String(entry.grade || "").trim()).filter(grade => grade && !subjectGrades.has(grade))
  )].sort((a, b) => gradeOrderIndex(a) - gradeOrderIndex(b) || a.localeCompare(b, "th", { numeric: true }));
  const roster = allRoster.filter(entry => subjectGrades.has(String(entry.grade || "").trim()));

  // ตัวจับเวลาสำหรับระบบเช็คชื่อรายวิชา: ชั้นไหนมีห้องที่ 2 เมื่อไหร่ต้องเริ่มแยกเช็คตามห้อง
  const roomsPerGrade = new Map();
  for (const room of roomsFromPlacements(placements, data.year)) {
    roomsPerGrade.set(room.grade_level, (roomsPerGrade.get(room.grade_level) || 0) + 1);
  }
  const gradesWithManyRooms = [...roomsPerGrade.entries()]
    .filter(([, roomCount]) => roomCount > 1)
    .map(([grade, roomCount]) => ({ grade, roomCount }))
    .sort((a, b) => gradeOrderIndex(a.grade) - gradeOrderIndex(b.grade) || a.grade.localeCompare(b.grade, "th", { numeric: true }));
  const placedIds = new Set(placements.map(p => p.student_id));
  const studentsWithoutPlacement = placementFallback
    ? []
    : activeStudents.filter(s => !placedIds.has(s.id));

  // ---------- ก้อนอิสลามศึกษา (ใช้เฉพาะ flaggedRows และ remarks ไม่กระทบตัวเลขอื่น) ----------
  const islamicData = data.islamic || null;
  const labelIslamicSubject = subject => subject ? {
    ...subject,
    name: String(subject.name || "").endsWith(" · อิสลามศึกษา") ? subject.name : (subject.name + " · อิสลามศึกษา")
  } : null;
  const islamicSubjects = (islamicData?.subjects || []).map(labelIslamicSubject);
  const islamicSubjectById = new Map(islamicSubjects.map(s => [s.id, s]));
  const islamicMembersOf = new Map();
  const islamicMemberSubjectIds = new Set();
  for (const link of (islamicData?.members || [])) {
    const member = islamicSubjectById.get(link.member_subject_id);
    if (!member) continue;
    if (!islamicMembersOf.has(link.integrated_subject_id)) islamicMembersOf.set(link.integrated_subject_id, []);
    islamicMembersOf.get(link.integrated_subject_id).push(member);
    islamicMemberSubjectIds.add(member.id);
  }
  const islamicCountableSubjects = islamicSubjects.filter(s => s.subject_type === "บูรณาการ" || !islamicMemberSubjectIds.has(s.id));
  const islamicEnrolledBySubject = new Map();
  for (const row of (islamicData?.enrollments || [])) {
    if (!islamicEnrolledBySubject.has(row.subject_id)) islamicEnrolledBySubject.set(row.subject_id, new Set());
    islamicEnrolledBySubject.get(row.subject_id).add(row.student_id);
  }
  const islamicSessionsBySubject = new Map();
  for (const row of (islamicData?.sessions || [])) {
    if (!islamicSessionsBySubject.has(row.subject_id)) islamicSessionsBySubject.set(row.subject_id, []);
    islamicSessionsBySubject.get(row.subject_id).push(row);
  }
  const islamicMakeupBySubject = new Map();
  for (const row of (islamicData?.makeupRows || [])) {
    if (!islamicMakeupBySubject.has(row.subject_id)) islamicMakeupBySubject.set(row.subject_id, []);
    islamicMakeupBySubject.get(row.subject_id).push(row);
  }

  // ---------- ความเสี่ยงรายคน ----------
  const subjectDataFrom = (sessionsMap, makeupMap) => (subject, studentId) => ({
    subject,
    sessions: sessionsMap.get(subject.id) || [],
    makeupHours: (makeupMap.get(subject.id) || []).filter(row => row.student_id === studentId)
  });
  const riskTracks = [
    {
      countable: countableSubjects, membersMap: membersOf, enrolledMap: enrolledBySubject,
      subjectDataFor: subjectDataFrom(sessionsBySubject, makeupBySubject)
    },
    ...(islamicCountableSubjects.length ? [{
      countable: islamicCountableSubjects, membersMap: islamicMembersOf, enrolledMap: islamicEnrolledBySubject,
      subjectDataFor: subjectDataFrom(islamicSessionsBySubject, islamicMakeupBySubject)
    }] : [])
  ];

  const rows = [];
  for (const entry of roster) {
    const studentId = entry.student.id;
    const warnPercent = isPrimaryGrade(entry.grade) ? primaryWarn : secondaryWarn;
    const risky = [];

    for (const track of riskTracks) {
      for (const subject of track.countable) {
        let risk, enrolled;
        if (subject.subject_type === "บูรณาการ") {
          const members = track.membersMap.get(subject.id) || [];
          enrolled = members.some(m => track.enrolledMap.get(m.id)?.has(studentId));
          risk = computeAttendanceRisk(studentId, members.map(m => track.subjectDataFor(m, studentId)), { warnPercent, primary: isPrimaryGrade(entry.grade) });
        } else {
          enrolled = Boolean(track.enrolledMap.get(subject.id)?.has(studentId));
          risk = computeAttendanceRisk(studentId, [track.subjectDataFor(subject, studentId)], { warnPercent, primary: isPrimaryGrade(entry.grade) });
        }
        // totalBase = 0 คือวิชาที่ยังไม่ตั้งจำนวนคาบ — ตัดสินความเสี่ยงไม่ได้ ไปขึ้นที่ "ความพร้อมข้อมูล" แทน
        if (!enrolled || risk.totalBase <= 0) continue;
        if (risk.risky) {
          risky.push({
            subject,
            percent: risk.percent,
            rawPercent: risk.rawPercent,
            rawMissed: risk.rawMissed,
            netMissed: risk.netMissed,
            totalBase: risk.totalBase,
            retake: risk.retake,
            critical: risk.critical,
            level: risk.level
          });
        }
      }
    }

    if (risky.length === 0) continue;
    const riskRank = item => item.retake ? 2 : item.critical ? 1 : 0;
    risky.sort((a, b) => riskRank(b) - riskRank(a) || b.percent - a.percent);
    rows.push({
      student: entry.student,
      grade: entry.grade,
      classroom: entry.classroom,
      isPrimary: isPrimaryGrade(entry.grade),
      warnPercent,
      subjects: risky,
      maxPercent: risky[0].retake ? risky[0].rawPercent : risky[0].percent,
      maxMissed: risky[0].retake ? risky[0].rawMissed : risky[0].netMissed,
      retake: risky.some(r => r.retake),
      critical: risky.some(r => r.critical)
    });
  }
  const rowRiskRank = row => row.retake ? 2 : row.critical ? 1 : 0;
  rows.sort((a, b) => rowRiskRank(b) - rowRiskRank(a) || b.maxPercent - a.maxPercent || b.maxMissed - a.maxMissed);

  // ---------- ติด ร. ที่ยังค้างอยู่ (มีแถวใน remarks = ยังไม่ถูกถอด) ----------
  const gradeOfStudent = new Map(roster.map(r => [r.student.id, r.grade]));
  const studentOf = new Map(roster.map(r => [r.student.id, r.student]));
  const allRemarkEntries = [
    ...(data.remarks || []).map(r => ({ remark: r, subjectMap: subjectById })),
    ...(islamicData?.remarks || []).map(r => ({ remark: r, subjectMap: islamicSubjectById }))
  ];
  const incompleteRemarks = allRemarkEntries
    .filter(({ remark: r }) => r.code === "ร." && !isPrimaryGrade(gradeOfStudent.get(r.student_id)))
    .map(({ remark: r, subjectMap }) => ({
      student: studentOf.get(r.student_id) || { id: r.student_id, name: "(ไม่พบชื่อนักเรียน)" },
      grade: gradeOfStudent.get(r.student_id) || "",
      subject: subjectMap.get(r.subject_id) || null,
      reason: r.reason,
      created_at: r.created_at
    }));

  // ---------- ความพร้อมของข้อมูล ----------
  // เช็คที่ระดับ "วิชาพื้นฐาน" เป็นหลัก เพราะคาบเรียน/เช็คชื่อ/รายชื่อ อยู่ที่วิชาพื้นฐานทั้งหมด
  // (วิชาบูรณาการไม่มีของพวกนี้เป็นของตัวเองโดยการออกแบบ)
  const plainSubjects = subjects.filter(s => s.subject_type !== "บูรณาการ");
  const readiness = {
    noPeriods: plainSubjects.filter(s => !Number(s.total_periods)),
    noEnrollment: plainSubjects.filter(s => !(enrolledBySubject.get(s.id)?.size)),
    noSession: plainSubjects.filter(s => !(sessionsBySubject.get(s.id)?.length)),
    noOwner: subjects.filter(s => !s.owner_id),
    yearless: data.yearlessSubjects || [],
    noPlacement: studentsWithoutPlacement,
    gradesWithoutSubjects,
    gradesWithManyRooms
  };

  // ---------- ความคืบหน้าการเช็คชื่อ (คาบที่เช็คไปแล้ว เทียบคาบทั้งรอบของวิชา) ----------
  // ⛔ ห้ามเอา "ห้อง" มาเกี่ยวกับหน้านี้ (ผู้ใช้เคาะ 2026-08-20) — ดูเหตุผลเต็มที่คอมเมนต์
  // ของ fetchAttendanceSessions() · การ์ดนี้เป็นเครื่องมือตามครูที่ยังไม่เริ่มเช็คชื่อ
  // ไม่ใช่ตัวเลขที่ตัดสินเด็ก · วันที่วิชาไหนมีเด็ก 2 ห้องจริง ตัวเลขจะเกิน 100% ได้
  // ซึ่งรับได้เพราะ readiness.gradesWithManyRooms เตือนอยู่แล้วว่าชั้นไหนมีห้องที่ 2
  const coverage = countableSubjects.map(subject => {
    const parts = subject.subject_type === "บูรณาการ" ? (membersOf.get(subject.id) || []) : [subject];
    let checked = 0, total = 0;
    const memberCoverage = [];
    for (const part of parts) {
      const partChecked = (sessionsBySubject.get(part.id) || []).reduce((sum, s) => sum + (Number(s.periods_covered) || 0), 0);
      const partTotal = Number(part.total_periods) || 0;
      checked += partChecked;
      total += partTotal;
      if (subject.subject_type === "บูรณาการ") {
        memberCoverage.push({ subject: part, checked: partChecked, total: partTotal, percent: partTotal > 0 ? (partChecked / partTotal) * 100 : null });
      }
    }
    memberCoverage.sort((a, b) => {
      if (a.percent === null && b.percent === null) return 0;
      if (a.percent === null) return -1;
      if (b.percent === null) return 1;
      return a.percent - b.percent;
    });
    return { subject, checked, total, percent: total > 0 ? (checked / total) * 100 : null, parts: memberCoverage };
  }).sort((a, b) => {
    if (a.percent === null && b.percent === null) return 0;
    if (a.percent === null) return -1;
    if (b.percent === null) return 1;
    return a.percent - b.percent;
  });

  // ---------- สรุปรายชั้น ----------
  const gradeMap = new Map();
  for (const entry of roster) {
    const grade = entry.grade || "(ไม่ระบุชั้น)";
    if (!gradeMap.has(grade)) {
      gradeMap.set(grade, {
        grade,
        isPrimary: isPrimaryGrade(grade),
        warnPercent: isPrimaryGrade(grade) ? primaryWarn : secondaryWarn,
        studentCount: 0, flagged: [], retakeCount: 0, criticalCount: 0, remarkCount: 0
      });
    }
    gradeMap.get(grade).studentCount += 1;
  }
  for (const row of rows) {
    const group = gradeMap.get(row.grade || "(ไม่ระบุชั้น)");
    if (!group) continue;
    group.flagged.push(row);
    if (row.retake) group.retakeCount += 1;
    if (row.critical) group.criticalCount += 1;
  }
  for (const remark of incompleteRemarks) {
    const group = gradeMap.get(remark.grade || "(ไม่ระบุชั้น)");
    if (group) group.remarkCount += 1;
  }
  const grades = [...gradeMap.values()].sort((a, b) => gradeOrderIndex(a.grade) - gradeOrderIndex(b.grade));

  return {
    year: data.year,
    subjectCount: subjects.length,
    countableCount: countableSubjects.length,
    studentCount: roster.length,
    placementFallback,
    grades,
    flaggedRows: rows,
    remarks: incompleteRemarks,
    readiness,
    coverage,
    thresholds: {
      primaryWarn,
      secondaryWarn,
      makeupPercent: MS_MAKEUP_RATIO * 100,
      retakePercent: MS_RETAKE_RATIO * 100
    }
  };
}

// ============================================================
// ข้อมูลกลางสำหรับ Dashboard ใหม่ + โมดูลวิชาการ/บริหารทั่วไป
// ------------------------------------------------------------
// แยกการโหลดข้อมูลออกจากการคำนวณ เพื่อให้สูตรสรุปทดสอบได้โดยไม่แตะฐานข้อมูลหรือ DOM
// ⛔ daily_attendance เป็นเช็คชื่อรายวันของครูประจำชั้น ไม่เกี่ยวกับ attendance_sessions
//    และห้ามนำไปคิดเกรด/มส. เด็ดขาด
// ============================================================

// จับ placement เป็นรายการห้องมาตรฐาน — ผู้เรียกทุกหน้าต้องได้ field และลำดับชุดเดียวกัน
// เด็กที่จบ/ย้ายออกยังต้องอยู่ใน placement เพื่อดูประวัติย้อนหลัง
// แต่ปีการศึกษาปัจจุบันต้องตัดออกจากจำนวนคนที่เช็คชื่อได้จริง
export function isPlacementInactive(placement) {
  return placement?.student?.graduated === true || placement?.student?.left_school === true;
}

export function activePlacements(placements) {
  return (placements || []).filter(placement => !isPlacementInactive(placement));
}

export const STUDENT_TYPES = ["ปกติ", "ฝากเรียน", "โปรแกรมพิเศษ", "กำลังติดตาม"];

export function isRegularStudent(student) {
  return (student?.student_type || "ปกติ") === "ปกติ";
}

export function isAutoPresentStudent(student) {
  return student?.student_type === "ฝากเรียน" || student?.student_type === "โปรแกรมพิเศษ";
}

export function isAutoAbsentStudent(student) {
  return student?.student_type === "กำลังติดตาม";
}

// ค่าเริ่มต้นคงยอดทะเบียนทุกประเภท (การเงิน/สถิติใช้ร่วมกัน)
// เปิด attendance เฉพาะยอดเช็คชื่อ ตามมติผู้ใช้ 16 พ.ย. 2569
export function roomsFromPlacements(placements, year, { attendance = false } = {}) {
  const roomMap = new Map();
  for (const p of (placements || [])) {
    if (!p.grade_level || !p.classroom) continue;
    if (attendance && !isRegularStudent(p.student) && !isAutoPresentStudent(p.student) && !isAutoAbsentStudent(p.student)) continue;
    const key = p.grade_level + "\u0000" + p.classroom;
    if (!roomMap.has(key)) {
      roomMap.set(key, {
        year,
        grade_level: p.grade_level,
        classroom: p.classroom,
        studentCount: 0,
        ...(attendance ? { autoPresentCount: 0, autoAbsentCount: 0 } : {})
      });
    }
    roomMap.get(key).studentCount += 1;
    if (attendance && isAutoPresentStudent(p.student)) roomMap.get(key).autoPresentCount += 1;
    if (attendance && isAutoAbsentStudent(p.student)) roomMap.get(key).autoAbsentCount += 1;
  }

  return [...roomMap.values()].sort((a, b) => {
    const gradeDiff = GRADE_ORDER.indexOf(a.grade_level) - GRADE_ORDER.indexOf(b.grade_level);
    if (gradeDiff) return gradeDiff;
    return String(a.classroom).localeCompare(String(b.classroom), "th");
  });
}

// เช็คชื่อรายวันของวันที่ระบุ + ห้องที่มีนักเรียนตาม placement ของปีนั้น
// isHoliday อิงตารางงาน/วันหยุดชุดเดียวกับฝ่ายบุคคล; ถ้ายังไม่มีตารางงานจะไม่เดาว่าเป็นวันหยุด
export async function loadDailyAttendanceToday(year, dateStr, academicYears = null) {
  if (!year || !dateStr) {
    return { year, dateStr, rows: [], rooms: [], isHoliday: false, isBreak: false };
  }

  const weekday = isoWeekday(dateStr);
  const yearsRequest = Array.isArray(academicYears)
    ? Promise.resolve({ data: academicYears, error: null })
    : sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date").order("year");
  const [rowsRes, placementsRes, scheduleRes, holidayRes, yearsRes] = await Promise.all([
    fetchAllRows(() => sb.from("daily_attendance")
      .select("id,attend_date,year,grade_level,classroom,student_id,status,note,recorded_by,recorded_at,updated_at")
      .eq("year", year)
      .eq("attend_date", dateStr)),
    getStudentPlacements(year),
    sb.from("work_schedule")
      .select("weekday,is_working_day")
      .eq("weekday", weekday)
      .maybeSingle(),
    sb.from("work_holidays")
      .select("holiday_date")
      .eq("holiday_date", dateStr)
      .maybeSingle(),
    yearsRequest
  ]);

  for (const res of [rowsRes, placementsRes, scheduleRes, holidayRes, yearsRes]) {
    if (res.error) throw new Error("โหลดข้อมูลเช็คชื่อรายวันไม่สำเร็จ: " + res.error.message);
  }

  const currentAcademicYear = academicYearOf(toDateStr(bangkokNow()), yearsRes.data || []);
  const roomPlacements = year === currentAcademicYear
    ? activePlacements(placementsRes.data)
    : placementsRes.data;
  const rooms = roomsFromPlacements(roomPlacements, year, { attendance:true });
  // แถวเก่ายังเก็บไว้ แต่ประเภทปัจจุบันที่ไม่ใช่ปกติต้องไม่ถูกนับซ้ำ/นับขาด
  const excludedIds = new Set((placementsRes.data || [])
    .filter(p => !isRegularStudent(p.student)).map(p => p.student_id));
  const hasSchedule = !!scheduleRes.data;
  const isBreak = isSchoolBreak(dateStr, yearsRes.data || []);
  const isHoliday = isBreak || !!holidayRes.data || (hasSchedule && scheduleRes.data.is_working_day !== true);

  return {
    year,
    dateStr,
    rows: (rowsRes.data || []).filter(row => !excludedIds.has(row.student_id)),
    rooms,
    isHoliday,
    isBreak
  };
}

export function countAttendanceStatuses(rows) {
  const counts = { present: 0, late: 0, leave: 0, absent: 0 };
  for (const row of rows || []) {
    if (row.status === "มา") counts.present += 1;
    else if (row.status === "มาสาย") counts.late += 1;
    else if (row.status === "ลาป่วย" || row.status === "ลากิจ") counts.leave += 1;
    else if (row.status === "ขาด") counts.absent += 1;
  }
  return counts;
}

// รวมวันที่ห้องเช็คกับวันที่นักเรียนมีบันทึกจากห้องอื่น โดยไม่นับวันที่นอกช่วง
export function buildStudentAttendanceDays({ studentRows, roomDates, range, room }) {
  const inRange = date => date >= range.start && date <= range.end;
  const rowsByDate = new Map(studentRows.filter(row => inRange(row.attend_date))
    .map(row => [row.attend_date, row]));
  const dates = new Set([...roomDates].filter(inRange));
  for (const date of rowsByDate.keys()) dates.add(date);
  const counts = { "มา": 0, "มาสาย": 0, "ขาด": 0, "ลาป่วย": 0, "ลากิจ": 0, "ไม่มีบันทึก": 0 };
  const days = [...dates].sort().map(date => {
    const row = rowsByDate.get(date);
    const status = row?.status ?? null;
    counts[status ?? "ไม่มีบันทึก"]++;
    const otherRoom = room && row?.grade_level && row.classroom &&
      homeroomAuditRoomKey(row) !== homeroomAuditRoomKey(room) ? homeroomAuditRoomLabel(row) : null;
    return { date, status, autoLate: status === "มาสาย" && !!row.auto_late_session_id, otherRoom };
  });
  return { days, counts, attended: counts["มา"] + counts["มาสาย"], total: days.length };
}

export const CHECK_TIMING_LABEL = {
  ontime: "ทันเวลา",
  late: "เลยเวลา",
  backdated: "เช็คย้อนหลัง"
};

// เวลาแรกของห้องต้องมาจาก recorded_at (เวลา insert ครั้งแรก) ไม่ใช่ updated_at
// ซึ่งขยับทุกครั้งที่ครูกลับมาแก้สถานะเด็ก
export function firstCheckTimeByRoom(rows) {
  const firstByRoom = new Map();
  for (const row of rows || []) {
    if (!row?.grade_level || !row.classroom || !row.recorded_at) continue;
    const key = homeroomAuditRoomKey(row);
    const recordedAt = String(row.recorded_at);
    const previous = firstByRoom.get(key);
    const timestamp = Date.parse(recordedAt);
    if (!Number.isFinite(timestamp)) continue;
    if (!previous || timestamp < Date.parse(previous)) firstByRoom.set(key, recordedAt);
  }
  return firstByRoom;
}

// คำนวณผ่าน UTC เสมอ แล้วบวก 7 ชั่วโมงก่อนตัดวันที่/เวลาไทย เพื่อไม่ขึ้นกับ timezone เครื่อง
export function classifyCheckTiming(firstRecordedAt, attendDate, cutoff) {
  const cutoffStart = String(cutoff?.start || "");
  const cutoffStartTimestamp = Date.parse(cutoffStart + "T00:00:00Z");
  if (!cutoff || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(cutoff.time || ""))
    || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffStart)
    || !Number.isFinite(cutoffStartTimestamp)
    || new Date(cutoffStartTimestamp).toISOString().slice(0, 10) !== cutoffStart) return "off";
  if (!attendDate || attendDate < cutoff.start) return "off";
  if (!firstRecordedAt) return "none";
  const timestamp = Date.parse(firstRecordedAt);
  if (!Number.isFinite(timestamp)) return "none";
  const bangkokIso = new Date(timestamp + 7 * 60 * 60 * 1000).toISOString();
  const bangkokDate = bangkokIso.slice(0, 10);
  const bangkokTime = bangkokIso.slice(11, 16);
  if (bangkokDate > attendDate) return "backdated";
  if (bangkokDate < attendDate) return "ontime";
  return bangkokTime <= cutoff.time ? "ontime" : "late";
}

// ถามเหตุผลเฉพาะการบันทึกครั้งแรกของห้องที่เลยเวลา/ย้อนหลังเท่านั้น
export function needsLateReason(existingCount, currentRecordedAt, attendDate, cutoff, isHoliday = false) {
  if (Number(existingCount) > 0 || isHoliday === true) return false;
  const timing = classifyCheckTiming(currentRecordedAt, attendDate, cutoff);
  return timing === "late" || timing === "backdated";
}

// คำนวณล้วน — options.isHoliday ต้องมาจาก loadDailyAttendanceToday()
export function summarizeDailyAttendance(rows, rooms, options = {}) {
  const attendanceRows = Array.isArray(rows) ? rows : [];
  const roomRows = Array.isArray(rooms) ? rooms : [];
  const counts = countAttendanceStatuses(attendanceRows);
  if (options.isHoliday !== true) {
    counts.present += roomRows.reduce((sum, room) => sum + (Number(room.autoPresentCount) || 0), 0);
    counts.absent += roomRows.reduce((sum, room) => sum + (Number(room.autoAbsentCount) || 0), 0);
  }
  const checkedRooms = new Set();

  for (const row of attendanceRows) {
    if (row.grade_level && row.classroom) {
      checkedRooms.add(row.grade_level + "\u0000" + row.classroom);
    }
  }

  // ห้องที่มีแต่เด็กนับอัตโนมัติไม่มีรายชื่อให้ครูบันทึก จึงไม่สร้างงานค้าง
  if (options.isHoliday !== true) for (const room of roomRows) {
    const autoCount = (Number(room.autoPresentCount) || 0) + (Number(room.autoAbsentCount) || 0);
    if (autoCount > 0 && room.studentCount === autoCount) {
      checkedRooms.add(room.grade_level + "\u0000" + room.classroom);
    }
  }
  const roomsTotal = roomRows.length;
  const validRoomKeys = new Set(
    roomRows.map(r => r.grade_level + "\u0000" + r.classroom)
  );
  const roomsChecked = [...checkedRooms].filter(key => validRoomKeys.has(key)).length;
  let state = "none";
  if (options.isHoliday === true) state = "holiday";
  else if (roomsTotal === 0) state = "no-rooms";
  else if (roomsChecked === 0) state = "none";
  else if (roomsChecked < roomsTotal) state = "partial";
  else state = "complete";

  const cutoffOn = options.isHoliday !== true
    && classifyCheckTiming(null, options.dateStr, options.cutoff) !== "off";
  let roomsOnTime = 0;
  let roomsLate = 0;
  let roomsBackdated = 0;
  if (cutoffOn) {
    const firstByRoom = firstCheckTimeByRoom(attendanceRows);
    for (const room of roomRows) {
      // เวลาตัดสินเป็นของ "ระดับชั้นของห้องนั้น" — อนุบาลกับประถมอยู่ในผลรวมเดียวกันได้
      // โดยใช้เส้นเวลาคนละเส้น
      const roomCutoff = cutoffForGrade(options.cutoff, room.grade_level);
      const timing = classifyCheckTiming(firstByRoom.get(homeroomAuditRoomKey(room)), options.dateStr, roomCutoff);
      if (timing === "ontime") roomsOnTime += 1;
      else if (timing === "late") roomsLate += 1;
      else if (timing === "backdated") roomsBackdated += 1;
    }
  }

  const result = {
    ...counts,
    roomsChecked,
    roomsTotal,
    state
  };
  if (cutoffOn) return { ...result, roomsOnTime, roomsLate, roomsBackdated, cutoffOn };
  // dashboard และผู้เรียกเดิมต้องได้ enumerable fields ชุดเดิมเป๊ะ แต่ยังอ่าน API ใหม่ได้
  // เมื่อไม่ส่ง cutoff; ทำฟิลด์ใหม่เป็น non-enumerable เพื่อไม่ทำให้ deepEqual/การ spread เดิมขยับ
  Object.defineProperties(result, {
    roomsOnTime: { value:0, enumerable:false },
    roomsLate: { value:0, enumerable:false },
    roomsBackdated: { value:0, enumerable:false },
    cutoffOn: { value:false, enumerable:false }
  });
  return result;
}

// แยกห้องที่ต้องตามจากสถานะจริงและเวลาแรกที่บันทึก โดยใช้เกณฑ์รายระดับเดิม
export function pickAttendanceRoomIssues({ rooms = [], rows = [], cutoff, dateStr, nowIso, streaks = [] } = {}) {
  const roomRows = new Map();
  for (const row of rows) {
    const key = homeroomAuditRoomKey(row);
    if (!roomRows.has(key)) roomRows.set(key, []);
    roomRows.get(key).push(row);
  }
  const firstByRoom = firstCheckTimeByRoom(rows);
  const streakCounts = new Map();
  for (const streak of streaks) {
    const key = homeroomAuditRoomKey({ grade_level:streak.gradeLevel, classroom:streak.classroom });
    streakCounts.set(key, (streakCounts.get(key) || 0) + 1);
  }
  const issueRooms = [], normalRooms = [];
  rooms.forEach((room, order) => {
    const key = homeroomAuditRoomKey(room);
    const entries = roomRows.get(key) || [];
    const autoCount = (Number(room.autoPresentCount) || 0) + (Number(room.autoAbsentCount) || 0);
    const checked = entries.length > 0 || (autoCount > 0 && room.studentCount === autoCount);
    const firstAt = firstByRoom.get(key) || null;
    const roomCutoff = cutoffForGrade(cutoff, room.grade_level);
    const timing = classifyCheckTiming(checked ? firstAt : nowIso, dateStr, roomCutoff);
    const counts = countAttendanceStatuses(entries);
    counts.present += Number(room.autoPresentCount) || 0;
    const issues = [];
    if (!checked && timing === "late") issues.push("unchecked-late");
    if (checked && timing === "late") issues.push("checked-late");
    if (counts.absent > 0) issues.push("absent");
    const item = { grade_level:room.grade_level, classroom:room.classroom, checked, firstAt,
      timing, counts, total:Number(room.studentCount || 0), autoAbsent:Number(room.autoAbsentCount) || 0,
      streakCount:streakCounts.get(key) || 0,
      cutoffTime:roomCutoff?.time || null, issues, order };
    (issues.length ? issueRooms : normalRooms).push(item);
  });
  const priority = room => room.issues.includes("unchecked-late") ? 0
    : room.issues.includes("checked-late") ? 1 : 2;
  issueRooms.sort((a,b) => priority(a)-priority(b) || b.counts.absent-a.counts.absent || a.order-b.order);
  for (const room of [...issueRooms,...normalRooms]) delete room.order;
  return { issueRooms, normalRooms };
}

// แจ้งเตือนเป็นข้อมูลสรุปเท่านั้น ชื่อนักเรียนต้องผ่านกฎ showNames ตอนเรนเดอร์รายคน
export function pickGeneralAffairsAlerts({ issueRooms = [], streaks = [], missingPlacement = 0,
  teachersByRoom = new Map(), year } = {}) {
  const alerts = [];
  const unchecked = issueRooms.filter(room => room.issues.includes("unchecked-late"));
  if (unchecked.length) {
    const times = [...new Set(unchecked.map(room => room.cutoffTime).filter(Boolean))];
    const details = unchecked.map(room => {
      const teachers = teachersByRoom instanceof Map
        ? teachersByRoom.get(homeroomAuditRoomKey(room)) : teachersByRoom[homeroomAuditRoomKey(room)];
      const teacherNames = (teachers || []).map(teacher => String(teacher?.fullName || teacher || "").trim()).filter(Boolean);
      return { room:homeroomAuditRoomLabel(room), teachers:teacherNames.length ? teacherNames.join(", ") : "ยังไม่กำหนดครูประจำชั้น" };
    });
    alerts.push({ kind:"unchecked", label:"ยังไม่เช็คชื่อ", tone:"danger", rooms:unchecked, details,
      summary:`${unchecked.length} ห้อง · ${times.length === 1 ? `เลยเวลา ${times[0]} แล้ว` : "เลยเวลาของระดับแล้ว"}` });
  }
  if (streaks.length) {
    const groups = new Map();
    for (const row of streaks) {
      const room = { grade_level:row.gradeLevel, classroom:row.classroom };
      const key = homeroomAuditRoomKey(room);
      if (!groups.has(key)) groups.set(key,{ room:homeroomAuditRoomLabel(room), count:0 });
      groups.get(key).count += 1;
    }
    alerts.push({ kind:"streak", label:"ขาดติดต่อกัน", tone:"danger", rooms:[...groups.values()],
      summary:`${streaks.length} คน · ${groups.size} ห้อง · นานสุด ${Math.max(...streaks.map(row => Number(row.days) || 0))} วัน` });
  }
  if (missingPlacement > 0) alerts.push({ kind:"no-placement", label:"ยังไม่มีห้อง", tone:"amber",
    summary:`นักเรียน ${missingPlacement} คนยังไม่มีชั้น/ห้องในปี ${year || "ปัจจุบัน"}` });
  const checkedLate = issueRooms.filter(room => room.issues.includes("checked-late"));
  if (checkedLate.length) {
    const room = checkedLate[0];
    const time = Date.parse(room.firstAt);
    const checkedAt = Number.isFinite(time)
      ? new Date(time + 7*60*60*1000).toISOString().slice(11,16) : "—";
    alerts.push({ kind:"checked-late", label:"เช็คเลยเวลา", tone:"slate", rooms:checkedLate,
      summary:checkedLate.length === 1
        ? `${homeroomAuditRoomLabel(room)} เช็คเมื่อ ${checkedAt} (กำหนด ${room.cutoffTime || "—"})`
        : `${checkedLate.length} ห้อง เช็คหลังเวลากำหนด` });
  }
  return { alerts, countable:alerts.filter(alert => alert.kind !== "checked-late").length };
}

export function pickSchoolDays({ holidays, workdays, endDate, days = 5 }) {
  const target = Math.max(0, Math.floor(Number(days) || 0));
  if (!endDate || !target) return [];
  const picked = [];
  for (let offset = 0; offset <= 120 && picked.length < target; offset++) {
    const date = addDaysStr(endDate, -offset);
    if (workdays?.get(isoWeekday(date)) !== true || holidays?.has(date)) continue;
    picked.push(date);
  }
  return picked.reverse();
}

export function pickNextSchoolDay({ holidays, workdays, afterDate, maxDays = 120 }) {
  if (!afterDate) return null;
  for (let offset = 1; offset <= maxDays; offset++) {
    const date = addDaysStr(afterDate, offset);
    if (workdays?.get(isoWeekday(date)) === true && !holidays?.has(date)) return date;
  }
  return null;
}

export async function loadNextSchoolDay(today) {
  if (!today) return null;
  try {
    const until = addDaysStr(today, 120);
    const [scheduleRes, holidayRes, yearsRes] = await Promise.all([
      sb.from("work_schedule").select("weekday,is_working_day"),
      sb.from("work_holidays").select("holiday_date")
        .gte("holiday_date", addDaysStr(today, 1))
        .lte("holiday_date", until),
      sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date").order("year")
    ]);
    if (scheduleRes.error || holidayRes.error || yearsRes.error) return null;
    const holidays = new Set((holidayRes.data || []).map(row => row.holiday_date));
    for (const date of schoolBreakDates(yearsRes.data || [], addDaysStr(today, 1), until)) holidays.add(date);
    return pickNextSchoolDay({
      workdays:new Map((scheduleRes.data || []).map(row => [row.weekday, row.is_working_day])),
      holidays,
      afterDate:today
    });
  } catch { return null; }
}

export function pickAttendanceTrend({ rows, holidays, workdays, endDate, days = 5, autoPresentCount = 0, autoAbsentCount = 0 }) {
  const dates = pickSchoolDays({ holidays, workdays, endDate, days });
  const rowsByDate = new Map(dates.map(date => [date, []]));
  for (const row of rows || []) {
    if (rowsByDate.has(row.attend_date)) rowsByDate.get(row.attend_date).push(row);
  }
  return dates.map(date => {
    const counts = countAttendanceStatuses(rowsByDate.get(date));
    counts.present += Number(autoPresentCount) || 0;
    counts.absent += Number(autoAbsentCount) || 0;
    const counted = counts.present + counts.late + counts.leave + counts.absent;
    return {
      date,
      pct: counted ? Math.round(100 * (counts.present + counts.late) / counted) : null,
      counted
    };
  });
}

export async function loadAttendanceTrend({ year, endDate, days = 5, placements }) {
  if (!year || !endDate) return [];
  const from = addDaysStr(endDate, -120);
  const [scheduleRes, holidayRes, yearsRes, placementsRes] = await Promise.all([
    sb.from("work_schedule").select("weekday,is_working_day"),
    sb.from("work_holidays").select("holiday_date")
      .gte("holiday_date", from).lte("holiday_date", endDate),
    sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date").order("year"),
    placements ?? getStudentPlacements(year)
  ]);
  if (scheduleRes.error || holidayRes.error || yearsRes.error || placementsRes.error) return [];

  const workdays = new Map((scheduleRes.data || []).map(row => [row.weekday, row.is_working_day]));
  const holidays = new Set((holidayRes.data || []).map(row => row.holiday_date));
  for (const date of schoolBreakDates(yearsRes.data || [], from, endDate)) holidays.add(date);
  const dates = pickSchoolDays({ holidays, workdays, endDate, days });
  if (!dates.length) return [];

  const rowsRes = await fetchAllRows(() => sb.from("daily_attendance")
    .select("attend_date,status,student_id")
    .eq("year", year)
    .in("attend_date", dates), "id");
  if (rowsRes.error) {
    throw new Error("โหลดกราฟการมาเรียนไม่สำเร็จ: " + rowsRes.error.message);
  }
  const currentAcademicYear = academicYearOf(toDateStr(bangkokNow()), yearsRes.data || []);
  const roomPlacements = year === currentAcademicYear ? activePlacements(placementsRes.data) : placementsRes.data || [];
  const rooms = roomsFromPlacements(roomPlacements, year, { attendance:true });
  const autoPresentCount = rooms.reduce((sum, room) => sum + room.autoPresentCount, 0);
  const autoAbsentCount = rooms.reduce((sum, room) => sum + room.autoAbsentCount, 0);
  const excludedIds = new Set((placementsRes.data || []).filter(p => !isRegularStudent(p.student)).map(p => p.student_id));
  return pickAttendanceTrend({ rows:(rowsRes.data || []).filter(row => !excludedIds.has(row.student_id)),
    holidays, workdays, endDate, days, autoPresentCount, autoAbsentCount });
}

// ============================================================
// รายงานตรวจการเช็คชื่อประจำชั้น
// ------------------------------------------------------------
// หน้ารายงานเต็มต้องอ่านครู/คนแทนผ่าน RPC เฉพาะงานเท่านั้น ห้ามยิง staff หรือ
// coverage_assignments ตรง เพราะ RLS จะคืนแถวไม่ครบแบบไม่มี error
// ============================================================

function homeroomAuditRoomKey(row) {
  return String(row?.grade_level || "") + "\u0000" + String(row?.classroom || "");
}

export function homeroomAuditRoomLabel(row) {
  const grade = String(row?.grade_level || "").trim();
  const classroom = String(row?.classroom || "").trim();
  if (!grade) return classroom || "ไม่ระบุห้อง";
  if (!classroom) return grade;
  return classroom.startsWith(grade) ? classroom : grade + "/" + classroom;
}

function homeroomAuditBangkokDate(value) {
  const text = String(value || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const time = Date.parse(text);
  if (!Number.isFinite(time)) return "";
  return new Date(time + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function collapseHomeroomAuditAttendance(rows, profileById = new Map()) {
  const byRoomDate = new Map();
  for (const row of rows || []) {
    if (!row?.attend_date || !row.grade_level || !row.classroom) continue;
    const key = row.attend_date + "\u0000" + homeroomAuditRoomKey(row);
    if (!byRoomDate.has(key)) {
      byRoomDate.set(key, {
        date: row.attend_date,
        year: row.year,
        grade_level: row.grade_level,
        classroom: row.classroom,
        recordedBy: new Set(),
        recordedAt: "",
        recordedAtFirst: ""
      });
    }
    const entry = byRoomDate.get(key);
    entry.recordedBy.add(row.recorded_by || null);
    if (String(row.recorded_at || "") > entry.recordedAt) entry.recordedAt = row.recorded_at || "";
    const recordedTimestamp = Date.parse(row.recorded_at);
    if (Number.isFinite(recordedTimestamp)
      && (!entry.recordedAtFirst || recordedTimestamp < Date.parse(entry.recordedAtFirst))) {
      entry.recordedAtFirst = row.recorded_at;
    }
  }
  return [...byRoomDate.values()].map(entry => ({
    ...entry,
    recordedBy: [...entry.recordedBy],
    recorders: [...entry.recordedBy].map(userId => ({
      user_id: userId,
      name: userId ? (profileById.get(userId)?.name || "บัญชีผู้ใช้") : "ไม่ระบุผู้บันทึก"
    }))
  }));
}

// โหลดดิบสำหรับรายงานเต็ม — ครูและคนแทนต้องมาจาก RPC ที่มีด่านสิทธิ์ในตัวเท่านั้น
export async function loadHomeroomAuditData(year, from, to) {
  if (!year || !from || !to || from > to) {
    return {
      year, from, to, teachers: [], coverage: [], attendance: [], placements: [],
      homerooms: [], holidays: [], schedule: [], profiles: [], lateReasons: [], absences: []
    };
  }

  const [teacherRes, coverageRes, attendanceRes, placementRes, homeroomRes, holidayRes, scheduleRes, lateReasonRes, absenceRes, yearsRes] = await Promise.all([
    sb.rpc("homeroom_audit_teachers", { p_year: year }),
    sb.rpc("homeroom_audit_coverage", { p_from: from, p_to: to }),
    fetchAllRows(() => sb.from("daily_attendance")
      .select("attend_date,year,grade_level,classroom,recorded_by,recorded_at")
      .eq("year", year).gte("attend_date", from).lte("attend_date", to),
      ["attend_date", "student_id"]),
    getStudentPlacements(year),
    sb.from("homeroom_teachers")
      .select("id,year,grade_level,classroom,created_at").eq("year", year),
    sb.from("work_holidays").select("holiday_date").gte("holiday_date", from).lte("holiday_date", to),
    sb.from("work_schedule").select("weekday,is_working_day"),
    fetchAllRows(() => sb.from("daily_attendance_late_reasons")
      .select("attend_date,year,grade_level,classroom,reason,cutoff_time,kind,recorded_by,recorded_at,updated_at")
      .eq("year", year).gte("attend_date", from).lte("attend_date", to),
      ["attend_date", "grade_level", "classroom"]),
    sb.rpc("homeroom_audit_absences", { p_from: from, p_to: to }),
    sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date").order("year")
  ]);

  const failed = [
    [teacherRes, "โหลดครูประจำชั้นจาก RPC"],
    [coverageRes, "โหลดคนแทนจาก RPC"],
    [attendanceRes, "โหลดผลเช็คชื่อ"],
    [placementRes, "โหลดห้องเรียน"],
    [homeroomRes, "ตรวจรายการครูประจำชั้น"],
    [holidayRes, "โหลดวันหยุด"],
    [scheduleRes, "โหลดตารางวันทำงาน"],
    [lateReasonRes, "โหลดเหตุผลการเช็คหลังเวลา"],
    [absenceRes, "โหลดวันลา/ออกปฏิบัติหน้าที่ของครู"],
    [yearsRes, "โหลดช่วงปีการศึกษา"]
  ].find(([result]) => result.error);
  if (failed) throw new Error(failed[1] + "ไม่สำเร็จ: " + failed[0].error.message);

  const teachers = teacherRes.data || [];
  const homerooms = homeroomRes.data || [];
  if (teachers.length === 0 && homerooms.length > 0) {
    const error = new Error("ไม่มีสิทธิ์อ่านข้อมูลรายงานนี้");
    error.code = "HOMEROOM_AUDIT_DENIED";
    throw error;
  }

  const recorderIds = [...new Set((attendanceRes.data || []).map(row => row.recorded_by).filter(Boolean))];
  let profiles = [];
  if (recorderIds.length) {
    const profileRes = await sb.from("profiles").select("id,name").in("id", recorderIds);
    if (profileRes.error) throw new Error("โหลดชื่อผู้บันทึกไม่สำเร็จ: " + profileRes.error.message);
    profiles = profileRes.data || [];
  }
  const profileById = new Map(profiles.map(profile => [profile.id, profile]));

  return {
    year, from, to,
    teachers,
    coverage: coverageRes.data || [],
    // ยุบรายนักเรียนทิ้งทันที เหลือเพียงห้อง × วัน เพื่อไม่ถือข้อมูลทั้งปีไว้ในหน่วยความจำ
    attendance: collapseHomeroomAuditAttendance(attendanceRes.data || [], profileById),
    placements: placementRes.data || [],
    homerooms,
    holidays: [...(holidayRes.data || []), ...[...schoolBreakDates(yearsRes.data || [], from, to)].map(holiday_date => ({ holiday_date }))],
    schedule: scheduleRes.data || [],
    profiles,
    lateReasons: lateReasonRes.data || [],
    absences: absenceRes.data || []
  };
}

// โหลดข้อมูลเฉพาะเจ้าตัวสำหรับ my-work.html — ใช้ RLS แถวของตัวเอง ไม่เรียก RPC รายงานเต็ม
// ⛔ ผลที่ได้ใช้ได้เฉพาะ due / missed / missedDates และผลรวม (self + byOther) เท่านั้น
//    **ห้ามแสดง self กับ byOther แยกกันเด็ดขาด** — ฟังก์ชันนี้เห็นครูประจำชั้นแค่แถวของเจ้าตัว
//    เพราะ staff_select ปิด user_id ของคนอื่นไว้ พอครูคู่ชั้นเป็นคนเช็ค ระบบจะไม่รู้ว่าเป็น
//    "ผู้รับผิดชอบ" แล้วตกไปเป็น byOther ทั้งหมด
//    · เจอจริง 2026-08-20: ห้อง ป.3/1 (ครูประจำชั้น 2 คน) หน้ารายงานขึ้น self 12 / byOther 0
//      แต่การ์ดของครูคนเดียวกันขึ้น self 0 / byOther 12 — ยอดรวมเท่ากันแต่สลับข้าง
//    · อยากได้การแยกจริง ๆ ต้องใช้ loadHomeroomAuditData() ซึ่งอ่านผ่าน RPC (ครูทั่วไปเรียกไม่ได้)
export async function loadMyHomeroomAuditData(year, from, to, staff) {
  const staffId = staff?.id;
  const userId = staff?.user_id;
  if (!year || !from || !to || !staffId || !userId || from > to) {
    return {
      year, from, to, teachers: [], coverage: [], attendance: [], placements: [],
      homerooms: [], holidays: [], schedule: [], profiles: [], absences: []
    };
  }

  const [ownHomeroomRes, homeroomRes, coverageRes, attendanceRes, holidayRes, scheduleRes, leaveRes, fieldDutyRes, yearsRes] = await Promise.all([
    sb.from("homeroom_teachers")
      .select("id,year,grade_level,classroom,staff_id,created_at")
      .eq("year", year).eq("staff_id", staffId),
    sb.from("homeroom_teachers")
      .select("id,year,grade_level,classroom,staff_id,created_at").eq("year", year),
    sb.from("coverage_assignments")
      .select("cover_date,homeroom_id,absent_staff_id,substitute_staff_id,source")
      .gte("cover_date", from).lte("cover_date", to)
      .or(`absent_staff_id.eq.${staffId},substitute_staff_id.eq.${staffId}`),
    fetchAllRows(() => sb.from("daily_attendance")
      .select("attend_date,year,grade_level,classroom,recorded_by,recorded_at")
      .eq("year", year).gte("attend_date", from).lte("attend_date", to),
      ["attend_date", "student_id"]),
    sb.from("work_holidays").select("holiday_date").gte("holiday_date", from).lte("holiday_date", to),
    sb.from("work_schedule").select("weekday,is_working_day"),
    sb.from("staff_leaves").select("staff_id,start_date,end_date,day_portion")
      .eq("staff_id", staffId).lte("start_date", to).gte("end_date", from),
    sb.from("staff_field_duties").select("staff_id,start_date,end_date")
      .eq("staff_id", staffId).lte("start_date", to).gte("end_date", from),
    sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date").order("year")
  ]);
  const failed = [
    [ownHomeroomRes, "โหลดห้องประจำชั้นของคุณ"],
    [homeroomRes, "โหลดข้อมูลห้องประจำชั้น"],
    [coverageRes, "โหลดงานแทนประจำชั้นของคุณ"],
    [attendanceRes, "โหลดผลเช็คชื่อ"],
    [holidayRes, "โหลดวันหยุด"],
    [scheduleRes, "โหลดตารางวันทำงาน"],
    [leaveRes, "โหลดวันลาของคุณ"],
    [fieldDutyRes, "โหลดวันออกปฏิบัติหน้าที่ของคุณ"],
    [yearsRes, "โหลดช่วงปีการศึกษา"]
  ].find(([result]) => result.error);
  if (failed) throw new Error(failed[1] + "ไม่สำเร็จ: " + failed[0].error.message);

  const homeroomById = new Map((homeroomRes.data || []).map(row => [row.id, row]));
  const ownByHomeroomId = new Map((ownHomeroomRes.data || []).map(row => [row.id, row]));
  const coverage = (coverageRes.data || []).map(row => {
    const homeroom = homeroomById.get(row.homeroom_id) || {};
    return {
      ...row,
      year: homeroom.year || year,
      grade_level: homeroom.grade_level || "",
      classroom: homeroom.classroom || "",
      absent_name: row.absent_staff_id === staffId ? staff.full_name : "ครูประจำชั้น",
      substitute_name: row.substitute_staff_id === staffId ? staff.full_name : "คนแทน",
      substitute_user_id: row.substitute_staff_id === staffId ? userId : null
    };
  });

  // งานที่เจ้าตัวไปแทนอ้าง homeroom ของคนอื่น จึงเติมแถวต้นทางเฉพาะเพื่อให้สูตรรู้วันที่เริ่มของห้อง
  for (const row of coverage) {
    if (ownByHomeroomId.has(row.homeroom_id)) continue;
    const homeroom = homeroomById.get(row.homeroom_id);
    if (homeroom) ownByHomeroomId.set(row.homeroom_id, homeroom);
  }
  const teachers = [...ownByHomeroomId.values()].map(row => ({
    homeroom_id: row.id,
    year: row.year,
    grade_level: row.grade_level,
    classroom: row.classroom,
    staff_id: row.staff_id,
    full_name: row.staff_id === staffId ? staff.full_name : "ครูประจำชั้น",
    user_id: row.staff_id === staffId ? userId : null,
    is_active: row.staff_id === staffId ? staff.is_active : true,
    created_at: row.created_at
  }));

  return {
    year, from, to, teachers, coverage,
    attendance: collapseHomeroomAuditAttendance(attendanceRes.data || []),
    placements: [],
    homerooms: [...ownByHomeroomId.values()],
    holidays: [...(holidayRes.data || []), ...[...schoolBreakDates(yearsRes.data || [], from, to)].map(holiday_date => ({ holiday_date }))],
    schedule: scheduleRes.data || [],
    profiles: [],
    absences: [
      ...(leaveRes.data || []).map(row => ({ ...row, source:"ลา" })),
      ...(fieldDutyRes.data || []).map(row => ({ ...row, day_portion:"full", source:"ออกปฏิบัติหน้าที่" }))
    ]
  };
}

// คำนวณล้วน — ไม่มี query/DOM เพื่อให้รายงานเต็มและการ์ดเจ้าตัวใช้สูตรเดียวกัน
export function buildHomeroomAudit(raw, { startDate, cutoff, nowIso } = {}) {
  const data = raw || {};
  const from = String(data.from || "");
  const to = String(data.to || "");
  const effectiveStart = String(startDate || from);
  const scheduleRows = Array.isArray(data.schedule) ? data.schedule : [];
  const schedule = new Map(scheduleRows.map(row => [Number(row.weekday), row.is_working_day === true]));
  const holidays = new Set((data.holidays || []).map(row => row.holiday_date));
  // ถ้าไม่มีตารางเลย จะไม่เดาว่าวันใดเป็นวันทำงาน ตัวหารจึงว่างและหน้าเว็บต้องขึ้นคำเตือน
  const scheduleConfigured = scheduleRows.length > 0;
  const schoolDates = (!from || !to || from > to || !scheduleConfigured) ? [] : eachDate(from, to).filter(date =>
    date >= effectiveStart && !holidays.has(date) && schedule.get(isoWeekday(date)) === true
  );
  const cutoffEnabled = Boolean(cutoff)
    && classifyCheckTiming(null, cutoff.start, cutoff) !== "off";
  const cutoffApplies = cutoffEnabled && schoolDates.some(date => date >= cutoff.start);
  const lateReasonByRoomDate = new Map((data.lateReasons || []).map(row => [
    String(row.attend_date || "") + "\u0000" + homeroomAuditRoomKey(row),
    String(row.reason || "").trim()
  ]));
  const bangkokTime = value => {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp)
      ? new Date(timestamp + 7 * 60 * 60 * 1000).toISOString().slice(11, 16)
      : "";
  };

  const placements = Array.isArray(data.placements) ? data.placements : [];
  const teachers = (Array.isArray(data.teachers) ? data.teachers : []).map(row => ({
    ...row,
    homeroom_id: row.homeroom_id || row.id,
    createdDate: homeroomAuditBangkokDate(row.created_at)
  }));
  const coverage = Array.isArray(data.coverage) ? data.coverage : [];
  const absencesByStaff = new Map();
  for (const absence of (data.absences || [])) {
    if (!absence.staff_id || !["full", "morning"].includes(absence.day_portion)) continue;
    if (!absencesByStaff.has(absence.staff_id)) absencesByStaff.set(absence.staff_id, []);
    absencesByStaff.get(absence.staff_id).push(absence);
  }
  const homerooms = Array.isArray(data.homerooms) ? data.homerooms : [];
  const roomMap = new Map();
  const addRoom = row => {
    if (!row?.grade_level || !row?.classroom) return;
    const key = homeroomAuditRoomKey(row);
    if (!roomMap.has(key)) roomMap.set(key, {
      year: data.year,
      grade_level: row.grade_level,
      classroom: row.classroom,
      room: homeroomAuditRoomLabel(row)
    });
  };
  roomsFromPlacements(placements, data.year).forEach(addRoom);
  homerooms.forEach(addRoom);
  teachers.forEach(addRoom);
  coverage.forEach(addRoom);

  const gradeRank = grade => {
    const index = GRADE_ORDER.indexOf(grade);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const roomCompare = (a, b) =>
    gradeRank(a.grade_level) - gradeRank(b.grade_level) ||
    String(a.classroom).localeCompare(String(b.classroom), "th", { numeric: true });
  const roomList = [...roomMap.values()].sort(roomCompare);

  const teachersByRoom = new Map();
  for (const teacher of teachers) {
    const key = homeroomAuditRoomKey(teacher);
    if (!teachersByRoom.has(key)) teachersByRoom.set(key, []);
    teachersByRoom.get(key).push(teacher);
  }
  const coverageByAssignmentDate = new Map();
  for (const row of coverage) {
    coverageByAssignmentDate.set(String(row.homeroom_id) + "\u0000" + row.cover_date, row);
  }
  const attendanceByRoomDate = new Map();
  for (const row of (data.attendance || [])) {
    const date = row.date || row.attend_date;
    if (!date) continue;
    attendanceByRoomDate.set(date + "\u0000" + homeroomAuditRoomKey(row), {
      ...row,
      date,
      recordedBy: Array.isArray(row.recordedBy)
        ? row.recordedBy
        : [row.recorded_by].filter(value => value !== undefined)
    });
  }

  const roomStats = new Map(roomList.map(room => [homeroomAuditRoomKey(room), {
    ...room, checked: 0, byOther: 0, missed: 0, missedDates: [], due: 0,
    timingDue: 0, ontime: 0, late: 0, lateDates: [], backdated: 0, backdatedDates: [],
    teachers: (teachersByRoom.get(homeroomAuditRoomKey(room)) || []).map(teacher => ({
      id: teacher.staff_id,
      full_name: teacher.full_name,
      user_id: teacher.user_id,
      created_at: teacher.created_at
    }))
  }]));
  const staffStats = new Map();
  const withoutTeacher = new Map();
  const unattended = new Map();
  const awayByStaffDate = new Set();
  const coverRows = [];

  const ensureStaff = responsibility => {
    const id = responsibility.staff_id;
    if (!id) return null;
    if (!staffStats.has(id)) {
      staffStats.set(id, {
        staff: {
          id,
          full_name: responsibility.full_name || "ไม่ระบุชื่อ",
          user_id: responsibility.user_id || null
        },
        rooms: [], due: 0, self: 0, byOther: 0, missed: 0, missedDates: [], away: 0, awayDates: [],
        timingDue: 0, ontime: 0, late: 0, lateDates: [], backdated: 0, backdatedDates: []
      });
    }
    return staffStats.get(id);
  };

  for (const room of roomList) {
    const roomKey = homeroomAuditRoomKey(room);
    const assignments = teachersByRoom.get(roomKey) || [];
    const stat = roomStats.get(roomKey);
    for (const date of schoolDates) {
      const activeAssignments = assignments.filter(teacher => !teacher.createdDate || teacher.createdDate <= date);
      const responsibilities = [];
      const coversToday = [];
      for (const teacher of activeAssignments) {
        const cover = coverageByAssignmentDate.get(String(teacher.homeroom_id) + "\u0000" + date);
        if (cover) {
          coversToday.push(cover);
          responsibilities.push({
            staff_id: cover.substitute_staff_id,
            full_name: cover.substitute_name,
            user_id: cover.substitute_user_id || null,
            kind: "คนแทน"
          });
        } else {
          const isAway = (absencesByStaff.get(teacher.staff_id) || []).some(absence =>
            absence.start_date <= date && date <= absence.end_date);
          if (isAway) {
            const staffStat = ensureStaff(teacher);
            if (staffStat) {
              if (!staffStat.rooms.includes(room.room)) staffStat.rooms.push(room.room);
              const awayKey = teacher.staff_id + "\u0000" + date;
              if (!awayByStaffDate.has(awayKey)) {
                awayByStaffDate.add(awayKey);
                staffStat.away += 1;
                staffStat.awayDates.push({ date, room: room.room });
              }
            }
            continue;
          }
          responsibilities.push({
            staff_id: teacher.staff_id,
            full_name: teacher.full_name,
            user_id: teacher.user_id || null,
            kind: "ครูประจำชั้น"
          });
        }
      }

      const attendance = attendanceByRoomDate.get(date + "\u0000" + roomKey);
      const recorderIds = new Set((attendance?.recordedBy || []).filter(Boolean));
      const responsibleUserIds = new Set(responsibilities.map(item => item.user_id).filter(Boolean));
      const checkedByResponsible = [...responsibleUserIds].some(userId => recorderIds.has(userId));
      const hasAttendance = Boolean(attendance);
      const roomCutoff = cutoffForGrade(cutoff, room.grade_level);
      // เวลาตัดสินตามระดับชั้นของห้อง — รายงานช่วงเดียวมีได้ทั้งห้องอนุบาลและห้องประถม
      // ที่ใช้เส้นเวลาคนละเส้น (`start` ยังเป็นค่าเดียวทั้งโรงเรียน timingDue จึงไม่ขยับ)
      const timing = cutoffEnabled && hasAttendance
        ? classifyCheckTiming(
            attendance.recordedAtFirst || attendance.recorded_at,
            date,
            roomCutoff
          )
        : "off";
      const timingDetail = hasAttendance ? {
        date,
        room: room.room,
        time: bangkokTime(attendance.recordedAtFirst || attendance.recorded_at),
        reason: lateReasonByRoomDate.get(date + "\u0000" + roomKey) || ""
      } : null;

      if (!activeAssignments.length) {
        if (!withoutTeacher.has(roomKey)) withoutTeacher.set(roomKey, { ...room, days: 0, dates: [] });
        const missing = withoutTeacher.get(roomKey);
        missing.days += 1;
        missing.dates.push(date);
        continue;
      }
      if (!responsibilities.length && !hasAttendance) {
        if (!unattended.has(roomKey)) unattended.set(roomKey, { ...room, days: 0, dates: [] });
        const missing = unattended.get(roomKey);
        missing.days += 1;
        missing.dates.push(date);
        continue;
      }

      // เมื่อผู้เรียกส่งนาฬิกามา วันนี้ที่ยังไม่เช็คและยังไม่เลยเวลาไม่ใช่งานค้าง
      // ไม่ส่ง nowIso หรือปิดค่าตั้งเวลาไว้ = พฤติกรรมเดิมทุกฟิลด์
      const notDueYet = Boolean(nowIso) && cutoffEnabled && !hasAttendance
        && classifyCheckTiming(nowIso, date, roomCutoff) === "ontime";
      if (notDueYet) continue;

      stat.due += 1;
      if (cutoffEnabled && date >= cutoff.start) stat.timingDue += 1;
      if (hasAttendance) {
        stat.checked += 1;
        if (!checkedByResponsible) stat.byOther += 1;
        if (timing === "ontime") stat.ontime += 1;
        else if (timing === "late") {
          stat.late += 1;
          stat.lateDates.push(timingDetail);
        } else if (timing === "backdated") {
          stat.backdated += 1;
          stat.backdatedDates.push(timingDetail);
        }
      } else {
        stat.missed += 1;
        stat.missedDates.push(date);
      }

      // คนเดียวอาจเป็นทั้งครูคู่ชั้นและคนแทนของอีกแถวในห้องเดียวกัน — หนึ่งห้อง×วันนับครั้งเดียว
      const uniqueResponsibilities = new Map();
      for (const item of responsibilities) {
        if (!item.staff_id) continue;
        if (item.kind === "คนแทน" && !item.user_id) continue; // คนแทนไม่มีบัญชีขึ้นป้าย ไม่ตัดเป็นไม่เช็ค
        if (!uniqueResponsibilities.has(item.staff_id)) uniqueResponsibilities.set(item.staff_id, item);
      }
      for (const item of uniqueResponsibilities.values()) {
        const staffStat = ensureStaff(item);
        if (!staffStat) continue;
        if (!staffStat.rooms.includes(room.room)) staffStat.rooms.push(room.room);
        staffStat.due += 1;
        if (cutoffEnabled && date >= cutoff.start) staffStat.timingDue += 1;
        if (checkedByResponsible) staffStat.self += 1;
        else if (hasAttendance) staffStat.byOther += 1;
        else {
          staffStat.missed += 1;
          staffStat.missedDates.push({ date, room: room.room });
        }
        if (hasAttendance) {
          if (timing === "ontime") staffStat.ontime += 1;
          else if (timing === "late") {
            staffStat.late += 1;
            staffStat.lateDates.push(timingDetail);
          } else if (timing === "backdated") {
            staffStat.backdated += 1;
            staffStat.backdatedDates.push(timingDetail);
          }
        }
      }

      for (const cover of coversToday) {
        const hasLogin = Boolean(cover.substitute_user_id);
        const checked = hasLogin ? recorderIds.has(cover.substitute_user_id) : null;
        coverRows.push({
          date,
          room: room.room,
          absent: { id: cover.absent_staff_id, full_name: cover.absent_name || "ไม่ระบุชื่อ" },
          substitute: {
            id: cover.substitute_staff_id,
            full_name: cover.substitute_name || "ไม่ระบุชื่อ",
            user_id: cover.substitute_user_id || null
          },
          source: cover.source || "",
          checked,
          checkedByOther: hasAttendance && checked !== true,
          recorders: attendance?.recorders || []
        });
      }
    }
  }

  const rooms = [...roomStats.values()].filter(row => row.due > 0).sort(roomCompare);
  const staff = [...staffStats.values()].sort((a, b) => {
    const aRoom = roomList.findIndex(room => a.rooms.includes(room.room));
    const bRoom = roomList.findIndex(room => b.rooms.includes(room.room));
    return aRoom - bRoom || String(a.staff.full_name).localeCompare(String(b.staff.full_name), "th");
  });
  coverRows.sort((a, b) => a.date.localeCompare(b.date) ||
    roomList.findIndex(room => room.room === a.room) - roomList.findIndex(room => room.room === b.room));

  return {
    year: data.year || "",
    from,
    to,
    startDate: effectiveStart,
    scheduleConfigured,
    cutoffEnabled,
    cutoffApplies,
    schoolDays: schoolDates.length,
    schoolDates,
    rooms,
    staff,
    covers: coverRows,
    roomsWithoutTeacher: [...withoutTeacher.values()].sort(roomCompare),
    roomsUnattended: [...unattended.values()].sort(roomCompare)
  };
}

// ---------- ค่าตั้งต้นของการเช็คชื่อรายวิชา จากผลเช็คของครูประจำชั้น ----------
// ⛔ ตัวนี้ใช้ "ตั้งค่าเริ่มต้นในช่องเลือก" เท่านั้น ห้ามเอาผลไปเข้าสูตร มส./เกรด โดยตรง
//    ตัวเลขที่เข้าสูตรต้องมาจาก attendance_records ที่ครูประจำวิชากดบันทึกเองเสมอ
//    (เส้นแบ่งเดิมที่ผู้ใช้ผ่อนให้เท่านี้ 2026-08-20 — ดู general-affairs/PLAN.md)
export const DAILY_TO_SUBJECT_STATUS = {
  "มา": "มา",
  "มาสาย": "มา",     // สายตอนเช้าไม่ใช่สายของคาบบ่าย (ผู้ใช้เคาะ 2026-08-20)
  "ขาด": "ขาด",
  "ลาป่วย": "ลาป่วย",
  "ลากิจ": "ลากิจ"
};

function emptyDailyPrefill(dateStr, failed = false) {
  return {
    dateStr: dateStr || "",
    anyChecked: false,
    byStudent: new Map(),
    roomByStudent: new Map(),
    absent: [],
    late: [],
    rooms: [],
    ...(failed ? { failed: true } : {})
  };
}

function dailyPrefillTime(iso) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false
  }).format(new Date(iso)) + " น.";
}

function dailyPrefillRoomLabel(grade, classroom) {
  const g = String(grade || "").trim();
  const c = String(classroom || "").trim();
  if (!g && !c) return "ไม่ระบุห้อง";
  if (!g) return c;
  if (!c) return g;
  return c.startsWith(g) ? c : g + "/" + c;
}

export async function loadDailyPrefill(dateStr, students) {
  const roster = Array.isArray(students) ? students.filter(student => student && student.id) : [];
  if (!dateStr || roster.length === 0) return emptyDailyPrefill(dateStr);

  try {
    const chunks = [];
    for (let i = 0; i < roster.length; i += 200) chunks.push(roster.slice(i, i + 200).map(student => student.id));
    // scale-ok: แบ่งก้อน 200 คน × วันเดียว คีย์ (student_id, attend_date) ไม่ซ้ำ
    const results = await Promise.all(chunks.map(ids => sb.from("daily_attendance")
      .select("student_id,status,grade_level,classroom,recorded_by,recorded_at,updated_at")
      .eq("attend_date", dateStr)
      .in("student_id", ids))); // scale-ok: ก้อน 200 คนจากรายการ chunks
    const failedResult = results.find(result => result.error);
    if (failedResult) throw failedResult.error;
    const rows = results.flatMap(result => result.data || []);
    const rowByStudent = new Map(rows.map(row => [row.student_id, row]));

    const recorderIds = [...new Set(rows.map(row => row.recorded_by).filter(Boolean))];
    let profileById = new Map();
    if (recorderIds.length > 0) {
      const { data: profiles, error: profileError } = await sb.from("profiles")
        .select("id,name,email")
        .in("id", recorderIds);
      if (profileError) throw profileError;
      profileById = new Map((profiles || []).map(profile => [profile.id, profile]));
    }

    const byStudent = new Map();
    const roomByStudent = new Map();
    const absent = [];
    const late = [];
    const roomMap = new Map();
    for (const student of roster) {
      const row = rowByStudent.get(student.id);
      const grade = row?.grade_level || student.grade_level;
      const classroom = row?.classroom || student.classroom;
      const roomKey = String(grade || "") + "\u0000" + String(classroom || "");
      if (!roomMap.has(roomKey)) {
        roomMap.set(roomKey, {
          room: dailyPrefillRoomLabel(grade, classroom), checked: false,
          checkedAt: "—", by: "ไม่ระบุผู้บันทึก", inRoster: 0,
          _latestAt: "", _recorderId: null
        });
      }
      const room = roomMap.get(roomKey);
      room.inRoster += 1;
      if (!row) continue;

      room.checked = true;
      roomByStudent.set(student.id, {
        grade_level: row.grade_level || "",
        classroom: row.classroom || ""
      });
      const effectiveAt = row.updated_at || row.recorded_at || "";
      if (!room._latestAt || effectiveAt > room._latestAt) {
        room._latestAt = effectiveAt;
        room._recorderId = row.recorded_by || null;
      }

      const mappedStatus = DAILY_TO_SUBJECT_STATUS[row.status];
      if (!mappedStatus) continue;
      byStudent.set(student.id, mappedStatus);
      const base = {
        id: student.id,
        name: student.name || "",
        student_no: student.student_no || ""
      };
      if (row.status === "มาสาย") late.push(base);
      else if (mappedStatus !== "มา") absent.push({ ...base, status: mappedStatus });
    }

    const studentCompare = (a, b) =>
      String(a.student_no || "").localeCompare(String(b.student_no || ""), "th", { numeric: true }) ||
      String(a.name || "").localeCompare(String(b.name || ""), "th");
    absent.sort(studentCompare);
    late.sort(studentCompare);
    const rooms = [...roomMap.values()].map(room => {
      const profile = room._recorderId ? profileById.get(room._recorderId) : null;
      return {
        room: room.room,
        checked: room.checked,
        checkedAt: room.checked ? dailyPrefillTime(room._latestAt) : "—",
        by: room.checked ? (profile?.name || profile?.email || "ไม่ระบุผู้บันทึก") : "ไม่ระบุผู้บันทึก",
        inRoster: room.inRoster
      };
    }).sort((a, b) => a.room.localeCompare(b.room, "th", { numeric: true }));

    return {
      dateStr,
      anyChecked: rows.length > 0,
      byStudent,
      roomByStudent,
      absent,
      late,
      rooms
    };
  } catch (error) {
    console.warn("อ่านผลเช็ครายวันสำหรับค่าตั้งต้นรายวิชาไม่สำเร็จ", error);
    return emptyDailyPrefill(dateStr, true);
  }
}

export async function loadAcademicCalendar(year) {
  if (!year) return [];
  const { data, error } = await sb.from("academic_calendar")
    .select("*")
    .eq("year", year)
    .order("start_date")
    .order("title");
  if (error) throw new Error("โหลดปฏิทินฝ่ายวิชาการไม่สำเร็จ: " + error.message);
  return data || [];
}

export const DEFAULT_CALENDAR_LEAD_DAYS = 7;

export function resolveCalendarLeadDays(value) {
  const configuredLead = Number(value);
  return value !== null && value !== "" && Number.isFinite(configuredLead) && configuredLead >= 0
    ? configuredLead : DEFAULT_CALENDAR_LEAD_DAYS;
}

// คำนวณล้วน — แสดงตั้งแต่วันแจ้งเตือนจนถึงวันสิ้นสุด พร้อมป้ายสถานะ
export function pickCalendarUpcoming(rows, dateStr, defaultLeadDays) {
  if (!dateStr) return [];
  // app_settings ยังเป็นความจริงหลักและชนะเสมอ ค่าคงที่นี้ใช้เฉพาะตอนอ่านค่ากลางไม่ได้
  // เพื่อกันรายการที่ lead_days = NULL หายจาก dashboard แบบเงียบ ๆ ไม่ใช่ hardcode ค่าที่ตั้งได้
  const fallbackLead = resolveCalendarLeadDays(defaultLeadDays);
  return (rows || []).filter(row => {
    if (!row.start_date || !row.end_date) return false;
    const lead = row.lead_days == null ? fallbackLead : Number(row.lead_days);
    if (!Number.isFinite(lead) || lead < 0) return false;
    return addDaysStr(row.start_date, -lead) <= dateStr && dateStr <= row.end_date;
  }).map(row => {
    const daysUntil = Math.round(
      (new Date(row.start_date + "T00:00:00Z") - new Date(dateStr + "T00:00:00Z")) / 86_400_000
    );
    let timing = "กำลังดำเนินการ";
    if (daysUntil === 0) timing = "วันนี้";
    else if (daysUntil > 0) timing = `อีก ${daysUntil} วัน`;
    return { ...row, timing, daysUntil };
  }).sort((a, b) =>
    String(a.start_date).localeCompare(String(b.start_date)) ||
    String(a.title || "").localeCompare(String(b.title || ""), "th")
  );
}

function dashboardDaysUntil(today, date) {
  return Math.round(
    (new Date(date + "T00:00:00Z") - new Date(today + "T00:00:00Z")) / 86_400_000
  );
}

export function pickDashboardDeadlines({ calendarRows, projectRows, today, leadDays }) {
  const near = [];
  const ongoing = [];
  if (!today) return { near, ongoing };
  const horizon = addDaysStr(today, resolveCalendarLeadDays(leadDays));
  const deadline = (row, source) => {
    const start = row.start_date;
    const end = row.end_date || start;
    const starting = start >= today;
    const keyDate = starting ? start : end;
    const remaining = dashboardDaysUntil(today, keyDate);
    return {
      ...row, source, title:source === "calendar" ? row.title : row.name,
      keyDate,
      label:starting
        ? (remaining === 0 ? "เริ่มวันนี้" : `เริ่มอีก ${remaining} วัน`)
        : (remaining === 0 ? "ครบกำหนดวันนี้" : `ครบกำหนดอีก ${remaining} วัน`),
      tone:starting ? "warn" : "info"
    };
  };
  for (const row of calendarRows || []) near.push(deadline(row, "calendar"));
  for (const row of projectRows || []) {
    const end = row.end_date || row.start_date;
    if (end < today) continue;
    if ((row.start_date >= today && row.start_date <= horizon) ||
        (end >= today && end <= horizon)) near.push(deadline(row, "project"));
    else ongoing.push({
      ...row,
      daysLeft:dashboardDaysUntil(today, end),
      ...(row.start_date > today ? { startsIn:dashboardDaysUntil(today, row.start_date) } : {})
    });
  }
  near.sort((a, b) => a.keyDate.localeCompare(b.keyDate) ||
    (a.source === "calendar" ? 0 : 1) - (b.source === "calendar" ? 0 : 1) ||
    String(a.title || "").localeCompare(String(b.title || ""), "th"));
  ongoing.sort((a, b) =>
    String(a.end_date || a.start_date).localeCompare(String(b.end_date || b.start_date)) ||
    Number(b.budget_planned || 0) - Number(a.budget_planned || 0) ||
    String(a.name || "").localeCompare(String(b.name || ""), "th")
  );
  return { near, ongoing };
}

// ชื่อผู้รับผิดชอบโครงการ: ใช้ชื่อสดจาก staff ก่อน ถ้า RLS ทำให้ครูทั่วไปอ่าน staff
// แถวนั้นไม่ได้ ให้ถอยมาใช้สำเนาที่เก็บไว้กับโครงการ ฟังก์ชันนี้ใช้ร่วมกันทั้งหน้ารายการ
// และการ์ด dashboard เพื่อไม่ให้สองหน้าตัดสินชื่อคนละแบบ
export function projectResponsibleName(project) {
  return project?.responsible_staff?.full_name || project?.responsible_name || "";
}

// ============================================================
// อนุมัติโครงการ/กิจกรรม — ตรรกะกลางสำหรับทุกหน้า
// ------------------------------------------------------------
// ป้ายสถานะและการเรียก RPC ต้องอยู่ไฟล์นี้ที่เดียว เพื่อไม่ให้หน้าโครงการ หน้าอนุมัติ
// งานของฉัน และ dashboard ตีความสถานะชุดเดียวกันคนละแบบ
// ============================================================

export async function isProjectApprover() {
  const { data, error } = await sb.rpc("is_project_approver");
  if (error) return false;
  return data === true;
}

// ผู้อนุมัติคำขอสอนชด = หัวหน้าวิชาการ (ตำแหน่งตาม app_settings.makeup_approver_position) หรือ admin
// 🔑 ถามฐานด้วยฟังก์ชันตัวเดียวกับที่ RLS ใช้ตัดสิน หน้าเว็บจึงไม่มีทางโชว์ปุ่มที่กดแล้วฐานปฏิเสธ
// 🪤 ไม่โยน error เมื่อไม่มีสิทธิ์ — หน้าแรกของครูทั้งโรงเรียนเรียกตัวนี้
// ครูกดรับทราบคำขอที่ถูกตีกลับ — คืน true เมื่ออัปเดตจริง
// 🔴 ต้องผ่าน RPC: policy teacher_makeups_update_own บังคับให้แถวที่ครูแตะจบที่ 'รออนุมัติ'
//    (กันครูอนุมัติตัวเอง) ครูจึงเขียน teacher_seen_at บนแถวที่ถูกตีกลับตรง ๆ ไม่ได้
export async function ackMakeupRejection(makeupId) {
  const { data, error } = await sb.rpc("ack_makeup_rejection", { p_id: makeupId });
  if (error) throw new Error("บันทึกการรับทราบไม่สำเร็จ: " + error.message);
  return data === true;
}

export async function isMakeupApprover() {
  const { data, error } = await sb.rpc("is_makeup_approver");
  if (error) return false;
  return data === true;
}

export async function isAcademicHead() {
  const { data, error } = await sb.rpc("is_academic_head");
  if (error) return false;
  return data === true;
}

export async function isPersonnelHead() {
  const { data, error } = await sb.rpc("is_personnel_head");
  if (error) return false;
  return data === true;
}

// คิวคำขอสอนชดที่รออนุมัติ พร้อมชื่อครูและวิชา
// 🔴 ต้องผ่าน RPC — staff_select เปิดให้เฉพาะฝ่ายบุคคลและเจ้าของแถว ถ้ายิง staff ตรงจะได้ 0 แถว
//    เงียบ ๆ แล้วคิวจะขึ้นคำขอที่ไม่มีชื่อครู (บทเรียนเดียวกับ get_letter_signers)
export async function listPendingMakeupRequests() {
  const { data, error } = await sb.rpc("list_pending_makeup_requests");
  if (error) return [];
  return data || [];
}

function approvalHistoryOf(project) {
  const rows = project?.approval_history || project?.approvals || [];
  return Array.isArray(rows) ? rows : [];
}

function latestApprovalAction(project, action) {
  return approvalHistoryOf(project)
    .filter(row => row?.action === action)
    .sort((a, b) => String(b?.created_at || "").localeCompare(String(a?.created_at || "")))[0] || null;
}

export function projectLatestReturnedAt(project) {
  return latestApprovalAction(project, "ส่งกลับให้แก้")?.created_at || null;
}

export const PROJECT_PENDING_DAYS = 7;
export const PROJECT_RETURNED_DAYS = 14;

const PROJECT_DAY_MS = 86_400_000;
const PROJECT_TH_OFFSET_MS = 7 * 60 * 60 * 1000;

function bangkokDayNumber(value) {
  if (!value) return null;
  const valueText = String(value);
  const parsed = Date.parse(valueText.includes("T") ? valueText : `${valueText}T00:00:00+07:00`);
  return Number.isFinite(parsed)
    ? Math.floor((parsed + PROJECT_TH_OFFSET_MS) / PROJECT_DAY_MS)
    : null;
}

export function projectDaysSince(value, todayIso) {
  const start = bangkokDayNumber(value);
  const today = bangkokDayNumber(todayIso);
  return start == null || today == null ? null : today - start;
}

export function activeFollowUpProjects(projects) {
  return (projects || []).filter(project => project?.status !== "ยกเลิก");
}

export function projectsPendingTooLong(projects, todayIso, days = PROJECT_PENDING_DAYS) {
  return activeFollowUpProjects(projects).filter(project =>
    project.approval_status === "รออนุมัติ" &&
    projectDaysSince(project.submitted_at, todayIso) > days
  );
}

export function projectsReturnedTooLong(projects, todayIso, days = PROJECT_RETURNED_DAYS) {
  return activeFollowUpProjects(projects).filter(project => {
    if (project.approval_status !== "ส่งกลับให้แก้") return false;
    const returned = latestApprovalAction(project, "ส่งกลับให้แก้");
    return projectDaysSince(returned?.created_at, todayIso) > days;
  });
}

export function projectsPastDueNotClosed(projects, todayIso) {
  return activeFollowUpProjects(projects).filter(project => {
    const endDate = project.end_date ?? project.start_date;
    return Boolean(project.approved_at && endDate && endDate < todayIso &&
      !["เสร็จสิ้น", "ยกเลิก"].includes(project.status));
  });
}

export function projectsFinishedWithoutSummary(projects) {
  return activeFollowUpProjects(projects).filter(project =>
    project.status === "เสร็จสิ้น" && !String(project.result_summary ?? "").trim()
  );
}

export function projectsFinishedWithoutActualBudget(projects) {
  return activeFollowUpProjects(projects).filter(project =>
    project.status === "เสร็จสิ้น" && project.budget_actual == null
  );
}

function formatApprovalDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

// คืน tone ที่ใส่ต่อท้ายคลาส chip เดิมได้ทันที: ค่าว่าง = ผ่าน, warn = ยังต้องทำต่อ,
// fail = ตัดสินไม่อนุมัติแล้ว (ตรงกับความหมายสีใน UI-STANDARD)
export function projectApprovalBadge(project) {
  const status = project?.approval_status || "ร่าง";
  const wasApproved = Boolean(project?.approved_at);

  if (status === "ร่าง" && !wasApproved) {
    return { label: "ร่าง — ยังไม่ได้ส่ง", tone: "warn", note: "" };
  }
  if (status === "ร่าง" && wasApproved) {
    const revision = latestApprovalAction(project, "ขอแก้ไขแผน");
    return {
      label: "อนุมัติแล้ว · กำลังแก้ไขแผน",
      tone: "warn",
      note: revision?.note || project?.revision_reason || ""
    };
  }
  if (status === "รออนุมัติ" && !wasApproved) {
    const submitted = formatApprovalDate(project?.submitted_at);
    return {
      label: "รออนุมัติ",
      tone: "warn",
      note: submitted ? `ส่งเมื่อ ${submitted}` : ""
    };
  }
  if (status === "รออนุมัติ" && wasApproved) {
    return { label: "อนุมัติแล้ว · ขอแก้ไข รอพิจารณา", tone: "warn", note: "" };
  }
  if (status === "อนุมัติ" && wasApproved) {
    const approved = latestApprovalAction(project, "อนุมัติ");
    const actor = approved?.acted_by_name || project?.approved_by_name || "ผู้อนุมัติ";
    const approvedAt = formatApprovalDate(project?.approved_at);
    return {
      label: "อนุมัติแล้ว",
      tone: "",
      note: approvedAt ? `อนุมัติโดย ${actor} เมื่อ ${approvedAt}` : `อนุมัติโดย ${actor}`
    };
  }
  if (status === "ส่งกลับให้แก้") {
    return { label: "ส่งกลับให้แก้", tone: "warn", note: project?.approval_note || "" };
  }
  if (status === "ไม่อนุมัติ" && !wasApproved) {
    return { label: "ไม่อนุมัติ", tone: "fail", note: project?.approval_note || "" };
  }

  // ข้อมูลที่ไม่ตรง constraint/ตารางความจริงให้แสดงค่าจริงแบบเตือน แทนการทำเหมือนอนุมัติแล้ว
  return { label: status, tone: "warn", note: project?.approval_note || "" };
}

async function enrichApprovalProjects(projects) {
  const rows = projects || [];
  if (rows.length === 0) return [];

  const projectIds = rows.map(row => row.id);
  const parentIds = [...new Set(rows.map(row => row.parent_id).filter(Boolean))];
  const staffIds = [...new Set(rows.map(row => row.responsible_staff_id).filter(Boolean))];
  const [parentsRes, staffRes, historyRes, linksRes, okrLinksRes] = await Promise.all([
    parentIds.length
      ? sb.from("academic_projects").select("id,name").in("id", parentIds)
      : Promise.resolve({ data: [], error: null }),
    staffIds.length
      ? sb.from("staff").select("id,full_name").in("id", staffIds)
      : Promise.resolve({ data: [], error: null }),
    sb.from("academic_project_approvals")
      .select("project_id,action,note,acted_by,acted_by_name,created_at")
      .in("project_id", projectIds)
      .order("created_at", { ascending: false }),
    sb.from("academic_project_links")
      .select("*")
      .in("project_id", projectIds)
      .order("sort_order"),
    sb.from("academic_project_okrs")
      .select("project_id,okr_id")
      .in("project_id", projectIds)
  ]);

  for (const res of [parentsRes, staffRes, historyRes, linksRes, okrLinksRes]) {
    if (res.error) throw new Error("โหลดรายละเอียดการอนุมัติโครงการไม่สำเร็จ: " + res.error.message);
  }

  const okrIds = [...new Set((okrLinksRes.data || []).map(row => row.okr_id).filter(Boolean))];
  const okrsRes = okrIds.length
    ? await sb.from("school_okrs").select("*").in("id", okrIds).order("sort_order")
    : { data: [], error: null };
  if (okrsRes.error) {
    throw new Error("โหลดรายละเอียดการอนุมัติโครงการไม่สำเร็จ: " + okrsRes.error.message);
  }

  const parentById = new Map((parentsRes.data || []).map(row => [row.id, row]));
  const staffById = new Map((staffRes.data || []).map(row => [row.id, row]));
  const historyByProject = new Map();
  for (const item of (historyRes.data || [])) {
    if (!historyByProject.has(item.project_id)) historyByProject.set(item.project_id, []);
    historyByProject.get(item.project_id).push(item);
  }
  const linksByProject = new Map();
  for (const link of (linksRes.data || [])) {
    if (!linksByProject.has(link.project_id)) linksByProject.set(link.project_id, []);
    linksByProject.get(link.project_id).push(link);
  }
  const okrById = new Map((okrsRes.data || []).map(okr => [okr.id, okr]));
  const okrsByProject = new Map();
  for (const link of (okrLinksRes.data || [])) {
    const okr = okrById.get(link.okr_id);
    if (!okr) continue;
    if (!okrsByProject.has(link.project_id)) okrsByProject.set(link.project_id, []);
    okrsByProject.get(link.project_id).push(okr);
  }

  return rows.map(project => {
    const responsibleStaff = staffById.get(project.responsible_staff_id) || null;
    const parent = parentById.get(project.parent_id) || null;
    return {
      ...project,
      responsible_staff: responsibleStaff,
      responsible_display_name: projectResponsibleName({
        ...project,
        responsible_staff: responsibleStaff
      }),
      parent,
      parent_name: parent?.name || "",
      approval_history: historyByProject.get(project.id) || [],
      links: linksByProject.get(project.id) || [],
      okrs: okrsByProject.get(project.id) || []
    };
  });
}

export async function loadMyProjects(year, staffId) {
  if (!year || !staffId) return [];
  const { data, error } = await sb.from("academic_projects")
    .select("*")
    .eq("year", year)
    .eq("responsible_staff_id", staffId)
    .order("start_date")
    .order("name");
  if (error) throw new Error("โหลดโครงการ/กิจกรรมของฉันไม่สำเร็จ: " + error.message);
  return enrichApprovalProjects(data || []);
}

// โหลดเฉพาะงานส่วนตัวที่หน้าแรกต้องใช้ — ยิงพร้อมกันและไม่ดึงประวัติเช็คชื่อทั้งเดือน
export async function loadMyExamClosePending({ year, userId, today } = {}) {
  if (!year || !userId || !today) return null;
  const key = `crs-exam-close:${userId}:${year}`;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.date === today && Array.isArray(saved.rows)) return saved.rows;
  } catch { /* ที่เก็บข้อมูลอาจใช้ไม่ได้ ให้โหลดจากฐาน */ }
  const { data, error } = await sb.rpc("exam_close_pending", { p_year: year, p_mine: true });
  if (error) throw new Error("โหลดวิชาที่ยังไม่ปิดคะแนนสอบไม่สำเร็จ: " + error.message);
  const rows = data || [];
  try { localStorage.setItem(key, JSON.stringify({ date: today, rows })); } catch { /* ใช้ต่อได้โดยไม่แคช */ }
  return rows;
}
export function clearMyExamCloseCache() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith("crs-exam-close:")) localStorage.removeItem(key);
    }
  } catch { /* private mode ไม่มี storage */ }
}

export async function loadMyDashboardAlerts({ staffId, userId, year, today } = {}) {
  if (!staffId || !year || !today) {
    return { swaps: [], coverage: [], duty: [], projects: [], homerooms: [], teachingGap: null, cutoff: null, themeWork: null, themeReview: null, examClose: null };
  }

  const [swaps, coverageRes, dutyRes, projects, homeroomRes, teachingGap, cutoff, themeWork, themeReview, examClose] = await Promise.all([
    listMyDutySwaps(),
    sb.rpc("my_coverage_from", { p_from: today }),
    sb.from("duty_roster")
      .select("duty_date,duty_type,note")
      .eq("staff_id", staffId)
      .eq("duty_date", today)
      .order("duty_type"),
    loadMyProjects(year, staffId),
    sb.from("homeroom_teachers")
      .select("id,year,grade_level,classroom,staff_id")
      .eq("year", year)
      .eq("staff_id", staffId)
      .order("grade_level")
      .order("classroom"),
    loadMyTeachingGap({ staffId, year }),
    // ค่าตั้งเวลาเป็นข้อมูลเสริม — อ่านไม่ได้ต้องคงการ์ดแบบเดิม ไม่ทำให้การ์ดทั้งใบหาย
    getDailyAttendanceCutoff().catch(() => null),
    userId ? loadMyThemeWorkReminder({ year, userId, today }).catch(() => null) : Promise.resolve(null),
    userId ? loadMyThemeWorkReviewNotice({ year, userId }).catch(() => null) : Promise.resolve(null),
    userId ? loadMyExamClosePending({ year, userId, today }).catch(() => null) : Promise.resolve(null)
  ]);

  if (coverageRes.error) {
    throw new Error("โหลดงานที่ต้องไปแทนไม่สำเร็จ: " + coverageRes.error.message);
  }
  if (dutyRes.error) throw new Error("โหลดเวรวันนี้ไม่สำเร็จ: " + dutyRes.error.message);
  if (homeroomRes.error) {
    throw new Error("โหลดห้องประจำชั้นของคุณไม่สำเร็จ: " + homeroomRes.error.message);
  }

  return {
    swaps,
    coverage: coverageRes.data || [],
    duty: dutyRes.data || [],
    projects,
    homerooms: homeroomRes.data || [],
    teachingGap,
    cutoff,
    themeWork,
    themeReview,
    examClose
  };
}

// 🔑 คีย์ห้องและชื่อห้องใช้ homeroomAuditRoomKey / homeroomAuditRoomLabel ร่วมกับรายงาน
// ตรวจเช็คชื่อ — ห้ามเขียนตัวใหม่ · ข้อมูลจริงมีแถวที่ classroom เก็บชื่อเต็มมาแล้ว
// ("ป.3/1" ไม่ใช่ "1") ถ้าต่อ grade + "/" + classroom ตรง ๆ จะได้ "ป.3/ป.3/1"
// (รีโปนี้กันเคสนี้ไว้แล้ว 4 จุด — supabase-client 2036 · fee-assign · fee-report · fee-payment)

function dashboardCoverageLabel(row) {
  const absent = row?.absent_name ? ` (แทน ${row.absent_name})` : "";
  if (row?.kind === "วิชา") return `ไปสอนแทน ${row.subject_label || "ไม่ระบุวิชา"}${absent}`;
  if (row?.kind === "ครูประจำชั้น") {
    return `ไปดูแลห้อง ${row.room_label || "ไม่ระบุห้อง"}${absent}`;
  }
  if (row?.kind === "เวร") return `ไปเข้าเวร ${row.duty_type || "ไม่ระบุงาน"}${absent}`;
  return `ไปทำงานแทน ${row?.subject_label || row?.room_label || row?.duty_type || "ไม่ระบุงาน"}${absent}`;
}

const ALERT_ORDER = { "วันนี้": 0, "ค้าง": 1, "รอคุณ": 2 };

// คำนวณล้วนสำหรับการ์ด “งานของฉัน” — ผู้เรียกต้อง escape ข้อความก่อนใส่ DOM
export function pickMyDashboardAlerts({
  homerooms = [], daily = {}, swaps = [], coverage = [], duty = [], projects = [], teachingGap = null, today,
  pendingApprovals = 0, isApprover = false, pendingMakeups = 0, isMakeupApprover = false,
  cutoff = null, nowIso = new Date().toISOString(), dutyMonths = [], themeWork = null, themeReview = null, examClose = null
} = {}) {
  const alerts = [...dutyMonths];

  if (Array.isArray(examClose) && examClose.length) {
    const labels = examClose.slice(0, 3).map(row => [row.code, row.name].filter(Boolean).join(" ") +
      (Number(row.exam_count) === 0 ? " (ยังไม่มีคะแนนสอบ)" : ""));
    const extra = examClose.length > 3 ? ` และอีก ${examClose.length - 3} วิชา` : "";
    alerts.push({
      text: `ยังไม่ปิดคะแนนสอบ ${examClose.length} วิชา: ${labels.join(", ")}${extra}`,
      href: "academic/entry.html",
      linkLabel: examClose.some(row => Number(row.exam_count) === 0) ? "ไปกรอก/ปิดคะแนนสอบ" : "ไปปิดคะแนนสอบ",
      kind: "รอคุณ"
    });
  }

  if (themeWork) alerts.push({
    text: themeWork.text,
    href: `academic/theme-works.html?term=${encodeURIComponent(themeWork.term)}`,
    linkLabel: themeWork.returned?.length ? "ไปแก้ผลงาน" : "ไปส่งผลงาน",
    kind: themeWork.overdue && !themeWork.returned?.length ? "ค้าง" : "รอคุณ"
  });

  if (themeReview) alerts.push({
    text: themeReview.text,
    href: themeWorkReviewHref(themeReview, "academic/"),
    linkLabel: "ดูผลตรวจ",
    kind: "รอคุณ"
  });

  if (isApprover && pendingApprovals > 0) {
    alerts.push({
      text: `มีโครงการรออนุมัติ ${pendingApprovals} รายการ`,
      href: "academic/project-approval.html",
      linkLabel: "เปิดหน้าอนุมัติ",
      kind: "รอคุณ"
    });
  }

  // คิวของหัวหน้าวิชาการ — อยู่ต่อจากคิวโครงการเพราะเป็นงานที่ค้าง "คนอื่น" เหมือนกัน
  if (isMakeupApprover && pendingMakeups > 0) {
    alerts.push({
      text: `มีคำขอสอนชดรออนุมัติ ${pendingMakeups} รายการ`,
      href: "academic/makeup-approval.html",
      linkLabel: "เปิดหน้าอนุมัติ",
      kind: "รอคุณ"
    });
  }

  if (!daily?.isHoliday) {
    const activeRoomKeys = new Set((daily?.rooms || []).map(homeroomAuditRoomKey));
    const checkedRoomKeys = new Set((daily?.rows || []).map(homeroomAuditRoomKey));
    const unchecked = (homerooms || []).filter(room => {
      const key = homeroomAuditRoomKey(room);
      return activeRoomKeys.has(key) && !checkedRoomKeys.has(key);
    });
    const pending = [];
    const lateByTime = new Map();
    for (const room of unchecked) {
      const roomCutoff = cutoffForGrade(cutoff, room.grade_level);
      if (classifyCheckTiming(nowIso, today, roomCutoff) !== "late") {
        pending.push(room);
        continue;
      }
      if (!lateByTime.has(roomCutoff.time)) lateByTime.set(roomCutoff.time, []);
      lateByTime.get(roomCutoff.time).push(room);
    }
    if (pending.length) {
      const labels = pending.map(homeroomAuditRoomLabel);
      alerts.push({
        text: `ห้อง ${labels.join(", ")} ยังไม่ได้เช็คชื่อวันนี้`,
        href: "general-affairs/daily-attendance.html",
        linkLabel: "ไปเช็คชื่อ",
        kind: "ค้าง"
      });
    }
    for (const [time, rooms] of lateByTime) {
      const labels = rooms.map(homeroomAuditRoomLabel);
      alerts.push({
        text: `ห้อง ${labels.join(", ")} ยังไม่ได้เช็คชื่อ · เลยกำหนด ${time} น. แล้ว`,
        href: "general-affairs/daily-attendance.html",
        linkLabel: "ไปเช็คชื่อ",
        kind: "วันนี้"
      });
    }
  }

  const waitingSwaps = (swaps || []).filter(row =>
    row?.source !== "ฝ่ายบุคคล" && row?.direction === "รับ" &&
    row?.status === "รอตอบรับ" && !row?.is_expired
  );
  if (waitingSwaps.length) {
    alerts.push({
      text: `มีคำขอสลับเวรรอคุณตอบ ${waitingSwaps.length} รายการ`,
      href: "personnel/my-work.html",
      linkLabel: "ดูคำขอ",
      kind: "รอคุณ"
    });
  }

  const todayCoverage = (coverage || []).filter(row => row?.cover_date === today);
  const todayDuty = (duty || []).filter(row => row?.duty_date === today);
  const todayTasks = [
    ...todayCoverage.map(dashboardCoverageLabel),
    ...todayDuty.map(row => `เข้าเวร ${row?.duty_type || "ไม่ระบุงาน"}`)
  ];
  if (todayTasks.length) {
    alerts.push({
      text: `วันนี้คุณต้อง${todayTasks.join(" · ")}`,
      href: "personnel/my-work.html",
      linkLabel: "ดูตารางวันนี้",
      kind: "วันนี้"
    });
  }

  // ใบที่ถูกตีกลับและครูยังไม่กดรับทราบ — เตือนไว้จนกว่าจะกดรับทราบ ไม่ใช่หายตามเวลา
  // 🔑 ต้องมี teacher_seen_at ไม่งั้นแถวนี้จะค้างตลอดไป เพราะเคสที่ถูกต้องคือครูไม่ต้องทำอะไร
  const subjectOf = new Map((teachingGap?.rows || []).map(row => [row.subject?.id, row.subject]));
  for (const makeup of teachingGap?.makeups || []) {
    if (makeup?.approval_status !== "ไม่อนุมัติ" || makeup?.teacher_seen_at) continue;
    const subject = subjectOf.get(makeup.subject_id) || {};
    const label = [subject.code, subject.name, subject.grade_level].filter(Boolean).join(" ");
    alerts.push({
      text: `คำขอสอนชดถูกตีกลับ · ${label || "ไม่ระบุวิชา"}`,
      href: "personnel/my-work.html",
      linkLabel: "ดูเหตุผล",
      kind: "รอคุณ"
    });
  }

  for (const row of teachingGap?.rows || []) {
    if (!(row?.remaining > 0)) continue;
    const subject = row.subject || {};
    const label = [subject.code, subject.name, subject.grade_level].filter(Boolean).join(" ");
    alerts.push({
      text: `ต้องสอนชด · ${label || "ไม่ระบุวิชา"} · ${Number(row.remaining)} คาบ`,
      href: "personnel/my-work.html",
      linkLabel: "ส่งคำขอสอนชด",
      kind: "ค้าง"
    });
  }

  const projectByKey = new Map();
  const addProject = (project, reason) => {
    const key = project?.id ? `id:${project.id}` : project;
    if (key == null) return;
    if (!projectByKey.has(key)) projectByKey.set(key, { project, reasons: new Set() });
    projectByKey.get(key).reasons.add(reason);
  };
  for (const project of activeFollowUpProjects(projects)) {
    if (project.approval_status === "ส่งกลับให้แก้") addProject(project, "ถูกส่งกลับให้แก้");
    if (project.approval_status === "ร่าง" && !project.approved_at) addProject(project, "ยังไม่ส่งขออนุมัติ");
  }
  for (const project of projectsPastDueNotClosed(projects, today)) addProject(project, "เลยกำหนด ยังไม่ปิดโครงการ");
  for (const project of projectsFinishedWithoutSummary(projects)) addProject(project, "ยังไม่สรุปผล");
  for (const project of projectsFinishedWithoutActualBudget(projects)) addProject(project, "ยังไม่กรอกงบที่ใช้จริง");
  if (projectByKey.size) {
    const labels = [...projectByKey.values()].slice(0, 3).map(({ project, reasons }) =>
      `${String(project.name ?? "").trim() || "ไม่ระบุชื่อ"} (${[...reasons].join(" · ")})`);
    const extra = projectByKey.size > 3 ? ` และอีก ${projectByKey.size - 3} รายการ` : "";
    alerts.push({
      text: `โครงการ/กิจกรรมต้องทำต่อ: ${labels.join(" · ")}${extra}`,
      count: projectByKey.size,
      href: "academic/projects.html",
      linkLabel: "ไปแก้ไข",
      kind: "ค้าง"
    });
  }

  return alerts.sort((a, b) => ALERT_ORDER[a.kind] - ALERT_ORDER[b.kind]);
}

export async function loadPendingApprovals(year) {
  if (!year) return [];
  const { data, error } = await sb.from("academic_projects")
    .select("*")
    .eq("year", year)
    .eq("approval_status", "รออนุมัติ")
    .order("submitted_at")
    .order("name");
  if (error) throw new Error("โหลดคิวอนุมัติโครงการ/กิจกรรมไม่สำเร็จ: " + error.message);
  return enrichApprovalProjects(data || []);
}

export async function loadProjectApprovalHistory(projectId) {
  if (!projectId) return [];
  const { data, error } = await sb.from("academic_project_approvals")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) throw new Error("โหลดประวัติการอนุมัติโครงการไม่สำเร็จ: " + error.message);
  return data || [];
}

async function callProjectApprovalRpc(functionName, args, errorLabel) {
  const { data, error } = await sb.rpc(functionName, args);
  if (error) throw new Error(errorLabel + ": " + error.message);
  return data;
}

export async function submitProjectForApproval(id) {
  return callProjectApprovalRpc(
    "submit_project_for_approval", { p_project_id: id }, "ส่งขออนุมัติโครงการไม่สำเร็จ"
  );
}

export async function withdrawProjectApproval(id) {
  return callProjectApprovalRpc(
    "withdraw_project_approval", { p_project_id: id }, "ถอนคำขออนุมัติโครงการไม่สำเร็จ"
  );
}

export async function requestProjectRevision(id, reason) {
  return callProjectApprovalRpc(
    "request_project_revision",
    { p_project_id: id, p_reason: reason },
    "ขอแก้ไขแผนโครงการไม่สำเร็จ"
  );
}

export async function decideProjectApproval(id, decision, note) {
  return callProjectApprovalRpc(
    "decide_project_approval",
    { p_project_id: id, p_decision: decision, p_note: note || null },
    "บันทึกผลการอนุมัติโครงการไม่สำเร็จ"
  );
}

export async function reopenRejectedProject(id, reason) {
  return callProjectApprovalRpc(
    "reopen_rejected_project",
    { p_project_id: id, p_reason: reason },
    "ปลดล็อกรายการที่ไม่อนุมัติไม่สำเร็จ"
  );
}

export async function reportProjectProgress(id, status, budgetActual, result = {}) {
  return callProjectApprovalRpc(
    "report_project_progress",
    {
      p_project_id: id,
      p_status: status,
      p_budget_actual: budgetActual === "" || budgetActual == null ? null : budgetActual,
      // ห้ามแปลง "" เป็น null — ฝั่ง SQL ใช้ "" แปลว่า "ล้างข้อความทิ้ง"
      p_result_summary: result.summary ?? null,
      p_result_obstacle: result.obstacle ?? null,
      p_result_suggestion: result.suggestion ?? null
    },
    "รายงานผลโครงการไม่สำเร็จ"
  );
}

// แนบเพิ่มอย่างเดียว ไม่แตะของเดิม — ใช้ตอนรายงานผลหลังอนุมัติ
// RLS เปิดให้ insert ตอนสถานะ 'อนุมัติ' ไว้แล้ว (แต่ห้ามแก้/ลบของเดิม ซึ่งถูกต้อง)
export async function appendProjectLinks(projectId, links, startSortOrder = 0) {
  if (!links?.length) return;
  const { error } = await sb.from("academic_project_links")
    .insert(links.map((link, index) => ({
      project_id: projectId, ...link, sort_order: startSortOrder + index
    })));
  if (error) throw new Error("แนบเอกสารเพิ่มไม่สำเร็จ: " + error.message);
}

export async function loadAcademicProjects(year, { details = true } = {}) {
  // details:false = ยิงแค่ projects + staff (หน้าแรกใช้แค่ชื่อ/วันที่/งบ/ผู้รับผิดชอบ)
  // ข้าม links / okrs / school_okrs / approvals แต่คงคีย์เป็น [] ให้รูปผลเหมือนเดิม
  if (!year) return [];
  const { data: projects, error: projectError } = await sb.from("academic_projects")
    .select("*")
    .eq("year", year)
    .order("start_date")
    .order("name");
  if (projectError) throw new Error("โหลดโครงการฝ่ายวิชาการไม่สำเร็จ: " + projectError.message);
  if (!projects || projects.length === 0) return [];

  const projectIds = projects.map(p => p.id);
  const staffIds = [...new Set(projects.map(p => p.responsible_staff_id).filter(Boolean))];
  const skipped = Promise.resolve({ data: [], error: null });
  const [linksRes, okrLinksRes, okrsRes, staffRes, historyRes] = await Promise.all([
    !details ? skipped : sb.from("academic_project_links")
      .select("*")
      .in("project_id", projectIds)
      .order("sort_order"),
    !details ? skipped : sb.from("academic_project_okrs")
      .select("project_id,okr_id")
      .in("project_id", projectIds),
    !details ? skipped : sb.from("school_okrs")
      .select("*")
      .eq("year", year)
      .order("sort_order"),
    staffIds.length
      ? sb.from("staff").select("id,full_name").in("id", staffIds)
      : Promise.resolve({ data: [], error: null }),
    !details ? skipped : sb.from("academic_project_approvals")
      .select("project_id,action,note,acted_by_name,created_at")
      .in("project_id", projectIds)
      .order("created_at", { ascending: false })
  ]);

  for (const res of [linksRes, okrLinksRes, okrsRes, staffRes, historyRes]) {
    if (res.error) throw new Error("โหลดรายละเอียดโครงการไม่สำเร็จ: " + res.error.message);
  }

  const historyByProject = new Map();
  for (const item of (historyRes.data || [])) {
    if (!historyByProject.has(item.project_id)) historyByProject.set(item.project_id, []);
    historyByProject.get(item.project_id).push(item);
  }
  const linksByProject = new Map();
  for (const link of (linksRes.data || [])) {
    if (!linksByProject.has(link.project_id)) linksByProject.set(link.project_id, []);
    linksByProject.get(link.project_id).push(link);
  }
  const okrById = new Map((okrsRes.data || []).map(okr => [okr.id, okr]));
  const okrsByProject = new Map();
  for (const link of (okrLinksRes.data || [])) {
    const okr = okrById.get(link.okr_id);
    if (!okr) continue;
    if (!okrsByProject.has(link.project_id)) okrsByProject.set(link.project_id, []);
    okrsByProject.get(link.project_id).push(okr);
  }
  const staffById = new Map((staffRes.data || []).map(staff => [staff.id, staff]));

  return projects.map(project => {
    const liveStaff = staffById.get(project.responsible_staff_id) || null;
    return {
      ...project,
      responsible_staff: liveStaff,
      responsible_display_name: projectResponsibleName({
        ...project,
        responsible_staff: liveStaff
      }),
      links: linksByProject.get(project.id) || [],
      okrs: okrsByProject.get(project.id) || [],
      approval_history: historyByProject.get(project.id) || []
    };
  });
}

function projectMonthRange(yearMonth) {
  if (!/^\d{4}-\d{2}$/.test(String(yearMonth || ""))) return null;
  const [year, month] = yearMonth.split("-").map(Number);
  return {
    start: `${yearMonth}-01`,
    end: toDateStr(new Date(Date.UTC(year, month, 0)))
  };
}

function projectOverlapsMonth(project, range) {
  if (!range || !project?.start_date) return false;
  const endDate = project.end_date || project.start_date;
  return project.start_date <= range.end && endDate >= range.start;
}

// คำนวณล้วน — ช่วงโครงการคาบเกี่ยวเดือน ผ่านการอนุมัติแล้ว และไม่ถูกยกเลิก
export function filterProjectsInMonth(rows, yearMonth) {
  const range = projectMonthRange(yearMonth);
  if (!range) return [];
  const statusOrder = new Map([
    ["กำลังดำเนินการ", 0],
    ["วางแผน", 1],
    ["เสร็จสิ้น", 2]
  ]);

  return (rows || []).filter(project => {
    if (project.status === "ยกเลิก" || !project.approved_at) return false;
    return projectOverlapsMonth(project, range);
  }).sort((a, b) =>
    (statusOrder.get(a.status) ?? 99) - (statusOrder.get(b.status) ?? 99) ||
    String(a.start_date).localeCompare(String(b.start_date)) ||
    String(a.name || "").localeCompare(String(b.name || ""), "th")
  );
}

// นับคิวที่ผู้อนุมัติต้องพิจารณาทั้งปีการศึกษา
// 🔑 กติกาต้อง "ตรงเป๊ะ" กับ loadPendingApprovals() — ไม่งั้นเลขบนหน้าแรกกับเลขในหน้าอนุมัติ
//    จะไม่ตรงกัน แล้ว ผอ. จะไม่เชื่อทั้งสองเลข (นี่คือเหตุผลที่เลิกใช้ตัวนับรายเดือน)
// 🪤 จงใจ "ไม่" กรอง status === 'ยกเลิก' ออก เพราะ loadPendingApprovals ก็ไม่กรอง —
//    รายการที่ครูกดยกเลิกทั้งที่ยังค้างคิวจะโผล่ในคิวจริง จึงต้องถูกนับด้วย
export function countPendingProjects(rows) {
  return (rows || []).filter(project => project?.approval_status === "รออนุมัติ").length;
}

// ---------- OKR: สูตรล้วน (ห้ามยิง sb ในบล็อกนี้) ----------
export const OKR_PASS_DEFAULT = 0.7;
export const okrRound2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function compareOkrs(a, b) {
  return (Number(a?.sort_order) || 0) - (Number(b?.sort_order) || 0) ||
    String(a?.code || "").localeCompare(String(b?.code || ""), "th", { numeric: true }) ||
    String(a?.created_at || "").localeCompare(String(b?.created_at || ""));
}

function compareProjects(a, b) {
  return String(a?.start_date || "").localeCompare(String(b?.start_date || "")) ||
    String(a?.name || "").localeCompare(String(b?.name || ""), "th");
}

function mapValue(mapLike, key) {
  return mapLike instanceof Map ? mapLike.get(key) : mapLike?.[key];
}

function projectOkrIds(project) {
  const links = Array.isArray(project?.okrs)
    ? project.okrs
    : (Array.isArray(project?.okr_ids) ? project.okr_ids : []);
  return links.map(item => typeof item === "object" ? item?.id : item).filter(Boolean);
}

export function buildOkrTree(rows) {
  const ordered = (rows || []).slice().sort(compareOkrs);
  const objectives = ordered
    .filter(row => !row.parent_id)
    .map(row => ({ ...row, keyResults: [] }));
  const objectiveById = new Map(objectives.map(row => [row.id, row]));
  const orphans = [];

  for (const row of ordered) {
    if (!row.parent_id) continue;
    const parent = objectiveById.get(row.parent_id);
    if (parent) parent.keyResults.push({ ...row });
    else orphans.push({ ...row });
  }
  return { objectives, orphans };
}

export function buildProjectTree(rows) {
  const ordered = (rows || []).slice().sort(compareProjects);
  const byId = new Map(ordered.filter(row => row?.id).map(row => [row.id, row]));
  const rootIdById = new Map();
  const orphanRootIds = new Set();

  function resolveRoot(start) {
    if (rootIdById.has(start.id)) return rootIdById.get(start.id);
    const path = [];
    const position = new Map();
    let current = start;
    let rootId = null;

    while (current) {
      if (rootIdById.has(current.id)) {
        rootId = rootIdById.get(current.id);
        break;
      }
      if (position.has(current.id)) {
        const cycle = path.slice(position.get(current.id)).sort(compareProjects);
        rootId = cycle[0].id;
        orphanRootIds.add(rootId);
        break;
      }
      position.set(current.id, path.length);
      path.push(current);
      if (!current.parent_id) {
        rootId = current.id;
        break;
      }
      const parent = byId.get(current.parent_id);
      if (!parent) {
        rootId = current.id;
        orphanRootIds.add(rootId);
        break;
      }
      current = parent;
    }

    for (const row of path) rootIdById.set(row.id, rootId);
    return rootId;
  }

  for (const row of ordered) {
    if (row?.id) resolveRoot(row);
  }

  const roots = new Map();
  for (const row of ordered) {
    if (!row?.id) continue;
    const rootId = rootIdById.get(row.id);
    if (rootId === row.id && !roots.has(rootId)) {
      roots.set(rootId, {
        ...row,
        ...(orphanRootIds.has(rootId) ? { isOrphan: true } : {}),
        children: []
      });
    }
  }
  for (const row of ordered) {
    if (!row?.id) continue;
    const rootId = rootIdById.get(row.id);
    if (rootId !== row.id) roots.get(rootId)?.children.push({ ...row, children: [] });
  }
  const result = [...roots.values()].sort(compareProjects);
  for (const root of result) root.children.sort(compareProjects);
  return result;
}

function budgetNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function projectBudgetOf(root) {
  const children = Array.isArray(root?.children) ? root.children : [];
  const ownPlanned = budgetNumber(root?.budget_planned);
  const ownActual = budgetNumber(root?.budget_actual);
  const childPlanned = okrRound2(children
    .map(row => budgetNumber(row.budget_planned))
    .filter(value => value != null)
    .reduce((sum, value) => sum + value, 0));
  const childActual = children.map(row => budgetNumber(row.budget_actual)).filter(value => value != null);
  const planned = ownPlanned != null ? ownPlanned : childPlanned;
  const fromChildren = ownPlanned == null && childPlanned > 0;
  const unallocated = ownPlanned != null ? Math.max(okrRound2(ownPlanned - childPlanned), 0) : 0;
  const overAllocated = ownPlanned != null && childPlanned > ownPlanned;
  const actual = childActual.length > 0
    ? childActual.reduce((sum, value) => sum + value, 0)
    : (ownActual ?? 0);
  return {
    planned: okrRound2(planned),
    actual: okrRound2(actual),
    ownPlanned,
    childPlanned,
    fromChildren,
    unallocated,
    overAllocated
  };
}

export function summarizeProjectBudget(tree) {
  const total = (tree || []).reduce((sum, root) => {
    const budget = projectBudgetOf(root);
    sum.planned += budget.planned;
    sum.actual += budget.actual;
    return sum;
  }, { planned: 0, actual: 0 });
  return { planned: okrRound2(total.planned), actual: okrRound2(total.actual) };
}

export function okrChipLabel(kr, okrById) {
  const code = String(kr?.code || "");
  if (!kr?.parent_id) return code;
  const parent = mapValue(okrById, kr.parent_id);
  return parent?.code ? `${parent.code} › ${code}` : code;
}

export function deriveProjectObjectives(project, okrById) {
  const found = new Map();
  for (const id of projectOkrIds(project)) {
    const kr = mapValue(okrById, id);
    if (!kr?.parent_id) continue;
    const objective = mapValue(okrById, kr.parent_id);
    if (objective) found.set(objective.id, objective);
  }
  return [...found.values()].sort(compareOkrs);
}

export function okrProgress(kr, checkin) {
  if (!checkin) return null;
  const target = Number(kr?.target_value);
  if (kr?.target_value == null || !Number.isFinite(target) || target <= 0) return null;

  const populationTotal = Number(checkin.population_total);
  const usePopulation = checkin.population_total != null &&
    Number.isFinite(populationTotal) && populationTotal > 0 && checkin.population_passed != null;
  let actual = null;
  if (usePopulation) {
    const populationPassed = Number(checkin.population_passed);
    if (!Number.isFinite(populationPassed)) return null;
    actual = okrRound2(populationPassed / populationTotal * 100);
  } else if (checkin.actual_value != null && checkin.actual_value !== "") {
    actual = Number(checkin.actual_value);
    if (!Number.isFinite(actual)) return null;
  }
  if (actual == null) return null;
  return {
    actual,
    target,
    ratio: okrRound2(actual / target),
    isPopulation: usePopulation
  };
}

export function okrScore(kr, checkin) {
  const progress = okrProgress(kr, checkin);
  return progress ? Math.min(okrRound2(progress.ratio), 1) : null;
}

export function okrObjectiveScore(objective, checkinsByKr, thresholds = null) {
  const keyResults = Array.isArray(objective?.keyResults) ? objective.keyResults : [];
  const thresholdValue = Number(thresholds?.oPass);
  const oPass = Number.isFinite(thresholdValue) && thresholdValue >= 0 && thresholdValue <= 1
    ? thresholdValue
    : OKR_PASS_DEFAULT;
  let measured = 0;
  let textOnly = 0;
  let sum = 0;
  for (const kr of keyResults) {
    const checkin = mapValue(checkinsByKr, kr.id);
    const score = okrScore(kr, checkin);
    if (score == null) {
      if (checkin) textOnly += 1;
    } else {
      measured += 1;
      sum += score;
    }
  }
  const total = keyResults.length;
  const score = total > 0 ? okrRound2(sum / total) : null;
  return { score, measured, total, passed: score !== null && score >= oPass, textOnly };
}

export function indexCheckinsByOkr(checkins) {
  const result = new Map();
  for (const checkin of (checkins || [])) {
    if (!checkin?.okr_id) continue;
    const previous = result.get(checkin.okr_id);
    if (!previous || String(checkin.measured_on || "") > String(previous.measured_on || "")) {
      result.set(checkin.okr_id, checkin);
    }
  }
  return result;
}

export function okrCoverage(okrTree, projects) {
  const usableProjects = (projects || []).filter(project => project?.status !== "ยกเลิก");
  const result = new Map();
  for (const objective of (okrTree?.objectives || [])) {
    for (const kr of (objective.keyResults || [])) {
      const linked = usableProjects.filter(project => projectOkrIds(project).includes(kr.id));
      const linkedIds = new Set(linked.map(project => project.id));
      const budgetRows = linked.filter(project =>
        !usableProjects.some(child => child.parent_id === project.id && linkedIds.has(child.id))
      );
      const plannedBudget = budgetRows.reduce(
        (sum, project) => sum + (budgetNumber(project.budget_planned) ?? 0), 0
      );
      result.set(kr.id, {
        projects: linked,
        plannedBudget: okrRound2(plannedBudget),
        isUncovered: linked.length === 0
      });
    }
  }
  return result;
}

export function buildOkrTrend(chain, checkinsByOkr) {
  return (chain || []).slice()
    .sort((a, b) => String(a?.year || "").localeCompare(String(b?.year || ""), "th", { numeric: true }))
    .flatMap(kr => {
      const checkin = mapValue(checkinsByOkr, kr.id);
      if (!checkin) return [];
      const populationTotal = checkin.population_total == null ? null : Number(checkin.population_total);
      const hasPopulation = Number.isFinite(populationTotal) && populationTotal > 0 &&
        checkin.population_passed != null;
      const percent = hasPopulation
        ? okrRound2(Number(checkin.population_passed) / populationTotal * 100)
        : null;
      const value = checkin.actual_value == null ? null : Number(checkin.actual_value);
      const storedScore = checkin.score == null ? null : Number(checkin.score);
      return [{
        year: kr.year,
        value: Number.isFinite(value) ? value : null,
        percent,
        score: Number.isFinite(storedScore) ? storedScore : okrScore(kr, checkin),
        populationTotal: Number.isFinite(populationTotal) ? populationTotal : null
      }];
    });
}

export function suggestOkrValue(kr, ctx) {
  if (kr?.auto_source === "นับโครงการที่เสร็จสิ้น") {
    const range = ctx?.range;
    if (!range?.start || !range?.end) return { value: null, explain: "" };
    const matched = (ctx?.projects || []).filter(project =>
      project?.status === "เสร็จสิ้น" &&
      project?.approved_at &&
      project.start_date >= range.start && project.start_date <= range.end &&
      projectOkrIds(project).includes(kr.id)
    );
    const projectCount = matched.filter(row => row.kind === "โครงการ").length;
    const activityCount = matched.filter(row => row.kind === "กิจกรรม").length;
    return {
      value: matched.length,
      explain: `นับเฉพาะที่ผ่านการอนุมัติ: ${projectCount} โครงการ และ ${activityCount} กิจกรรมที่เสร็จสิ้นในช่วงปีการศึกษา`
    };
  }
  if (kr?.auto_source === "จำนวนนักเรียน") {
    const current = Number(ctx?.studentCounts?.current);
    const previous = Number(ctx?.studentCounts?.previous);
    if (ctx?.studentCounts?.previous == null || !Number.isFinite(previous) || previous <= 0) {
      return { value: null, explain: "ไม่มีข้อมูลนักเรียนปีก่อน จึงเทียบการเปลี่ยนแปลงไม่ได้" };
    }
    if (ctx?.studentCounts?.current == null || !Number.isFinite(current)) {
      return { value: null, explain: "ไม่มีข้อมูลนักเรียนปีปัจจุบัน จึงคำนวณการเปลี่ยนแปลงไม่ได้" };
    }
    return {
      value: okrRound2((current - previous) / previous * 100),
      explain: `เทียบนักเรียนปีปัจจุบัน ${current} คน กับปีก่อน ${previous} คน`
    };
  }
  return { value: null, explain: "" };
}
// ---------- จบสูตรล้วน OKR ----------

export async function loadSchoolOkrs(year) {
  const { data, error } = await sb.from("school_okrs")
    .select("*")
    .eq("year", year)
    .order("sort_order")
    .order("created_at");
  if (error) throw new Error("โหลด OKR ของโรงเรียนไม่สำเร็จ: " + error.message);
  return data || [];
}

// ---------- ทะเบียนโครงการตามแผนปฏิบัติการ ----------
export async function loadProjectPlan(year) {
  const { data, error } = await sb.from("school_project_plan")
    .select("*").eq("year", year).order("sort_order").order("created_at");
  if (error) throw new Error("โหลดทะเบียนโครงการไม่สำเร็จ: " + error.message);
  const rows = data || [];
  if (!rows.length) return [];
  const planIds = rows.map(row => row.id);
  const [okrResult, memberResult] = await Promise.all([
    sb.from("school_project_plan_okrs")
      .select("plan_id,okr_id").in("plan_id", planIds),
    sb.from("school_project_plan_members")
      .select("plan_id,staff_id,staff_name,sort_order").in("plan_id", planIds).order("sort_order")
  ]);
  if (okrResult.error) throw new Error("โหลด KR ของทะเบียนไม่สำเร็จ: " + okrResult.error.message);
  if (memberResult.error) throw new Error("โหลดผู้ร่วมรับผิดชอบไม่สำเร็จ: " + memberResult.error.message);
  const okrsByPlan = new Map();
  for (const link of okrResult.data || []) {
    if (!okrsByPlan.has(link.plan_id)) okrsByPlan.set(link.plan_id, []);
    okrsByPlan.get(link.plan_id).push({ okr_id:link.okr_id });
  }
  const membersByPlan = new Map();
  for (const member of memberResult.data || []) {
    if (!membersByPlan.has(member.plan_id)) membersByPlan.set(member.plan_id, []);
    membersByPlan.get(member.plan_id).push(member);
  }
  return rows.map(row => ({
    ...row,
    okrs:okrsByPlan.get(row.id) || [],
    members:membersByPlan.get(row.id) || []
  }));
}

export async function loadProjectPlanPicker(year) {
  const { data, error } = await sb.from("school_project_plan")
    .select("id,year,name,kind,parent_id,responsible_staff_id,responsible_name,sort_order,created_at,active")
    .eq("year", year)
    .neq("active", false)
    .order("sort_order")
    .order("created_at");
  if (error) throw new Error("โหลดตัวเลือกจากทะเบียนโครงการไม่สำเร็จ: " + error.message);
  const rows = data || [];
  if (!rows.length) return [];
  const planIds = rows.map(row => row.id);
  const used = await sb.from("academic_projects")
    .select("plan_id")
    .eq("year", year)
    .in("plan_id", planIds);
  if (used.error) throw new Error("ตรวจรายการทะเบียนที่ถูกใช้แล้วไม่สำเร็จ: " + used.error.message);
  const takenIds = new Set((used.data || []).map(row => row.plan_id).filter(Boolean));
  return rows.map(row => ({ ...row, taken:takenIds.has(row.id) }));
}

export async function replaceProjectPlanOkrs(planId, okrIds) {
  const removed = await sb.from("school_project_plan_okrs").delete().eq("plan_id", planId);
  if (removed.error) throw new Error("ล้าง KR เดิมของทะเบียนไม่สำเร็จ: " + removed.error.message);
  const ids = [...new Set((okrIds || []).filter(Boolean))];
  if (!ids.length) return;
  const inserted = await sb.from("school_project_plan_okrs")
    .insert(ids.map(okrId => ({ plan_id:planId, okr_id:okrId })));
  if (inserted.error) throw new Error("บันทึก KR ของทะเบียนไม่สำเร็จ: " + inserted.error.message);
}

export async function replaceProjectPlanMembers(planId, members) {
  const rows = (members || []).map(member => ({
    staff_id:member?.staff_id || null,
    staff_name:String(member?.staff_name || "").trim()
  }));
  const ids = rows.map(member => member.staff_id);
  if (ids.some(id => !id) || rows.some(member => !member.staff_name)) {
    throw new Error("ผู้ร่วมรับผิดชอบทุกคนต้องมีรหัสและชื่อบุคลากร");
  }
  if (new Set(ids).size !== ids.length) {
    throw new Error("มีผู้ร่วมรับผิดชอบซ้ำกัน · กรุณาเลือกแต่ละคนเพียงครั้งเดียว");
  }
  const removed = await sb.from("school_project_plan_members").delete().eq("plan_id", planId);
  if (removed.error) throw new Error("ล้างผู้ร่วมรับผิดชอบเดิมไม่สำเร็จ: " + removed.error.message);
  if (!rows.length) return;
  const inserted = await sb.from("school_project_plan_members").insert(rows.map((member, sort_order) => ({
    plan_id:planId, ...member, sort_order
  })));
  if (inserted.error) throw new Error("บันทึกผู้ร่วมรับผิดชอบไม่สำเร็จ: " + inserted.error.message);
}

export function projectPlanKrCoverage(okrTree, planRows) {
  const rows = (planRows || []).filter(row => row?.active !== false);
  const krRows = [
    ...(okrTree?.objectives || []).flatMap(objective => objective.keyResults || []),
    ...(okrTree?.orphans || [])
  ];
  const linkedKrIds = new Set(rows.flatMap(row =>
    (row?.okrs || []).map(link => typeof link === "object" ? (link.okr_id || link.id) : link).filter(Boolean)
  ));
  const linked = rows.filter(row => (row?.okrs || []).length > 0).length;
  return {
    total:rows.length,
    linked,
    unlinked:rows.length - linked,
    uncoveredKrs:krRows.filter(kr => !linkedKrIds.has(kr.id))
  };
}

function projectPlanNameKey(name) {
  // ตรงกับ lower(btrim(regexp_replace(name, '\\s+', ' ', 'g'))) ในฐานข้อมูล
  return String(name ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function projectPlanError(action, error) {
  const message = error.code === "23505"
    ? "ปีนี้มีชื่อนี้อยู่แล้วในทะเบียน · กรุณาแก้รายการเดิมหรือใช้ชื่ออื่น (กิจกรรมต้องไม่ซ้ำใต้โครงการแม่เดียวกัน)"
    : error.code === "23503" && action === "ลบทะเบียนไม่สำเร็จ"
      ? "ลบไม่ได้ เพราะยังมีรายการอ้างอิงอยู่ · ย้ายหรือลบกิจกรรมลูกก่อน หรือเอาติ๊ก ‘ใช้งานอยู่’ ออกเพื่อปลดระวางแทน"
      : error.message;
  return Object.assign(new Error(action + ": " + message), { code:error.code });
}

export async function saveProjectPlan(row) {
  const parentId = row.parent_id || null;
  if (!((row.kind === "โครงการ" && parentId === null) || (row.kind === "กิจกรรม" && parentId !== null))) {
    throw new Error("โครงการต้องไม่มีแม่ · กิจกรรมต้องเลือกโครงการแม่ก่อนบันทึก");
  }
  if (!projectPlanNameKey(row.name)) throw new Error("กรุณากรอกชื่อรายการในทะเบียน");
  if (row.responsible_staff_id && !String(row.responsible_name || "").trim()) {
    throw new Error("กรุณาเลือกผู้รับผิดชอบใหม่เพื่อบันทึกชื่อคู่กับบัญชีบุคลากร");
  }
  const payload = {
    year:row.year, kind:row.kind, parent_id:parentId, name:row.name.trim(),
    responsible_staff_id:row.responsible_staff_id || null,
    responsible_name:row.responsible_staff_id ? row.responsible_name.trim() : null,
    note:row.note || null, sort_order:row.sort_order ?? 0, active:row.active !== false,
    updated_at:new Date().toISOString()
  };
  if (Object.hasOwn(row, "carried_from_id")) payload.carried_from_id = row.carried_from_id || null;
  let query;
  if (row.id) {
    query = sb.from("school_project_plan").update(payload).eq("id", row.id);
  } else {
    const { data:{ session }, error } = await sb.auth.getSession();
    if (error) throw new Error("ตรวจบัญชีผู้บันทึกไม่สำเร็จ: " + error.message);
    if (!session) throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนบันทึกทะเบียน");
    query = sb.from("school_project_plan").insert({ ...payload, created_by:session.user.id });
  }
  const { data, error } = await query.select("*").single();
  if (error) throw projectPlanError("บันทึกทะเบียนไม่สำเร็จ", error);
  return data;
}

export async function deleteProjectPlan(id) {
  const { data, error } = await sb.from("school_project_plan").delete().eq("id", id).select("id");
  if (error) throw projectPlanError("ลบทะเบียนไม่สำเร็จ", error);
  if (!data?.length) throw new Error("ลบไม่ได้ · รายการอาจถูกลบแล้ว หรือบัญชีนี้ไม่มีสิทธิ์ลบ กรุณาโหลดใหม่");
}

export async function carryProjectPlan(fromYear, toYear) {
  if (!fromYear || !toYear || fromYear === toYear) throw new Error("กรุณาเลือกปีต้นทางและปลายทางที่ต่างกัน");
  const [source, target] = await Promise.all([loadProjectPlan(fromYear), loadProjectPlan(toYear)]);
  const key = (parentId, name) => JSON.stringify([parentId || null, projectPlanNameKey(name)]);
  const existing = new Map(target.map(row => [key(row.parent_id, row.name), row]));
  const parents = new Map();
  let copied = 0;
  async function carry(row, parentId) {
    const rowKey = key(parentId, row.name);
    if (existing.has(rowKey)) return existing.get(rowKey);
    let saved;
    try {
      const { id, created_by, created_at, ...values } = row;
      saved = await saveProjectPlan({ ...values, year:toYear, parent_id:parentId, carried_from_id:id });
      copied += 1;
    } catch (error) {
      // อีกคนอาจยกยอดพร้อมกัน: อ่านแถวที่ชนกลับมาเพื่อ map แม่ให้ลูกได้
      if (error.code !== "23505") throw error;
      saved = (await loadProjectPlan(toYear)).find(item => key(item.parent_id, item.name) === rowKey);
      if (!saved) throw error;
    }
    existing.set(rowKey, saved);
    return saved;
  }
  try {
    for (const row of source.filter(row => row.active !== false && row.kind === "โครงการ" && !row.parent_id)) {
      parents.set(row.id, await carry(row, null));
    }
    for (const row of source.filter(row => row.active !== false && row.kind === "กิจกรรม")) {
      const parent = parents.get(row.parent_id);
      if (parent && parent.active !== false) await carry(row, parent.id);
    }
    return copied;
  } catch (error) {
    throw new Error(`ก๊อปไม่ครบ · สร้างแล้ว ${copied} รายการ · โหลดตรวจแล้วกดก๊อปซ้ำได้ ระบบจะข้ามชื่อที่มีแล้ว: ${error.message}`);
  }
}
// ---------- จบทะเบียนโครงการตามแผนปฏิบัติการ ----------

export async function loadOkrCheckins(okrIds) {
  const ids = [...new Set((okrIds || []).filter(Boolean))];
  if (ids.length === 0) return [];
  const { data, error } = await sb.from("okr_checkins").select("*").in("okr_id", ids);
  if (error) throw new Error("โหลดผลวัด OKR ไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function loadOkrLineage(krRows) {
  const starts = (krRows || []).filter(row => row?.id);
  const byId = new Map(starts.map(row => [row.id, row]));
  const seen = new Set(byId.keys());
  let frontier = [...new Set(starts.map(row => row.carried_from_id).filter(id => id && !seen.has(id)))];

  for (let depth = 0; depth < 10 && frontier.length > 0; depth += 1) {
    const { data, error } = await sb.from("school_okrs").select("*").in("id", frontier);
    if (error) throw new Error("โหลดสายสืบทอด OKR ไม่สำเร็จ: " + error.message);
    const fetched = data || [];
    for (const row of fetched) {
      if (!row?.id || seen.has(row.id)) continue;
      seen.add(row.id);
      byId.set(row.id, row);
    }
    frontier = [...new Set(fetched
      .map(row => row?.carried_from_id)
      .filter(id => id && !seen.has(id)))];
  }

  const result = new Map();
  for (const start of starts) {
    const chain = [];
    const localSeen = new Set();
    let current = start;
    for (let depth = 0; current && depth <= 10 && !localSeen.has(current.id); depth += 1) {
      chain.push(current);
      localSeen.add(current.id);
      current = current.carried_from_id ? byId.get(current.carried_from_id) : null;
    }
    chain.sort((a, b) => String(a.year || "").localeCompare(String(b.year || ""), "th", { numeric: true }));
    result.set(start.id, chain);
  }
  return result;
}

export async function loadOkrThresholds() {
  try {
    const [krRaw, oRaw] = await Promise.all([
      getSetting("okr_kr_pass"),
      getSetting("okr_o_pass")
    ]);
    const valid = raw => {
      const value = Number(raw);
      return raw !== null && String(raw).trim() !== "" &&
        Number.isFinite(value) && value >= 0 && value <= 1
        ? value
        : OKR_PASS_DEFAULT;
    };
    return { krPass: valid(krRaw), oPass: valid(oRaw) };
  } catch (_) {
    return { krPass: OKR_PASS_DEFAULT, oPass: OKR_PASS_DEFAULT };
  }
}

// เรียก Jibble สดผ่าน Edge Function scope "today"
// basic: server คืนเฉพาะ checkedIn/total เท่านั้น · full: นับด้วย computeDayStatus() ตัวเดิม
export async function loadTodayStaffSummary() {
  const today = toDateStr(bangkokNow());
  const [result, scheduleRes, holidayRes, periodRes, settings, dutyTypes] = await Promise.all([
    syncJibble("today"),
    sb.from("work_schedule").select("*"),
    sb.from("work_holidays").select("*").eq("holiday_date", today),
    sb.from("work_time_periods").select("*").lte("start_date", today).gte("end_date", today),
    getHrSettings(),
    getDutyTypes(true)
  ]);

  if (result?.isHoliday) {
    return { isHoliday: true, mode: result.mode || null, fetchedAt: result.fetchedAt || null };
  }
  if (result?.mode === "basic") {
    return {
      isHoliday: false,
      mode: "basic",
      total: Number(result.total) || 0,
      checkedIn: Number(result.checkedIn) || 0,
      fetchedAt: result.fetchedAt || null
    };
  }
  if (result?.mode !== "full" || !Array.isArray(result.rows)) {
    throw new Error("ข้อมูลครูมาวันนี้มีรูปแบบไม่ถูกต้อง");
  }
  if (scheduleRes.error) throw new Error("โหลดตารางงานไม่สำเร็จ: " + scheduleRes.error.message);
  if (holidayRes.error) throw new Error("โหลดวันหยุดไม่สำเร็จ: " + holidayRes.error.message);
  if (periodRes.error) throw new Error("โหลดช่วงเวลาทำงานพิเศษไม่สำเร็จ: " + periodRes.error.message);

  const schedule = new Map((scheduleRes.data || []).map(row => [row.weekday, row]));
  const attendance = new Map();
  const leaves = [];
  const fieldDuties = [];
  const latePermissions = [];
  const dutyRoster = [];
  const attendanceDutyType = dutyTypes.find(row =>
    row.affects_attendance === true && row.start_time);
  const staffRows = result.rows.map((row, index) => {
    const id = `anonymous-${index}`;
    if (row.first_in_local) {
      attendance.set(id + "|" + today, {
        staff_id: id,
        work_date: today,
        first_in_local: row.first_in_local,
        auto_out: row.auto_out === true
      });
    }
    if (row.on_leave) {
      leaves.push({
        staff_id: id,
        start_date: today,
        end_date: today,
        day_portion: row.leave_portion || "full",
        leave_type: "ลา"
      });
    }
    if (row.on_field_duty === true) {
      fieldDuties.push({
        staff_id: id,
        start_date: today,
        end_date: today,
        kind: "ปฏิบัติหน้าที่นอกสถานที่",
        title: "ออกปฏิบัติหน้าที่"
      });
    }
    if (row.permit_until) {
      latePermissions.push({
        staff_id: id,
        permit_date: today,
        until_time: row.permit_until
      });
    }
    if (row.on_duty === true) {
      dutyRoster.push({
        staff_id: id,
        duty_date: today,
        duty_type: attendanceDutyType?.code || null
      });
    }
    return {
      id,
      exempt: row.exempt === true,
      allowed_late_time: row.allowed_late_time || null,
      is_active: true
    };
  });
  const attendanceDutyByKey = new Map();
  if (attendanceDutyType) {
    dutyRoster.forEach(row => attendanceDutyByKey.set(row.staff_id + "|" + row.duty_date, {
      ...row,
      start_time: attendanceDutyType.start_time
    }));
  }
  const ctx = {
    staff: staffRows,
    attendance,
    holidays: new Set((holidayRes.data || []).map(row => row.holiday_date)),
    schedule,
    leaves,
    fieldDuties,
    latePermissions,
    dutyRoster,
    dutyTypes,
    dutyTypeByCode: new Map(dutyTypes.map(row => [row.code, row])),
    attendanceDutyByKey,
    dutyByKey: new Set(attendanceDutyByKey.keys()),
    timePeriods: periodRes.data || [],
    settings
  };
  const counts = { present: 0, late: 0, leave: 0, offsite: 0, absent: 0, pending: 0 };
  const statuses = staffRows.map(staff => computeDayStatus(staff, today, ctx));
  for (const row of statuses) {
    if (Object.hasOwn(counts, row.status)) counts[row.status] += 1;
  }
  const isHoliday = statuses.length > 0 && statuses.every(row => row.status === "holiday");

  return {
    isHoliday,
    mode: "full",
    total: staffRows.length,
    ...counts,
    fetchedAt: result.fetchedAt || null
  };
}

export async function listStaffPicker() {
  const { data, error } = await sb.rpc("staff_picker");
  if (error) throw new Error("โหลดรายชื่อผู้รับผิดชอบไม่สำเร็จ: " + error.message);
  return data || [];
}

// ============================================================
// ตารางเวรหลายหน้าที่
// ------------------------------------------------------------
// duty_types = รายการงานและเวลา · duty_pattern = แม่แบบรายสัปดาห์
// duty_roster = ตารางจริงรายวันที่รายงานอ่าน
// การสร้างจากแม่แบบต้องข้ามวันหยุด/วันไม่ทำงาน และห้ามทับแถวที่สลับมือไว้แล้ว
// ============================================================
export async function getDutyTypes(includeInactive = false) {
  let query = sb.from("duty_types").select("*").order("sort_order").order("code");
  if (!includeInactive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw new Error("โหลดรายการงานเวรไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function getDutyPattern() {
  const { data, error } = await sb.from("duty_pattern")
    .select("staff_id,weekday,duty_type")
    .order("weekday")
    .order("duty_type")
    .order("staff_id");
  if (error) throw new Error("โหลดรูปแบบเวรไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function getDutyRoster(from, to) {
  const { data, error } = await fetchAllRows(() => {
    let query = sb.from("duty_roster")
      .select("duty_date,duty_type,staff_id,note,created_by,created_at");
    if (from) query = query.gte("duty_date", from);
    if (to) query = query.lte("duty_date", to);
    return query;
  }, ["duty_date", "duty_type", "staff_id"]);
  if (error) throw new Error("โหลดตารางเวรไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function saveDutyPattern(staffId, weekday, dutyType) {
  const { error } = await sb.from("duty_pattern").upsert({
    staff_id: staffId,
    weekday: Number(weekday),
    duty_type: dutyType
  }, { onConflict: "staff_id,weekday,duty_type", ignoreDuplicates: true });
  if (error) throw new Error("บันทึกรูปแบบเวรไม่สำเร็จ: " + error.message);
}

export async function removeDutyPattern(staffId, weekday, dutyType) {
  const { error } = await sb.from("duty_pattern")
    .delete()
    .eq("staff_id", staffId)
    .eq("weekday", Number(weekday))
    .eq("duty_type", dutyType);
  if (error) throw new Error("ลบรูปแบบเวรไม่สำเร็จ: " + error.message);
}

export async function saveDutyRosterEntry(dutyDate, dutyType, staffId, createdBy, note = null) {
  const { error } = await sb.from("duty_roster").upsert({
    duty_date: dutyDate,
    duty_type: dutyType,
    staff_id: staffId,
    note: note || null,
    created_by: createdBy || null
  }, { onConflict: "duty_date,duty_type,staff_id", ignoreDuplicates: true });
  if (error) throw new Error("เพิ่มเวรไม่สำเร็จ: " + error.message);
}

export async function removeDutyRosterEntry(dutyDate, dutyType, staffId) {
  const { error } = await sb.from("duty_roster")
    .delete()
    .eq("duty_date", dutyDate)
    .eq("duty_type", dutyType)
    .eq("staff_id", staffId);
  if (error) throw new Error("ถอดเวรไม่สำเร็จ: " + error.message);
}

// ============================================================
// การสลับเวร (duty_swaps)
// ------------------------------------------------------------
// ⭐ ตารางเวรจริงยังมีใบเดียวคือ duty_roster — ตารางนี้คือใบคำขอ + ประวัติ
// ครูเปลี่ยนเวรได้ทางเดียวคือผ่าน rpc ด้านล่าง (RLS ไม่ให้ครูเขียน duty_roster ตรง)
// ข้อความ error จาก rpc เป็นภาษาไทยพร้อมแสดงให้ผู้ใช้อยู่แล้ว ห้ามกลืนทิ้ง
// ============================================================
export async function requestDutySwap(dutyDate, dutyType, toStaffId, reason = null,
                                      returnDutyDate = null, returnDutyType = null) {
  const { data, error } = await sb.rpc("request_duty_swap", {
    p_duty_date: dutyDate,
    p_duty_type: dutyType,
    p_to_staff_id: toStaffId,
    p_reason: reason || null,
    p_return_duty_date: returnDutyDate || null,
    p_return_duty_type: returnDutyType || null
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function listDutySwapReturnOptions(toStaffId) {
  const { data, error } = await sb.rpc("duty_swap_return_options", {
    p_to_staff_id: toStaffId
  });
  if (error) throw new Error("โหลดเวรของอีกฝ่ายไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function respondDutySwap(id, accept, note = null) {
  const { data, error } = await sb.rpc("respond_duty_swap", {
    p_id: id,
    p_accept: !!accept,
    p_note: note || null
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function cancelDutySwap(id) {
  const { data, error } = await sb.rpc("cancel_duty_swap", { p_id: id });
  if (error) throw new Error(error.message);
  return data;
}

export async function listMyDutySwaps() {
  const { data, error } = await sb.rpc("my_duty_swaps");
  if (error) throw new Error("โหลดคำขอสลับเวรไม่สำเร็จ: " + error.message);
  return data || [];
}

// ⛔ ครูทั่วไปเรียกตัวนี้ไม่ได้ (join staff) — หน้าครูต้องใช้ listMyDutySwaps() เท่านั้น
export async function listDutySwaps(from, to) {
  const select = "*,from_staff:staff!duty_swaps_from_staff_id_fkey(full_name)," +
                 "to_staff:staff!duty_swaps_to_staff_id_fkey(full_name)";
  const page = column => fetchAllRows(() => {
    let query = sb.from("duty_swaps").select(select);
    if (from) query = query.gte(column, from);
    if (to) query = query.lte(column, to);
    return query;
  }, ["duty_date", "requested_at", "id"]);

  const [main, ret] = await Promise.all([page("duty_date"), page("return_duty_date")]);
  if (main.error) throw new Error("โหลดประวัติการสลับเวรไม่สำเร็จ: " + main.error.message);
  if (ret.error) throw new Error("โหลดประวัติการสลับเวรไม่สำเร็จ: " + ret.error.message);
  const byId = new Map([...(main.data || []), ...(ret.data || [])]
    .map(row => [row.id, row]));
  return [...byId.values()].sort((a, b) =>
    a.duty_date.localeCompare(b.duty_date) ||
    String(a.requested_at).localeCompare(String(b.requested_at)));
}

export async function hrSwapDuty(dutyDate, dutyType, fromStaffId, toStaffId,
                                 returnDate = null, returnType = null) {
  const { data, error } = await sb.rpc("hr_swap_duty", {
    p_duty_date: dutyDate,
    p_duty_type: dutyType,
    p_from_staff_id: fromStaffId,
    p_to_staff_id: toStaffId,
    p_return_duty_date: returnDate || null,
    p_return_duty_type: returnType || null
  });
  if (error) throw new Error("สลับเวรไม่สำเร็จ: " + error.message);
  return data;
}

// คำนวณสำหรับสร้างจริงและ dry-run — ไม่มีการอ่านหรือเขียนฐานข้อมูล
export function dutyRosterCandidates({ from, to, pattern = [], existing = [],
  activeDutyCodes = new Set(), workingWeekdays = new Set(), holidays = new Set(),
  breaks = new Set(), createdBy = null }) {
  const patternByWeekday = new Map();
  for (const row of pattern) {
    if (!activeDutyCodes.has(row.duty_type)) continue;
    const weekday = Number(row.weekday);
    if (!patternByWeekday.has(weekday)) patternByWeekday.set(weekday, []);
    patternByWeekday.get(weekday).push(row);
  }
  // ถ้า (วัน + งาน) มีคนอยู่แล้ว แปลว่าช่องนี้เคยสร้างหรือแก้มือแล้ว:
  // ข้ามทั้งช่องเพื่อไม่เติมคนที่ถูกสลับ/ถอดออกกลับมา
  const occupiedSlots = new Set(existing.map(row => row.duty_date + "|" + row.duty_type));

  const candidates = [];
  let skippedBreakDays = 0;
  for (const dutyDate of eachDate(from, to)) {
    const weekday = isoWeekday(dutyDate);
    if (!workingWeekdays.has(weekday) || holidays.has(dutyDate)) continue;
    if (breaks.has(dutyDate)) {
      skippedBreakDays++;
      continue;
    }
    for (const row of (patternByWeekday.get(weekday) || [])) {
      if (occupiedSlots.has(dutyDate + "|" + row.duty_type)) continue;
      candidates.push({
        duty_date: dutyDate,
        duty_type: row.duty_type,
        staff_id: row.staff_id,
        created_by: createdBy || null
      });
    }
  }
  return { candidates, skippedBreakDays };
}

export async function generateDutyRosterFromPattern(from, to, createdBy) {
  const [pattern, existing, activeDutyTypes, scheduleRes, holidayRes, yearsRes] = await Promise.all([
    getDutyPattern(),
    getDutyRoster(from, to),
    getDutyTypes(),
    sb.from("work_schedule").select("weekday,is_working_day"),
    sb.from("work_holidays").select("holiday_date").gte("holiday_date", from).lte("holiday_date", to),
    sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date")
  ]);
  if (scheduleRes.error) throw new Error("โหลดวันทำงานไม่สำเร็จ: " + scheduleRes.error.message);
  if (holidayRes.error) throw new Error("โหลดวันหยุดไม่สำเร็จ: " + holidayRes.error.message);
  if (yearsRes.error) throw new Error("โหลดปฏิทินปีการศึกษาไม่สำเร็จ: " + yearsRes.error.message);

  const { candidates, skippedBreakDays } = dutyRosterCandidates({
    from, to, pattern, existing, createdBy,
    workingWeekdays: new Set((scheduleRes.data || [])
      .filter(row => row.is_working_day).map(row => Number(row.weekday))),
    holidays: new Set((holidayRes.data || []).map(row => row.holiday_date)),
    activeDutyCodes: new Set(activeDutyTypes.map(row => row.code)),
    breaks: schoolBreakDates(yearsRes.data || [], from, to)
  });
  let inserted = 0;
  if (candidates.length) {
    // คีย์ใหม่ทำให้คนเดียวมีได้หลายงานในวันเดียว
    const { data, error } = await sb.from("duty_roster")
      .upsert(candidates, {
        onConflict: "duty_date,duty_type,staff_id",
        ignoreDuplicates: true
      })
      .select("duty_date,duty_type,staff_id");
    if (error) throw new Error("สร้างเวรจากรูปแบบไม่สำเร็จ: " + error.message);
    inserted = (data || []).length;
  }

  const yearMonth = from.slice(0, 7);
  const { error: syncError } = await sb.from("duty_month_sync").upsert({
    year_month: yearMonth,
    generated_at: new Date().toISOString(),
    generated_by: createdBy || null,
    rows_created: inserted
  }, { onConflict: "year_month" });
  if (syncError) throw new Error("บันทึกสถานะการสร้างเวรไม่สำเร็จ: " + syncError.message);
  return { candidates: candidates.length, inserted, skippedBreakDays };
}

// ============================================================
// เตือนสร้างเวรรายเดือน — อ่านอย่างเดียว ไม่สร้างเวรอัตโนมัติ
// ใช้เกณฑ์วันของ dutyRosterCandidates ชุดเดียวกับปุ่มสร้างเวร
// ============================================================
export function pickDutyMonthReminders({ today, syncedMonths = new Set(),
  workingWeekdays = new Set(), holidays = new Set(), years = [] }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ""))) return [];
  const [year, month, day] = today.split("-").map(Number);
  const monthEnd = toDateStr(new Date(Date.UTC(year, month, 0)));
  const nextStart = toDateStr(new Date(Date.UTC(year, month, 1)));
  const nextEnd = toDateStr(new Date(Date.UTC(year, month + 1, 0)));
  const thaiMonths = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  // รูปแบบสมมติหนึ่งแถวต่อวัน ใช้ตรวจว่ามีวันที่ต้องมีเวรอย่างน้อยหนึ่งวัน
  // ไม่มีข้อมูลคนจริง และผลนี้ไม่ถูกนำไปเขียนฐานข้อมูล
  const pattern = [...workingWeekdays].map(weekday => ({ weekday, duty_type:"reminder", staff_id:null }));
  const hasDutyDays = (from, to) => dutyRosterCandidates({
    from, to, pattern, workingWeekdays, holidays,
    activeDutyCodes:new Set(["reminder"]), breaks:schoolBreakDates(years, from, to)
  }).candidates.length > 0;
  const reminders = [];
  const currentMonth = today.slice(0, 7);
  if (!syncedMonths.has(currentMonth) && hasDutyDays(today, monthEnd)) {
    reminders.push({
      kind:"ค้าง", text:`ยังไม่ได้สร้างตารางเวรเดือน ${thaiMonths[month - 1]} ${year + 543}`,
      href:`personnel/duty.html?month=${currentMonth}`, linkLabel:"ไปสร้างเวร"
    });
  }
  const nextMonth = nextStart.slice(0, 7);
  if (day >= Number(monthEnd.slice(8)) - 6 && !syncedMonths.has(nextMonth) && hasDutyDays(nextStart, nextEnd)) {
    const [nextYear, nextMonthNumber] = nextMonth.split("-").map(Number);
    reminders.push({
      kind:"รอคุณ", text:`ใกล้สิ้นเดือน — ยังไม่ได้สร้างตารางเวรเดือน ${thaiMonths[nextMonthNumber - 1]} ${nextYear + 543}`,
      href:`personnel/duty.html?month=${nextMonth}`, linkLabel:"ไปสร้างเวร"
    });
  }
  return reminders;
}

export async function loadDutyMonthReminders(today) {
  // duty_month_sync ของคนไม่มีสิทธิ์จะคืน [] แม้มีข้อมูลจริง — ต้องตรวจสิทธิ์ก่อน
  if (!await checkDepartment("บุคลากร")) return [];
  const [year, month] = today.split("-").map(Number);
  const currentMonth = today.slice(0, 7);
  const nextMonth = toDateStr(new Date(Date.UTC(year, month, 1))).slice(0, 7);
  const nextEnd = toDateStr(new Date(Date.UTC(year, month + 1, 0)));
  const [syncRes, scheduleRes, holidayRes, yearsRes] = await Promise.all([
    sb.from("duty_month_sync").select("year_month").in("year_month", [currentMonth, nextMonth]),
    sb.from("work_schedule").select("weekday,is_working_day"),
    sb.from("work_holidays").select("holiday_date").gte("holiday_date", today).lte("holiday_date", nextEnd),
    sb.from("academic_years").select("year,start_date,term2_start_date,term1_end_date,term2_end_date")
  ]);
  if (syncRes.error) throw new Error("ตรวจเดือนที่สร้างเวรไม่สำเร็จ: " + syncRes.error.message);
  if (scheduleRes.error) throw new Error("โหลดวันทำงานไม่สำเร็จ: " + scheduleRes.error.message);
  if (holidayRes.error) throw new Error("โหลดวันหยุดไม่สำเร็จ: " + holidayRes.error.message);
  if (yearsRes.error) throw new Error("โหลดปฏิทินปีการศึกษาไม่สำเร็จ: " + yearsRes.error.message);
  return pickDutyMonthReminders({
    today, syncedMonths:new Set((syncRes.data || []).map(row => row.year_month)),
    workingWeekdays:new Set((scheduleRes.data || []).filter(row => row.is_working_day).map(row => Number(row.weekday))),
    holidays:new Set((holidayRes.data || []).map(row => row.holiday_date)), years:yearsRes.data || []
  });
}

// ============================================================
// ออกปฏิบัติหน้าที่นอกสถานที่ / อบรม
// ------------------------------------------------------------
// รายละเอียดงานเป็นของฝ่ายบุคคล ส่วนลิงก์รายงานแยกตารางเพื่อให้ครูแก้ได้
// โดยไม่เปิดสิทธิ์ให้แก้วันที่ ประเภท หรือหัวข้อของงาน
// ============================================================
export async function getStaffFieldDuties({ from = null, to = null, staffId = null } = {}) {
  let query = sb.from("staff_field_duties")
    .select("*")
    .order("start_date", { ascending: false })
    .order("created_at", { ascending: false });
  // ดึงแบบ "คาบเกี่ยวช่วง" เช่นเดียวกับใบลา ห้ามใช้ between
  if (to) query = query.lte("start_date", to);
  if (from) query = query.gte("end_date", from);
  if (staffId) query = query.eq("staff_id", staffId);
  const { data, error } = await query;
  if (error) throw new Error("โหลดรายการออกปฏิบัติหน้าที่ไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function createStaffFieldDuty(fields) {
  const { data, error } = await sb.from("staff_field_duties")
    .insert(fields)
    .select("*")
    .single();
  if (error) throw new Error("บันทึกการออกปฏิบัติหน้าที่ไม่สำเร็จ: " + error.message);
  return data;
}

export async function updateStaffFieldDuty(id, fields) {
  const { data, error } = await sb.from("staff_field_duties")
    .update(fields)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error("แก้ไขการออกปฏิบัติหน้าที่ไม่สำเร็จ: " + error.message);
  return data;
}

export async function deleteStaffFieldDuty(id) {
  const { error } = await sb.from("staff_field_duties").delete().eq("id", id);
  if (error) throw new Error("ลบการออกปฏิบัติหน้าที่ไม่สำเร็จ: " + error.message);
}

export async function getTrainingReports(fieldDutyIds = null) {
  if (Array.isArray(fieldDutyIds) && fieldDutyIds.length === 0) return [];
  let query = sb.from("training_reports")
    .select("field_duty_id,report_url,submitted_at,updated_at")
    .order("updated_at", { ascending: false });
  if (Array.isArray(fieldDutyIds)) query = query.in("field_duty_id", fieldDutyIds);
  const { data, error } = await query;
  if (error) throw new Error("โหลดลิงก์รายงานสรุปไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function createTrainingReport(fieldDutyId, reportUrl) {
  const { data, error } = await sb.from("training_reports")
    .insert({ field_duty_id: fieldDutyId, report_url: reportUrl })
    .select("field_duty_id,report_url,submitted_at,updated_at")
    .single();
  if (error) throw new Error("บันทึกลิงก์รายงานสรุปไม่สำเร็จ");
  return data;
}

export async function updateTrainingReport(fieldDutyId, reportUrl) {
  const { data, error } = await sb.from("training_reports")
    .update({ report_url: reportUrl, updated_at: new Date().toISOString() })
    .eq("field_duty_id", fieldDutyId)
    .select("field_duty_id,report_url,submitted_at,updated_at")
    .single();
  if (error) throw new Error("แก้ไขลิงก์รายงานสรุปไม่สำเร็จ");
  return data;
}

export async function deleteTrainingReport(fieldDutyId) {
  const { error } = await sb.from("training_reports")
    .delete()
    .eq("field_duty_id", fieldDutyId);
  if (error) throw new Error("ลบลิงก์รายงานสรุปไม่สำเร็จ");
}

// ============================================================
// ตรรกะเวลาทำงานของฝ่ายบุคคล — "แก้ที่นี่ที่เดียว"
// ------------------------------------------------------------
// ทุกหน้า (work-summary / my-work / index ของฝ่ายบุคคล) ต้องเรียกฟังก์ชันชุดนี้
// ห้ามคัดลอกตรรกะไปเขียนซ้ำในหน้าใดหน้าหนึ่ง — กันบัคแบบ "แก้ที่หนึ่งลืมอีกที่"
// (บทเรียนเดียวกับตอนย้ายสูตร มส./ร./เกรด มารวมไว้ที่ไฟล์นี้)
//
// ลำดับการตัดสินสถานะของ (คน × วัน) — ยืนยันกับผู้ใช้แล้ว:
//   1. ไม่ใช่วันทำงาน (ตารางงาน) หรือเป็นวันหยุด  → 'holiday'  ไม่นับอะไรเลย
//   2. วันในอนาคต                               → 'pending'  ยังไม่ถึงวันทำงาน
//   3. คนอนุโลม (exempt)                        → 'present'  ถือว่ามาเสมอ
//   4. มีใบลาครอบวันนั้น                         → 'leave'    (เต็มวัน 1.0 / ครึ่งวัน 0.5)
//   4.5 ออกปฏิบัติหน้าที่/อบรม                    → 'offsite'  ทำงานเต็มวันแต่ไม่ได้อยู่โรงเรียน
//   5. มีเวลาเข้า  → เทียบ cutoff → 'present' หรือ 'late'
//   6. วันนี้ที่ยังไม่ถึงเวลาปิดวัน (18:00)        → 'pending'  ยังไม่ครบวัน ห้ามนับว่าขาด
//   7. ไม่มีเวลาเข้าเลยหลังปิดวัน                 → 'absent'
//
//   normalCutoff = staff.allowed_late_time (ถ้ามี)  มิฉะนั้น  ตารางงาน.start_time + late_grace_minutes
//   วันปกติ: cutoff = max(normalCutoff, เวลาในใบขออนุญาตเข้าสายรายวัน)
//   งานที่ affects_attendance และมี start_time:
//             cutoff = เวลาของงานนั้นแบบแทนที่ทั้งหมด (ไม่ผ่อนผัน/ไม่อนุโลม/ไม่ใช้ใบขอ)
// ============================================================

export const WORK_STATUS_LABEL = {
  holiday: "วันหยุด", pending: "ยังไม่ครบวัน", present: "มา",
  late: "สาย", leave: "ลา", offsite: "ปฏิบัติหน้าที่นอกสถานที่", absent: "ขาด"
};

// อ่านค่าตั้งงานบุคคลทั้งหมดเป็น object เดียว
export async function getHrSettings() {
  const { data } = await sb.from("hr_settings").select("key,value");
  const map = {};
  (data || []).forEach(r => { map[r.key] = r.value; });
  return {
    lateGraceMinutes: Number(map.late_grace_minutes ?? 5),
    dayFinalTime: map.day_final_time || "18:00"
  };
}

// ---------- ตัวช่วยเรื่องวันที่ (คิดตามเวลาไทยเสมอ) ----------
const TH_OFFSET_MIN = 7 * 60;
export function bangkokNow() {
  return new Date(Date.now() + TH_OFFSET_MIN * 60_000);
}
export function toDateStr(d) {
  return d.toISOString().slice(0, 10);
}
export function addDaysStr(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return toDateStr(d);
}
// ไล่วันจาก from ถึง to (รวมปลายทั้งสองข้าง)
export function eachDate(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDaysStr(d, 1)) out.push(d);
  return out;
}
// 1=จันทร์ ... 7=อาทิตย์ (ตรงกับ work_schedule.weekday)
export function isoWeekday(dateStr) {
  const wd = new Date(dateStr + "T00:00:00Z").getUTCDay();  // 0=อาทิตย์
  return wd === 0 ? 7 : wd;
}
function timeToMinutes(t) {
  if (!t) return null;
  const [h, m] = String(t).split(":").map(Number);
  return h * 60 + (m || 0);
}

// ---------- โหลดข้อมูลที่ต้องใช้คำนวณทั้งช่วง ----------
export async function loadWorkContext(from, to) {
  const [staffRes, attRes, holRes, schedRes, leaveRes, fieldDutyRes, permitRes, dutyRes, dutyTypeRes, periodRes, settings] = await Promise.all([
    sb.from("staff").select("*").order("full_name"),
    // 🪤 สองตารางนี้ทะลุ 1,000 แถวเมื่อดูสะสมทั้งรอบปี ห้ามกลับไปใช้ .select() ตรง ๆ
    fetchAllRows(() => sb.from("work_attendance").select("*")
      .gte("work_date", from).lte("work_date", to), "id"),
    sb.from("work_holidays").select("*").gte("holiday_date", from).lte("holiday_date", to),
    sb.from("work_schedule").select("*"),
    // ใบลาที่ "คาบเกี่ยว" ช่วงนี้ (เริ่มก่อนช่วงแต่ยังไม่จบ ก็ต้องเอามาด้วย)
    sb.from("staff_leaves").select("*").lte("start_date", to).gte("end_date", from),
    // งานนอกสถานที่ที่ "คาบเกี่ยว" ช่วงนี้ — ห้ามใช้ between เพราะรายการข้ามเดือนจะหาย
    sb.from("staff_field_duties").select("*").lte("start_date", to).gte("end_date", from),
    sb.from("late_permissions").select("*").gte("permit_date", from).lte("permit_date", to),
    fetchAllRows(() => sb.from("duty_roster").select("*")
      .gte("duty_date", from).lte("duty_date", to),
      ["duty_date", "duty_type", "staff_id"]),
    sb.from("duty_types").select("*").order("sort_order").order("code"),
    sb.from("work_time_periods").select("*").lte("start_date", to).gte("end_date", from),
    getHrSettings()
  ]);

  const attendance = new Map();
  const failed = [
    [staffRes, "โหลดทะเบียนบุคลากร"],
    [attRes, "โหลดเวลาเข้าออก"],
    [holRes, "โหลดวันหยุด"],
    [schedRes, "โหลดตารางวันทำงาน"],
    [leaveRes, "โหลดข้อมูลลา"],
    [fieldDutyRes, "โหลดข้อมูลออกปฏิบัติหน้าที่"],
    [permitRes, "โหลดใบขอเข้าสาย"],
    [dutyRes, "โหลดตารางเวร"],
    [dutyTypeRes, "โหลดรายการงานเวร"],
    [periodRes, "โหลดช่วงเวลาทำงานพิเศษ"]
  ].find(([result]) => result.error);
  if (failed) throw new Error(`${failed[1]}ไม่สำเร็จ: ${failed[0].error.message}`);

  (attRes.data || []).forEach(r => attendance.set(r.staff_id + "|" + r.work_date, r));

  const schedule = new Map();
  (schedRes.data || []).forEach(r => schedule.set(r.weekday, r));

  const dutyTypes = dutyTypeRes.data || [];
  const dutyTypeByCode = new Map(dutyTypes.map(row => [row.code, row]));
  const attendanceDutyByKey = new Map();
  const dutySubstituteOnlyByKey = new Map();
  for (const row of (dutyRes.data || [])) {
    const type = dutyTypeByCode.get(row.duty_type);
    if (!type?.affects_attendance || !type.start_time) continue;
    const key = row.staff_id + "|" + row.duty_date;
    attendanceDutyByKey.set(key, {
      ...row,
      start_time: type.start_time
    });
    dutySubstituteOnlyByKey.set(key,
      (dutySubstituteOnlyByKey.get(key) ?? true) && isCoverageDutyRow(row));
  }
  const dutySubstituteOnlyKeys = new Set(
    [...dutySubstituteOnlyByKey].filter(([, substituteOnly]) => substituteOnly).map(([key]) => key)
  );

  return {
    staff: staffRes.data || [],
    attendance,
    holidays: new Set((holRes.data || []).map(r => r.holiday_date)),
    schedule,
    leaves: leaveRes.data || [],
    fieldDuties: fieldDutyRes.data || [],
    latePermissions: permitRes.data || [],
    dutyRoster: dutyRes.data || [],
    dutyTypes,
    dutyTypeByCode,
    attendanceDutyByKey,
    dutyByKey: new Set(attendanceDutyByKey.keys()),
    dutySubstituteOnlyKeys,
    timePeriods: periodRes.data || [],
    settings
  };
}

// ---------- ตัดสินสถานะของคนหนึ่งในวันหนึ่ง ----------
export function computeDayStatus(staff, dateStr, ctx) {
  const sched = ctx.schedule.get(isoWeekday(dateStr));
  const dutyKey = staff.id + "|" + dateStr;
  const attendanceDuty = ctx.attendanceDutyByKey instanceof Map
    ? ctx.attendanceDutyByKey.get(dutyKey)
    : null;
  const onDuty = !!attendanceDuty;
  const dutyStartTime = attendanceDuty?.start_time || null;

  // 1) ไม่ใช่วันทำงาน หรือเป็นวันหยุดที่โรงเรียนประกาศ
  if (!sched || !sched.is_working_day || ctx.holidays.has(dateStr)) {
    return { status: "holiday", weight: 0, onDuty };
  }

  // 2) วันในอนาคตยังสรุปไม่ได้
  const now = bangkokNow();
  const today = toDateStr(now);
  if (dateStr > today) return { status: "pending", weight: 0, onDuty };

  // 3) คนที่ได้รับการอนุโลม ไม่ต้องลงเวลา ถือว่ามาทุกวันทำงาน
  if (staff.exempt) return { status: "present", weight: 1, exempt: true, onDuty };

  // 4) ใบลา — ครึ่งวันนับ 0.5 (โครงสร้างบังคับให้ครึ่งวันเป็นวันเดียวอยู่แล้ว)
  const leave = ctx.leaves.find(l =>
    l.staff_id === staff.id && l.start_date <= dateStr && dateStr <= l.end_date);
  if (leave) {
    return {
      status: "leave", weight: leave.day_portion === "full" ? 1 : 0.5,
      leaveType: leave.leave_type, portion: leave.day_portion, reason: leave.reason, onDuty
    };
  }

  // 4.5) ออกปฏิบัติหน้าที่/อบรม — เป็นการทำงานเต็มวัน ไม่ใช่ลา และไม่ต้องมีเวลาเข้า
  const fieldDuty = (ctx.fieldDuties || []).find(row =>
    row.staff_id === staff.id && row.start_date <= dateStr && dateStr <= row.end_date);
  if (fieldDuty) {
    return {
      status: "offsite", weight: 1,
      kind: fieldDuty.kind, title: fieldDuty.title, onDuty
    };
  }

  // 5) มีเวลาเข้า → เทียบกับเวลาที่อนุญาต (วันนี้แสดงผลที่รู้แล้วได้ทันที ไม่ต้องรอปิดวัน)
  const rec = ctx.attendance.get(staff.id + "|" + dateStr);
  if (rec && rec.first_in_local) {
    const permit = (ctx.latePermissions || []).find(p =>
      p.staff_id === staff.id && p.permit_date === dateStr);
    const permitUntil = permit ? timeToMinutes(permit.until_time) : null;
    const cutoff = staffArrivalCutoff(staff, dateStr, ctx);
    const arrived = timeToMinutes(rec.first_in_local);
    const isLate = arrived > cutoff;
    return {
      status: isLate ? "late" : "present", weight: 1,
      firstIn: rec.first_in_local, autoOut: rec.auto_out,
      lateMinutes: isLate ? arrived - cutoff : 0,
      latePermissionUsed: onDuty
        ? false
        : !isLate && permitUntil !== null && arrived > normalArrivalCutoff(staff, sched, ctx, dateStr),
      onDuty,
      dutyStartTime: onDuty ? dutyStartTime : null
    };
  }

  // 6) วันนี้ยังไม่ปิดวันและยังไม่มีเวลาเข้า — รอก่อน ห้ามตัดสินว่าขาด
  if (dateStr === today) {
    const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
    if (nowMin < timeToMinutes(ctx.settings.dayFinalTime)) {
      return { status: "pending", weight: 0, onDuty };
    }
  }

  // 7) ไม่มีร่องรอยการลงเวลาเลยหลังปิดวัน
  return { status: "absent", weight: 1, onDuty };
}

export function timePeriodFor(dateStr, periods) {
  return (periods || []).filter(row => row.start_date <= dateStr && dateStr <= row.end_date)
    .sort((a, b) => b.start_date.localeCompare(a.start_date))[0] || null;
}

function normalArrivalCutoff(staff, sched, ctx, dateStr) {
  const period = timePeriodFor(dateStr, ctx.timePeriods || []);
  const grace = period && period.grace_minutes != null
    ? period.grace_minutes : ctx.settings.lateGraceMinutes;
  const normal = timeToMinutes(period ? period.start_time : sched.start_time) + grace;
  if (staff.allowed_late_time) {
    const allowed = timeToMinutes(staff.allowed_late_time);
    return period ? Math.max(allowed, normal) : allowed;
  }
  return normal;
}

// ใช้เกณฑ์เดียวกับ computeDayStatus ทั้งตอนตัดสินสายและตอนแจ้งเตือนคนยังไม่ลงเวลา
export function staffArrivalCutoff(staff, dateStr, ctx) {
  const sched = ctx.schedule.get(isoWeekday(dateStr));
  if (!sched || !sched.is_working_day) return null;
  const duty = ctx.attendanceDutyByKey instanceof Map
    ? ctx.attendanceDutyByKey.get(staff.id + "|" + dateStr)
    : null;
  // วันเวรแทนที่ cutoff ทุกชนิด รวมใบขอเข้าสายและเวลาอนุโลมรายคน
  if (duty) return timeToMinutes(duty.start_time);
  const normal = normalArrivalCutoff(staff, sched, ctx, dateStr);
  const permit = (ctx.latePermissions || []).find(p =>
    p.staff_id === staff.id && p.permit_date === dateStr);
  const permitUntil = permit ? timeToMinutes(permit.until_time) : null;
  return permitUntil === null ? normal : Math.max(normal, permitUntil);
}

// ---------- สรุปของคนหนึ่งตลอดช่วง ----------
export function summarizeStaff(staff, from, to, ctx) {
  const days = eachDate(from, to);
  const sum = {
    staff, workDays: 0, present: 0, late: 0, lateMinutes: 0, absent: 0,
    leaveDays: 0, leaveByType: {}, offsiteDays: 0, pendingDays: 0,
    dutyDays: 0, dutySubstituteDays: 0, dutyLate: 0, dutyAbsent: 0, dutyExcused: 0,
    permitRequested: (ctx.latePermissions || []).filter(p =>
      p.staff_id === staff.id && from <= p.permit_date && p.permit_date <= to).length,
    permitUsed: 0, rows: []
  };
  for (const d of days) {
    const r = computeDayStatus(staff, d, ctx);
    sum.rows.push({ date: d, ...r });
    if (r.latePermissionUsed) sum.permitUsed++;
    // วันหยุดไม่นับเป็นวันเวร แม้แถวเวรจะยังค้างอยู่ (เช่นประกาศหยุดหลังสร้างเวรไปแล้ว)
    // ไม่งั้น "วันเวร N" จะบวกวันที่ไม่มีใครต้องมารับนักเรียนจริง
    if (r.onDuty && r.status !== "holiday") {
      sum.dutyDays++;
      if (ctx.dutySubstituteOnlyKeys?.has(staff.id + "|" + d)) sum.dutySubstituteDays++;
      if (r.status === "late") sum.dutyLate++;
      // ⭐ แยก 2 ตัวโดยตั้งใจ (มติ 2026-08-26) — "ขาดเวร" คือไม่มาโดยไม่มีใบ
      //   ส่วน "ติดภารกิจ" คือลา/ไปราชการ ซึ่งโรงเรียนอนุมัติเอง ไม่ใช่ความผิดของครู
      //   ⛔ ห้ามรวมกลับเป็นตัวเดียว และห้ามหักออกเมื่อมีคนแทน —
      //      แถวเวรของคนเดิมยังอยู่ตามเจตนาของ coverage.html
      if (r.status === "absent") sum.dutyAbsent++;
      else if (r.status === "leave" || r.status === "offsite") sum.dutyExcused++;
    }
    if (r.status === "holiday") continue;
    if (r.status === "pending") { sum.pendingDays++; continue; }

    sum.workDays++;
    if (r.status === "present") sum.present++;
    else if (r.status === "late") {
      sum.late++;
      sum.lateMinutes += Number(r.lateMinutes) || 0;
      sum.present++;   // สายก็ถือว่ามาทำงาน
    }
    else if (r.status === "absent") sum.absent++;
    else if (r.status === "offsite") sum.offsiteDays += r.weight;
    else if (r.status === "leave") {
      sum.leaveDays += r.weight;
      sum.leaveByType[r.leaveType] = (sum.leaveByType[r.leaveType] || 0) + r.weight;
      // ลาครึ่งวัน = มาอีกครึ่งวัน จึงนับเป็นมาด้วยครึ่งหนึ่ง
      if (r.weight === 0.5) sum.present += 0.5;
    }
  }
  return sum;
}

// ---------- วันลาที่ตัดโควตา ----------
// นับ "วันที่ลาจริง" ไม่ใช่ "จำนวนใบ" — ใบซ้ำหรือใบซ้อนวันกันจึงไม่ถูกนับซ้ำ
// 🪤 จงใจไม่ใช้ computeDayStatus()/summarizeStaff() เพราะตัวนั้นตอบ "pending" ให้วันในอนาคต
//    ก่อนจะดูใบลา ใบที่ลงล่วงหน้าจึงหายไปจากยอด
//    มติผู้ใช้ 2026-08-13: สิทธิ์ที่ผูกไปแล้วต้องตัดโควตาทันที
//    เหตุผลเต็ม: personnel/PLAN.md หัวข้อ "⭐ นิยาม วันลาที่ตัดโควตา"
export async function loadLeaveContext(from, to, staffId = null) {
  const query = () => sb.from("staff_leaves").select("id,staff_id,leave_type,day_portion,start_date,end_date")
    .lte("start_date", to).gte("end_date", from);
  const [leaveRes, calendar] = await Promise.all([
    staffId ? fetchAllRows(() => query().eq("staff_id", staffId)) : query(),
    loadLeaveWorkCalendar(from, to)
  ]);
  if (leaveRes.error) throw new Error("โหลดใบลาไม่สำเร็จ: " + leaveRes.error.message);
  return { ...calendar, leaves: leaveRes.data || [] };
}

async function loadLeaveWorkCalendar(from, to) {
  const [holRes, schedRes] = await Promise.all([
    sb.from("work_holidays").select("holiday_date").gte("holiday_date", from).lte("holiday_date", to),
    sb.from("work_schedule").select("weekday,is_working_day")
  ]);
  if (holRes.error)   throw new Error("โหลดวันหยุดไม่สำเร็จ: " + holRes.error.message);
  if (schedRes.error) throw new Error("โหลดตารางงานไม่สำเร็จ: " + schedRes.error.message);
  const schedule = new Map();
  (schedRes.data || []).forEach(r => schedule.set(r.weekday, r));
  return {
    holidays: new Set((holRes.data || []).map(r => r.holiday_date)),
    schedule
  };
}

// → { 'ลากิจ': 3.5, 'ลาป่วย': 1, ... }
export function countLeaveDaysByType(staffId, from, to, ctx) {
  const out = {};
  for (const d of eachDate(from, to)) {
    const sched = ctx.schedule.get(isoWeekday(d));
    if (!sched || !sched.is_working_day || ctx.holidays.has(d)) continue;

    // ใบของวันเดียวกัน ยุบด้วยคู่ (ประเภท|ช่วงวัน) — ใบซ้ำเป๊ะ ๆ จึงเหลือใบเดียว
    const seen = new Map();
    for (const l of ctx.leaves) {
      if (l.staff_id !== staffId || l.start_date > d || d > l.end_date) continue;
      seen.set(l.leave_type + "|" + l.day_portion, l);
    }
    if (!seen.size) continue;

    const rows = [...seen.values()];
    const full = rows.find(l => l.day_portion === "full");
    if (full) {
      out[full.leave_type] = (out[full.leave_type] || 0) + 1;
      continue;
    }
    // ครึ่งวันหลายใบ (คนละประเภทได้) นับ 0.5 ต่อใบ แต่รวมทั้งวันต้องไม่เกิน 1 วัน
    let budget = 1;
    for (const l of rows) {
      const w = Math.min(0.5, budget);
      if (w <= 0) break;
      out[l.leave_type] = (out[l.leave_type] || 0) + w;
      budget -= w;
    }
  }
  return out;
}

// สรุปทุกคน (ใช้ที่หน้าสรุปเวลาทำงานของผู้บริหาร)
export function summarizeAll(from, to, ctx, { activeOnly = true } = {}) {
  return ctx.staff
    .filter(s => !activeOnly || s.is_active)
    .map(s => summarizeStaff(s, from, to, ctx));
}

// สรุปจำนวนงานที่บุคลากรถูกจัดให้ไปแทนในช่วงที่เลือก
// แถววิชาหลายคนในวันเดียวกันนับคนละงาน ส่วนแถวแลกคาบไม่ใช่งานสอนแทน
export async function loadCoverageStats(from, to) {
  const { data, error } = await sb.from("coverage_assignments")
    .select("substitute_staff_id,kind,cover_date,arrangement")
    .eq("arrangement", "สอนแทน")
    .gte("cover_date", from)
    .lte("cover_date", to);
  if (error) throw new Error("โหลดข้อมูลงานแทนไม่สำเร็จ: " + error.message);

  const stats = new Map();
  for (const row of data || []) {
    if (!stats.has(row.substitute_staff_id)) {
      stats.set(row.substitute_staff_id, { "วิชา": 0, "ครูประจำชั้น": 0, "เวร": 0, total: 0 });
    }
    const sum = stats.get(row.substitute_staff_id);
    if (Object.prototype.hasOwnProperty.call(sum, row.kind)) sum[row.kind]++;
    sum.total++;
  }
  return stats;
}

// ---------- ปีการศึกษา ----------
// รอบปี = [วันเริ่มปีนี้, วันเริ่มปีถัดไป) → เดือนเมษายนตกอยู่ในปีก่อนหน้าอัตโนมัติ
// ทำให้ทุกวันในปฏิทินมีปีการศึกษาสังกัดเสมอ ไม่มีวันไหนตกหล่น
// ⚠️ ฝ่ายบุคคลใช้รอบของตัวเอง ดู getWorkYears() ด้านล่าง
export async function getAcademicYears() {
  const { data } = await sb.from("academic_years").select("*").order("year");
  return data || [];
}

// รอบปีทำงานของฝ่ายบุคคล — ครูเริ่มทำงานก่อนนักเรียนเปิดเรียนเพื่อเตรียมการ
// คืน "รูปแบบเดียวกับ getAcademicYears()" แต่สลับ start_date เป็นวันเริ่มรอบปีของครู
// → academicYearRange() / academicYearOf() ตัวเดิมใช้ต่อได้ทั้งดุ้น ไม่ต้องเขียนสูตรรอบปีซ้ำ
//   (จงใจไม่ทำ hrYearRange() ขึ้นมาใหม่ เพราะสูตรจะกลายเป็น 2 ชุดที่ต้องแก้คู่กัน)
// ปีที่ยังไม่ได้ตั้งวันเริ่มของฝ่ายบุคคล → ใช้วันเปิดเทอมเดิม ระบบเก่าจึงไม่พัง
export async function getWorkYears() {
  const [yearsRes, hrRes] = await Promise.all([
    sb.from("academic_years").select("*").order("year"),
    sb.from("hr_years").select("year,staff_start_date")
  ]);
  if (yearsRes.error) throw new Error("โหลดรายการปีไม่สำเร็จ: " + yearsRes.error.message);
  if (hrRes.error) throw new Error("โหลดวันเริ่มรอบปีทำงานไม่สำเร็จ: " + hrRes.error.message);

  const override = new Map((hrRes.data || []).map(r => [String(r.year), r.staff_start_date]));
  return (yearsRes.data || []).map(y => ({
    ...y,
    start_date: override.get(String(y.year)) || y.start_date,
    academic_start_date: y.start_date,
    hr_start_date: override.get(String(y.year)) || null
  }));
}

// บันทึกวันเริ่มรอบปีทำงานของฝ่ายบุคคล (หน้า personnel/hr-settings.html)
export async function saveHrYearStart(year, startDate) {
  const y = String(year == null ? "" : year).trim();
  const d = String(startDate == null ? "" : startDate).trim();
  if (!/^\d{4}$/.test(y)) throw new Error("ปีต้องเป็นตัวเลข 4 หลัก");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("กรุณาเลือกวันเริ่มรอบปีทำงาน");

  const { data, error } = await sb.from("hr_years")
    .upsert({ year: y, staff_start_date: d }, { onConflict: "year" })
    .select("year,staff_start_date")
    .single();
  if (error) throw new Error("บันทึกวันเริ่มรอบปีทำงานไม่สำเร็จ: " + error.message);
  return data;
}

// ล้างค่าที่ตั้งไว้ กลับไปใช้วันเปิดเทอมเดิม (ลบได้เฉพาะ admin ตาม RLS)
export async function clearHrYearStart(year) {
  const { error } = await sb.from("hr_years").delete().eq("year", String(year).trim());
  if (error) throw new Error("ล้างค่าไม่สำเร็จ: " + error.message);
}

// รายการปีสำหรับจุดที่สร้าง/แก้ข้อมูล = ปีที่ลงทะเบียนไว้ + ปีเก่าที่มีอยู่จริงในข้อมูล
// คืนค่าเรียงจากใหม่ไปเก่า และติด registered=false เพื่อให้หน้าจอเตือนโดยไม่ทำค่าปีเดิมหาย
export async function listSelectableYears(extraYears = []) {
  const { data, error } = await sb.from("academic_years")
    .select("year,start_date,term2_start_date,term1_end_date,term2_end_date").order("year");
  if (error) throw new Error("โหลดรายการปีการศึกษาไม่สำเร็จ: " + error.message);

  const byYear = new Map();
  for (const row of (data || [])) {
    if (!row.year) continue;
    byYear.set(String(row.year), {
      year: String(row.year),
      start_date: row.start_date || null,
      term2_start_date: row.term2_start_date || null,
      term1_end_date: row.term1_end_date || null,
      term2_end_date: row.term2_end_date || null,
      registered: true
    });
  }
  for (const item of (extraYears || [])) {
    const year = String(typeof item === "string" ? item : (item && item.year) || "").trim();
    if (!year || byYear.has(year)) continue;
    byYear.set(year, { year, start_date: null, term2_start_date: null,
      term1_end_date: null, term2_end_date: null, registered: false });
  }
  return [...byYear.values()].sort((a, b) =>
    b.year.localeCompare(a.year, "th", { numeric: true })
  );
}

// เพิ่ม/แก้ปีการศึกษาจากจุดสร้างข้อมูล — วันเริ่มปีต้องมาจากปฏิทินโรงเรียนจริงเสมอ
export async function saveAcademicYear(year, startDate, term2StartDate, term1EndDate, term2EndDate) {
  const normalizedYear = String(year == null ? "" : year).trim();
  const normalizedStartDate = String(startDate == null ? "" : startDate).trim();
  if (!/^\d{4}$/.test(normalizedYear)) {
    throw new Error("ปีการศึกษาต้องเป็นตัวเลข 4 หลัก เช่น 2570");
  }
  if (!normalizedStartDate) throw new Error("กรุณาเลือกวันเริ่มปี");

  const payload = { year: normalizedYear, start_date: normalizedStartDate };
  // undefined = ตัวเรียกเก่ายังไม่รู้จักช่องนี้ จึงห้ามเขียนทับค่าที่มีอยู่
  // ส่วนค่าว่าง = ผู้ใช้ตั้งใจล้างวันเปิดภาคเรียนที่ 2
  if (term2StartDate !== undefined) {
    payload.term2_start_date = String(term2StartDate == null ? "" : term2StartDate).trim() || null;
  }
  if (term1EndDate !== undefined) {
    payload.term1_end_date = String(term1EndDate == null ? "" : term1EndDate).trim() || null;
  }
  if (term2EndDate !== undefined) {
    payload.term2_end_date = String(term2EndDate == null ? "" : term2EndDate).trim() || null;
  }
  const { data, error } = await sb.from("academic_years")
    .upsert(payload, { onConflict: "year" })
    .select("year,start_date,term2_start_date,term1_end_date,term2_end_date")
    .single();
  if (error) throw new Error("บันทึกปีการศึกษาไม่สำเร็จ: " + error.message);
  return data;
}
export function academicYearRange(year, years) {
  const list = [...years].sort((a, b) => a.year.localeCompare(b.year));
  const idx = list.findIndex(y => y.year === year);
  if (idx < 0) return null;
  const start = list[idx].start_date;
  const next = list[idx + 1];
  // ไม่มีปีถัดไปในระบบ → ใช้ 1 ปีถัดจากวันเริ่ม ลบ 1 วัน
  const end = next ? addDaysStr(next.start_date, -1) : (() => {
    const d = new Date(start + "T00:00:00Z");
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return addDaysStr(toDateStr(d), -1);
  })();
  return { start, end };
}

// กลางปี/ปลายปีใช้ขอบเขตวันเดียวกับภาค 1/2 และตัดปลายช่วงที่วันนี้
export function attendancePeriodRange(period, yearRow, years, today) {
  if (period !== "ทั้งปี" && !yearRow.term2_start_date) return { error: "no-term2" };
  const yearRange = academicYearRange(yearRow.year, years);
  const start = period === "ภาค2" ? yearRow.term2_start_date : yearRange.start;
  const end = period === "ภาค1"
    ? (yearRow.term1_end_date || addDaysStr(yearRow.term2_start_date, -1))
    : period === "ภาค2" ? (yearRow.term2_end_date || yearRange.end) : yearRange.end;
  const endClipped = end > today;
  return { start, end: endClipped ? today : end, endClipped };
}

// ปีการศึกษาที่วันที่นี้สังกัดอยู่
export function academicYearOf(dateStr, years) {
  const list = [...years].sort((a, b) => b.start_date.localeCompare(a.start_date));
  const found = list.find(y => y.start_date <= dateStr);
  return found ? found.year : null;
}

// ช่วงปิดภาคของนักเรียนเท่านั้น — ค่าไม่ครบให้ถือว่าไม่ปิดภาค ไม่อนุมานจากปฏิทินครู
export function isSchoolBreak(dateStr, years) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || "")) || !Array.isArray(years)) return false;
  const year = academicYearOf(dateStr, years);
  const row = years.find(item => String(item.year) === String(year));
  if (!row?.start_date) return false;
  const range = academicYearRange(row.year, years);
  if (!range || dateStr < range.start || dateStr > range.end) return false;
  return !!((row.term1_end_date && row.term2_start_date &&
    row.term1_end_date < dateStr && dateStr < row.term2_start_date) ||
    (row.term2_end_date && dateStr > row.term2_end_date));
}

export function schoolBreakDates(years, from, to) {
  const dates = new Set();
  if (!from || !to || from > to) return dates;
  for (let date = from; date <= to; date = addDaysStr(date, 1)) {
    if (isSchoolBreak(date, years)) dates.add(date);
  }
  return dates;
}

// ภาคเรียนที่ระบบเสนอเป็นค่าตั้งต้นให้ผู้ใช้ — ถ้ายังไม่ได้ตั้งวันเปิดภาค 2 ให้ตอบไม่ได้แทนการเดา
export function academicTermOf(dateStr, years) {
  const year = academicYearOf(dateStr, years);
  if (!year) return null;
  const row = years.find(item => String(item.year) === String(year));
  if (!row?.term2_start_date) return null;
  return dateStr >= row.term2_start_date ? "2" : "1";
}

// วิชาที่หน้าจัดคนแทนควรแสดง — รายการเดิมที่บันทึกแล้วต้องมองเห็นและแก้ได้เสมอ
export function pickCoverageSubjects({ subjects, assignedSubjectIds, term }) {
  return (subjects || []).filter(subject =>
    assignedSubjectIds.has(subject.id) ||
    (subject.subject_type !== "บูรณาการ" &&
      (term === null || subject.term == null || subject.term === "" ||
        String(subject.term) === String(term)))
  );
}

const COVERAGE_SUBJECT_COLUMNS = "id,name,code,year,term,grade_level,owner_id,subject_type";

// โควตาวันลาของปีการศึกษาหนึ่ง → { 'ลากิจ': 7, ... }
export async function getLeaveQuotas(year) {
  const { data } = await sb.from("leave_quotas").select("*").eq("year", year);
  const map = {};
  (data || []).forEach(r => { map[r.leave_type] = Number(r.days); });
  return map;
}
export async function getLeaveTypes(includeInactive = false) {
  let query = sb.from("leave_types").select("*").order("sort_order").order("code");
  if (!includeInactive) query = query.eq("active", true);
  const { data } = await query;
  return data || [];
}

// ---------- ใบลาออนไลน์ ----------
export const LEAVE_PORTIONS = { full: "เต็มวัน", morning: "ครึ่งเช้า", afternoon: "ครึ่งบ่าย" };
export const LEAVE_OPEN_STATUSES = ["รอคนแทน", "รอหัวหน้า", "รอ ผอ.", "ส่งกลับแก้"];
export const LEAVE_NOTICE_KINDS = [
  "leave_wait_head", "leave_wait_director", "leave_returned", "leave_decided",
  "leave_sub_request", "leave_sub_declined", "leave_sub_final",
  "leave_sub_ready", "leave_sub_waiting", "leave_sub_stuck"
];
export const LEAVE_HEAD_SKIPPED = "ผู้ลาเป็นหัวหน้าฝ่ายบุคคล · เสนอ ผอ. โดยตรง";

export function groupLeaveDuties(items) {
  const ordered = [...items].sort((a, b) => a.duty_date.localeCompare(b.duty_date)
    || (a.start_time || "").localeCompare(b.start_time || "") || a.title.localeCompare(b.title, "th"));
  const days = new Map();
  for (const item of ordered) {
    if (!days.has(item.duty_date)) days.set(item.duty_date, []);
    days.get(item.duty_date).push(item);
  }
  return [...days].map(([date, items]) => ({ date, items }));
}

export function defaultLeaveChecks(people, check) {
  const { total, subjects } = check;
  const result = Object.fromEntries(people.map(({ staff_id }) => [
    staff_id, Object.fromEntries(subjects.map(({ subject_id }) => [subject_id, 0]))
  ]));
  if (!people.length || subjects.some(subject => subject.periods == null)) return result;
  const unitsPerPeriod = Number.isInteger(Number(total)) && total >= people.length ? 1 : 2;
  const units = Math.round(total * unitsPerPeriod);
  const slots = people.reduce((sum, person) => sum + person.slots, 0);
  const quotas = people.map((person, index) => {
    const share = units * person.slots;
    return { index, units: Math.floor(share / slots), remainder: share % slots };
  });
  const byRemainder = [...quotas].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const left = units - quotas.reduce((sum, quota) => sum + quota.units, 0);
  for (const quota of byRemainder.slice(0, left)) quota.units++;
  for (const quota of quotas.filter(quota => quota.units === 0)) {
    const donor = quotas.reduce((largest, next) => next.units > largest.units ? next : largest);
    if (donor.units <= 1) break;
    donor.units--;
    quota.units++;
  }
  const remaining = subjects.map(subject => Number(subject.periods));
  for (const [index, person] of people.entries()) {
    let periods = quotas[index].units / unitsPerPeriod;
    for (const [subjectIndex, { subject_id }] of subjects.entries()) {
      const n = Math.min(periods, remaining[subjectIndex]);
      result[person.staff_id][subject_id] = n;
      periods -= n;
      remaining[subjectIndex] -= n;
    }
  }
  return result;
}

export function leaveCheckText(checkPeriods, dutyName) {
  if (checkPeriods == null) return "";
  if (!checkPeriods.length) return "ช่วงนี้ไม่ต้องเช็คชื่อ";
  return "เช็คชื่อ " + checkPeriods.map(({ name, periods }) =>
    (checkPeriods.length === 1 && (dutyName == null || dutyName === name) ? "" : name + " ") +
    Number(periods) + " คาบ").join(" · ");
}

export function mergeLeaveDutyParts(items) {
  const fields = ["substitute_staff_id", "sub_status", "responded_at", "decline_note", "worksheet_note", "worksheet_path", "coverage_skipped"];
  const mergeChecks = (first, second) => {
    const bySubject = new Map();
    for (const row of [...(first || []), ...(second || [])]) {
      const previous = bySubject.get(row.subject_id);
      bySubject.set(row.subject_id, { ...row, periods: (previous?.periods || 0) + Number(row.periods) });
    }
    return [...bySubject.values()];
  };
  return groupLeaveDuties(items).flatMap(({ items: day }) => {
    const lastByBlock = new Map();
    const merged = [];
    for (const item of day) {
      // กล่องคนแทนไม่มี item_key และส่งมาเฉพาะงานของคนแทนในใบเดียว
      const block = item.item_key ? /^(slot:[^:]+):\d+$/.exec(item.item_key) : null;
      if (item.kind !== "คาบสอน" || (item.item_key && !block)) {
        merged.push({ ...item });
        continue;
      }
      const key = JSON.stringify([item.request_id, block ? [block[1]] : [item.title, item.rooms]]);
      const previous = lastByBlock.get(key);
      if (item.start_time && previous?.end_time === item.start_time
          && fields.every(field => previous[field] === item[field])) {
        previous.end_time = item.end_time;
        previous.periods = Number(previous.periods) + Number(item.periods);
        if (previous.check_periods != null || item.check_periods != null) {
          previous.check_periods = mergeChecks(previous.check_periods, item.check_periods);
        }
      } else {
        const copy = { ...item };
        merged.push(copy);
        lastByBlock.set(key, copy);
      }
    }
    return merged;
  });
}

export function leaveDutyTime(item) {
  const start = item.start_time?.slice(0, 5), end = item.end_time?.slice(0, 5);
  return start ? (end ? `${start}–${end}` : start) : "ไม่ระบุเวลา";
}

export function leaveDutyLabel(item) {
  return [
    item.kind, item.title, item.rooms !== item.title ? item.rooms : null, leaveDutyTime(item),
    item.kind === "คาบสอน" && item.check_periods == null && item.periods != null ? `${Number(item.periods)} คาบ` : null
  ].filter(Boolean).join(" · ");
}

export function leaveNoTimetableMessage(dates) {
  return dates?.length
    ? `วันที่ ${dates.map(thaiShortDateText).join(", ")} ไม่มีตารางสอนในระบบ ระบบไล่คาบสอนไม่ได้ กรุณาแจ้งฝ่ายบุคคลเรื่องคาบสอนวันนั้น`
    : "";
}

export function substituteOptionsFor(item, { staff, staffId, availability = [], timetable = new Map() }) {
  // ประจำชั้นเป็นภาระเช้า ส่วนเวรที่ไม่ระบุเวลาให้เตือนทั้งวัน
  const start = item.start_time?.slice(0, 5) || "00:00";
  const end = item.end_time?.slice(0, 5) || (item.kind === "ครูประจำชั้น" ? "12:00" : "24:00");
  const warnings = new Map();
  for (const entry of availability) {
    if (entry.state === "ไม่อยู่") {
      if (entry.day_portion === "morning" && start >= "12:00") continue;
      if (entry.day_portion === "afternoon" && end <= "12:00") continue;
      warnings.set(entry.staff_id, { rank:3, reason:"ไม่อยู่วันนั้น" });
    } else if (entry.state === "รับแทนแล้ว" && warnings.get(entry.staff_id)?.rank !== 3
      && (!entry.start_time || entry.start_time.slice(0, 5) < end)
      && (!entry.end_time || entry.end_time.slice(0, 5) > start)) {
      warnings.set(entry.staff_id, { rank:2, reason:"รับแทนแล้ว" });
    }
  }
  return staff.filter(person => person.has_login && person.id !== staffId).map(person => {
    const teaching = timetable.get(person.id);
    const { rank, reason } = warnings.get(person.id)
      ?? (teaching ? { rank:1, reason:`ติด${teaching}` } : { rank:0, reason:"" });
    return { ...person, rank, reason, label:reason ? `${person.full_name} — ${reason}` : person.full_name };
  }).sort((a, b) => a.rank - b.rank || a.full_name.localeCompare(b.full_name, "th"));
}

export function summarizeSubstitutes(duties) {
  const people = new Map();
  for (const item of groupLeaveDuties(duties).flatMap(day => day.items)) {
    const staff_id = item.substitute_staff_id;
    if (!people.has(staff_id)) people.set(staff_id, { staff_id, items:[], accepted:0, pending:0, declined:0, note:"" });
    const person = people.get(staff_id);
    person.items.push(item);
    if (item.sub_status === "รับ") person.accepted++;
    if (item.sub_status === "รอตอบ") person.pending++;
    if (item.sub_status === "ไม่สะดวก") {
      person.declined++;
      if (item.decline_note) person.note = item.decline_note;
    }
  }
  return [...people.values()];
}

function leaveAnswerDeadline(startDate, today) {
  const deadline = addDaysStr(startDate, -1);
  return { deadline, tonight: today === deadline, overdue: today > deadline };
}

export function leaveAnswerBy(startDate, today) {
  const { deadline, tonight, overdue } = leaveAnswerDeadline(startDate, today);
  const text = overdue ? "เลยกำหนดตอบแล้ว · ยังกดได้" : tonight
    ? "ตอบภายในคืนนี้ก่อนเที่ยงคืน" : `ตอบภายใน ${thaiShortDateText(deadline)} ก่อนเที่ยงคืน`;
  return { text, overdue };
}

export function leaveWaitingText(people, headSkipped, nameOf, startDate, today) {
  const heading = headSkipped ? "ยังไม่ถึง ผอ." : "ยังไม่ถึงหัวหน้าฝ่ายบุคคล";
  const pending = people.filter(person => person.pending);
  const declined = people.filter(person => person.declined);
  const reasons = [];
  if (declined.length) {
    const who = declined.length === 1 ? `${nameOf(declined[0].staff_id)} ไม่สะดวก` : `ไม่สะดวก ${declined.length} คน`;
    reasons.push(`${who} กดเปลี่ยนคนแทนด้านล่าง`);
  }
  if (pending.length) {
    const waiting = pending.length <= 2 ? `รอ ${pending.map(person => nameOf(person.staff_id)).join(" และ ")} กดรับ`
      : `รอคนแทน ${pending.length} คนกดรับ`;
    const { deadline, tonight, overdue } = leaveAnswerDeadline(startDate, today);
    const timing = overdue ? "· เลยกำหนดตอบแล้ว เลือกเปลี่ยนคนแทนหรือติดต่อฝ่ายบุคคลได้" : tonight
      ? "ภายในคืนนี้" : `ภายใน ${thaiShortDateText(deadline)}`;
    reasons.push(`${waiting} ${timing}`);
  }
  return { heading, reason: reasons.join(" · ") || "รอคนแทนกดรับ" };
}

export async function loadLeaveRequestDuties(ids) {
  if (!ids.length) return [];
  return leaveData(await fetchAllRowsByIds(requestIds => sb.from("staff_leave_request_duties")
    .select("id,request_id,duty_date,item_key,kind,title,rooms,start_time,end_time,periods,subject_id,substitute_staff_id,sub_status,responded_at,decline_note,worksheet_note,worksheet_path,coverage_skipped,check_periods")
    .in("request_id", requestIds), ids)) || [];
}

export function leaveRequestNumber(row) {
  return `ล. ${String(row.req_no).padStart(4, "0")}/${row.req_year}`;
}

export function leaveRequestDates(row) {
  return row.start_date === row.end_date ? thaiShortDateText(row.start_date)
    : `${thaiShortDateText(row.start_date)} – ${thaiShortDateText(row.end_date)}`;
}

export function leaveOverlaps(left, right) {
  return left.start_date <= right.end_date && right.start_date <= left.end_date;
}

function leaveData(result) {
  if (result.error) throw result.error;
  return result.data;
}

let leaveRolesPromise;
export function getLeaveApprovalRoles() {
  leaveRolesPromise ??= Promise.all([
    sb.rpc("leave_is_head").then(result => !result.error && result.data === true, () => false),
    isProjectApprover().catch(() => false),
    checkDepartment("บุคลากร").catch(() => false)
  ]).then(([head, director, hr]) => ({ head, director, hr, view: head || director || hr }));
  return leaveRolesPromise;
}

export async function markLeaveNotices(userId, ids, kinds) {
  for (let start = 0; start < ids.length; start += 100) {
    leaveData(await sb.from("staff_notifications").update({ read_at: new Date().toISOString() })
      .eq("user_id", userId).is("read_at", null)
      .in("ref_id", ids.slice(start, start + 100)).in("kind", kinds));
  }
}

export function leaveStatsForRequest(staffId, request, ctx) {
  const year = academicYearOf(request.start_date, ctx.years);
  const range = academicYearRange(year, ctx.years);
  if (!range || request.start_date > range.end) throw new Error("ไม่พบปีการศึกษาของวันเริ่มลา");
  const leaves = ctx.leaves.filter(row => !(row.staff_id === staffId &&
    row.leave_type === request.leave_type && row.day_portion === request.day_portion &&
    row.start_date === request.start_date && row.end_date === request.end_date));
  const used = countLeaveDaysByType(staffId, range.start, range.end, { ...ctx, leaves });
  return ctx.types.filter(type => type.active).sort((a, b) =>
    a.sort_order - b.sort_order || a.code.localeCompare(b.code, "th")).map(type => {
    const quota = ctx.quotas[type.code] ?? null;
    const past = used[type.code] || 0;
    const current = type.code === request.leave_type ? Number(request.leave_days) : 0;
    const total = past + current;
    return { leave_type: type.code, quota, used: past, this: current, total, remain: quota === null ? null : quota - total };
  });
}

// คิวอ่านประวัติเฉพาะผู้ลาผ่าน RPC ส่วนฟอร์มผู้ลาอ่านเฉพาะแถวของตน
// ใช้ข้อมูลปฏิทินและโควตาร่วมกันเฉพาะช่วงที่เปิดหน้านี้ และอ่านประวัติใหม่เมื่อคิวเปลี่ยน
export function createLeaveRequestStatsLoader(years, types) {
  const quotasByYear = new Map();
  const calendarsByYear = new Map();
  return async (staffId, request) => {
    const year = academicYearOf(request.start_date, years);
    const range = academicYearRange(year, years);
    if (!range || request.start_date > range.end) throw new Error("ไม่พบปีการศึกษาของวันเริ่มลา");
    if (!quotasByYear.has(year)) {
      const load = sb.from("leave_quotas").select("leave_type,days").eq("year", year)
        .then(result => Object.fromEntries((leaveData(result) || []).map(row => [row.leave_type, Number(row.days)])))
        .catch(error => {
          quotasByYear.delete(year);
          throw error;
        });
      quotasByYear.set(year, load);
    }
    const from = range.start, to = range.end;
    const quotasPromise = quotasByYear.get(year);
    let leaves, calendar, quotas;
    if (request.id) {
      if (!calendarsByYear.has(year)) calendarsByYear.set(year, loadLeaveWorkCalendar(from, to).catch(error => {
        calendarsByYear.delete(year);
        throw error;
      }));
      const readHistory = (p_from, p_to) => sb.rpc("leave_request_history", { p_id: request.id, p_from, p_to }).then(leaveData);
      // ใบอาจลาข้ามปี จึงดูช่วงที่เลยปีเพิ่มเฉพาะสำหรับคำเตือนวันซ้อน
      let history, extra;
      [calendar, quotas, history, extra] = await Promise.all([
        calendarsByYear.get(year), quotasPromise, readHistory(from, to),
        request.end_date > to ? readHistory(addDaysStr(to, 1), request.end_date) : []
      ]);
      leaves = [...history, ...extra.filter(row => !history.some(old => old.id === row.id))];
    } else {
      [quotas, calendar] = await Promise.all([
        quotasPromise, loadLeaveContext(from, request.end_date > to ? request.end_date : to, staffId)
      ]);
      leaves = calendar.leaves;
    }
    const stats = leaveStatsForRequest(staffId, request, { ...calendar, years, types, quotas, leaves });
    return { year, stats, overlapping: leaves.filter(row => leaveOverlaps(row, request)) };
  };
}

// ============================================================
// รายงานคาบที่ครูไม่ได้สอน + เกณฑ์สอนชด
// เหตุผลและมติ: personnel/PLAN.md หัวข้อ "คาบที่ครูไม่ได้สอน + เกณฑ์สอนชด"
// สูตรอยู่ที่นี่ที่เดียว หน้า personnel/teaching-gap.html มีหน้าที่แสดงผลและบันทึกการสอนชด
// ============================================================
export async function loadTeachingGap(year) {
  const selectedYear = String(year ?? "").trim();
  const [subjectsRes, staffRes, leaveTypes, settingRes, years] = await Promise.all([
    sb.from("subjects")
      .select("id,code,name,grade_level,year,term,total_periods,owner_id,subject_type")
      .eq("year", selectedYear),
    sb.from("staff").select("id,full_name,user_id,is_active").order("full_name"),
    getLeaveTypes(true),
    sb.from("hr_settings").select("value")
      .eq("key", "teach_gap_makeup_percent").maybeSingle(),
    getAcademicYears()
  ]);
  if (subjectsRes.error) throw new Error("โหลดวิชาสำหรับรายงานไม่สำเร็จ: " + subjectsRes.error.message);
  if (staffRes.error) throw new Error("โหลดทะเบียนบุคลากรไม่สำเร็จ: " + staffRes.error.message);
  if (settingRes.error) throw new Error("โหลดเกณฑ์การสอนชดไม่สำเร็จ: " + settingRes.error.message);

  const range = academicYearRange(selectedYear, years);
  if (!range) throw new Error("ไม่พบวันเริ่มปีการศึกษาที่เลือก");

  const subjects = subjectsRes.data || [];
  const subjectIds = subjects.map(subject => subject.id);
  const chunks = [];
  for (let i = 0; i < subjectIds.length; i += 100) chunks.push(subjectIds.slice(i, i + 100));

  // ---------- วิชาบูรณาการ ↔ วิชาย่อย ----------
  // วิชาบูรณาการไม่มี total_periods ของตัวเอง "โดยการออกแบบ" (คาบจริงอยู่ที่วิชาย่อย)
  // ⟹ หารไม่ได้ ⟹ ตัดสินไม่ได้ตลอดกาล จึงไม่สร้างแถวรายงานให้ (ผู้ใช้เคาะ 2026-09-19)
  // 🔑 เจ้าของวิชาบูรณาการเป็นแอดมินเสมอเพราะบางตัวสอน 2 คน — ถ้าปล่อยให้มีแถว
  //    คอลัมน์ "ครู" จะโชว์ชื่อแอดมินซึ่งไม่ได้เป็นคนสอน = ข้อมูลผิด ไม่ใช่แค่ว่าง
  const integratedSubjects = subjects.filter(s => s.subject_type === "บูรณาการ");
  const integratedChunks = [];
  for (let i = 0; i < integratedSubjects.length; i += 100) {
    integratedChunks.push(integratedSubjects.slice(i, i + 100).map(s => s.id));
  }
  const memberLinkResults = await Promise.all(integratedChunks.map(ids =>
    sb.from("integration_members").select("integrated_subject_id,member_subject_id")
      .in("integrated_subject_id", ids)));
  const memberLinkError = memberLinkResults.find(result => result.error)?.error;
  if (memberLinkError) {
    throw new Error("โหลดสมาชิกวิชาบูรณาการไม่สำเร็จ: " + memberLinkError.message);
  }
  const subjectById = new Map(subjects.map(s => [s.id, s]));
  const parentOfMember = new Map();
  for (const link of memberLinkResults.flatMap(result => result.data || [])) {
    const parent = subjectById.get(link.integrated_subject_id);
    if (!parent) continue;
    parentOfMember.set(link.member_subject_id,
      { id:parent.id, code:parent.code || null, name:parent.name || "" });
  }

  // coverage_assignments ไม่มีคอลัมน์ year: ตัวตั้งต้องกรองด้วย subject_id เท่านั้น
  // แบ่งก้อนละ 100 กัน URL ของ PostgREST ยาวเกินเมื่อจำนวนวิชาโตขึ้น
  const coverageRequests = chunks.map(ids => fetchAllRows(() => sb.from("coverage_assignments")
    .select("id,subject_id,cover_date,kind,source,leave_id,periods,substitute_staff_id,leave:staff_leaves(leave_type)")
    .eq("kind", "วิชา")
    .eq("arrangement", "สอนแทน")
    .in("subject_id", ids)));
  const makeupRequests = chunks.map(ids => fetchAllRows(() => sb.from("teacher_makeups")
    .select("id,staff_id,subject_id,makeup_date,start_time,end_time,periods,note,approval_status,approval_note,approved_by,approved_at,created_by,created_at,updated_at")
    .in("subject_id", ids)));

  const [coverageResults, makeupResults, leavesRes, coveragePresenceRes,
    workScheduleRes, holidaysRes] = await Promise.all([
    Promise.all(coverageRequests),
    Promise.all(makeupRequests),
    // ใบลาที่คร่อมช่วงปีต้องเทียบหัวท้าย ห้ามใช้ between
    fetchAllRows(() => sb.from("staff_leaves")
      .select("id,staff_id,start_date,end_date,day_portion,leave_type")
      .lte("start_date", range.end)
      .gte("end_date", range.start)),
    // ชุดนี้ใช้หา "ไม่มีรายการคนแทนเลย" เท่านั้น ไม่ได้นำไปคิดเปอร์เซ็นต์
    fetchAllRows(() => sb.from("coverage_assignments")
      .select("id,cover_date,absent_staff_id")
      .eq("kind", "วิชา")
      .gte("cover_date", range.start)
      .lte("cover_date", range.end)),
    sb.from("work_schedule").select("weekday,is_working_day"),
    fetchAllRows(() => sb.from("work_holidays").select("holiday_date")
      .gte("holiday_date", range.start)
      .lte("holiday_date", range.end), "holiday_date")
  ]);

  const firstError = [...coverageResults, ...makeupResults, leavesRes, coveragePresenceRes,
    workScheduleRes, holidaysRes]
    .find(result => result.error)?.error;
  if (firstError) throw new Error("โหลดข้อมูลคาบที่ครูไม่ได้สอนไม่สำเร็จ: " + firstError.message);

  const coverage = coverageResults.flatMap(result => result.data || []);
  const rawMakeups = makeupResults.flatMap(result => result.data || []);
  const staff = staffRes.data || [];
  const staffById = new Map(staff.map(person => [person.id, person]));
  const staffByUser = new Map(staff.filter(person => person.user_id)
    .map(person => [person.user_id, person]));
  const makeups = rawMakeups.map(makeup => ({
    // รองรับผลลัพธ์เก่าที่ถูก cache ก่อนเพิ่มคอลัมน์สถานะ; แถวจากฐานข้อมูลปัจจุบันมีค่านี้เสมอ
    approval_status: Object.hasOwn(makeup, "approval_status") ? makeup.approval_status : "อนุมัติ",
    ...makeup,
    createdByName: staffByUser.get(makeup.created_by)?.full_name || "(ไม่พบชื่อผู้ขอ)",
    approvedByName: makeup.approved_by
      ? staffByUser.get(makeup.approved_by)?.full_name || "(ไม่พบชื่อผู้อนุมัติ)"
      : ""
  }));
  const gapTypes = new Set((leaveTypes || [])
    .filter(type => type.counts_as_teaching_gap)
    .map(type => type.code));

  const settingValue = settingRes.data?.value;
  const parsedPercent = Number(settingValue);
  const hasPercent = settingValue !== null && settingValue !== undefined && settingValue !== "" &&
    Number.isInteger(parsedPercent) && parsedPercent >= 1 && parsedPercent <= 100;
  const percent = hasPercent ? parsedPercent : null;

  const coverageBySubject = new Map();
  for (const row of coverage) {
    if (!coverageBySubject.has(row.subject_id)) coverageBySubject.set(row.subject_id, []);
    coverageBySubject.get(row.subject_id).push(row);
  }
  const makeupBySubject = new Map();
  for (const row of makeups) {
    if (!makeupBySubject.has(row.subject_id)) makeupBySubject.set(row.subject_id, []);
    makeupBySubject.get(row.subject_id).push(row);
  }

  const needsReview = [];
  const rows = subjects.filter(subject => subject.subject_type !== "บูรณาการ").map(subject => {
    const owner = staffByUser.get(subject.owner_id) || {
      id: null,
      full_name: "(ไม่พบชื่อในทะเบียนบุคลากร)",
      user_id: subject.owner_id || null,
      is_active: false,
      missing: true
    };
    const computed = computeTeachingGapRow({
      subject,
      staff: owner,
      coverRows: coverageBySubject.get(subject.id) || [],
      makeupRows: makeupBySubject.get(subject.id) || [],
      gapTypes,
      percent,
      hasPercent,
      staffById
    });
    needsReview.push(...computed.needsReview);
    return { ...computed, integratedParent: parentOfMember.get(subject.id) || null };
  }).sort((a, b) => {
    if (a.percentUsed === null) return b.percentUsed === null ? 0 : 1;
    if (b.percentUsed === null) return -1;
    return b.percentUsed - a.percentUsed ||
      String(a.subject.code || a.subject.name).localeCompare(String(b.subject.code || b.subject.name), "th");
  });

  // 🔻 วิชาบูรณาการไม่มีแถวรายงานแล้ว — ถ้ามีข้อมูลตกอยู่ที่นั่นต้อง "ดังขึ้น" ไม่ใช่หายเงียบ
  //    หน้า coverage.html ยังให้เลือกวิชาบูรณาการได้ วันหน้าถ้าโอนวิชาให้ครูจริง ฝ่ายบุคคลกดผิดได้
  //    ⛔ ห้ามนับเข้ารายงานหรือเดาว่าเป็นของวิชาย่อยตัวไหน ต้องให้คนย้ายข้อมูลเอง
  for (const subject of integratedSubjects) {
    const strayCover = (coverageBySubject.get(subject.id) || []).filter(cover => {
      if (cover.source !== "ลา") return false;
      const leave = Array.isArray(cover.leave) ? cover.leave[0] : cover.leave;
      return Boolean(leave) && gapTypes.has(leave.leave_type);
    });
    const strayMakeups = makeupBySubject.get(subject.id) || [];
    if (!strayCover.length && !strayMakeups.length) continue;
    needsReview.push({
      subject,
      staff: staffByUser.get(subject.owner_id) || {
        id: null, full_name: "(ไม่พบชื่อในทะเบียนบุคลากร)",
        user_id: subject.owner_id || null, is_active: false, missing: true
      },
      coverDate: strayCover[0]?.cover_date || null,
      coverageId: strayCover[0]?.id || null,
      reason: "บันทึกไว้ที่วิชาบูรณาการ ต้องย้ายไปวิชาย่อย"
    });
  }

  const coveragePresence = new Set((coveragePresenceRes.data || [])
    .map(row => row.absent_staff_id + "|" + row.cover_date));
  const teachingStaffIds = new Set(subjects
    .map(subject => staffByUser.get(subject.owner_id)?.id)
    .filter(Boolean));
  const scheduleRows = workScheduleRes.data || [];
  // ยังไม่เคยซิงก์ Jibble ต้องไม่ทำให้คำเตือนหายทั้งใบ: fallback เป็นวันจันทร์–ศุกร์
  const workingWeekdays = new Set(scheduleRows.length
    ? scheduleRows.filter(row => row.is_working_day).map(row => Number(row.weekday))
    : [1, 2, 3, 4, 5]);
  const holidayDates = new Set((holidaysRes.data || []).map(row => row.holiday_date));
  const uncoveredByKey = new Map();
  for (const leave of leavesRes.data || []) {
    if (!gapTypes.has(leave.leave_type)) continue;
    if (!teachingStaffIds.has(leave.staff_id)) continue;
    const from = leave.start_date < range.start ? range.start : leave.start_date;
    const to = leave.end_date > range.end ? range.end : leave.end_date;
    if (!from || !to || from > to) continue;
    for (const date of eachDate(from, to)) {
      if (!workingWeekdays.has(isoWeekday(date)) || holidayDates.has(date)) continue;
      const key = leave.staff_id + "|" + date;
      if (coveragePresence.has(key) || uncoveredByKey.has(key)) continue;
      uncoveredByKey.set(key, {
        leaveId: leave.id,
        staff: staffById.get(leave.staff_id) || {
          id: leave.staff_id,
          full_name: "(ไม่พบชื่อในทะเบียนบุคลากร)",
          missing: true
        },
        date,
        leaveType: leave.leave_type,
        dayPortion: leave.day_portion
      });
    }
  }
  const uncoveredLeaves = [...uncoveredByKey.values()].sort((a, b) =>
    a.date.localeCompare(b.date) || a.staff.full_name.localeCompare(b.staff.full_name, "th"));

  return { year: selectedYear, percent, hasPercent, rows, makeups, needsReview, uncoveredLeaves };
}

// สูตรบริสุทธิ์ร่วมกันของหน้าฝ่ายบุคลากรและหน้าครู — ห้ามแยกสูตรไปไว้ในหน้า HTML
function computeTeachingGapRow({
  subject,
  staff = null,
  coverRows = [],
  makeupRows = [],
  gapTypes = new Set(),
  percent = null,
  hasPercent = percent !== null,
  staffById = new Map()
} = {}) {
  const needsReview = [];
  const details = [];

  for (const cover of coverRows || []) {
    if (cover.source !== "ลา") continue;
    const leave = Array.isArray(cover.leave) ? cover.leave[0] : cover.leave;
    if (!cover.leave_id || !leave) {
      needsReview.push({ subject, staff, coverDate: cover.cover_date,
        coverageId: cover.id, reason: "ไม่พบใบลาที่ผูกไว้" });
      continue;
    }
    if (!gapTypes.has(leave.leave_type)) continue;
    if (cover.periods === null || cover.periods === undefined || !(Number(cover.periods) > 0)) {
      needsReview.push({ subject, staff, coverDate: cover.cover_date,
        coverageId: cover.id, reason: "ยังไม่ระบุคาบ" });
      continue;
    }
    const embeddedSubstitute = Array.isArray(cover.substitute)
      ? cover.substitute[0]
      : cover.substitute;
    const substitute = embeddedSubstitute || staffById.get(cover.substitute_staff_id);
    details.push({
      coverageId: cover.id,
      coverDate: cover.cover_date,
      leaveType: leave.leave_type,
      periods: Number(cover.periods),
      substituteStaffId: cover.substitute_staff_id,
      substituteName: substitute?.full_name || "(ไม่พบชื่อคนแทนในทะเบียนบุคลากร)"
    });
  }

  const totalPeriods = Number(subject?.total_periods);
  const validTotal = Number.isFinite(totalPeriods) && totalPeriods > 0;
  // วิชาบูรณาการไม่มีคาบเต็มโดยการออกแบบ ไม่ใช่เพราะลืมกรอก
  if (!validTotal && subject?.subject_type !== "บูรณาการ") {
    needsReview.push({ subject, staff, coverDate: details[0]?.coverDate || null,
      coverageId: null, reason: "วิชายังไม่ตั้งจำนวนคาบ" });
  }

  const missed = details.reduce((sum, detail) => sum + detail.periods, 0);
  const makeups = (makeupRows || []).map(makeup => ({
    ...makeup,
    periods: Number(makeup.periods) || 0
  })).sort((a, b) => String(b.makeup_date).localeCompare(String(a.makeup_date)));
  const madeUp = makeups
    .filter(makeup => makeup.approval_status === "อนุมัติ")
    .reduce((sum, makeup) => sum + makeup.periods, 0);
  const pendingMakeup = makeups
    .filter(makeup => makeup.approval_status === "รออนุมัติ")
    .reduce((sum, makeup) => sum + makeup.periods, 0);
  const canDecide = hasPercent && validTotal;
  const cap = canDecide ? totalPeriods * percent / 100 : null;
  const percentUsed = validTotal ? missed * 100 / totalPeriods : null;
  const required = canDecide ? Math.max(0, missed - cap) : null;
  const remaining = canDecide ? Math.max(0, required - madeUp) : null;
  const overCap = canDecide ? missed > cap : null;
  const nearCap = canDecide ? !overCap && missed > cap * 0.8 : null;

  return { subject, staff, missed, cap, percentUsed, required, madeUp, pendingMakeup,
    remaining, overCap, nearCap, details, makeups, needsReview };
}

async function loadMyTeachingGap({ staffId, year } = {}) {
  const empty = { year:String(year ?? "").trim(), percent:null, hasPercent:false, rows:[], makeups:[] };
  if (!staffId) return empty;

  const [staffRes, leaveTypes, settingRes] = await Promise.all([
    sb.from("staff").select("id,full_name,user_id,is_active").eq("id", staffId).maybeSingle(),
    getLeaveTypes(true),
    sb.from("hr_settings").select("value")
      .eq("key", "teach_gap_makeup_percent").maybeSingle()
  ]);
  if (staffRes.error) throw new Error("โหลดข้อมูลบุคลากรของคุณไม่สำเร็จ: " + staffRes.error.message);
  if (settingRes.error) throw new Error("โหลดเกณฑ์การสอนชดไม่สำเร็จ: " + settingRes.error.message);

  const settingValue = settingRes.data?.value;
  const parsedPercent = Number(settingValue);
  const hasPercent = settingValue !== null && settingValue !== undefined && settingValue !== "" &&
    Number.isInteger(parsedPercent) && parsedPercent >= 1 && parsedPercent <= 100;
  const percent = hasPercent ? parsedPercent : null;
  const selectedYear = String(year ?? "").trim();
  const staff = staffRes.data;
  if (!staff?.user_id || !selectedYear) {
    return { year:selectedYear, percent, hasPercent, rows:[], makeups:[] };
  }

  const subjectsRes = await sb.from("subjects")
    .select("id,code,name,grade_level,year,term,total_periods,owner_id,subject_type")
    .eq("year", selectedYear)
    .eq("owner_id", staff.user_id);
  if (subjectsRes.error) throw new Error("โหลดวิชาของคุณไม่สำเร็จ: " + subjectsRes.error.message);
  const subjects = (subjectsRes.data || []).filter(subject => subject.subject_type !== "บูรณาการ");
  if (!subjects.length) return { year:selectedYear, percent, hasPercent, rows:[], makeups:[] };

  const subjectIds = subjects.map(subject => subject.id);
  // 🪤 ครูเป็นเจ้าของวิชาย่อย แต่วิชาแม่เป็นของแอดมิน ⟹ ต้องขอชื่อวิชาแม่แยก
  const linkRes = await sb.from("integration_members")
    .select("integrated_subject_id,member_subject_id").in("member_subject_id", subjectIds);
  if (linkRes.error) throw new Error("โหลดวิชาบูรณาการที่เกี่ยวข้องไม่สำเร็จ: " + linkRes.error.message);
  const parentIds = [...new Set((linkRes.data || []).map(link => link.integrated_subject_id))];
  const parentRes = parentIds.length
    ? await sb.from("subjects").select("id,code,name").in("id", parentIds)
    : { data: [], error: null };
  if (parentRes.error) throw new Error("โหลดชื่อวิชาบูรณาการไม่สำเร็จ: " + parentRes.error.message);
  const parentById = new Map((parentRes.data || []).map(parent => [parent.id, parent]));
  const parentOfMember = new Map();
  for (const link of linkRes.data || []) {
    const parent = parentById.get(link.integrated_subject_id);
    if (parent) parentOfMember.set(link.member_subject_id,
      { id:parent.id, code:parent.code || null, name:parent.name || "" });
  }
  const [coverageRes, makeupRes] = await Promise.all([
    fetchAllRows(() => sb.from("coverage_assignments")
      .select("id,subject_id,cover_date,kind,source,leave_id,periods,substitute_staff_id,leave:staff_leaves(leave_type),substitute:staff!coverage_assignments_substitute_staff_id_fkey(full_name)")
      .eq("kind", "วิชา")
      .eq("arrangement", "สอนแทน")
      .eq("absent_staff_id", staffId)
      .in("subject_id", subjectIds)),
    fetchAllRows(() => sb.from("teacher_makeups")
      .select("id,staff_id,subject_id,makeup_date,start_time,end_time,periods,note,approval_status,approval_note,approved_by,approved_at,created_by,created_at,updated_at,teacher_seen_at")
      .eq("staff_id", staffId)
      .in("subject_id", subjectIds))
  ]);
  if (coverageRes.error) {
    throw new Error("โหลดคาบที่คุณไม่ได้สอนไม่สำเร็จ: " + coverageRes.error.message);
  }
  if (makeupRes.error) throw new Error("โหลดคำขอสอนชดของคุณไม่สำเร็จ: " + makeupRes.error.message);

  const gapTypes = new Set((leaveTypes || [])
    .filter(type => type.counts_as_teaching_gap)
    .map(type => type.code));
  const coverageBySubject = new Map();
  for (const row of coverageRes.data || []) {
    if (!coverageBySubject.has(row.subject_id)) coverageBySubject.set(row.subject_id, []);
    coverageBySubject.get(row.subject_id).push(row);
  }
  const makeups = [...(makeupRes.data || [])]
    .sort((a, b) => String(b.makeup_date).localeCompare(String(a.makeup_date)));
  const makeupBySubject = new Map();
  for (const row of makeups) {
    if (!makeupBySubject.has(row.subject_id)) makeupBySubject.set(row.subject_id, []);
    makeupBySubject.get(row.subject_id).push(row);
  }

  const rows = subjects.map(subject => ({
    ...computeTeachingGapRow({
      subject,
      staff,
      coverRows: coverageBySubject.get(subject.id) || [],
      makeupRows: makeupBySubject.get(subject.id) || [],
      gapTypes,
      percent,
      hasPercent
    }),
    integratedParent: parentOfMember.get(subject.id) || null
  })).sort((a, b) => {
    if (a.percentUsed === null) return b.percentUsed === null ? 0 : 1;
    if (b.percentUsed === null) return -1;
    return b.percentUsed - a.percentUsed ||
      String(a.subject.code || a.subject.name).localeCompare(String(b.subject.code || b.subject.name), "th");
  });

  return { year:selectedYear, percent, hasPercent, rows, makeups };
}

// รายการตำแหน่งควบคุมกลาง — หน้าแก้ทะเบียนต้องขอรวมรายการที่ปิดใช้แล้วด้วย
export { computeTeachingGapRow, loadMyTeachingGap };

// เพื่อให้ยังเห็นและถอดตำแหน่งเดิมของคนที่ถืออยู่ได้
export async function getStaffPositions(includeInactive = false) {
  let query = sb.from("staff_positions").select("*").order("sort_order").order("code");
  if (!includeInactive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw new Error("โหลดรายการตำแหน่งไม่สำเร็จ");
  return data || [];
}

// ============================================================
// จัดคนแทนประจำวัน (coverage_assignments)
// เหตุผลและมติทั้งหมด: personnel/PLAN.md หัวข้อ "⭐ จัดคนแทนประจำวัน"
// ตรรกะ "วันนั้นใครไม่มา และแต่ละคนมีของค้างอะไรบ้าง" อยู่ที่นี่ที่เดียว
// (หน้า coverage.html เอาไปแสดงอย่างเดียว ไม่คิดเอง — กันแก้ที่หนึ่งลืมอีกที่)
// ============================================================

export const COVERAGE_KINDS = ["วิชา", "ครูประจำชั้น", "เวร"];

// คีย์ประจำตัวของ "ของค้าง 1 ชิ้น" — ใช้จับคู่รายการบนจอกับแถวที่บันทึกไว้แล้ว
// ต้องมี absent_staff_id อยู่ในคีย์ของเวร เพราะเวรระบุด้วย (คนที่ไม่มา + วัน + งาน)
// ส่วนวิชา/ครูประจำชั้นระบุด้วยตัวมันเองได้ (วิชาเดียวกันมีเจ้าของคนเดียว)
export function coverageItemKey(kind, ref, absentStaffId) {
  if (kind === "เวร") return "เวร:" + absentStaffId + ":" + ref;
  return kind + ":" + ref;
}
export function coverageRowKey(row) {
  if (row.kind === "เวร") return coverageItemKey("เวร", row.duty_type, row.absent_staff_id);
  if (row.kind === "วิชา") return coverageItemKey("วิชา", row.subject_id);
  return coverageItemKey("ครูประจำชั้น", row.homeroom_id);
}

// โหลดเฉพาะการจัดคนแทนของวัน ไม่ดึงวิชา/ประวัติเช็คชื่อทั้งปีเหมือนหน้าแก้ไข
export async function loadCoverageForDay(dateStr) {
  const { data, error } = await sb.from("coverage_assignments")
    .select("id,kind,absent_staff_id,substitute_staff_id,arrangement,periods,source,duty_type,subject:subjects(code,name,grade_level),homeroom:homeroom_teachers(grade_level,classroom)")
    .eq("cover_date", dateStr);
  if (error) throw new Error("โหลดข้อมูลจัดคนแทนไม่สำเร็จ: " + error.message);
  return data || [];
}

// รายการที่ต้องจัดการวันนี้: เตือนเฉพาะเรื่องที่ฐานข้อมูลและสถานะลงเวลายืนยันได้
export function pickPersonnelAlerts({ dayRows = [], coverage = [], teachingStaffIds = new Set(),
  syncWarning = "", nowMinutes = null, cutoffFor = () => null } = {}) {
  const byStaff = new Map(dayRows.map(row => [row.staff.id, row]));
  const byAbsent = new Map();
  const bySubstitute = new Map();
  for (const row of coverage) {
    if (!byAbsent.has(row.absent_staff_id)) byAbsent.set(row.absent_staff_id, []);
    byAbsent.get(row.absent_staff_id).push(row);
    if (row.arrangement !== "สอนแทน") continue;
    if (!bySubstitute.has(row.substitute_staff_id)) bySubstitute.set(row.substitute_staff_id, []);
    bySubstitute.get(row.substitute_staff_id).push(row);
  }
  const jobLabel = row => {
    if (row.kind === "วิชา") {
      const subject = Array.isArray(row.subject) ? row.subject[0] : row.subject;
      return [subject?.code, subject?.name, subject?.grade_level].filter(Boolean).join(" ") +
        (row.periods == null ? "" : ` · ${row.periods} คาบ`);
    }
    if (row.kind === "ครูประจำชั้น") {
      const room = Array.isArray(row.homeroom) ? row.homeroom[0] : row.homeroom;
      return `ครูประจำชั้น ${room?.grade_level || "?"}/${room?.classroom || "?"}`;
    }
    return `เวร ${row.duty_type || "ไม่ระบุ"}`;
  };
  const alerts = [], pendingSubs = [];
  const afterCutoff = row => {
    if (row.status !== "pending" || row.staff.exempt || !Number.isFinite(nowMinutes)) return false;
    const cutoff = cutoffFor(row.staff.id);
    return Number.isFinite(cutoff) && nowMinutes > cutoff;
  };
  for (const [staffId, jobs] of bySubstitute) {
    const person = byStaff.get(staffId);
    if (!person) continue;
    if (person.status === "pending" && person.staff.exempt) continue;
    const item = {
      kind:person.status === "pending"
        ? (afterCutoff(person) ? "substitute-pending-late" : "pending-substitute")
        : "substitute-missing",
      staff:person.staff, status:person.status, jobs:jobs.map(jobLabel),
      absentNames:[...new Set(jobs.map(job => byStaff.get(job.absent_staff_id)?.staff.full_name).filter(Boolean))]
    };
    if (["absent", "leave", "offsite"].includes(person.status)) alerts.push(item);
    else if (item.kind === "substitute-pending-late") alerts.push(item);
    else if (item.kind === "pending-substitute") pendingSubs.push(item);
  }
  for (const row of dayRows) {
    const staffId = row.staff.id;
    if (row.status === "absent" && !byAbsent.has(staffId)) {
      alerts.push({ kind:"no-leave", staff:row.staff, status:row.status, jobs:[] });
    } else if (afterCutoff(row) && !byAbsent.has(staffId) && !bySubstitute.has(staffId)) {
      alerts.push({ kind:"pending-no-leave", staff:row.staff, status:row.status, jobs:[] });
    } else if (["leave", "offsite"].includes(row.status) && teachingStaffIds.has(staffId) &&
      !byAbsent.has(staffId)) {
      alerts.push({ kind:"no-cover", staff:row.staff, status:row.status,
        reason:row.leaveType || row.kind || "", jobs:[] });
    }
  }
  if (syncWarning) alerts.push({ kind:"sync", message:syncWarning, jobs:[] });
  const order = { "substitute-missing":0, "substitute-pending-late":1,
    "no-leave":2, "pending-no-leave":3, "no-cover":4, sync:5 };
  alerts.sort((a, b) => order[a.kind] - order[b.kind] ||
    String(a.staff?.full_name || "").localeCompare(String(b.staff?.full_name || ""), "th"));
  pendingSubs.sort((a, b) => String(a.staff.full_name).localeCompare(String(b.staff.full_name), "th"));
  return { alerts, pendingSubs };
}

// สรุปวันทำงานล่าสุดจากสูตรสถานะเดียวกับหน้ารายคน
export function summarizeStaffWeek({ ctx, endDate, days = 5 }) {
  const workdays = new Map([...ctx.schedule].map(([weekday, row]) => [weekday, !!row.is_working_day]));
  const dates = pickSchoolDays({ holidays:ctx.holidays, workdays, endDate, days });
  const staff = ctx.staff.filter(row => row.is_active);
  return dates.map(date => {
    const statuses = staff.map(person => computeDayStatus(person, date, ctx).status);
    const offsite = statuses.filter(status => status === "offsite").length;
    return { date, working:statuses.filter(status => ["present", "late", "offsite"].includes(status)).length,
      offsite, total:staff.length };
  });
}

// หนึ่งงานวิชามีได้หลายแถว: รวมคาบที่สอนแทนกับคาบที่แลกแยกกันเสมอ
export function summarizeCoverageItem(item, rows = []) {
  const taughtBySub = rows.filter(row => (row.arrangement || "สอนแทน") === "สอนแทน")
    .reduce((sum, row) => sum + (Number(row.periods) || 0), 0);
  const swapped = rows.filter(row => row.arrangement === "แลกคาบ")
    .reduce((sum, row) => sum + (Number(row.periods) || 0), 0);
  const planned = item.kind === "วิชา" && item.suggestedPeriods != null
    ? Number(item.suggestedPeriods) : null;
  const remaining = planned === null ? null : Math.max(0, planned - taughtBySub - swapped);
  // คาบที่แนะนำมาจากประวัติเช็คชื่อ ไม่ใช่ตารางสอนของวันนี้; ใช้ช่วยกรอกเท่านั้น
  const complete = item.kind === "วิชา"
    ? rows.length > 0 && rows.every(row => row.periods != null && Number(row.periods) > 0)
    : rows.length > 0;
  return { taughtBySub, swapped, planned, remaining, complete };
}

// ใช้ 4 คาบเป็นจุดเตือนเมื่อไม่มีตารางหรือประวัติให้เทียบ เพื่อให้ตรวจยอดที่ผิดปกติก่อนบันทึก
const COVERAGE_PERIODS_SOFT_MAX = 4;

export function coveragePeriodsCheck(item, rows, { rowId, periods }) {
  if (periods === null || item.kind !== "วิชา") return null;

  const otherTotal = rows.reduce((sum, row) =>
    row.id === rowId ? sum : sum + (Number(row.periods) || 0), 0);
  const total = otherTotal + periods;
  const suggested = Number(item.suggestedPeriods);
  const limit = suggested > 0 ? suggested : COVERAGE_PERIODS_SOFT_MAX;
  if (total <= limit) return null;

  const source = suggested > 0 ? (item.scheduleSlots?.length ? "ตาราง" : "ประวัติ") : "ทั่วไป";
  return { total, otherTotal, periods, limit, source };
}

// ---------- สิทธิ์เช็คชื่อของคนแทนในวันที่เลือก ----------
// ต้องกรอง substitute_staff_id เสมอ: ฝ่ายบุคคลอ่าน coverage_assignments ได้ทุกแถว
// ถ้าพึ่ง RLS อย่างเดียว หน้าจอของฝ่ายบุคคลจะปลดล็อกวิชา/ห้องของคนอื่นทั้งหมดผิด ๆ
export async function getMyCoverageFor(dateStr) {
  const empty = { subjectIds: new Set(), roomKeys: new Set() };
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError) throw new Error("ตรวจบัญชีผู้ใช้ไม่สำเร็จ: " + userError.message);
  const userId = userData.user?.id;
  if (!userId) return empty;

  const { data: ownStaff, error: staffError } = await sb.from("staff")
    .select("id").eq("user_id", userId).maybeSingle();
  if (staffError) throw new Error("โหลดข้อมูลบุคลากรของคุณไม่สำเร็จ: " + staffError.message);
  if (!ownStaff) return empty;

  const { data: rows, error: coverageError } = await sb.from("coverage_assignments")
    .select("kind,subject_id,homeroom_teachers(year,grade_level,classroom)")
    .eq("substitute_staff_id", ownStaff.id)
    .eq("arrangement", "สอนแทน")
    .eq("cover_date", dateStr);
  if (coverageError) throw new Error("โหลดสิทธิ์คนแทนไม่สำเร็จ: " + coverageError.message);

  const subjectIds = new Set();
  const roomKeys = new Set();
  for (const row of rows || []) {
    if (row.kind === "วิชา" && row.subject_id) subjectIds.add(row.subject_id);
    if (row.kind !== "ครูประจำชั้น") continue;
    const homeroom = Array.isArray(row.homeroom_teachers)
      ? row.homeroom_teachers[0]
      : row.homeroom_teachers;
    if (homeroom?.grade_level && homeroom?.classroom) {
      roomKeys.add(homeroom.grade_level + "\u0000" + homeroom.classroom);
    }
  }
  return { subjectIds, roomKeys };
}

// ---------- โหลดทุกอย่างที่หน้าจัดคนแทนต้องใช้ของวันหนึ่ง ----------
// extraAbsentIds = คนที่ฝ่ายบุคคลเพิ่งกดเพิ่มแบบ "เหตุสุดวิสัย" แต่ยังไม่ได้เลือกคนแทน
// → ยังไม่มีแถวใน DB ให้จับได้ ถ้าไม่ส่งเข้ามา เขาจะโผล่บนจอแบบไม่มีของค้างให้เลือกเลย
export async function loadCoverageDay(dateStr, { extraAbsentIds = [], term } = {}) {
  const [staffRes, years, leaveRes, fieldRes, dutyRes, dutyTypes, assignRes] = await Promise.all([
    sb.from("staff").select("id,full_name,is_active,user_id,exempt").order("full_name"),
    getAcademicYears(),
    // ใบลา/งานนอกสถานที่ที่ "คร่อม" วันนี้ — ต้องเทียบหัวท้าย ไม่ใช่ eq (รายการหลายวันจะหาย)
    sb.from("staff_leaves").select("*").lte("start_date", dateStr).gte("end_date", dateStr),
    sb.from("staff_field_duties").select("*").lte("start_date", dateStr).gte("end_date", dateStr),
    sb.from("duty_roster").select("*").eq("duty_date", dateStr),
    getDutyTypes(true),   // รวมงานที่ปิดใช้แล้ว ไม่งั้นเวรเก่าที่จัดไว้จะแสดงชื่องานไม่ออก
    sb.from("coverage_assignments").select("*").eq("cover_date", dateStr)
  ]);

  const failed = [
    [staffRes, "โหลดทะเบียนบุคลากร"],
    [leaveRes, "โหลดข้อมูลลา"],
    [fieldRes, "โหลดข้อมูลออกปฏิบัติหน้าที่"],
    [dutyRes, "โหลดตารางเวร"],
    [assignRes, "โหลดรายการจัดคนแทน"]
  ].find(([res]) => res.error);
  if (failed) throw new Error(`${failed[1]}ไม่สำเร็จ: ${failed[0].error.message}`);

  const staff = staffRes.data || [];
  const staffById = new Map(staff.map(s => [s.id, s]));
  const leaves = leaveRes.data || [];
  const fieldDuties = fieldRes.data || [];
  const duties = dutyRes.data || [];
  const assignments = assignRes.data || [];
  const year = academicYearOf(dateStr, years);
  // undefined = ให้ระบบเสนอจากวันที่ · "" = ผู้ใช้เลือกทุกภาคเรียนเอง
  const resolvedTerm = term === undefined ? academicTermOf(dateStr, years) : (term === "" ? null : term);
  const assignedSubjectIds = new Set(assignments
    .filter(row => row.kind === "วิชา" && row.subject_id)
    .map(row => row.subject_id));

  // ---------- ใครไม่มา ----------
  // 3 ทาง: ใบลา · ออกปฏิบัติหน้าที่ · เหตุสุดวิสัย (ตัวหลังไม่มีใบอะไรรองรับ
  // รู้ได้ทางเดียวคือมีแถวที่ฝ่ายบุคคลบันทึกไว้แล้ว — ผู้ใช้เคาะว่าไม่ต้องมีใบลาก่อน)
  const absentMap = new Map();
  const addAbsent = (staffId, source, extra) => {
    const person = staffById.get(staffId);
    if (!person) return;                       // แถวค้างของคนที่ถูกลบไปแล้ว — ข้าม
    if (!absentMap.has(staffId)) {
      absentMap.set(staffId, { staff: person, source, leave: null, fieldDuty: null, items: [] });
    }
    Object.assign(absentMap.get(staffId), extra || {});
  };
  for (const row of leaves) addAbsent(row.staff_id, "ลา", { leave: row });
  for (const row of fieldDuties) addAbsent(row.staff_id, "ออกปฏิบัติหน้าที่", { fieldDuty: row });
  for (const row of assignments) {
    if (row.source === "เหตุสุดวิสัย") addAbsent(row.absent_staff_id, "เหตุสุดวิสัย", null);
  }
  for (const staffId of extraAbsentIds) addAbsent(staffId, "เหตุสุดวิสัย", null);
  const absentIds = [...absentMap.keys()];
  const absentUserIds = absentIds.map(id => staffById.get(id)?.user_id).filter(Boolean);

  // ---------- ของค้างของแต่ละคน ----------
  // 🪤 ไม่มีตารางสอนรายคาบในระบบ → เดาไม่ได้ว่าวันนั้นครูมีคาบไหนบ้าง
  //    จึงแสดง "ทุกวิชาที่เขาเป็นเจ้าของในปีนี้" แล้วให้ฝ่ายบุคคลเลือกเอง
  let subjects = [], homerooms = [];
  if (absentUserIds.length) {
    let query = sb.from("subjects")
      .select(COVERAGE_SUBJECT_COLUMNS)
      .in("owner_id", absentUserIds);
    // ปีการศึกษาว่าง = ยังไม่ได้ตั้ง academic_years → ไม่กรอง ดีกว่าคืนค่าว่างแบบเงียบ ๆ
    if (year) query = query.eq("year", year);
    const res = await query;
    if (res.error) throw new Error("โหลดวิชาที่สอนไม่สำเร็จ: " + res.error.message);
    subjects = pickCoverageSubjects({ subjects: res.data || [], assignedSubjectIds, term: resolvedTerm });
  }

  // ---------- วิชาย่อยอยู่ในบูรณาการตัวไหน ----------
  // ฝ่ายบุคคลเลือกวิชาจากรายการนี้ = ต้นทางของเลขขาดสอนทั้งระบบ
  // 🪤 วิชาแม่เป็นของแอดมิน จึงไม่อยู่ใน subjects ที่เพิ่งโหลดมา ต้องขอชื่อแยก
  const parentBySubjectId = new Map();
  if (subjects.length) {
    // ⚠ ไม่ throw โดยตั้งใจ: ป้ายหายยังจัดคนแทนได้ แต่หน้าล่มแปลว่าเช้านั้นไม่มีใครคุมห้อง
    const linkRes = await sb.from("integration_members")
      .select("integrated_subject_id,member_subject_id")
      .in("member_subject_id", subjects.map(s => s.id));
    if (linkRes.error) console.warn("โหลดวิชาบูรณาการที่เกี่ยวข้องไม่สำเร็จ:", linkRes.error.message);
    const parentIds = [...new Set((linkRes.data || []).map(link => link.integrated_subject_id))];
    if (parentIds.length) {
      const parentRes = await sb.from("subjects").select("id,code,name").in("id", parentIds);
      if (parentRes.error) console.warn("โหลดชื่อวิชาบูรณาการไม่สำเร็จ:", parentRes.error.message);
      const parentById = new Map((parentRes.data || []).map(row => [row.id, row]));
      for (const link of linkRes.data || []) {
        const parent = parentById.get(link.integrated_subject_id);
        if (parent) parentBySubjectId.set(link.member_subject_id,
          { id:parent.id, code:parent.code || null, name:parent.name || "" });
      }
    }
  }

  // ---------- คาบที่จะเติมให้ล่วงหน้า ----------
  // 🔑 ต้องรวมเป็น "คาบต่อวัน" ก่อน แล้วค่อยหาค่าที่พบบ่อยที่สุด
  //    ⛔ ห้ามหา mode จาก periods_covered รายครั้งตรง ๆ — ครูที่เช็คชื่อแยกคาบ
  //       (2 ครั้ง × 1 คาบ ในวันเดียว) จะได้คำแนะนำ 1 คาบ ทั้งที่วันนั้นไม่ได้สอน 2 คาบ
  //       และช่องนี้ถามว่า "วันนั้นไม่ได้สอนกี่คาบ" ⟹ หน่วยต้องเป็นคาบต่อวันเสมอ
  // 🔑 ใช้ mode ไม่ใช่ค่าเฉลี่ย — วิชาที่สอนวันละ 2 คาบเสมอต้องได้ 2 ไม่ใช่ 1.8
  //    ซึ่งเป็นเลขที่กรอกกลับไม่ได้ (ต้องเป็นครึ่งคาบ)
  // 🪤 เสมอกันให้เอาค่าของวันที่ใหม่กว่า — ตารางสอนเปลี่ยนกลางปีได้
  const periodHint = new Map();
  if (subjects.length) {
    const res = await fetchAllRows(() => sb.from("attendance_sessions")
      .select("subject_id,periods_covered,session_date")
      .in("subject_id", subjects.map(s => s.id)));
    // ⚠ ไม่ throw โดยตั้งใจ — นี่เป็นแค่ตัวช่วยกรอก ถ้าพังต้องไม่ล้มทั้งหน้า
    //   เพราะหน้านี้ถูกใช้ตอนเช้าวันที่ครูหายกะทันหัน = เวลาที่ห้ามใช้งานไม่ได้ที่สุด
    //   ฝ่ายบุคคลยังกรอกคาบเองได้ และช่องจะขึ้นชิปเหลืองว่ายังไม่ระบุ
    if (res.error) console.warn("โหลดคาบที่เคยเช็คชื่อไม่สำเร็จ:", res.error.message);

    // ① ยุบเป็นคาบรวมต่อ (วิชา, วัน)
    const perDay = new Map();                       // "subjectId|date" -> คาบรวมของวันนั้น
    for (const row of res.data || []) {
      const p = Number(row.periods_covered) || 0;
      if (!(p > 0)) continue;
      const key = row.subject_id + "|" + row.session_date;
      perDay.set(key, (perDay.get(key) || 0) + p);
    }
    // ② หาค่าที่พบบ่อยที่สุดของแต่ละวิชา
    const bySubject = new Map();
    for (const [key, dayPeriods] of perDay) {
      const [subjectId, date] = key.split("|");
      if (!bySubject.has(subjectId)) bySubject.set(subjectId, new Map());
      const counts = bySubject.get(subjectId);
      const prev = counts.get(dayPeriods) || { n: 0, last: "" };
      counts.set(dayPeriods, { n: prev.n + 1, last: date > prev.last ? date : prev.last });
    }
    for (const [subjectId, counts] of bySubject) {
      const best = [...counts.entries()].sort((a, b) =>
        (b[1].n - a[1].n) || String(b[1].last).localeCompare(String(a[1].last)))[0];
      // ⛔ ค่าที่ไม่ใช่ครึ่งคาบต้องไม่ถูกแนะนำ — ผลรวมของวันอาจได้ 1.5+1 = 2.5 (ผ่าน)
      //    แต่ข้อมูลเพี้ยนอาจให้ 0.3+0.4 ซึ่งกรอกลง DB ไม่ผ่าน constraint แล้วปุ่มจะพัง
      if (best && best[0] > 0 && best[0] <= 12 && (best[0] * 2) % 1 === 0) {
        periodHint.set(subjectId, best[0]);
      }
    }
  }
  if (absentIds.length && year) {
    const res = await sb.from("homeroom_teachers")
      .select("id,year,grade_level,classroom,staff_id")
      .eq("year", year).in("staff_id", absentIds);
    if (res.error) throw new Error("โหลดครูประจำชั้นไม่สำเร็จ: " + res.error.message);
    homerooms = res.data || [];
  }

  const typeByCode = new Map(dutyTypes.map(t => [t.code, t]));
  const subjectLabel = s => [s.code, s.name].filter(Boolean).join(" · ") || "(ไม่มีชื่อวิชา)";

  for (const s of subjects) {
    const person = staff.find(p => p.user_id === s.owner_id);
    const entry = person && absentMap.get(person.id);
    if (!entry) continue;
    entry.items.push({
      kind: "วิชา", key: coverageItemKey("วิชา", s.id), refId: s.id,
      label: subjectLabel(s),
      sub: [s.grade_level, s.term && ("ภาคเรียนที่ " + s.term)].filter(Boolean).join(" · "),
      suggestedPeriods: periodHint.get(s.id) ?? null,
      integratedParent: parentBySubjectId.get(s.id) || null
    });
  }
  for (const h of homerooms) {
    const entry = absentMap.get(h.staff_id);
    if (!entry) continue;
    entry.items.push({
      kind: "ครูประจำชั้น", key: coverageItemKey("ครูประจำชั้น", h.id), refId: h.id,
      label: h.grade_level + "/" + h.classroom, sub: "ปีการศึกษา " + h.year,
      room: { year: h.year, grade_level: h.grade_level, classroom: h.classroom }
    });
  }
  for (const d of duties) {
    const entry = absentMap.get(d.staff_id);
    if (!entry) continue;
    const type = typeByCode.get(d.duty_type);
    const start = String(type?.start_time || "").slice(0, 5);
    entry.items.push({
      kind: "เวร", key: coverageItemKey("เวร", d.duty_type, d.staff_id), refId: d.duty_type,
      label: d.duty_type, sub: start ? start + " น." : "ยังไม่ได้กำหนดเวลา"
    });
  }

  // แถวที่บันทึกไว้แล้วแต่ของต้นทางหายไป (ลบวิชา/ถอดเวรทีหลัง) ต้องยังเห็นบนจอ
  // ไม่งั้นจะมีแถวใน DB ที่ไม่มีใครแก้หรือลบได้เลยผ่านหน้าเว็บ
  for (const row of assignments) {
    const entry = absentMap.get(row.absent_staff_id);
    if (!entry) continue;
    const key = coverageRowKey(row);
    if (entry.items.some(i => i.key === key)) continue;
    entry.items.push({
      kind: row.kind, key, refId: row.subject_id || row.homeroom_id || row.duty_type,
      label: "(รายการเดิมที่ต้นทางถูกลบไปแล้ว)", sub: "ลบรายการนี้ได้ถ้าไม่ใช้แล้ว", orphan: true
    });
  }

  const ORDER = { "วิชา": 0, "ครูประจำชั้น": 1, "เวร": 2 };
  const absentees = [...absentMap.values()].sort((a, b) =>
    a.staff.full_name.localeCompare(b.staff.full_name, "th"));
  for (const entry of absentees) {
    entry.items.sort((a, b) => (ORDER[a.kind] - ORDER[b.kind]) ||
      a.label.localeCompare(b.label, "th"));
  }

  const byKey = new Map();
  for (const row of assignments) {
    const key = coverageRowKey(row);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  // dutyRoster ของทั้งวัน (ไม่ใช่เฉพาะคนที่ไม่มา) — หน้าเว็บต้องรู้ว่าคนแทนมีเวรงานนั้น
  // อยู่ก่อนแล้วหรือเปล่า ไม่งั้นตอนยกเลิกการจัดคนแทนจะเผลอถอดเวรของเขาเองทิ้ง
  return { date: dateStr, year, term: resolvedTerm, staff, staffById, dutyTypes, dutyRoster: duties,
           absentees, assignments, byKey };
}

// แถวเวรที่เกิดจากการจัดคนแทนจะติดโน้ตนำหน้าด้วยคำนี้เสมอ — ใช้เป็นเครื่องหมายว่า
// "แถวนี้ระบบเพิ่มให้" จึงถอดคืนได้เมื่อยกเลิก · แถวที่ครูมีเวรอยู่แล้วจะไม่มีโน้ตนี้
// และต้องไม่ถูกแตะเด็ดขาด (ถอดทิ้ง = เวรจริงของเขาหายไปเงียบ ๆ)
export const COVERAGE_DUTY_NOTE = "มาแทน";
export function isCoverageDutyRow(row) {
  return String(row?.note || "").startsWith(COVERAGE_DUTY_NOTE);
}

// ---------- บันทึก/ลบรายการจัดคนแทน ----------
// ประกอบแถวจาก item + คนแทน ที่นี่ที่เดียว เพื่อให้ check constraint ฝั่ง DB
// (kind ไหนต้องมีคอลัมน์ไหน) กับฝั่งเว็บพูดตรงกันเสมอ
export function buildCoverageRow({ date, item, absentee, substituteStaffId,
                                   worksheetNote, periods, arrangement = "สอนแทน", createdBy }) {
  const row = {
    cover_date: date,
    kind: item.kind,
    subject_id: null, homeroom_id: null, duty_type: null,
    absent_staff_id: absentee.staff.id,
    substitute_staff_id: substituteStaffId,
    arrangement: item.kind === "วิชา" ? arrangement : "สอนแทน",
    source: absentee.source,
    leave_id: absentee.source === "ลา" ? (absentee.leave?.id || null) : null,
    field_duty_id: absentee.source === "ออกปฏิบัติหน้าที่" ? (absentee.fieldDuty?.id || null) : null,
    worksheet_note: item.kind === "วิชา" ? (worksheetNote || null) : null,
    periods: item.kind === "วิชา" ? (periods ?? null) : null,
    created_by: createdBy || null
  };
  if (item.kind === "วิชา") row.subject_id = item.refId;
  else if (item.kind === "ครูประจำชั้น") row.homeroom_id = item.refId;
  else row.duty_type = item.refId;
  return row;
}

export async function createCoverageAssignment(row) {
  const { data, error } = await sb.from("coverage_assignments").insert(row).select().single();
  if (error) throw new Error(error.code === "23505"
    ? "ครูคนนี้ถูกใส่ในวิชานี้ของวันนี้แล้ว"
    : "บันทึกคนแทนไม่สำเร็จ: " + error.message);
  return data;
}
export async function updateCoverageAssignment(id, fields) {
  const { data, error } = await sb.from("coverage_assignments")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", id).select().single();
  if (error) throw new Error(error.code === "23505"
    ? "ครูคนนี้ถูกใส่ในวิชานี้ของวันนี้แล้ว"
    : "แก้ไขคนแทนไม่สำเร็จ: " + error.message);
  return data;
}
export async function deleteCoverageAssignment(id) {
  const { error } = await sb.from("coverage_assignments").delete().eq("id", id);
  if (error) throw new Error("ลบรายการคนแทนไม่สำเร็จ: " + error.message);
}

// รายงาน "ใครถูกขอให้มาแทนบ่อย" — คำถามที่ผู้ใช้ระบุเองว่าต้องตอบได้
export async function getCoverageByRange(from, to) {
  const { data, error } = await sb.from("coverage_assignments")
    .select("*").gte("cover_date", from).lte("cover_date", to).order("cover_date");
  if (error) throw new Error("โหลดประวัติการจัดคนแทนไม่สำเร็จ: " + error.message);
  return data || [];
}

// ---------- ภาพรวมการเงิน ----------
// วันส่งเงินของสัปดาห์: วันทำงานสุดท้ายไม่เกินวันตามกฎ (อ้างอิงปฏิทินงานเดียวกับ dashboard)
export function remitDeadlineFor(dateStr, { workdays, holidays, rules = [] } = {}) {
  if (!dateStr) return dateStr;
  const monday = addDaysStr(dateStr, 1 - isoWeekday(dateStr));
  for (let offset = remitWeekdayFor(dateStr, rules) - 1; offset >= 0; offset--) {
    const date = addDaysStr(monday, offset);
    if (workdays?.get(isoWeekday(date)) === true && !holidays?.has(date)) return date;
  }
  return dateStr;
}

// กฎวันส่งเงินมีวันเริ่มใช้ เพื่อไม่เปลี่ยนผลของสัปดาห์ย้อนหลัง
export function parseRemitWeekdayRules(value) {
  const byDate = new Map();
  for (const part of String(value ?? "").split("|")) {
    const match = /^(\d{4}-\d{2}-\d{2})=([1-5])$/.exec(part.trim());
    if (!match) continue;
    const from = match[1];
    const date = new Date(from + "T00:00:00Z");
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== from) continue;
    byDate.set(from, Number(match[2]));
  }
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([from, weekday]) => ({ from, weekday }));
}

export function remitWeekdayFor(dateStr, rules = []) {
  if (!dateStr) return 5;
  const monday = addDaysStr(dateStr, 1 - isoWeekday(dateStr));
  let latest = "", weekday = 5;
  for (const rule of rules) if (rule.from <= monday && rule.from >= latest) {
    latest = rule.from;
    weekday = rule.weekday;
  }
  return weekday;
}

export function remitWeekdayLabel(weekday) {
  return ["จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์"][weekday - 1] || "ศุกร์";
}

export function summarizeUnremittedRooms({ savingsRows = [], transportRows = [], today, workdays, holidays, rules = [], currentYear } = {}) {
  const groups = new Map();
  const add = (row, kind, dateField) => {
    const amount = kind === "savings" ? computeUnremitted([row]) : computeTransportUnremitted([row]);
    if (amount <= 0) return;
    const key = [row.year, row.grade_level, row.classroom].join("\u0000");
    if (!groups.has(key)) groups.set(key, { year:row.year, grade_level:row.grade_level,
      classroom:row.classroom, savings:0, transport:0, total:0, oldestDate:null,
      overdueAmount:0, dueTodayAmount:0, firstMissedDeadline:null, status:"pending" });
    const group = groups.get(key), date = row[dateField];
    group[kind] += amount;
    group.total += amount;
    if (date && (!group.oldestDate || date < group.oldestDate)) group.oldestDate = date;
    const deadline = remitDeadlineFor(date, { workdays, holidays, rules });
    if (today && deadline < today) {
      group.overdueAmount += amount;
      if (!group.firstMissedDeadline || deadline < group.firstMissedDeadline) group.firstMissedDeadline = deadline;
    } else if (today && deadline === today) group.dueTodayAmount += amount;
  };
  savingsRows.forEach(row => add(row, "savings", "txn_date"));
  transportRows.forEach(row => add(row, "transport", "pay_date"));
  return [...groups.values()].map(group => ({ ...group,
    status:group.overdueAmount > 0 ? "overdue" : group.dueTodayAmount > 0 ? "due-today" : "pending"
  })).sort((a, b) => String(a.oldestDate || "").localeCompare(String(b.oldestDate || "")) ||
    `${a.grade_level}/${a.classroom}`.localeCompare(`${b.grade_level}/${b.classroom}`, "th", { numeric:true }));
}

function financeShortDate(dateStr) {
  return dateStr ? new Intl.DateTimeFormat("th-TH", { day:"numeric", month:"short", timeZone:"Asia/Bangkok" })
    .format(new Date(dateStr + "T00:00:00+07:00")) : "—";
}

export function pickFinanceAlerts({ rooms = [], pendingWithdrawals = [], departedWithBalance = 0, specialOrders = {} } = {}) {
  const alerts = [];
  const overdue = rooms.filter(room => room.overdueAmount > 0);
  if (overdue.length) {
    const latest = overdue.map(room => room.firstMissedDeadline).filter(Boolean).sort().at(-1);
    alerts.push({ kind:"remit-overdue", label:"เลยกำหนดส่ง", tone:"danger", rooms:overdue,
      summary:`${overdue.length} ห้อง · รวม ${formatMoney(overdue.reduce((sum, row) => sum + row.overdueAmount, 0))} · ไม่ส่งเมื่อ ${financeShortDate(latest)}` });
  }
  const pending = pendingWithdrawals.filter(row => row.status === "รอจ่าย");
  if (pending.length) alerts.push({ kind:"withdraw-pending", label:"รอจ่ายเงิน", tone:"amber", rows:pending,
    summary:`คำขอเบิกออมทรัพย์รอจ่าย ${pending.length} ราย · ${formatMoney(pending.reduce((sum, row) => sum + Number(row.amount || 0), 0))}` });
  const departed = Array.isArray(departedWithBalance) ? departedWithBalance.length : Number(departedWithBalance || 0);
  if (departed > 0) alerts.push({ kind:"departed-balance", label:"ปิดบัญชี", tone:"amber",
    summary:`นักเรียนที่ออกแล้วยังมีเงินออม ${departed} คน` });
  const waiting = Number(specialOrders.waiting || 0), arrived = Number(specialOrders.arrived || 0);
  if (waiting || arrived) alerts.push({ kind:"special-order", label:"สั่งพิเศษ", tone:"amber",
    summary:[waiting ? `รอสั่ง ${waiting} ใบ` : "", arrived ? `ของมาแล้วรอส่งมอบ ${arrived} ใบ` : ""].filter(Boolean).join(" · ") });
  const due = rooms.filter(room => room.dueTodayAmount > 0);
  if (due.length) alerts.push({ kind:"remit-due-today", label:"ครบกำหนดวันนี้", tone:"amber", rooms:due,
    summary:`${due.length} ห้อง · รวม ${formatMoney(due.reduce((sum, row) => sum + row.dueTodayAmount, 0))} ต้องส่งภายในวันนี้` });
  return { alerts, countable:alerts.filter(row => row.kind !== "remit-due-today").length };
}

export function formatSpecialOrderSize(order = {}) {
  return [["อก", "chest_cm"], ["เอว", "waist_cm"], ["สะโพก", "hip_cm"], ["ยาว", "length_cm"]]
    .filter(([, key]) => order[key] != null && order[key] !== "")
    .map(([label, key]) => `${label} ${Number(order[key])}`).join(" · ");
}

export function countSpecialOrdersByStatus(orders = []) {
  const counts = { "รอสั่ง":0, "สั่งแล้ว":0, "ของมาแล้ว":0, "ส่งมอบแล้ว":0, "ยกเลิก":0 };
  for (const order of orders) if (Object.hasOwn(counts, order.status)) counts[order.status]++;
  return counts;
}

export function groupSpecialOrdersByItem(orders = [], items = []) {
  const byId = new Map(items.map(item => [item.id, item]));
  const groups = new Map();
  for (const order of orders) {
    if (!groups.has(order.item_id)) groups.set(order.item_id, { item:byId.get(order.item_id) || {id:order.item_id}, orders:[], totalQty:0 });
    const group = groups.get(order.item_id);
    group.orders.push(order);
    group.totalQty += Number(order.qty || 0);
  }
  for (const group of groups.values()) group.orders.sort((a,b) =>
    (GRADE_ORDER.indexOf(a.grade_level) < 0 ? GRADE_ORDER.length : GRADE_ORDER.indexOf(a.grade_level)) -
    (GRADE_ORDER.indexOf(b.grade_level) < 0 ? GRADE_ORDER.length : GRADE_ORDER.indexOf(b.grade_level)) ||
    String(a.classroom || "").localeCompare(String(b.classroom || ""), "th", {numeric:true}) ||
    String(a.student_number || "").localeCompare(String(b.student_number || ""), "th", {numeric:true}));
  return [...groups.values()].sort((a,b) => Number(a.item.sort_order || 0) - Number(b.item.sort_order || 0) ||
    String(a.item.display_name || "").localeCompare(String(b.item.display_name || ""), "th"));
}

export function latestUnitCostAt(moves = [], itemId, atIso = null) {
  const raw = [...moves].filter(move => move.item_id === itemId && ["ยอดยกมา", "รับเข้า"].includes(move.kind) &&
    move.unit_cost != null && Number.isFinite(Number(move.unit_cost)) && (!atIso || move.recorded_at <= atIso))
    .sort((a,b) => String(b.recorded_at || "").localeCompare(String(a.recorded_at || "")) ||
      String(b.id || "").localeCompare(String(a.id || "")))[0]?.unit_cost ?? null;
  return raw == null ? null : Number(raw);
}

export function computeGoodsProfit({ charges = [], payments = [], moves = [], specialOrders = [], items = [], from, to } = {}) {
  const inPeriod = iso => {
    if (!iso) return false;
    const date = new Date(new Date(iso).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return (!from || date >= from) && (!to || date <= to);
  };
  const validPayments = payments.filter(p => !p.voided_at && !p.receipt_voided_at && !p.receipt?.voided_at);
  const paymentsByCharge = new Map();
  for (const payment of validPayments) {
    const list = paymentsByCharge.get(payment.charge_id) || [];
    list.push(payment);
    paymentsByCharge.set(payment.charge_id, list);
  }
  const itemById = new Map(items.map(item => [item.id, item]));
  const orderById = new Map(specialOrders.map(order => [order.id, order]));
  const saleByCharge = new Map();
  const costMovesByItem = new Map();
  for (const move of moves) if (move.kind === "ขาย" && move.charge_id) {
    const previous = saleByCharge.get(move.charge_id);
    if (!previous || String(move.recorded_at).localeCompare(String(previous.recorded_at)) < 0)
      saleByCharge.set(move.charge_id, move);
  }
  for (const move of moves) if (["ยอดยกมา", "รับเข้า"].includes(move.kind)) {
    const list = costMovesByItem.get(move.item_id) || [];
    list.push(move);
    costMovesByItem.set(move.item_id, list);
  }
  const rowsByItem = new Map();
  let zeroPriceCount = 0;
  for (const charge of charges) {
    if (charge.kind !== "ค่าสินค้า" || charge.voided_at) continue;
    const item = itemById.get(charge.item_id) || { id: charge.item_id, display_name: "ไม่พบสินค้า", group_name: "ไม่ระบุกลุ่ม", sort_order: 999999 };
    const key = item.id || `missing:${charge.id}`;
    let row = rowsByItem.get(key);
    if (!row) {
      row = { item, isSpecial: Boolean(item.special_order || charge.special_order_id), qtyPaidFull: 0,
        revenue: 0, cost: 0, profit: 0, marginPct: null, revenueUnknownCost: 0, outstanding: 0 };
      rowsByItem.set(key, row);
    }
    const amount = Number(charge.amount || 0);
    const qty = Number(charge.qty ?? 1);
    const paid = (paymentsByCharge.get(charge.id) || []).sort((a,b) =>
      String(a.paid_at || "").localeCompare(String(b.paid_at || "")) || String(a.id || "").localeCompare(String(b.id || "")));
    const totalPaid = paid.reduce((sum,p) => sum + Number(p.amount || 0), 0);
    row.outstanding += Math.max(0, amount - totalPaid);
    if (amount === 0) {
      if (inPeriod(charge.created_at)) zeroPriceCount++;
      continue;
    }
    let unitCost = null;
    if (charge.special_order_id) {
      const raw = orderById.get(charge.special_order_id)?.unit_cost;
      if (raw != null && Number.isFinite(Number(raw))) unitCost = Number(raw);
    } else {
      const saleAt = saleByCharge.get(charge.id)?.recorded_at || charge.created_at;
      const raw = latestUnitCostAt(costMovesByItem.get(charge.item_id) || [], charge.item_id, saleAt);
      if (raw != null) unitCost = Number(raw);
    }
    let cumulative = 0;
    for (const payment of paid) {
      const amountPaid = Number(payment.amount || 0);
      const before = cumulative;
      cumulative += amountPaid;
      if (!inPeriod(payment.paid_at)) continue;
      if (unitCost == null) row.revenueUnknownCost += amountPaid;
      else {
        row.revenue += amountPaid;
        const paymentCost = unitCost * qty * amountPaid / amount;
        row.cost += paymentCost;
      }
      if (before < amount - 0.000001 && cumulative >= amount - 0.000001)
        row.qtyPaidFull += qty;
    }
  }
  const rows = [...rowsByItem.values()].map(row => ({
    ...row, profit: row.revenue - row.cost,
    marginPct: row.revenue ? (row.revenue - row.cost) / row.revenue * 100 : null
  })).sort((a,b) => Number(a.item.sort_order || 0) - Number(b.item.sort_order || 0) ||
    String(a.item.display_name || "").localeCompare(String(b.item.display_name || ""), "th"));
  const totals = { revenue:0, cost:0, profit:0, marginPct:null, revenueUnknownCost:0, outstanding:0 };
  for (const row of rows) for (const key of ["revenue", "cost", "revenueUnknownCost", "outstanding"])
    totals[key] += row[key];
  totals.profit = totals.revenue - totals.cost;
  totals.marginPct = totals.revenue ? totals.profit / totals.revenue * 100 : null;
  return { rows, totals, zeroPriceCount };
}


export function summarizeFinanceDay({ savingsRows = [], transportRows = [], feeRows = [] } = {}) {
  const deposits = savingsRows.filter(row => row.kind === "ฝาก");
  const byOtherMethod = {}, byMethod = {}, receipts = new Set();
  let cash = 0, feeAmount = 0;
  for (const row of transportRows) {
    const amount = Number(row.amount || 0);
    if (row.method === "เงินสด") cash += amount;
    else byOtherMethod[row.method || "อื่น ๆ"] = (byOtherMethod[row.method || "อื่น ๆ"] || 0) + amount;
  }
  for (const row of feeRows) {
    if (row.voided_at || row.receipt_voided_at) continue;
    const amount = Number(row.amount || 0);
    feeAmount += amount;
    byMethod[row.method || "อื่น ๆ"] = (byMethod[row.method || "อื่น ๆ"] || 0) + amount;
    if (row.receipt_id) receipts.add(row.receipt_id);
  }
  return { savings:{ amount:deposits.reduce((sum, row) => sum + Number(row.amount || 0), 0), count:deposits.length },
    transport:{ cash, byOtherMethod, count:transportRows.length },
    fee:{ amount:feeAmount, receipts:receipts.size, byMethod } };
}

export function summarizeFinanceWeek({ savingsRows = [], transportRows = [], feeRows = [], dates = [] } = {}) {
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone:"Asia/Bangkok", year:"numeric", month:"2-digit", day:"2-digit" });
  const thaiDate = value => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(value)).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  return dates.map(date => ({ date, ...summarizeFinanceDay({
    savingsRows:savingsRows.filter(row => row.txn_date === date),
    transportRows:transportRows.filter(row => row.pay_date === date),
    feeRows:feeRows.filter(row => row.paid_at && thaiDate(row.paid_at) === date)
  }) }));
}

// ---------- ประเมินครู 360° (สูตรกลาง) ----------
export function evalRound2(x) {
  if (x == null || !Number.isFinite(Number(x))) return null;
  return Math.round(Number((Number(x) * 100).toPrecision(12))) / 100;
}

export function suggestAttendanceScore(count, autoRule) {
  if (count == null || count === "" || !Number.isFinite(Number(count))) return null;
  for (const band of autoRule?.bands || []) {
    if (band.max == null || Number(count) <= Number(band.max)) return Number(band.score);
  }
  return null;
}

export function evalScaleMax(rules) {
  const scores = rules?.scale?.map(row => Number(row.score)).filter(Number.isFinite) || [];
  return scores.length ? Math.max(...scores) : 5;
}

export function evalStarStatus(value, rules, kind, recheck = null) {
  const score = evalRound2(value);
  if (score == null) return { fail:false, recheck:null };
  if (score <= Number(rules.star_fail_max)) return { fail:true, recheck:null };
  const policy = rules.star_recheck;
  if (policy && (policy.kinds || []).includes(kind) && score < Number(policy.below)) {
    if (!recheck) return { fail:false, recheck:{ status:"pending" } };
    return { fail:recheck.outcome === "fail", recheck:{ status:recheck.outcome,
      method:recheck.method, checked_on:recheck.checked_on } };
  }
  return { fail:false, recheck:null };
}

export function evalFormWeights(form) {
  const sections = Object.fromEntries((form?.sections || [])
    .filter(section => !["self", "parent_survey"].includes(section.kind))
    .map(section => [section.code, Number(section.weight)]));
  const split = form?.rules?.homeroom_split;
  return split ? { sections, parent:Number(split.parent_weight), min_percent:Number(split.min_percent) } : { sections };
}

function evalWeightObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function sameEvalWeightKeys(a, b) {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(b).every(key => Object.hasOwn(a, key));
}

export function evalWeightsMatch(a, b) {
  return evalWeightObject(a) && evalWeightObject(a.sections) && sameEvalWeightKeys(a, b) &&
    sameEvalWeightKeys(a.sections, b.sections) &&
    Object.keys(b.sections).every(code => a.sections[code] === b.sections[code]) &&
    a.parent === b.parent && a.min_percent === b.min_percent;
}

export function evalWeightsProblems(form, weights) {
  const base = evalFormWeights(form);
  if (evalWeightsMatch(weights, base)) return [];
  if (!evalWeightObject(weights) || !evalWeightObject(weights.sections))
    return [{ field:"sum", message:"รูปแบบน้ำหนักคะแนนไม่ถูกต้อง" }];
  if (!sameEvalWeightKeys(weights, base) || !sameEvalWeightKeys(weights.sections, base.sections))
    return [{ field:"sum", message:"น้ำหนักคะแนนไม่ตรงกับส่วนในแบบประเมิน" }];
  const problems = [];
  const add = (field, message) => problems.push({ field, message });
  const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  let sum = 0;
  let numeric = true;
  for (const [code, value] of Object.entries(weights.sections)) {
    if (!inRange(value, 5, 85)) add(code, "กรอกจำนวนเต็ม 5 ถึง 85%");
    numeric &&= Number.isFinite(value);
    sum += Number.isFinite(value) ? value : 0;
  }
  if (numeric && sum !== 100) {
    const difference = Math.round((100 - sum) * 1e8) / 1e8;
    add("sum", difference > 0 ? `ขาดอีก ${difference}%` : `เกินไป ${-difference}%`);
  }
  if (Object.hasOwn(base, "parent")) {
    const part = weights.sections[form.rules.homeroom_split.section];
    const max = Number.isInteger(part) && part >= 5 && part <= 85 ? part - 1 : null;
    if (!inRange(weights.parent, 0, max ?? 84))
      add("parent", `กรอกจำนวนเต็ม 0 ถึง ${max ?? 84}% และน้อยกว่าน้ำหนักส่วนที่ ${form.rules.homeroom_split.section}`);
    if (!inRange(weights.min_percent, 10, 100)) add("min_percent", "กรอกจำนวนเต็ม 10 ถึง 100%");
  }
  return problems;
}

export function applyEvalRoundWeights(form, round) {
  const weights = round?.weights;
  if (weights == null) return form;
  if (evalWeightsProblems(form, weights).length)
    throw new Error("น้ำหนักคะแนนของรอบไม่ตรงกับฉบับแบบประเมิน กรุณาโหลดรอบใหม่และตรวจสอบ");
  const split = form.rules?.homeroom_split;
  return { ...form,
    sections:form.sections.map(section => Object.hasOwn(weights.sections, section.code)
      ? { ...section, weight:weights.sections[section.code] } : section),
    ...(split ? { rules:{ ...form.rules, homeroom_split:{ ...split,
      section_weight:weights.sections[split.section] - weights.parent,
      parent_weight:weights.parent, min_percent:weights.min_percent } } } : {})
  };
}

export function evalParentUnscoredText({ respondents, students } = {}) {
  const count = respondents != null && students > 0 ? `ผู้ปกครองตอบ ${respondents} จาก ${students} คน · ` : "";
  return count + "ผลผู้ปกครองใช้เป็นข้อมูลประกอบ ไม่คิดคะแนน";
}

export function evalHomeroomSplit({ form, target, parentResult }) {
  const rule = form?.rules?.homeroom_split;
  if (!rule || !form.sections?.some(section => section.kind === "parent_survey" &&
    section.code === rule.parent_section)) return null;
  const rooms = target?.homeroom_rooms;
  const students = Number(target?.homeroom_students ?? 0);
  const respondents = parentResult ? Number(parentResult.respondents) : null;
  const minPercent = Number(rule.min_percent);
  const percent = students > 0 && respondents != null ? Math.floor(respondents * 100 / students) : 0;
  const parentWeight = Number(rule.parent_weight);
  const state = rooms?.length === 0 ? "none" : parentWeight === 0 ? "unscored" :
    rooms == null ? "unknown" : !parentResult ? "missing" :
    students > 0 && respondents * 100 >= students * minPercent ? "counted" : "below";
  return { state, respondents, students, percent, minPercent, sectionCode:rule.section,
    sectionWeight:Number(rule.section_weight), parentCode:rule.parent_section, parentWeight };
}

export function evalSection4Check(section, variant, entry, rules, rechecks = [], kind = "summary_entry") {
  const numeric = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const avg = numeric(entry?.avg_score);
  const complete = Boolean(variant && entry?.variant_code === variant.code && avg != null &&
    (variant.star_items || []).every(item => numeric(entry.star_values?.[item.code]) != null));
  const avgPass = complete ? section.min_avg == null || avg >= Number(section.min_avg) : false;
  const statuses = complete ? (variant.star_items || []).map(item => ({ code:item.code,
    ...evalStarStatus(entry.star_values[item.code], rules, kind,
      rechecks.find(row => row.star_code === item.code)) })) : [];
  const starFails = statuses.filter(row => row.fail).map(row => row.code);
  const pendingStars = statuses.filter(row => row.recheck?.status === "pending").map(row => row.code);
  return { complete, pass:complete && avgPass && !starFails.length && !pendingStars.length,
    avgPass, starFails, ...(rules.star_recheck ? { pendingStars } : {}) };
}

export function evalAssignmentProblems({ form, round, targets = [], assignments = [] }) {
  if (!targets.length) return [{ targetId:null, message:"ยังไม่มีครูในรอบนี้" }];
  const problems = [];
  const sections = form?.sections || [];
  const byKind = kind => sections.filter(section => section.kind === kind);
  const minPeer = Number(form?.rules?.min_raters?.peer);
  const maxPeer = Number(form?.rules?.max_raters?.peer ?? 3);
  for (const target of targets) {
    const mine = assignments.filter(row => row.target_id === target.id);
    const add = message => problems.push({ targetId:target.id, message });
    if (byKind("summary_entry").length && !target.variant_code) add("ยังไม่ได้เลือกแบบส่วนที่ 4");
    for (const section of byKind("committee")) {
      const rows = mine.filter(row => row.section_code === section.code);
      if (rows.length !== 1 || rows[0]?.rater_staff_id !== round.director_staff_id)
        add(`ส่วน ${section.code}: ต้องมีแบบของ ผอ. ของรอบ 1 คน`);
    }
    for (const section of byKind("dept_head")) {
      const rows = mine.filter(row => row.section_code === section.code);
      if (rows.length < 1) add(`ส่วน ${section.code}: ยังไม่ได้จัดหัวหน้าฝ่ายผู้ประเมิน`);
    }
    const deptIds = new Set(byKind("dept_head").flatMap(section => mine
      .filter(row => row.section_code === section.code).map(row => row.rater_staff_id)));
    for (const section of byKind("peer")) {
      const rows = mine.filter(row => row.section_code === section.code);
      if (rows.length < minPeer || rows.length > maxPeer)
        add(`ส่วน ${section.code}: เพื่อนครูต้องมี ${minPeer}–${maxPeer} คน (ตอนนี้ ${rows.length} คน)`);
      if (rows.some(row => row.rater_staff_id === round.director_staff_id || deptIds.has(row.rater_staff_id)))
        add(`ส่วน ${section.code}: เพื่อนครูต้องไม่ซ้ำ ผอ. หรือหัวหน้าฝ่าย`);
    }
    for (const section of byKind("self")) {
      const rows = mine.filter(row => row.section_code === section.code);
      if (rows.length !== 1 || rows[0]?.rater_staff_id !== target.staff_id)
        add(`ส่วน ${section.code}: ยังไม่มีแบบประเมินตนเองของครู`);
    }
    for (const section of sections.filter(section => !["summary_entry", "parent_survey"].includes(section.kind))) {
      const rows = mine.filter(row => row.section_code === section.code);
      if (new Set(rows.map(row => row.rater_staff_id)).size !== rows.length)
        add(`ส่วน ${section.code}: ผู้ประเมินคนเดียวกันซ้ำในส่วนเดียว`);
      if (section.kind !== "self" && rows.some(row => row.rater_staff_id === target.staff_id))
        add(`ส่วน ${section.code}: ครูผู้รับการประเมินประเมินตัวเองไม่ได้`);
    }
  }
  return problems;
}

export function evalDeptHeadsFor(staffList, positionsSetting, targetStaffId) {
  const positions = new Set(String(positionsSetting || "").split(",").map(value => value.trim()).filter(Boolean));
  if (!positions.size) return [];
  return [...new Set((staffList || []).filter(row => row.id !== targetStaffId &&
    String(row.staff_position || "").split("·").some(value => positions.has(value.trim())))
    .map(row => row.id))];
}

export function buildEvalAttendanceSnapshot(summary, autoRule, round) {
  const late = Number(summary.late || 0), absent = Number(summary.absent || 0);
  return {
    late, absent, permitted:Number(summary.permitUsed || 0), count:late + absent,
    late_dates:(summary.rows || []).filter(row => row.status === "late").map(row => row.date).sort(),
    absent_dates:(summary.rows || []).filter(row => row.status === "absent").map(row => row.date).sort(),
    suggested_score:suggestAttendanceScore(late + absent, autoRule),
    period_from:round.period_from, period_to:round.period_to
  };
}

export function computeEvalResult({ form, target, assignments = [], responses = [], section4 = null,
                                    parentResult = null, roundNo, history = {}, rechecks = [] }) {
  const rules = form.rules || {};
  const split = evalHomeroomSplit({ form, target, parentResult });
  const sections = [], stars = [], deficiencies = [], missing = [], warnings = [], reasons = [], pendingRechecks = [];
  const scoreNumber = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const responseByAssignment = new Map();
  for (const row of responses) {
    if (!responseByAssignment.has(row.assignment_id)) responseByAssignment.set(row.assignment_id, new Map());
    responseByAssignment.get(row.assignment_id).set(row.item_id, scoreNumber(row.score));
  }
  const knownCodes = new Set();
  let self = null;

  for (const section of form.sections || []) {
    const sectionCode = String(section.code);
    const weight = split?.state === "counted" && sectionCode === split.sectionCode ?
      split.sectionWeight : Number(section.weight);
    const minAvg = scoreNumber(section.min_avg);
    const sectionDeficiency = `ส่วน${sectionCode}`;
    if (section.kind === "parent_survey") {
      if (split?.parentCode !== sectionCode || split.state === "none") continue;
      const { state, respondents, students, percent, minPercent } = split;
      const parent = { state, respondents, students, percent, minPercent };
      const variant = section.variants?.[0];
      const row = { code:sectionCode, title:section.title, kind:section.kind, weight:0, minAvg,
        avg:null, weighted:null, pass:null, raterCount:0, domains:[], items:[], parent,
        variant:variant ? { code:variant.code, title:variant.title } : undefined };
      sections.push(row);

      if (state === "unknown") missing.push(`ส่วนที่ ${sectionCode}: ยังไม่ได้ดึงห้องประจำชั้น`);
      if (state === "missing") missing.push(`ส่วนที่ ${sectionCode}: ยังไม่คีย์ผลแบบสอบถามผู้ปกครอง`);
      // การดึงห้องใหม่อาจทำให้จำนวนผู้ตอบที่เคยบันทึกเกินจำนวนนักเรียน
      if (["counted", "below"].includes(state) && respondents > students) {
        missing.push(`ส่วนที่ ${sectionCode}: ผู้ตอบมากกว่าจำนวนนักเรียนหลังดึงห้องใหม่ กรุณาแก้ผลผู้ปกครอง`);
        continue;
      }
      if (state === "below" || state === "unscored") {
        row.avg = respondents > 0 ? evalRound2(parentResult.avg_score) : null;
        parent.star_values = respondents > 0 ? parentResult.star_values : {};
      }
      if (state !== "counted") continue;

      const values = Object.fromEntries((variant?.star_items || []).map(item =>
        [item.code, evalRound2(parentResult.star_values?.[item.code])]));
      const entry = { variant_code:variant?.code, avg_score:evalRound2(parentResult.avg_score), star_values:values };
      const check = evalSection4Check(section, variant, entry, rules, rechecks, section.kind);
      row.weight = split.parentWeight;
      knownCodes.add(sectionDeficiency);
      for (const star of variant?.star_items || []) knownCodes.add(`★${star.code}`);
      if (!check.complete) {
        missing.push(`ส่วนที่ ${sectionCode}: ค่าเฉลี่ยหรือค่า ★ ไม่ครบ`);
        continue;
      }
      row.avg = entry.avg_score;
      row.weighted = evalRound2(row.avg * row.weight / 100);
      row.pass = !check.avgPass || check.starFails.length ? false : check.pendingStars?.length ? null : true;
      if (!check.avgPass) deficiencies.push(sectionDeficiency);
      for (const star of variant.star_items || []) {
        const value = values[star.code];
        const { fail, recheck } = evalStarStatus(value, rules, section.kind,
          rechecks.find(item => item.star_code === star.code));
        stars.push({ code:star.code, label:star.label, value, fail, recheck });
        if (recheck?.status === "pending") pendingRechecks.push({ code:star.code, label:star.label, value });
        if (fail) deficiencies.push(`★${star.code}`);
      }
      continue;
    }
    const submitted = assignments.filter(a => String(a.section_code) === sectionCode && a.status === "submitted");
    const raterCount = submitted.length;
    const domains = [], items = [];
    let avg = null, weighted = null, pass = null, completeSection = true;
    let sectionStarFail = false, sectionStarPending = false;
    if (minAvg != null) knownCodes.add(sectionDeficiency);

    if (section.kind === "summary_entry") {
      const variant = (section.variants || []).find(v => v.code === target?.variant_code);
      const check = evalSection4Check(section, variant, section4, rules, rechecks);
      completeSection = check.complete;
      avg = completeSection ? scoreNumber(section4.avg_score) : null;
      if (!completeSection) missing.push(`ส่วนที่ ${sectionCode}: ยังไม่คีย์ผลหรือค่า ★ ไม่ครบ`);
      if (completeSection) {
        for (const star of variant.star_items || []) {
          const value = scoreNumber(section4.star_values[star.code]);
          const { fail, recheck } = evalStarStatus(value, rules, section.kind,
            rechecks.find(row => row.star_code === star.code));
          stars.push({ code:star.code, label:star.label, value, fail, recheck });
          if (recheck?.status === "pending") pendingRechecks.push({ code:star.code, label:star.label, value });
          if (fail) deficiencies.push(`★${star.code}`);
        }
        weighted = evalRound2(avg * weight / 100);
        pass = !check.avgPass || check.starFails.length ? false : check.pendingStars?.length ? null : true;
        if ((!check.avgPass || check.starFails.length) && minAvg != null) deficiencies.push(sectionDeficiency);
      }
      for (const star of variant?.star_items || []) knownCodes.add(`★${star.code}`);
      sections.push({ code:sectionCode, title:section.title, kind:section.kind, weight,
        avg, weighted, minAvg, pass, raterCount, domains, items,
        variant:variant ? { code:variant.code, title:variant.title,
          ...(completeSection && section4.respondents != null ? { respondents:Number(section4.respondents) } : {}) } : undefined });
      continue;
    }

    const assigned = assignments.filter(a => String(a.section_code) === sectionCode).length;
    const required = section.kind === "peer" ? Number(rules.min_raters?.peer) :
      section.kind === "dept_head" ? assigned : 1;
    if (section.kind === "dept_head" && !assigned) {
      completeSection = false;
      missing.push(`ส่วนที่ ${sectionCode}: ยังไม่ได้จัดหัวหน้าฝ่าย`);
    } else if (section.kind !== "self" && raterCount !== required &&
        (section.kind !== "peer" || raterCount < required)) {
      completeSection = false;
      missing.push(`ส่วนที่ ${sectionCode}: ส่งแล้ว ${raterCount} จาก ${required} คน`);
    }
    if (section.kind === "self" && !raterCount) {
      self = null;
      completeSection = false;
    }
    const enoughRaters = completeSection;

    for (const domain of section.domains || []) {
      const domainCode = String(domain.code), domainItems = [];
      const domainMin = scoreNumber(domain.min_avg);
      if (domainMin != null) knownCodes.add(domainCode);
      for (const item of domain.items || []) {
        const code = `${domainCode}(${item.no})`;
        if (item.is_star) knownCodes.add(`★${code}`);
        const values = submitted.map(a => responseByAssignment.get(a.id)?.get(item.id));
        const valid = enoughRaters && values.length > 0 && values.every(value => value != null);
        const value = valid ? (["peer", "dept_head"].includes(section.kind) ?
          evalRound2(values.reduce((sum, score) => sum + score, 0) / values.length) : values[0]) : null;
        if (completeSection && !valid) completeSection = false;
        const itemResult = { itemId:item.id, code, text:item.text, value, isStar:Boolean(item.is_star) };
        domainItems.push(itemResult);
        items.push(itemResult);
      }
      const values = domainItems.map(item => item.value);
      const domainComplete = values.length > 0 && values.every(value => value != null);
      const domainAvg = domainComplete ? evalRound2(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
      const domainWeighted = domainAvg == null ? null : evalRound2(domainAvg * Number(domain.weight) / 100);
      let domainPass = domainAvg == null ? null : domainMin == null || domainAvg >= domainMin;
      if (domainAvg != null && section.kind !== "self") {
        for (const item of domainItems.filter(item => item.isStar)) {
          const { fail, recheck } = evalStarStatus(item.value, rules, section.kind,
            rechecks.find(row => row.star_code === item.code));
          stars.push({ code:item.code, label:item.text, value:item.value, fail, recheck });
          if (recheck?.status === "pending") {
            pendingRechecks.push({ code:item.code, label:item.text, value:item.value });
            sectionStarPending = true;
            if (domainPass === true) domainPass = null;
          }
          if (fail) {
            deficiencies.push(`★${item.code}`);
            if (domainMin != null) domainPass = false;
            else sectionStarFail = true;
          }
        }
        if (domainPass === false && domainMin != null) deficiencies.push(domainCode);
      }
      domains.push({ code:domainCode, title:domain.title, weight:Number(domain.weight),
        avg:domainAvg, weighted:domainWeighted, minAvg:domainMin, pass:domainPass,
        showStar:Boolean(domain.show_star) });
    }
    if (section.kind === "self") {
      self = raterCount ? { items:items.map(item => ({ itemId:item.itemId, text:item.text, value:item.value })) } : null;
    } else {
      if (completeSection && domains.every(domain => domain.weighted != null)) {
        avg = evalRound2(domains.reduce((sum, domain) => sum + domain.weighted, 0));
        weighted = evalRound2(avg * weight / 100);
        const actuallyFails = (minAvg != null && avg < minAvg) || domains.some(domain => domain.pass === false) || sectionStarFail;
        pass = actuallyFails ? false : sectionStarPending ? null : true;
        if (minAvg != null && actuallyFails) deficiencies.push(sectionDeficiency);
      } else if (!missing.some(label => label.startsWith(`ส่วนที่ ${sectionCode}:`))) {
        missing.push(`ส่วนที่ ${sectionCode}: คะแนนรายข้อไม่ครบ`);
      }
    }
    sections.push({ code:sectionCode, title:section.title, kind:section.kind, weight,
      avg, weighted, minAvg, pass, raterCount, domains, items });
  }

  const complete = missing.length === 0;
  const activeCodes = new Set(stars.filter(row => row.recheck).map(row => row.code));
  const staleRechecks = rechecks.filter(row => !activeCodes.has(row.star_code)).map(row => row.star_code);
  const total = complete ? evalRound2(sections.filter(section => section.weight > 0)
    .reduce((sum, section) => sum + section.weighted, 0)) : null;
  const level = total == null ? null :
    (rules.level_bands || []).find(band => total >= Number(band.min))?.label || null;
  let suggested = null;
  if (!complete) reasons.push(...missing);
  else if (roundNo === 1) {
    if (total >= Number(rules.round1.pass_min) && !deficiencies.length) suggested = "pass";
    else if (total < Number(rules.round1.watch_min)) suggested = "watch_strict";
    else suggested = "watch";
  } else if (roundNo === 2) {
    const current = new Set(deficiencies);
    const repeated = previous => (previous?.deficiencies || []).some(code => knownCodes.has(code) && current.has(code));
    for (const [previous, label] of [[history.round1, "รอบ 1"], [history.prevYear, "ปีก่อน"]]) {
      for (const code of previous?.deficiencies || []) {
        if (!knownCodes.has(code)) warnings.push(`เทียบกับ${label} ไม่ได้: ${code}`);
      }
    }
    if (total < Number(rules.round2.not_renew_below) ||
        (["watch", "watch_strict"].includes(history.round1?.final) && repeated(history.round1)) ||
        (history.prevYear?.final === "renew_conditional" && repeated(history.prevYear)) ||
        history.redFlagConfirmed) suggested = "not_renew";
    else if (total >= Number(rules.round2.renew_min) && !deficiencies.length) suggested = "renew";
    else suggested = "renew_conditional";
  }
  if (pendingRechecks.length) {
    suggested = null;
    for (const row of pendingRechecks) reasons.push(`★ ${row.code} ค่าเฉลี่ย ${row.value.toFixed(2)} อยู่ช่วงตรวจเพิ่ม — ต้องบันทึกผลตรวจสอบก่อนสรุปผล`);
  }
  if (suggested === "pass") reasons.push("คะแนนรวมผ่านเกณฑ์และไม่มีข้อบกพร่อง");
  if (suggested === "watch") reasons.push("คะแนนรวมหรือข้อบกพร่องยังไม่ผ่านเกณฑ์รอบ 1");
  if (suggested === "watch_strict") reasons.push("คะแนนรวมต่ำกว่าเกณฑ์เฝ้าระวังเข้มข้น");
  if (suggested === "renew") reasons.push("คะแนนรวมผ่านเกณฑ์และไม่มีข้อบกพร่อง");
  if (suggested === "renew_conditional") reasons.push("ยังไม่เข้าเกณฑ์ต่อสัญญาปกติ");
  if (suggested === "not_renew") {
    if (total < Number(rules.round2.not_renew_below)) reasons.push("คะแนนรวมต่ำกว่าเกณฑ์ไม่ต่อสัญญา");
    if (["watch", "watch_strict"].includes(history.round1?.final) &&
        (history.round1?.deficiencies || []).some(code => deficiencies.includes(code))) reasons.push("ข้อบกพร่องจากรอบ 1 ยังไม่แก้ไข");
    if (history.prevYear?.final === "renew_conditional" &&
        (history.prevYear?.deficiencies || []).some(code => deficiencies.includes(code))) reasons.push("ข้อบกพร่องจากปีก่อนยังไม่แก้ไข");
    if (history.redFlagConfirmed) reasons.push("มี Red Flag ที่ยืนยันแล้ว");
  }
  return { formCode:form.code, roundNo, complete, missing, sections, stars, total, level,
    deficiencies, suggested, reasons, warnings, self, pendingRechecks, staleRechecks };
}

export const evalDecisionIsStale = target => !!target?.inputs_changed_at;

export function evalPublishedView(result, decision, round) {
  if (round?.status !== "published" || !decision?.computed) return null;
  const { total, level } = decision.computed;
  const deficiencies = decision.deficiencies || [];
  const sameDeficiencies = new Set(deficiencies);
  const liveDeficiencies = new Set(result.deficiencies);
  const differs = total !== result.total || level !== result.level ||
    sameDeficiencies.size !== liveDeficiencies.size || [...sameDeficiencies].some(code => !liveDeficiencies.has(code));
  return { total, level, deficiencies, differs };
}

export function evalDecisionSnapshot(result) {
  const snapshot = JSON.parse(JSON.stringify(result));
  for (const section of snapshot.sections || []) {
    delete section.raterCount;
    if (section.parent && section.parent.state !== "counted") {
      delete section.avg;
      delete section.parent.star_values;
      if (snapshot.staleRechecks)
        snapshot.staleRechecks = snapshot.staleRechecks.filter(code => !code.startsWith(section.code + "("));
    }
  }
  for (const star of snapshot.stars || []) if (star.recheck) delete star.recheck.note;
  delete snapshot.self;
  delete snapshot.suggested;
  delete snapshot.reasons;
  delete snapshot.warnings;
  return snapshot;
}

// เทียบเฉพาะส่วนที่ผู้ปกครองมีผลต่อใบลงนามและผลที่ครูจะเห็น
export function evalParentDecisionMatches(form, live, confirmed) {
  const split = evalHomeroomSplit({ form });
  if (!split) return true;
  if (split.state === "unscored") {
    const weight = result => result.sections.find(row => row.code === split.sectionCode)?.weight;
    const parentWeight = result => result.sections.find(row => row.code === split.parentCode)?.weight ?? 0;
    return live.complete && weight(live) === weight(confirmed) && parentWeight(confirmed) === 0;
  }
  const codes = form.sections.find(row => row.code === split.parentCode)?.variants?.[0]?.star_items || [];
  const values = result => {
    const section = result.sections.find(row => row.code === split.parentCode);
    const parent = section?.parent;
    const weight = result.sections.find(row => row.code === split.sectionCode)?.weight;
    return [weight, parent?.state, parent?.respondents, parent?.students, parent?.percent, parent?.minPercent,
      section?.weighted, section?.pass,
      ...(parent?.state === "counted" ? [section.avg, ...codes.map(({ code }) => {
        const star = result.stars.find(row => row.code === code);
        return [star?.value, star?.fail, star?.recheck?.status, star?.recheck?.method, star?.recheck?.checked_on];
      })] : [])];
  };
  return live.complete && JSON.stringify(values(live)) === JSON.stringify(values(confirmed));
}

export function evalDecisionOptions(roundNo) {
  return Number(roundNo) === 2 ? [
    { value:"renew", label:"ต่อสัญญาจ้าง" },
    { value:"renew_conditional", label:"ต่อสัญญาจ้างแบบมีเงื่อนไข (แนบ IDP)" },
    { value:"not_renew", label:"ไม่ต่อสัญญาจ้างเมื่อครบกำหนด" }
  ] : [
    { value:"pass", label:"ผ่าน" },
    { value:"watch", label:"เฝ้าระวัง" },
    { value:"watch_strict", label:"เฝ้าระวังเข้มข้น" }
  ];
}

export function evalDecisionLabel(value) {
  return [...evalDecisionOptions(1), ...evalDecisionOptions(2)]
    .find(option => option.value === value)?.label || "ยังไม่ยืนยัน";
}

export function addWorkingDays(dateStr, n, holidays = new Set()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return null;
  let date = dateStr;
  for (let count = 0; count < Number(n);) {
    date = addDaysStr(date, 1);
    if (isoWeekday(date) <= 5 && !holidays.has(date)) count++;
  }
  return date;
}

export function evalThaiDateStr(timestamp) {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : toDateStr(new Date(date.getTime() + 7 * 60 * 60_000));
}

export function evalItemRequirement({ item, sectionKind, score, evidence, rules = {}, snapshot = null }) {
  const suggested = item?.auto_rule && snapshot ? snapshot.suggested_score ?? null : null;
  const scored = score != null && score !== "" && Number.isFinite(Number(score));
  const low = scored && sectionKind !== "self" && Number(score) <= Number(rules.evidence_required_max);
  const differs = scored && suggested != null && Number(score) !== Number(suggested);
  const needsEvidence = Boolean(low || differs);
  const missing = needsEvidence && !String(evidence || "").trim();
  const reason = !missing ? null : differs ?
    `คะแนนต่างจากที่ระบบเสนอ (${suggested}) ต้องระบุเหตุผล` :
    `ให้คะแนน ≤ ${rules.evidence_required_max} ต้องระบุหลักฐาน เหตุการณ์ หรือวันที่`;
  return { needsEvidence, reason, suggested };
}

export function evalFillProgress({ section, responses = [], rules = {}, snapshot = null }) {
  const byId = new Map(responses.map(row => [row.item_id, row]));
  const byDomain = (section?.domains || []).map(domain => {
    const items = domain.items || [];
    return { code:domain.code, total:items.length, answered:items.filter(item => {
      const score = byId.get(item.id)?.score;
      return score != null && score !== "";
    }).length };
  });
  const items = (section?.domains || []).flatMap(domain => domain.items || []);
  const invalid = items.filter(item => {
    const row = byId.get(item.id);
    return item.auto_rule && !snapshot || row?.score != null &&
      evalItemRequirement({ item, sectionKind:section.kind, score:row.score,
        evidence:row.evidence, rules, snapshot }).reason;
  }).map(item => item.id);
  const total = items.length, answered = byDomain.reduce((sum, row) => sum + row.answered, 0);
  return { total, answered, invalid, canSubmit:total > 0 && answered === total && invalid.length === 0, byDomain };
}

export function evalSelfDueDate(round, rules = {}) {
  if (!round?.eval_date || !Number.isFinite(Number(rules.self_due_days_before))) return null;
  const date = new Date(`${round.eval_date}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() - Number(rules.self_due_days_before));
  return date.toISOString().slice(0, 10);
}

// กำหนดตาม "ขั้นตอนเมื่อพบ Red Flag" ในแบบ v4.0 — ตัวเลขวันทำการอยู่ใน days (ไม่ hardcode ในหน้าเว็บ)
// committee: ตั้งกรรมการภายใน 3 วันทำการนับจากวันรับแจ้ง · statement: ชี้แจงภายใน 3 วันทำการนับจากวันแจ้งข้อกล่าวหา
// investigation: ตรวจสอบเสร็จภายใน 7 วันทำการนับจากวันตั้งกรรมการ ขยายได้อีกไม่เกิน 7 วันทำการ
export const RED_FLAG_DAYS = { committee:3, statement:3, investigation:7, extension:7 };

export function redFlagDeadlines(flag, holidays = new Set(), today = null, days = RED_FLAG_DAYS) {
  const committeeDue = flag?.reported_date ? addWorkingDays(flag.reported_date, days.committee, holidays) : null;
  const statementDue = flag?.accused_notified_date ? addWorkingDays(flag.accused_notified_date, days.statement, holidays) : null;
  const investigationDue = flag?.committee_formed_date
    ? addWorkingDays(flag.committee_formed_date, days.investigation + (flag.extended ? days.extension : 0), holidays) : null;
  let next = null;
  if (flag && !["confirmed", "dismissed"].includes(flag.status)) {
    if (!flag.committee_formed_date) next = { label:"ตั้งคณะกรรมการตรวจสอบ", date:committeeDue };
    else if (!flag.accused_notified_date) next = { label:"แจ้งข้อกล่าวหาเป็นลายลักษณ์อักษร", date:investigationDue };
    else if (!flag.statement_received_date) next = { label:"รับคำชี้แจงจากผู้ถูกกล่าวหา", date:statementDue };
    else next = { label:"สรุปผลการตรวจสอบ", date:investigationDue };
    if (next) next.overdue = Boolean(today && next.date && today > next.date);
  }
  return { committeeDue, statementDue, investigationDue, next };
}
// ---------- /ประเมินครู 360° ----------

// ---------- ประเมินครู 360° (ข้อมูลประกอบส่วนหัวหน้าฝ่าย) ----------
export async function loadEvalWorkFacts(assignmentId) {
  const { data, error } = await sb.rpc("eval_work_facts", { p_assignment_id: assignmentId });
  if (error) throw error;
  let result = data;
  const trackingRows = await loadCurriculumTracking();
  if (result && !trackingRows.some(row => row.active !== false && row.uses_competency !== false)) {
    result = { ...result, hide_competency: true };
  }
  const themeSubjects = result?.theme?.subjects;
  if (!Array.isArray(themeSubjects) || !themeSubjects.length) return result;
  const untrackedIds = new Set(trackingRows.filter(row => row.track_theme_works === false).map(row => row.id));
  if (!untrackedIds.size) return result;
  const ids = [...new Set(themeSubjects.map(subject => subject?.id).filter(Boolean))];
  if (!ids.length) return result;
  const { data:rows, error:subjectError } = await fetchAllRowsByIds(
    chunk => sb.from("subjects").select("id,curriculum_id").in("id", chunk),
    ids
  );
  if (subjectError) throw new Error("โหลดหลักสูตรของวิชาไม่สำเร็จ: " + subjectError.message);
  const curriculumById = new Map((rows || []).map(row => [row.id, row.curriculum_id]));
  const subjects = themeSubjects.filter(subject => !untrackedIds.has(curriculumById.get(subject.id)));
  const keptIds = new Set(subjects.map(subject => subject.id));
  const members = Array.isArray(result.theme.members)
    ? result.theme.members.filter(member => keptIds.has(member.integrated_subject_id) && keptIds.has(member.member_subject_id))
    : result.theme.members;
  return { ...result, theme: { ...result.theme, subjects, members } };
}

// ---------- ผลงานนักเรียน ----------
export const COMPETITION_LEVELS = ["โรงเรียน", "เขตพื้นที่", "จังหวัด", "ภาค", "ประเทศ", "นานาชาติ"];
export const COMPETITION_MEDALS = ["ทอง", "เงิน", "ทองแดง", "เข้าร่วม"];

export function competitionResultLabel(row) {
  const medal = COMPETITION_MEDALS.includes(row.medal)
    ? (row.medal === "เข้าร่วม" ? row.medal : `เหรียญ${row.medal}`) : "";
  const rank = Number(row.rank_no);
  const namedRanks = ["", "ชนะเลิศ", "รองชนะเลิศอันดับ 1", "รองชนะเลิศอันดับ 2"];
  const rankLabel = Number.isInteger(rank) && rank > 0 ? namedRanks[rank] || `ลำดับที่ ${rank}` : "";
  return [medal, rankLabel].filter(Boolean).join(" · ");
}

export function competitionEvidenceUrl(value) {
  const url = String(value ?? "").trim();
  if (!/^https?:\/\//i.test(url)) return "";
  try {
    return new URL(url).href;
  } catch {
    return "";
  }
}

export function summarizeCompetitionAwards(rows) {
  const medals = { ทอง:0, เงิน:0, ทองแดง:0 };
  const students = new Set();
  for (const row of rows) {
    if (Object.hasOwn(medals, row.medal)) medals[row.medal]++;
    for (const student of row.competition_award_students || []) students.add(student.student_id);
  }
  return { count:rows.length, medals, studentCount:students.size };
}

export function groupCompetitionAwards(rows, events) {
  const groups = new Map();
  for (const row of [...rows].sort((a, b) => b.comp_date.localeCompare(a.comp_date) ||
    a.activity_name.localeCompare(b.activity_name, "th"))) {
    const key = row.event_id;
    const event = events.get(key);
    if (!groups.has(key)) groups.set(key, {
      event:event?.name ?? row.event_name, level:event?.level ?? row.level,
      startDate:event?.start_date ?? row.comp_date, endDate:event?.end_date ?? row.comp_date, rows:[]
    });
    const group = groups.get(key);
    if (!event) group.startDate = row.comp_date;
    group.rows.push(row);
  }
  return [...groups.values()].sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export function isMyCompetitionAward(row, userId, staffId) {
  return Boolean((userId && row.created_by === userId) ||
    (staffId && row.competition_award_coaches?.some(coach => coach.staff_id === staffId)));
}

export function filterCompetitionAwards(rows, { mine, status, userId, staffId }) {
  return rows.filter(row => (!mine || isMyCompetitionAward(row, userId, staffId)) &&
    (status === "all" || Boolean(row.verified_at) === (status === "verified")));
}

export function competitionAwardStatusCounts(scopedRows) {
  const verified = scopedRows.filter(row => row.verified_at).length;
  return { all:scopedRows.length, pending:scopedRows.length - verified, verified };
}

export function competitionEventPayload(fields, years) {
  const keys = ["name", "organizer", "level", "start_date", "end_date", "results_url", "note"];
  const event = Object.fromEntries(keys.map(key => [key, String(fields[key] ?? "").trim()]));
  event.year = thaiDateParts(event.start_date) ? academicYearOf(event.start_date, years) || "" : "";
  for (const key of ["organizer", "results_url", "note"]) event[key] ||= null;
  return event;
}

export function validateCompetitionEvent(event) {
  const errors = {};
  if (!event.name) errors.name = "กรอกชื่องาน";
  if (!COMPETITION_LEVELS.includes(event.level)) errors.level = "เลือกระดับการแข่งขัน";
  if (!thaiDateParts(event.start_date)) errors.start_date = "เลือกวันเริ่มงาน";
  else if (!event.year) errors.start_date = "วันเริ่มงานอยู่นอกปีการศึกษาที่กำหนด";
  if (!thaiDateParts(event.end_date)) errors.end_date = "เลือกวันจบงาน";
  else if (event.end_date < event.start_date) errors.end_date = "วันจบงานต้องตรงกับหรือหลังวันเริ่มงาน";
  if (event.results_url && !competitionEvidenceUrl(event.results_url)) {
    errors.results_url = "กรอกลิงก์ประกาศผลที่ขึ้นต้นด้วย http:// หรือ https://";
  }
  return errors;
}

export function competitionEventRangeText({ start_date, end_date }) {
  const start = thaiDateParts(start_date);
  const end = thaiDateParts(end_date);
  if (!start || !end || start_date === end_date) return thaiShortDateText(start_date);
  const endText = thaiShortDateText(end_date);
  if (start.year === end.year) {
    return (start.month === end.month ? start.day : `${start.day} ${THAI_SHORT_MONTHS[start.month]}`) + "–" + endText;
  }
  return thaiShortDateText(start_date) + "–" + endText;
}

export function competitionAwardPayload(fields, events) {
  const keys = ["comp_date", "activity_name", "learning_area",
    "medal", "rank_no", "score", "evidence_url", "note", "field_duty_id"];
  const award = Object.fromEntries(keys.map(key => [key, String(fields[key] ?? "").trim()]));
  const eventId = String(fields.event_id ?? "").trim();
  award.event_id = events.has(eventId) ? eventId : "";
  award.is_representative = Boolean(fields.is_representative);
  return award;
}

export function validateCompetitionAward(award, studentIds, coachIds, events) {
  const errors = {};
  const event = events.get(award.event_id);
  if (!event) errors.event_id = "เลือกงานแข่งขัน";
  if (!thaiDateParts(award.comp_date)) errors.comp_date = "เลือกวันที่แข่ง";
  else if (event && (award.comp_date < event.start_date || award.comp_date > event.end_date)) {
    errors.comp_date = `วันแข่งต้องอยู่ระหว่าง ${thaiShortDateText(event.start_date)} ถึง ${thaiShortDateText(event.end_date)}`;
  }
  if (!award.activity_name) errors.activity_name = "กรอกชื่อรายการแข่งขัน";
  if ((!award.medal && !award.rank_no) || (award.medal && !COMPETITION_MEDALS.includes(award.medal))) {
    errors.medal = "เลือกเหรียญหรือกรอกลำดับที่อย่างน้อย 1 อย่าง";
  }
  if (award.rank_no && (!/^\d+$/.test(award.rank_no) || Number(award.rank_no) < 1 || Number(award.rank_no) > 2147483647)) {
    errors.rank_no = "กรอกลำดับที่เป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป";
  }
  if (award.score && (!Number.isFinite(Number(award.score)) || Number(award.score) < 0)) {
    errors.score = "กรอกคะแนนเป็นตัวเลขตั้งแต่ 0 ขึ้นไป";
  }
  if (!studentIds.length) errors.students = "เลือกนักเรียนอย่างน้อย 1 คน";
  if (!coachIds.length) errors.coaches = "เลือกครูผู้ฝึกสอนอย่างน้อย 1 คน";
  if (!competitionEvidenceUrl(award.evidence_url)) errors.evidence_url = "กรอกลิงก์หลักฐานที่ขึ้นต้นด้วย http:// หรือ https://";
  return errors;
}

// ตาราง staff เปิดข้อมูลเต็มให้ฝ่ายบุคคลและเจ้าของแถว รายชื่อครูที่ยังทำงานอ่านผ่านตัวเลือกกลาง
export async function competitionCoachDirectory(awards, load = listStaffPicker) {
  if (!awards.some(row => row.competition_award_coaches?.some(coach => !coach.staff?.full_name))) return [];
  return load();
}

export function buildEvalWorkFacts(loaded) {
  const raw = loaded || {};
  const from = raw.round?.period_from || "";
  const to = raw.round?.period_to || "";
  const names = { academic:"ฝ่ายวิชาการ", general:"ฝ่ายบริหารทั่วไป", personnel:"ฝ่ายบุคคล", finance:"ฝ่ายการเงิน" };
  const departments = (raw.departments || []).filter(code => names[code]).map(code => ({
    code, label:names[code], hasSource:true
  }));
  const groups = ["academic", "general", "finance", "personnel"].filter(code => departments.some(dept => dept.code === code))
    .map(code => ({ dept:code, label:names[code], lines:[] }));
  const active = new Set(departments.map(dept => dept.code));
  const rows = value => Array.isArray(value) ? value : [];
  const add = (dept, line) => { const group = groups.find(group => group.dept === dept); if (group) group.lines.push({ dept, ...line }); };
  const median = key => {
    const value = Number(raw.medians?.[key]);
    return Number(raw.medians?.peer_count) >= 3 && raw.medians?.[key] != null && Number.isFinite(value)
      ? `ค่ากลางครูที่ถูกประเมินรอบนี้ ${Number(value.toFixed(1))} ครั้ง` : "";
  };
  const date = value => thaiShortDateText(value);
  const bangkokDate = value => {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed + 7 * 3600000).toISOString().slice(0, 10) : "";
  };
  const detail = (summary, list) => list.length ? { summary, rows:list } : undefined;

  if (active.has("academic")) {
    const dueTerms = [
      ["1", raw.academic_year?.term1_end_date], ["2", raw.academic_year?.term2_end_date]
    ].filter(([, end]) => end && from <= end && end <= to).map(([term]) => term);
    const subjects = rows(raw.subjects);
    const theme = raw.theme;
    const themeItems = new Map(dueTerms.map(term => {
      if (!theme) return [term, []];
      const units = buildThemeWorkUnits({ subjects:rows(theme.subjects), members:rows(theme.members), works:[],
        parts:rows(theme.parts), exemptions:rows(theme.exemptions), term });
      const own = groupThemeWorkByOwner(units).filter(group => group.ownerId === theme.owner_id);
      return [term, own.flatMap(group => group.items.filter(item => !item.exemption))];
    }));
    for (const term of dueTerms) {
      const workItems = themeItems.get(term);
      const hasReview = item => item.part?.review_score != null && item.part?.reviewed_at;
      const reviewed = workItems.filter(hasReview);
      const score = reviewed.length ? evalRound2(reviewed.reduce((sum, item) => sum + Number(item.part.review_score), 0) / reviewed.length) : null;
      const sorted = [...workItems].sort((a, b) => {
        const rank = item => !item.part ? 0 : !hasReview(item) ? 1 : 2;
        return rank(a) - rank(b) || Number(a.part?.review_score || 0) - Number(b.part?.review_score || 0) ||
          String(a.subject.code || "").localeCompare(String(b.subject.code || ""), "th");
      });
      add("academic", { label:`คะแนนตรวจผลงานธีม ภาค ${term}`,
        value:!theme || !workItems.length ? "ไม่มีวิชาที่ต้องส่งผลงานธีม" :
          !reviewed.length ? "ฝ่ายวิชาการยังไม่ได้ตรวจ" : `เฉลี่ย ${score.toFixed(2)} / 4`,
        context:workItems.length ? `ตรวจแล้ว ${reviewed.length} / ${workItems.length} วิชา` : "",
        details:detail("ดูรายวิชา", sorted.map(item =>
          `${item.subject.code || ""} ${item.subject.name || ""} — ${hasReview(item) ? item.part.review_score : item.part ? "ยังไม่ตรวจ" : "ยังไม่ส่ง"}`)),
        ...(!theme || !workItems.length || !reviewed.length ? { na:true } : {}) });
    }
    if (!dueTerms.length) add("academic", { label:"ปิดคะแนนวิชา", value:"ยังไม่ถึงกำหนดปิดคะแนนในช่วงรอบ", na:true });
    for (const term of dueTerms) {
      const relevant = subjects.filter(subject => subject.term == null || String(subject.term) === term);
      const noSubjects = !raw.has_account || relevant.length === 0;
      const sorted = [...relevant].sort((a, b) => Number(Boolean(a.exam_closed_at)) - Number(Boolean(b.exam_closed_at)) ||
        String(a.code || "").localeCompare(String(b.code || ""), "th"));
      add("academic", { label:`ปิดคะแนนวิชา ภาค ${term}`,
        value:noSubjects ? !raw.has_account || !subjects.length ? "ไม่มีวิชาในระบบ" :
          "ยังไม่มีวิชาที่ถึงกำหนดปิดคะแนนในช่วงรอบ" :
          `ปิดแล้ว ${relevant.filter(subject => subject.exam_closed_at).length} / ${relevant.length} วิชา`,
        ...(noSubjects ? { na:true } : { details:detail("ดูรายวิชา", sorted.map(subject =>
          `${subject.code || ""} ${subject.name || ""} — ${subject.exam_closed_at ? "ปิดแล้ว" : "ยังไม่ปิด"}`)) }) });
    }
    for (const term of dueTerms) {
      const workItems = themeItems.get(term);
      const window = rows(theme?.windows).find(window => String(window.term) === term);
      const dueDate = window?.due_date;
      const submitted = workItems.filter(item => item.part);
      const missing = workItems.filter(item => !item.part);
      const late = submitted.map(item => ({ item, days:themeWorkLateDays(item.part.submitted_at, dueDate) }))
        .filter(entry => entry.days > 0);
      const today = bangkokDate(new Date().toISOString());
      add("academic", { label:`ส่งผลงานตามธีม ภาค ${term}`,
        value:!theme || !workItems.length ? "ไม่มีวิชาที่ต้องส่งผลงานธีม" :
          `ส่งแล้ว ${submitted.length} / ${workItems.length} วิชา · ช้า ${late.length}`,
        context:dueDate && dueDate >= today && submitted.length < workItems.length ? `กำหนดส่ง ${date(dueDate)}` : "",
        details:detail("ดูรายวิชา", [
          ...missing.map(item => `${item.subject.code || ""} ${item.subject.name || ""} — ยังไม่ส่ง`),
          ...late.map(({ item, days }) => `${item.subject.code || ""} ${item.subject.name || ""} — ส่งช้า ${days} วัน`)
        ]), ...(!theme || !workItems.length ? { na:true } : {}) });
    }
    const plan = rows(raw.plan);
    const entered = plan.filter(item => item.project && item.project.status !== "ยกเลิก");
    const today = bangkokDate(new Date().toISOString());
    const projectTime = project => {
      if (!project || project.status === "ยกเลิก") return "";
      if (!project.start_date) return "ยังไม่ระบุวันจัด";
      if (today < project.start_date) return "ยังไม่ถึง";
      if (today <= (project.end_date || project.start_date)) return "กำลังจัด";
      return project.has_result ? "ผ่านแล้ว · สรุปแล้ว" : "ผ่านแล้ว · ยังไม่สรุป";
    };
    const timeCounts = { upcoming:0, ongoing:0, pastDone:0, pastPending:0 };
    const statusCounts = new Map();
    for (const item of entered) {
      const project = item.project;
      const timing = projectTime(project);
      if (timing === "ยังไม่ถึง") timeCounts.upcoming++;
      else if (timing === "กำลังจัด") timeCounts.ongoing++;
      else if (timing === "ผ่านแล้ว · สรุปแล้ว") timeCounts.pastDone++;
      else if (timing === "ผ่านแล้ว · ยังไม่สรุป") timeCounts.pastPending++;
      const status = project.status || "ไม่ระบุสถานะ";
      statusCounts.set(status, (statusCounts.get(status) || 0) + 1);
    }
    const past = timeCounts.pastDone + timeCounts.pastPending;
    const otherOwner = entered.filter(item => item.project.own === false).length;
    const context = [
      timeCounts.upcoming ? `ยังไม่ถึง ${timeCounts.upcoming}` : "",
      timeCounts.ongoing ? `กำลังจัด ${timeCounts.ongoing}` : "",
      past ? `ผ่านแล้ว ${past} (${[
        timeCounts.pastDone ? `สรุปแล้ว ${timeCounts.pastDone}` : "",
        timeCounts.pastPending ? `ยังไม่สรุป ${timeCounts.pastPending}` : ""
      ].filter(Boolean).join(" · ")})` : "",
      ...[...statusCounts].map(([status, count]) => `${status} ${count}`),
      otherOwner ? `ลงในชื่อคนอื่น ${otherOwner} รายการ` : ""
    ].filter(Boolean).join(" · ");
    const sortedPlan = plan.map((item, index) => ({ item, index })).sort((a, b) => {
      const rank = item => item.project && projectTime(item.project) === "ผ่านแล้ว · ยังไม่สรุป" ? 0 : !item.project ? 1 : 2;
      return rank(a.item) - rank(b.item) || a.index - b.index;
    });
    add("academic", { label:`โครงการ / กิจกรรม ตามแผน OKR ปีการศึกษา ${raw.round?.academic_year || ""}`,
      value:plan.length ? `ลงข้อมูลแล้ว ${entered.length} / ${plan.length} รายการ` : "ไม่ได้รับมอบหมายในแผน OKR",
      ...(plan.length ? { context, details:detail("ดูรายการ", sortedPlan.map(({ item }) => {
        const name = `${item.kind || ""} ${item.name || ""}${item.parent_name ? ` (ใน ${item.parent_name})` : ""}`.trim();
        const project = item.project;
        if (!project) return `${name} — ยังไม่ลงข้อมูล`;
        const dateText = project.start_date ? `${date(project.start_date)}${project.end_date && project.end_date !== project.start_date ? "–" + date(project.end_date) : ""}` : "ไม่ระบุวันจัด";
        return `${name} — ${project.status || "ไม่ระบุสถานะ"} · ${dateText}${projectTime(project) ? " · " + projectTime(project) : ""}${project.own === false ? ` · ลงโดย ${project.responsible_name || "ครูคนอื่น"}` : ""}`;
      })) } : { na:true }) });
    if (Array.isArray(raw.competition_awards)) {
      const awards = raw.competition_awards;
      const { medals } = summarizeCompetitionAwards(awards);
      const pending = awards.filter(award => !award.verified).length;
      const context = Object.entries(medals).filter(([, count]) => count).map(([medal, count]) => `${medal} ${count}`);
      if (pending) context.push(`ยังไม่ตรวจ ${pending}`);
      add("academic", { label:"ผลงานนักเรียนที่ฝึกสอน", value:`${awards.length} รายการ`,
        ...(context.length ? { context:context.join(" · ") } : {}),
        ...(awards.length ? { details:detail(`ดูรายการ ${awards.length} รายการ`, awards.map(award => ({
          text:[date(award.comp_date), award.activity_name, competitionResultLabel(award), `นักเรียน ${award.student_count} คน`].filter(Boolean).join(" · "),
          evidenceUrl:competitionEvidenceUrl(award.evidence_url)
        }))) } : {}) });
    }
    // ข้อมูลประกอบเพิ่ม 2026-11-11: สมรรถนะใช้ช่องคะแนนจาก RPC ไม่คำนวณคะแนนประเมินซ้ำ
    if (!raw.hide_competency) {
      if (!dueTerms.length) add("academic", { label:"ประเมินสมรรถนะ", value:"ยังไม่ถึงสิ้นภาคในช่วงรอบ", na:true });
      for (const term of dueTerms) {
        const assessments = rows(raw.competency).filter(item => item.term == null || String(item.term) === term);
        const complete = item => Number(item.cells) > 0 && Number(item.filled) >= Number(item.cells);
        const cells = assessments.reduce((sum, item) => sum + Number(item.cells || 0), 0);
        const filled = assessments.reduce((sum, item) => sum + Number(item.filled || 0), 0);
        const shared = assessments.some(item => rows(item.co_teachers).length);
        const sorted = [...assessments].sort((a, b) => Number(complete(a)) - Number(complete(b)) ||
          String(a.name || "").localeCompare(String(b.name || ""), "th"));
        add("academic", { label:`ประเมินสมรรถนะ ภาค ${term}`,
          value:assessments.length ? `กรอกแล้ว ${assessments.filter(complete).length} / ${assessments.length} รายการ` :
            "ไม่ได้รับผิดชอบรายการสมรรถนะ",
          ...(assessments.length ? {
            context:`ช่องคะแนน ${filled} / ${cells}${shared ? " · รายการที่ดูแลร่วมกับครูอื่นนับให้ทุกคนเท่ากัน" : ""}`,
            details:detail("ดูรายการ", sorted.map(item =>
              `${item.name || ""}${item.term == null ? " (รายปี)" : ""} — ${Number(item.cells) > 0 ?
                `${Number(item.filled || 0)} / ${Number(item.cells)} ช่อง · ${complete(item) ? "ครบ" : "ยังไม่ครบ"}` :
                "ยังไม่มีครั้งประเมิน"}${rows(item.co_teachers).length ? ` (ร่วมกับ ${item.co_teachers.join(", ")})` : ""}`))
          } : { na:true }) });
      }
    }
    // จบข้อมูลสมรรถนะเพิ่ม 2026-11-11
  }

  if (active.has("general")) {
    const homeroom = raw.homeroom || {};
    const rooms = rows(homeroom.rooms);
    const coverRooms = rows(homeroom.cover_rooms);
    let audit = null, staff = null, cutoff = null;
    if (rooms.length && homeroom.calendar) {
      const calendar = homeroom.calendar;
      const settings = calendar.settings || {};
      cutoff = parseDailyAttendanceCutoff(settings.daily_attendance_cutoff_time,
        settings.daily_attendance_cutoff_start, settings.daily_attendance_cutoff_time_by_level);
      const auditStart = settings.daily_attendance_audit_start;
      const startDate = auditStart && auditStart > from ? auditStart : from;
      audit = buildHomeroomAudit({ year:raw.round?.academic_year, from, to,
        teachers:rows(homeroom.teachers), coverage:rows(homeroom.coverage),
        attendance:collapseHomeroomAuditAttendance(rows(homeroom.attendance)),
        placements:[], homerooms:[...rooms, ...coverRooms], lateReasons:[], profiles:[],
        holidays:[...rows(calendar.holidays), ...[...schoolBreakDates(rows(calendar.years), from, to)].map(holiday_date => ({ holiday_date }))],
        schedule:rows(calendar.schedule), absences:rows(homeroom.absences)
      }, { startDate, cutoff });
      staff = audit.staff.find(entry => entry.staff.id === raw.target_staff_id) || null;
    }
    const roomLabels = rooms.map(room => `${room.grade_level}/${room.classroom}`).join(", ");
    const coverContext = coverRooms.length ? `รวมวันที่ดูแลห้องอื่นแทน (${coverRooms.map(room => `${room.grade_level}/${room.classroom}`).join(", ")})` : "";
    const commonContext = [audit?.startDate > from ? `นับตั้งแต่ ${date(audit.startDate)}` : "", coverContext].filter(Boolean).join(" · ");
    const noRoom = !rooms.length;
    const noSchedule = !noRoom && !audit?.scheduleConfigured;
    const due = staff?.due || 0;
    add("general", { label:`เช็คชื่อประจำชั้น${roomLabels ? " " + roomLabels : ""}`,
      value:noRoom ? "ไม่ได้เป็นครูประจำชั้น" : noSchedule ? "ยังไม่ได้ตั้งวันทำงาน" :
        !due ? "ไม่มีวันเรียนที่ต้องเช็คในช่วงนี้" : `${due - staff.missed} / ${due} วันเรียน`,
      ...((noRoom || noSchedule || !due) ? { na:true } : {
        context:commonContext,
        details:detail(`ดู ${staff.missed} วันที่ไม่ได้เช็ค`, rows(staff.missedDates).map(entry =>
          `${date(entry.date)}${entry.room ? " · " + entry.room : ""}`)) }) });
    const roomTimes = rooms.map(room => cutoffForGrade(cutoff, room.grade_level)?.time).filter(Boolean);
    const timeLabel = roomTimes.length && roomTimes.every(time => time === roomTimes[0]) ? `ก่อน ${roomTimes[0]}` : "ก่อนเวลาตัด";
    const timingDue = staff?.timingDue || 0;
    const timingContext = [commonContext, cutoff?.start ? `นับตั้งแต่เริ่มใช้เวลาตัด ${date(cutoff.start)}` : ""].filter(Boolean).join(" · ");
    const timingMisses = [...rows(staff?.lateDates), ...rows(staff?.backdatedDates)].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    add("general", { label:`เช็คชื่อประจำชั้น${roomLabels ? " " + roomLabels : ""} ${timeLabel}`,
      value:noRoom ? "ไม่ได้เป็นครูประจำชั้น" : noSchedule ? "ยังไม่ได้ตั้งวันทำงาน" :
        !audit?.cutoffEnabled || !timingDue ? "ยังไม่ได้ใช้เวลาตัดในช่วงนี้" : `${staff.ontime} / ${timingDue} วัน`,
      ...((noRoom || noSchedule || !audit?.cutoffEnabled || !timingDue) ? { na:true } : {
        context:timingContext,
        details:detail("ดูวันที่เช็คหลังเวลา", timingMisses.map(entry =>
          `${date(entry.date)}${entry.room ? " · " + entry.room : ""} · ${entry.time || "ไม่ระบุเวลา"}`)) }) });
  }

  if (active.has("finance")) {
    const finance = raw.finance || {};
    const rooms = rows(finance.rooms).map(room => `${room.grade_level}/${room.classroom}`).join(", ");
    if (!rooms) add("finance", {label:"ส่งเงินประจำชั้น", value:"ไม่ได้เป็นครูประจำชั้น", na:true});
    else {
      const calendar = finance.calendar || {};
      const workdays = new Map(rows(calendar.schedule).map(day => [Number(day.weekday), day.is_working_day]));
      const holidays = new Set(rows(calendar.holidays).map(day => day.holiday_date));
      const rules = parseRemitWeekdayRules(calendar.remit_rules);
      const today = bangkokDate(new Date().toISOString());
      const dayGap = (a, b) => Math.round((Date.parse(b+"T00:00:00Z") - Date.parse(a+"T00:00:00Z")) / 86400000);
      for (const kind of ["ออมทรัพย์", "ค่ารถ"]) {
        const start = finance.starts?.[kind];
        const eligible = rows(finance.days).filter(row => row.kind === kind).map(row => ({
          ...row, deadline:remitDeadlineFor(row.date, {workdays, holidays, rules})
        })).filter(row => start && row.deadline >= start);
        const weeks = new Map();
        const delays = [];
        let pending = 0;
        for (const row of eligible) {
          const n = Number(row.n) || 0;
          if (row.sent) delays.push({days:dayGap(row.date,row.sent), n});
          else pending += n;
          if (row.deadline >= today) continue;
          if (!weeks.has(row.deadline)) weeks.set(row.deadline, {deadline:row.deadline, n:0, pending:0, onTime:true, maxSent:null});
          const week = weeks.get(row.deadline);
          week.n += n;
          if (!row.sent) week.pending += n;
          if (!row.sent || row.sent > row.deadline) week.onTime = false;
          if (row.sent && (!week.maxSent || row.sent > week.maxSent)) week.maxSent = row.sent;
        }
        const due = weeks.size;
        const ok = [...weeks.values()].filter(week => week.onTime).length;
        const total = delays.reduce((sum, item) => sum + item.n, 0);
        const sorted = delays.sort((a,b) => a.days - b.days);
        const at = rank => { let seen = 0; for (const item of sorted) { seen += item.n; if (seen >= rank) return item.days; } return 0; };
        const medianDays = total ? (at(Math.floor((total+1)/2)) + at(Math.floor((total+2)/2))) / 2 : 0;
        const maxDays = sorted.length ? sorted.at(-1).days : 0;
        const context = [total ? `เงินค้างกับครูโดยทั่วไป ${Number(medianDays.toFixed(1))} วัน · นานสุด ${maxDays} วัน` : "",
          pending ? `ยังไม่ส่ง ${pending} รายการ` : "", start ? `นับจากวันที่ฝ่ายการเงินยืนยัน · ตั้งแต่ ${date(start)}` : ""].filter(Boolean).join(" · ");
        const late = [...weeks.values()].filter(week => !week.onTime).sort((a,b) => a.deadline.localeCompare(b.deadline));
        add("finance", {label:`ส่งเงิน${kind} ห้อง ${rooms}`,
          value:!eligible.length ? "ไม่มีการรับเงินในช่วงรอบ" : !due ? "ยังไม่มีสัปดาห์ที่ถึงกำหนดส่ง" : `ส่งทันกำหนด ${ok} / ${due} สัปดาห์`,
          ...(!eligible.length || !due ? {na:true} : {}), context,
          details:detail("ดูสัปดาห์ที่ส่งช้า", late.map(week =>
            `กำหนด ${date(week.deadline)} — รับ ${week.n} รายการ · ${week.pending ? `ยังไม่ส่ง ${week.pending} รายการ` : `ยืนยัน ${date(week.maxSent)} (ช้า ${dayGap(week.deadline,week.maxSent)} วัน)`}`)) });
      }
    }
  }

  if (active.has("personnel")) {
    const coverage = rows(raw.coverage);
    const kinds = new Map([["วิชา", 0], ["ประจำชั้น", 0], ["เวร", 0]]);
    const kindLabel = kind => kind === "ครูประจำชั้น" ? "ประจำชั้น" : kind === "วิชา" || kind === "เวร" ? kind : kind || "ไม่ระบุ";
    for (const row of coverage) kinds.set(kindLabel(row.kind), (kinds.get(kindLabel(row.kind)) || 0) + 1);
    add("personnel", { label:"รับสอนแทน / ดูแลแทน", value:`${coverage.length} ครั้ง`,
      context:[...[...kinds].filter(([, count]) => count).map(([kind, count]) => `${kind} ${count}`), median("coverage")].filter(Boolean).join(" · "),
      details:detail(`ดูรายการ ${coverage.length} ครั้ง`, coverage.map(row => `${date(row.cover_date)} · ${kindLabel(row.kind)}${row.periods == null ? "" : ` · ${Number(row.periods)} คาบ`}`)) });
    const swaps = rows(raw.swaps);
    const accepted = swaps.filter(row => row.status === "ตอบรับแล้ว");
    const received = accepted.filter(row => row.role === "to").length;
    const requested = accepted.filter(row => row.role === "from").length;
    const declined = swaps.filter(row => row.role === "to" && row.status === "ปฏิเสธ").length;
    add("personnel", { label:"แลกเวรกับเพื่อนครู", value:swaps.length ? `รับแทน ${received} · ขอแลก ${requested}` : "ไม่มีการแลกเวร",
      context:[`ปฏิเสธคำขอ ${declined} ครั้ง`, median("swaps_received").replace("รอบนี้ ", "รอบนี้ รับแทน ")].filter(Boolean).join(" · ") });
    const trainings = rows(raw.trainings);
    add("personnel", { label:"ไปอบรม / ศึกษาดูงาน", value:`${trainings.length} ครั้ง`,
      context:[median("trainings"), "ไม่นับไปปฏิบัติหน้าที่นอกสถานที่"].filter(Boolean).join(" · "),
      details:detail(`ดูรายการ ${trainings.length} ครั้ง`, trainings.map(row => `${date(row.start_date)} · ${row.kind || ""} · ${row.title || ""}`)) });
  }

  // ข้อมูลประกอบเพิ่ม 2026-11-11: ใช้สูตรวันลาและสอนชดเดิมกับข้อมูล RPC เท่านั้น
  if (active.has("personnel")) {
    const year = raw.round?.academic_year || "";
    const calendar = raw.work_calendar || {};
    // RPC ส่งเฉพาะใบลาของเป้าหมายและไม่ส่ง staff_id/เหตุผล จึงผูกเจ้าของก่อนเข้าสูตรกลาง
    const leaveContext = leaves => ({
      leaves:rows(leaves).map(leave => ({ ...leave, staff_id:raw.target_staff_id })),
      holidays:new Set(rows(calendar.holidays).map(day => day.holiday_date)),
      schedule:new Map(rows(calendar.schedule).map(day => [Number(day.weekday), day]))
    });
    const daysText = value => Number(Number(value).toFixed(1));
    const leaves = rows(raw.leaves);
    const canCountLeave = Boolean(from && to && rows(calendar.schedule).length);
    const used = canCountLeave ? countLeaveDaysByType(raw.target_staff_id, from, to, leaveContext(leaves)) : {};
    const types = Object.keys(used).sort((a, b) => a.localeCompare(b, "th"));
    const yearFrom = raw.academic_year?.start_date;
    const yearTo = raw.academic_year?.term2_end_date;
    const yearUsed = canCountLeave && yearFrom && yearTo ?
      countLeaveDaysByType(raw.target_staff_id, yearFrom, yearTo, leaveContext(raw.leave_year_leaves)) : {};
    const quotaText = rows(raw.leave_quotas).filter(quota => yearUsed[quota.leave_type] > 0 && quota.days != null)
      .sort((a, b) => a.leave_type.localeCompare(b.leave_type, "th"))
      .map(quota => `${quota.leave_type} ${daysText(yearUsed[quota.leave_type])} / ${daysText(quota.days)} วัน`);
    add("personnel", { label:"การลา",
      value:!canCountLeave ? "ยังไม่มีข้อมูลวันทำงานสำหรับนับการลา" : types.length ?
        types.map(type => `${type} ${daysText(used[type])} วัน`).join(" · ") : "ไม่มีการลา",
      ...(!types.length ? { na:true } : {}),
      context:`นับเฉพาะวันทำงานในช่วงรอบ · ลาตามสิทธิ์ ไม่ใช่ข้อบกพร่อง${quotaText.length ? ` · ทั้งปี ${year}: ${quotaText.join(" · ")}` : ""}`,
      details:detail(`ดูรายการ ${leaves.length} ใบ`, leaves.map(leave =>
        `${date(leave.start_date)}${leave.end_date !== leave.start_date ? "–" + date(leave.end_date) : ""} · ${leave.leave_type} · ${
          leave.day_portion === "full" ? "เต็มวัน" : leave.day_portion === "morning" ? "ครึ่งเช้า" : "ครึ่งบ่าย"}`)) });

    const gap = raw.teaching_gap;
    const settingValue = gap?.percent;
    const parsedPercent = Number(settingValue);
    const hasPercent = settingValue !== null && settingValue !== undefined && settingValue !== "" &&
      Number.isInteger(parsedPercent) && parsedPercent >= 1 && parsedPercent <= 100;
    const percent = hasPercent ? parsedPercent : null;
    const gapTypes = new Set(rows(gap?.gap_types));
    const gapRows = rows(gap?.subjects).map(subject => computeTeachingGapRow({
      subject, staff:{ id:raw.target_staff_id },
      coverRows:rows(gap?.coverage).filter(row => row.subject_id === subject.id),
      makeupRows:rows(gap?.makeups).filter(row => row.subject_id === subject.id),
      gapTypes, percent, hasPercent
    })).filter(row => row.overCap && row.required > 0);
    const sum = key => gapRows.reduce((total, row) => total + row[key], 0);
    const pending = sum("pendingMakeup");
    add("personnel", { label:`สอนชดเชย ปีการศึกษา ${year}`,
      value:!hasPercent ? "ฝ่ายบุคคลยังไม่ได้ตั้งเกณฑ์" : !gapRows.length ? "ไม่มีวิชาที่ต้องสอนชด" :
        `ต้องสอนชด ${gapRows.length} วิชา · คงเหลือ ${sum("remaining")} คาบ`,
      ...(!hasPercent || !gapRows.length ? { na:true } : {
        context:`ต้องสอนชดเมื่อขาดสอนเกิน ${percent}% ของคาบทั้งวิชา · ชดแล้ว ${sum("madeUp")} คาบ${pending ? ` · รออนุมัติ ${pending} คาบ` : ""}`,
        details:detail("ดูรายวิชา", gapRows.map(row =>
          `${row.subject.code || ""} ${row.subject.name || ""} — ต้องชด ${row.required} · ชดแล้ว ${row.madeUp} · รออนุมัติ ${row.pendingMakeup} · คงเหลือ ${row.remaining}`))
      }) });
  }
  // จบข้อมูลบุคคลเพิ่ม 2026-11-11

  return { period:{ from, to }, departments, groups };
}
// ---------- /ประเมินครู 360° (ข้อมูลประกอบส่วนหัวหน้าฝ่าย) ----------

// ---------- ประเมินครู 360° (ข้อมูลรอบและฉบับ) ----------
export async function listEvalForms() {
  const { data, error } = await sb.from("eval_forms").select("*").order("created_at", { ascending:false });
  if (error) throw new Error("โหลดฉบับแบบประเมินไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function loadEvalForm(formId) {
  const [formRes, sectionRes] = await Promise.all([
    sb.from("eval_forms").select("*").eq("id", formId).single(),
    sb.from("eval_form_sections").select("*").eq("form_id", formId).order("sort")
  ]);
  if (formRes.error) throw new Error("โหลดฉบับแบบประเมินไม่สำเร็จ: " + formRes.error.message);
  if (sectionRes.error) throw new Error("โหลดส่วนแบบประเมินไม่สำเร็จ: " + sectionRes.error.message);
  const sections = sectionRes.data || [];
  const ids = sections.map(section => section.id);
  if (!ids.length) return { ...formRes.data, sections:[] };
  const [domainRes, variantRes] = await Promise.all([
    sb.from("eval_form_domains").select("*").in("section_id", ids).order("sort"),
    sb.from("eval_form_variants").select("*").in("section_id", ids).order("sort")
  ]);
  if (domainRes.error) throw new Error("โหลดด้านแบบประเมินไม่สำเร็จ: " + domainRes.error.message);
  if (variantRes.error) throw new Error("โหลดแบบย่อยส่วนที่ 4 ไม่สำเร็จ: " + variantRes.error.message);
  const domains = domainRes.data || [];
  const domainIds = domains.map(domain => domain.id);
  const itemRes = domainIds.length ? await sb.from("eval_form_items").select("*").in("domain_id", domainIds).order("sort") : { data:[], error:null };
  if (itemRes.error) throw new Error("โหลดข้อแบบประเมินไม่สำเร็จ: " + itemRes.error.message);
  return { ...formRes.data, sections:sections.map(section => ({ ...section,
    domains:domains.filter(domain => domain.section_id === section.id).map(domain => ({ ...domain,
      items:(itemRes.data || []).filter(item => item.domain_id === domain.id) })),
    variants:(variantRes.data || []).filter(variant => variant.section_id === section.id)
  })) };
}

export async function listEvalRounds() {
  const { data, error } = await sb.from("eval_rounds").select("*")
    .order("academic_year", { ascending:false }).order("round_no", { ascending:false });
  if (error) throw new Error("โหลดรอบประเมินไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function loadEvalRoundAdmin(roundId, form = null) {
  const roundRes = await sb.from("eval_rounds").select("*").eq("id", roundId).single();
  if (roundRes.error) throw new Error("โหลดรอบประเมินไม่สำเร็จ: " + roundRes.error.message);
  const targetsRes = await sb.from("eval_targets").select("*").eq("round_id", roundId).order("created_at");
  if (targetsRes.error) throw new Error("โหลดครูในรอบไม่สำเร็จ: " + targetsRes.error.message);
  const targets = targetsRes.data || [];
  const ids = targets.map(target => target.id);
  const baseForm = form?.id === roundRes.data.form_id ? form : await loadEvalForm(roundRes.data.form_id);
  form = applyEvalRoundWeights(baseForm, roundRes.data);
  const survey = await loadEvalSurveyForForm(roundId, form);
  if (!ids.length) return { round:roundRes.data, form, baseForm, targets, assignments:[], section4:[], snapshots:[], parentResults:[], survey };
  const [assignRes, section4Res, snapshotRes, parentRes] = await Promise.all([
    sb.from("eval_assignments").select("id,target_id,section_code,rater_staff_id,status,submitted_at,reopened_at").in("target_id", ids),
    sb.from("eval_section4_entries").select("*").in("target_id", ids),
    sb.from("eval_attendance_snapshots").select("*").in("target_id", ids),
    evalCanLoadParentResults(form, survey) ? sb.from("eval_parent_results").select("*").in("target_id", ids) : {}
  ]);
  for (const [result, label] of [[assignRes,"ผู้ประเมิน"],[section4Res,"ส่วนที่ 4"],[snapshotRes,"เวลาเข้างาน"],[parentRes,"ผลผู้ปกครอง"]])
    if (result.error) throw new Error(`โหลด${label}ไม่สำเร็จ: ` + result.error.message);
  return { round:roundRes.data, form, baseForm, targets, assignments:assignRes.data || [],
    section4:section4Res.data || [], snapshots:snapshotRes.data || [], parentResults:parentRes.data || [], survey };
}

async function evalWrite(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export const evalSurveyProgress = roundId => evalWrite(
  sb.rpc("eval_survey_progress", { p_round_id:roundId }));
export const setEvalSurveyWindow = (roundId, opensOn, closesOn) => evalWrite(
  sb.rpc("set_eval_survey_window", { p_round_id:roundId, p_opens_on:opensOn, p_closes_on:closesOn }));
export const clearEvalSurveyWindow = roundId => evalWrite(
  sb.rpc("clear_eval_survey_window", { p_round_id:roundId }));
export const remindEvalSurvey = roundId => evalWrite(
  sb.rpc("remind_eval_survey", { p_round_id:roundId }));
export const evalSurveyStudents = targetId => evalWrite(
  sb.rpc("eval_survey_students", { p_target_id:targetId }));
export const keyEvalSurveyPaper = (targetId, studentId, scores, comments) => evalWrite(
  sb.rpc("key_eval_survey_paper", { p_target_id:targetId, p_student_id:studentId, p_scores:scores, p_comments:comments }));
export const tallyEvalSurvey = roundId => evalWrite(
  sb.rpc("tally_eval_survey", { p_round_id:roundId }));
export const evalSurveyCommentsOf = targetId => evalWrite(
  sb.rpc("eval_survey_comments_of", { p_target_id:targetId }));

async function loadEvalSurveyForForm(roundId, form) {
  if (!evalHomeroomSplit({ form })) return null;
  const survey = await evalSurveyProgress(roundId);
  if (!survey) throw new Error("โหลดสถานะแบบสอบถามผู้ปกครองไม่สำเร็จ");
  return survey;
}

function evalCanLoadParentResults(form, survey) {
  // ค่าเฉลี่ยที่เคยคีย์เองอาจยังอยู่ตอนเปลี่ยนมาใช้แอป แต่ห้ามแสดงก่อนรวมผล
  return Boolean(evalHomeroomSplit({ form })) && ["none", "tallied"].includes(survey?.state);
}

export const saveEvalRound = row => evalWrite(sb.from("eval_rounds").upsert(row).select().single());
async function saveEvalWeights(query) {
  const { data, error } = await query.select().single();
  if ((!error || error.code === "PGRST116") && !data)
    throw new Error("แก้ได้เฉพาะหัวหน้าฝ่ายบุคคลและผู้ดูแลระบบ");
  if (error) throw new Error(error.message);
  return data;
}
export const saveEvalWeightDefaults = (formId, weights) =>
  saveEvalWeights(sb.from("eval_forms").update({ weight_defaults:weights }).eq("id", formId));
export const saveEvalRoundWeights = (roundId, weights) =>
  saveEvalWeights(sb.from("eval_rounds").update({ weights }).eq("id", roundId));

export function startEvalRound(round) {
  let query = sb.from("eval_rounds").update({ status:"open" }).eq("id", round.id)
    .eq("status", "setup").eq("form_id", round.form_id);
  query = round.weights_at == null ? query.is("weights_at", null) : query.eq("weights_at", round.weights_at);
  query = round.weights == null ? query.is("weights", null) : query.eq("weights", JSON.stringify(round.weights));
  return evalWrite(query.select().maybeSingle());
}

export async function loadEvalWeightActorNames(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return new Map();
  try {
    const { data, error } = await sb.from("staff").select("id,user_id,full_name").in("user_id", ids);
    return new Map(error ? [] : (data || []).map(row => [row.user_id, row.full_name]));
  } catch {
    return new Map();
  }
}
export const deleteEvalRound = id => evalWrite(sb.from("eval_rounds").delete().eq("id", id));
export const setEvalRoundStatus = (id, status) => evalWrite(
  sb.from("eval_rounds").update({ status }).eq("id", id).select().single());
export const upsertEvalTarget = row => evalWrite(
  sb.from("eval_targets").upsert(row).select().single());
export const deleteEvalTarget = id => evalWrite(sb.from("eval_targets").delete().eq("id", id));
export const addEvalAssignment = row => evalWrite(
  sb.from("eval_assignments").insert(row).select().single());
export const setEvalAssignmentRater = (id, raterStaffId) => evalWrite(
  sb.from("eval_assignments").update({ rater_staff_id:raterStaffId }).eq("id", id).select().single());
export const deleteEvalAssignment = id => evalWrite(
  sb.from("eval_assignments").delete().eq("id", id));
export const reopenEvalAssignment = id => evalWrite(
  sb.from("eval_assignments").update({ status:"draft" }).eq("id", id).select().single());
export const upsertEvalSection4 = row => evalWrite(
  sb.from("eval_section4_entries").upsert(row).select().single());
export const deleteEvalSection4 = targetId => evalWrite(
  sb.from("eval_section4_entries").delete().eq("target_id", targetId));
export const upsertEvalParentResult = row => evalWrite(
  sb.from("eval_parent_results").upsert(row).select().single());
export const deleteEvalParentResult = targetId => evalWrite(
  sb.from("eval_parent_results").delete().eq("target_id", targetId));
export const refreshEvalHomeroom = roundId => evalWrite(
  sb.rpc("refresh_eval_homeroom", { p_round_id:roundId }));
export const upsertEvalAttendanceSnapshots = rows => evalWrite(
  sb.from("eval_attendance_snapshots").upsert(rows).select());

export async function myStaffId() {
  const { data, error } = await sb.rpc("my_staff_id");
  if (error) throw new Error("อ่านรหัสบุคลากรของบัญชีไม่สำเร็จ: " + error.message);
  return data || null;
}

// ---------- บันทึกการปฏิบัติงานครู ----------
export async function isDeptHead() {
  const { data, error } = await sb.rpc("is_dept_head");
  if (error) throw new Error("ตรวจสิทธิ์หัวหน้าฝ่ายไม่สำเร็จ");
  return data === true;
}

export async function listConductNoteStaff() {
  const { data, error } = await sb.rpc("conduct_note_staff");
  if (error) throw new Error("โหลดรายชื่อบุคลากรไม่สำเร็จ");
  return data || [];
}

export async function listConductNotes({ staffId, from, to, id } = {}) {
  const sessionMessage = "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่";
  const { data: auth, error: sessionError } = await sb.auth.getSession();
  if (sessionError || !auth?.session) throw new Error(sessionMessage);

  const { data, error } = await fetchAllRows(() => {
    let query = sb.from("staff_conduct_notes").select("*").order("event_date", { ascending:false });
    if (staffId) query = query.eq("staff_id", staffId);
    if (from) query = query.gte("event_date", from);
    if (to) query = query.lte("event_date", to);
    if (id) query = query.eq("id", id);
    return query;
  });
  if (error) throw new Error("โหลดบันทึกการปฏิบัติงานไม่สำเร็จ");
  // RLS อาจคืนรายการว่างเมื่อเซสชันสิ้นสุดระหว่างโหลด ตรวจบัญชีก่อนแสดงว่าไม่มีบันทึก
  if (!data.length) {
    const { data: user, error: userError } = await sb.auth.getUser();
    if (userError || !user?.user || user.user.id !== auth.session.user.id) {
      throw new Error("ตรวจสอบเซสชันสำหรับโหลดบันทึกไม่สำเร็จ");
    }
  }
  return data;
}

export async function saveConductNote({ id, staff_id, kind, event_date, details, source, action_taken }) {
  const fields = { kind, event_date, details, source, action_taken };
  // ผู้บันทึกมาจากฐานข้อมูล ส่วนครูที่ถูกบันทึกแก้ไม่ได้หลังสร้าง
  const query = id ? sb.from("staff_conduct_notes").update(fields).eq("id", id)
    : sb.from("staff_conduct_notes").insert({ ...fields, staff_id });
  const { data, error } = await query.select().single();
  if (error) throw new Error("บันทึกไม่สำเร็จ กรุณาตรวจสิทธิ์และลองใหม่");
  return data;
}

export async function deleteConductNote(id) {
  const { data, error } = await sb.from("staff_conduct_notes").delete().eq("id", id).select("id").maybeSingle();
  if (error || !data) throw new Error("ลบไม่สำเร็จ รายการอาจถูกลบแล้วหรือคุณไม่มีสิทธิ์");
}

export function conductNotesForRound(notes, round) {
  const result = { praise:[], concern:[], total:0 };
  if (!round?.period_from || !round.period_to) return result;
  const ordered = notes.filter(row => row.event_date >= round.period_from && row.event_date <= round.period_to)
    .sort((a, b) => a.event_date.localeCompare(b.event_date));
  for (const row of ordered) {
    if (row.kind === "praise" || row.kind === "concern") {
      result[row.kind].push(row);
      result.total++;
    }
  }
  return result;
}

export async function listMyEvalAssignments(staffId) {
  if (!staffId) return { assignments:[], targets:[], rounds:[] };
  const { data, error } = await sb.from("eval_assignments").select("*").eq("rater_staff_id", staffId);
  if (error) throw new Error("โหลดงานประเมินของฉันไม่สำเร็จ: " + error.message);
  const mine = (data || []).filter(row => row.rater_staff_id === staffId);
  if (!mine.length) return { assignments:[], targets:[], rounds:[] };
  const targetRes = await sb.from("eval_targets").select("id,round_id,staff_id").in("id", [...new Set(mine.map(row => row.target_id))]);
  if (targetRes.error) throw new Error("โหลดครูผู้รับการประเมินไม่สำเร็จ: " + targetRes.error.message);
  const targets = targetRes.data || [];
  const roundRes = await sb.from("eval_rounds").select("*").in("id", [...new Set(targets.map(row => row.round_id))]);
  if (roundRes.error) throw new Error("โหลดรอบประเมินไม่สำเร็จ: " + roundRes.error.message);
  const rounds = (roundRes.data || []).filter(row => row.status !== "setup");
  const roundIds = new Set(rounds.map(row => row.id));
  const visibleTargets = targets.filter(row => roundIds.has(row.round_id));
  const targetIds = new Set(visibleTargets.map(row => row.id));
  return { assignments:mine.filter(row => targetIds.has(row.target_id)), targets:visibleTargets, rounds };
}

export async function countMyEvalResponses(assignmentIds) {
  if (!assignmentIds.length) return {};
  const { data, error } = await sb.from("eval_responses").select("assignment_id").in("assignment_id", assignmentIds);
  if (error) throw new Error("นับคำตอบแบบประเมินไม่สำเร็จ: " + error.message);
  return (data || []).reduce((counts, row) => {
    counts[row.assignment_id] = (counts[row.assignment_id] || 0) + 1;
    return counts;
  }, {});
}

export async function loadEvalFillData(assignmentId, staffId = null) {
  const me = staffId || await myStaffId();
  const assignmentRes = await sb.from("eval_assignments").select("*").eq("id", assignmentId).maybeSingle();
  if (assignmentRes.error) throw new Error("โหลดแบบประเมินไม่สำเร็จ: " + assignmentRes.error.message);
  const assignment = assignmentRes.data;
  if (!assignment || assignment.rater_staff_id !== me) return { forbidden:true };
  const targetRes = await sb.from("eval_targets").select("id,round_id,staff_id").eq("id", assignment.target_id).single();
  if (targetRes.error) throw new Error("โหลดครูผู้รับการประเมินไม่สำเร็จ: " + targetRes.error.message);
  const target = targetRes.data;
  const roundRes = await sb.from("eval_rounds").select("*").eq("id", target.round_id).single();
  if (roundRes.error) throw new Error("โหลดรอบประเมินไม่สำเร็จ: " + roundRes.error.message);
  const round = roundRes.data;
  const form = applyEvalRoundWeights(await loadEvalForm(round.form_id), round);
  const section = form.sections.find(row => row.code === assignment.section_code);
  if (!section) throw new Error("ไม่พบส่วนของแบบประเมินนี้");
  const hasAuto = section.domains.some(domain => domain.items.some(item => item.auto_rule));
  const [responseRes, snapshotRes] = await Promise.all([
    sb.from("eval_responses").select("assignment_id,item_id,score,evidence,updated_at").eq("assignment_id", assignmentId),
    hasAuto ? sb.from("eval_attendance_snapshots").select("data").eq("target_id", target.id).maybeSingle() : Promise.resolve({data:null,error:null})
  ]);
  if (responseRes.error) throw new Error("โหลดคะแนนแบบประเมินไม่สำเร็จ: " + responseRes.error.message);
  if (snapshotRes.error) throw new Error("โหลดตัวเลขเวลาเข้างานไม่สำเร็จ: " + snapshotRes.error.message);
  return { assignment, target, round, form, section, responses:responseRes.data || [], snapshot:snapshotRes.data?.data || null };
}

export const saveEvalResponse = row => evalWrite(sb.from("eval_responses")
  .upsert(row, { onConflict:"assignment_id,item_id" }).select().single());
export const saveEvalTexts = (assignmentId, texts) => evalWrite(sb.from("eval_assignments")
  .update({ texts }).eq("id", assignmentId).select().single());
export const submitEvalAssignment = assignmentId => evalWrite(sb.from("eval_assignments")
  .update({ status:"submitted" }).eq("id", assignmentId).select().single());

export async function listEvalRoundsICanSee() {
  const head = await isPersonnelHead();
  const me = await myStaffId();
  const { data, error } = await sb.from("eval_rounds").select("*")
    .in("status", ["closed", "published"])
    .order("academic_year", { ascending:false }).order("round_no", { ascending:false });
  if (error) throw new Error("โหลดรอบสรุปผลไม่สำเร็จ: " + error.message);
  return (data || []).filter(round => head || (me && round.director_staff_id === me));
}

async function evalResultAccess(roundId) {
  const { data, error } = await sb.from("eval_rounds").select("*").eq("id", roundId).maybeSingle();
  if (error) throw new Error("โหลดรอบประเมินไม่สำเร็จ: " + error.message);
  if (!data || !["closed", "published"].includes(data.status)) throw new Error("รอบนี้ยังไม่เปิดให้สรุปผล");
  if (!await isPersonnelHead() && data.director_staff_id !== await myStaffId())
    throw new Error("หน้านี้สำหรับ ผอ. และหัวหน้าฝ่ายบุคคล");
  return data;
}

async function evalHistories(round, targets) {
  const empty = () => ({ round1:null, prevYear:null, redFlagConfirmed:false });
  const output = Object.fromEntries(targets.map(target => [target.id, empty()]));
  if (Number(round.round_no) !== 2 || !targets.length) return output;
  // Red Flag ที่ยืนยันแล้วในปีการศึกษาเดียวกัน = เงื่อนไขไม่ต่อสัญญา (5) · ปีที่ไม่ใช่ตัวเลข (รอบทดสอบ) ข้าม
  const redFlags = {};
  if (/^\d+$/.test(round.academic_year)) {
    const yearRange = academicYearRange(round.academic_year, await getAcademicYears());
    // ไม่พบปีในตาราง academic_years → ห้ามข้ามเงียบ ๆ (ผลจะกลายเป็น "ต่อสัญญา" ทั้งที่อาจมี Red Flag)
    if (!yearRange) throw new Error("ไม่พบปีการศึกษา " + round.academic_year + " ในระบบ จึงตรวจ Red Flag ไม่ได้");
    await Promise.all(targets.map(async target => {
      redFlags[target.id] = await evalRedFlagConfirmed(target.staff_id, yearRange.start, yearRange.end);
    }));
  }
  for (const target of targets) output[target.id].redFlagConfirmed = Boolean(redFlags[target.id]);
  const previousYear = /^\d+$/.test(round.academic_year) ? String(Number(round.academic_year) - 1) : null;
  const years = [round.academic_year, previousYear].filter(Boolean);
  const { data:rounds, error:roundError } = await sb.from("eval_rounds")
    .select("id,academic_year,round_no").in("academic_year", years);
  if (roundError) throw new Error("โหลดประวัติรอบประเมินไม่สำเร็จ: " + roundError.message);
  const relevant = (rounds || []).filter(row =>
    (row.academic_year === round.academic_year && Number(row.round_no) === 1) ||
    (row.academic_year === previousYear && Number(row.round_no) === 2));
  if (!relevant.length) return output;
  const { data:pastTargets, error:targetError } = await sb.from("eval_targets")
    .select("id,round_id,staff_id").in("staff_id", targets.map(target => target.staff_id))
    .in("round_id", relevant.map(row => row.id));
  if (targetError) throw new Error("โหลดประวัติครูไม่สำเร็จ: " + targetError.message);
  if (!pastTargets?.length) return output;
  const { data:decisions, error:decisionError } = await sb.from("eval_decisions")
    .select("target_id,final,deficiencies").in("target_id", pastTargets.map(row => row.id));
  if (decisionError) throw new Error("โหลดผลพิจารณาเดิมไม่สำเร็จ: " + decisionError.message);
  const pick = (staffId, year, no) => {
    const foundRound = relevant.find(row => row.academic_year === year && Number(row.round_no) === no);
    const target = pastTargets.find(row => row.round_id === foundRound?.id && row.staff_id === staffId);
    return decisions?.find(row => row.target_id === target?.id) || null;
  };
  for (const target of targets) output[target.id] = {
    round1:pick(target.staff_id, round.academic_year, 1),
    prevYear:previousYear ? pick(target.staff_id, previousYear, 2) : null,
    redFlagConfirmed:Boolean(redFlags[target.id])
  };
  return output;
}

export async function loadEvalTargetResult(targetId) {
  const { data:target, error:targetError } = await sb.from("eval_targets")
    .select("*").eq("id", targetId).maybeSingle();
  if (targetError || !target) throw new Error("ไม่พบครูในรอบประเมินนี้");
  const round = await evalResultAccess(target.round_id);
  const form = applyEvalRoundWeights(await loadEvalForm(round.form_id), round);
  const survey = await loadEvalSurveyForForm(round.id, form);
  const [assignRes, section4Res, decisionRes, ackRes, recheckRes, history, parentRes] = await Promise.all([
    sb.from("eval_assignments").select("id,target_id,section_code,rater_staff_id,status,texts,submitted_at").eq("target_id", targetId),
    sb.from("eval_section4_entries").select("*").eq("target_id", targetId).maybeSingle(),
    sb.from("eval_decisions").select("*").eq("target_id", targetId).maybeSingle(),
    sb.from("eval_acknowledgements").select("*").eq("target_id", targetId).maybeSingle(),
    sb.from("eval_star_rechecks").select("*").eq("target_id", targetId),
    evalHistories(round, [target]),
    evalCanLoadParentResults(form, survey) ? sb.from("eval_parent_results").select("*").eq("target_id", targetId).maybeSingle() : {}
  ]);
  for (const [result, label] of [[assignRes,"ผู้ประเมิน"],[section4Res,"ส่วนที่ 4"],
    [decisionRes,"ผลพิจารณา"],[ackRes,"การรับทราบ"],[recheckRes,"ผลตรวจเพิ่ม"],[parentRes,"ผลผู้ปกครอง"]])
    if (result.error) throw new Error(`โหลด${label}ไม่สำเร็จ: ` + result.error.message);
  const assignments = assignRes.data || [];
  const responseRes = assignments.length ? await sb.from("eval_responses")
    .select("assignment_id,item_id,score,evidence").in("assignment_id", assignments.map(row => row.id)) : { data:[], error:null };
  if (responseRes.error) throw new Error("โหลดคะแนนไม่สำเร็จ: " + responseRes.error.message);
  return { round, target, form, assignments, responses:responseRes.data || [], section4:section4Res.data, parentResult:parentRes.data ?? null,
    decision:decisionRes.data, acknowledgement:ackRes.data, rechecks:recheckRes.data || [], history:history[target.id], survey };
}

export async function loadEvalRoundResults(roundId) {
  const round = await evalResultAccess(roundId);
  const form = applyEvalRoundWeights(await loadEvalForm(round.form_id), round);
  const survey = await loadEvalSurveyForForm(roundId, form);
  const { data:targets, error:targetError } = await sb.from("eval_targets")
    .select("*").eq("round_id", roundId).order("created_at");
  if (targetError) throw new Error("โหลดครูในรอบไม่สำเร็จ: " + targetError.message);
  const ids = (targets || []).map(row => row.id);
  if (!ids.length) return { round, form, targets:[], assignments:[], responses:[], section4:[], parentResults:[], decisions:[], acknowledgements:[], rechecks:[], histories:{} };
  const [assignRes, section4Res, decisionRes, ackRes, recheckRes, parentRes] = await Promise.all([
    sb.from("eval_assignments").select("id,target_id,section_code,rater_staff_id,status,texts,submitted_at").in("target_id", ids),
    sb.from("eval_section4_entries").select("*").in("target_id", ids),
    sb.from("eval_decisions").select("*").in("target_id", ids),
    sb.from("eval_acknowledgements").select("*").in("target_id", ids),
    sb.from("eval_star_rechecks").select("*").in("target_id", ids),
    evalCanLoadParentResults(form, survey) ? sb.from("eval_parent_results").select("*").in("target_id", ids) : {}
  ]);
  for (const [result, label] of [[assignRes,"ผู้ประเมิน"],[section4Res,"ส่วนที่ 4"],
    [decisionRes,"ผลพิจารณา"],[ackRes,"การรับทราบ"],[recheckRes,"ผลตรวจเพิ่ม"],[parentRes,"ผลผู้ปกครอง"]])
    if (result.error) throw new Error(`โหลด${label}ไม่สำเร็จ: ` + result.error.message);
  const assignments = assignRes.data || [];
  const responseRes = assignments.length ? await sb.from("eval_responses")
    .select("assignment_id,item_id,score,evidence").in("assignment_id", assignments.map(row => row.id)) : { data:[], error:null };
  if (responseRes.error) throw new Error("โหลดคะแนนไม่สำเร็จ: " + responseRes.error.message);
  const histories = await evalHistories(round, targets);
  return { round, form, targets, assignments, responses:responseRes.data || [], section4:section4Res.data || [], parentResults:parentRes.data || [],
    decisions:decisionRes.data || [], acknowledgements:ackRes.data || [], rechecks:recheckRes.data || [], histories };
}

export async function saveEvalStarRecheck(row) {
  const { data, error } = await sb.from("eval_star_rechecks")
    .upsert(row, { onConflict:"target_id,star_code" }).select().single();
  if (error) throw new Error("บันทึกผลตรวจเพิ่มไม่สำเร็จ: " + error.message);
  return data;
}

export async function deleteEvalStarRecheck(targetId, starCode) {
  const { error } = await sb.from("eval_star_rechecks").delete()
    .eq("target_id", targetId).eq("star_code", starCode);
  if (error) throw new Error("ลบผลตรวจเพิ่มไม่สำเร็จ: " + error.message);
}

export async function saveEvalDecision(row) {
  const { data, error } = await sb.from("eval_decisions").upsert(row, { onConflict:"target_id" }).select().single();
  if (error) throw new Error(error.message.includes("eval_decisions_reason") ?
    "เลือกผลต่างจากที่ระบบเสนอ ต้องเขียนเหตุผล" : "ยืนยันผลไม่สำเร็จ: " + error.message);
  return data;
}

export const publishEvalRound = roundId => evalWrite(
  sb.from("eval_rounds").update({ status:"published" }).eq("id", roundId).select().single());

export async function loadMyEvalResults() {
  const staffId = await myStaffId();
  if (!staffId) return [];
  const { data:targets, error:targetError } = await sb.from("eval_targets")
    .select("id,round_id").eq("staff_id", staffId);
  if (targetError) throw new Error("โหลดผลประเมินของฉันไม่สำเร็จ: " + targetError.message);
  if (!targets?.length) return [];
  const { data:rounds, error:roundError } = await sb.from("eval_rounds")
    .select("id,status,weights").in("id", targets.map(row => row.round_id));
  if (roundError) throw new Error("โหลดรอบประเมินไม่สำเร็จ: " + roundError.message);
  const published = new Map((rounds || []).filter(row => row.status === "published").map(row => [row.id, row]));
  const results = [];
  for (const roundId of new Set(targets.filter(row => published.has(row.round_id)).map(row => row.round_id))) {
    const { data, error } = await sb.rpc("my_eval_result", { p_round_id:roundId });
    if (error) throw new Error("โหลดผลประเมินของฉันไม่สำเร็จ: " + error.message);
    if (data?.decision) results.push({ ...data, round:{ ...data.round, weights:published.get(roundId).weights } });
  }
  return results;
}

export async function acknowledgeEvalResult(targetId, comment) {
  const { data:existing, error:readError } = await sb.from("eval_acknowledgements")
    .select("acknowledged_at").eq("target_id", targetId).maybeSingle();
  if (readError) throw new Error("โหลดการรับทราบไม่สำเร็จ: " + readError.message);
  const row = { target_id:targetId, comment:String(comment || "").trim() || null, updated_at:new Date().toISOString() };
  if (existing?.acknowledged_at) row.acknowledged_at = existing.acknowledged_at;
  const { data, error } = await sb.from("eval_acknowledgements").upsert(row, { onConflict:"target_id" }).select().single();
  if (error) throw new Error("บันทึกรับทราบไม่สำเร็จ: " + error.message);
  return data;
}

export async function loadEvalAppealHolidays(from, to) {
  const { data, error } = await sb.from("work_holidays").select("holiday_date")
    .gte("holiday_date", from).lte("holiday_date", to);
  if (error) throw new Error("โหลดวันหยุดไม่สำเร็จ: " + error.message);
  return new Set((data || []).map(row => row.holiday_date));
}

// ---------- Red Flag (admin เท่านั้น — RLS is_admin) ----------
export async function listRedFlagTypes() {
  const { data, error } = await sb.from("eval_red_flag_types").select("*").order("sort");
  if (error) throw new Error("โหลดประเภท Red Flag ไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function listRedFlags() {
  const { data, error } = await sb.from("eval_red_flags").select("*")
    .order("reported_date", { ascending:false }).order("created_at", { ascending:false });
  if (error) throw new Error("โหลดรายการ Red Flag ไม่สำเร็จ: " + error.message);
  return data || [];
}

export async function saveRedFlag(row) {
  const { id, ...fields } = row;
  const query = id ? sb.from("eval_red_flags").update(fields).eq("id", id) : sb.from("eval_red_flags").insert(fields);
  const { data, error } = await query.select().single();
  if (error) {
    if (/eval_red_flags_decided/.test(error.message)) throw new Error("สรุปผลต้องมีวันที่วินิจฉัยและผลการตรวจสอบ");
    if (/eval_red_flags_extension/.test(error.message)) throw new Error("ขยายเวลาต้องระบุเหตุผล");
    throw new Error("บันทึก Red Flag ไม่สำเร็จ: " + error.message);
  }
  return data;
}

export async function deleteRedFlag(id) {
  const { error } = await sb.from("eval_red_flags").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// true/false = มี Red Flag ที่ยืนยันแล้วในช่วงนี้ไหม · null จาก DB = ไม่มีสิทธิ์ถาม → throw (ห้ามตีเป็น false)
export async function evalRedFlagConfirmed(staffId, from, to) {
  const { data, error } = await sb.rpc("eval_red_flag_confirmed", { p_staff_id:staffId, p_from:from, p_to:to });
  if (error) throw new Error("ตรวจ Red Flag ไม่สำเร็จ: " + error.message);
  if (data !== true && data !== false) throw new Error("ไม่มีสิทธิ์ตรวจ Red Flag ของครูคนนี้");
  return data;
}
// ---------- /ประเมินครู 360° (ข้อมูลรอบและฉบับ) ----------

// ============================================================
// 🎨 ส่งผลงานตามธีม — หน่วยส่ง, การตรวจฟอร์ม และคำสั่งฐานข้อมูล
// ============================================================
export function buildThemeWorkUnits({ subjects = [], members = [], works = [], parts = [], exemptions = [], term }) {
  const allowed = subject => !subject.term || String(subject.term) === String(term);
  const subjectsById = new Map(subjects.map(subject => [subject.id, subject]));
  const memberIds = new Set(members.map(member => member.member_subject_id));
  const worksBySubject = new Map(works.filter(work => String(work.term) === String(term))
    .map(work => [work.subject_id, work]));
  const partsBySubject = new Map(parts.filter(part => String(part.term) === String(term))
    .map(part => [part.subject_id, part]));
  const exemptionsBySubject = new Map(exemptions.filter(row => String(row.term) === String(term))
    .map(row => [row.subject_id, row]));
  const byCode = (a, b) => String(a.code || "").localeCompare(String(b.code || ""), "th");
  return subjects.filter(subject => allowed(subject) && !memberIds.has(subject.id)
      && (subject.subject_type === "พื้นฐาน" || subject.subject_type === "บูรณาการ"))
    .sort(byCode).map(subject => {
      const children = subject.subject_type === "บูรณาการ"
        ? members.filter(member => member.integrated_subject_id === subject.id)
          .map(member => subjectsById.get(member.member_subject_id)).filter(Boolean).sort(byCode)
        : [];
      const kind = children.length ? "integrated" : "single";
      return {
        kind, subject, work: worksBySubject.get(subject.id) || null,
        parts: (children.length ? children : [subject]).map(item => {
          const part = partsBySubject.get(item.id) || null;
          return { subject:item, ownerId:item.owner_id, part,
            exemption:part ? null : exemptionsBySubject.get(item.id) || null };
        })
      };
    });
}

// ส่งกลับให้แก้ (รอบ 8): "pending" = รอครูแก้ · "fixed" = ครูแก้แล้ว รอตรวจ · null = ไม่ได้ถูกส่งกลับ / ตรวจแล้ว
// 🔑 นิยามเดียวกับ my_theme_work_returns ใน schema.sql — แก้ที่หนึ่งต้องแก้อีกที่
export function themeWorkReturnState(part) {
  if (!part?.returned_at || part.reviewed_at) return null;
  const returned = Date.parse(part.returned_at), fixed = Date.parse(part.resubmitted_at || "");
  return Number.isFinite(fixed) && fixed >= returned ? "fixed" : "pending";
}

export function groupThemeWorkByOwner(units) {
  const groups = [];
  for (const unit of units || []) {
    const byOwner = new Map();
    for (const item of unit.parts || []) {
      const ownerId = item.ownerId || null;
      if (!byOwner.has(ownerId)) byOwner.set(ownerId, []);
      byOwner.get(ownerId).push({ subject:item.subject, part:item.part, exemption:item.exemption || null });
    }
    for (const [ownerId, items] of byOwner) {
      const activeItems = items.filter(item => !item.exemption);
      const exemptItems = items.filter(item => item.exemption);
      const submitted = activeItems.filter(item => item.part);
      const statuses = new Set(submitted.map(item => item.part.status));
      const reviewedCount = activeItems.filter(item => item.part?.reviewed_at).length;
      const returnStates = activeItems.map(item => themeWorkReturnState(item.part));
      const dates = submitted.map(item => item.part.submitted_at).filter(Boolean).sort();
      groups.push({ key:`${unit.subject.id}:${ownerId || "unknown"}`, unit, ownerId, items, exemptItems,
        status:activeItems.length === 0 ? "exempt" : submitted.length === 0 ? "missing"
          : submitted.length !== activeItems.length || statuses.size !== 1 ? "mixed" : submitted[0].part.status,
        submittedAt:dates[0] || null,
        reviewed:activeItems.length && reviewedCount === activeItems.length ? "all" : reviewedCount ? "some" : "none",
        returned:returnStates.includes("pending") ? "pending" : returnStates.includes("fixed") ? "fixed" : null });
    }
  }
  return groups;
}

function themeWorkThaiDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const get = type => parts.find(item => item.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function themeWorkDayNumber(dateStr) {
  return Date.parse(`${dateStr}T00:00:00Z`) / 86400000;
}

export function themeWorkLateDays(submittedAt, dueDate) {
  if (!submittedAt || !dueDate) return 0;
  const sent = themeWorkThaiDate(submittedAt);
  if (!sent) return 0;
  return Math.max(0, themeWorkDayNumber(sent) - themeWorkDayNumber(dueDate));
}

export const THEME_WORK_REMINDER_LEAD_DAYS = 3;
const THEME_WORK_REVIEW_CACHE_MS = 2 * 60 * 60 * 1000;
// ต้องเก็บนานกว่าช่วงแจ้งทั้งปี ไม่เช่นนั้นผลตรวจเก่าจะถูกแจ้งซ้ำหลังเปิดดู
const THEME_WORK_REVIEW_SEEN_KEEP_DAYS = 400;

export function pickThemeWorkReviewNotice({ rows = [], seen = {} } = {}) {
  const fresh = (rows || []).filter(row => {
    const reviewedAt = Date.parse(row?.reviewed_at || "");
    return row?.id && row?.work_id && row?.subject_id && Number.isInteger(Number(row?.review_score))
      && Number(row.review_score) >= 1 && Number(row.review_score) <= 4
      && Number.isFinite(reviewedAt)
      && seen?.[row.id] !== row.reviewed_at;
  }).sort((a, b) => Date.parse(b.reviewed_at) - Date.parse(a.reviewed_at));
  if (!fresh.length) return null;
  const items = fresh.map(row => ({ partId:row.id, subjectId:row.subject_id, code:row.code,
    name:row.name, term:row.term, score:Number(row.review_score), reviewedAt:row.reviewed_at }));
  const count = new Set(fresh.map(row => row.work_id)).size;
  return { count, term:fresh[0].term, anchorSubjectId:fresh[0].subject_id, items,
    text:`ฝ่ายวิชาการตรวจผลงานตามธีมแล้ว ${count} วิชา · ดูคะแนนและความคิดเห็น` };
}

export function themeWorkReviewHref(notice, prefix = "") {
  return `${prefix}theme-works.html?term=${encodeURIComponent(notice.term)}#tw-${encodeURIComponent(notice.anchorSubjectId)}`;
}

export function readThemeWorkReviewSeen(userId) {
  try {
    const value = JSON.parse(localStorage.getItem(`crs-theme-review-seen:${userId}`));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export function markThemeWorkReviewsSeen(userId, parts) {
  if (!userId) return;
  try {
    const cutoff = Date.now() - THEME_WORK_REVIEW_SEEN_KEEP_DAYS * 86400000;
    const seen = { ...readThemeWorkReviewSeen(userId) };
    for (const part of parts || []) if (part?.id && part?.reviewed_at) seen[part.id] = part.reviewed_at;
    for (const [id, at] of Object.entries(seen)) if (!Number.isFinite(Date.parse(at)) || Date.parse(at) < cutoff) delete seen[id];
    localStorage.setItem(`crs-theme-review-seen:${userId}`, JSON.stringify(seen));
  } catch { /* private mode: keep the page usable */ }
}

export async function loadMyThemeWorkReviewNotice({ year, userId, now = new Date() } = {}) {
  if (!year || !userId) return null;
  const requireMySession = async () => {
    const { data, error } = await sb.auth.getSession();
    if (error || data?.session?.user?.id !== userId) throw new Error("เซสชันหมดอายุ");
  };
  await requireMySession();
  const key = `crs-theme-review:${userId}:${year}`;
  let rows;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    const age = new Date(now).getTime() - saved?.at;
    if (Array.isArray(saved?.rows) && age >= 0 && age < THEME_WORK_REVIEW_CACHE_MS) rows = saved.rows;
  } catch { /* storage may be unavailable */ }
  if (!rows) {
    const { data, error } = await sb.from("theme_work_parts")
      .select("id,work_id,subject_id,term,reviewed_at,review_score,subjects!inner(code,name,year,owner_id)")
      .eq("subjects.owner_id", userId).eq("subjects.year", year)
      .not("reviewed_at", "is", null);
    if (error) throw new Error("โหลดผลตรวจผลงานของฉันไม่สำเร็จ: " + error.message);
    await requireMySession();
    rows = (data || []).map(row => ({ id:row.id, work_id:row.work_id, subject_id:row.subject_id,
      term:row.term, reviewed_at:row.reviewed_at, review_score:row.review_score,
      code:(Array.isArray(row.subjects) ? row.subjects[0] : row.subjects)?.code,
      name:(Array.isArray(row.subjects) ? row.subjects[0] : row.subjects)?.name }));
    try { localStorage.setItem(key, JSON.stringify({ at:new Date(now).getTime(), rows })); }
    catch { /* use fresh rows without a cache */ }
  }
  return pickThemeWorkReviewNotice({ rows, seen:readThemeWorkReviewSeen(userId) });
}

export function themeWorkDaysLeft(today, window) {
  if (!window?.due_date) return null;
  const date = typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today)
    ? today : themeWorkThaiDate(today);
  if (!date) return null;
  const days = themeWorkDayNumber(window.due_date) - themeWorkDayNumber(date);
  return Number.isFinite(days) ? days : null;
}

export function themeWorkCountdown(today, window) {
  const days = themeWorkDaysLeft(today, window);
  if (days === null) return null;
  const due = `ปิดรับ ${thaiShortDateText(window.due_date)}`;
  return days > 0 ? `${due} · อีก ${days} วัน`
    : days === 0 ? `${due} · วันนี้วันสุดท้าย`
      : `${due} · เลยกำหนด ${-days} วัน`;
}

export function pickThemeWorkReminder({ windows = [], units = [], userId, today,
  leadDays = THEME_WORK_REMINDER_LEAD_DAYS } = {}) {
  const todayDate = /^\d{4}-\d{2}-\d{2}$/.test(String(today || "")) ? today : themeWorkThaiDate(today);
  if (!userId || !todayDate) return null;
  const eligible = (windows || []).map(window => ({ window, days:themeWorkDaysLeft(today, window) }))
    .filter(({ window, days }) => window?.open_date && todayDate >= window.open_date
      && days !== null && days <= leadDays)
    .sort((a, b) => a.window.due_date.localeCompare(b.window.due_date));
  if (!eligible.length) return null;

  const pending = eligible.map(({ window, days }) => {
    const items = (units || []).filter(unit => String(unit.term ?? unit.subject?.term
      ?? (eligible.length === 1 ? window.term : "")) === String(window.term))
      .filter(unit => (unit.parts || []).some(item => item.ownerId === userId && !item.part && !item.exemption))
      .map(unit => ({ unitSubject:unit.subject,
        subject:(unit.parts || []).find(item => item.ownerId === userId && !item.part && !item.exemption)?.subject }));
    return { window, days, items };
  }).filter(row => row.items.length);
  if (!pending.length) return null;
  const chosen = pending[0];
  const total = pending.reduce((sum, row) => sum + row.items.length, 0);
  const countText = pending.length === 1 ? `${total} วิชา`
    : pending.map(row => `ภาค ${row.window.term} · ${row.items.length} วิชา`).join(", ");
  const countdown = themeWorkCountdown(today, chosen.window);
  const dueText = chosen.days < 0 ? `เลยกำหนด ${-chosen.days} วัน`
    : countdown;
  return { term:String(chosen.window.term), dueDate:chosen.window.due_date,
    days:chosen.days, overdue:chosen.days < 0,
    items:pending.flatMap(row => row.items),
    text:`ยังไม่ส่งผลงานตามธีม ${countText} · ${dueText}` };
}

// รวมงานที่ฝ่ายวิชาการส่งกลับเข้ากับคำเตือนใกล้ปิดรับ — แถบเดียว · ส่งกลับขึ้นก่อนและเป็นสีแดงเสมอ
export function mergeThemeWorkReturns(reminder, returned = []) {
  const rows = [...new Map((returned || []).filter(row => row?.subject_id)
    .map(row => [`${row.subject_id}:${row.term}`, row])).values()];
  if (!rows.length) return reminder || null;
  const dueText = reminder ? ` · ${String(reminder.text).replace(/^ยังไม่ส่งผลงานตามธีม /, "ยังไม่ส่ง ")}` : "";
  return { term:String(rows[0].term), dueDate:reminder?.dueDate ?? null, days:reminder?.days ?? null,
    overdue:true, returned:rows,
    items:[...rows.map(row => ({ unitSubject:{ id:row.subject_id, code:row.code, name:row.name },
      subject:{ id:row.subject_id, code:row.code, name:row.name } })), ...(reminder?.items || [])],
    text:`ฝ่ายวิชาการส่งผลงานตามธีมกลับให้แก้ ${rows.length} วิชา${dueText}` };
}

// งานที่ถูกส่งกลับต้องเตือนทุกวัน ไม่ขึ้นกับวันปิดรับ → RPC 1 ครั้งเสมอ คู่ขนานกับคำเตือนเดิม
export async function loadMyThemeWorkReminder({ year, userId, today } = {}) {
  if (!year || !userId || !today) return null;
  const [due, returnsRes] = await Promise.all([
    loadThemeWorkDueReminder({ year, userId, today }),
    sb.rpc("my_theme_work_returns", { p_year: year })
  ]);
  if (returnsRes?.error) throw new Error("โหลดผลงานที่ถูกส่งกลับไม่สำเร็จ: " + returnsRes.error.message);
  return mergeThemeWorkReturns(due, returnsRes?.data || []);
}

async function loadThemeWorkDueReminder({ year, userId, today } = {}) {
  const { data:windows, error:windowError } = await sb.from("theme_work_windows")
    .select("year,term,open_date,due_date").eq("year", year);
  if (windowError) throw new Error("โหลดกำหนดส่งผลงานไม่สำเร็จ: " + windowError.message);
  const eligible = (windows || []).filter(window => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(today)) ? today : themeWorkThaiDate(today);
    const days = themeWorkDaysLeft(today, window);
    return date && window.open_date && date >= window.open_date
      && days !== null && days <= THEME_WORK_REMINDER_LEAD_DAYS;
  });
  if (!eligible.length) return null;
  const requireMySession = async () => {
    const { data, error } = await sb.auth.getSession();
    if (error || data?.session?.user?.id !== userId) throw new Error("เซสชันหมดอายุ");
  };
  await requireMySession();
  const [{ data:allOwned, error:subjectError }, untrackedIds] = await Promise.all([
    sb.from("subjects")
      .select("id,name,code,year,term,grade_level,owner_id,subject_type,curriculum_id")
      .eq("year", year).eq("owner_id", userId),
    loadUntrackedCurriculumIds("track_theme_works")
  ]);
  if (subjectError) throw new Error("โหลดวิชาของฉันไม่สำเร็จ: " + subjectError.message);
  await requireMySession();
  const owned = (allOwned || []).filter(subject => !untrackedIds.has(subject.curriculum_id));
  const ownedIds = owned.map(subject => subject.id);
  if (!ownedIds.length) return null;
  const { data:childLinks, error:childError } = await sb.from("integration_members")
    .select("integrated_subject_id,member_subject_id").in("member_subject_id", ownedIds);
  if (childError) throw new Error("โหลดวิชาบูรณาการไม่สำเร็จ: " + childError.message);
  const ownHeads = (owned || []).filter(subject => subject.subject_type === "บูรณาการ").map(subject => subject.id);
  let headLinks = [];
  if (ownHeads.length) {
    const { data, error } = await sb.from("integration_members")
      .select("integrated_subject_id,member_subject_id").in("integrated_subject_id", ownHeads);
    if (error) throw new Error("โหลดวิชาบูรณาการไม่สำเร็จ: " + error.message);
    headLinks = data || [];
  }
  const members = [...new Map([...(childLinks || []), ...headLinks]
    .map(link => [`${link.integrated_subject_id}:${link.member_subject_id}`, link])).values()]
    .filter(link => ownedIds.includes(link.member_subject_id));
  const headIds = [...new Set((childLinks || []).map(link => link.integrated_subject_id))]
    .filter(id => !ownedIds.includes(id));
  let heads = [];
  if (headIds.length) {
    const { data, error } = await sb.from("subjects")
      .select("id,name,code,year,term,grade_level,owner_id,subject_type")
      .eq("year", year).in("id", headIds);
    if (error || (data || []).length !== headIds.length) throw new Error("โหลดวิชาหัวไม่สำเร็จ");
    heads = data;
  }
  const activeTerms = [...new Set(eligible.map(window => String(window.term)))];
  const [partRes, exemptionRes] = await Promise.all([
    sb.from("theme_work_parts").select("subject_id,term,status,submitted_at,reviewed_at")
      .in("subject_id", ownedIds).in("term", activeTerms),
    sb.from("theme_work_exemptions").select("subject_id,term,reason")
      .in("subject_id", ownedIds).in("term", activeTerms)
  ]);
  if (partRes.error) throw new Error("โหลดผลงานของฉันไม่สำเร็จ: " + partRes.error.message);
  if (exemptionRes.error) throw new Error("โหลดรายการไม่ต้องส่งไม่สำเร็จ: " + exemptionRes.error.message);
  await requireMySession();
  const subjects = [...(owned || []), ...heads];
  const units = activeTerms.flatMap(term => buildThemeWorkUnits({ subjects, members,
    parts:partRes.data || [], exemptions:exemptionRes.data || [], term })
    .filter(unit => unit.parts.some(item => item.ownerId === userId))
    .filter(unit => !headLinks.some(link => link.integrated_subject_id === unit.subject.id)
      || unit.kind === "integrated")
    .map(unit => ({ ...unit, term })));
  return pickThemeWorkReminder({ windows:eligible, units, userId, today });
}

export function summarizeThemeWorks(units) {
  const result = { total: 0, missing: 0, exempt: 0, match: 0, adjust: 0, none: 0,
    unreviewed: 0, reviewed: 0, late: 0, returned: 0, missingTeachers: 0 };
  const teachers = new Set();
  for (const unit of units || []) for (const item of unit.parts || []) {
    if (item.exemption && !item.part) { result.exempt++; continue; }
    result.total++;
    const part = item.part;
    if (!part) {
      result.missing++;
      if (item.ownerId) teachers.add(item.ownerId);
      continue;
    }
    if (part.status in result && ["match", "adjust", "none"].includes(part.status)) result[part.status]++;
    if (part.reviewed_at) result.reviewed++;
    else result.unreviewed++;
    if (themeWorkReturnState(part) === "pending") result.returned++;
    if (themeWorkLateDays(part.submitted_at, unit.dueDate)) result.late++;
  }
  result.missingTeachers = teachers.size;
  return result;
}

export function validateThemeWorkForm({ workName, themeUrl, status, note, nextPlan, workUrl }) {
  const errors = {};
  const urlOk = value => /^https?:\/\/\S+/i.test(String(value || "").trim());
  if (!String(workName || "").trim()) errors.workName = "ระบุชื่อผลงาน";
  if (!urlOk(themeUrl)) errors.themeUrl = "ใส่ลิงก์เอกสารธีมที่ขึ้นต้นด้วย http:// หรือ https://";
  if (!["match", "adjust", "none"].includes(status)) errors.status = "เลือกสถานะผลงาน";
  if (["adjust", "none"].includes(status) && !String(note || "").trim()) errors.note = "ระบุหมายเหตุ";
  if (status === "none" && !String(nextPlan || "").trim()) errors.nextPlan = "ระบุแผนต่อ";
  if (status !== "none" && !urlOk(workUrl))
    errors.workUrl = "ใส่ลิงก์ผลงานที่ขึ้นต้นด้วย http:// หรือ https://";
  return errors;
}

export async function loadThemeWorkData({ year, term }) {
  const requests = [
    ["subjects", fetchAllRows(() => sb.from("subjects")
      .select("id,name,code,year,term,grade_level,owner_id,subject_type,curriculum_id").eq("year", year))],
    ["members", fetchAllRows(() => sb.from("integration_members")
      .select("integrated_subject_id,member_subject_id"), ["integrated_subject_id", "member_subject_id"])],
    ["works", fetchAllRows(() => sb.from("theme_works").select("*").eq("term", term))],
    ["parts", fetchAllRows(() => sb.from("theme_work_parts").select("*").eq("term", term))],
    ["exemptions", fetchAllRows(() => sb.from("theme_work_exemptions").select("*").eq("term", term))],
    ["departed", sb.rpc("theme_work_departed_owners")],
    ["profiles", fetchAllRows(() => sb.from("profiles").select("id,name"))],
    ["windows", fetchAllRows(() => sb.from("theme_work_windows").select("*")
      .eq("year", year).eq("term", term), ["year", "term"])]
  ];
  const [untrackedIds, ...values] = await Promise.all([
    loadUntrackedCurriculumIds("track_theme_works"),
    ...requests.map(async ([label, request]) => {
      const result = await request;
      if (result.error) throw new Error(`โหลด${label}ไม่สำเร็จ: ${result.error.message}`);
      return result.data || [];
    })
  ]);
  const [allSubjects, allMembers, allWorks, allParts, allExemptions, departed, profiles, windows] = values;
  const subjects = allSubjects.filter(subject => !untrackedIds.has(subject.curriculum_id));
  const subjectIds = new Set(subjects.map(subject => subject.id));
  const members = allMembers.filter(member => subjectIds.has(member.integrated_subject_id)
    && subjectIds.has(member.member_subject_id));
  const works = allWorks.filter(work => subjectIds.has(work.subject_id));
  const parts = allParts.filter(part => subjectIds.has(part.subject_id));
  const exemptions = allExemptions.filter(row => subjectIds.has(row.subject_id));
  return { subjects, members, works, parts, exemptions,
    departedOwnerIds:new Set(departed.map(row => row.user_id)), profiles, window: windows[0] || null };
}

export async function exemptThemeWorkParts(subjectIds, term, reason) {
  const note = String(reason || "").trim();
  if (!note) throw new Error("ระบุเหตุผล");
  const ids = [...new Set(subjectIds || [])];
  if (!ids.length) throw new Error("เลือกวิชาที่ไม่ต้องส่ง");
  const { data, error } = await sb.from("theme_work_exemptions")
    .insert(ids.map(subject_id => ({ subject_id, term, reason:note }))).select("*");
  if (error) throw new Error(error.message);
  if ((data || []).length !== ids.length) throw new Error("บันทึกไม่ครบทุกวิชา กรุณาโหลดใหม่แล้วตรวจรายการ");
  return data;
}

export async function unexemptThemeWork(ids) {
  const values = [...new Set(ids || [])];
  if (!values.length) throw new Error("ยกเลิกไม่สำเร็จ (ไม่มีสิทธิ์หรือถูกยกเลิกไปแล้ว)");
  const { data, error } = await sb.from("theme_work_exemptions").delete().in("id", values).select("id");
  if (error) throw new Error(error.message);
  if ((data || []).length !== values.length) throw new Error("ยกเลิกไม่สำเร็จ (ไม่มีสิทธิ์หรือถูกยกเลิกไปแล้ว)");
  return data;
}

export async function submitThemeWorkPart({ unit, ownSubjectIds, term, form }) {
  const ids = [...new Set(ownSubjectIds || [])];
  const own = ids.map(id => unit.parts.find(item => item.subject.id === id));
  if (!ids.length || own.some(item => !item)) throw new Error("ไม่พบส่วนของวิชาที่จะส่ง");
  let work = unit.work;
  if (!work) {
    const result = await sb.from("theme_works").insert({
      subject_id: unit.subject.id, term
    }).select("*").single();
    if (result.error?.code === "23505") {
      const current = await sb.from("theme_works").select("*")
        .eq("subject_id", unit.subject.id).eq("term", term).single();
      if (current.error) throw new Error(current.error.message);
      work = current.data;
    } else if (result.error) throw new Error(result.error.message);
    else work = result.data;
  }
  const fields = { work_name: form.workName.trim(), theme_url: form.themeUrl.trim(),
    status: form.status, note: form.note.trim() || null,
    next_plan: form.status === "none" ? form.nextPlan.trim() : null,
    work_url: form.status === "none" ? null : form.workUrl.trim() || null };
  const parts = [];
  for (const item of own) {
    if (item.part?.reviewed_at) continue;
    const result = item.part
      ? await sb.from("theme_work_parts").update(fields).eq("id", item.part.id).select("*").single()
      : await sb.from("theme_work_parts").insert({
        ...fields, work_id: work.id, subject_id: item.subject.id, term
      }).select("*").single();
    if (result.error) throw new Error(`บันทึกแล้ว ${parts.length} จาก ${ids.length} วิชา: ${result.error.message}`);
    parts.push(result.data);
  }
  return { work, parts };
}

export async function saveThemeWorkWindow({ year, term, openDate, dueDate }) {
  const { data, error } = await sb.from("theme_work_windows").upsert({
    year, term, open_date: openDate, due_date: dueDate
  }, { onConflict: "year,term" }).select("*").single();
  if (error) throw new Error(error.message);
  return data;
}

// ส่งกลับให้แก้: trigger ใส่เวลา/ชื่อผู้ส่งกลับ และปลดตรวจเอง · เหตุผลว่างไม่ยิง (check ในฐานบังคับซ้ำ)
export async function returnThemeWork(partIds, note) {
  const text = String(note || "").trim();
  if (!text) throw new Error("บอกครูว่าต้องแก้อะไร");
  if (!partIds?.length) return [];
  const { data, error } = await sb.from("theme_work_parts")
    .update({ returned_at: new Date().toISOString(), return_note: text })
    .in("id", partIds).select("*");
  if (error) throw new Error(error.message);
  return data;
}

// ข้อแนะนำสำหรับเทอมหน้า · ไม่ปลดล็อก · ค่าว่าง = ลบข้อแนะนำ
export async function setThemeWorkReviewNote(partIds, note) {
  if (!partIds?.length) return [];
  const { data, error } = await sb.from("theme_work_parts")
    .update({ review_note: String(note || "").trim() || null })
    .in("id", partIds).select("*");
  if (error) throw new Error(error.message);
  return data;
}

export const THEME_WORK_SCORE_LABELS = { 1:"ควรปรับปรุง", 2:"พอใช้", 3:"ดี", 4:"ดีมาก" };

// ยืนยันตรวจ = คะแนน 1–4 (บังคับ · trigger บังคับซ้ำ) + ความคิดเห็น (ไม่บังคับ · ค่าว่าง = ลบ) ใน update เดียว
export async function confirmThemeWorkReview(partIds, score, note) {
  const value = Number(score);
  if (!Number.isInteger(value) || value < 1 || value > 4) throw new Error("ให้คะแนน 1–4 ก่อนยืนยันตรวจ");
  if (!partIds?.length) return [];
  const { data, error } = await sb.from("theme_work_parts")
    .update({ reviewed_at: new Date().toISOString(), review_score: value, review_note: String(note || "").trim() || null })
    .in("id", partIds).select("*");
  if (error) throw new Error(error.message);
  return data;
}

export async function setThemeWorkReviewed(partIds, reviewed) {
  if (!partIds?.length) return [];
  const { data, error } = await sb.from("theme_work_parts")
    .update({ reviewed_at: reviewed ? new Date().toISOString() : null })
    .in("id", partIds).select("*");
  if (error) throw new Error(error.message);
  return data;
}

// ใช้สูตรเดียวกับ transport-report.html buildStudents/outstandingStudents; จำกัดข้อมูลที่ห้องครู
export async function loadRoomTransportDebtors({ year, yearRange, today, grade_level, classroom }) {
  const placementRes = await fetchAllRows(() => sb.from("student_year_placements")
    .select("student_id").eq("year", year).eq("grade_level", grade_level).eq("classroom", classroom), "student_id");
  if (placementRes.error) throw new Error("โหลดรายชื่อนักเรียนใช้รถไม่สำเร็จ: " + placementRes.error.message);
  const ids = [...new Set((placementRes.data || []).map(row => row.student_id))];
  if (!ids.length) return { count:0, unknown:0 };
  const [periodRes, attendanceRes, overrideRes, paymentRes, openingRes] = await Promise.all([
    fetchAllRows(() => sb.from("student_transport").select("id,student_id,year,zone_id,billing_mode,trip_mode,rate_amount,start_date,end_date")
      .eq("year", year).in("student_id", ids), ["student_id","start_date","id"]), // scale-ok: เฉพาะรายชื่อนักเรียนห้องที่เลือก
    fetchAllRows(() => sb.from("daily_attendance").select("id,student_id,attend_date,status")
      .eq("year", year).in("student_id", ids).gte("attend_date", yearRange.start).lte("attend_date", today), ["attend_date","student_id","id"]), // scale-ok: เฉพาะรายชื่อนักเรียนห้องที่เลือก
    fetchAllRows(() => sb.from("transport_day_overrides").select("id,student_id,charge_date,amount")
      .eq("year", year).in("student_id", ids).gte("charge_date", yearRange.start).lte("charge_date", today), ["charge_date","student_id","id"]), // scale-ok: เฉพาะรายชื่อนักเรียนห้องที่เลือก
    fetchAllRows(() => sb.from("transport_payments").select("id,student_id,amount")
      .eq("year", year).in("student_id", ids), ["student_id","id"]), // scale-ok: เฉพาะรายชื่อนักเรียนห้องที่เลือก
    fetchAllRows(() => sb.from("transport_opening_debts").select("student_id,amount")
      .eq("year", year).in("student_id", ids), "student_id") // scale-ok: เฉพาะรายชื่อนักเรียนห้องที่เลือก
  ]);
  for (const [label, result] of [["ช่วงใช้รถ",periodRes],["เช็คชื่อ",attendanceRes],["ยอดที่แก้",overrideRes],["รายการรับเงิน",paymentRes],["หนี้ยกมา",openingRes]]) {
    if (result.error) throw new Error(`โหลด${label}ไม่สำเร็จ: ${result.error.message}`);
  }
  const periods = periodRes.data || [];
  if (!periods.length) return { count:0, unknown:0 };
  const zones = [...new Set(periods.map(row => row.zone_id).filter(Boolean))];
  const rateRes = zones.length ? await fetchAllRows(() => sb.from("transport_month_rates")
    .select("year,ym,zone_id,trip_mode,amount").eq("year", year).in("zone_id", zones), ["year","ym","zone_id","trip_mode"]) : { data:[], error:null };
  if (rateRes.error) throw new Error("โหลดอัตราค่ารถไม่สำเร็จ: " + rateRes.error.message);
  let count = 0, unknown = 0;
  for (const studentId of new Set(periods.map(row => row.student_id))) {
    const mine = rows => (rows || []).filter(row => row.student_id === studentId);
    const charges = computeTransportCharges({ periods:mine(periods), attendance:mine(attendanceRes.data),
      overrides:mine(overrideRes.data), monthRates:rateRes.data || [],
      openingDebt:mine(openingRes.data)[0]?.amount || 0, from:yearRange.start, to:today });
    const notKnown = charges.unannouncedMonths.length > 0;
    if (notKnown) unknown++;
    if (notKnown || computeTransportOutstanding(charges, mine(paymentRes.data)) > 0) count++;
  }
  return { count, unknown };
}
