// ตรรกะ ปพ.1 ใช้ข้อมูลที่ผู้เรียกส่งมาเท่านั้น
import { MS_MAKEUP_GRADE_CAP, percentToGrade } from "./grades.js?v=20261127-1";
import { traitLevel } from "./report-card.js?v=20261229-1";

const AREA_BY_CODE = {
  ท:"ภาษาไทย", ค:"คณิตศาสตร์", ว:"วิทยาศาสตร์และเทคโนโลยี", ส:"สังคมศึกษา ศาสนา และวัฒนธรรม",
  พ:"สุขศึกษาและพลศึกษา", ศ:"ศิลปะ", ง:"การงานอาชีพ", อ:"ภาษาต่างประเทศ", ต:"ภาษาต่างประเทศ"
};
export const LEARNING_AREAS = [...new Set(Object.values(AREA_BY_CODE))];
const GENERAL_KINDS = ["ฐานสมรรถนะ", "สพฐ."];
export const ONET_SUBJECTS = ["ภาษาไทย", "คณิตศาสตร์", "วิทยาศาสตร์", "ภาษาอังกฤษ", "สังคมศึกษา"];
const ISLAMIC_AREA_BY_CODE = {
  อก:"อัลกุรอานและอัตตัฟซีร", อห:"อัลหะดีษ", อค:"อัลอัคลาก", อฟ:"อัลฟิกฮ์",
  ออ:"อัลอะกีดะฮ์", อต:"อัตตารีค", อร:"ภาษาอาหรับ", อม:"ภาษามลายู"
};
const ISLAMIC_AREAS = Object.values(ISLAMIC_AREA_BY_CODE);
const islamicGradeName = primary => "อิสลามศึกษา" + (primary ? "ตอนต้น" : "ตอนกลาง");
export const TRANSCRIPT_FORMS = Object.freeze([
  { code:"2551", label:"ปพ.1 แบบหลักสูตร 51", field:"transcript_2551", ready:true,
    short:"ปพ.1", kinds:GENERAL_KINDS, curriculumScope:"สามัญ", areas:LEARNING_AREAS,
    exam:"O-NET", examSubjects:ONET_SUBJECTS, certificate:true,
    exitReason:primary => primary ? "จบการศึกษาระดับประถมศึกษา" : "จบการศึกษาภาคบังคับ" },
  { code:"ฐานสมรรถนะ", label:"ปพ.1 แบบฐานสมรรถนะ", field:"transcript_competency", ready:false, kinds:GENERAL_KINDS },
  { code:"อิสลามศึกษา", label:"ปอ.1 อิสลามศึกษา", field:"transcript_islamic", ready:true,
    short:"ปอ.1", url:"islamic", kinds:["อิสลามศึกษา"], curriculumScope:"อิสลามศึกษา", areas:ISLAMIC_AREAS,
    exam:"I-NET", examSubjects:[0, 1, 4, 3, 5, 2, 7, 6].map(i => ISLAMIC_AREAS[i]), certificate:false,
    examPrintLabels:Object.freeze({ [ISLAMIC_AREAS[0]]:"อัลกุรอาน-อัตตัฟซีร" }),
    exitReason:primary => "จบการศึกษาระดับ" + islamicGradeName(primary), gradeName:islamicGradeName,
    secondaryAreas:["อัลกุรอาน", "วจนศาสดา", "จริยธรรม", "ศาสนบัญญัติ", "เอกภาพ", "ศาสนประวัติ", "ภาษาอาหรับ", "ภาษามลายู"] }
].map(Object.freeze));
export const [GENERAL_TRANSCRIPT, , ISLAMIC_TRANSCRIPT] = TRANSCRIPT_FORMS;
export const FORM_2551 = GENERAL_TRANSCRIPT.code;
export const transcriptFormFromUrl = params => params.get("form") === ISLAMIC_TRANSCRIPT.url ? ISLAMIC_TRANSCRIPT : GENERAL_TRANSCRIPT;
export const transcriptSetupMessage = form => `ยังไม่ได้ติดตั้งข้อมูลสำหรับพิมพ์ ${form.short} กรุณาแจ้งผู้ดูแลระบบ`;
export const isIslamicColumnMissing = error => ["42703", "PGRST204"].includes(error?.code);
export const IS_AREA = "การศึกษาค้นคว้าด้วยตนเอง (IS)";
export const ADDITIONAL_AREA = "รายวิชาเพิ่มเติม";

export const FIVE_TERM_MODE = "5 ภาคเรียน";
export const FIVE_YEAR_MODE = "5 ปี";
const interimModesByGrade = new Map([["ป.6", FIVE_YEAR_MODE], ["ม.3", FIVE_TERM_MODE]]);
export const interimPrintMode = grade => interimModesByGrade.get(grade);
export const isInterimPrintMode = mode => mode === FIVE_TERM_MODE || mode === FIVE_YEAR_MODE;
export const formLabel = form => form.label + (form.ready ? "" : " (ยังไม่มีแบบฟอร์ม)");

export function enabledTranscriptForms(curricula) {
  return TRANSCRIPT_FORMS.filter(form => curricula.some(row => row?.[form.field] === true && (!row.kind || form.kinds.includes(row.kind))));
}

export function newCurriculumTranscriptFlags(kind, latest, islamicInstalled = true) {
  if (kind === ISLAMIC_TRANSCRIPT.code && islamicInstalled) return { [ISLAMIC_TRANSCRIPT.field]:true };
  if (kind === "สพฐ.") return { [TRANSCRIPT_FORMS[0].field]:true };
  if (kind === "ฐานสมรรถนะ") {
    return Object.fromEntries(TRANSCRIPT_FORMS.filter(form => form.kinds.includes(kind)).map(({ field }) => [field, latest?.[field] === true]));
  }
  return {};
}

export const EXIT_LEVELS = {
  "ป.6": { level:"ประถม", first:1, prefix:"ป." },
  "ม.3": { level:"ม.ต้น", first:1, prefix:"ม." },
  "ม.6": { level:"ม.ปลาย", first:4, prefix:"ม." }
};

export const SCHOOL_GRADES = [
  "ป.1", "ป.2", "ป.3", "ป.4", "ป.5", "ป.6",
  "ม.1", "ม.2", "ม.3", "ม.4", "ม.5", "ม.6"
];

export function cohortGrades(highestGrade, actualGrades) {
  const highest = SCHOOL_GRADES.indexOf(highestGrade);
  return Object.keys(EXIT_LEVELS).filter(grade =>
    actualGrades.has(grade) && (highestGrade == null || highest >= SCHOOL_GRADES.indexOf(grade)));
}

export function courseYears(grade, year) {
  const stage = EXIT_LEVELS[grade];
  if (!stage || !/^[0-9]{4}$/.test(year)) return [];
  const last = Number(grade.at(-1));
  return Array.from({ length:last - stage.first + 1 }, (_, offset) => {
    const classNo = stage.first + offset;
    return { grade:stage.prefix + classNo, year:String(Number(year) - (last - classNo)) };
  });
}

const thaiDigits = value => String(value ?? "").replace(/[๐-๙]/g, digit => String(digit.charCodeAt(0) - 0x0e50));
const grades = new Set(["0", "1", "1.5", "2", "2.5", "3", "3.5", "4", "ร", "มส"]);
const activityGrades = new Set(["ผ", "มผ"]);
export function normalizeGrade(value) {
  const text = thaiDigits(value).trim().replace(/^(ร|มส|ผ|มผ)\.$/, "$1");
  return /^[0-4]\.0+$/.test(text) ? text[0] : text;
}

export function validGrade(grade, course) {
  return grade === "" || (course.course_type === "กิจกรรม" ? activityGrades : grades).has(grade);
}

export const displayGrade = grade => grade === "ร" || grade === "มส" ? grade + "." : grade;
const passingGrade = grade => grade === "ผ" || (grades.has(grade) && Number(grade) > 0);
export const cellKey = (studentId, courseId) => studentId + "|" + courseId;

export function resultsBySubject(entries) {
  const byId = new Map();
  for (const entry of entries || []) {
    if (entry.subject.subject_type === "บูรณาการ") {
      for (const member of entry.memberResults || []) {
        // มส. ใช้เวลาเรียนรวมของวิชาบูรณาการ ส่วน ร. ใช้ผลของวิชาย่อยตามเดิม
        let result = member.result;
        if (entry.result?.type === "มส.") {
          result = entry.result;
        } else if (entry.result?.msCapped && result?.type === "grade") {
          result = { ...result, grade:Math.min(result.grade, MS_MAKEUP_GRADE_CAP), msCapped:true };
        }
        byId.set(member.subject.id, result === member.result ? member : { ...member, result });
      }
    } else {
      byId.set(entry.subject.id, entry);
    }
  }
  return byId;
}

export function linkedResult(sources, results) {
  if (!sources.length) return { grade:null, reason:"ลงเกรดเอง" };
  const parts = sources.map(source => {
    const entry = results?.get(source.subject_id);
    const result = entry?.result;
    if (!entry) return { reason:"ไม่ได้ลงทะเบียน" };
    const special = normalizeGrade(result?.type);
    if (special === "ร" || special === "มส") return { special };
    if (result?.type !== "grade" || entry.scoring?.complete !== true || result.grade == null) {
      return { reason:"คะแนนไม่ครบ" };
    }
    return { grade:normalizeGrade(result.grade), percent:result.percentScore, hours:Number(source.hours), msCapped:result.msCapped };
  });
  const special = ["มส", "ร"].find(grade => parts.some(part => part.special === grade));
  if (special) return { grade:null, resultGrade:special, reason:"ผลระบบ " + displayGrade(special) };
  const missing = parts.find(part => part.reason);
  if (missing) return { grade:null, reason:missing.reason };
  if (parts.length === 1) return { grade:parts[0].grade };
  if (parts.some(part => part.percent == null || !Number.isFinite(Number(part.percent)) || !(part.hours > 0))) {
    return { grade:null, reason:"คะแนนร้อยละหรือชั่วโมงที่ผูกไม่ครบ" };
  }
  const percent = parts.reduce((sum, part) => sum + Number(part.percent) * part.hours, 0) /
    parts.reduce((sum, part) => sum + part.hours, 0);
  if (parts.some(part => part.grade === "0")) return { grade:"0", percent };
  const grade = percentToGrade(percent);
  return { grade:String(parts.some(part => part.msCapped) ? Math.min(grade, MS_MAKEUP_GRADE_CAP) : grade), percent };
}

export function suggestedActivityGrade(results) {
  if (!results?.length || results.some(value => typeof value !== "boolean")) return null;
  // ถ้าผลที่เข้าเงื่อนไขต่างกัน ให้ฝ่ายวิชาการตรวจเอง
  return results.every(value => value === results[0]) ? (results[0] ? "ผ" : "มผ") : null;
}

export function resolveGrade(system, manual, placementGrade, course) {
  const stored = manual?.grade ?? null;
  if (placementGrade && placementGrade !== course.grade_level) {
    return { mode:"blocked", grade:null, ready:false, reason:"ปีนี้เรียนชั้น " + placementGrade };
  }
  if (system?.grade != null && stored != null && stored !== system.grade) {
    return { mode:"conflict", grade:null, ready:false, system:system.grade, manual:stored, reason:"เกรดระบบต่างจากที่ลงเอง" };
  }
  if (system?.grade != null) {
    return { mode:"system", grade:system.grade, ready:passingGrade(system.grade) };
  }
  return { mode:"manual", grade:stored, ready:passingGrade(stored), reason:system?.reason };
}

export function gradeSaveRows(drafts, gradesByCell, sourceNote) {
  return [...drafts].flatMap(([key, draft]) => {
    const grade = normalizeGrade(draft.grade);
    const previous = gradesByCell.get(key);
    if (grade === (previous?.grade ?? "")) return [];
    return [{
      course_id:draft.course_id, student_id:draft.student_id, grade,
      note:previous ? previous.source_note : sourceNote.trim() || null
    }];
  });
}

export function readiness(student, years, coursesByYear, getCell) {
  const missing = [];
  for (const { grade, year } of years) {
    const courses = coursesByYear.get(year) || [];
    if (!courses.length) missing.push({ year, name:grade + " · ยังไม่มีรายการวิชา" });
    for (const course of courses) {
      const cell = getCell(student.id, course);
      if (!cell.ready) missing.push({
        year, name:course.name, term:course.term,
        reason:cell.grade != null ? "ผล " + displayGrade(cell.grade) : cell.reason || "ยังไม่ได้ลงเกรด"
      });
    }
  }
  return missing;
}

export function fiveTermPeriods(years, coursesByYear) {
  return years.map((period, index) => {
    const terms = index === years.length - 1 ? ["1"] : ["1", "2"];
    const courses = (coursesByYear.get(period.year) ?? []).filter(course => terms.includes(course.term));
    return { ...period, terms, courses };
  });
}

export function fiveYearPeriods(years, coursesByYear) {
  return years.slice(0, -1).map(period => ({
    ...period, terms:[null], courses:(coursesByYear.get(period.year) ?? []).filter(course => course.term === null)
  }));
}

export function fiveTermResults(periods, getCell) {
  const missing = [], warnings = [];
  const graded = periods.map(period => {
    const { year, terms } = period;
    if (!period.courses.length) {
      missing.push({ year, term:terms.length === 1 ? terms[0] : null, name:period.grade, reason:"ยังไม่มีรายการวิชา" });
    } else {
      for (const term of terms.filter(term => !period.courses.some(course => course.term === term))) {
        missing.push({ year, term, name:period.grade, reason:"ยังไม่มีรายการวิชา" });
      }
    }
    const courses = period.courses.map(course => {
      const { grade, reason } = getCell(course);
      const item = { year, term:course.term, name:course.name };
      if (grade == null) missing.push({ ...item, reason:reason && reason !== "ลงเกรดเอง" ? reason : "ยังไม่ได้ลงเกรด" });
      else if (!passingGrade(String(grade))) warnings.push({ ...item, reason:"ผล " + displayGrade(grade) });
      return { ...course, grade };
    });
    return { ...period, courses };
  });
  return { periods:graded, missing, warnings };
}

export const COURSE_TYPES = ["พื้นฐาน", "เพิ่มเติม", "กิจกรรม"];
const courseCodePattern = /^([ก-ฮ])([123])([1-6])([12])(\d{2})$/;

export function classifyCourseCode(code) {
  const text = thaiDigits(code).trim();
  const match = text.match(courseCodePattern);
  return { course_type:match ? COURSE_TYPES[Number(match[4]) - 1] : "", learning_area:AREA_BY_CODE[text[0]] || "" };
}

export function classifySubject(subject, form = GENERAL_TRANSCRIPT) {
  if (form.code === ISLAMIC_TRANSCRIPT.code) {
    const code = thaiDigits(subject.code).trim();
    const prefix = code.slice(0, 2);
    const learning_area = ISLAMIC_AREA_BY_CODE[prefix] || { ภร:ISLAMIC_AREAS[6], ภม:ISLAMIC_AREAS[7] }[prefix] || "";
    return { course_type:learning_area && code[4] === "1" ? "พื้นฐาน" : "", learning_area, conflictingCodeType:"",
      typeReason:code[4] === "2" ? "รหัสเดิมหลักที่ 5 เป็น 2 ระบุประเภทวิชาไม่ได้ กรุณาเลือกประเภท" : "" };
  }
  const { course_type:codeType, learning_area } = classifyCourseCode(subject.code);
  const configuredType = subject.course_type;
  const course_type = configuredType === "พื้นฐาน" || configuredType === "เพิ่มเติม" ? configuredType : codeType;
  return { course_type, learning_area, conflictingCodeType:codeType && codeType !== course_type ? codeType : "" };
}

function curriculumDigits(grade) {
  if (!SCHOOL_GRADES.includes(grade)) return null;
  const number = Number(grade.at(-1));
  if (grade.startsWith("ป.")) return [1, number];
  return number <= 3 ? [2, number] : [3, number - 3];
}

export function replaceCourseGrade(code, from, to, form = GENERAL_TRANSCRIPT) {
  if (!code || from === to) return code;
  const pattern = form.url ? /^([ก-ฮ]{1,2})([123])([1-6])([123])(\d{2})$/ : courseCodePattern;
  const match = thaiDigits(code).match(pattern);
  const before = curriculumDigits(from);
  const after = curriculumDigits(to);
  if (!after || !before || !match || match[2] + match[3] !== before.join("")) return null;
  return match[1] + after.join("") + match[4] + match[5];
}

export const courseIdentity = row => row.course_type === "กิจกรรม"
  ? JSON.stringify(["กิจกรรม", row.term, row.name]) : JSON.stringify(["รหัส", row.code]);

export const CRITERIA_FIELDS = [
  ["base_hours_year", "พื้นฐานต่อปี"], ["history_hours_year", "ประวัติศาสตร์ต่อปี"],
  ["activity_hours_year", "กิจกรรมต่อปี"], ["base_hours_total", "พื้นฐานตลอดระดับ"],
  ["history_hours_total", "ประวัติศาสตร์ตลอดระดับ"], ["activity_hours_total", "กิจกรรมตลอดระดับ"],
  ["extra_hours_total", "เพิ่มเติมตลอดระดับ"]
];

export function courseTotals(courses) {
  const totals = { base:0, history:0, activity:0, extra:0 };
  for (const course of courses) {
    const hours = Number(course.hours);
    if (course.course_type === "พื้นฐาน") {
      totals.base += hours;
      if (course.learning_area === AREA_BY_CODE.ส && course.name.includes("ประวัติศาสตร์")) totals.history += hours;
    } else if (course.course_type === "เพิ่มเติม") {
      totals.extra += hours;
    } else {
      totals.activity += hours;
    }
  }
  return totals;
}

export function checkCourseCriteria(coursesByYear, years, criteria) {
  const allCourses = years.flatMap(({ year }) => coursesByYear.get(year) || []);
  const compare = (fields, courses) => {
    const totals = courseTotals(courses);
    return fields.map(([field, label]) => {
      const target = criteria?.[field] ?? null;
      const hours = totals[field.split("_")[0]];
      return { field, label, target, hours, passed:target == null ? null : hours >= Number(target) };
    });
  };
  return {
    annual:years.map(({ year, grade }) => {
      const courses = coursesByYear.get(year) || [];
      const areas = new Map();
      for (const course of courses) {
        if (course.course_type !== "พื้นฐาน" ||
            (course.learning_area === AREA_BY_CODE.ส && course.name.includes("ประวัติศาสตร์"))) continue;
        areas.set(course.learning_area, (areas.get(course.learning_area) || 0) + 1);
      }
      return { year, grade, checks:compare(CRITERIA_FIELDS.slice(0, 3), courses),
        advice:grade.startsWith("ป.") ? [...areas].filter(([, count]) => count > 1) : [] };
    }),
    total:compare(CRITERIA_FIELDS.slice(3), allCourses)
  };
}

export function parseOnetScore(value) {
  const text = thaiDigits(value).trim();
  if (text === "") return null;
  return /^\d+(?:\.\d{1,2})?$/.test(text) && Number(text) <= 100 ? Number(text) : NaN;
}

// วาง TSV จาก Excel รองรับเซลล์ที่ครอบด้วยอัญประกาศและรักษาช่องว่างท้ายแถว
function splitExcel(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const input = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '"') {
      if (quoted && input[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (quoted || !cell) {
        quoted = !quoted;
      } else {
        cell += char;
      }
    } else if (!quoted && (char === "\t" || char === "\n")) {
      row.push(cell);
      cell = "";
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("เครื่องหมายอัญประกาศในข้อมูล Excel ไม่ครบ");
  if (row.length || cell || !input.endsWith("\n")) rows.push([...row, cell]);
  return rows;
}

export function previewExcel(text, students, courses, getCell, firstColumn = "auto") {
  const rows = splitExcel(text);
  const entries = [], issues = [];
  // บล็อกที่มีหนึ่งคอลัมน์ต่อวิชาพอดีอาจเป็นคะแนนล้วน เช่น 4, 3.5, 0
  const firstValues = rows.map(row => thaiDigits(row[0]).trim());
  const byNumber = firstColumn === "number" || (firstColumn === "auto" &&
    firstValues.every(value => /^\d+$/.test(value)) &&
    (rows.some(row => row.length === courses.length + 1) ||
      firstValues.some(value => !grades.has(value))));
  const byId = new Map();
  students.forEach(student => {
    const number = thaiDigits(student.student_no).trim();
    if (!byId.has(number)) byId.set(number, []);
    byId.get(number).push(student);
  });
  const used = new Set();
  rows.forEach((row, index) => {
    const matches = byNumber ? byId.get(firstValues[index]) || [] : [students[index]].filter(Boolean);
    const student = matches.length === 1 ? matches[0] : null;
    if (!student || used.has(student.id)) {
      issues.push({ text:"แถว " + (index + 1) + (byNumber ? " · เลขประจำตัว " + firstValues[index] : "") +
        (matches.length > 1 || student ? " ซ้ำ" : " ไม่พบในรายชื่อรุ่นนี้") });
      return;
    }
    used.add(student.id);
    const values = byNumber ? row.slice(1) : row;
    if (values.length > courses.length || !values.length) {
      issues.push({ text:student.name + " · จำนวนคอลัมน์ไม่ตรงกับวิชาที่เลือก" });
      return;
    }
    values.forEach((value, column) => {
      const course = courses[column];
      const grade = normalizeGrade(value);
      const cell = getCell(student.id, course);
      const entry = { student, course, grade, student_id:student.id, course_id:course.id };
      if (!validGrade(grade, course) || (cell.mode !== "manual" && grade && grade !== cell.grade)) {
        issues.push({ ...entry, text:student.name + " · " + course.name + " · " +
          (cell.mode === "manual" ? "เกรดไม่ถูกต้อง (" + value + ")" : cell.reason || "ใช้เกรดจากระบบ") });
      } else if (cell.mode === "manual") {
        entries.push(entry);
      }
    });
  });
  return { byNumber, entries, issues };
}

export const DOCUMENT_FIELDS = [
  ["set_no", "ชุดที่"], ["doc_no", "เลขที่"], ["approved_date", "วันอนุมัติจบ"],
  ["left_date", "วันออก"], ["left_reason", "สาเหตุที่ออก"], ["entry_date", "วันเข้าเรียน"],
  ["prev_school", "โรงเรียนเดิม"], ["prev_school_province", "จังหวัดโรงเรียนเดิม"],
  ["prev_school_grade", "ชั้นสุดท้ายที่โรงเรียนเดิม"]
];

export const SCHOOL_FIELDS = [
  ["name", "ชื่อโรงเรียน"], ["affiliation", "สังกัด"], ["subdistrict", "ตำบล/แขวง"],
  ["district", "อำเภอ/เขต"], ["province", "จังหวัด"], ["area_office", "สำนักงานเขตพื้นที่การศึกษา"],
  ["registrar_position", "ชื่อตำแหน่งนายทะเบียน"]
];

export const PROFILE_FIELDS = [
  ["birth_date", "วันเกิด"], ["citizen_id", "เลขประจำตัวประชาชน"], ["gender", "เพศ"]
];

export function documentDefaults(profile, grade, form = GENERAL_TRANSCRIPT) {
  return {
    entry_date:profile?.enrolled_date || "", prev_school:profile?.previous_school || "",
    left_reason:form.exitReason(grade === "ป.6")
  };
}

export const documentNumber = value => thaiDigits(value).trim();
export const validDocumentNumber = value => /^[0-9]{1,20}$/.test(value);

export function documentSaveRow(studentId, stored, draft) {
  return {
    student_id:studentId,
    ...Object.fromEntries(DOCUMENT_FIELDS.map(([key]) => {
      const raw = String(draft?.[key] ?? stored?.[key] ?? "").trim();
      const value = key === "set_no" || key === "doc_no" ? documentNumber(raw) : raw;
      return [key, value || null];
    }))
  };
}

export function sequenceDocumentNumbers(start, count) {
  const first = documentNumber(start);
  if (!validDocumentNumber(first)) return null;
  const numbers = Array.from({ length:count }, (_, index) =>
    (BigInt(first) + BigInt(index)).toString().padStart(first.length, "0"));
  return numbers.every(validDocumentNumber) ? numbers : null;
}

export function documentIssues(row) {
  const issues = [];
  for (const key of ["set_no", "doc_no"]) {
    if (row[key] && !validDocumentNumber(row[key])) issues.push({ key, message:"ใช้ตัวเลข 1–20 หลัก" });
  }
  if (row.approved_date && row.left_date && row.left_date < row.approved_date) {
    issues.push({ key:"left_date", message:"วันออกต้องตรงกับหรือหลังวันอนุมัติจบ" });
  }
  return issues;
}

const traitThresholds = { excellent:250, good:150 };
export const assessmentLabel = level => ["ไม่ผ่าน", "ผ่าน", "ดี", "ดีเยี่ยม"][level] ?? "-";
const assessmentValid = level => Number.isInteger(level) && level >= 0 && level <= 3;

export function islamicTraitSummary(items, getLevel) {
  const issues = [];
  if (!items.length) issues.push("ยังไม่มีรายการคุณลักษณะที่เปิดใช้");
  const levels = items.map(item => {
    const level = getLevel(item.id);
    if (!assessmentValid(level)) issues.push(item.name + " ยังไม่ประเมิน");
    else if (level === 0) issues.push(item.name + " ไม่ผ่าน");
    return level;
  });
  if (!levels.length || !levels.every(assessmentValid)) return { trait:null, issues };
  const passes = levels.filter(level => level === 1).length;
  const excellent = levels.filter(level => level === 3).length;
  const trait = levels.includes(0) ? 0 : !passes && excellent >= levels.length - 1 ? 3 : passes <= 1 ? 2 : 1;
  return { trait, issues };
}

export function transcriptAssessments(rows, traits, literacy, usesLiteracy, islamic) {
  const issues = [];
  const levels = new Map(rows.filter(row => assessmentValid(row.level))
    .map(row => [cellKey(row.trait_id, row.term), row.level]));
  const yearLevel = item => ["1", "2"].every(term => levels.has(cellKey(item.id, term)))
    ? traitLevel(rows, item.id, { primary:true, half:"ปลายปี" }) : null;
  let trait = islamic?.trait ?? null;
  if (!islamic) {
    if (!traits.length) issues.push("ปีนี้ยังไม่มีรายการคุณลักษณะที่เปิดใช้");
    const ratings = traits.map(item => {
      const level = yearLevel(item);
      if (level == null) issues.push(item.name + " ยังประเมินไม่ครบทั้งสองภาค");
      if (level === 0) issues.push(item.name + " ไม่ผ่าน");
      return level;
    });
    if (ratings.length && ratings.every(level => level != null)) {
      const sum = ratings.reduce((a, b) => a + b, 0) * 100;
      trait = ratings.includes(0) ? 0 : sum >= traitThresholds.excellent * ratings.length ? 3
        : sum >= traitThresholds.good * ratings.length ? 2 : 1;
    }
  }
  const literacyLevel = !literacy ? null : usesLiteracy ? yearLevel(literacy)
    : levels.get(cellKey(literacy.id, "2")) ?? null;
  if (literacyLevel == null) issues.push("การอ่าน คิดวิเคราะห์ และเขียน" +
    (usesLiteracy ? " ยังประเมินไม่ครบทั้งสองภาค" : " ยังไม่มีผลภาค 2"));
  if (literacyLevel === 0) issues.push("การอ่าน คิดวิเคราะห์ และเขียน ไม่ผ่าน");
  return { trait, literacy:literacyLevel, issues, ...(islamic ? { traitIssues:islamic.issues } : {}) };
}

const formatHundredths = value => (value / 100).toFixed(2);

export function transcriptAverages(courses, primary, onetScores, onetPercent, form = GENERAL_TRANSCRIPT) {
  // ชั่วโมงเป็นจำนวนเต็มและเกรดเดินทีละครึ่ง จึงคิดเศษส่วนจนถึงขั้นตัดทศนิยม
  const islamic = form.code === ISLAMIC_TRANSCRIPT.code;
  const areas = new Map(form.areas.map(area => [area, { hours:0, points:0 }]));
  if (islamic && primary) areas.set(ADDITIONAL_AREA, { hours:0, points:0 });
  const extraNames = new Set();
  const total = { hours:0, points:0 };
  for (const course of courses) {
    const additional = islamic && primary && course.course_type === "เพิ่มเติม";
    if (islamic && course.course_type === "กิจกรรม") continue;
    const area = areas.get(additional ? ADDITIONAL_AREA : course.learning_area);
    if (additional && Number(course.grade_level.at(-1)) >= 4 && course.name) extraNames.add(course.name);
    const grade = Number(course.grade);
    if (!area || (primary && Number(course.grade_level.at(-1)) < 4)) continue;
    if (course.grade == null || !grades.has(String(course.grade)) || !Number.isFinite(grade)) continue;
    const hours = Number(course.hours);
    const points = hours * (grade * 2);
    area.hours += hours;
    area.points += points;
    total.hours += hours;
    total.points += points;
  }
  const describe = ({ hours, points }) => ({
    credits:hours ? hours / 40 : null, gpa:hours ? formatHundredths(Math.floor(points * 50 / hours)) : "-"
  });
  const scores = [...onetScores.values()].filter(score => score != null && score !== "")
    .map(score => Math.round(Number(score) * 100));
  const percent = scores.length ? Number(onetPercent ?? 0) : 0;
  const sum = scores.reduce((a, b) => a + b, 0);
  const summary = describe(total);
  const weight = total.hours * 25 * scores.length;
  const combined = !percent || !weight ? summary.gpa : formatHundredths(Math.floor(
    (total.points * 50 * (100 - percent) * 25 * scores.length + sum * percent * total.hours) / (weight * 100)
  ));
  const resultsByArea = new Map([...areas].map(([area, info]) => [area, describe(info)]));
  const areaRows = primary ? [...form.areas, extraNames.size === 1 ? [...extraNames][0] : ADDITIONAL_AREA]
    : [...(form.secondaryAreas ?? []), IS_AREA];
  return {
    areas:resultsByArea, ...(islamic ? { areaRows } : {}), total:summary,
    schoolPercent:100 - percent, onetPercent:percent, combined,
    onetGpa:percent ? formatHundredths(Math.floor(sum / (scores.length * 25))) : "-"
  };
}

export function printCriteria(criteria, primary) {
  if (criteria?.criteria_text?.trim()) return criteria.criteria_text.trim().split(/\r?\n/u);
  const count = (hours, factor) => (hours / factor).toLocaleString("th-TH", { maximumFractionDigits:3 });
  const base = criteria?.base_hours_total;
  const extra = criteria?.extra_hours_total;
  const factor = primary ? 1 : 40;
  const unit = primary ? "ชั่วโมง" : "หน่วยกิต";
  const baseText = base == null ? "รายวิชาพื้นฐานตามที่สถานศึกษากำหนด"
    : "รายวิชาพื้นฐาน จำนวน " + count(base, factor) + " " + unit;
  const extraText = extra == null ? "รายวิชาเพิ่มเติมตามที่สถานศึกษากำหนด"
    : "รายวิชาเพิ่มเติมไม่น้อยกว่า " + count(extra, factor) + " " + unit;
  const first = !primary && base != null && extra != null
    ? "ผู้เรียนได้หน่วยกิตไม่น้อยกว่า " + count(Number(base) + Number(extra), factor) +
      " หน่วยกิต เป็นรายวิชาพื้นฐาน " + count(base, factor) + " และ" + extraText.replace(/ หน่วยกิต$/u, "") + " หน่วยกิต"
    : "ผู้เรียนเรียน" + baseText + " และ" + extraText;
  return [
    first,
    primary ? "ผู้เรียนต้องมีผลการประเมินรายวิชาพื้นฐานระดับ 1 ขึ้นไปทุกวิชา"
      : "ผู้เรียนต้องมีผลการประเมินรายวิชาระดับ 1 ขึ้นไปตามจำนวนหน่วยกิตที่กำหนด",
    "ผู้เรียนมีผลการประเมินการอ่าน คิดวิเคราะห์ และเขียน ผ่านเกณฑ์การประเมินในระดับดีเยี่ยม/ดี/ผ่าน",
    "ผู้เรียนมีผลการประเมินคุณลักษณะอันพึงประสงค์ ผ่านเกณฑ์การประเมินในระดับดีเยี่ยม/ดี/ผ่าน",
    'ผู้เรียนเข้าร่วมกิจกรรมพัฒนาผู้เรียน และได้ผลการประเมิน "ผ" ทุกกิจกรรม'
  ];
}

const thaiMonths = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

export function transcriptDateParts(value) {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match || !thaiMonths[Number(match[2]) - 1]) return [];
  return [String(Number(match[3])), thaiMonths[Number(match[2]) - 1], String(Number(match[1]) + 543)];
}

export const transcriptDate = value => transcriptDateParts(value).join(" ") || "-";
export const schoolNameOnForm = value => String(value ?? "").trim().replace(/^(?:โรงเรียน\s*)+/u, "");

export function transcriptGivenName({ prefix, first_name, name }) {
  const firstName = (first_name ?? "").trim();
  return firstName ? (prefix ?? "").trim() + firstName : name ?? "";
}

export function transcriptFullName(person) {
  return [transcriptGivenName(person), (person.last_name ?? "").trim()].filter(Boolean).join(" ");
}

export function transcriptCitizenId(value) {
  return String(value ?? "").replace(/^(\d)(\d{4})(\d{5})(\d{2})(\d)$/, "$1-$2-$3-$4-$5");
}
