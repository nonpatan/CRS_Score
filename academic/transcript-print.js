import { sb, requireAuth } from "../supabase-client.js?v=20261227-7";
import {
  FIVE_YEAR_MODE, transcriptSetupMessage, islamicTraitSummary, isInterimPrintMode, interimPrintMode, formLabel, SCHOOL_FIELDS, DOCUMENT_FIELDS, PROFILE_FIELDS, cellKey, courseYears,
  checkCourseCriteria, readiness, fiveTermPeriods, fiveYearPeriods, fiveTermResults, documentDefaults, documentSaveRow, documentNumber, validDocumentNumber,
  documentIssues, sequenceDocumentNumbers, transcriptAssessments, transcriptAverages, printCriteria,
  schoolNameOnForm, transcriptGivenName, transcriptFullName
} from "../shared/transcript.js?v=20261229-6";
import { loadCatalog, loadCohort, getCohortCell } from "./transcript-data.js?v=20261229-6";
import { escapeHtml as e, FORM_FONT, GARUDA_URL, SCHOOL_LOGO_URL, SHEET_WIDTH_PT, renderTranscriptForm,
  transcriptLayoutIssues } from "./transcript-form-2551.js?v=20261229-6";
import { isPrintSetupMissing, loadPrintData, loadSigners, loadPrintHistory, loadPrintDocuments, loadOfficialPrintKeys, savePrintSchool, savePrintDocuments,
  logTranscriptPrint, printKey } from "./transcript-print-data.js?v=20261229-6";
import { CERTIFICATE_FONT, CERTIFICATE_SIDES, certificateAffiliation, certificateDigits, certificatePages,
  certificateValues, renderCertificateForm } from "./certificate-form.js?v=20261229-6";
import { TRANSCRIPT_TITLE, ordinaryNavClick, printSection, transcriptSections, updateTranscriptNav } from "./transcript-nav.js?v=20261229-6";
import { beginSectionLoading } from "../shared/section-loading.js?v=20261229-1";

const $ = id => document.getElementById(id);
const scopeUrl = new URL(location.href);
const settingsLink = '<a href="academic-settings.html#curricula-card">ตั้งค่าที่หลักสูตรที่ใช้</a>';
const staffLink = '<a href="../personnel/staff.html">กำหนดผู้ถือตำแหน่งที่ฝ่ายบุคคล</a>';
const certificateSetup = "ยังไม่ได้ติดตั้งข้อมูลสำหรับพิมพ์ ปพ.2 กรุณาแจ้งผู้ดูแลระบบ";
const paperSettings = "ตั้งกระดาษ A4 · ขนาด 100% · พิมพ์สองหน้าพลิกด้านยาว";
const interimPaper = "กระดาษธรรมดาขนาด A4 · ขนาด 100% · พิมพ์สองหน้าพลิกด้านยาว · ลงนามและประทับตราหลังพิมพ์";
const certificatePaper = "ตั้งกระดาษ A5 แนวนอน · ขนาด 100%";
const firstFields = DOCUMENT_FIELDS.slice(0, 4);
const interimFields = DOCUMENT_FIELDS.slice(5);
const certificateFields = [["cert_no", "เลขที่ ปพ.2"], firstFields[2]];
const affiliationField = ["certificate_affiliation", "สังกัดบน ปพ.2"];
const fieldLabels = new Map([...DOCUMENT_FIELDS, ...SCHOOL_FIELDS, ...certificateFields, affiliationField]);
const draft = new Map();
const selections = new Map();
const tabState = Object.fromEntries(Object.keys(transcriptSections).filter(key => transcriptSections[key].doc)
  .map(key => [key, { filter:"all", bulk:new Set(), bulkOpen:false, bulkStarted:false, printerOpen:false }]));
let activeDoc = printSection(scopeUrl);
let historyPosition = history.state?.transcriptPosition ?? 0;
let confirmingForm = false;
let catalog, catalogForm, scope, model, printData, roster, busy = false, dialogStudent;
let activeRosterStudent = "";
let schoolDirty = false;
let detailDraftAtOpen;
let errors = [];
let toastTimer, assetRequest, certificateMeasure;
const numberFields = new Set(["set_no", "doc_no", "cert_no"]);
const offsetKeys = {
  pp1:"crs-transcript-print-offset-a4", pp1t5:"crs-transcript-5-terms-print-offset-a4", pp2:"crs-certificate-print-offset",
  po1:"crs-islamic-transcript-print-offset-a4", po1t5:"crs-islamic-transcript-interim-print-offset-a4"
};
const offsetByDoc = {};
const currentSection = () => transcriptSections[activeDoc];
const currentForm = () => currentSection().form;
const isCertificate = () => currentSection().kind === "certificate";
const isInterimTab = () => currentSection().kind === "interim";
const currentInterimMode = () => interimPrintMode(scope?.grade);
const interimPeriods = (mode, years, coursesByYear) =>
  (mode === FIVE_YEAR_MODE ? fiveYearPeriods : fiveTermPeriods)(years, coursesByYear);
function printSelection() {
  const key = JSON.stringify([scope?.grade, scope?.year, currentForm().code, isInterimTab()]);
  if (!selections.has(key)) selections.set(key, new Set());
  return selections.get(key);
}
const certificateAvailable = () => currentForm().certificate && scope?.grade === "ม.3" && printData?.certificateInstalled;
const schoolFields = () => certificateAvailable() ? [...SCHOOL_FIELDS, affiliationField] : SCHOOL_FIELDS;
const bulkSelection = () => tabState[activeDoc].bulk;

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
  const params = new URLSearchParams({ grade:scope.grade, year:scope.year, ...extra });
  if (page === "transcript-courses.html" && currentForm().url) params.set("form", currentForm().url);
  return page + "?" + params;
}

function updateDocumentUrl(method = "replace") {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(scope ?? {})) if (value) url.searchParams.set(key, value);
  url.searchParams.set("doc", activeDoc);
  if (method === "push") historyPosition++;
  history[method + "State"]({ transcriptPosition:historyPosition }, "", url);
  updateTranscriptNav($("transcript-nav"), activeDoc, scope ?? Object.fromEntries(url.searchParams));
}

async function changeDocument(doc, pop) {
  const restoreHistory = () => {
    if (pop && pop.position !== historyPosition) history.go(historyPosition - pop.position);
  };
  if (busy || confirmingForm) return restoreHistory();
  const nextForm = transcriptSections[doc].form;
  const reload = nextForm !== currentForm() ||
    (pop && (pop.scope.grade !== scope?.grade || pop.scope.year !== scope?.year));
  if (doc === activeDoc && !reload) {
    if (pop) historyPosition = pop.position;
    return;
  }
  if (reload && hasDrafts()) {
    confirmingForm = true;
    setBusy(true);
    let ok;
    try {
      ok = await window.crsAskConfirm({
        title:"เปลี่ยนแบบใบหรือรุ่นที่จะจบ?", message:"ข้อมูลใบหรือข้อมูลโรงเรียนที่ยังไม่ได้บันทึกจะหาย",
        okLabel:"เปลี่ยนโดยไม่บันทึก", danger:true, enterConfirms:false
      });
    } finally {
      confirmingForm = false;
      setBusy(false);
    }
    if (!ok) return restoreHistory();
  }
  if (pop) historyPosition = pop.position;
  const method = pop ? "replace" : "push";
  const current = tabState[activeDoc];
  current.filter = $("filter").value;
  current.bulkOpen = $("bulk-panel").open;
  current.printerOpen = $("printer-settings").open;
  current.approved = $("bulk-approved").value;
  offsetByDoc[activeDoc] = offsets();
  $("student-dialog").close();
  $("preview-dialog").close();
  const wasInterim = isInterimTab();
  activeDoc = doc;
  if (reload) {
    const next = pop?.scope ?? scope;
    updateTranscriptNav($("transcript-nav"), activeDoc, next ?? Object.fromEntries(scopeUrl.searchParams));
    renderOffsets();
    status("");
    await load(next, method);
    return;
  }
  if (printData && currentInterimMode() && wasInterim !== isInterimTab()) {
    roster = buildRoster();
    for (const row of roster) if (row.reasons.length) printSelection().delete(row.id);
  }
  const next = tabState[activeDoc];
  $("filter").value = next.filter;
  $("bulk-panel").open = next.bulkOpen;
  $("printer-settings").open = next.printerOpen;
  $("bulk-approved").value = next.approved ?? "";
  renderOffsets();
  if (printData && next.bulkStarted) renderBulk();
  else $("bulk-roster").replaceChildren();
  status("");
  updateDocumentUrl(method);
  renderDocumentView();
}

function renderDocumentView() {
  const certificate = isCertificate();
  const kind = currentSection().kind;
  const markup = kind === "interim" ? "pp1t5" : certificate ? "pp2" : "pp1";
  const grade = scope?.grade;
  const supported = currentSection().grades.includes(grade);
  const mode = currentInterimMode();
  if (isInterimTab() && mode) $("print-five-terms").textContent = "พิมพ์ " + mode;
  const workspace = supported && Boolean(printData) && (!certificate || certificateAvailable());
  const message = grade === "ม.6" ? `ยังไม่มีแบบฟอร์ม ${certificate ? "ปพ.2" : currentForm().short} ระดับ ม.ปลาย`
    : certificate && grade === "ป.6" ? "ระดับประถมไม่มี ปพ.2"
    : certificate && printData && !certificateAvailable() ? certificateSetup : "";
  $("document-message").textContent = message;
  $("document-message").hidden = !message;
  $("forms").hidden = !supported || (certificate && Boolean(printData));
  for (const node of $("print-app").querySelectorAll("[data-pp1], [data-pp1t5], [data-pp2], [data-transcript-school]")) {
    node.hidden = node.hasAttribute("data-transcript-school") ? certificate : !node.hasAttribute("data-" + markup);
  }
  $("bulk-school-label").hidden = kind !== "final" || grade !== "ม.3";
  $("workspace").hidden = $("cohort-status").hidden = !workspace;
  $("printer").hidden = !supported || (Boolean(currentForm().url) && !printData);
  $("certificate-side-panel").hidden = !workspace || !certificate || !roster?.length;
  if (workspace) {
    renderSchool(false);
    renderRoster();
  } else {
    $("roster").replaceChildren();
    $("print-bar").hidden = true;
  }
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
  $("school-summary").textContent = isCertificate() ? [schoolNameOnForm(school.name), school.province,
    certificateAffiliation(school.certificate_affiliation) || "ยังขาดสังกัดบน ปพ.2"].filter(Boolean).join(" · ")
    : gaps.length ? "ยังขาด " + gaps.map(([, label]) => label).join(" · ")
    : [schoolNameOnForm(school.name), school.affiliation, school.subdistrict, school.district, school.province, school.area_office].join(" · ");
  const problems = signerGaps(signers);
  $("signers").innerHTML = problems.length ? `<p class="warning">${problems.map(e).join(" · ")} · ${staffLink}</p>`
    : `<p>นายทะเบียน ${e(signers.registrar_name)} · ผู้อำนวยการ ${e(signers.director_name)} · ${staffLink}</p>`;
  if (!resetFields) return;
  $("school-fields").innerHTML = schoolFields().map(([key, label]) => `<div class="field"
    ${key === affiliationField[0] ? 'data-pp2 hidden' : ["name", "province"].includes(key) ? "" : "data-transcript-school"}>
    <label for="school-${key}">${e(label)}</label>
    <input type="text" id="school-${key}" name="${key}" value="${e(school[key])}"
      aria-describedby="error-school-${key}${key === affiliationField[0] ? " certificate-affiliation-help" : ""}">
    ${key === affiliationField[0] ? '<p class="hint" id="certificate-affiliation-help">ใช้กับ ปพ.2 เท่านั้น เว้นว่างได้หากยังไม่พิมพ์ ปพ.2</p>' : ""}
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
  return documentRow(row.id);
}
function documentRow(id, patch, source = printData.documents) {
  const stored = source.get(id);
  const row = documentSaveRow(id, stored, patch);
  if (certificateAvailable()) row.cert_no = documentNumber(patch?.cert_no ?? stored?.cert_no ?? "") || null;
  return row;
}
function effectiveDocument(row, useDraft = false) {
  const doc = documentRow(row.id, useDraft ? draft.get(row.id) : null);
  for (const [key, value] of Object.entries(row.defaults)) if (!doc[key]) doc[key] = value;
  return doc;
}

function academicStatus(student) {
  const getCell = (id, course) => getCohortCell(model, id, course);
  const missing = readiness(student, model.years, model.coursesByYear, getCell);
  const traits = model.islamicTraits;
  const islamic = traits ? islamicTraitSummary(traits.items,
    itemId => traits.levels.get(cellKey(student.id, itemId))) : null;
  const assessments = transcriptAssessments(printData.assessments.get(student.id) ?? [],
    printData.traits, printData.literacy, printData.usesLiteracy, islamic);
  return { missing, assessments };
}

function buildRoster() {
  const mode = isInterimTab() ? currentInterimMode() : undefined;
  const measures = model.measure;
  const periods = mode ? interimPeriods(mode, model.years, model.coursesByYear)
    : model.years.map(row => ({ ...row, courses:model.coursesByYear.get(row.year) ?? [] }));
  const layout = measures ? transcriptLayoutIssues(periods, scope.grade === "ป.6", measures, mode, currentForm()) : [];
  const totals = mode ? [] : checkCourseCriteria(model.coursesByYear, model.years, model.criteria).total;
  const common = [
    ...totals.filter(check => check.passed === false).map(check => ({
      label:"โครงวิชาต่ำกว่าเกณฑ์ " + check.label, link:scopeLink("transcript-courses.html", { tab:"courses" }) })),
    ...(!mode && currentForm().url && !model.criteria?.criteria_text?.trim() ? [{
      label:"ยังไม่มีข้อความเกณฑ์การจบ", link:scopeLink("transcript-courses.html", { tab:"courses" })
    }] : []),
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
    const results = mode ? fiveTermResults(periods, course => getCohortCell(model, student.id, course)) : null;
    const { missing, assessments = {} } = results ?? academicStatus(student);
    const row = { ...student, profile, assessments, periods:results?.periods, defaults:documentDefaults(profile, scope.grade, currentForm()) };
    const doc = effectiveDocument(row);
    const optional = [
      [profile.nationality, "สัญชาติ", profileLink], [profile.religion, "ศาสนา", profileLink],
      [profile.father, "บิดา", profileLink], [profile.mother, "มารดา", profileLink],
      [doc.entry_date, "วันเข้าเรียน"], [doc.prev_school, "โรงเรียนเดิม"]
    ];
    const courseReason = item => ({
      label:[item.name, "ปี " + item.year, item.term && "ภาค " + item.term, item.reason].filter(Boolean).join(" · "),
      link:mode ? scopeLink("transcript-courses.html", { tab:item.reason === "ยังไม่มีรายการวิชา" ? "courses" : "grades", course_year:item.year }) : courseLink
    });
    const reasons = [
      ...missing.map(courseReason),
      ...(assessments.issues ?? []).map(label => ({ label, link:scopeLink("traits.html", { room:scope.grade + "|" + student.classroom, term:"2" }), hint:"ครูประจำชั้นประเมินที่หน้าคุณลักษณะ" })),
      ...(assessments.traitIssues ?? []).map(label => ({
        label, link:scopeLink("transcript-courses.html", { tab:"traits" })
      })),
      ...common,
      ...(!mode ? [
        ...firstFields.filter(([key]) => !doc[key]).map(([key, label]) => ({ label:"ยังไม่ได้กรอก" + label, key })),
        ...documentIssues(doc).map(issue => ({ ...issue, label:fieldLabels.get(issue.key) + " · " + issue.message }))
      ] : []),
      ...PROFILE_FIELDS.filter(([key]) => !toText(profile[key]))
        .map(([, label]) => ({ label:"ยังขาด " + label, link:profileLink }))
    ];
    const certificateReasons = [];
    if (!mode && certificateAvailable()) {
      if (!doc.cert_no) certificateReasons.push({ label:"ยังไม่ได้กรอกเลขที่ ปพ.2", key:"cert_no" });
      if (!certificateAffiliation(printData.school.certificate_affiliation)) {
        certificateReasons.push({ label:"ยังขาดสังกัดบน ปพ.2", target:"school-certificate_affiliation" });
      }
    }
    row.reasons = reasons;
    if (mode && !reasons.length) {
      const form = studentForm(row, mode);
      row.average = form.averages.total.gpa;
      if (measures) {
        for (const label of renderTranscriptForm(form, measures).issues) reasons.push({ label });
      }
    }
    const gradeWarnings = results?.warnings.map(courseReason) ?? [];
    return { ...row, certificateReasons, gradeWarnings, warnings:[
      ...gradeWarnings, ...optional.filter(([value]) => !toText(value))
        .map(([, label, link]) => ({ label:"ยังไม่มี" + label + " · ลง “-” บนใบ", link }))
    ] };
  });
}

const studentById = id => roster?.find(row => row.id === id);
const hasDrafts = () => draft.size > 0 || schoolDirty;
const printReasons = row => isCertificate() ? [...row.reasons, ...row.certificateReasons] : row.reasons;
const canPrint = row => !row.reasons.length && (!isCertificate() || !row.certificateReasons.length);
const readinessLabel = row => canPrint(row) ? "พิมพ์ได้" : isCertificate() && row.reasons.length
  ? "ยังติด ปพ.1 " + row.reasons.length + " ข้อ" : "ยังติด " + printReasons(row).length + " ข้อ";
const visibleRows = () => (roster ?? []).filter(row => $("filter").value === "all" ||
  ($("filter").value === "ready") === canPrint(row));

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
  return `<ul${short ? ` id="reasons-${e(row.id)}"` : ""}>${(short ? issues.slice(0, 2) : issues).map(({ label, link, hint, key, target:field }) => {
    const target = key ? `<a href="#${e("row-" + row.id + "-" + key)}" data-field-link="${key}" data-student="${e(row.id)}">${e(label)}</a>` :
      field ? `<a href="#${e(field)}" data-focus="${e(field)}">${e(label)}</a>` :
      link ? `<a href="${e(link)}">${e(label)}</a>` : e(label);
    return `<li>${target}${hint ? " · " + e(hint) : ""}</li>`;
  }).join("")}</ul>`;
}

function selectRosterStudent(id) {
  if (!id || id === activeRosterStudent) return;
  activeRosterStudent = id;
  $("roster").querySelector(".is-active-student")?.classList.remove("is-active-student");
  $("roster").querySelector(`[data-roster-student="${CSS.escape(id)}"]`)?.classList.add("is-active-student");
}

function renderRoster() {
  const ready = roster.filter(canPrint).length;
  const certificate = isCertificate();
  const interim = isInterimTab();
  const averageLabel = currentInterimMode() === FIVE_YEAR_MODE ? "เฉลี่ย ป.4–ป.5" : "เฉลี่ย 5 ภาคเรียน";
  const fields = interim ? [] : certificate ? certificateFields : firstFields;
  const tableClass = certificate ? 'class="certificate-table"' : interim ? 'class="five-term-table"' : "";
  const selected = printSelection();
  $("readiness-count").textContent = `พิมพ์ได้ ${ready} จาก ${roster.length} คน`;
  const rows = visibleRows();
  $("bulk-panel").hidden = interim || !roster.length;
  $("roster").innerHTML = !rows.length ? `<p class="empty">${roster.length ? "ไม่มีนักเรียนตามตัวกรองนี้" : "ยังไม่มีนักเรียนในรุ่นที่เลือก"}</p>` :
    `<label class="check-line select-visible"><input type="checkbox" id="select-visible"> เลือกทุกคนที่พิมพ์ได้ในรายการนี้</label>
    <div class="roster-frame"><table role="table" ${tableClass} aria-label="ข้อมูลใบของนักเรียน"><thead role="rowgroup"><tr role="row">
    ${["เลือก", "ชื่อ", certificate ? "สถานะ ปพ.2" : "สถานะ", ...(interim ? [averageLabel] : fields.map(([, label]) => label)), "ดูข้อมูล"].map(text => `<th role="columnheader" scope="col">${e(text)}</th>`).join("")}
    </tr></thead><tbody role="rowgroup">${rows.map(row => {
      const rowId = e(row.id);
      const reasons = printReasons(row);
      const ready = canPrint(row);
      return `<tr role="row" data-roster-student="${rowId}"${row.id === activeRosterStudent ? ' class="is-active-student"' : ""}>
        <td role="cell" class="select-cell"><label class="check-line">
          <input type="checkbox" data-select-print="${rowId}" aria-describedby="state-${rowId}${reasons.length ? " reasons-" + rowId : ""}"
            ${ready && selected.has(row.id) ? "checked" : ""} ${ready ? "" : "disabled"}>
          <span class="sr-only">เลือกพิมพ์ ${e(row.name)}</span></label></td>
        <td role="cell" class="name-cell"><strong>${e(row.name)}</strong><span class="meta">${e(row.student_no)} · ห้อง ${e(row.classroom)}</span></td>
        <td role="cell" class="status-cell"><span id="state-${rowId}" class="state ${ready ? "ready" : "warning"}">
          ${readinessLabel(row)}</span>
          ${reasonList(row, reasons, true)}
          ${reasons.length > 2 ? `<button class="ghost" type="button" data-student-detail="${rowId}">อีก ${reasons.length - 2} ข้อ<span class="sr-only"> · ${e(row.name)}</span></button>` : ""}
          ${!certificate && row.warnings.length ? `<p class="hint">เตือน ${row.warnings.length} รายการ</p>` : ""}</td>
        ${interim ? `<td role="cell" class="average-cell"><span class="average-label" aria-hidden="true">${e(averageLabel)}</span><span>${e(ready ? row.average : "-")}</span></td>` : ""}
        ${fields.map(field => `<td role="cell" class="document-cell${field[0].endsWith("_date") ? " document-date" : ""}
          ${field[0] === "cert_no" ? "certificate-number" : ""}">${documentInput(row, field, false)}</td>`).join("")}
        <td role="cell" class="action-cell"><div class="row-actions">${interim ? `
          <button class="ghost" type="button" data-student-detail="${rowId}">ดูข้อมูล<span class="sr-only"> · ${e(row.name)}</span></button>` : `
          <button class="ghost" type="button" data-preview="${rowId}">ดูตัวอย่าง<span class="sr-only"> · ${e(row.name)}</span></button>
          <button class="ghost" type="button" data-student-detail="${rowId}">รายละเอียด<span class="sr-only"> · ${e(row.name)}</span></button>`}
        </div></td></tr>`;
    }).join("")}</tbody></table></div>`;
  updatePrintSelection();
  updateDirty();
}

function updatePrintSelection() {
  const selected = printSelection();
  const visible = $("select-visible");
  if (visible) {
    const ready = visibleRows().filter(canPrint);
    const count = ready.filter(row => selected.has(row.id)).length;
    visible.checked = ready.length > 0 && count === ready.length;
    visible.indeterminate = count > 0 && count < ready.length;
    visible.disabled = !ready.length;
  }
  const count = roster.filter(row => selected.has(row.id) && canPrint(row)).length;
  $("print-bar").hidden = !count;
  $("selected-count").textContent = "เลือก " + count + " คน";
}

function updateDirty() {
  $("save-controls").hidden = !roster?.length || (isInterimTab() && !draft.size);
  $("save-documents").disabled = !draft.size;
  $("draft-count").textContent = draft.size ? "ยังไม่บันทึก " + draft.size + " คน" : "";
  $("save-school").disabled = !schoolDirty;
  if ($("save-detail")) $("save-detail").disabled = !draft.size;
}

function clearWorkspace(resetTabs) {
  errors = [];
  draft.clear();
  activeRosterStudent = "";
  if (resetTabs) for (const state of Object.values(tabState)) {
    state.bulk.clear();
    state.bulkOpen = false;
    state.bulkStarted = false;
    state.filter = "all";
    state.approved = "";
  }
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

async function load(next, method = "replace") {
  const end = beginSectionLoading([$("load-message"), $("retry"), $("print-app")], { below:$("transcript-nav") });
  try {
    const sameScope = next && scope?.grade === next.grade && scope?.year === next.year;
    clearWorkspace(!sameScope);
    $("retry").hidden = true;
    $("printer").hidden = true;
    loadMessage("กำลังโหลดรุ่น…");
    setBusy(true);
    const form = currentForm();
    if (!catalog || catalogForm !== form) {
      catalog = await loadCatalog(form);
      catalogForm = form;
    }
    scope = next ?? currentScope();
    updateDocumentUrl(method);
    renderFilters();
    const state = tabState[activeDoc];
    $("filter").value = state.filter;
    $("bulk-approved").value = state.approved ?? "";
    $("printer-settings").open = state.printerOpen;
    renderDocumentView();
    if (form.url && !catalog.islamicInstalled) {
      $("forms").hidden = false;
      $("forms").innerHTML = `<p class="warning">${e(transcriptSetupMessage(form))} · ${settingsLink}</p>`;
      loadMessage("");
      return;
    }
    if (!scope.grade || !scope.year) {
      loadMessage("ยังไม่มีรุ่นที่จะจบ กรุณาตรวจชั้นที่เปิดสอนและปีการศึกษา");
      return;
    }
    if (scope.grade === "ม.6") {
      loadMessage("");
      return;
    }
    model = await loadCohort(catalog, scope.grade, scope.year, { withNames:true, form });
    $("forms").innerHTML = model.forms.includes(form) ? `<p class="hint">${e(formLabel(form))}</p>` : "";
    if (!model.forms.includes(form)) {
      const message = !form.url && model.forms.length ? "แบบที่เลือกไว้ยังไม่มีแบบฟอร์ม"
        : "ยังไม่ได้เปิดใช้ " + form.label + " สำหรับหลักสูตรของรุ่นนี้";
      $("forms").innerHTML = `<p class="warning">${e(message)} · ${settingsLink}</p>`;
      if (!model.students.length) loadMessage("ยังไม่มีนักเรียนในรุ่นที่เลือก");
      else loadMessage("");
      return;
    }
    printData = await loadPrintData(scope.grade, scope.year, model, form);
    try {
      model.measure = await loadFonts();
    } catch {
      status("โหลดฟอนต์ใบ " + currentForm().short + " ไม่สำเร็จ · ลองเปิดตัวอย่างหรือพิมพ์อีกครั้ง", false);
    }
    roster = buildRoster();
    renderSchool();
    $("bulk-panel").open = state.bulkOpen;
    if (state.bulkStarted) renderBulk();
    for (const row of roster) if (row.reasons.length) printSelection().delete(row.id);
    renderDocumentView();
    loadMessage("");
  } catch (error) {
    const notInstalled = isPrintSetupMissing(error);
    loadMessage(notInstalled ? writeError(error) : "โหลดข้อมูลสำหรับพิมพ์ ปพ. ไม่สำเร็จ · " + error.message, true);
    $("retry").hidden = notInstalled;
    $("load-message").focus();
  } finally {
    setBusy(false);
    end();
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
  const bulkIssue = items.find(item => item.target === "bulk-cert-first");
  $("bulk-cert-first").toggleAttribute("aria-invalid", Boolean(bulkIssue));
  if (bulkIssue) $("bulk-cert-first").setAttribute("aria-invalid", "true");
  $("error-bulk-cert-first").textContent = bulkIssue?.message ?? "";
  if (focus && items.length) box.focus();
}

function writeError(error) {
  if (isPrintSetupMissing(error)) return isCertificate() ? certificateSetup : transcriptSetupMessage(currentForm());
  if (isCertificateDuplicate(error)) return "เลขที่ ปพ.2 ซ้ำกับนักเรียนคนอื่นที่จบปีเดียวกัน";
  if (error.code === "23505") return "ชุดที่และเลขที่ซ้ำกับนักเรียนคนอื่น กรุณาตรวจเลขทั้งสองช่อง";
  if (error.code === "23514" && /dates_ok/.test(error.message)) return "วันออกต้องตรงกับหรือหลังวันอนุมัติจบ";
  return error.message || "กรุณาลองอีกครั้ง";
}

const isCertificateDuplicate = error => error.code === "23505" &&
  [error.constraint, error.message, error.details].some(value => value?.includes("transcript_documents_cert_uq"));

function validateDocuments(rows) {
  const changed = new Set(rows.map(row => row.student_id));
  const issues = rows.flatMap(row => documentIssues(row).map(issue => ({ ...issue, id:row.student_id })));
  for (const row of rows) {
    if (row.cert_no && !validDocumentNumber(row.cert_no)) {
      issues.push({ id:row.student_id, key:"cert_no", message:"ใช้ตัวเลข 1–20 หลัก" });
    }
  }
  const current = roster.map(student => ({ student, doc:documentRow(student.id, draft.get(student.id)) }));
  const duplicates = (key, groupKey, message) => {
    const groups = new Map();
    for (const { student, doc } of current) {
      const group = groupKey(doc);
      if (!group) continue;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(student);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      for (const row of list.filter(item => changed.has(item.id))) {
        issues.push({ id:row.id, key, message:message + list.find(item => item.id !== row.id).name });
      }
    }
  };
  duplicates("doc_no", row => validDocumentNumber(row.set_no) && validDocumentNumber(row.doc_no)
    ? row.set_no + "|" + row.doc_no : null, "ชุดที่และเลขที่ซ้ำกับ ");
  if (certificateAvailable()) duplicates("cert_no", row => row.approved_date && validDocumentNumber(row.cert_no)
    ? row.approved_date.slice(0, 4) + "|" + row.cert_no : null, "เลขที่ ปพ.2 ซ้ำในปีที่จบเดียวกันกับ ");
  return issues;
}

async function saveDocuments() {
  if (busy || !draft.size) return;
  const rows = [...draft].map(([id, patch]) => documentRow(id, patch));
  const problems = validateDocuments(rows);
  if (problems.length) {
    showErrors(problems, true);
    return;
  }
  showErrors([]);
  setBusy(true, "กำลังบันทึกข้อมูลใบ…");
  try {
    await savePrintDocuments(scope.grade, rows, currentForm());
    for (const row of rows) printData.documents.set(row.student_id, row);
    draft.clear();
    roster = buildRoster();
    for (const row of roster) if (row.reasons.length) printSelection().delete(row.id);
    renderRoster();
    status("บันทึกข้อมูลใบแล้ว " + rows.length + " คน");
  } catch (error) {
    status("บันทึกข้อมูลใบไม่สำเร็จ", false);
    const message = writeError(error);
    const certificate = isCertificateDuplicate(error);
    const match = certificate ? (error.details ?? "").match(/=\([^)]*,\s*(\d{4}),\s*(\d{1,20})\)/u)
      : (error.message ?? "").match(/ชุดที่ (\d+) เลขที่ (\d+)/u) ||
        (error.details ?? "").match(/=\([^,]+, [^,]+, (\d+), (\d+)\)/u);
    const fields = rows.filter(row => certificate
      ? row.cert_no && (!match || (row.cert_no === match[2] && row.approved_date?.startsWith(match[1])))
      : match ? row.set_no === match[1] && row.doc_no === match[2] : error.code === "23505" && row.set_no && row.doc_no);
    const key = certificate ? "cert_no" : "doc_no";
    showErrors(fields.length ? fields.map(row => ({ id:row.student_id, key, message })) : [{ message }], true);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

function schoolValues() {
  return Object.fromEntries(schoolFields().map(([key]) => [key, toText($("school-" + key).value)]));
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
      .map(([key, value]) => [key, value || null])), certificateAvailable());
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
    for (const row of roster) if (row.reasons.length) printSelection().delete(row.id);
    renderDocumentView();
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
  const bulk = bulkSelection();
  tabState[activeDoc].bulkStarted = true;
  $("bulk-roster").innerHTML = roster.map(row => `<label class="check-line">
    <input type="checkbox" data-bulk-student="${e(row.id)}" ${bulk.has(row.id) ? "checked" : ""}>
    <span>${e(row.name)} <span class="meta">${e(row.student_no)} · ห้อง ${e(row.classroom)}</span></span></label>`).join("");
  $("bulk-count").textContent = "เลือก " + bulk.size + " คน";
}

function selectBulk(all) {
  const bulk = bulkSelection();
  bulk.clear();
  if (all) for (const row of roster) bulk.add(row.id);
  renderBulk();
}

async function applyBulk(event) {
  event.preventDefault();
  if (busy || isInterimTab()) return;
  const rows = roster.filter(row => bulkSelection().has(row.id));
  const certificate = isCertificate();
  const fields = {};
  const issues = [];
  const set = certificate ? "" : documentNumber($("bulk-set").value);
  const firstInput = certificate ? "bulk-cert-first" : "bulk-first";
  const first = documentNumber($(firstInput).value);
  const sequence = first ? sequenceDocumentNumbers(first, rows.length) : null;
  if (!rows.length) issues.push({ message:"เลือกนักเรียนที่จะกรอกข้อมูล", target:"bulk-all" });
  if (set && !validDocumentNumber(set)) issues.push({ message:"ชุดที่ต้องเป็นตัวเลข 1–20 หลัก", target:"bulk-set" });
  if (first && !sequence) issues.push({ message:"เลขที่เริ่มหรือเลขสุดท้ายต้องเป็นตัวเลข 1–20 หลัก", target:firstInput });
  if ($("bulk-approved").value) fields.approved_date = $("bulk-approved").value;
  if (!certificate && $("bulk-left").value) fields.left_date = $("bulk-left").value;
  if (set) fields.set_no = set;
  if (!certificate && scope.grade === "ม.3" && $("bulk-school").checked) {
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
    const patch = sequence ? { ...fields, [certificate ? "cert_no" : "doc_no"]:sequence[index] } : fields;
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
  const certificate = isCertificate();
  const interim = isInterimTab();
  $("student-detail").innerHTML = `<p class="${canPrint(row) ? "ready" : "warning"}">${readinessLabel(row)}</p>
    ${reasonList(row, printReasons(row))}
    ${!certificate && row.warnings.length ? `<h3>ข้อมูลที่ควรตรวจ</h3>${reasonList(row, row.warnings)}` : ""}
    <fieldset><legend>ข้อมูลใบของนักเรียน</legend><div class="row2">
      ${(certificate ? certificateFields : interim ? interimFields : DOCUMENT_FIELDS).map(field => `<div class="field">${documentInput(row, field, true)}</div>`).join("")}
    </div><p class="hint">ค่าที่แก้เก็บเป็นฉบับร่าง กดบันทึกข้อมูลใบที่รายชื่อเพื่อบันทึก</p></fieldset>
    <div class="actions">
      ${certificate ? `<button class="ghost no-print" type="button" data-preview="${e(id)}">ดูตัวอย่าง ปพ.2</button>` : ""}
      ${interim ? `<button class="ghost no-print" type="button" data-preview="${e(id)}">ดูตัวอย่าง ${e(currentForm().short)} ${e(currentInterimMode())}</button>` : ""}
      <button class="ghost" type="button" id="save-detail">บันทึกข้อมูลใบทั้งหมดที่แก้</button>
    </div>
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
  const doc = activeDoc;
  target.textContent = "กำลังโหลดประวัติ…";
  try {
    const modes = isCertificate() ? ["ปพ.2"] : isInterimTab() ? [currentInterimMode()] : ["ใบจริง", "ให้นักเรียน"];
    const history = (await loadPrintHistory(id, scope.grade, currentForm())).filter(row => modes.includes(row.mode));
    if (dialogStudent !== id || doc !== activeDoc || !target.isConnected) return;
    target.innerHTML = history.length ? `<ul>${history.map(row => `<li>
      ${e(new Date(row.printed_at).toLocaleString("th-TH", { timeZone:"Asia/Bangkok" }))} ·
      ${e(row.author || "ไม่พบชื่อผู้พิมพ์")} · ${e(row.mode)}${isInterimPrintMode(row.mode) ? "" :
        row.mode === "ปพ.2" ? " · เลขที่ " + e(certificateDigits(row.doc_no))
        : " · ชุดที่ " + e(row.set_no) + " เลขที่ " + e(row.doc_no)}
      </li>`).join("")}</ul>` : '<p class="empty">ยังไม่มีประวัติพิมพ์</p>';
  } catch (error) {
    target.innerHTML = `<p class="error">${e(writeError(error))}</p><button id="retry-history" class="ghost" type="button">ลองโหลดประวัติอีกครั้ง</button>`;
    target.querySelector("button").onclick = () => { void renderHistory(id); };
  }
}

function textMeasurer(family) {
  const canvas = document.createElement("canvas").getContext("2d");
  if (!canvas) throw new Error("วัดขนาดข้อความบนใบไม่สำเร็จ");
  const ptPerPx = 72 / 96;
  const sizes = new Map();
  return (value, size, bold) => {
    const font = `${bold ? 700 : 400} ${size}pt "${family}"`;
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
}

async function loadFont(family, weight, sample) {
  const faces = await document.fonts.load(`${weight} 12pt "${family}"`, sample);
  if (!faces.length || faces.some(face => face.status !== "loaded")) throw new Error("โหลดฟอนต์ไม่สำเร็จ");
}

function loadFonts() {
  if (!assetRequest) {
    const sample = "ระเบียนแสดงผลการเรียน 0123456789";
    assetRequest = Promise.all([400, 700].map(weight => loadFont(FORM_FONT, weight, sample)))
      .then(() => textMeasurer(FORM_FONT)).catch(() => {
      assetRequest = null;
      throw new Error("โหลดฟอนต์ใบ " + currentForm().short + " ไม่สำเร็จ · กรุณาลองอีกครั้ง");
    });
  }
  return assetRequest;
}

async function prepareCertificate(values) {
  const sample = new Set("ก ( ) ๐๑๒๓๔๕๖๗๘๙");
  for (const fields of values) {
    for (const value of Object.values(fields)) for (const char of certificateDigits(value)) sample.add(char);
  }
  try {
    await loadFont(CERTIFICATE_FONT, 700, [...sample].join(""));
    certificateMeasure ??= textMeasurer(CERTIFICATE_FONT);
    return certificateMeasure;
  } catch {
    throw new Error("โหลดฟอนต์ Charm สำหรับ ปพ.2 ไม่สำเร็จ · กรุณาลองโหลดหน้าอีกครั้ง");
  }
}

const imageRequests = new Map();

async function prepareAssets() {
  const schoolLogo = currentForm().url && scope.grade === "ม.3";
  const url = schoolLogo ? SCHOOL_LOGO_URL : GARUDA_URL;
  if (!imageRequests.has(url)) {
    const image = new Image();
    image.src = url;
    imageRequests.set(url, image.decode().catch(() => {
      imageRequests.delete(url);
      throw new Error("โหลด" + (schoolLogo ? "ตราโรงเรียน" : "รูปครุฑ") + "ไม่สำเร็จ · กรุณาลองอีกครั้ง");
    }));
  }
  const [measure] = await Promise.all([loadFonts(), imageRequests.get(url)]);
  return measure;
}

function preparedForm({ grade, periods, document:doc, profile, school, signers, assessments, criteria, onet, mode, watermark, form }) {
  const courses = periods.flatMap(row => row.courses);
  const forType = type => courses.filter(row => row.course_type === type);
  const passed = row => row.course_type === "กิจกรรม" ? row.grade === "ผ" : Number(row.grade) >= 1;
  const allPassed = type => forType(type).length > 0 && forType(type).every(passed);
  const units = (type, predicate = () => true) => forType(type).filter(predicate).reduce((sum, row) => sum + Number(row.hours), 0) / 40;
  const primary = grade === "ป.6";
  return { form, grade, periods, document:doc, profile, school, signers, assessments, onet, mode, watermark,
    criteria:form.url && !criteria?.criteria_text?.trim() ? [] : printCriteria(criteria, primary),
    averages:transcriptAverages(courses, primary, onet, criteria?.onet_percent, form),
    baseCredits:units("พื้นฐาน"), extraCredits:units("เพิ่มเติม"), passedBaseCredits:units("พื้นฐาน", passed),
    passedExtraCredits:units("เพิ่มเติม", passed), basePassed:allPassed("พื้นฐาน"), extraPassed:allPassed("เพิ่มเติม"),
    activitiesPassed:allPassed("กิจกรรม") };
}

function studentForm(row, mode, preview = false) {
  const interim = isInterimPrintMode(mode);
  const periods = interim ? row.periods : model.years.map(period => ({ ...period, courses:(model.coursesByYear.get(period.year) ?? [])
    .map(course => ({ ...course, grade:getCohortCell(model, row.id, course).grade })) }));
  const onet = new Map(interim ? [] : currentForm().examSubjects.map(subject => [subject, model.onetByCell.get(cellKey(row.id, subject))]));
  return preparedForm({
    grade:scope.grade, periods, document:effectiveDocument(row, preview), profile:row.profile,
    school:printData.school, signers:printData.signers, assessments:row.assessments, criteria:model.criteria,
    onet, mode, form:currentForm(), watermark:preview ? row.reasons.length || hasDrafts() ? "ยังพิมพ์ไม่ได้" : "ตัวอย่าง" : ""
  });
}

function islamicDemoPeriods(mode, primary, periods) {
  const form = currentForm();
  const hoursByArea = primary ? [80, 40, 40, 40, 40, 40, 40, 40] : [60, 20, 20, 40, 20, 20, 40, 40];
  const demo = periods.map(period => {
    const courses = (primary ? [null] : ["1", "2"]).flatMap(term => {
      const fields = { term, grade_level:period.grade };
      const rows = form.areas.map((name, i) => ({
        ...fields, id:"base-" + term + "-" + i, seq:i + 1, code:"อ" + (primary ? "1" : "2") + period.grade.at(-1) + "1" + String(i + 1).padStart(2, "0"),
        name, course_type:"พื้นฐาน", learning_area:name, hours:hoursByArea[i], grade:"3.5"
      }));
      return [...rows,
        { ...fields, id:"extra-" + term, seq:9, code:"อ" + (primary ? "1" : "2") + period.grade.at(-1) + "209",
          name:"อัลกุรอาน", learning_area:form.areas[0], course_type:"เพิ่มเติม", hours:primary ? 40 : 20, grade:"3" },
        { ...fields, id:"activity-" + term, seq:10, name:"ศาสนา", course_type:"กิจกรรม", hours:primary ? 40 : 20, grade:"ผ" }];
    });
    return { ...period, courses };
  });
  return isInterimPrintMode(mode) ? interimPeriods(mode, demo, new Map(demo.map(p => [p.year, p.courses]))) : demo;
}

function testForm(mode) {
  const primary = scope.grade === "ป.6";
  const interim = isInterimPrintMode(mode);
  const periods = courseYears(scope.grade, "2570").map(({ grade, year }) => ({
    grade, year, courses:(primary ? [null] : ["1", "2"]).flatMap((term, i) => [
      { id:"demo-base-" + i, grade_level:grade, term, seq:1, code:"ท0000" + i, name:"วิชาทดสอบพื้นฐาน",
        course_type:"พื้นฐาน", learning_area:"ภาษาไทย", hours:primary ? 120 : 40, grade:"3.5" },
      { id:"demo-extra-" + i, grade_level:grade, term, seq:2, code:"ค0000" + i, name:"วิชาทดสอบเพิ่มเติม",
        course_type:"เพิ่มเติม", learning_area:"คณิตศาสตร์", hours:40, grade:"3" },
      { id:"demo-act-" + i, grade_level:grade, term, seq:3, name:"กิจกรรมทดสอบ", course_type:"กิจกรรม", hours:40, grade:"ผ" }
    ])
  }));
  const form = currentForm();
  const demoPeriods = form.url ? islamicDemoPeriods(mode, primary, periods) : interim ? interimPeriods(mode, periods, new Map(periods.map((period, yearIndex) => [
    period.year, period.courses.flatMap(course => {
      const counts = mode === FIVE_YEAR_MODE ? [9 + yearIndex % 2, 3 + yearIndex % 3, 3 + yearIndex % 2] : [9, 2, 3];
      const count = counts[course.seq - 1];
      return Array.from({ length:count }, (_, index) => ({
        ...course, id:course.id + "-" + index, seq:index + 1, name:course.name + " " + (index + 1),
        code:course.code ? "ท" + String(course.seq * 1000 + Number(course.term) * 100 + index + 1).padStart(5, "0") : null
      }));
    })
  ]))) : periods;
  return preparedForm({
    grade:scope.grade, periods:demoPeriods, form, mode, watermark:"ใบทดสอบ",
    document:{ set_no:"00001", doc_no:"000007", entry_date:"2022-05-19", prev_school:"โรงเรียนสมมติ",
      prev_school_province:"จังหวัดสมมติ", prev_school_grade:"ประถมศึกษาปีที่ 6",
      approved_date:"2027-03-31", left_date:"2027-03-31", left_reason:documentDefaults(null, scope.grade, form).left_reason },
    profile:{ given_name:"เด็กหญิงทดสอบ", last_name:"ข้อมูลสมมติ", student_no:"00001", citizen_id:"0-0000-00000-00-0",
      birth_date:"2014-01-07", gender:"หญิง", nationality:"ไทย", religion:"-", father:"นายตัวอย่าง สมมติ", mother:"นางตัวอย่าง สมมติ" },
    school:{ name:"โรงเรียนทดสอบ", affiliation:"สังกัดสมมติ", subdistrict:"ตำบลทดสอบ", district:"อำเภอทดสอบ",
      province:"จังหวัดทดสอบ", area_office:"เขตพื้นที่ทดสอบ" },
    signers:{ registrar_name:"นายลงนาม สมมติ", registrar_position:"นายทะเบียน", director_name:"นางลงนาม สมมติ",
      director_position:"ผู้อำนวยการโรงเรียน" },
    assessments:{ literacy:3, trait:3 }, criteria:form.url ? model?.criteria : { base_hours_total:primary ? 5040 : 2640,
      extra_hours_total:primary ? null : 440, onet_percent:0 }, onet:new Map()
  });
}

function studentCertificate(row, preview = false) {
  return certificateValues({
    student:row, birthDate:row.profile.birth_date, document:effectiveDocument(row, preview),
    school:printData.school, signers:printData.signers
  });
}

function testCertificate() {
  return certificateValues({
    student:{ prefix:"เด็กหญิง", first_name:"ตัวอย่าง", last_name:"ทดสอบ" }, birthDate:"2012-02-21",
    document:{ cert_no:"12", approved_date:"2027-03-31" },
    school:{ name:"โรงเรียนตัวอย่างทดสอบ", province:"จังหวัดสมมติ", certificate_affiliation:"สำนักงานการศึกษาเอกชนจังหวัดสมมติ" },
    signers:{ registrar_name:"นางตัวอย่าง ทะเบียน", director_name:"นายตัวอย่าง ผู้อำนวยการ", director_position:"ผู้อำนวยการโรงเรียน" }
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
  const certificate = isCertificate();
  $("preview-title").textContent = certificate ? "ดูตัวอย่าง ปพ.2" : "ดูตัวอย่าง " + currentForm().short + (isInterimTab() ? " " + currentInterimMode() : "");
  $("preview-sheets").replaceChildren();
  $("preview-status").textContent = "กำลังเตรียมตัวอย่างของ " + row.name + "…";
  $("preview-dialog").showModal();
  try {
    let rendered, watermark;
    if (certificate) {
      const values = studentCertificate(row, true);
      const measure = await prepareCertificate([values]);
      if (!$("preview-dialog").open) return;
      watermark = canPrint(row) && !hasDrafts() ? "ตัวอย่าง" : "ยังพิมพ์ไม่ได้";
      const pages = ["front", "back"].map(side => renderCertificateForm(values, side, measure, { guides:true, watermark }));
      rendered = { html:pages.map(page => page.html).join(""), issues:pages.flatMap(page => page.issues) };
      if (rendered.issues.length) watermark = "ยังพิมพ์ไม่ได้";
    } else {
      const measure = await prepareAssets();
      if (!$("preview-dialog").open) return;
      const data = studentForm(row, isInterimTab() ? currentInterimMode() : "ให้นักเรียน", true);
      rendered = renderTranscriptForm(data, measure);
      if (rendered.issues.length && data.watermark !== "ยังพิมพ์ไม่ได้") {
        data.watermark = "ยังพิมพ์ไม่ได้";
        rendered = renderTranscriptForm(data, measure);
      }
      watermark = data.watermark;
    }
    $("preview-status").textContent = rendered.issues.length ? row.name + " · " + rendered.issues.join(" · ") :
      row.name + (watermark === "ยังพิมพ์ไม่ได้" ? " · ยังพิมพ์ไม่ได้" : " · ตัวอย่างบนจอ");
    $("preview-sheets").innerHTML = rendered.html;
    for (const sheet of [...$("preview-sheets").children]) {
      const frame = document.createElement("div");
      frame.className = certificate ? "preview-frame certificate-frame" : "preview-frame";
      sheet.replaceWith(frame);
      frame.append(sheet);
    }
    if (certificate && watermark === "ยังพิมพ์ไม่ได้") {
      for (const mark of $("preview-sheets").querySelectorAll(".certificate-watermark")) {
        mark.textContent = "ยังพิมพ์ไม่ได้ · " + CERTIFICATE_SIDES[mark.parentElement.dataset.certificateSide];
      }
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
  offsetByDoc[activeDoc] = { x, y };
  try {
    localStorage.setItem(offsetKeys[activeDoc], JSON.stringify({ x, y }));
  } catch {
    status("จำตำแหน่งในเครื่องไม่ได้ · ตำแหน่งที่ตั้งใช้ได้จนกว่าจะปิดหน้านี้", false);
  }
}

function renderOffsets() {
  let saved = offsetByDoc[activeDoc];
  try {
    saved ??= JSON.parse(localStorage.getItem(offsetKeys[activeDoc]) || "{}");
  } catch { /* ใช้ค่า 0 เมื่อเครื่องนี้อ่านค่าที่เก็บไว้ไม่ได้ */ }
  $("offset-x").value = saved?.x ?? 0;
  $("offset-y").value = saved?.y ?? 0;
  const { x, y } = offsets();
  $("offset-x").value = x;
  $("offset-y").value = y;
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

async function checkLatestDocuments(rows, certificate = false) {
  const current = await loadPrintDocuments(scope.grade, rows.map(row => row.id), certificate, currentForm());
  const fields = certificate ? [...DOCUMENT_FIELDS, certificateFields[0]] : isInterimTab() ? interimFields : DOCUMENT_FIELDS;
  const changed = rows.filter(row => {
    const latest = documentRow(row.id, null, current);
    const prepared = storedDocument(row);
    return fields.some(([key]) => latest[key] !== prepared[key]);
  });
  if (changed.length) throw new Error(changed.map(row => row.name).join(", ") +
    " · ข้อมูลใบเปลี่ยนระหว่างเตรียมพิมพ์ กรุณาโหลดหน้าอีกครั้ง");
}

async function printSelected(mode) {
  const interim = isInterimPrintMode(mode);
  const selected = printSelection();
  if (busy || currentSection().kind !== (interim ? "interim" : "final") || $("workspace").hidden ||
    !selected.size || $("print-job").hasAttribute("data-authorized")) return;
  if (hasDrafts()) {
    status("มีข้อมูลที่ยังไม่บันทึก · บันทึกก่อนพิมพ์", false);
    return;
  }
  const rows = roster.filter(row => selected.has(row.id));
  if (!rows.length) return;
  const blocked = rows.filter(row => row.reasons.length);
  if (blocked.length) {
    status(blocked.map(row => row.name + " · " + row.reasons[0].label).join(" · "), false);
    return;
  }
  const label = interim ? "พิมพ์ " + mode : mode === "ใบจริง" ? "พิมพ์ลงใบจริง" : "พิมพ์ให้นักเรียน";
  const ids = rows.map(row => row.id);
  setBusy(true, "กำลังเตรียมใบ " + currentForm().short + (interim ? " " + mode : "") + "…");
  try {
    const [measure, printKeys] = await Promise.all([
      prepareAssets(), mode === "ใบจริง" ? loadOfficialPrintKeys(scope.grade, ids, mode, currentForm()) : new Set()
    ]);
    const repeated = printKeys.size ? rows.filter(row => printKeys.has(printKey(row.id, storedDocument(row)))) : [];
    const sheets = rows.map(row => ({ row, ...renderTranscriptForm(studentForm(row, mode), measure) }));
    const issues = sheets.filter(sheet => sheet.issues.length).map(sheet => sheet.row.name + " · " + sheet.issues.join(" · "));
    if (issues.length) throw new Error(issues.join("\n"));
    const ok = await window.crsAskConfirm({
      title:label, message:[
        label + " " + rows.length + " คน · " + rows.length * 2 + " หน้า",
        interim ? "มีผล 0/ร/มส/มผ " + rows.filter(row => row.gradeWarnings.length).length + " คน" : numberRange(rows),
        repeated.length ? "พิมพ์ซ้ำด้วยเลขเดิม " + repeated.length + " คน · " + repeated.map(row => row.name).join(", ") : "",
        interim ? interimPaper : paperSettings
      ].filter(Boolean).join("\n"), okLabel:label, danger:false, enterConfirms:false
    });
    if (!ok) {
      status("");
      return;
    }
    status("กำลังลงทะเบียนพิมพ์…");
    clearTimeout(toastTimer);
    // ตรวจข้อมูลใบอีกครั้งหลังยืนยัน เผื่อเปิดหลายแท็บพร้อมกัน
    await checkLatestDocuments(rows);
    await logTranscriptPrint(scope.grade, mode, ids, currentForm());
    openPrintJob(sheets.map(sheet => sheet.html).join(""));
    status("ลงทะเบียนพิมพ์แล้ว " + rows.length + " คน");
  } catch (error) {
    status("เปิดงานพิมพ์ไม่สำเร็จ · " + writeError(error), false);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

async function printCertificate() {
  if (busy || !isCertificate() || !certificateAvailable() || $("print-job").hasAttribute("data-authorized")) return;
  if (hasDrafts()) {
    status("มีข้อมูลที่ยังไม่บันทึก · บันทึกก่อนพิมพ์", false);
    return;
  }
  const rows = roster.filter(row => printSelection().has(row.id) && canPrint(row));
  if (!rows.length) return;
  const side = $("certificate-side").value;
  const hasFront = side === "front" || side === "duplex";
  const ids = rows.map(row => row.id);
  const people = rows.map(row => ({ row, values:studentCertificate(row), pages:{} }));
  setBusy(true, "กำลังเตรียมใบ ปพ.2…");
  try {
    const [measure, keys] = await Promise.all([
      prepareCertificate(people.map(person => person.values)),
      hasFront ? loadOfficialPrintKeys(scope.grade, ids, "ปพ.2") : new Set()
    ]);
    const issues = [];
    for (const person of people) {
      for (const face of ["front", "back"]) {
        person.pages[face] = renderCertificateForm(person.values, face, measure);
      }
      const messages = new Set(Object.values(person.pages).flatMap(page => page.issues));
      if (messages.size) issues.push(person.row.name + " · " + [...messages].join(" · "));
    }
    if (issues.length) throw new Error(issues.join("\n"));
    const pages = certificatePages(people, side);
    const numbers = people.map(person => person.values.cert_no).sort((a, b) => a.localeCompare(b, "en", { numeric:true }));
    const range = certificateDigits(numbers[0] + (numbers.length > 1 ? "–" + numbers.at(-1) : ""));
    const repeated = people.filter(({ row, values }) => keys.has(printKey(row.id, { set_no:null, doc_no:values.cert_no })));
    const ok = await window.crsAskConfirm({
      title:"พิมพ์ ปพ.2", okLabel:"พิมพ์ ปพ.2", danger:false, enterConfirms:false,
      message:[
        `พิมพ์ ${people.length} คน · ${pages.length} หน้า · ${CERTIFICATE_SIDES[side]}`,
        "เลขที่ ปพ.2 " + range,
        repeated.length ? "พิมพ์ซ้ำด้วยเลขเดิม " + repeated.length + " คน · " + repeated.map(({ row }) => row.name).join(", ") : "",
        certificatePaper, side !== "front" ? "ตรวจชื่อด้านหลังให้ตรงกับด้านหน้าทุกใบ" : ""
      ].filter(Boolean).join("\n")
    });
    if (!ok) {
      status("");
      return;
    }
    status(hasFront ? "กำลังลงทะเบียนพิมพ์…" : "กำลังตรวจข้อมูลก่อนพิมพ์…");
    clearTimeout(toastTimer);
    await checkLatestDocuments(rows, true);
    if (hasFront) await logTranscriptPrint(scope.grade, "ปพ.2", ids);
    openPrintJob(pages.map(([person, face]) => person.pages[face].html).join(""));
    status((hasFront ? "ลงทะเบียนพิมพ์แล้ว " : "เปิดงานพิมพ์ด้านหลังแล้ว ") + people.length + " คน");
  } catch (error) {
    status("เปิดงานพิมพ์ไม่สำเร็จ · " + writeError(error), false);
  } finally {
    setBusy(false);
    updateDirty();
  }
}

async function printTest() {
  if (busy || $("print-job").hasAttribute("data-authorized")) return;
  const mode = isInterimTab() ? currentInterimMode() : $("test-mode").value;
  setBusy(true, "กำลังเตรียมใบทดสอบ…");
  try {
    const certificate = isCertificate();
    let html, issues;
    if (certificate) {
      const values = testCertificate();
      const measure = await prepareCertificate([values]);
      const pages = ["front", "back"].map(face => renderCertificateForm(values, face, measure, { guides:true }));
      html = pages.map(page => page.html).join("");
      issues = pages.flatMap(page => page.issues);
    } else {
      const measure = await prepareAssets();
      ({ html, issues } = renderTranscriptForm(testForm(mode), measure));
    }
    if (issues.length) throw new Error(issues.join(" · "));
    const ok = await window.crsAskConfirm({
      title:"พิมพ์ใบทดสอบตำแหน่ง", message:certificate
        ? "ใบทดสอบ ปพ.2 · ข้อมูลสมมติ · ด้านหน้าและด้านหลัง 2 หน้า\n" + certificatePaper
        : isInterimPrintMode(mode) ? "ใบทดสอบ " + currentForm().short + " " + mode + " · ข้อมูลสมมติ · 2 หน้า\n" + interimPaper
        : `ใบทดสอบ ${mode === "ใบจริง" ? "ไม่มีหัว" : "มีหัว"} · 2 หน้า\n${paperSettings}`,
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
  const targetDoc = key === "cert_no" ? "pp2" : isInterimTab() && interimFields.some(([field]) => field === key) ? activeDoc
    : key === "approved_date" && isCertificate() ? activeDoc
    : Object.values(transcriptSections).find(section => section.kind === "final" && section.form === currentForm()).doc;
  if (targetDoc !== activeDoc) void changeDocument(targetDoc);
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
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || link.target === "_blank") return;
  if (!hasDrafts() && !busy) return;
  event.preventDefault();
  if (busy) return;
  const dialog = link.closest("dialog");
  if (dialog) dialog.close();
  setBusy(true);
  void window.crsAskConfirm({
    title:"ออกจากหน้า" + TRANSCRIPT_TITLE, message:"ข้อมูลใบหรือข้อมูลโรงเรียนที่ยังไม่ได้บันทึกจะหาย",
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
  const row = event.target.closest("[data-roster-student]");
  if (row && !event.target.closest(".select-cell")) selectRosterStudent(row.dataset.rosterStudent);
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
      const fieldTab = target.closest("[data-transcript-school], [data-pp2]");
      if (fieldTab?.hidden) changeDocument(fieldTab.hasAttribute("data-transcript-school") ? "pp1" : "pp2");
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
    schoolDirty = schoolFields().some(([key]) => values[key] !== toText(printData.school[key]));
    if (errors.length) showErrors(errors.filter(error => error.target !== input.id));
    updateDirty();
  } else if (input.id === "bulk-cert-first" && errors.length) {
    showErrors(errors.filter(error => error.target !== input.id));
  }
});

document.addEventListener("change", event => {
  const input = event.target;
  if (busy) return;
  const selected = printSelection();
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
    const bulk = bulkSelection();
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
$("transcript-nav").addEventListener("click", event => {
  const link = event.target.closest("a");
  if (!link || !ordinaryNavClick(event, link) || link.dataset.transcriptSection === "courses") return;
  event.preventDefault();
  void changeDocument(link.dataset.transcriptSection);
});
window.addEventListener("popstate", event => {
  const url = new URL(location.href);
  const next = { grade:url.searchParams.get("grade") ?? scope?.grade, year:url.searchParams.get("year") ?? scope?.year };
  void changeDocument(printSection(url), { scope:next, position:event.state?.transcriptPosition ?? 0 });
});
$("filter").onchange = renderRoster;
$("school-form").onsubmit = saveSchool;
$("bulk-form").onsubmit = applyBulk;
$("bulk-all").onclick = () => selectBulk(true);
$("bulk-none").onclick = () => selectBulk(false);
$("bulk-panel").addEventListener("toggle", () => {
  if (!isInterimTab() && $("bulk-panel").open && !$("bulk-roster").hasChildNodes()) {
    for (const row of roster) if (printSelection().has(row.id) && canPrint(row)) bulkSelection().add(row.id);
    renderBulk();
  }
});
$("save-documents").onclick = saveDocuments;
$("print-official").onclick = () => printSelected("ใบจริง");
$("print-student").onclick = () => printSelected("ให้นักเรียน");
$("print-five-terms").onclick = () => printSelected(currentInterimMode());
$("print-certificate").onclick = printCertificate;
$("print-test").onclick = printTest;
$("certificate-side").innerHTML = Object.entries(CERTIFICATE_SIDES).map(([key, label]) => option(key, label)).join("");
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
  const field = event.target;
  if (field.matches("#student-detail input[data-field]")) selectRosterStudent(field.dataset.student);
  const row = field.closest("[data-roster-student]");
  if (row && !field.closest(".select-cell")) selectRosterStudent(row.dataset.rosterStudent);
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
    renderOffsets();
    $("print-app").hidden = false;
    $("transcript-nav").hidden = false;
    $("retry").onclick = () => load(scope);
    await load();
  } catch (error) {
    const notInstalled = isPrintSetupMissing(error);
    loadMessage(notInstalled ? writeError(error) : "เปิดหน้าพิมพ์ ปพ. ไม่สำเร็จ · " + error.message, true);
    $("retry").onclick = start;
    $("retry").hidden = notInstalled;
  }
}

void start();
