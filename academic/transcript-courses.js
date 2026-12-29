import { sb, requireAuth, fetchAllRows } from "../supabase-client.js?v=20261227-7";
import {
  TRANSCRIPT_FORMS, transcriptFormFromUrl, transcriptSetupMessage, islamicTraitSummary, assessmentLabel, formLabel, EXIT_LEVELS, SCHOOL_GRADES, normalizeGrade, displayGrade, validGrade,
  cellKey, gradeSaveRows, readiness, classifySubject, replaceCourseGrade, courseIdentity,
  COURSE_TYPES, CRITERIA_FIELDS, checkCourseCriteria, courseTotals, parseOnetScore, previewExcel
} from "../shared/transcript.js?v=20261229-6";
import { byId, courseColumns, getCohortCell, getRows, groupBy, loadCatalog, loadCohort, scopeKey, writeIslamicTraits } from "./transcript-data.js?v=20261229-6";
import { ordinaryNavClick, updateTranscriptNav } from "./transcript-nav.js?v=20261229-6";
import { beginSectionLoading } from "../shared/section-loading.js?v=20261229-1";

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
const e = escapeHtml;
const tabs = { readiness:"ความพร้อม", grades:"ลงเกรด", courses:"วิชาและเกณฑ์", traits:"คุณลักษณะ" };
const draftGrades = new Map();
const draftTraits = new Map();
let url = new URL(location.href);
let historyPosition = history.state?.transcriptPosition ?? 0;
const currentForm = () => transcriptFormFromUrl(url.searchParams);
let filters, catalog, catalogForm, model;
let busy = false;
let confirming = false;
let gradeIssues = [];
let formDirty = false;
let sourceNote = "";
let readinessFilter = "all";
let selectedStudent = "";
let activeGradeStudent = "";
let mobileCourse = "";
let management = null;
let paste = null;
let toastTimer;

const option = (value, label, selected = false, disabled = false) =>
  `<option value="${e(value)}"${selected ? " selected" : ""}${disabled ? " disabled" : ""}>${e(label)}</option>`;
const button = (action, label, value = "", className = "ghost") =>
  `<button type="button" class="${className}" data-action="${action}" data-value="${e(value)}">${e(label)}</button>`;
const settingsLink = '<a href="academic-settings.html#curricula-card">ตั้งค่าที่หลักสูตรที่ใช้</a>';

async function ask(options) {
  if (confirming) return false;
  confirming = true;
  try {
    return await window.crsAskConfirm(options);
  } finally {
    confirming = false;
  }
}

function coursesFor(year) {
  return model.coursesByYear.get(year) || [];
}

function currentScope() {
  return model.years.find(({ year }) => year === filters.course_year);
}

function selectedCourses() {
  return coursesFor(filters.course_year);
}

function currentTerms() {
  return filters.grade.startsWith("ป.") ? [null] : ["1", "2"];
}

function hoursPerUnit(grade, activity = false) {
  return activity || grade.startsWith("ป.") ? 1 : 40;
}

function amount(hours, factor) {
  return factor === 1 ? hours + " ชม." : Number(hours) / factor + " หน่วยกิต";
}

function criteriaHoursPerUnit(field) {
  return hoursPerUnit(filters.grade, field.startsWith("activity_"));
}

function status(message, ok = true) {
  clearTimeout(toastTimer);
  const node = $("toast");
  node.textContent = message;
  node.classList.toggle("err", !ok);
  node.hidden = false;
  if (ok) toastTimer = setTimeout(() => { node.hidden = true; }, 4500);
}

function cohortFilters() {
  const requestedGrade = url.searchParams.get("grade");
  const requestedYear = url.searchParams.get("year");
  const tab = url.searchParams.get("tab");
  const grade = catalog.grades.includes(requestedGrade) ? requestedGrade : catalog.grades[0];
  const year = catalog.years.some(row => row.year === requestedYear) ? requestedYear : catalog.currentYear;
  return { grade, year, tab:Object.hasOwn(tabs, tab) ? tab : "readiness", course_year:url.searchParams.get("course_year") };
}

function writeUrl(method = "replace") {
  if (method === "push") historyPosition++;

  for (const [key, value] of Object.entries(filters)) if (value) url.searchParams.set(key, value);
  history[method + "State"]({ transcriptPosition:historyPosition }, "", url);
  updateTranscriptNav($("transcript-nav"), "courses", filters);
}

function getCell(studentId, course) {
  return getCohortCell(model, studentId, course);
}

function yearProgress(year) {
  const courses = coursesFor(year);
  if (!model.supportedYears.has(year)) return "ยังไม่ได้เปิดใช้ " + currentForm().short;
  if (!courses.length) return "ยังไม่มีรายการวิชา";
  if (!model.students.length) return courses.length + " วิชา · ยังไม่มีนักเรียน";
  const done = courses.filter(course => model.students.every(student => getCell(student.id, course).ready)).length;
  return "ครบ " + done + " จาก " + courses.length + " วิชา/กิจกรรม";
}

function renderControls() {
  $("grade").innerHTML = catalog.grades.map(grade => option(grade, grade, filters.grade === grade)).join("");
  const years = [...new Set([filters.year, ...catalog.years.map(row => row.year)].filter(Boolean))];
  years.sort((a, b) => Number(b) - Number(a));
  $("year").innerHTML = years.map(year => option(year, year, filters.year === year)).join("");
  const form = currentForm();
  const ready = model.forms.filter(item => item.ready);
  $("forms").innerHTML = ready.length > 1
    ? `<div class="field"><label for="form-choice">แบบใบ</label><select id="form-choice">${ready
      .map(item => option(item.code, formLabel(item), item === form)).join("")}</select></div>`
    : model.forms.length ? `<p class="hint">${e(formLabel(ready[0] ?? model.forms[0]))}</p>` : "";
  if (!model.forms.includes(form)) {
    const message = form.url && !catalog.islamicInstalled ? transcriptSetupMessage(form)
      : !form.url && model.forms.length && !ready.length ? "แบบที่เลือกไว้ยังไม่มีแบบฟอร์ม"
      : "ยังไม่ได้เปิดใช้ " + form.label + " สำหรับหลักสูตรของรุ่นนี้";
    $("forms").insertAdjacentHTML("beforeend", `<p class="pending">${e(message)} · ${settingsLink}</p>`);
    $("workspace").hidden = true;
    return;
  }
  $("workspace").hidden = false;
  for (const node of $("workspace").querySelectorAll("[data-tab]")) {
    if (node.dataset.tab === "traits") node.hidden = !model.islamicTraits;
    node.setAttribute("aria-pressed", String(node.dataset.tab === filters.tab));
  }
  $("year-bar").hidden = ["readiness", "traits"].includes(filters.tab);
  $("year-bar").innerHTML = model.years.map(({ grade, year }) =>
    `<button type="button" data-action="year" data-value="${e(year)}" aria-pressed="${filters.course_year === year}">
      ${e(grade)} / ${e(year)}<small>${e(yearProgress(year))}</small>
    </button>`).join("");
}

function renderReadiness() {
  const students = model.students.map(student => ({ ...student,
    missing:readiness(student, model.years, model.coursesByYear, getCell) }));
  const complete = students.filter(row => row.missing.length === 0).length;
  const list = students.filter(row => readinessFilter === "all" || (readinessFilter === "complete") === (row.missing.length === 0));
  const student = list.find(row => row.id === selectedStudent);
  return `<p role="status"><strong>ครบ ${complete} จาก ${students.length} คน</strong></p>
    <div class="field"><label for="readiness-filter">สถานะเกรด</label><select id="readiness-filter">
      ${[["all","ทุกคน"], ["missing","ยังขาด"], ["complete","ครบแล้ว"]]
        .map(([value, label]) => option(value, label, readinessFilter === value)).join("")}
    </select></div>
    <div class="student-grid">
      <div><h3>รายชื่อนักเรียน</h3>${list.length ? list.map(row =>
        `<button type="button" class="student-button" data-action="student" data-value="${e(row.id)}" aria-pressed="${row.id === selectedStudent}">
          <strong>${e(row.name)}</strong> <span class="meta">${e(row.student_no)} · ห้อง ${e(row.classroom)}</span>
          <span class="${row.missing.length ? "pending" : "ready"}">${row.missing.length
            ? "ยังขาดหรือต้องตรวจ " + row.missing.length + " รายการ" : "ครบแล้ว"}</span>
        </button>`).join("") : '<p class="empty">ไม่มีนักเรียนตามตัวกรองนี้</p>'}</div>
      <div class="student-detail" id="student-detail">${student ? renderStudent(student) :
        `<p class="empty">เลือกนักเรียนเพื่อดูวิชาที่ยังขาดและคะแนน ${currentForm().exam}</p>`}</div>
    </div>`;
}

function renderStudent(student) {
  const missingByYear = groupBy(student.missing, row => row.year);
  return `<h3 id="student-heading" tabindex="-1">${e(student.name)}</h3>
    ${student.missing.length ? [...missingByYear].map(([year, rows]) =>
      `<details open><summary>ปี ${e(year)} · ${rows.length} รายการ</summary><ul>${rows.map(row =>
        `<li>${e(row.name)}${row.term ? " · ภาค " + e(row.term) : ""}${row.reason ? " · " + e(row.reason) : ""}</li>`).join("")}</ul></details>`
    ).join("") : '<p class="ready">ผลการเรียนและกิจกรรมครบแล้ว</p>'}
    <details id="onet"><summary>${currentForm().exam} (ไม่บังคับ)</summary>
      <form data-form="onet">
        <p class="hint">กรอก 0–100 ทศนิยมไม่เกิน 2 ตำแหน่ง · เว้นว่างหากไม่มีคะแนน</p>
        ${currentForm().examSubjects.map((subject, index) => {
          const value = model.onetByCell.get(cellKey(student.id, subject));
          return `<div class="field"><label for="onet-${index}">${e(subject)}</label>
            <input type="text" id="onet-${index}" name="onet-${index}" inputmode="decimal"
              value="${e(value)}" aria-describedby="onet-error-${index}"><span class="error cell-note" id="onet-error-${index}"></span></div>`;
        }).join("")}
        <button type="submit" class="primary">บันทึก ${currentForm().exam}</button>
      </form>
    </details>`;
}

function renderCell(student, course, view) {
  const key = cellKey(student.id, course.id);
  const cell = getCell(student.id, course);
  const manual = model.gradesByCell.get(key);
  const draft = draftGrades.get(key);
  const id = view + "-" + key;
  const note = manual ? `<details class="cell-tools"><summary>ที่มาและผู้ลง</summary>
    <small class="cell-note">${e(manual.source_note || "ไม่ได้ระบุที่มา")}<br>
    ผู้ลง ${e(model.authors.get(manual.updated_by)?.name || "ไม่พบชื่อผู้ลง")}<br>
    ${manual.updated_at ? e(new Date(manual.updated_at).toLocaleString("th-TH", { timeZone:"Asia/Bangkok" })) : ""}
    </small></details>` : "";
  if (cell.mode === "blocked") return `<p class="pending">${e(cell.reason)}</p>`;
  if (cell.mode === "system") return `<strong>${e(displayGrade(cell.grade))}</strong><small class="cell-note">จากระบบ</small>${note}`;
  if (cell.mode === "conflict") {
    return `<div class="cell-tools" id="${e(id)}" tabindex="-1"><strong class="pending">เกรดขัดกัน</strong>
      <small class="cell-note">ระบบ ${e(displayGrade(cell.system))} · ลงเอง ${e(displayGrade(cell.manual))}</small>
      ${button("system-grade", draft ? "ยกเลิกการเลือกใช้ของระบบ" : "ใช้ของระบบ", key)}
      ${draft ? '<small class="cell-note">รอบบันทึกเพื่อลบค่าที่ลงเอง</small>' : ""}
      ${note}</div>`;
  }
  const guess = model.activity.get(key);
  const grade = draft?.grade ?? displayGrade(cell.grade ?? "");
  return `<div class="cell-tools">
    <input type="text" class="grade-input" id="${e(id)}" data-grade-key="${e(key)}"
      aria-label="${e(student.name + " · " + course.name)}" aria-describedby="${e(id)}-error"
      placeholder="—" maxlength="12" autocomplete="off" value="${e(grade)}">
    <span class="error cell-note" id="${e(id)}-error"></span>
    ${cell.reason && cell.reason !== "ลงเกรดเอง" ? `<small class="cell-note">${e(cell.reason)}</small>` : ""}
    ${guess != null && !grade ? button("suggest-grade", "ใช้ผลกิจกรรม " + guess, key) : ""}${note}</div>`;
}

function compareCourse(a, b) {
  return Number(a.course_type === "กิจกรรม") - Number(b.course_type === "กิจกรรม") ||
    a.seq - b.seq || a.id.localeCompare(b.id);
}

function gradeStudentAttrs(student) {
  return `data-grade-student="${e(student.id)}"${student.id === activeGradeStudent ? ' class="is-active-student"' : ""}`;
}

function selectGradeStudent(target) {
  const row = target.closest("[data-grade-student]");
  if (!row || row.dataset.gradeStudent === activeGradeStudent) return;
  activeGradeStudent = row.dataset.gradeStudent;
  for (const active of $("grades-form").querySelectorAll(".is-active-student")) active.classList.remove("is-active-student");
  for (const match of $("grades-form").querySelectorAll(`[data-grade-student="${CSS.escape(activeGradeStudent)}"]`)) {
    match.classList.add("is-active-student");
  }
}

function gradeColumn(target) {
  const cell = target.closest(".grade-grid tbody td");
  return cell?.closest("table").tHead.rows[0].cells[cell.cellIndex];
}

function renderGrades() {
  const courses = [...selectedCourses()].sort(compareCourse);
  if (!courses.length) return '<p class="empty">ยังไม่มีรายการวิชาในปีนี้</p>' + button("courses-tab", "ไปเพิ่มรายการวิชา");
  if (!model.students.length) return '<p class="empty">ยังไม่มีรายชื่อนักเรียนรุ่นนี้</p>';
  if (!courses.some(row => row.id === mobileCourse)) mobileCourse = courses[0].id;
  const course = model.courseById.get(mobileCourse);
  const heading = term => term ? "ภาคเรียนที่ " + term : "รายปี";
  return `<form id="grades-form" data-form="grades" novalidate>
    <div id="grade-errors" class="error-box" role="alert" tabindex="-1" hidden></div>
    <div class="field"><label for="source-note">ที่มาของเกรดที่ลงใหม่</label>
      <input type="text" id="source-note" maxlength="200" value="${e(sourceNote)}" aria-describedby="source-help">
      <small id="source-help" class="cell-note">ชื่อครูหรือเอกสารอ้างอิง ใช้กับทุกช่องที่ลงใหม่ในชุดนี้</small>
    </div>
    <details id="paste-tools"${paste ? " open" : ""}>
      <summary>วางเกรดจาก Excel</summary>
      <div class="row2"><div class="field"><label for="paste-term">ตารางที่จะวาง</label><select id="paste-term">${currentTerms()
        .filter(term => courses.some(row => row.term === term)).map(term => option(term ?? "", heading(term), (term ?? "") === paste?.term)).join("")}</select></div>
        <div class="field"><label for="paste-order">จับคู่รายชื่อ</label><select id="paste-order">
          ${[["auto","ตรวจคอลัมน์แรกอัตโนมัติ"], ["number","คอลัมน์แรกเป็นเลขประจำตัว"], ["row","ตามลำดับรายชื่อ"]]
            .map(([value,label]) => option(value,label,paste?.order === value)).join("")}
        </select></div></div>
      <div class="field"><label for="paste-text">ข้อมูลจาก Excel โดยไม่มีหัวตาราง</label>
        <textarea id="paste-text" rows="4" aria-describedby="paste-help">${e(paste?.text)}</textarea>
        <small class="cell-note" id="paste-help">วางเกรดเรียงตามลำดับคอลัมน์ของตาราง เริ่มจากวิชาแรก ช่องว่างในบล็อกจะล้างเกรดเดิมที่ลงเอง</small>
      </div>
      ${button("preview-paste", "ดูตัวอย่าง")}${paste?.preview ? renderPastePreview(paste.preview) : ""}
    </details>
    ${currentTerms().map(term => {
      const columns = courses.filter(row => row.term === term);
      if (!columns.length) return "";
      return `<section class="grade-section"><h3 id="term-${term ?? "year"}">${heading(term)}</h3>
        <div class="table-frame" tabindex="0" role="region" aria-labelledby="term-${term ?? "year"}">
          <table class="grade-grid" aria-labelledby="term-${term ?? "year"}"><thead><tr><th scope="col">นักเรียน</th>
            ${columns.map(row => `<th scope="col">${e(row.name)}<small class="meta">${e(row.code || row.course_type)}</small></th>`).join("")}</tr></thead>
          <tbody>${model.students.map(student => `<tr ${gradeStudentAttrs(student)}><th scope="row">${e(student.name)}
            <small class="meta">${e(student.student_no)} · ห้อง ${e(student.classroom)}</small></th>
            ${columns.map(row => "<td>" + renderCell(student, row, "desktop") + "</td>").join("")}</tr>`).join("")}</tbody></table>
        </div>
      </section>`;
    }).join("")}
    <div class="mobile-grades">
      <div class="field"><label for="mobile-course">วิชาหรือกิจกรรม</label><select id="mobile-course">
        ${courses.map(row => option(row.id, row.name + (row.term ? " · ภาค " + row.term : ""), row.id === mobileCourse)).join("")}
      </select></div>
      <ul class="entries">${model.students.map(student => `<li ${gradeStudentAttrs(student)}><strong>${e(student.name)}</strong>
        <small class="meta">${e(student.student_no)} · ห้อง ${e(student.classroom)}</small>${renderCell(student, course, "mobile")}</li>`).join("")}</ul>
    </div>
    <button id="save-grades" type="submit" class="primary"${draftGrades.size ? "" : " disabled"}>บันทึกเกรด${draftGrades.size ? " " + draftGrades.size + " ช่อง" : ""}</button>
  </form>`;
}

function renderPastePreview(preview) {
  if (preview.issues.length) {
    return `<div class="paste-preview error-box">ตรวจพบข้อมูลที่ต้องแก้ ${preview.issues.length} ช่อง กรุณาแก้ที่ข้อมูลวางแล้วดูตัวอย่างอีกครั้ง</div>`;
  }
  const students = groupBy(preview.entries, row => row.student_id);
  return `<div class="paste-preview">
    <p>${preview.byNumber ? "จับคู่ตามเลขประจำตัว" : "จับคู่ตามลำดับรายชื่อ"} · ${students.size} คน · ${preview.entries.length} ช่อง</p>
    <ul>${[...students.values()].map(rows => `<li><strong>${e(rows[0].student.name)}</strong> · ${e(rows[0].student.student_no)}
      <ul>${rows.map(row => `<li>${e(row.course.name)} · ${e(displayGrade(row.grade) || "เว้นว่าง")}</li>`).join("")}</ul></li>`).join("")}</ul>
    ${preview.entries.length ? button("apply-paste", "ใส่ในตาราง") : '<p class="empty">ไม่มีเกรดที่แก้ได้ในบล็อกนี้</p>'}
  </div>`;
}

function renderCriteria() {
  const { annual, total } = checkCourseCriteria(model.coursesByYear, model.years, model.criteria);
  const year = annual.find(row => row.year === filters.course_year);
  const text = checks => `<ul class="checks">${checks.map(({ field, label, hours, target, passed }) => {
    const factor = criteriaHoursPerUnit(field);
    return `<li><span>${e(label)} · ${e(amount(hours, factor))}</span>
      <span class="${passed == null ? "hint" : passed ? "ready" : "pending"}">${target == null
        ? "โรงเรียนยังไม่กำหนด" : e((passed ? "ถึงเกณฑ์ " : "ต่ำกว่าเกณฑ์ ") + amount(target, factor))}</span></li>`;
  }).join("")}</ul>`;
  return `<h3>ตรวจโครงวิชา ${e(year.grade)} / ${e(year.year)}</h3>${text(year.checks)}
    ${year.advice.map(([area, count]) => `<p class="hint">ข้อแนะนำ · ${e(area)} มีวิชาพื้นฐาน ${count} วิชา</p>`).join("")}
    <details><summary>ตรวจโครงวิชาตลอดระดับ</summary>${text(total)}</details>
    <details id="criteria"><summary>แก้เกณฑ์จบระดับ${e(EXIT_LEVELS[filters.grade].level)}</summary>
      ${model.criteria ? renderCriteriaForm() : '<p class="empty">โรงเรียนยังไม่กำหนดเกณฑ์ระดับนี้ กรุณาติดต่อผู้ดูแลให้เพิ่มแถวเกณฑ์</p>'}
    </details>`;
}

function renderCriteriaForm() {
  const primary = filters.grade.startsWith("ป.");
  return `<form data-form="criteria">
    <p class="hint">${primary ? "กรอกเป็นชั่วโมง" : "กิจกรรมกรอกเป็นชั่วโมง · รายวิชากรอกเป็นหน่วยกิต"} · เว้นว่างหากโรงเรียนยังไม่กำหนดเกณฑ์ข้อนั้น</p>
    <div class="row2">${CRITERIA_FIELDS.map(([field, label]) => {
      const factor = criteriaHoursPerUnit(field);
      const unit = factor === 1 ? "ชั่วโมง" : "หน่วยกิต";
      const hours = model.criteria[field];
      const value = hours == null ? "" : Number(hours) / factor;
      return `<div class="field"><label for="${field}">${e(label)} (${unit})</label>
        <input type="number" id="${field}" name="${field}" min="0" step="${1 / factor}" value="${e(value)}"></div>`;
    }).join("")}</div>
    <div class="field"><label for="onet_percent">สัดส่วน ${currentForm().exam} (%)</label>
      <input type="number" id="onet_percent" name="onet_percent" value="${e(model.criteria.onet_percent)}" min="0" max="100" required></div>
    <div class="field"><label for="criteria_text">ข้อความเกณฑ์จบของโรงเรียน</label>
      <textarea id="criteria_text" name="criteria_text" rows="3">${e(model.criteria.criteria_text)}</textarea></div>
    <button type="submit" class="ghost">บันทึกเกณฑ์จบ</button>
  </form>`;
}

function renderCourses() {
  const scope = currentScope();
  const courses = selectedCourses();
  const totals = courseTotals(courses);
  const terms = currentTerms().map(term => {
    const entries = courses.filter(row => row.term === term).sort(compareCourse);
    return `<h3>${term ? "ภาคเรียนที่ " + term : "รายวิชาตลอดปี"}</h3>
      ${entries.length ? `<ul class="course-list">${entries.map(renderCourseRow).join("")}</ul>` :
        '<p class="empty">ยังไม่มีรายการวิชา</p>'}`;
  }).join("");
  const factor = hoursPerUnit(scope.grade);
  return `<p class="hint">พื้นฐาน ${e(amount(totals.base, factor))} · เพิ่มเติม ${e(amount(totals.extra, factor))}
    · กิจกรรม ${e(amount(totals.activity, 1))}</p>
    <div class="actions">${button("add-course","เพิ่มวิชาเอง","","primary")}
      ${button("import-courses","ดึงวิชาจากระบบ")}${button("copy-courses","คัดลอกจากปีหรือชั้นอื่น")}</div>
    ${management ? renderManagement() : ""}
    <div class="course-panel">${terms}</div>
    <div class="course-panel">${renderCriteria()}</div>`;
}

function renderCourseRow(course) {
  const sources = model.sources.get(course.id) || [];
  const hours = sources.reduce((sum, row) => sum + Number(row.hours), 0);
  const factor = hoursPerUnit(course.grade_level, course.course_type === "กิจกรรม");
  return `<li><strong>${e([course.code, course.name].filter(Boolean).join(" · "))}</strong>
    <span class="meta">${e([course.course_type, course.learning_area, amount(course.hours, factor),
      "ลำดับ " + course.seq].filter(Boolean).join(" · "))}</span>
    ${course.course_type !== "กิจกรรม" ? `<span class="cell-note">${sources.length
      ? "ผูกวิชาในระบบ " + sources.length + " วิชา · " + hours + " ชม." : "ลงเกรดเอง"}</span>` : ""}
    ${sources.length && hours !== Number(course.hours)
      ? `<span class="pending">ชั่วโมงที่ผูกต่างจากชั่วโมงของแถว ${currentForm().short}</span>` : ""}
    <div class="actions">${button("edit-course","แก้ไขและจัดลำดับ",course.id)}
      ${course.course_type !== "กิจกรรม" ? button("link-course","ผูกวิชาในระบบ",course.id) : ""}
      ${button("delete-course","ลบ",course.id,"danger")}</div></li>`;
}

function courseAmountInput(grade, courseType) {
  const factor = hoursPerUnit(grade, courseType === "กิจกรรม");
  if (factor !== 1) return { factor, label:"หน่วยกิต", step:0.5, max:10 };
  return { factor, label:grade.startsWith("ป.") ? "ชั่วโมงต่อปี" : "ชั่วโมง", step:1, max:400 };
}

function courseFields(row, index = "") {
  const id = field => "course-" + index + "-" + field;
  const { grade } = currentScope();
  const primary = grade.startsWith("ป.");
  const { factor, label, step, max } = courseAmountInput(grade, row.course_type);
  return `<div class="row2">
    <div class="field"><label for="${id("name")}">ชื่อวิชาหรือกิจกรรม</label>
      <input type="text" name="name" id="${id("name")}" value="${e(row.name)}" required></div>
    <div class="field"><label for="${id("type")}">ประเภท</label>
      <select name="course_type" id="${id("type")}" data-course-type required>
        ${option("", "เลือกประเภท", !row.course_type, true)}${COURSE_TYPES.map(value => option(value, value, row.course_type === value)).join("")}
      </select></div>
    <div class="field" data-subject-field${row.course_type === "กิจกรรม" ? " hidden" : ""}><label for="${id("code")}">รหัสวิชา</label>
      <input type="text" name="code" id="${id("code")}" value="${e(row.code)}"></div>
    <div class="field" data-subject-field${row.course_type === "กิจกรรม" ? " hidden" : ""}><label for="${id("area")}">กลุ่มสาระ</label>
      <select name="learning_area" id="${id("area")}">${option("", "เลือกกลุ่มสาระ", !row.learning_area, true)}
        ${currentForm().areas.map(value => option(value, value, row.learning_area === value)).join("")}</select></div>
    ${primary ? "" : `<div class="field"><label for="${id("term")}">ภาคเรียน</label>
      <select name="term" id="${id("term")}">${option("", "เลือกภาคเรียน", !row.term, true) + ["1","2"].map(term => option(term,term,term === row.term)).join("")}</select></div>`}
    <div class="field"><label for="${id("hours")}">${label}</label>
      <input type="number" name="amount" id="${id("hours")}" value="${e(row.hours == null ? "" : row.hours / factor)}"
        data-hours-per-unit="${factor}" min="${step}" max="${max}" step="${step}" required></div>
    <div class="field"><label for="${id("seq")}">ลำดับ</label>
      <input type="number" name="seq" id="${id("seq")}" value="${e(row.seq)}" step="1" required>
      <span class="cell-note">เลขน้อยแสดงก่อน · กิจกรรมอยู่ท้ายตารางเกรด</span></div>
  </div>`;
}

function nextSequence(courses) {
  return Math.max(0, ...courses.map(row => Number(row.seq))) + 10;
}

function renderManagement() {
  const { type, row } = management;
  const title = { add:"เพิ่มวิชาเอง", edit:"แก้ไขและจัดลำดับ", link:"ผูกวิชาในระบบ",
    import:"ดึงวิชาจากระบบ", copy:"คัดลอกจากปีหรือชั้นอื่น" }[type];
  let contents;
  if (type === "add" || type === "edit") {
    contents = `<form data-form="course" novalidate>${courseFields(row)}
      <div class="actions">${button("preview-course","ดูตัวอย่างก่อนบันทึก")}</div>
      <div id="course-preview" hidden></div></form>`;
  } else if (type === "link") {
    contents = renderLinks(row);
  } else {
    contents = type === "copy" ? renderCopyPicker() : "";
    if (management.rows) contents += renderCourseBatch(management.rows);
  }
  return `<section class="course-panel" aria-labelledby="management-heading">
    <h3 id="management-heading" tabindex="-1">${title}${row?.id ? " · " + e(row.name) : ""}</h3>
    <div id="management-error" class="error-box" role="alert" tabindex="-1" hidden></div>
    ${contents}<div class="actions">${button("close-management","ปิดส่วนนี้","","")}</div>
  </section>`;
}

function sameSubjectScope(subject, course) {
  return subject.year === course.year && subject.grade_level === course.grade_level &&
    subject.term === course.term && subject.subject_type !== "บูรณาการ";
}

function renderLinks(course) {
  const scope = model.subjectsByScope.get(scopeKey(course.grade_level, course.year)) || [];
  const subjects = byId(scope.filter(subject => sameSubjectScope(subject, course)));
  const links = model.sources.get(course.id) || [];
  const assigned = new Map([...model.sources].flatMap(([id, rows]) => rows.map(row => [row.subject_id, id])));
  const choices = [...subjects.values()].filter(subject => !assigned.has(subject.id));
  return `<p class="hint">เลือกวิชาปี ชั้น และภาคเดียวกัน · ชั่วโมงที่ผูกใช้ถ่วงคะแนนเมื่อรวมหลายวิชา</p>
    ${links.length ? `<ul class="entries">${links.map(link => `<li>
      <form data-form="update-link" data-subject="${e(link.subject_id)}">
        <div class="field"><label for="link-${e(link.subject_id)}">${e(subjects.get(link.subject_id)?.name || "วิชาที่ผูกไว้")} · ชั่วโมง</label>
        <input type="number" name="hours" id="link-${e(link.subject_id)}" required min="1" max="400" step="1" value="${e(link.hours)}"></div>
        <div class="actions"><button type="submit" class="ghost">บันทึกชั่วโมง</button>
          ${button("remove-link","เลิกผูก",link.subject_id,"danger")}</div>
      </form></li>`).join("")}</ul>` : '<p class="empty">ยังไม่ได้ผูกวิชาในระบบ</p>'}
    ${choices.length ? `<form data-form="add-link" class="course-panel">
      <div class="row2"><div class="field"><label for="new-link">เพิ่มวิชาในระบบ</label>
        <select id="new-link" name="subject" required>${option("", "เลือกวิชา", true, true)}
          ${choices.map(row => option(row.id, [row.code,row.name].filter(Boolean).join(" · "))).join("")}</select></div>
        <div class="field"><label for="new-link-hours">ชั่วโมงที่ใช้ถ่วง</label>
          <input type="number" name="hours" id="new-link-hours" required min="1" max="400" step="1"></div></div>
      <button type="submit" class="ghost">บันทึกการผูก</button></form>`
      : '<p class="empty">ไม่มีวิชาในระบบที่ยังว่างสำหรับปี ชั้น และภาคนี้</p>'}`;
}

function renderCopyPicker() {
  const years = [...new Set([...catalog.years.map(row => row.year), ...model.years.map(row => row.year)])]
    .sort((a, b) => Number(b) - Number(a));
  return `<form data-form="copy"><div class="row2">
      <div class="field"><label for="copy-grade">ชั้นต้นทาง</label>
        <select id="copy-grade" name="grade">${SCHOOL_GRADES.map(grade => option(grade,grade,grade === (management.grade || currentScope().grade))).join("")}</select></div>
      <div class="field"><label for="copy-year">ปีต้นทาง</label>
        <select id="copy-year" name="year">${years.map(year => option(year,year,year === (management.year || filters.course_year))).join("")}</select></div>
    </div><button type="submit" class="ghost">โหลดรายการต้นทาง</button></form>`;
}

function renderCourseBatch(rows) {
  if (!rows.length) return '<p class="empty">ไม่พบวิชาที่จะเพิ่ม หรือมีรหัสหรือกิจกรรมเหล่านี้ในปีปลายทางแล้ว</p>';
  return `<form data-form="batch" novalidate>
    <p class="hint">ตรวจรายการและเลือกแถวที่จะเพิ่ม ${management.type === "copy"
      ? "· ระบบคัดลอกเฉพาะโครงวิชา" : "· ตรวจชั่วโมงหรือหน่วยกิต แล้วผูกวิชาที่ต้องการหลังเพิ่มรายการ"}</p>
    ${rows.map((row, index) => `<fieldset class="preview-row" data-batch-row>
      <legend>${e(row.original || row.name)}</legend>
      <label><input type="checkbox" name="include" checked> เพิ่มรายการนี้</label>
      ${row.review ? `<p class="pending">${e(row.review)}</p>` : ""}${courseFields(row, index)}
    </fieldset>`).join("")}
    <button type="submit" class="ghost">บันทึกรายการที่เลือก</button></form>`;
}

function traitResult(studentId) {
  const { items, levels } = model.islamicTraits;
  return islamicTraitSummary(items, traitId => {
    const key = cellKey(studentId, traitId);
    return draftTraits.has(key) ? draftTraits.get(key).level : levels.get(key);
  });
}

function renderTraits() {
  const { items, levels } = model.islamicTraits;
  if (!items.length || !model.students.length) return `<p class="empty">${!items.length
    ? "ยังไม่มีรายการคุณลักษณะที่เปิดใช้ กรุณาแจ้งผู้ดูแลระบบ" : "ยังไม่มีนักเรียนในรุ่นที่เลือก"}</p>`;
  return `<form data-form="traits">
    <ol class="trait-topics">${items.map(item => `<li value="${e(item.seq)}">${e(item.name)}</li>`).join("")}</ol>
    <div id="trait-errors" class="error-box" role="alert" tabindex="-1" hidden></div>
    <div class="trait-table">
      <table aria-label="ผลคุณลักษณะรายคน" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">นักเรียน</th>
          ${items.map(item => `<th scope="col">ข้อ ${e(item.seq)}</th>`).join("")}<th scope="col">ผลรวม</th></tr></thead>
        <tbody role="rowgroup">${model.students.map(student => {
          const { trait } = traitResult(student.id);
          return `<tr role="row">
          <th scope="row" role="rowheader">${e(student.name)}<small class="meta">${e(student.student_no)} · ห้อง ${e(student.classroom)}</small></th>
          ${items.map(item => {
            const key = cellKey(student.id, item.id);
            const level = draftTraits.has(key) ? draftTraits.get(key).level : levels.get(key);
            return `<td role="cell" class="trait-field"><label for="trait-${e(key)}"><span class="trait-sr">${e(student.name)} · </span>${e(item.name)}</label>
              <select id="trait-${e(key)}" data-trait-key="${e(key)}" aria-describedby="trait-error-${e(key)}">
                ${option("", "ยังไม่ประเมิน", level == null)}${[3, 2, 1, 0].map(value => option(value, assessmentLabel(value), level === value)).join("")}
              </select><span id="trait-error-${e(key)}" class="error cell-note"></span></td>`;
          }).join("")}
          <td role="cell"><span class="trait-mobile-label">ผลรวม </span><output id="trait-total-${e(student.id)}">${trait == null
            ? "ยังประเมินไม่ครบ" : assessmentLabel(trait)}</output></td>
        </tr>`;
        }).join("")}</tbody>
      </table>
    </div>
    <button id="save-traits" type="submit" class="primary"${draftTraits.size ? "" : " disabled"}>บันทึกคุณลักษณะ</button>
    <p id="trait-feedback" role="status"></p>
  </form>`;
}

function updateTrait(input) {
  const key = input.dataset.traitKey;
  const [student_id, trait_id] = key.split("|");
  const level = input.value === "" ? null : Number(input.value);
  const previous = model.islamicTraits.levels.get(key) ?? null;
  if (previous === level) draftTraits.delete(key);
  else draftTraits.set(key, { student_id, trait_id, level });
  input.removeAttribute("aria-invalid");
  $("trait-error-" + key).textContent = "";
  $("trait-errors").hidden = true;
  $("trait-feedback").textContent = "";
  const { trait } = traitResult(student_id);
  $("trait-total-" + student_id).textContent = trait == null ? "ยังประเมินไม่ครบ" : assessmentLabel(trait);
  $("save-traits").disabled = !draftTraits.size;
}

async function saveTraits(submitter) {
  if (busy || confirming || !draftTraits.size) return;
  const changes = [...draftTraits.values()];
  const deletions = changes.filter(row => row.level == null);
  if (deletions.length && !await ask({
    title:"ลบผลคุณลักษณะที่เคยบันทึก " + deletions.length + " ช่อง?",
    message:"ช่องที่เลือกจะกลับเป็นยังไม่ประเมิน",
    okLabel:"ลบและบันทึก", requireText:"ลบผลคุณลักษณะ", danger:true, enterConfirms:false
  })) return;
  const { levels, items } = model.islamicTraits;
  const feedback = $("trait-feedback");
  const summary = $("trait-errors");
  const students = byId(model.students);
  const itemById = byId(items);
  const rowKey = row => cellKey(row.student_id, row.trait_id);
  const write = async (rows, removing) => {
    if (!rows.length) return;
    const expected = new Map(rows.map(row => [rowKey(row), row]));
    const saved = await writeIslamicTraits(filters.grade, rows, removing);
    const confirmed = new Set();
    for (const row of saved) {
      const key = rowKey(row);
      if (!expected.has(key) || (!removing && expected.get(key).level !== row.level)) continue;
      if (removing) levels.delete(key);
      else levels.set(key, row.level);
      confirmed.add(key);
      draftTraits.delete(key);
      $("trait-" + key).removeAttribute("aria-invalid");
      $("trait-error-" + key).textContent = "";
    }
    if (confirmed.size !== expected.size || saved.length !== expected.size) {
      throw new Error("ระบบยืนยันจำนวนช่องไม่ตรง กรุณาตรวจสิทธิ์แล้วลองบันทึกอีกครั้ง");
    }
  };
  summary.hidden = true;
  feedback.textContent = "กำลังบันทึกคุณลักษณะ…";
  await performWrite(async () => {
    try {
      await write(changes.filter(row => row.level != null), false);
      // จำกัดความยาว URL ของการลบแบบจับคู่คนและข้อ
      for (let start = 0; start < deletions.length; start += 40) await write(deletions.slice(start, start + 40), true);
      feedback.textContent = "บันทึกคุณลักษณะแล้ว " + changes.length + " ช่อง";
    } catch (error) {
      feedback.textContent = "";
      summary.innerHTML = `<strong>${e(writeError(error))}</strong>` + [...draftTraits].map(([key, row]) => {
        $("trait-" + key).setAttribute("aria-invalid", "true");
        $("trait-error-" + key).textContent = "ยังไม่ได้ยืนยันการบันทึก";
        return `<a href="#trait-${e(key)}">${e(students.get(row.student_id).name)} · ${e(itemById.get(row.trait_id).name)}</a>`;
      }).join("");
      summary.hidden = false;
    }
  }, submitter);
  submitter.disabled = !draftTraits.size;
  if (!summary.hidden) summary.focus();
}

function renderPanel(focus = false) {
  const scope = currentScope();
  const blocked = ["grades", "courses"].includes(filters.tab) && !model.supportedYears.has(scope.year);
  const content = blocked
    ? `<p class="pending">ชั้น ${e(scope.grade)} ปี ${e(scope.year)} ยังไม่ได้เปิดใช้ ${e(currentForm().label)} · ${settingsLink}</p>`
    : { readiness:renderReadiness, grades:renderGrades, courses:renderCourses, traits:renderTraits }[filters.tab]();
  $("panel").innerHTML = `<h2 id="panel-heading" tabindex="-1">${tabs[filters.tab]}${["readiness", "traits"].includes(filters.tab)
    ? "" : " · " + e(scope.grade) + " / " + e(scope.year)}</h2>${content}`;
  if ($("grade-errors")) {
    showGradeIssues(gradeIssues, false);
    $("grades-form").querySelectorAll('input[data-grade-key][value]:not([value=""])').forEach(validateGradeInput);
  }
  if (focus) $("panel-heading").focus();
}

function render(focus = false) {
  renderControls();
  if (!$("workspace").hidden) renderPanel(focus);
}

const hasDrafts = () => draftGrades.size > 0 || draftTraits.size > 0 || Boolean(sourceNote.trim()) || Boolean(paste?.text.trim()) || formDirty;

function clearDrafts() {
  draftGrades.clear();
  draftTraits.clear();
  gradeIssues = [];
  sourceNote = "";
  paste = null;
  formDirty = false;
}

async function discardDrafts() {
  if (!hasDrafts()) return true;
  return ask({
    title:"ออกจากรายการที่ยังไม่ได้บันทึก?",
    message:"ข้อมูลที่แก้ในหน้านี้จะหายเมื่อเปลี่ยนรายการ",
    okLabel:"ออกโดยไม่บันทึก", danger:true, enterConfirms:false
  });
}

async function load(next = filters, focus = false, { showSectionLoading = true } = {}) {
  const end = showSectionLoading
    ? beginSectionLoading([$("load-state"), $("transcript-app")], { below:$("transcript-nav") })
    : undefined;
  try {
    busy = true;
    $("load-state").hidden = false;
    $("load-state").setAttribute("aria-busy", "true");
    $("load-message").textContent = "กำลังโหลดข้อมูลรุ่นที่จะจบ…";
    $("retry").hidden = true;
    $("transcript-app").inert = true;
    const form = currentForm();
    if (!catalog || catalogForm !== form) {
      catalog = await loadCatalog(form);
      catalogForm = form;
    }
    next ??= cohortFilters();
    if (!next?.year || !next?.grade) {
      $("load-message").textContent = "ยังไม่พบชั้นปลายระดับหรือปีการศึกษาจากทะเบียนนักเรียน";
      return;
    }
    const updated = await loadCohort(catalog, next.grade, next.year, { form });
    if (next.tab === "traits" && !updated.islamicTraits) next.tab = "readiness";
    if (!updated.years.some(row => row.year === next.course_year)) next.course_year = next.year;
    filters = next;
    model = updated;
    writeUrl();
    $("load-state").hidden = true;
    $("transcript-app").hidden = false;
    $("transcript-app").inert = false;
    render(focus);
  } catch (error) {
    $("load-message").textContent = "โหลดรายการวิชาและเกรดไม่สำเร็จ · " + (error.message || "กรุณาลองอีกครั้ง");
    $("retry").hidden = false;
    $("retry").onclick = () => load(next, focus);
  } finally {
    $("load-state").removeAttribute("aria-busy");
    busy = false;
    end?.();
  }
}

async function changeScope(patch) {
  if (busy || confirming) return;
  busy = true;
  try {
    if (!await discardDrafts()) {
      if ($("grade").value !== filters.grade) $("grade").value = filters.grade;
      if ($("year").value !== filters.year) $("year").value = filters.year;
      return;
    }
    clearDrafts();
    management = null;
    const next = { ...filters, ...patch };
    if (next.grade !== filters.grade || next.year !== filters.year) {
      selectedStudent = "";
      activeGradeStudent = "";
      mobileCourse = "";
      await load({ ...next, course_year:next.year }, true);
    } else {
      filters = next;
      writeUrl();
      render(true);
    }
  } finally {
    busy = false;
  }
}

async function changeForm(form, targetUrl, targetPosition) {
  const fromHistory = Boolean(targetUrl);
  if (busy || confirming || !await discardDrafts()) {
    const select = $("form-choice");
    if (select) select.value = currentForm().code;
    if (fromHistory && historyPosition !== targetPosition) history.go(historyPosition - targetPosition);
    return;
  }
  clearDrafts();
  management = null;
  selectedStudent = activeGradeStudent = mobileCourse = "";
  readinessFilter = "all";
  if (fromHistory) {
    url = targetUrl;
    historyPosition = targetPosition;
  } else {
    if (form.url) url.searchParams.set("form", form.url);
    else url.searchParams.delete("form");
    historyPosition++;
    url.searchParams.set("tab", "readiness");
    history.pushState({ transcriptPosition:historyPosition }, "", url);
  }
  await load(cohortFilters(), true);
}

window.addEventListener("popstate", event => {
  const next = new URL(location.href);
  const position = event.state?.transcriptPosition ?? 0;
  if (transcriptFormFromUrl(next.searchParams) === currentForm()) {
    historyPosition = position;
    return;
  }
  void changeForm(transcriptFormFromUrl(next.searchParams), next, position);
});

function setDraft(key, grade) {
  const [studentId, courseId] = key.split("|");
  if (normalizeGrade(grade) === (model.gradesByCell.get(key)?.grade ?? "") && validGrade(normalizeGrade(grade), model.courseById.get(courseId))) {
    draftGrades.delete(key);
  } else {
    draftGrades.set(key, { student_id:studentId, course_id:courseId, grade });
  }
  const save = $("save-grades");
  if (save) {
    save.disabled = !draftGrades.size;
    save.textContent = "บันทึกเกรด" + (draftGrades.size ? " " + draftGrades.size + " ช่อง" : "");
  }
}

function validateGradeInput(input) {
  const course = model.courseById.get(input.dataset.gradeKey.split("|")[1]);
  const valid = validGrade(normalizeGrade(input.value), course);
  input.setAttribute("aria-invalid", String(!valid));
  const error = $(input.id + "-error");
  if (error) error.textContent = valid ? "" : course.course_type === "กิจกรรม"
    ? "กรอก ผ หรือ มผ" : "กรอกเกรด 0–4 ตามระบบ หรือ ร. / มส.";
  return valid;
}

function focusGrade(key) {
  const mobile = matchMedia("(max-width:899px)").matches;
  const id = (mobile ? "mobile-" : "desktop-") + key;
  if (mobile && !$(id)) {
    mobileCourse = key.split("|")[1];
    renderPanel();
  }
  ($(id) || $("paste-text"))?.focus();
}

function showGradeIssues(issues, focus = true) {
  gradeIssues = issues;
  const node = $("grade-errors");
  node.hidden = !issues.length;
  node.innerHTML = issues.length ? '<strong>ตรวจเกรดก่อนบันทึก</strong>' + issues.map(issue =>
    issue.course_id ? `<a href="#${e("desktop-" + cellKey(issue.student_id, issue.course_id))}"
      data-grade-error="${e(cellKey(issue.student_id, issue.course_id))}">${e(issue.text)}</a>` :
      `<div>${e(issue.text)}</div>`).join("") : "";
  if (issues.length && focus) node.focus();
}

function writeError(error, fallback = "บันทึกไม่สำเร็จ") {
  const message = error.message || String(error);
  if (message.includes("transcript_course_grades_course_id_fkey")) return "วิชานี้มีเกรดที่ลงเองแล้ว จึงลบไม่ได้";
  if (message.includes("transcript_course_sources_subject_uq")) return "วิชานี้ในระบบถูกผูกกับแถว " + currentForm().short + " อื่นแล้ว";
  if (message.includes("transcript_courses_code_uq") || message.includes("transcript_courses_activity_uq")) {
    const detail = error.details?.match(/\)=\((.+)\) already exists/);
    return "รหัสวิชาหรือชื่อกิจกรรมซ้ำในปีและชั้นเดียวกัน" + (detail ? " · " + detail[1] : "");
  }
  return fallback + " · " + message;
}

async function performWrite(action, submitter) {
  if (busy || confirming) return;
  busy = true;
  const previousText = submitter?.textContent;
  if (submitter) {
    submitter.disabled = true;
    submitter.textContent = "กำลังบันทึก…";
  }
  $("panel").inert = true;
  $("panel").setAttribute("aria-busy", "true");
  try {
    await action();
  } catch (error) {
    status(writeError(error), false);
  } finally {
    $("panel").inert = false;
    $("panel").removeAttribute("aria-busy");
    if (submitter?.isConnected) {
      submitter.disabled = submitter.id === "save-grades" && !draftGrades.size;
      submitter.textContent = previousText;
      if (document.activeElement === document.body) submitter.focus();
    }
    busy = false;
  }
}

async function saveGrades(submitter) {
  const students = byId(model.students);
  const issues = [...draftGrades].flatMap(([key, row]) => {
    const course = model.courseById.get(row.course_id);
    const cell = getCell(row.student_id, course);
    const grade = normalizeGrade(row.grade);
    if (validGrade(grade, course) && (cell.mode === "manual" || (cell.mode === "conflict" && !grade))) return [];
    return [{ ...row, text:students.get(row.student_id).name + " · " + course.name + " · เกรดไม่ถูกต้องหรือแก้ไขไม่ได้" }];
  });
  $("grades-form").querySelectorAll("input[data-grade-key]").forEach(validateGradeInput);
  showGradeIssues(issues);
  if (issues.length) return;
  const rows = gradeSaveRows(draftGrades, model.gradesByCell, sourceNote);
  if (!rows.length) return;
  const deletions = rows.filter(row => !row.grade);
  if (deletions.length) {
    const hasSystemReplacements = deletions.every(row =>
      getCell(row.student_id, model.courseById.get(row.course_id)).mode === "conflict");
    if (!await ask({
      title:hasSystemReplacements ? "ใช้เกรดระบบ " + deletions.length + " ช่อง?" : "ลบเกรดที่ลงเอง " + deletions.length + " ช่อง?",
      message:hasSystemReplacements ? "ช่องเหล่านี้จะแสดงเกรดระบบ เกรดที่ลงเองและที่มาจะถูกลบ" :
        "เกรดที่ลงเองและที่มาของช่องเหล่านี้จะถูกลบ หากมีเกรดระบบจะแสดงเกรดระบบ",
      okLabel:hasSystemReplacements ? "ใช้ของระบบและบันทึก" : "ลบและบันทึกเกรด",
      requireText:hasSystemReplacements ? null : "ลบเกรด",
      danger:!hasSystemReplacements, enterConfirms:false
    })) return;
  }
  await performWrite(async () => {
    // RPC ไม่มีพารามิเตอร์ form · course_id ทุกตัวมาจากรายการของแบบใบที่โหลดไว้
    const result = await sb.rpc("transcript_grades_save", { p_rows:rows });
    if (result.error) throw result.error;
    if (result.data !== rows.length) throw new Error("จำนวนช่องที่บันทึกไม่ตรง กรุณาตรวจรายการก่อนลองใหม่");
    clearDrafts();
    status("บันทึกเกรดแล้ว " + rows.length + " ช่อง");
    await load(filters, true, { showSectionLoading:false });
  }, submitter);
}

async function saveOnet(form, submitter) {
  const changes = [], deletions = [];
  const { exam } = currentForm();
  let firstError;
  for (const [index, subject] of currentForm().examSubjects.entries()) {
    const input = form.elements["onet-" + index];
    const score = parseOnetScore(input.value);
    input.setAttribute("aria-invalid", String(Number.isNaN(score)));
    $("onet-error-" + index).textContent = Number.isNaN(score) ? "กรอก 0–100 ทศนิยมไม่เกิน 2 ตำแหน่ง" : "";
    if (Number.isNaN(score)) {
      firstError ||= input;
      continue;
    }
    const key = cellKey(selectedStudent, subject);
    const previous = model.onetByCell.get(key);
    if (score == null && previous != null) deletions.push(subject);
    if (score != null && (previous == null || score !== Number(previous))) {
      changes.push({ student_id:selectedStudent, grade_level:filters.grade, subject, score });
    }
  }
  if (firstError) return firstError.focus();
  if (!changes.length && !deletions.length) return status("คะแนน " + exam + " ไม่มีการเปลี่ยนแปลง");
  if (deletions.length && !await ask({
    title:"ลบคะแนน " + exam + " " + deletions.length + " วิชา?",
    message:deletions.join(" · "), requireText:"ลบคะแนน " + exam, okLabel:"ลบคะแนน",
    danger:true, enterConfirms:false
  })) return;
  await performWrite(async () => {
    if (changes.length) {
      const saved = getRows(await sb.from("transcript_onet_scores").upsert(changes, {
        onConflict:"student_id,grade_level,subject"
      }).select("student_id,subject,score"));
      for (const row of saved) model.onetByCell.set(cellKey(row.student_id, row.subject), row.score);
      if (saved.length !== changes.length) throw new Error("กรุณาตรวจสิทธิ์การบันทึกคะแนน " + exam);
    }
    if (deletions.length) {
      try {
        const removed = getRows(await sb.from("transcript_onet_scores").delete()
          .eq("student_id", selectedStudent).eq("grade_level", filters.grade).in("subject", deletions).select("subject"));
        for (const row of removed) model.onetByCell.delete(cellKey(selectedStudent, row.subject));
        if (removed.length !== deletions.length) throw new Error("จำนวนรายการที่ลบไม่ตรง กรุณาโหลดหน้าใหม่เพื่อตรวจคะแนน");
      } catch (error) {
        if (changes.length) throw new Error("บันทึกคะแนนใหม่แล้ว แต่ลบคะแนนเดิมไม่สำเร็จ · " + error.message);
        throw error;
      }
    }
    formDirty = false;
    status("บันทึกคะแนน " + exam + " แล้ว");
  }, submitter);
}

function managementError(message) {
  const node = $("management-error");
  node.textContent = message;
  node.hidden = !message;
  if (message) node.focus();
}

function coursePayload(fields) {
  const read = name => fields.querySelector(`[name="${name}"]`)?.value.trim() ?? "";
  const scope = currentScope();
  const primary = scope.grade.startsWith("ป.");
  const course_type = read("course_type");
  const activity = course_type === "กิจกรรม";
  const name = read("name");
  const code = activity ? null : read("code");
  const learning_area = activity ? null : read("learning_area");
  const factor = hoursPerUnit(scope.grade, activity);
  const hours = Number(read("amount")) * factor;
  const seq = Number(read("seq"));
  const term = primary ? null : read("term");
  if (!name || !COURSE_TYPES.includes(course_type)) throw new Error("กรอกชื่อและเลือกประเภทของวิชาหรือกิจกรรม");
  if (!activity && (!code || !currentForm().areas.includes(learning_area))) throw new Error(name + " · กรุณาระบุรหัสและกลุ่มสาระ");
  if (!primary && !["1","2"].includes(term)) throw new Error(name + " · กรุณาเลือกภาคเรียน");
  if (!(hours > 0 && hours <= 400) || !Number.isInteger(hours) || (factor !== 1 && hours % 20 !== 0)) {
    throw new Error(name + (factor === 1 ? " · ชั่วโมงต้องเป็นจำนวนเต็ม 1–400" :
      " · หน่วยกิตต้องเพิ่มทีละ 0.5 สูงสุด 10 หน่วยกิต"));
  }
  if (!read("seq") || !Number.isInteger(seq) || seq < -2147483648 || seq > 2147483647) {
    throw new Error(name + " · กรุณากรอกลำดับเป็นจำนวนเต็ม");
  }
  return { form:currentForm().code, year:scope.year, grade_level:scope.grade, term, seq,
    course_type, name, code, learning_area, hours };
}

function checkDuplicates(rows, editedId) {
  const items = new Map(selectedCourses().filter(row => row.id !== editedId).map(row => [courseIdentity(row), row]));
  for (const row of rows) {
    const key = courseIdentity(row);
    const previous = items.get(key);
    if (previous) throw new Error((row.code || row.name) + " ซ้ำกับ " + previous.name);
    items.set(key, row);
  }
}

function previewCourse(form) {
  try {
    const row = coursePayload(form);
    checkDuplicates([row], management.row.id);
    managementError("");
    const factor = hoursPerUnit(row.grade_level, row.course_type === "กิจกรรม");
    $("course-preview").innerHTML = `<p><strong>${e(row.name)}</strong> · ${e([row.code, row.course_type, row.learning_area,
      row.term ? "ภาค " + row.term : null, amount(row.hours, factor), "ลำดับ " + row.seq].filter(Boolean).join(" · "))}</p>
      <button type="submit" class="ghost">บันทึกรายการนี้</button>`;
    $("course-preview").hidden = false;
    $("course-preview").querySelector("button").focus();
  } catch (error) {
    managementError(error.message);
  }
}

function newImportRows() {
  const { year, grade } = currentScope();
  const rows = (model.subjectsByScope.get(scopeKey(grade, year)) || [])
    .filter(row => row.subject_type !== "บูรณาการ" && currentTerms().includes(row.term));
  const existingCodes = new Set(selectedCourses().map(course => course.code).filter(Boolean));
  const seq = nextSequence(selectedCourses());
  return rows.filter(row => !existingCodes.has(row.code)).map((row, index) => {
    const { course_type, learning_area, conflictingCodeType, typeReason } = classifySubject(row, currentForm());
    const hours = !grade.startsWith("ป.") && Number(row.credits) > 0 ? Number(row.credits) * 40 : null;
    const notes = [];
    if (typeReason) notes.push(typeReason);
    if (conflictingCodeType) {
      notes.push(`รายวิชาตั้งเป็น "${course_type}" แต่รหัสเป็นรูปแบบของ "${conflictingCodeType}" · ตรวจก่อนบันทึก`);
    }
    if (hours == null) notes.push("กรอกเวลาที่จะใช้ใน " + currentForm().short);
    return { course_type, learning_area, name:row.name, code:row.code, term:row.term, hours, seq:seq + index * 10,
      review:notes.join(" · ") };
  });
}

async function previewCopy(form) {
  if (busy || confirming) return;
  const { grade, year } = Object.fromEntries(new FormData(form));
  if (grade === currentScope().grade && year === filters.course_year) {
    return managementError("เลือกชั้นหรือปีต้นทางให้ต่างจากปลายทาง");
  }
  busy = true;
  const submit = form.querySelector("button");
  submit.disabled = true;
  submit.textContent = "กำลังโหลด…";
  try {
    const originals = getRows(await fetchAllRows(() => sb.from("transcript_courses")
      .select(courseColumns).eq("form", currentForm().code).eq("year", year).eq("grade_level", grade), ["seq", "id"]));
    const keys = new Set(selectedCourses().map(courseIdentity));
    const target = currentScope().grade;
    const primary = target.startsWith("ป.");
    const seq = nextSequence(selectedCourses());
    const rows = originals.map((row, index) => {
      const code = replaceCourseGrade(row.code, grade, target, currentForm());
      return { ...row, id:undefined, code, term:primary ? null : row.term, seq:seq + index * 10,
        original:row.name + (row.code ? " · " + row.code : "") + (row.term ? " · ภาค " + row.term : ""),
        review:row.code && !code ? "รหัสเดิมอ่านเลขชั้นไม่ได้ กรุณาระบุรหัสใหม่" : "" };
    }).filter(row => !keys.has(courseIdentity(row)));
    management = { type:"copy", grade, year, rows };
    renderPanel();
    $("management-heading").focus();
  } catch (error) {
    managementError(writeError(error, "โหลดต้นทางไม่สำเร็จ"));
  } finally {
    submit.disabled = false;
    submit.textContent = "โหลดรายการต้นทาง";
    busy = false;
  }
}

async function saveCourses(form, submitter, batch = false) {
  let rows;
  const edited = batch ? null : management.row.id;
  try {
    rows = batch ? [...form.querySelectorAll("[data-batch-row]")].filter(row =>
      row.querySelector("[name=include]").checked).map(coursePayload) : [coursePayload(form)];
    if (!rows.length) throw new Error("เลือกอย่างน้อยหนึ่งรายการ");
    checkDuplicates(rows, edited);
  } catch (error) {
    return managementError(error.message);
  }
  await performWrite(async () => {
    let query = sb.from("transcript_courses");
    if (edited) {
      query = query.update(rows[0]).eq("form", currentForm().code).eq("id", edited).eq("updated_at", management.row.updated_at);
    } else {
      query = query.insert(rows);
    }
    const saved = getRows(await query.select("id"));
    if (saved.length !== rows.length) throw new Error("รายการเปลี่ยนไปหรือแก้ไขไม่ได้ กรุณาโหลดใหม่แล้วลองอีกครั้ง");
    formDirty = false;
    management = null;
    status("บันทึกรายการวิชาแล้ว " + saved.length + " รายการ");
    await load(filters, true, { showSectionLoading:false });
  }, submitter);
}

async function deleteCourse(id, submitter) {
  if (busy || confirming) return;
  const course = model.courseById.get(id);
  busy = true;
  try {
    const count = await sb.from("transcript_course_grades").select("course:transcript_courses!inner(form)", { count:"exact", head:true })
      .eq("course.form", currentForm().code).eq("course_id", id);
    if (count.error) throw count.error;
    if (count.count) return status(course.name + " มีเกรดที่ลงเอง " + count.count + " ช่อง จึงลบไม่ได้", false);
    const links = model.sources.get(id)?.length || 0;
    if (!await ask({
      title:"ลบ " + course.name + "?",
      message:"ลบ 1 รายการใน " + currentForm().short + (links ? " และการผูกวิชา " + links + " รายการ" : ""),
      requireText:links ? course.name : null, okLabel:"ลบรายการวิชา", danger:true, enterConfirms:false
    })) return;
  } finally {
    busy = false;
  }
  await performWrite(async () => {
    const rows = getRows(await sb.from("transcript_courses").delete().eq("form", currentForm().code).eq("id", id)
      .eq("updated_at", course.updated_at).select("id"));
    if (rows.length !== 1) throw new Error("รายการเปลี่ยนไปหรือไม่มีสิทธิ์ลบ กรุณาโหลดใหม่");
    management = null;
    status("ลบรายการวิชาแล้ว");
    await load(filters, true, { showSectionLoading:false });
  }, submitter);
}

async function saveLink(form, submitter, editing) {
  const course = management.row;
  const input = new FormData(form);
  const subject = editing ? form.dataset.subject : input.get("subject");
  const hours = Number(input.get("hours"));
  if (!subject || !Number.isInteger(hours) || hours < 1 || hours > 400) {
    return managementError("เลือกวิชาและกรอกชั่วโมงเป็นจำนวนเต็ม 1–400");
  }
  await performWrite(async () => {
    const table = sb.from("transcript_course_sources");
    const query = editing ? table.update({ hours }).eq("form", currentForm().code)
      .eq("course_id", course.id).eq("subject_id", subject) :
      table.insert({ form:currentForm().code, course_id:course.id, subject_id:subject, hours });
    if (getRows(await query.select("course_id")).length !== 1) throw new Error("บันทึกการผูกวิชาไม่ได้ กรุณาโหลดใหม่");
    formDirty = false;
    status("บันทึกการผูกวิชาแล้ว");
    await load(filters, false, { showSectionLoading:false });
    $("management-heading")?.focus();
  }, submitter);
}

async function removeLink(subject, submitter) {
  const course = management.row;
  const linked = model.sources.get(course.id)?.find(row => row.subject_id === subject);
  if (!linked) return;
  if (!await ask({
    title:"เลิกผูกวิชาในระบบ?",
    message:"เอาวิชาที่ผูกไว้ 1 วิชาออกจาก " + course.name + " ผลที่ดึงจากระบบอาจเปลี่ยน",
    okLabel:"เลิกผูก", danger:true, enterConfirms:false
  })) return;
  await performWrite(async () => {
    const query = sb.from("transcript_course_sources").delete().eq("form", currentForm().code)
      .eq("course_id", course.id).eq("subject_id", subject).select("subject_id");
    if (getRows(await query).length !== 1) throw new Error("เลิกผูกวิชาไม่ได้ กรุณาโหลดใหม่");
    status("เลิกผูกวิชาแล้ว");
    await load(filters, false, { showSectionLoading:false });
    $("management-heading")?.focus();
  }, submitter);
}

async function saveCriteria(form, submitter) {
  const fields = new FormData(form);
  const row = {};
  for (const [field, label] of CRITERIA_FIELDS) {
    const value = fields.get(field);
    if (value === "") {
      row[field] = null;
      continue;
    }
    const factor = criteriaHoursPerUnit(field);
    const hours = Number(value) * factor;
    const wholeHours = factor === 1 ? Number.isInteger(hours) : Math.abs(Math.round(hours) - hours) <= 1e-8;
    if (!(hours >= 0 && hours <= 2147483647) || !wholeHours) {
      return status(label + (factor === 1 ? " · กรุณากรอกชั่วโมงเป็นจำนวนเต็มตั้งแต่ 0" :
        " · ค่าต้องแปลงเป็นชั่วโมงเต็มได้"), false);
    }
    row[field] = Math.round(hours);
  }
  row.onet_percent = Number(fields.get("onet_percent"));
  row.criteria_text = fields.get("criteria_text").trim() || null;
  await performWrite(async () => {
    const saved = getRows(await sb.from("transcript_criteria").update(row)
      .eq("form", currentForm().code).eq("level", EXIT_LEVELS[filters.grade].level)
      .eq("updated_at", model.criteria.updated_at).select("*"));
    if (saved.length !== 1) throw new Error("เกณฑ์ถูกแก้ไขแล้วหรือไม่มีสิทธิ์บันทึก กรุณาโหลดใหม่");
    model.criteria = saved[0];
    formDirty = false;
    status("บันทึกเกณฑ์จบแล้ว");
    renderPanel();
    $("criteria").open = true;
    $("criteria").querySelector("summary").focus();
  }, submitter);
}

function updatePasteState() {
  paste = { text:$("paste-text").value, order:$("paste-order").value, term:$("paste-term").value };
}

function previewPaste() {
  updatePasteState();
  if (!paste.text.trim()) return showGradeIssues([{ text:"วางข้อมูล Excel ก่อนดูตัวอย่าง" }]);
  try {
    const courses = selectedCourses().filter(row => (row.term ?? "") === paste.term).sort(compareCourse);
    paste.preview = previewExcel(paste.text, model.students, courses, getCell, paste.order);
    renderPanel();
    showGradeIssues(paste.preview.issues);
    if (!paste.preview.issues.length) $("paste-tools").querySelector(".paste-preview button")?.focus();
  } catch (error) {
    showGradeIssues([{ text:error.message }]);
  }
}

function applyPaste() {
  if (!paste?.preview || paste.preview.issues.length) return;
  for (const row of paste.preview.entries) setDraft(cellKey(row.student_id, row.course_id), row.grade);
  paste = null;
  gradeIssues = [];
  renderPanel();
  ($("save-grades").disabled ? $("panel-heading") : $("save-grades")).focus();
  status("ใส่เกรดในตารางแล้ว ตรวจแล้วกดบันทึกเกรด");
}

async function openManagement(action, value) {
  if (!await discardDrafts()) return;
  clearDrafts();
  const type = action.split("-")[0];
  if (action === "close-management") management = null;
  else if (action === "import-courses") management = { type, rows:newImportRows() };
  else if (action === "copy-courses") management = { type };
  else if (action === "add-course") {
    management = { type, row:{ term:currentTerms()[0], seq:nextSequence(selectedCourses()) } };
  } else management = { type, row:model.courseById.get(value) };
  renderPanel();
  ($("management-heading") || $("panel-heading")).focus();
}

async function onAction(target) {
  if (busy || confirming) return;
  const { action, value } = target.dataset;
  if (action === "year") {
    if (value !== filters.course_year) await changeScope({ course_year:value });
  } else if (action === "student") {
    if (value === selectedStudent || !await discardDrafts()) return;
    formDirty = false;
    selectedStudent = value;
    $("student-detail").innerHTML = renderStudent({ ...model.students.find(row => row.id === value),
      missing:readiness({ id:value }, model.years, model.coursesByYear, getCell) });
    for (const control of $("panel").querySelectorAll('[data-action="student"]')) {
      control.setAttribute("aria-pressed", String(control.dataset.value === value));
    }
    $("student-heading").focus();
  } else if (action === "courses-tab") {
    await changeScope({ tab:"courses" });
  } else if (action === "preview-paste") previewPaste();
  else if (action === "apply-paste") applyPaste();
  else if (action === "suggest-grade" || action === "system-grade") {
    const grade = action === "suggest-grade" ? model.activity.get(value) : "";
    if (action === "system-grade" && draftGrades.has(value)) {
      const previous = model.gradesByCell.get(value).grade;
      setDraft(value, previous);
    } else setDraft(value, grade);
    renderPanel();
    focusGrade(value);
  } else if (action === "preview-course") previewCourse(target.closest("form"));
  else if (action === "delete-course") {
    if (await discardDrafts()) {
      clearDrafts();
      await deleteCourse(value, target);
    }
  } else if (action === "remove-link") {
    if (await discardDrafts()) {
      clearDrafts();
      await removeLink(value, target);
    }
  } else await openManagement(action, value);
}

$("transcript-app").addEventListener("click", event => {
  selectGradeStudent(event.target);
  const errorLink = event.target.closest("[data-grade-error]");
  if (errorLink) {
    event.preventDefault();
    focusGrade(errorLink.dataset.gradeError);
    return;
  }
  const traitLink = event.target.closest('#trait-errors a');
  if (traitLink) {
    event.preventDefault();
    $(traitLink.getAttribute("href").slice(1))?.focus();
    return;
  }
  const tab = event.target.closest("[data-tab]")?.dataset.tab;
  const action = event.target.closest("[data-action]");
  if (tab && tab !== filters.tab) void changeScope({ tab }).catch(error => status(writeError(error), false));
  if (action) void onAction(action).catch(error => status(writeError(error), false));
});

$("transcript-app").addEventListener("change", event => {
  const target = event.target;
  if (target.id === "grade" || target.id === "year") {
    void changeScope({ [target.id]:target.value }).catch(error => status(writeError(error), false));
  } else if (target.dataset.traitKey) {
    updateTrait(target);
  } else if (target.id === "form-choice") {
    const form = TRANSCRIPT_FORMS.find(item => item.code === target.value && model.forms.includes(item) && item.ready);
    if (form && form !== currentForm()) void changeForm(form);
  } else if (target.id === "readiness-filter") {
    void (async () => {
      if (!await discardDrafts()) {
        target.value = readinessFilter;
        return;
      }
      formDirty = false;
      readinessFilter = target.value;
      renderPanel();
      $("readiness-filter").focus();
    })().catch(error => status(writeError(error), false));
  } else if (target.id === "mobile-course") {
    mobileCourse = target.value;
    renderPanel();
    $("mobile-course").focus();
  } else if (target.matches("[data-course-type]")) {
    const container = target.closest("[data-batch-row]") || target.form;
    const activity = target.value === "กิจกรรม";
    for (const field of container.querySelectorAll("[data-subject-field]")) field.hidden = activity;
    const { factor, label, step, max } = courseAmountInput(currentScope().grade, target.value);
    const input = container.querySelector("[name=amount]");
    if (Number(input.dataset.hoursPerUnit) !== factor) input.value = "";
    input.dataset.hoursPerUnit = String(factor);
    input.labels[0].textContent = label;
    input.min = input.step = String(step);
    input.max = String(max);
    formDirty = true;
    if ($("course-preview")) $("course-preview").hidden = true;
  }
});

$("panel").addEventListener("input", event => {
  const input = event.target;
  if (input.dataset.gradeKey) {
    setDraft(input.dataset.gradeKey, input.value);
    for (const view of ["desktop","mobile"]) {
      const other = $(view + "-" + input.dataset.gradeKey);
      if (other && other !== input) other.value = input.value;
    }
  } else if (input.id === "source-note") sourceNote = input.value;
  else if (["paste-text","paste-order","paste-term"].includes(input.id)) {
    updatePasteState();
    $("paste-tools").querySelector(".paste-preview")?.remove();
    showGradeIssues([], false);
  } else if (input.form?.dataset.form && !["copy", "traits"].includes(input.form.dataset.form)) {
    formDirty = true;
    if ($("course-preview")) $("course-preview").hidden = true;
  }
});

$("panel").addEventListener("focusin", event => {
  selectGradeStudent(event.target);
  gradeColumn(event.target)?.classList.add("is-focus-column");
});

$("panel").addEventListener("focusout", event => {
  gradeColumn(event.target)?.classList.remove("is-focus-column");
  if (event.target.dataset.gradeKey) validateGradeInput(event.target);
});

$("panel").addEventListener("submit", event => {
  const form = event.target;
  const submitter = event.submitter;
  event.preventDefault();
  if (busy || confirming) return;
  const handlers = {
    traits:() => saveTraits(submitter), grades:() => saveGrades(submitter), onet:() => saveOnet(form, submitter),
    criteria:() => saveCriteria(form, submitter), copy:() => previewCopy(form),
    course:() => $("course-preview").hidden ? previewCourse(form) : saveCourses(form, submitter),
    batch:() => saveCourses(form, submitter, true),
    "add-link":() => saveLink(form, submitter, false), "update-link":() => saveLink(form, submitter, true)
  };
  void handlers[form.dataset.form]?.().catch(error => status(writeError(error), false));
});

$("transcript-nav").addEventListener("click", async event => {
  const link = event.target.closest("a");
  if (!link || !ordinaryNavClick(event, link)) return;
  event.preventDefault();
  if (busy || confirming || link.dataset.transcriptSection === "courses") return;
  if (await discardDrafts()) {
    window.crsLeavingConfirmed = true;
    location.href = link.href;
  }
});

window.crsHasUnsavedChanges = hasDrafts;
window.addEventListener("beforeunload", event => {
  if (!hasDrafts() || window.crsLeavingConfirmed) return;
  event.preventDefault();
  event.returnValue = "";
});

async function start() {
  try {
    const session = await requireAuth();
    if (!session) return;
    const { data, error } = await sb.rpc("has_department", { p_department:"วิชาการ" });
    if (error) throw error;
    if (data !== true) {
      $("load-message").textContent = "หน้านี้สำหรับฝ่ายวิชาการ";
      return;
    }
    updateTranscriptNav($("transcript-nav"), "courses", Object.fromEntries(url.searchParams));
    $("transcript-nav").hidden = false;
    await load();
  } catch (error) {
    $("load-message").textContent = "ตรวจสิทธิ์ไม่สำเร็จ · " + (error.message || "กรุณาลองอีกครั้ง");
    $("retry").onclick = start;
    $("retry").hidden = false;
  }
}

await start();
