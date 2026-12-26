export { pdfFileError, driveFileId, MAX_PDF_BYTES } from '../shared/doc-files.js?v=20261222-1';

const escapeText = value => value.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

function trimUrlEnd(url) {
  if (!/[.,;:!?)}\]]$/.test(url)) return url;

  // เก็บวงเล็บที่จับคู่ได้ใน URL ส่วนวงเล็บปิดเกินคู่และเครื่องหมายท้ายคืนให้ข้อความเดิม
  const opening = {')':'(', ']':'[', '}':'{'};
  const counts = {'(':0, '[':0, '{':0};
  const unmatched = new Set();
  for (const bracket of url.matchAll(/[()[\]{}]/g)) {
    const [ch] = bracket;
    const pair = opening[ch];
    if (!pair) counts[ch]++;
    else if (counts[pair]) counts[pair]--;
    else unmatched.add(bracket.index);
  }
  let end = url.length;
  while (end && (/[.,;:!?]/.test(url[end - 1]) || unmatched.has(end - 1))) end--;
  return url.slice(0, end);
}

export function linkifyText(text) {
  const input = String(text ?? '');
  let html = '';
  let start = 0;
  // ข้อความไทยที่พิมพ์ติดท้ายลิงก์ให้แสดงต่อจากลิงก์
  for (const match of input.matchAll(/https?:\/\/[^\s<>"'\u0E00-\u0E7F]+/gi)) {
    const [candidate] = match;
    const url = trimUrlEnd(candidate);
    let parsed;
    try { parsed = new URL(url); } catch { continue; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;

    const label = parsed.hostname.replace(/^www\./i, '') + (parsed.pathname === '/' ? '' : '/…');
    const href = escapeText(url);
    html += escapeText(input.slice(start, match.index));
    html += `<a href="${href}" target="_blank" rel="noopener noreferrer" title="${href}" class="text-link">${escapeText(label)} ↗<span class="sr-only"> (เปิดแท็บใหม่)</span></a>`;
    html += escapeText(candidate.slice(url.length));
    start = match.index + candidate.length;
  }
  return html + escapeText(input.slice(start));
}

// ต้องตรงกับ check constraint lesson_plans_plan_url_ok ใน schema.sql ทุกตัวอักษร
export const PLAN_PDF_URL_RE = /^https:\/\/(drive\.google\.com\/(file\/d\/[A-Za-z0-9_-]+|open\?id=[A-Za-z0-9_-]+)|\S+\.pdf([?#]\S*)?$)/i;
export function pdfUrlError(url) {
  const value = String(url || '').trim();
  if (!value) return 'ใส่ลิงก์';
  if (!/^https:\/\//i.test(value)) return 'ต้องขึ้นต้นด้วย https://';
  if (/^https:\/\/docs\.google\.com\/(document|presentation|spreadsheets)(\/|$)/i.test(value)) return 'ลิงก์นี้เป็น Google Docs/Slides/Sheets ไม่ใช่ไฟล์ PDF — ดาวน์โหลดเป็น PDF แล้วอัปขึ้น Drive ก่อน';
  if (/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders(?:\/|$)/i.test(value)) return 'ลิงก์นี้เป็นโฟลเดอร์ ให้ใช้ลิงก์ของไฟล์ PDF';
  return PLAN_PDF_URL_RE.test(value) ? null : 'ใช้ลิงก์ไฟล์ Google Drive หรือลิงก์ที่ลงท้าย .pdf';
}
// ใช้กับแผนอนุบาลเท่านั้น ลิงก์วัดผลของแผนเก่าชี้ไปที่ไฟล์แผน
export function kgAssessmentMissing(plan) {
  return Boolean(plan.plan_url && plan.assessment_url === plan.plan_url);
}
export function planOverallStatus(plan, assessmentMissing = false) {
  const assessment = assessmentMissing ? 'ส่งแล้ว' : plan.assessment_status;
  if ([plan.plan_status, assessment].includes('ขอให้แก้')) return 'ขอให้แก้';
  if ([plan.plan_status, assessment].includes('รอตรวจ')) return 'รอตรวจ';
  return plan.plan_status === 'ผ่าน' && assessment === 'ผ่าน' ? 'ผ่าน' : 'ส่งแล้ว';
}
export function isIntegratedParent(subject, integrationMembers = []) {
  return subject.subject_type === 'บูรณาการ' || integrationMembers.some(row => String(row.integrated_subject_id) === String(subject.id));
}
export function applyPlanGroups(subjects, groupRows = []) {
  const visibleIds = new Set(subjects.map(subject => subject.id));
  const byHome = new Map(), byMember = new Map();
  for (const row of groupRows) {
    // ถ้าวิชาหลักโหลดมาไม่ครบ ให้ยังแสดงวิชารองตามเดิม
    if (!visibleIds.has(row.home_id)) continue;
    if (!byHome.has(row.home_id)) {
      byHome.set(row.home_id, {group_name:row.group_name ?? null, group_parent:row.parent_id ?? null, group_member_ids:[row.home_id]});
    }
    if (row.subject_id !== row.home_id && !byMember.has(row.subject_id)) {
      byHome.get(row.home_id).group_member_ids.push(row.subject_id);
    }
    byMember.set(row.subject_id,row.home_id);
  }
  return subjects.filter(({id}) => !byMember.has(id) || byMember.get(id) === id)
    .map(subject => byHome.has(subject.id) ? {...subject,...byHome.get(subject.id)} : subject);
}
export async function loadPlanGroupRows(fetchGroups) {
  try {
    const {data,error} = await fetchGroups();
    if (error) throw error;
    return data ?? [];
  } catch (error) {
    console.warn('โหลดกลุ่มแผนการสอนไม่สำเร็จ',error);
    return [];
  }
}
export function summarizeSubjectPlans({ target, plans = [], kindergarten = false }) {
  const count = Number(target?.plan_count ?? target) || 0;
  const submitted = plans.length;
  const statuses = {'ผ่าน':0,'ขอให้แก้':0,'รอตรวจ':0,'ส่งแล้ว':0};
  let missingAssessment = 0;
  for (const plan of plans) {
    const assessmentMissing = kindergarten && kgAssessmentMissing(plan);
    if (assessmentMissing) missingAssessment++;
    statuses[planOverallStatus(plan, assessmentMissing)]++;
  }
  const complete = count > 0 && submitted >= count && missingAssessment === 0;
  const {'ผ่าน':passed, 'ขอให้แก้':fix, 'รอตรวจ':waiting, 'ส่งแล้ว':sent} = statuses;
  return { target:count, submitted, passed, waiting, sent, fix, missing:Math.max(0, count - submitted),
    ...(kindergarten ? {missingAssessment} : {}),
    state:!submitted ? 'none' : complete ? 'complete' : 'partial' };
}
export function samplingSummary({ plans = [], sampleCount, defaultCount }) {
  const sampled = plans.filter(plan => plan.plan_reviewed_at || plan.assessment_reviewed_at).length;
  const target = Math.min(Number(sampleCount ?? defaultCount) || 0,plans.length);
  const remaining = Math.max(0,target-sampled);
  return {sampled,target,remaining,done:remaining === 0};
}
export function planSlots(target, plans = []) {
  const count = Math.max(Number(target?.plan_count ?? target) || 0, ...plans.map(plan => Number(plan.seq)), 0);
  const bySeq = new Map(plans.map(plan => [Number(plan.seq), plan]));
  return Array.from({ length:count }, (_, i) => ({ seq:i + 1, plan:bySeq.get(i + 1) || null }));
}
export function sortPlansForTeacher(slots) {
  const rank = slot => !slot.plan ? 2 : planOverallStatus(slot.plan) === 'ขอให้แก้' ? 0 : 1;
  return [...slots].sort((a, b) => rank(a) - rank(b) || a.seq - b.seq);
}
export function queueLabel(plan) {
  const docs = [];
  if (plan.plan_status === 'รอตรวจ') docs.push('แผน');
  if (plan.assessment_status === 'รอตรวจ') docs.push('วัดผล');
  return docs.length ? 'ส่งแก้: ' + docs.join(' + ') : '';
}
export function subjectsForPlanTerm(subjects, { year, term }) {
  return subjects.filter(subject => String(subject.year) === String(year) && (subject.term == null || String(subject.term) === String(term)));
}
export const PLAN_COLUMNS = 'id,subject_id,seq,title,planned_periods,plan_url,assessment_url,plan_status,plan_stars,plan_comment,plan_reviewed_at,assessment_status,assessment_stars,assessment_comment,assessment_reviewed_at,teacher_seen_at,submitted_at,created_by,created_by_name,teacher_note';
export const SUBJECT_COLUMNS = 'id,name,code,level,grade_level,term,year,subject_type,owner_id,curriculum_id';

export const KG_LOG_FIELDS = [
  ['learning_outcome','1. ผลการจัดประสบการณ์'],
  ['problem','2. ปัญหา/อุปสรรค'],
  ['improvement','3. แนวทางปรับปรุง/ช่วยเหลือ'],
  ['assigned_work','4. งานที่มอบหมาย/ชิ้นงาน']
];

export function kgLessonPlanUrl(year, planId) {
  return 'lesson-plans.html?'+new URLSearchParams({year,plan:planId});
}

// คืนข้อมูลแถวข้อความล้วนให้การ์ดงานของฉันใช้ renderer/escape เดิม
export function lessonPlanAlertRows(data) {
  if (!data || typeof data !== 'object') return [];
  const rows = [], list = key => Array.isArray(data[key]) ? data[key] : [];
  const row = (kind, text, href, linkLabel) => ({kind,text,href,linkLabel});
  const planQuery = plan => 'year='+encodeURIComponent(data.year ?? '')+'&term='+encodeURIComponent(plan.term ?? '')+'&plan='+encodeURIComponent(plan.plan_id ?? '');
  for (const plan of list('fix')) {
    rows.push(row('ค้าง','แผนการสอนถูกขอให้แก้ · '+(plan.group_name || plan.name)+' แผนที่ '+plan.seq+' · '+(plan.docs || []).join(' + '),'academic/lesson-plans.html?'+planQuery(plan),'ไปแก้'));
  }
  const incomplete = list('incomplete');
  if (incomplete.length) {
    const subject = incomplete[0];
    const name = subject.group_name || subject.name;
    rows.push(row('ค้าง',incomplete.length > 1 ? 'แผนการสอนยังไม่ครบ '+incomplete.length+' วิชา' : subject.plan_count == null ? 'ยังไม่มีแผนการสอน · '+name : 'แผนการสอนส่งแล้ว '+subject.submitted+'/'+subject.plan_count+' · '+name,'academic/lesson-plans.html','ส่งแผน'));
  }
  const missingAssessment = list('missing_assessment');
  if (missingAssessment.length) {
    const subject = missingAssessment[0], multiple = missingAssessment.length > 1;
    const detail = multiple ? missingAssessment.length+' วิชา' : subject.count+' สัปดาห์ · '+(subject.group_name || subject.name);
    rows.push(row('ค้าง','แผนอนุบาลยังไม่ส่งไฟล์วัดผล '+detail,'academic/lesson-plans.html'+(multiple ? '' : '?'+planQuery(subject)),'ส่งไฟล์วัดผล'));
  }
  const passed = list('passed');
  if (passed.length) rows.push(row('รอคุณ',passed.length > 1 ? 'แผนการสอนผ่านการตรวจแล้ว '+passed.length+' แผน' : 'แผนการสอนผ่านการตรวจแล้ว · '+(passed[0].group_name || passed[0].name)+' แผนที่ '+passed[0].seq,'academic/lesson-plans.html?ack=1'+(passed.length === 1 ? '&'+planQuery(passed[0]) : ''),'ดูผล'));
  if (data.review?.waiting > 0) rows.push(row('รอคุณ','แผนการสอนรอตรวจซ้ำ '+data.review.waiting+' แผน · จากครู '+data.review.teachers+' คน','academic/lesson-plan-review.html?tab=queue','ไปตรวจ'));
  if (data.review?.subjects_to_sample > 0) rows.push(row('รอคุณ','วิชาที่ยังสุ่มตรวจแผนไม่ครบ '+data.review.subjects_to_sample+' วิชา','academic/lesson-plan-review.html?tab=queue','ไปตรวจ'));
  return rows;
}
