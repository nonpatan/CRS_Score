import { sb, fetchAllRows, fetchAllRowsByIds, isRegularStudent, isAutoPresentStudent, isAutoAbsentStudent, GRADE_ORDER,
  getActiveYear, getAcademicYears, academicYearOf, academicTermOf, bangkokNow, toDateStr, isKindergartenSubject,
  loadIslamicCurriculumIds, isIslamicSubject, hasActiveCompetencyCurriculum } from "../supabase-client.js?v=20261227-7";
import { gradeDate, gradeEscape, gradeRpc, installGradeStyles } from "./grade-lock.js?v=9";

import { EXIT_ITEMS_TITLE, gradeUsesExitItems, gradeUsesLiteracy, loadLiteracyCurriculumIds, loadTraitItems } from "./trait-items.js?v=2";

const today = () => toDateStr(bangkokNow());
const annual = grade => grade.startsWith("ป.");
const roomName = room => room.grade + "/" + room.room;
const roomKey = room => [room.grade, room.room].join("|");
const compareRooms = (a, b) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade) ||
  String(a.room).localeCompare(String(b.room), "th", { numeric:true });
const halfFor = term => term === "1" ? "กลางปี" : "ปลายปี";

// พักการเรียนยังมีสิทธิ์ซ่อม แม้ left_school จะเป็น true
const isTransferredOrWithdrawn = student => student?.status === "ย้ายสถานศึกษา" || student?.status === "ลาออก";
const excludedFromRelease = student => student?.graduated === true || isTransferredOrWithdrawn(student);

export function loadGradeReleasePlacements(year) {
  return fetchAllRows(() => sb.from("student_year_placements")
    .select("id,student_id,grade_level,classroom,student:student_id(id,name,student_no,student_type,graduated,status)")
    .eq("year", year), ["grade_level", "classroom", "id"]);
}

export function releaseRooms(placements) {
  const rooms = new Map();
  for (const p of placements) {
    if (!p.grade_level || !p.classroom || !p.student || !/^[ปม]\./.test(p.grade_level)) continue;
    if (excludedFromRelease(p.student)) continue;
    const room = { grade:p.grade_level, room:p.classroom };
    const key = roomKey(room);
    if (!rooms.has(key)) rooms.set(key, { ...room, students:[] });
    if (isRegularStudent(p.student)) rooms.get(key).students.push({ ...p.student, grade_level:room.grade, classroom:room.room });
  }
  return [...rooms.values()].sort(compareRooms);
}

export function gradeRepairCandidates(results, blockedSubjectsFor, parentByMember) {
  const pairs = new Map();
  for (const [student_id, entry] of results) {
    if (excludedFromRelease(entry.student)) continue;
    for (const [subject_id, { code }] of blockedSubjectsFor(entry, parentByMember)) {
      const key = subject_id + "|" + student_id;
      if (!pairs.has(key) || code === "มส.") pairs.set(key, { subject_id, student_id, code });
    }
  }
  return [...pairs.values()];
}

export function staleCompetencyRooms(rooms, placements, logs, published) {
  const byStudent = new Map(placements.map(p => [p.student_id, roomKey({ grade:p.grade_level, room:p.classroom })]));
  const latest = new Map();
  for (const row of published) {
    const room = byStudent.get(row.student_id);
    if (room) latest.set(room, Math.max(latest.get(room) || 0, Date.parse(row.published_at)));
  }
  const stale = new Set();
  for (const row of logs) {
    const room = byStudent.get(row.student_id);
    if (room && Date.parse(row.created_at) > (latest.get(room) || 0)) stale.add(room);
  }
  return rooms.filter(room => stale.has(roomKey(room)));
}

export function competencyPublishRows(perStudent) {
  return perStudent.flatMap(entry => entry.results.map(({ competency, combined }) => ({
    student_id:entry.student.id,
    competency_id:competency.id,
    complete:!!combined?.complete,
    score:combined?.complete ? combined.score : null,
    level:combined?.complete ? combined.level : null
  })));
}

async function visitReleaseRooms({ rooms, cancelled, progress, compute, onRows }) {
  for (const [index, room] of rooms.entries()) {
    if (cancelled()) return;
    progress(`ห้อง ${index + 1}/${rooms.length} · ${roomName(room)}`, index, rooms.length);
    if (!room.students.length) continue;
    try {
      const rows = await compute(room);
      if (cancelled()) return;
      if (rows.length) await onRows(rows);
    } catch (error) {
      throw new Error(`ห้อง ${roomName(room)} · ${error.message}`);
    }
  }
}

export function gradeReleaseDoneMessage({ isRefresh = false, published = 0, repairs = 0, usesCompetency = true } = {}) {
  if (isRefresh) return `บันทึกสมรรถนะใหม่ ${published} ห้อง`;
  return usesCompetency
    ? `อนุมัติแล้ว · บันทึกสมรรถนะ ${published} ห้อง · รายชื่อซ่อม ${repairs} รายการ`
    : `อนุมัติแล้ว · รายชื่อซ่อม ${repairs} รายการ`;
}

export async function runGradeRelease({ rooms, cancelled, progress, compute, publish, repairs, approve }) {
  let published = 0;
  await visitReleaseRooms({ rooms, cancelled, progress, compute,
    onRows:async rows => { await publish(rows); published++; } });
  if (cancelled()) return { cancelled:true, published };
  if (!approve) return { published };
  progress("กำลังรวบรวมรายชื่อนักเรียนที่ติด ร./มส.", rooms.length, rooms.length);
  const repairRows = await repairs();
  if (cancelled()) return { cancelled:true, published };
  progress("กำลังอนุมัติและล็อกคะแนน");
  await approve(repairRows);
  return { published, repairs:repairRows.length };
}

const read = async promise => {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
};

// ประถมใช้วิชารายปี แต่คะแนนเก็บและคะแนนสอบต้องอยู่ในช่วงที่ตรวจ
function inReleasePeriod(subject, term, value, external = false) {
  if (!subject || !/^[ปม]\./.test(subject.grade_level || "")) return false;
  if (annual(subject.grade_level)) return value === halfFor(term);
  return subject.term === term && (!external || value === "ทั้งวิชา");
}

async function loadPrecheckEvidence({ year, term, scopedSubjects }, yearSubjects, cancelled) {
  const [islamicIds, literacyIds, items] = await Promise.all([
    loadIslamicCurriculumIds(), loadLiteracyCurriculumIds(), loadTraitItems(year)
  ]);
  if (cancelled()) return;
  const literacyGrades = new Set([...new Set(yearSubjects.map(row => row.grade_level))]
    .filter(grade => gradeUsesLiteracy(yearSubjects, grade, literacyIds)));
  if (literacyGrades.size && !items.literacy) throw new Error("ไม่พบรายการอ่าน คิดวิเคราะห์ และเขียนของปีนี้ กรุณาติดต่อฝ่ายวิชาการ");
  const traitIds = new Set(items.traits.map(item => item.id));
  const subjects = new Map(scopedSubjects.filter(row => !isIslamicSubject(row, islamicIds)).map(row => [row.id, row]));
  const ids = [...subjects.keys()];
  const bySubject = (table, columns) => read(fetchAllRowsByIds(chunk =>
    sb.from(table).select(columns).in("subject_id", chunk), ids));
  const [enrollments, exams, external, traits, collections] = await Promise.all([
    bySubject("enrollments", "id,subject_id,student_id"),
    bySubject("exam_scores", "id,subject_id,student_id,half"),
    bySubject("external_subject_results", "id,subject_id,student_id,part"),
    read(fetchAllRows(() => sb.from("student_trait_results").select("id,student_id,trait_id")
      .eq("year", year).eq("term", term))),
    read(fetchAllRowsByIds(chunk => sb.from("collections")
      .select("id,half,indicator:indicators!inner(unit:units!inner(subject_id))")
      .in("indicator.unit.subject_id", chunk), ids))
  ]);
  if (cancelled()) return;
  const collectionSubjects = new Map();
  for (const row of collections) {
    const subjectId = row.indicator.unit.subject_id;
    if (inReleasePeriod(subjects.get(subjectId), term, row.half)) collectionSubjects.set(row.id, subjectId);
  }
  const scores = await read(fetchAllRowsByIds(chunk => sb.from("scores").select("id,student_id,collection_id")
    .in("collection_id", chunk), [...collectionSubjects.keys()]));
  const pair = row => row.subject_id + "|" + row.student_id;
  const enrolled = new Set(enrollments.map(pair)), scored = new Set();
  for (const row of exams) {
    if (enrolled.has(pair(row)) && inReleasePeriod(subjects.get(row.subject_id), term, row.half)) scored.add(row.student_id);
  }
  for (const row of scores) {
    if (enrolled.has(collectionSubjects.get(row.collection_id) + "|" + row.student_id)) scored.add(row.student_id);
  }
  const exitItemIds = new Set(items.exitItems.map(item => item.id));
  const exitResults = new Map();
  if (term === "2" && exitItemIds.size) {
    for (const { student_id, trait_id } of traits) {
      if (!exitItemIds.has(trait_id)) continue;
      if (!exitResults.has(student_id)) exitResults.set(student_id, new Set());
      exitResults.get(student_id).add(trait_id);
    }
  }
  return {
    scored,
    external:new Set(external.filter(row => inReleasePeriod(subjects.get(row.subject_id), term, row.part)).map(row => row.student_id)),
    traits:new Set(traits.filter(row => traitIds.has(row.trait_id)).map(row => row.student_id)),
    literacy:new Set(traits.filter(row => row.trait_id === items.literacy?.id).map(row => row.student_id)),
    literacyGrades, exitItemCount:exitItemIds.size, exitResults
  };
}

export function precheckWarnings({ placements, repairRows, incomplete, scored, external, traits, literacy = new Set(),
  literacyGrades = new Set(), term, exitItemCount = 0, exitResults = new Map() }) {
  const warnings = { competency:[], scores:[], special:[], traits:[], literacy:[], exitItems:[] };
  const repairs = new Set(repairRows.map(row => row.student_id));
  for (const { student, grade_level:grade, classroom:room } of placements) {
    if (!student || excludedFromRelease(student) || isAutoAbsentStudent(student) || !/^[ปม]\./.test(grade || "")) continue;
    const entry = { id:student.id, name:student.name, grade, room };
    if (isRegularStudent(student)) {
      const count = incomplete.get(student.id);
      if (count && !repairs.has(student.id)) warnings.competency.push({ ...entry, count });
      if (!scored.has(student.id) && !external.has(student.id)) warnings.scores.push(entry);
      if (!traits.has(student.id)) warnings.traits.push(entry);
      if (literacyGrades.has(grade) && !literacy.has(student.id)) warnings.literacy.push(entry);
      if (exitItemCount && gradeUsesExitItems(grade, term, literacyGrades.has(grade))) {
        const missing = exitItemCount - (exitResults.get(student.id)?.size || 0);
        if (missing > 0) warnings.exitItems.push({ ...entry, count:missing });
      }
    }
    if (isAutoPresentStudent(student) && !external.has(student.id)) warnings.special.push(entry);
  }
  for (const rows of Object.values(warnings)) rows.sort((a, b) => compareRooms(a, b) || a.name.localeCompare(b.name, "th"));
  return warnings;
}

export async function runGradePrecheck(scope, run, cancelled, progress) {
  const incomplete = new Map();
  await visitReleaseRooms({ rooms:run.rooms, cancelled, progress, compute:run.compute, onRows:rows => {
    for (const row of rows) {
      if (!row.complete) incomplete.set(row.student_id, (incomplete.get(row.student_id) || 0) + 1);
    }
  } });
  if (cancelled()) return;
  progress("กำลังรวบรวมรายชื่อนักเรียนที่ติด ร./มส.", run.rooms.length, run.rooms.length);
  const repairRows = await run.repairs();
  if (cancelled()) return;
  progress("กำลังตรวจคะแนน ผลโอน และคุณลักษณะ…", run.rooms.length, run.rooms.length);
  const evidence = await loadPrecheckEvidence(scope, run.yearSubjects || scope.scopedSubjects, cancelled);
  if (cancelled()) return;
  const leftCount = new Set(run.placements.filter(p => isTransferredOrWithdrawn(p.student)).map(p => p.student_id)).size;
  return { warnings:precheckWarnings({ ...evidence, term:scope.term, placements:run.placements, repairRows, incomplete }),
    repairs:run.repairReport(repairRows), leftCount };
}

export function gradeRepairCsv(rows) {
  const cell = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  const header = ["ห้อง", "นักเรียน", "วิชา", "ผล", "ผ่านวิชาบูรณาการ"];
  return "\ufeff" + [header, ...rows.map(row => [row.room, row.name, row.subject, row.code, row.integrated])]
    .map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

const openRequests = (year, term) => read(fetchAllRows(() => {
  const query = sb.from("grade_edit_requests")
    .select("id,kind,term,subject:subjects(name),assessment:competency_assessments(name),grade_edit_request_students(student_id)")
    .eq("year", year).eq("status", "เปิดให้แก้");
  return term === "2" ? query.in("term", ["1", "2"]) : query.eq("term", term);
}));

async function loadReleaseSubjects(year, term) {
  const rows = await read(fetchAllRows(() => sb.from("subjects")
    .select("id,name,grade_level,term,level,curriculum_id").eq("year", year).or(`term.eq.${term},term.is.null`)));
  return rows.filter(subject => !isKindergartenSubject(subject));
}

async function loadPendingExams(year, term) {
  try {
    const rows = await read(fetchAllRows(() => sb.rpc("exam_close_pending", { p_year:year, p_mine:false }),
      ["grade_level", "code", "subject_id"]));
    // วิชารายปีของประถมปิดคะแนนสอบครั้งเดียวเมื่อจบภาค 2
    return rows.filter(row => !isKindergartenSubject(row) && (row.term === term || (term === "2" && row.term === null)));
  } catch {
    return null;
  }
}

const examCheckFailed = "ตรวจสถานะปิดคะแนนสอบไม่สำเร็จ";
const examStatus = pending => pending === null ? examCheckFailed : `ยังไม่ปิดคะแนนสอบ ${pending.length} วิชา`;

async function loadLockedRelease(year, term) {
  const [requests, repairs, placements, logs, published] = await Promise.all([
    openRequests(year, term),
    read(fetchAllRows(() => sb.from("grade_release_repairs")
      .select("id,subject_id,subject:subjects(name)").eq("year", year).eq("term", term).is("done_at", null))),
    read(loadGradeReleasePlacements(year)),
    read(fetchAllRows(() => {
      const query = sb.from("grade_edit_log").select("id,student_id,created_at,term").eq("year", year);
      return term === "2" ? query.or("term.eq.2,term.is.null,term.eq.1") : query.eq("term", term);
    })),
    read(fetchAllRows(() => sb.from("competency_published").select("student_id,competency_id,published_at")
      .eq("year", year).eq("term", term), ["student_id", "competency_id"]))
  ]);
  // ปลายปีประถมใช้คะแนนกลางปีร่วมด้วย
  const primary = new Set(placements.filter(p => annual(p.grade_level || "")).map(p => p.student_id));
  const relevant = term === "2" ? logs.filter(row => row.term !== "1" || primary.has(row.student_id)) : logs;
  return { requests, repairs, stale:staleCompetencyRooms(releaseRooms(placements), placements, relevant, published) };
}

const list = (items, empty) => items.length
  ? `<ul>${items.map(item => `<li>${gradeEscape(item)}</li>`).join("")}</ul>`
  : `<p class="hint">${gradeEscape(empty)}</p>`;

const warningTitles = {
  competency:"นักเรียนปกติสรุปสมรรถนะไม่ได้ ทั้งที่ไม่ติด ร./มส.",
  scores:"ไม่มีคะแนนภาคนี้เลยและไม่มีผลโอน",
  special:"ฮาฟีเซาะ/ฝากเรียนยังไม่มีผลสุ่ม",
  traits:"ยังไม่ประเมินคุณลักษณะ",
  literacy:"ยังไม่ประเมินอ่าน คิดวิเคราะห์ และเขียน",
  exitItems:EXIT_ITEMS_TITLE + " ยังไม่ครบ"
};

const periodLink = (file, { year, term }, params = {}, hash = "") =>
  file + "?" + new URLSearchParams({ year, term, ...params }) + hash;

function warningStudent(kind, row, scope) {
  let detail = "", file, params;
  if (kind === "competency") {
    detail = ` · ค้าง ${row.count} ด้าน`;
    file = "summary.html";
    params = { grade:row.grade, room:row.room, student:row.id };
  } else if (kind === "scores") {
    file = "transfer-results.html";
    params = { student:row.id };
  } else if (kind === "special") {
    file = "special-results.html";
    params = { grade:row.grade };
  } else {
    file = "traits.html";
    params = { room:roomKey(row) };
    if (kind === "exitItems") detail = ` · ขาด ${row.count} ข้อ`;
  }
  const label = gradeEscape(`${roomName(row)} · ${row.name}`);
  const url = periodLink(file, scope, params, kind === "competency" ? "#competency" : "");
  return `<li><a href="${gradeEscape(url)}">${label}</a>${gradeEscape(detail)}</li>`;
}

function warningGroup(label, body) {
  return `<details class="release-warning"><summary><span aria-hidden="true">⚠</span>
    <span>${label}</span></summary>${body}</details>`;
}

function examWarning({ year, pendingExams }) {
  const report = `<p><a href="exam-close-report.html?${gradeEscape(new URLSearchParams({ year }))}">ดูรายงานปิดคะแนนสอบ</a></p>`;
  if (pendingExams === null) {
    return warningGroup(examCheckFailed, '<p class="hint">กด “ตรวจก่อนอนุมัติ” เพื่อลองอีกครั้ง</p>' + report);
  }
  if (!pendingExams.length) return "";
  const subjects = pendingExams.map(({ code, name, grade_level, owner_name }) =>
    `${code || "—"} · ${name} · ${grade_level} · ${owner_name || "ไม่ระบุครู"}`);
  return warningGroup(`ยังไม่ปิดคะแนนสอบ · ${subjects.length} วิชา`, list(subjects) + report);
}

function renderPrecheck(result, scope) {
  const { warnings, repairs, leftCount } = result;
  const incompleteExams = examWarning(scope);
  const groups = Object.entries(warnings).filter(([, rows]) => rows.length);
  const needsReview = Boolean(incompleteExams || groups.length);
  const r = repairs.filter(row => row.code === "ร.").length;
  const transferLink = gradeEscape(periodLink("transfer-results.html", scope));
  return `<h3>ผลตรวจก่อนอนุมัติ</h3>
    <p class="hint">ไม่นับนักเรียนที่ย้ายสถานศึกษา/ลาออก ${leftCount} คน</p>
    ${incompleteExams}${groups.map(([kind, rows]) => {
      const hint = kind === "scores" ? `<p class="hint">นักเรียนย้ายเข้า หรือเปลี่ยนจากฮาฟีเซาะ/ฝากเรียนมาเป็นปกติ ให้กรอกผลภาคนี้ที่ <a href="${transferLink}">โอนผลนักเรียนย้ายเข้า</a></p>` : "";
      const students = `<ul>${rows.map(row => warningStudent(kind, row, scope)).join("")}</ul>`;
      return warningGroup(`${warningTitles[kind]} · ${rows.length} คน`, hint + students);
    }).join("")}
    ${needsReview ? "" : '<p>ไม่พบรายการที่ต้องตรวจ</p>'}
    <div class="release-repairs">
      <h4>รายชื่อซ่อม</h4>
      <p>ร. ${r} รายการ · มส. ${repairs.length - r} รายการ · ${new Set(repairs.map(row => row.id)).size} คน</p>
      <button type="button" class="ghost" id="release-csv">ดาวน์โหลดรายชื่อซ่อม (CSV)</button>
    </div>
    ${needsReview ? '<label class="release-reviewed"><input type="checkbox" id="release-reviewed"> ตรวจรายการเตือนแล้ว</label>' : ""}`;
}

export async function initGradeReleaseTab(host, { admin, prepareRun }) {
  installGradeStyles();
  const find = id => host.querySelector("#release-" + id);
  const query = new URLSearchParams(location.search);
  const status = find("status"), errorBox = find("error"), progress = find("progress");
  const content = find("content"), yearInput = find("year"), termInput = find("term");
  const stop = find("stop"), retry = find("retry");
  let scope, precheck, sequence = 0, busy = false, cancelled = false, retryAction = null;

  function mayApprove() {
    return Boolean(precheck && precheck.scope === scope &&
      scope.year === yearInput.value && scope.term === termInput.value &&
      (find("reviewed")?.checked ?? true));
  }

  function updateApproval() {
    const button = find("approve");
    if (!button) return;
    const ready = mayApprove();
    button.disabled = busy || !ready;
    find("approve-hint").textContent = ready ? "" : precheck ? "ติ๊กยืนยันหลังตรวจรายการเตือน" : "ตรวจก่อนอนุมัติเพื่อเปิดปุ่มนี้";
  }

  function showError(error, action) {
    errorBox.textContent = error ? error.message : "";
    retryAction = action;
    retry.hidden = !action;
  }

  function toggleBusy(value) {
    busy = value;
    for (const control of host.querySelectorAll("select,input,button:not(#release-stop)")) control.disabled = value;
    updateApproval();
  }

  function updateProgress(message, done = 0, total = 0) {
    status.textContent = message;
    progress.hidden = total === 0;
    if (total) { progress.max = total; progress.value = done; }
    if (message === "กำลังอนุมัติและล็อกคะแนน") stop.hidden = true;
  }

  async function load() {
    const year = yearInput.value, term = termInput.value, token = ++sequence;
    scope = null;
    precheck = null;
    content.replaceChildren();
    updateProgress("กำลังโหลดสถานะภาคเรียน…");
    showError(null);
    try {
      const [release, scopedSubjects, releases] = await Promise.all([
        read(sb.from("grade_releases").select("id,locked_at,calendar:academic_calendar!calendar_id(start_date)")
          .eq("year", year).eq("term", term).maybeSingle()),
        loadReleaseSubjects(year, term),
        term === "1" ? read(sb.from("grade_releases").select("locked_at").eq("year", year).eq("term", "2").maybeSingle()) : null
      ]);
      if (token !== sequence) return;
      const locked = release?.locked_at ? await loadLockedRelease(year, term) : null;
      const pendingExams = locked ? null : await loadPendingExams(year, term);
      if (token !== sequence) return;
      scope = { year, term, release, scopedSubjects, pendingExams, locked, otherLock:releases?.locked_at };
      render();
      updateProgress("");
    } catch (error) {
      if (token !== sequence) return;
      updateProgress("");
      showError(new Error("โหลดสถานะภาคเรียนไม่สำเร็จ · " + error.message), load);
    }
  }

  function render() {
    const { release, scopedSubjects, locked, otherLock } = scope;
    const releaseDate = release?.calendar?.start_date;
    const exams = scopedSubjects.filter(row => row.term === scope.term || (!row.term && row.level === "ประถม"));
    const lead = release
      ? locked ? `อนุมัติแล้ว ${gradeDate(release.locked_at, true)} · ผู้ปกครองเห็น ${gradeDate(releaseDate)}`
        : `${releaseDate > today() ? "กำหนดประกาศ" : "ประกาศแล้ว"} ${gradeDate(releaseDate)} · ${otherLock ? "ล็อกจากการอนุมัติภาค 2" : "ยังไม่ล็อก"}`
      : otherLock ? "ล็อกจากการอนุมัติภาค 2 · ยังไม่มีวันประกาศของภาคนี้" : "ยังไม่ได้อนุมัติผล";
    let html = `<p><strong>${gradeEscape(lead)}</strong></p>`;
    if (!locked) {
      html += `<p class="hint" id="release-exams" role="status">${examStatus(scope.pendingExams)}</p>`;
      if (!release && !exams.length) html += '<p class="empty">ยังไม่มีรายวิชาของปีและภาคเรียนนี้</p>';
      else {
        if (!release) html += `<div class="field"><label for="release-date">วันที่ผู้ปกครองเห็นผล</label>
          <input id="release-date" type="date" min="${today()}" required></div>`;
        html += `<div class="grade-lock-actions"><button type="button" class="ghost" id="release-check">ตรวจก่อนอนุมัติ</button></div>
          <section id="release-check-result" hidden></section>
          <div class="grade-lock-actions"><button type="button" class="primary" id="release-approve"
            aria-describedby="release-approve-hint" disabled>${release ? "อนุมัติย้อนหลัง (ล็อกคะแนน)" : "อนุมัติผลและประกาศ"}</button>
            <span class="hint" id="release-approve-hint"></span></div>`;
      }
    } else {
      const counts = new Map();
      for (const row of locked.repairs) {
        const [name, count] = counts.get(row.subject_id) || [row.subject?.name || "รายวิชา", 0];
        counts.set(row.subject_id, [name, count + 1]);
      }
      html += `<h3>คำขอที่เปิดให้แก้อยู่</h3>
        ${list(locked.requests.map(row => `ภาค ${row.term} · ${row.subject?.name || row.assessment?.name || row.kind} · ${row.grade_edit_request_students.length} คน`), "ไม่มีคำขอที่เปิดให้แก้อยู่")}
        ${locked.requests.length ? '<div class="grade-lock-actions"><a href="grade-edit-requests.html?tab=open">ดูคำขอที่เปิดให้แก้</a></div>' : ""}
        <h3>ซ่อม ร./มส. ที่ยังไม่ปิด</h3>
        ${list([...counts.values()].map(([name, count]) => `${name} · ${count} คน`), "ไม่มีรายการซ่อมที่ยังเปิดอยู่")}
        <h3>ห้องที่ต้องบันทึกสมรรถนะใหม่</h3>
        <p class="hint">รวมการโอนผลและสุ่มผลหลังล็อก</p>
        ${list(locked.stale.map(roomName), "ไม่มีห้องที่ต้องบันทึกใหม่")}
        ${locked.stale.length ? `<div class="grade-lock-actions"><button type="button" class="primary" id="release-refresh">บันทึกสมรรถนะใหม่ ${locked.stale.length} ห้อง</button></div>` : ""}`;
    }
    if (release) {
      const calendar = new URL("calendar.html", location.href);
      calendar.searchParams.set("year", scope.year);
      html += `<div class="grade-lock-actions"><a href="${gradeEscape(calendar.pathname + calendar.search)}">เลื่อนวันในปฏิทิน</a>
        ${admin || releaseDate > today() ? '<button type="button" class="danger" id="release-revoke">ยกเลิกประกาศ</button>'
          : '<span class="hint">ถึงวันประกาศแล้ว · ยกเลิกได้เฉพาะผู้ดูแลระบบ</span>'}</div>`;
    }
    content.innerHTML = html;
    find("check")?.addEventListener("click", check);
    find("approve")?.addEventListener("click", approve);
    find("refresh")?.addEventListener("click", refresh);
    find("revoke")?.addEventListener("click", revoke);
    updateApproval();
  }

  async function check() {
    if (busy || !scope || scope.locked) return;
    const current = scope, resultBox = find("check-result"), examsHint = find("exams");
    precheck = null;
    resultBox.hidden = true;
    resultBox.replaceChildren();
    examsHint.hidden = false;
    cancelled = false;
    toggleBusy(true);
    showError(null);
    stop.hidden = false;
    stop.disabled = false;
    updateProgress("กำลังเตรียมข้อมูล…");
    try {
      const [scopedSubjects, pendingExams] = await Promise.all([
        loadReleaseSubjects(current.year, current.term),
        loadPendingExams(current.year, current.term)
      ]);
      let result;
      if (!cancelled) {
        Object.assign(current, { scopedSubjects, pendingExams });
        examsHint.textContent = examStatus(pendingExams);
        const run = await prepareRun(current, true, () => cancelled);
        result = await runGradePrecheck(current, run, () => cancelled, updateProgress);
      }
      if (cancelled) {
        updateProgress("หยุดการตรวจแล้ว");
        showError(null, check);
        return;
      }
      resultBox.innerHTML = renderPrecheck(result, current);
      find("reviewed")?.addEventListener("change", updateApproval);
      find("csv").addEventListener("click", () => {
        const url = URL.createObjectURL(new Blob([gradeRepairCsv(result.repairs)], { type:"text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `รายชื่อซ่อม-ภาค${current.term}-${current.year}.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      precheck = { scope:current };
      resultBox.hidden = false;
      examsHint.hidden = true;
      updateProgress("ตรวจเสร็จแล้ว");
    } catch (error) {
      updateProgress(cancelled ? "หยุดการตรวจแล้ว" : "");
      showError(cancelled ? null : new Error("ตรวจก่อนอนุมัติไม่สำเร็จ · " + error.message), check);
    } finally {
      stop.hidden = true;
      progress.hidden = true;
      toggleBusy(false);
      if (precheck) find("check").focus();
    }
  }

  async function execute(operation, date, publishRooms = true, showCompetency = true) {
    const current = scope;
    const isRefresh = operation === "refresh";
    let after = "";
    cancelled = false;
    toggleBusy(true);
    showError(null);
    stop.hidden = false;
    stop.disabled = false;
    updateProgress("กำลังเตรียมข้อมูล…");
    try {
      const run = await prepareRun(current, publishRooms, () => cancelled);
      const staleKeys = isRefresh ? new Set(current.locked.stale.map(roomKey)) : null;
      const rooms = !publishRooms ? [] : staleKeys ? run.rooms.filter(room => staleKeys.has(roomKey(room))) : run.rooms;
      const result = await runGradeRelease({
        rooms, cancelled:() => cancelled, progress:updateProgress,
        compute:run.compute, publish:rows => gradeRpc("publish_competency_results", { p_year:current.year, p_term:current.term, p_rows:rows }),
        repairs:run.repairs,
        approve:isRefresh ? null : rows => gradeRpc("approve_grade_release",
          { p_year:current.year, p_term:current.term, p_date:date, p_repairs:rows })
      });
      if (result.cancelled) {
        updateProgress(`หยุดแล้ว · บันทึกสมรรถนะไปแล้ว ${result.published} ห้อง · ยังไม่ได้อนุมัติรอบใหม่`);
        showError(null, isRefresh ? refresh : approve);
        return;
      }
      after = gradeReleaseDoneMessage({ isRefresh, published:result.published, repairs:result.repairs, usesCompetency:showCompetency });
    } catch (error) {
      updateProgress("");
      showError(new Error((isRefresh ? "บันทึกสมรรถนะใหม่ไม่สำเร็จ · " : "อนุมัติไม่สำเร็จ · ") + error.message),
        isRefresh ? refresh : approve);
    } finally {
      stop.hidden = true;
      progress.hidden = true;
      toggleBusy(false);
    }
    if (after) {
      await load();
      updateProgress(after);
    }
  }

  async function approve() {
    if (busy || !mayApprove()) return;
    const { year, term, release, pendingExams } = scope;
    const dateInput = find("date");
    const date = dateInput?.value || null;
    if (!release && (!date || date < today())) {
      showError(new Error("เลือกวันประกาศตั้งแต่วันนี้เป็นต้นไป"));
      dateInput.min = today();
      dateInput.focus();
      return;
    }
    toggleBusy(true);
    let accepted;
    let schoolUsesCompetency = true;
    try {
      schoolUsesCompetency = (release
        ? await hasActiveCompetencyCurriculum()
        : await hasActiveCompetencyCurriculum().catch(() => true)) !== false;
      accepted = await window.crsAskConfirm({
        title:release ? "อนุมัติย้อนหลัง (ล็อกคะแนน)" : "อนุมัติผลและประกาศ",
        message:`ภาคเรียน ${term}/${year} · ผู้ปกครองเห็น ${gradeDate(date || release?.calendar?.start_date)}\n` +
          "หลังอนุมัติ ครูแก้คะแนนที่ล็อกได้เมื่อมีสิทธิ์ซ่อม หรือได้รับอนุมัติจากฝ่ายวิชาการและ ผอ.\n" +
          (term === "2" ? "การอนุมัติภาค 2 มีผลล็อกคะแนนภาค 1 ของปีนี้ด้วย\n" : "") +
          examStatus(pendingExams),
        okLabel:release ? "อนุมัติย้อนหลัง" : "อนุมัติผลและประกาศ", danger:false,
        checkbox:release && schoolUsesCompetency ? { label:"บันทึกสมรรถนะใหม่ทุกห้องด้วย", checked:true } : null
      });
    } catch (error) {
      showError(error);
      return;
    } finally { toggleBusy(false); }
    find("approve")?.focus();
    if (accepted) await execute("approve", date, !release || (schoolUsesCompetency && accepted.checked), schoolUsesCompetency);
  }

  async function refresh() {
    if (busy || !scope?.locked?.stale.length) return;
    await execute("refresh", null);
  }

  async function revoke() {
    if (busy || !scope?.release) return;
    const current = scope;
    toggleBusy(true);
    showError(null);
    try {
      if (!await window.crsAskConfirm({ title:"ยกเลิกประกาศผลการเรียน",
        message:`ยกเลิกภาคเรียน ${current.term}/${current.year} จะลบวันประกาศและรายการซ่อมของรอบนี้ ผู้ปกครองจะดูผลภาคเรียนนี้ไม่ได้ คะแนนจะกลับไปใช้สถานะล็อกของรอบที่ยังมีอยู่`,
        requireText:`${current.term}/${current.year}`, okLabel:"ยกเลิกประกาศ" })) return;
      await gradeRpc("cancel_grade_release", { p_id:current.release.id });
      await load();
      updateProgress("ยกเลิกประกาศผลการเรียนแล้ว");
    } catch (error) { showError(error); }
    finally { toggleBusy(false); }
  }

  stop.onclick = () => { cancelled = true; stop.disabled = true; status.textContent = "กำลังหยุดเมื่อขั้นตอนปัจจุบันเสร็จ…"; };
  retry.onclick = () => retryAction?.();
  yearInput.onchange = termInput.onchange = () => { if (!busy) void load(); };
  try {
    const years = await getAcademicYears();
    if (!years.length) {
      toggleBusy(true);
      updateProgress("ยังไม่มีปีการศึกษา · กำหนดปีการศึกษาก่อนอนุมัติผล");
      return;
    }
    yearInput.innerHTML = [...years].reverse().map(row => `<option value="${gradeEscape(row.year)}">${gradeEscape(row.year)}</option>`).join("");
    const choice = [query.get("year"), getActiveYear(), academicYearOf(today(), years)].find(year => years.some(row => row.year === year));
    if (choice) yearInput.value = choice;
    const term = query.get("term") || academicTermOf(today(), years);
    if (["1", "2"].includes(term)) termInput.value = term;
    await load();
  } catch (error) { updateProgress(""); showError(error); }
}
