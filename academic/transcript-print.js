import { sb, requireAuth } from "../supabase-client.js?v=20261227-7";
import {
  FORM_2551, formLabel, SCHOOL_FIELDS, DOCUMENT_FIELDS, PROFILE_FIELDS, ONET_SUBJECTS, cellKey, courseYears,
  checkCourseCriteria, readiness, documentDefaults, documentSaveRow, documentNumber, validDocumentNumber,
  documentIssues, sequenceDocumentNumbers, transcriptAssessments, transcriptAverages, printCriteria,
  schoolNameOnForm, transcriptGivenName, transcriptFullName
} from "../shared/transcript.js?v=20261228-4";
import { loadCatalog, loadCohort, getCohortCell } from "./transcript-data.js?v=20261228-2";
import { escapeHtml as e, FORM_FONT, GARUDA_URL, SHEET_WIDTH_PT, renderTranscriptForm,
  transcriptLayoutIssues } from "./transcript-form-2551.js?v=20261228-2";
import { isPrintSetupMissing, loadPrintData, loadSigners, loadPrintHistory, loadPrintDocuments, loadOfficialPrintKeys, savePrintSchool, savePrintDocuments,
  logTranscriptPrint, printKey } from "./transcript-print-data.js?v=20261228-2";

const $ = id => document.getElementById(id);
const scopeUrl = new URL(location.href);
const settingsLink = '<a href="academic-settings.html#curricula-card">ตั้งค่าที่หลักสูตรที่ใช้</a>';
const staffLink = '<a href="../personnel/staff.html">กำหนดผู้ถือตำแหน่งที่ฝ่ายบุคคล</a>';
const missingSetup = "ยังไม่ได้ติดตั้งข้อมูลสำหรับพิมพ์ ปพ.1 กรุณาแจ้งผู้ดูแลระบบ";
const paperSettings = "ตั้งกระดาษ Letter · ขนาด 100% · พิมพ์สองหน้าพลิกด้านยาว";
const firstFields = DOCUMENT_FIELDS.slice(0, 4);
const fieldLabels = new Map([...DOCUMENT_FIELDS, ...SCHOOL_FIELDS]);
const draft = new Map();
const selected = new Set();
const bulk = new Set();
let catalog, scope, model, printData, roster, busy = false, dialogStudent;
let schoolDirty = false;
let detailDraftAtOpen;
let errors = [];
let toastTimer, assetRequest, garudaRequest;
const numberFields = new Set(["set_no", "doc_no"]);
const offsetKey = "crs-transcript-print-offset";

const toText = value => String(value ?? "").trim();
const option = (value, label, checked = false, disabled = false) =>
  `<option value="${e(value)}"${checked ? " selected" : ""}${disabled ? " disabled" : ""}>${e(label)}</option>`;

function status(message, ok = true) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  $("toast").classList.toggle("err", !ok);
  $("toast").hidden = !message;
  if (ok && message) toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4500);
}

function loadMessage(message, failure = false) {
  const node = $("load-message");
  node.textContent = message;
  node.setAttribute("role", failure ? "alert" : "status");
  node.hidden = !message;
}

function setBusy(value, message = "") {
  busy = value;
  $("print-app").setAttribute("aria-busy", String(value));
  for (const node of $("print-app").querySelectorAll("button,input,select")) {
    if (value) {
      node.dataset.wasDisabled = String(node.disabled);
      node.disabled = true;
    } else if (node.dataset.wasDisabled != null) {
      node.disabled = node.dataset.wasDisabled === "true";
      delete node.dataset.wasDisabled;
    }
  }
  if (message) {
    status(message);
    clearTimeout(toastTimer);
  }
}

function currentScope() {
  const grade = scopeUrl.searchParams.get("grade");
  const year = scopeUrl.searchParams.get("year");
  return {
    grade:catalog.grades.includes(grade) ? grade : catalog.grades[0],
    year:catalog.years.some(row => row.year === year) ? year : catalog.currentYear
  };
}

function renderFilters() {
  $("grade").innerHTML = catalog.grades.map(grade => option(grade, grade, grade === scope.grade)).join("");
  const years = [...new Set([scope.year, ...catalog.years.map(row => row.year)].filter(Boolean))]
    .sort((a, b) => Number(b) - Number(a));
  $("year").innerHTML = years.map(year => option(year, year, year === scope.year)).join("");
}

function scopeLink(page, extra = {}) {
  return page + "?" + new URLSearchParams({ grade:scope.grade, year:scope.year, ...extra });
}

function schoolGaps(school) {
  return SCHOOL_FIELDS.filter(([key]) => !toText(key === "name" ? schoolNameOnForm(school.name) : school[key]));
}

function signerGaps(signers) {
  return [["registrar", "นายทะเบียน"], ["director", "ผู้อำนวยการ"]].flatMap(([key, label]) => {
    const count = Number(signers[key + "_count"] ?? 0);
    if (count === 1 && toText(signers[key + "_name"])) return [];
    return [label + (count > 1 ? " มีผู้ถือตำแหน่ง " + count + " คน ต้องมี 1 คน"
      : count === 1 ? " ยังไม่มีชื่อผู้ลงนาม" : " ยังไม่มีผู้ถือตำแหน่ง")];
  });
}

function renderSchool(resetFields = true) {
  const { school, signers } = printData;
  const gaps = schoolGaps(school);
  $("school-summary").textContent = gaps.length ? "ยังขาด " + gaps.map(([, label]) => label).join(" · ")
    : [schoolNameOnForm(school.name), school.affiliation, school.subdistrict, school.district, school.province, school.area_office].join(" · ");
  const problems = signerGaps(signers);
  $("signers").innerHTML = problems.length ? `<p class="warning">${problems.map(e).join(" · ")} · ${staffLink}</p>`
    : `<p>นายทะเบียน ${e(signers.registrar_name)} · ผู้อำนวยการ ${e(signers.director_name)} · ${staffLink}</p>`;
  if (!resetFields) return;
  $("school-fields").innerHTML = SCHOOL_FIELDS.map(([key, label]) => `<div class="field">
    <label for="school-${key}">${e(label)}</label>
    <input type="text" id="school-${key}" name="${key}" value="${e(school[key])}" aria-describedby="error-school-${key}" required>
    <small class="error" id="error-school-${key}"></small></div>`).join("");
  $("save-school").disabled = true;
}

function guardianName(studentId, relation) {
  const matches = (printData.guardians.get(studentId) ?? []).filter(row => row.relation === relation && toText(row.first_name));
  const primary = matches.filter(row => row.is_primary);
  const row = matches.length === 1 ? matches[0] : primary.length === 1 ? primary[0] : null;
  return row ? transcriptFullName(row) : "";
}

function storedDocument(row) {
  return documentSaveRow(row.id, printData.documents.get(row.id));
}
function effectiveDocument(row, useDraft = false) {
  const doc = documentSaveRow(row.id, printData.documents.get(row.id), useDraft ? draft.get(row.id) : null);
  for (const [key, value] of Object.entries(row.defaults)) if (!doc[key]) doc[key] = value;
  return doc;
}

function academicStatus(student) {
  const getCell = (id, course) => getCohortCell(model, id, course);
  const missing = readiness(student, model.years, model.coursesByYear, getCell);
  const assessments = transcriptAssessments(printData.assessments.get(student.id) ?? [],
    printData.traits, printData.literacy, printData.usesLiteracy);
  return { missing, assessments };
}

function buildRoster() {
  const measures = model.measure;
  const periods = model.years.map(row => ({ ...row, courses:model.coursesByYear.get(row.year) ?? [] }));
  const layout = measures ? transcriptLayoutIssues(periods, scope.grade === "ป.6", measures) : [];
  const totals = checkCourseCriteria(model.coursesByYear, model.years, model.criteria).total;
  const common = [
    ...totals.filter(check => check.passed === false).map(check => ({
      label:"โครงวิชาต่ำกว่าเกณฑ์ " + check.label, link:scopeLink("transcript-courses.html", { tab:"courses" }) })),
    ...layout.map(label => ({ label, link:scopeLink("transcript-courses.html", { tab:"courses" }) })),
    ...schoolGaps(printData.school).map(([, name]) => ({ label:"ยังขาดข้อมูลโรงเรียน · " + name, link:"#school-panel" })),
    ...signerGaps(printData.signers).map(label => ({ label, link:"../personnel/staff.html" }))
  ];
  const courseLink = scopeLink("transcript-courses.html", { tab:"readiness" });
  return model.students.map(student => {
    const profile = { ...printData.profiles.get(student.id), student_no:student.student_no,
      given_name:transcriptGivenName(student),
      last_name:student.last_name, father:guardianName(student.id, "บิดา"), mother:guardianName(student.id, "มารดา") };
    const profileLink = "student-profile.html?id=" + encodeURIComponent(student.id);
    const { missing, assessments } = academicStatus(student);
    const row = { ...student, profile, assessments, defaults:documentDefaults(profile, scope.grade) };
    const doc = effectiveDocument(row);
    const optional = [
      [profile.nationality, "สัญชาติ", profileLink], [profile.religion, "ศาสนา", profileLink],
      [profile.father, "บิดา", profileLink], [profile.mother, "มารดา", profileLink],
      [doc.entry_date, "วันเข้าเรียน"], [doc.prev_school, "โรงเรียนเดิม"]
    ];
    const reasons = [
      ...missing.map(item => ({
        label:[item.name, "ปี " + item.year, item.term && "ภาค " + item.term, item.reason].filter(Boolean).join(" · "),
        link:courseLink
      })),
      ...assessments.issues.map(label => ({ label, link:scopeLink("traits.html", { room:scope.grade + "|" + student.classroom, term:"2" }), hint:"ครูประจำชั้นประเมินที่หน้าคุณลักษณะ" })),
      ...common,
      ...firstFields.filter(([key]) => !doc[key]).map(([key, label]) => ({ label:"ยังไม่ได้กรอก" + label, key })),
      ...documentIssues(doc).map(issue => ({ ...issue, label:fieldLabels.get(issue.key) + " · " + issue.message })),
      ...PROFILE_FIELDS.filter(([key]) => !toText(profile[key]))
        .map(([, label]) => ({ label:"ยังขาด " + label, link:profileLink }))
    ];
    return { ...row, reasons, warnings:optional.filter(([value]) => !toText(value))
      .map(([, label, link]) => ({ label:"ยังไม่มี" + label + " · ลง “-” บนใบ", link })) };
  });
}

const studentById = id => roster?.find(row => row.id === id);
const hasDrafts = () => draft.size > 0 || schoolDirty;
const visibleRows = () => (roster ?? []).filter(row => $("filter").value === "all" ||
  ($("filter").value === "ready") === !row.reasons.length);

function documentInput(row, [key, label], inDetail) {
  const rowId = (inDetail ? "detail-" : "row-") + row.id + "-" + key;
  const raw = draft.get(row.id)?.[key] ?? storedDocument(row)[key];
  const fallback = row.defaults[key];
  const invalid = errors.find(error => error.id === row.id && error.key === key);
  return `<label class="${inDetail ? "" : "sr-only"}" for="${e(rowId)}">${e(label)}<span class="sr-only"> · ${e(row.name)}</span></label>
    <input id="${e(rowId)}" type="${key.endsWith("_date") ? "date" : "text"}"
      ${numberFields.has(key) ? 'inputmode="numeric" maxlength="20"' : ""}
      data-student="${e(row.id)}" data-field="${key}" value="${e(raw)}"
      aria-describedby="error-${e(rowId)} default-${e(rowId)}"${invalid ? ' aria-invalid="true"' : ""}>
    <small id="default-${e(rowId)}" class="hint"${fallback && !raw ? "" : " hidden"}>ค่าตั้งต้น · ${e(fallback)}</small>
    <small class="error" id="error-${e(rowId)}">${e(invalid?.message)}</small>`;
}

function reasonList(row, issues, short = false) {
  if (!issues.length) return "";
  return `<ul>${(short ? issues.slice(0, 2) : issues).map(({ label, link, hint, key }) => {
    const target = key ? `<a href="#${e("row-" + row.id + "-" + key)}" data-field-link="${key}" data-student="${e(row.id)}">${e(label)}</a>` :
      link ? `<a href="${e(link)}">${e(label)}</a>` : e(label);
    return `<li>${target}${hint ? " · " + e(hint) : ""}</li>`;
  }).join("")}</ul>`;
}

function renderRoster() {
  let ready = 0;
  for (const row of roster) {
    if (row.reasons.length) selected.delete(row.id);
    else ready++;
  }
  $("readiness-count").textContent = `พิมพ์ได้ ${ready} จาก ${roster.length} คน`;
  const rows = visibleRows();
  $("bulk-panel").hidden = !roster.length;
  $("save-controls").hidden = !roster.length;
  $("roster").innerHTML = !rows.length ? `<p class="empty">${roster.length ? "ไม่มีนักเรียนตามตัวกรองนี้" : "ยังไม่มีนักเรียนในรุ่นที่เลือก"}</p>` :
    `<label class="check-line select-visible"><input type="checkbox" id="select-visible"> เลือกทุกคนที่พิมพ์ได้ในรายการนี้</label>
    <table role="table" aria-label="ข้อมูลใบของนักเรียน"><thead role="rowgroup"><tr role="row">
    ${["เลือก", "ชื่อ", "สถานะ", ...firstFields.map(([, label]) => label), "ดูข้อมูล"].map(text => `<th role="columnheader" scope="col">${e(text)}</th>`).join("")}
    </tr></thead><tbody role="rowgroup">${rows.map(row => {
      const rowId = e(row.id);
      return `<tr role="row">
        <td role="cell" class="select-cell"><label class="check-line">
          <input type="checkbox" data-select-print="${rowId}" aria-describedby="state-${rowId}"
            ${selected.has(row.id) ? "checked" : ""} ${row.reasons.length ? "disabled" : ""}>
          <span class="sr-only">เลือกพิมพ์ ${e(row.name)}</span></label></td>
        <td role="cell" class="name-cell"><strong>${e(row.name)}</strong><span class="meta">${e(row.student_no)} · ห้อง ${e(row.classroom)}</span></td>
        <td role="cell" class="status-cell"><span id="state-${rowId}" class="state ${row.reasons.length ? "warning" : "ready"}">
          ${row.reasons.length ? "ยังติด " + row.reasons.length + " ข้อ" : "พิมพ์ได้"}</span>
          ${reasonList(row, row.reasons, true)}
          ${row.reasons.length > 2 ? `<button class="ghost" type="button" data-student-detail="${rowId}">อีก ${row.reasons.length - 2} ข้อ<span class="sr-only"> · ${e(row.name)}</span></button>` : ""}
          ${row.warnings.length ? `<p class="hint">เตือน ${row.warnings.length} รายการ</p>` : ""}</td>
        ${firstFields.map(field => `<td role="cell" class="document-cell${field[0].endsWith("_date") ? " document-date" : ""}">${documentInput(row, field, false)}</td>`).join("")}
        <td role="cell" class="action-cell"><div class="row-actions">
          <button class="ghost" type="button" data-preview="${rowId}">ดูตัวอย่าง<span class="sr-only"> · ${e(row.name)}</span></button>
          <button class="ghost" type="button" data-student-detail="${rowId}">รายละเอียด<span class="sr-only"> · ${e(row.name)}</span></button>
        </div></td></tr>`;
    }).join("")}</tbody></table>`;
  updatePrintSelection();
  updateDirty();
}

function updatePrintSelection() {
  const visible = $("select-visible");
  if (visible) {
    const ready = visibleRows().filter(row => !row.reasons.length);
    const count = ready.filter(row => selected.has(row.id)).length;
    visible.checked = ready.length > 0 && count === ready.length;
    visible.indeterminate = count > 0 && count < ready.length;
    visible.disabled = !ready.length;
  }
  $("print-bar").hidden = selected.size === 0;
  $("selected-count").textContent = "เลือก " + selected.size + " คน";
}

function updateDirty() {
  $("save-documents").disabled = !draft.size;
  $("draft-count").textContent = draft.size ? "ยังไม่บันทึก " + draft.size + " คน" : "";
  $("save-school").disabled = !schoolDirty;
  if ($("save-detail")) $("save-detail").disabled = !draft.size;
}

function clearWorkspace() {
  errors = [];
  draft.clear();
  selected.clear();
  bulk.clear();
  schoolDirty = false;
  updateDirty();
  showErrors([]);
  $("bulk-form").reset();
  $("bulk-roster").replaceChildren();
  $("bulk-panel").open = false;
  $("school-panel").open = false;
  $("workspace").hidden = $("cohort-status").hidden = $("print-bar").hidden = true;
  $("forms").replaceChildren();
  $("filter").value = "all";
  roster = [];
  printData = null;
}

async function load(next = currentScope()) {
  scope = next;
  for (const [key, value] of Object.entries(scope)) if (value) scopeUrl.searchParams.set(key, value);
  history.replaceState(null, "", scopeUrl);
  clearWorkspace();
  renderFilters();
  $("retry").hidden = true;
  $("printer").hidden = !scope.grade || scope.grade === "ม.6";
  loadMessage("กำลังโหลดรุ่น…");
  setBusy(true);
  try {
    if (!scope.grade || !scope.year) {
      loadMessage("ยังไม่มีรุ่นที่จะจบ กรุณาตรวจชั้นที่เปิดสอนและปีการศึกษา");
      return;
    }
    if (scope.grade === "ม.6") {
      loadMessage("ยังไม่มีแบบฟอร์ม ปพ.1 ระดับ ม.ปลาย");
      return;
    }
    model = await loadCohort(catalog, scope.grade, scope.year, { withNames:true });
    $("forms").innerHTML = model.forms.length > 1
      ? `<div class="field"><label for="form-choice">แบบ ปพ.1</label><select id="form-choice">${model.forms.map(
        form => option(form.code, formLabel(form), form.ready, !form.ready)).join("")}</select></div>`
      : model.forms.length ? `<p class="hint">${e(formLabel(model.forms[0]))}</p>` : "";
    if (!model.forms.some(form => form.code === FORM_2551)) {
      $("forms").insertAdjacentHTML("beforeend", `<p class="warning">${model.forms.length ? "แบบที่เลือกไว้ยังไม่มีแบบฟอร์ม" :
        "ยังไม่ได้เลือกแบบ ปพ.1 สำหรับหลักสูตรของรุ่นนี้"} · ${settingsLink}</p>`);
      if (!model.students.length) loadMessage("ยังไม่มีนักเรียนในรุ่นที่เลือก");
      else loadMessage("");
      return;
    }
    printData = await loadPrintData(scope.grade, scope.year, model);
    try {
      model.measure = await loadFonts();
    } catch {
      status("โหลดฟอนต์ใบ ปพ.1 ไม่สำเร็จ · ลองเปิดตัวอย่างหรือพิมพ์อีกครั้ง", false);
    }
    roster = buildRoster();
    renderSchool();
    renderRoster();
    $("bulk-school-label").hidden = scope.grade !== "ม.3";
    $("workspace").hidden = $("cohort-status").hidden = false;
    loadMessage("");
  } catch (error) {
    const notInstalled = isPrintSetupMissing(error);
    loadMessage(notInstalled ? missingSetup : "โหลดข้อมูล ปพ.1 ไม่สำเร็จ · " + error.message, true);
    $("retry").hidden = notInstalled;
    $("load-message").focus();
  } finally {
    setBusy(false);
    if (printData) updateDirty();
  }
}

function showErrors(items, focus = false) {
  errors = items;
  const box = $("errors");
  box.hidden = !items.length;
  box.innerHTML = items.length ? `<h3>ตรวจข้อมูลก่อนบันทึก</h3><ul>${items.map(item => {
    const label = [studentById(item.id)?.name, fieldLabels.get(item.key), item.message].filter(Boolean).join(" · ");
    if (item.id && item.key) return `<li><a href="#${e("row-" + item.id + "-" + item.key)}"
      data-field-link="${e(item.key)}" data-student="${e(item.id)}">${e(label)}</a></li>`;
    if (item.target) return `<li><a href="#${e(item.target)}" data-focus="${e(item.target)}">${e(label)}</a></li>`;
    return `<li>${e(label)}</li>`;
  }).join("")}</ul>` : "";
  for (const input of document.querySelectorAll("[data-field],#school-fields input")) {
    const item = items.find(row => row.id === input.dataset.student &&
      row.key === (input.dataset.field || input.name) && (row.id || row.target === input.id));
    input.toggleAttribute("aria-invalid", Boolean(item));
    if (item) input.setAttribute("aria-invalid", "true");
    $("error-" + input.id).textContent = item?.message ?? "";
  }
  if (focus && items.length) box.focus();
}

function writeError(error) {
  if (isPrintSetupMissing(error)) return missingSetup;
  if (error.code === "23505") return "ชุดที่และเลขที่ซ้ำกับนักเรียนคนอื่น กรุณาตรวจเลขทั้งสองช่อง";
  if (error.code === "23514" && /dates_ok/.test(error.message)) return "วันออกต้องตรงกับหรือหลังวันอนุมัติจบ";
  if (/เคยพิมพ์ลงใบจริง/.test(error.message)) return error.message;
  return error.message || "กรุณาลองอีกครั้ง";
}

function validateDocuments(rows) {
  const changed = new Set(rows.map(row => row.student_id));
  const issues = rows.flatMap(row => documentIssues(row).map(issue => ({ ...issue, id:row.student_id })));
  const numbers = new Map();
  for (const student of roster) {
    const row = documentSaveRow(student.id, printData.documents.get(student.id), draft.get(student.id));
    if (!row.set_no || !row.doc_no || documentIssues(row).some(issue => numberFields.has(issue.key))) continue;
    const key = row.set_no + "|" + row.doc_no;
    if (!numbers.has(key)) numbers.set(key, []);
    numbers.get(key).push(student);
  }
  for (const list of numbers.values()) {
    if (list.length < 2) continue;
    for (const row of list.filter(item => changed.has(item.id))) {
      issues.push({ id:row.id, key:"doc_no", message:"ชุดที่และเลขที่ซ้ำกับ " + list.find(item => item.id !== row.id).name });
    }
  }
  return issues;
}

async function saveDocuments() {
  if (busy || !draft.size) return;
  const rows = [...draft].map(([id, patch]) => documentSaveRow(id, printData.documents.get(id), patch));
  const problems = validateDocuments(rows);
  if (problems.length) {
    showErrors(problems, true);
    return;
  }
  showErrors([]);
  setBusy(true, "กำลังบันทึกข้อมูลใบ…");
  try {
    await savePrintDocuments(scope.grade, rows);
    for (const row of rows) printData.documents.set(row.student_id, row);
    draft.clear();
    roster = buildRoster();
    renderRoster();
    status("บันทึกข้อมูลใบแล้ว " + rows.length + " คน");
  } catch (error) {
    status("บันทึกข้อมูลใบไม่สำเร็จ", false);
    const message = writeError(error);
    const match = (error.message ?? "").match(/ชุดที่ (\d+) เลขที่ (\d+)/u) ||
      (error.details ?? "").match(/=\([^,]+, [^,]+, (\d+), (\d+)\)/u);
    const fields = rows.filter(row => match ? row.set_no === match[1] && row.doc_no === match[2]
      : error.code === "23505" && row.set_no && row.doc_no);
    showErrors(fields.length ? fields.map(row => ({ id:row.student_id, key:"doc_no", message })) : [{ message }], true);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

function schoolValues() {
  return Object.fromEntries(SCHOOL_FIELDS.map(([key]) => [key, toText($("school-" + key).value)]));
}

async function saveSchool(event) {
  event.preventDefault();
  if (busy || !schoolDirty) return;
  const patch = schoolValues();
  const missing = schoolGaps(patch);
  if (missing.some(([key]) => key === "registrar_position")) {
    showErrors([{ key:"registrar_position", target:"school-registrar_position", message:"กรอกชื่อตำแหน่งนายทะเบียน" }], true);
    return;
  }
  if (patch.name && !schoolNameOnForm(patch.name)) {
    showErrors([{ key:"name", target:"school-name", message:"กรอกชื่อโรงเรียนให้ครบ" }], true);
    return;
  }
  showErrors([]);
  setBusy(true, "กำลังบันทึกข้อมูลโรงเรียน…");
  try {
    printData.school = await savePrintSchool(Object.fromEntries(Object.entries(patch)
      .map(([key, value]) => [key, value || null])));
    schoolDirty = false;
    try {
      printData.signers = await loadSigners();
      status("บันทึกข้อมูลโรงเรียนแล้ว");
    } catch (error) {
      printData.signers = {};
      status("บันทึกข้อมูลโรงเรียนแล้ว · โหลดผู้ลงนามไม่สำเร็จ กรุณาลองโหลดหน้าอีกครั้ง", false);
    }
    renderSchool();
    roster = buildRoster();
    renderRoster();
  } catch (error) {
    status("บันทึกข้อมูลโรงเรียนไม่สำเร็จ", false);
    showErrors([{ message:writeError(error) }], true);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

function updateDraft(id, key, value) {
  const saved = printData.documents.get(id)?.[key] ?? "";
  const patch = draft.get(id) ?? {};
  if (saved === value) delete patch[key];
  else patch[key] = value;
  if (Object.keys(patch).length) draft.set(id, patch);
  else draft.delete(id);
}

function applyField(input) {
  const id = input.dataset.student;
  const key = input.dataset.field;
  const value = numberFields.has(key) ? documentNumber(input.value) : toText(input.value);
  input.value = value;
  updateDraft(id, key, value);
  for (const copy of ["row-", "detail-"].map(prefix => $(prefix + id + "-" + key)).filter(Boolean)) {
    copy.value = value;
    $("default-" + copy.id).hidden = Boolean(value || !studentById(id).defaults[key]);
  }
}

function renderBulk() {
  $("bulk-roster").innerHTML = roster.map(row => `<label class="check-line">
    <input type="checkbox" data-bulk-student="${e(row.id)}" ${bulk.has(row.id) ? "checked" : ""}>
    <span>${e(row.name)} <span class="meta">${e(row.student_no)} · ห้อง ${e(row.classroom)}</span></span></label>`).join("");
  $("bulk-count").textContent = "เลือก " + bulk.size + " คน";
}

function selectBulk(all) {
  bulk.clear();
  if (all) for (const row of roster) bulk.add(row.id);
  renderBulk();
}

async function applyBulk(event) {
  event.preventDefault();
  if (busy) return;
  const rows = roster.filter(row => bulk.has(row.id));
  const fields = {};
  const issues = [];
  const set = documentNumber($("bulk-set").value);
  const first = documentNumber($("bulk-first").value);
  const sequence = first ? sequenceDocumentNumbers(first, rows.length) : null;
  if (!rows.length) issues.push({ message:"เลือกนักเรียนที่จะกรอกข้อมูล", target:"bulk-all" });
  if (set && !validDocumentNumber(set)) issues.push({ message:"ชุดที่ต้องเป็นตัวเลข 1–20 หลัก", target:"bulk-set" });
  if (first && !sequence) issues.push({ message:"เลขที่เริ่มหรือเลขสุดท้ายต้องเป็นตัวเลข 1–20 หลัก", target:"bulk-first" });
  if ($("bulk-approved").value) fields.approved_date = $("bulk-approved").value;
  if ($("bulk-left").value) fields.left_date = $("bulk-left").value;
  if (set) fields.set_no = set;
  if (scope.grade === "ม.3" && $("bulk-school").checked) {
    const { name, province } = printData.school;
    if (!schoolNameOnForm(name) || !toText(province) || schoolDirty) {
      issues.push({ message:"บันทึกชื่อโรงเรียนและจังหวัดก่อนใช้ข้อมูลโรงเรียนนี้", target:"school-name" });
    } else {
      Object.assign(fields, { prev_school:name, prev_school_province:province, prev_school_grade:"ประถมศึกษาปีที่ 6" });
    }
  }
  if (!Object.keys(fields).length && !first && !issues.length) issues.push({
    message:"กรอกอย่างน้อยหนึ่งช่องที่จะเติม", target:"bulk-approved"
  });
  if (issues.length) {
    showErrors(issues, true);
    return;
  }
  showErrors([]);
  let replaced = 0;
  const changes = rows.map((row, index) => {
    const patch = sequence ? { ...fields, doc_no:sequence[index] } : fields;
    const current = effectiveDocument(row, true);
    const fieldsToWrite = Object.entries(patch).filter(([key, value]) => current[key] !== value);
    if (fieldsToWrite.some(([key]) => current[key])) replaced++;
    return [row.id, fieldsToWrite];
  });
  if (replaced) {
    setBusy(true);
    let confirmed;
    try {
      confirmed = await window.crsAskConfirm({
        title:"ทับข้อมูลที่กรอกไว้", message:`มีข้อมูลเดิมที่จะถูกทับ ${replaced} คน · ตรวจช่องที่เติมก่อนบันทึก`,
        okLabel:"ทับข้อมูล", danger:true
      });
    } finally {
      setBusy(false);
    }
    if (!confirmed) return;
  }
  for (const [id, patch] of changes) for (const [key, value] of patch) updateDraft(id, key, value);
  renderRoster();
  $("bulk-panel").open = false;
  status("เติมข้อมูลแล้ว " + changes.filter(([, patch]) => patch.length).length + " คน · กดบันทึกข้อมูลใบเพื่อบันทึก");
  $("save-documents").focus();
}

function openStudent(id) {
  const row = studentById(id);
  if (!row) return;
  dialogStudent = id;
  detailDraftAtOpen = JSON.stringify(draft.get(id) ?? {});
  $("student-title").textContent = row.name;
  $("student-detail").innerHTML = `<p class="${row.reasons.length ? "warning" : "ready"}">
    ${row.reasons.length ? "ยังติด " + row.reasons.length + " ข้อ" : "พิมพ์ได้"}</p>
    ${reasonList(row, row.reasons)}
    ${row.warnings.length ? `<h3>ข้อมูลที่ควรตรวจ</h3>${reasonList(row, row.warnings)}` : ""}
    <fieldset><legend>ข้อมูลใบของนักเรียน</legend><div class="row2">
      ${DOCUMENT_FIELDS.map(field => `<div class="field">${documentInput(row, field, true)}</div>`).join("")}
    </div><p class="hint">ค่าที่แก้เก็บเป็นฉบับร่าง กดบันทึกข้อมูลใบที่รายชื่อเพื่อบันทึก</p></fieldset>
    <button class="ghost" type="button" id="save-detail">บันทึกข้อมูลใบทั้งหมดที่แก้</button>
    <details id="history-panel"><summary>ประวัติพิมพ์</summary><div id="history-body" role="status"></div></details>`;
  $("save-detail").disabled = !draft.size;
  $("save-detail").onclick = () => {
    $("student-dialog").close();
    void saveDocuments();
  };
  $("history-panel").addEventListener("toggle", event => {
    if (event.target.open && !$("history-body")?.hasChildNodes()) void renderHistory(id);
  });
  if (!$("student-dialog").open) $("student-dialog").showModal();
  $("student-title").focus();
}

async function renderHistory(id) {
  const target = $("history-body");
  if (!target) return;
  target.textContent = "กำลังโหลดประวัติ…";
  try {
    const history = await loadPrintHistory(id, scope.grade);
    if (dialogStudent !== id || !target.isConnected) return;
    target.innerHTML = history.length ? `<ul>${history.map(row => `<li>
      ${e(new Date(row.printed_at).toLocaleString("th-TH", { timeZone:"Asia/Bangkok" }))} ·
      ${e(row.author || "ไม่พบชื่อผู้พิมพ์")} · ${e(row.mode)} · ชุดที่ ${e(row.set_no)} เลขที่ ${e(row.doc_no)}
      </li>`).join("")}</ul>` : '<p class="empty">ยังไม่มีประวัติพิมพ์</p>';
  } catch (error) {
    target.innerHTML = `<p class="error">${e(writeError(error))}</p><button id="retry-history" class="ghost" type="button">ลองโหลดประวัติอีกครั้ง</button>`;
    target.querySelector("button").onclick = () => { void renderHistory(id); };
  }
}

function loadFonts() {
  if (!assetRequest) {
    const sample = "ระเบียนแสดงผลการเรียน 0123456789";
    assetRequest = Promise.all([400, 700].map(weight =>
      document.fonts.load(`${weight} 12pt "${FORM_FONT}"`, sample))).then(fonts => {
      if (fonts.some(faces => faces.length === 0 || faces.some(face => face.status !== "loaded"))) {
        throw new Error("โหลดฟอนต์ใบ ปพ.1 ไม่สำเร็จ");
      }
      const canvas = document.createElement("canvas").getContext("2d");
      if (!canvas) throw new Error("วัดขนาดข้อความบนใบไม่สำเร็จ");
      const ptPerPx = 72 / 96;
      const sizes = new Map();
      return (value, size, bold) => {
        const font = `${bold ? 700 : 400} ${size}pt "${FORM_FONT}"`;
        const key = font + "|" + value;
        if (!sizes.has(key)) {
          canvas.font = font;
          const width = canvas.measureText(value).width * ptPerPx;
          // จำกัดแคชของเครื่องนี้เมื่อดูหลายรุ่น
          if (sizes.size > 8000) sizes.clear();
          sizes.set(key, width);
        }
        return sizes.get(key);
      };
    }).catch(() => {
      assetRequest = null;
      throw new Error("โหลดฟอนต์ใบ ปพ.1 ไม่สำเร็จ · กรุณาลองอีกครั้ง");
    });
  }
  return assetRequest;
}

async function prepareAssets() {
  if (!garudaRequest) {
    const image = new Image();
    image.src = GARUDA_URL;
    garudaRequest = image.decode().catch(() => {
      garudaRequest = null;
      throw new Error("โหลดรูปครุฑไม่สำเร็จ · กรุณาลองอีกครั้ง");
    });
  }
  const [measure] = await Promise.all([loadFonts(), garudaRequest]);
  return measure;
}

function preparedForm({ grade, periods, document:doc, profile, school, signers, assessments, criteria, onet, mode, watermark }) {
  const courses = periods.flatMap(row => row.courses);
  const forType = type => courses.filter(row => row.course_type === type);
  const passed = row => row.course_type === "กิจกรรม" ? row.grade === "ผ" : Number(row.grade) >= 1;
  const allPassed = type => forType(type).length > 0 && forType(type).every(passed);
  const units = (type, predicate = () => true) => forType(type).filter(predicate).reduce((sum, row) => sum + Number(row.hours), 0) / 40;
  const primary = grade === "ป.6";
  return { grade, periods, document:doc, profile, school, signers, assessments, onet, mode, watermark,
    criteria:printCriteria(criteria, primary), averages:transcriptAverages(courses, primary, onet, criteria?.onet_percent),
    baseCredits:units("พื้นฐาน"), extraCredits:units("เพิ่มเติม"), passedBaseCredits:units("พื้นฐาน", passed),
    passedExtraCredits:units("เพิ่มเติม", passed), basePassed:allPassed("พื้นฐาน"), extraPassed:allPassed("เพิ่มเติม"),
    activitiesPassed:allPassed("กิจกรรม") };
}

function studentForm(row, mode, preview = false) {
  const periods = model.years.map(period => ({ ...period, courses:(model.coursesByYear.get(period.year) ?? [])
    .map(course => ({ ...course, grade:getCohortCell(model, row.id, course).grade })) }));
  const onet = new Map(ONET_SUBJECTS.map(subject => [subject, model.onetByCell.get(cellKey(row.id, subject))]));
  return preparedForm({
    grade:scope.grade, periods, document:effectiveDocument(row, preview), profile:row.profile,
    school:printData.school, signers:printData.signers, assessments:row.assessments, criteria:model.criteria,
    onet, mode, watermark:preview ? row.reasons.length || hasDrafts() ? "ยังพิมพ์ไม่ได้" : "ตัวอย่าง" : ""
  });
}

function testForm(mode) {
  const primary = scope.grade === "ป.6";
  const periods = courseYears(scope.grade, "2570").map(({ grade, year }) => ({
    grade, year, courses:(primary ? [null] : ["1", "2"]).flatMap((term, i) => [
      { id:"demo-base-" + i, grade_level:grade, term, seq:1, code:"ท0000" + i, name:"วิชาทดสอบพื้นฐาน",
        course_type:"พื้นฐาน", learning_area:"ภาษาไทย", hours:primary ? 120 : 40, grade:"3.5" },
      { id:"demo-extra-" + i, grade_level:grade, term, seq:2, code:"ค0000" + i, name:"วิชาทดสอบเพิ่มเติม",
        course_type:"เพิ่มเติม", learning_area:"คณิตศาสตร์", hours:40, grade:"3" },
      { id:"demo-act-" + i, grade_level:grade, term, seq:3, name:"กิจกรรมทดสอบ", course_type:"กิจกรรม", hours:40, grade:"ผ" }
    ])
  }));
  return preparedForm({
    grade:scope.grade, periods, mode, watermark:"ใบทดสอบ",
    document:{ set_no:"00001", doc_no:"000007", entry_date:"2022-05-19", prev_school:"โรงเรียนสมมติ",
      prev_school_province:"จังหวัดสมมติ", prev_school_grade:"ประถมศึกษาปีที่ 6",
      approved_date:"2027-03-31", left_date:"2027-03-31", left_reason:documentDefaults(null, scope.grade).left_reason },
    profile:{ given_name:"เด็กหญิงทดสอบ", last_name:"ข้อมูลสมมติ", student_no:"00001", citizen_id:"0-0000-00000-00-0",
      birth_date:"2014-01-07", gender:"หญิง", nationality:"ไทย", religion:"-", father:"นายตัวอย่าง สมมติ", mother:"นางตัวอย่าง สมมติ" },
    school:{ name:"โรงเรียนทดสอบ", affiliation:"สังกัดสมมติ", subdistrict:"ตำบลทดสอบ", district:"อำเภอทดสอบ",
      province:"จังหวัดทดสอบ", area_office:"เขตพื้นที่ทดสอบ" },
    signers:{ registrar_name:"นายลงนาม สมมติ", registrar_position:"นายทะเบียน", director_name:"นางลงนาม สมมติ",
      director_position:"ผู้อำนวยการโรงเรียน" },
    assessments:{ literacy:3, trait:3 }, criteria:{ base_hours_total:primary ? 5040 : 2640,
      extra_hours_total:primary ? null : 440, onet_percent:0 }, onet:new Map()
  });
}

function fitPreview() {
  if (!$("preview-dialog").open) return;
  $("preview-sheets").style.setProperty("--preview-scale",
    Math.min(1, Math.max(1, $("preview-sheets").clientWidth - 2) / (SHEET_WIDTH_PT * 96 / 72)));
}

async function previewStudent(id) {
  const row = studentById(id);
  if (busy || !row) return;
  setBusy(true);
  $("preview-sheets").replaceChildren();
  $("preview-status").textContent = "กำลังเตรียมตัวอย่างของ " + row.name + "…";
  $("preview-dialog").showModal();
  try {
    const measure = await prepareAssets();
    if (!$("preview-dialog").open) return;
    const data = studentForm(row, "ให้นักเรียน", true);
    let rendered = renderTranscriptForm(data, measure);
    if (rendered.issues.length && data.watermark !== "ยังพิมพ์ไม่ได้") {
      data.watermark = "ยังพิมพ์ไม่ได้";
      rendered = renderTranscriptForm(data, measure);
    }
    $("preview-status").textContent = rendered.issues.length ? row.name + " · " + rendered.issues.join(" · ") :
      row.name + (data.watermark === "ยังพิมพ์ไม่ได้" ? " · ยังพิมพ์ไม่ได้" : " · ตัวอย่างบนจอ");
    $("preview-sheets").innerHTML = rendered.html;
    for (const sheet of [...$("preview-sheets").children]) {
      const frame = document.createElement("div");
      frame.className = "preview-frame";
      sheet.replaceWith(frame);
      frame.append(sheet);
    }
    fitPreview();
  } catch (error) {
    $("preview-status").textContent = error.message;
  } finally {
    setBusy(false);
    updateDirty();
  }
}

function clearPrintJob() {
  $("print-job").removeAttribute("data-authorized");
  $("print-job").replaceChildren();
}

function offsets() {
  const value = id => {
    const number = Number($(id).value);
    return Math.max(-10, Math.min(10, Math.round((Number.isFinite(number) ? number : 0) * 2) / 2));
  };
  return { x:value("offset-x"), y:value("offset-y") };
}

function rememberOffsets() {
  const { x, y } = offsets();
  $("offset-x").value = x;
  $("offset-y").value = y;
  try {
    localStorage.setItem(offsetKey, JSON.stringify({ x, y }));
  } catch {
    status("จำตำแหน่งในเครื่องไม่ได้ · ตำแหน่งที่ตั้งใช้ได้จนกว่าจะปิดหน้านี้", false);
  }
}

function openPrintJob(html) {
  const job = $("print-job");
  const { x, y } = offsets();
  job.style.setProperty("--offset-x", x + "mm");
  job.style.setProperty("--offset-y", y + "mm");
  job.innerHTML = html;
  job.setAttribute("data-authorized", "");
  try {
    window.print();
  } catch (error) {
    clearPrintJob();
    throw error;
  }
}

function numberRange(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const { set_no, doc_no } = storedDocument(row);
    if (!grouped.has(set_no)) grouped.set(set_no, []);
    grouped.get(set_no).push(doc_no);
  }
  return [...grouped].map(([set, docs]) => {
    docs.sort((a, b) => a.localeCompare(b, "en", { numeric:true }));
    return "ชุดที่ " + set + " เลขที่ " + docs[0] + (docs.length > 1 ? "–" + docs.at(-1) : "");
  }).join("\n");
}

async function printSelected(mode) {
  if (busy || !selected.size || $("print-job").hasAttribute("data-authorized")) return;
  if (hasDrafts()) {
    status("มีข้อมูลที่ยังไม่บันทึก · บันทึกก่อนพิมพ์", false);
    return;
  }
  const rows = roster.filter(row => selected.has(row.id));
  const blocked = rows.filter(row => row.reasons.length);
  if (blocked.length) {
    status(blocked.map(row => row.name + " · " + row.reasons[0].label).join(" · "), false);
    return;
  }
  const label = mode === "ใบจริง" ? "พิมพ์ลงใบจริง" : "พิมพ์ให้นักเรียน";
  const ids = rows.map(row => row.id);
  setBusy(true, "กำลังเตรียมใบ ปพ.1…");
  try {
    const [measure, printKeys] = await Promise.all([
      prepareAssets(), mode === "ใบจริง" ? loadOfficialPrintKeys(scope.grade, ids) : new Set()
    ]);
    const repeated = rows.filter(row => printKeys.has(printKey(row.id, storedDocument(row))));
    const sheets = rows.map(row => ({ row, ...renderTranscriptForm(studentForm(row, mode), measure) }));
    const issues = sheets.filter(sheet => sheet.issues.length).map(sheet => sheet.row.name + " · " + sheet.issues.join(" · "));
    if (issues.length) throw new Error(issues.join("\n"));
    const ok = await window.crsAskConfirm({
      title:label, message:[
        label + " " + rows.length + " คน · " + rows.length * 2 + " หน้า", numberRange(rows),
        repeated.length ? "พิมพ์ซ้ำด้วยเลขเดิม " + repeated.length + " คน · " + repeated.map(row => row.name).join(", ") : "",
        paperSettings
      ].filter(Boolean).join("\n"), okLabel:label, danger:false, enterConfirms:false
    });
    if (!ok) {
      status("");
      return;
    }
    status("กำลังลงทะเบียนพิมพ์…");
    clearTimeout(toastTimer);
    // ตรวจข้อมูลใบอีกครั้งหลังยืนยัน เผื่อเปิดหลายแท็บพร้อมกัน
    const current = await loadPrintDocuments(scope.grade, ids);
    const changed = rows.filter(row => {
      const latest = documentSaveRow(row.id, current.get(row.id));
      const prepared = storedDocument(row);
      return DOCUMENT_FIELDS.some(([key]) => latest[key] !== prepared[key]);
    });
    if (changed.length) throw new Error(changed.map(row => row.name).join(", ") +
      " · ข้อมูลใบเปลี่ยนระหว่างเตรียมพิมพ์ กรุณาโหลดหน้าอีกครั้ง");
    await logTranscriptPrint(scope.grade, mode, ids);
    openPrintJob(sheets.map(sheet => sheet.html).join(""));
    status("ลงทะเบียนพิมพ์แล้ว " + rows.length + " คน");
  } catch (error) {
    status("เปิดงานพิมพ์ไม่สำเร็จ · " + writeError(error), false);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

async function printTest() {
  if (busy || $("print-job").hasAttribute("data-authorized")) return;
  const mode = $("test-mode").value;
  setBusy(true, "กำลังเตรียมใบทดสอบ…");
  try {
    const measure = await prepareAssets();
    const { html, issues } = renderTranscriptForm(testForm(mode), measure);
    if (issues.length) throw new Error(issues.join(" · "));
    const ok = await window.crsAskConfirm({
      title:"พิมพ์ใบทดสอบตำแหน่ง", message:`ใบทดสอบ ${mode === "ใบจริง" ? "ไม่มีหัว" : "มีหัว"} · 2 หน้า\n${paperSettings}`,
      okLabel:"พิมพ์ใบทดสอบ", danger:false, enterConfirms:false
    });
    if (ok) openPrintJob(html);
    status("");
  } catch (error) {
    status(error.message, false);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

async function changeScope() {
  if (busy) return;
  const next = { grade:$("grade").value, year:$("year").value };
  if (hasDrafts()) {
    setBusy(true);
    let ok;
    try {
      ok = await window.crsAskConfirm({
        title:"เปลี่ยนรุ่นที่จะจบ", message:"ข้อมูลใบหรือข้อมูลโรงเรียนที่ยังไม่ได้บันทึกจะหาย",
        okLabel:"เปลี่ยนรุ่น", danger:true
      });
    } finally {
      setBusy(false);
    }
    if (!ok) {
      renderFilters();
      return;
    }
  }
  status("");
  await load(next);
}

function focusField(id, key) {
  const rowInput = $("row-" + id + "-" + key);
  if ($("student-dialog").open && dialogStudent === id) {
    $("detail-" + id + "-" + key)?.focus();
    return;
  }
  if (rowInput?.getClientRects().length) {
    rowInput.focus();
    return;
  }
  openStudent(id);
  $("detail-" + id + "-" + key)?.focus();
}

function guardNavigation(event, link, accept = () => { location.href = link.href; }) {
  if (!hasDrafts() || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || link.target === "_blank") return;
  event.preventDefault();
  if (busy) return;
  const dialog = link.closest("dialog");
  if (dialog) dialog.close();
  setBusy(true);
  void window.crsAskConfirm({
    title:"ออกจากหน้าพิมพ์ ปพ.1", message:"ข้อมูลใบหรือข้อมูลโรงเรียนที่ยังไม่ได้บันทึกจะหาย",
    okLabel:"ออกจากหน้านี้", danger:true
  }).then(ok => {
    setBusy(false);
    if (ok) {
      window.crsLeavingConfirmed = true;
      accept();
    } else if (dialog) {
      dialog.showModal();
      link.focus();
    }
  });
}

document.addEventListener("click", event => {
  const control = event.target.closest("button,a");
  if (!control) return;
  if (control.hasAttribute("data-close")) {
    const dialog = control.closest("dialog");
    if (dialog.id === "student-dialog") void closeStudent();
    else dialog.close();
  } else if (control.dataset.studentDetail && !busy) {
    openStudent(control.dataset.studentDetail);
  } else if (control.dataset.preview && !busy) {
    void previewStudent(control.dataset.preview);
  } else if (control.dataset.fieldLink) {
    event.preventDefault();
    if (!busy) focusField(control.dataset.student, control.dataset.fieldLink);
  } else if (control.dataset.focus || control.getAttribute("href") === "#school-panel") {
    event.preventDefault();
    const target = $(control.dataset.focus || "school-panel");
    if (target) {
      if (control.closest("dialog")) control.closest("dialog").close();
      const details = target.closest("details");
      if (details) details.open = true;
      (target.matches("details") ? target.querySelector("summary") : target).focus();
    }
  } else if (control.id !== "btn-signout" && control.matches("a[href]") && control.origin === location.origin && control.pathname !== location.pathname) {
    guardNavigation(event, control);
  }
});

document.addEventListener("input", event => {
  const input = event.target;
  if (busy || !printData) return;
  if (input.dataset.field) {
    const key = input.dataset.field;
    updateDraft(input.dataset.student, key, numberFields.has(key) ? documentNumber(input.value) : toText(input.value));
    if (errors.length) showErrors(errors.filter(error => error.id !== input.dataset.student || error.key !== key));
    updateDirty();
  } else if (input.matches("#school-fields input")) {
    const values = schoolValues();
    schoolDirty = SCHOOL_FIELDS.some(([key]) => values[key] !== toText(printData.school[key]));
    if (errors.length) showErrors(errors.filter(error => error.target !== input.id));
    updateDirty();
  }
});

document.addEventListener("change", event => {
  const input = event.target;
  if (busy) return;
  if (input.dataset.field) applyField(input);
  if (input.dataset.selectPrint) {
    if (input.checked) selected.add(input.dataset.selectPrint);
    else selected.delete(input.dataset.selectPrint);
    updatePrintSelection();
  } else if (input.id === "select-visible") {
    for (const check of $("roster").querySelectorAll("[data-select-print]:not(:disabled)")) {
      check.checked = input.checked;
      if (input.checked) selected.add(check.dataset.selectPrint);
      else selected.delete(check.dataset.selectPrint);
    }
    updatePrintSelection();
  } else if (input.dataset.bulkStudent) {
    if (input.checked) bulk.add(input.dataset.bulkStudent);
    else bulk.delete(input.dataset.bulkStudent);
    $("bulk-count").textContent = "เลือก " + bulk.size + " คน";
  }
});

export function requestSignOut(event, signOut) {
  if (hasDrafts()) return guardNavigation(event, event.currentTarget, signOut);
  signOut();
}

$("grade").onchange = $("year").onchange = () => { void changeScope(); };
$("filter").onchange = renderRoster;
$("school-form").onsubmit = saveSchool;
$("bulk-form").onsubmit = applyBulk;
$("bulk-all").onclick = () => selectBulk(true);
$("bulk-none").onclick = () => selectBulk(false);
$("bulk-panel").addEventListener("toggle", () => {
  if ($("bulk-panel").open && !$("bulk-roster").hasChildNodes()) {
    for (const id of selected) bulk.add(id);
    renderBulk();
  }
});
$("save-documents").onclick = saveDocuments;
$("print-official").onclick = () => printSelected("ใบจริง");
$("print-student").onclick = () => printSelected("ให้นักเรียน");
$("print-test").onclick = printTest;
$("offset-x").onchange = $("offset-y").onchange = rememberOffsets;
$("reset-offset").onclick = () => {
  $("offset-x").value = $("offset-y").value = 0;
  rememberOffsets();
};
async function closeStudent() {
  const dialog = $("student-dialog");
  if (busy || !dialog.open) return;
  const id = dialogStudent;
  if (detailDraftAtOpen === JSON.stringify(draft.get(id) ?? {})) {
    dialog.close();
    return;
  }
  dialog.close();
  setBusy(true);
  try {
    const ok = await window.crsAskConfirm({
      title:"กลับไปที่รายชื่อ", message:"ข้อมูลที่แก้จะเก็บเป็นฉบับร่าง กดบันทึกข้อมูลใบที่รายชื่อเพื่อบันทึก",
      okLabel:"กลับรายชื่อ", cancelLabel:"แก้ต่อ", danger:false
    });
    if (!ok) {
      dialogStudent = id;
      dialog.showModal();
      $("student-title").focus();
    }
  } finally {
    setBusy(false);
    updateDirty();
  }
}

$("student-dialog").addEventListener("cancel", event => {
  event.preventDefault();
  void closeStudent();
});
$("preview-dialog").addEventListener("close", () => { $("preview-sheets").replaceChildren(); });
window.addEventListener("resize", fitPreview);
new ResizeObserver(() => {
  document.documentElement.style.setProperty("--print-bar-height", $("print-bar").offsetHeight + "px");
}).observe($("print-bar"));
document.addEventListener("focusin", event => {
  const bar = $("print-bar");
  if (bar.hidden || bar.contains(event.target) || event.target.closest("dialog")) return;
  const bounds = event.target.getBoundingClientRect();
  if (bounds.bottom > bar.getBoundingClientRect().top) event.target.scrollIntoView({ block:"center" });
});
window.addEventListener("afterprint", clearPrintJob);
window.addEventListener("pagehide", clearPrintJob);
window.crsHasUnsavedChanges = hasDrafts;
window.addEventListener("beforeunload", event => {
  if (hasDrafts() && !window.crsLeavingConfirmed) {
    event.preventDefault();
    event.returnValue = "";
  }
});

async function start() {
  $("retry").hidden = true;
  try {
    const session = await requireAuth();
    if (!session) return;
    const { data, error } = await sb.rpc("has_department", { p_department:"วิชาการ" });
    if (error) throw error;
    if (data !== true) {
      loadMessage("หน้านี้สำหรับฝ่ายวิชาการ", true);
      return;
    }
    catalog = await loadCatalog();
    try {
      const saved = JSON.parse(localStorage.getItem(offsetKey) || "{}") || {};
      $("offset-x").value = saved.x ?? 0;
      $("offset-y").value = saved.y ?? 0;
      const { x, y } = offsets();
      $("offset-x").value = x;
      $("offset-y").value = y;
    } catch { /* ใช้ 0 เมื่อเครื่องนี้อ่านค่าที่เก็บไว้ไม่ได้ */ }
    $("print-app").hidden = false;
    $("retry").onclick = () => load(scope);
    await load();
  } catch (error) {
    const notInstalled = isPrintSetupMissing(error);
    loadMessage(notInstalled ? missingSetup : "เปิดหน้าพิมพ์ ปพ.1 ไม่สำเร็จ · " + error.message, true);
    $("retry").onclick = start;
    $("retry").hidden = notInstalled;
  }
}

void start();
