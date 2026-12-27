// เกณฑ์เลื่อนชั้นประถม (4 ข้อ / 5 ข้อ) และเกณฑ์จบ ป.6 — โมดูลบริสุทธิ์ไม่แตะฐานข้อมูลและ DOM
import { traitLevel } from "../shared/report-card.js?v=20261121-2";

export const TRAIT_LEVEL_LABELS = ["ไม่ผ่าน", "ผ่าน", "ดี", "ดีเยี่ยม"];
export const MISSING_TRAIT_CATALOG_MESSAGE = "ไม่พบรายการประเมินของปีนี้ กรุณาติดต่อฝ่ายวิชาการ";
export const GRADE6_DOCUMENT_CHECKS = [
  "ผลวิชาพื้นฐาน ป.1–5 ผ่านครบ",
  "กิจกรรมเพื่อสังคมและสาธารณประโยชน์ครบ 60 ชั่วโมงใน 6 ปี"
];

const CORE_SUBJECT_GROUPS = [
  { code: "ท", label: "ภาษาไทย" },
  { code: "ค", label: "คณิตศาสตร์" },
  { code: "ว", label: "วิทยาศาสตร์" },
  { code: "ส", label: "สังคมศึกษา" }
];

export function isValidTraitLevel(value) {
  return Number.isInteger(value) && value >= 0 && value <= 3;
}

export function traitLevelLabel(level) {
  return isValidTraitLevel(level) ? TRAIT_LEVEL_LABELS[level] : "ยังไม่มีผล";
}

export function isElectiveCourse(subject) {
  return String(subject?.course_type || "").trim() === "เพิ่มเติม";
}

export function isGrade6(grade) {
  return String(grade || "").trim() === "ป.6";
}

export function formatPrimarySubjectName(subject) {
  const name = String(subject?.name || "");
  const courseType = String(subject?.course_type || "").trim();
  return courseType ? `${name} (${courseType})` : name;
}

function isSubjectDecided(item) {
  if (!item || !item.result) return false;
  if (item.result.type === "มส." || item.result.type === "ร.") return true;
  return !!(item.scoring && item.scoring.complete);
}

function isSubjectFailed(item) {
  return isSubjectDecided(item) && item.result.type === "grade" && item.result.grade < 1;
}

// B2: ป.6 ตัดวิชาเพิ่มเติมออกก่อนนับเกณฑ์และสารบบ แต่ยังเก็บไว้แสดงให้เห็น · ป.1–5 นับทุกวิชาเหมือนเดิม
export function filterPrimarySubjectsForPromotion(subjects, catalog, grade) {
  const subjectList = Array.isArray(subjects) ? subjects : [];
  const catalogList = Array.isArray(catalog) ? catalog : [];
  if (!isGrade6(grade)) {
    return {
      countableSubjects: subjectList,
      excludedSubjects: [],
      countableCatalog: catalogList,
      hasElectives: subjectList.some(item => isElectiveCourse(item.subject)) || catalogList.some(isElectiveCourse)
    };
  }
  const countableSubjects = subjectList.filter(item => !isElectiveCourse(item.subject));
  const excludedSubjects = subjectList.filter(item => isElectiveCourse(item.subject));
  const countableCatalog = catalogList.filter(subject => !isElectiveCourse(subject));
  return {
    countableSubjects,
    excludedSubjects,
    countableCatalog,
    hasElectives: excludedSubjects.length > 0 || catalogList.some(isElectiveCourse)
  };
}

// B1: ประเมินอ่านคิดเขียนหรือคุณลักษณะ — ต้องมีผลปลายปีที่ถูกต้อง แล้วใช้ traitLevel เดียวกับ ปพ.6
export function evaluateTraitCriterion(items, traitRows) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const rows = Array.isArray(traitRows) ? traitRows : [];
  if (list.length === 0) {
    return {
      status: "รอผล",
      missingCatalog: true,
      message: MISSING_TRAIT_CATALOG_MESSAGE,
      passedCount: 0,
      totalCount: 0,
      failedItems: [],
      pendingItems: [],
      pendingMidOnlyCount: 0,
      pendingNoResultCount: 0,
      zeroHalfItems: [],
      items: []
    };
  }

  const itemResults = list.map(item => {
    const midRaw = rows.find(r => r.trait_id === item.id && String(r.term) === "1")?.level;
    const endRaw = rows.find(r => r.trait_id === item.id && String(r.term) === "2")?.level;
    const midLevel = isValidTraitLevel(midRaw) ? midRaw : null;
    const endLevel = isValidTraitLevel(endRaw) ? endRaw : null;
    if (endLevel === null) {
      return {
        id: item.id,
        name: item.name,
        midLevel,
        endLevel: null,
        level: null,
        status: "รอผล",
        hasMid: midLevel !== null
      };
    }
    const level = traitLevel(rows, item.id, { primary: true, half: "ปลายปี" });
    const status = level === 0 ? "ไม่ผ่าน" : (isValidTraitLevel(level) && level >= 1 ? "ผ่าน" : "รอผล");
    return {
      id: item.id,
      name: item.name,
      midLevel,
      endLevel,
      level,
      status,
      hasMid: midLevel !== null
    };
  });

  const failedItems = itemResults.filter(item => item.status === "ไม่ผ่าน");
  const pendingItems = itemResults.filter(item => item.status === "รอผล");
  const passedCount = itemResults.filter(item => item.status === "ผ่าน").length;
  const status = failedItems.length ? "ไม่ผ่าน" : pendingItems.length ? "รอผล" : "ผ่าน";

  return {
    status,
    missingCatalog: false,
    message: "",
    passedCount,
    totalCount: itemResults.length,
    failedItems,
    pendingItems,
    pendingMidOnlyCount: pendingItems.filter(item => item.hasMid).length,
    pendingNoResultCount: pendingItems.filter(item => !item.hasMid).length,
    zeroHalfItems: itemResults.filter(item => item.midLevel === 0 || item.endLevel === 0),
    items: itemResults
  };
}

// B4 ข้อ ค: จับ 4 กลุ่ม ท ค ว ส ทั้งพื้นฐานและบูรณาการ ไม่นับวิชาเพิ่มเติม
export function evaluateCoreSubjectGroups(subjects) {
  const nonElectives = (Array.isArray(subjects) ? subjects : [])
    .filter(item => !isElectiveCourse(item.subject));
  return CORE_SUBJECT_GROUPS.map(group => {
    const items = nonElectives.filter(item => String(item.subject?.code || "").trim().startsWith(group.code));
    const status = !items.length ? "หาวิชาไม่พบ"
      : items.some(isSubjectFailed) ? "ไม่ผ่าน"
      : items.some(item => !isSubjectDecided(item)) ? "รอผล"
      : "ผ่าน";
    return { code: group.code, label: group.label, status, items };
  });
}

function summarizeOtherCriteria(criteria) {
  const failed = criteria.filter(c => c.status === "ไม่ผ่าน").map(c => c.label);
  const pending = criteria.filter(c => c.status === "รอผล").map(c => c.label);
  return { failed, pending };
}

// B4: คำนวณสถานะเงื่อนไขผ่อนผัน ก ข ค
export function evaluateConcessions({
  base,
  countableSubjects,
  coverage,
  usesLiteracy,
  literacy,
  traits,
  essentials
}) {
  const subjectList = Array.isArray(countableSubjects) ? countableSubjects : [];
  const otherForTime = [
    { label: "รายวิชา", status: base.subjectStatus },
    { label: "กิจกรรม", status: base.activityStatus },
    ...(usesLiteracy ? [{ label: "อ่านคิดเขียน", status: literacy.status }] : []),
    { label: "คุณลักษณะ", status: traits.status }
  ];
  let optionA;
  if (base.timeStatus === "ผ่าน") {
    optionA = { status: "ไม่เกี่ยว", reason: "เวลาเรียนผ่านแล้ว" };
  } else {
    const { failed, pending } = summarizeOtherCriteria(otherForTime);
    if (failed.length) {
      optionA = { status: "ยังไม่เข้า", reason: "ยังติด" + failed.join(" · ") };
    } else if (pending.length) {
      optionA = { status: "รอผล", reason: "รอผล" + pending.join(" · ") };
    } else {
      optionA = { status: "เข้าเงื่อนไข", reason: "เกณฑ์ข้ออื่นผ่านครบ" };
    }
  }

  const otherForSubjects = [
    { label: "เวลาเรียน", status: base.timeStatus },
    { label: "กิจกรรม", status: base.activityStatus },
    ...(usesLiteracy ? [{ label: "อ่านคิดเขียน", status: literacy.status }] : []),
    { label: "คุณลักษณะ", status: traits.status }
  ];
  const hasPendingOtherSubjects = !coverage?.ready || subjectList.some(item => !isSubjectDecided(item));
  let optionB;
  if (!base.failedSubjects.length) {
    optionB = { status: "ไม่เกี่ยว", reason: "ไม่มีรายวิชาที่ไม่ผ่าน" };
  } else {
    const { failed, pending } = summarizeOtherCriteria(otherForSubjects);
    if (failed.length) {
      optionB = { status: "ยังไม่เข้า", reason: "ยังติด" + failed.join(" · ") };
    } else if (pending.length || hasPendingOtherSubjects) {
      const waitParts = [...pending];
      if (hasPendingOtherSubjects) waitParts.push("รายวิชาอื่น/ลงทะเบียนไม่ครบ");
      optionB = { status: "รอผล", reason: "รอผล" + waitParts.join(" · ") };
    } else {
      optionB = { status: "เข้าเงื่อนไข", reason: "เกณฑ์ข้ออื่นผ่านครบ" };
    }
  }

  let optionC;
  if (essentials.some(group => group.status === "ไม่ผ่าน")) {
    optionC = { status: "ยังไม่เข้า", reason: "มีกลุ่มสาระหลักไม่ผ่าน" };
  } else if (essentials.some(group => group.status === "หาวิชาไม่พบ")) {
    optionC = { status: "ตรวจเอง", reason: "พบบางกลุ่มสาระที่ไม่มีรายวิชาในระบบ" };
  } else if (essentials.some(group => group.status === "รอผล")) {
    optionC = { status: "รอผล", reason: "ยังมีกลุ่มสาระหลักที่รอผล" };
  } else {
    optionC = { status: "เข้าเงื่อนไข", reason: "ผ่านครบทั้ง 4 กลุ่ม" };
  }

  return { a: optionA, b: optionB, c: optionC };
}

// D2: ป้ายแถวย่อของข้อที่ติด เรียงตามลำดับเกณฑ์ ไม่เกิน 1 ป้ายต่อเกณฑ์
export function buildPrimaryRowChips({
  base,
  countableSubjects,
  coverage,
  usesLiteracy,
  literacy,
  traits,
  grade,
  overall
}) {
  const chips = [];
  if (base.timeStatus === "ไม่ผ่าน") {
    chips.push({ text: "✗ เวลาเรียน", tone: "mid" });
  }

  const subjectList = Array.isArray(countableSubjects) ? countableSubjects : [];
  if (base.subjectStatus === "ไม่ผ่าน") {
    chips.push({ text: "✗ วิชา " + base.failedSubjects.length, tone: "mid" });
  } else if (base.subjectStatus === "รอผล") {
    const undecidedCount = subjectList.filter(item => !isSubjectDecided(item)).length;
    if (undecidedCount > 0) {
      chips.push({ text: "… วิชา " + undecidedCount, tone: "wait" });
    } else if (!coverage?.ready || subjectList.length === 0) {
      chips.push({ text: "… ลงทะเบียนวิชาไม่ครบ", tone: "wait" });
    }
  }

  const failedActivities = (base.activities || []).filter(item => item.passed === false).length;
  if (base.activityStatus === "ไม่ผ่าน") {
    chips.push({ text: "✗ กิจกรรม " + failedActivities, tone: "mid" });
  } else if (base.activityStatus === "รอผล") {
    chips.push({ text: "… กิจกรรม", tone: "wait" });
  }

  if (usesLiteracy) {
    if (literacy.status === "ไม่ผ่าน") {
      chips.push({ text: "✗ อ่านคิดเขียน", tone: "mid" });
    } else if (literacy.status === "รอผล") {
      chips.push({ text: "… อ่านคิดเขียน", tone: "wait" });
    }
  }

  if (traits.status === "ไม่ผ่าน") {
    chips.push({ text: "✗ คุณลักษณะ " + traits.failedItems.length + " ข้อ", tone: "mid" });
  } else if (traits.status === "รอผล") {
    chips.push({
      text: traits.missingCatalog ? "… คุณลักษณะ" : "… คุณลักษณะ ปลายปี " + traits.pendingItems.length + " ข้อ",
      tone: "wait"
    });
  }

  if (isGrade6(grade) && overall === "ผ่านเกณฑ์เลื่อนชั้น") {
    chips.push({ text: "ตรวจเอกสารอีก 2 เรื่อง", tone: "wait" });
  }
  return chips;
}

// รายการข้อความเกณฑ์ในกล่องหัวรายงาน (D1)
export function buildPrimaryCriteriaRules({ usesLiteracy, grade, hasElectives = false }) {
  const rules = [
    "เวลาเรียนไม่น้อยกว่า 80%",
    isGrade6(grade) && hasElectives
      ? "ทุกรายวิชาพื้นฐานได้ระดับ 1 ขึ้นไป (วิชาเพิ่มเติมไม่นับ)"
      : "ทุกรายวิชาได้ระดับ 1 ขึ้นไป",
    "กิจกรรมพัฒนาผู้เรียนผ่านทุกรายการ"
  ];
  if (usesLiteracy) rules.push("อ่าน คิดวิเคราะห์ และเขียน ได้ “ผ่าน” ขึ้นไป");
  rules.push("คุณลักษณะทุกข้อได้ “ผ่าน” ขึ้นไป");
  return rules;
}

export function primaryOverallDisplayLabel(overall, grade) {
  if (isGrade6(grade) && overall === "ผ่านเกณฑ์เลื่อนชั้น") {
    return "ผ่านเกณฑ์จบเฉพาะปีนี้";
  }
  return overall;
}

// รวมผล 3 ข้อเดิมจาก computePrimaryPromotion เข้ากับเกณฑ์อ่านคิดเขียน คุณลักษณะ และ ป.6
export function extendPrimaryPromotion(base, {
  countableSubjects,
  excludedSubjects = [],
  coverage,
  grade,
  usesLiteracy = false,
  traitItems = { traits: [], literacy: null },
  traitRows = []
} = {}) {
  const literacy = usesLiteracy
    ? evaluateTraitCriterion(traitItems?.literacy ? [traitItems.literacy] : [], traitRows)
    : null;
  const traits = evaluateTraitCriterion(traitItems?.traits || [], traitRows);

  const statuses = [
    base.timeStatus,
    base.subjectStatus,
    base.activityStatus,
    ...(usesLiteracy ? [literacy.status] : []),
    traits.status
  ];
  const overall = statuses.includes("ไม่ผ่าน") ? "ส่งคณะกรรมการ"
    : statuses.includes("รอผล") ? "รอผล"
    : "ผ่านเกณฑ์เลื่อนชั้น";

  const essentials = evaluateCoreSubjectGroups(countableSubjects);
  const concessionDetails = evaluateConcessions({
    base,
    countableSubjects,
    coverage,
    usesLiteracy,
    literacy,
    traits,
    essentials
  });
  const chips = buildPrimaryRowChips({
    base,
    countableSubjects,
    coverage,
    usesLiteracy,
    literacy,
    traits,
    grade,
    overall
  });
  const grade6 = isGrade6(grade);
  const overallLabel = primaryOverallDisplayLabel(overall, grade);
  const verdictLabel = overall === "ส่งคณะกรรมการ"
    ? (grade6 ? "ไม่ผ่านเกณฑ์จบเฉพาะปีนี้ — ส่งคณะกรรมการพิจารณา" : "ไม่ผ่านเกณฑ์เลื่อนชั้น — ส่งคณะกรรมการพิจารณา")
    : overallLabel;

  return {
    ...base,
    overall,
    overallLabel,
    verdictLabel,
    grade6,
    usesLiteracy,
    criteriaCount: usesLiteracy ? 5 : 4,
    literacy,
    traits,
    essentials,
    concessions: overall === "ส่งคณะกรรมการ",
    concessionDetails,
    chips,
    countableSubjects: Array.isArray(countableSubjects) ? countableSubjects : [],
    excludedSubjects: Array.isArray(excludedSubjects) ? excludedSubjects : []
  };
}
