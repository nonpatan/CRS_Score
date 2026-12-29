// สูตรกลาง ปพ.6 ของ CRS MIS / แอปผู้ปกครอง — ย้ายจาก academic/summary.html โดยไม่เปลี่ยนผล
// โมดูลบริสุทธิ์: ไม่โหลดฐานข้อมูล เครือข่าย หรือ DOM

// คุณลักษณะรายข้อ: ประถมปลายปีเฉลี่ยสองครั้งปัดขึ้น มีครั้งเดียวใช้ครั้งนั้น
export function traitLevel(rows, traitId, { primary = false, half = "", term = "1" } = {}) {
  const terms = primary && half === "ปลายปี" ? ["1", "2"] : [primary ? "1" : String(term)];
  const levels = terms.map(t => rows.find(r => r.trait_id === traitId && String(r.term) === t)?.level)
    .filter(v => Number.isInteger(v) && v >= 0 && v <= 3);
  return levels.length ? Math.ceil(levels.reduce((a, b) => a + b, 0) / levels.length) : null;
}

export function activityCategoryActiveInYear(category, year) {
  return Boolean(category.active) && (!category.start_year || Number(category.start_year) <= Number(year));
}

// ผลโอนแทนผลกิจกรรมประเภทเดียวกันเฉพาะภาคที่มีผลโอน
export function mergePromotionActivities(activities, externalRows) {
  const transferredTerms = new Map();
  for (const row of externalRows) {
    if (!transferredTerms.has(row.category_code)) transferredTerms.set(row.category_code, new Set());
    transferredTerms.get(row.category_code).add(String(row.term));
  }
  const remaining = activities.filter(activity => {
    if (!activity.activity_category) return true;
    const terms = transferredTerms.get(activity.activity_category);
    if (!terms) return true;
    if (!activity.term) return !(terms.has("1") && terms.has("2"));
    return !terms.has(String(activity.term));
  });
  return [
    ...remaining.map(({ name, passed }) => ({ name, passed })),
    ...externalRows.map(row => ({ name: `${row.category_code} ภาค ${row.term} (โอนผล)`, passed: row.passed }))
  ];
}

// รวมผลของกิจกรรมในแต่ละประเภทตามลำดับหลักสูตร
export function activityRows(categories, assessments, memberIds, resultById, requiredTerms, externalRows = []) {
  const mine = new Map();
  for (const row of assessments) {
    if (!memberIds.has(row.id)) continue;
    if (!mine.has(row.activity_category)) mine.set(row.activity_category, []);
    mine.get(row.activity_category).push(row);
  }
  return categories.slice().sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
    .filter(category => category.active || mine.has(category.code) || externalRows.some(r => r.category_code === category.code))
    .map(category => {
      const rows = mine.get(category.code) || [];
      const statuses = requiredTerms.map(term => {
        const external = externalRows.find(r => r.category_code === category.code && r.term === term);
        if (external) return external.passed ? "ผ่าน" : "ไม่ผ่าน";
        const current = rows.filter(r => r.term === null || r.term === term);
        if (current.some(r => resultById.get(r.id) === false)) return "ไม่ผ่าน";
        return (category.active && !current.length) || current.some(r => !resultById.has(r.id)) ? "รอผล" : "ผ่าน";
      });
      return { name:category.code, result:statuses.includes("ไม่ผ่าน") ? "ไม่ผ่าน" : statuses.includes("รอผล") ? "รอผล" : "ผ่าน" };
    });
}

// ชุดภาคที่ใช้โหลดผลของใบ ปพ.6 ตามช่วงที่เลือก
export function reportTerms({ primary, half, term }) {
  return primary && half === "ปลายปี" ? ["1", "2"] : [primary ? "1" : term];
}

export function sortReportSubjects(subjects) {
  const group = item => item.subject.subject_type === "บูรณาการ" ? 2 :
    String(item.subject.code || "").startsWith("พ") ? 1 : 0;
  return [...subjects].sort((a, b) => group(a) - group(b) ||
    String(a.subject.code || "").localeCompare(String(b.subject.code || ""), "th", { numeric:true }));
}

// คะแนน ปพ.6 ประถม: ถ่วงด้วยชั่วโมงของวิชาหลัก ช่องที่ยังว่างนับเป็น 0
export function primaryReportRows(subjects, { half }) {
  const isEnd = half === "ปลายปี";
  const sorted = sortReportSubjects(subjects);
  const missingPeriods = [...new Set(sorted.flatMap(item => item.creditInfo?.missing || []))];
  let weightedTotal = 0, totalWeight = 0, allOk = true;
  const rows = sorted.map(item => {
    const mid = primaryHalfScore(item.halves?.["กลางปี"], Number);
    const end = primaryHalfScore(item.halves?.["ปลายปี"], Number);
    const year = {
      score:item.halves && item.result?.percentScore != null ? Number(item.result.percentScore) : null,
      ok:Boolean(item.halves && item.scoring?.complete)
    };
    const result = { label:reportResultLabel(item.result), ok:year.ok };
    const integrated = item.subject.subject_type === "บูรณาการ";
    const missingMemberPeriods = integrated && Boolean(item.creditInfo?.missing?.length);
    const period = isEnd ? year : mid;
    const shown = { score:missingMemberPeriods ? null : period.score, ok:period.ok };
    const hours = Number(item.creditInfo?.weight);
    if (Number.isFinite(hours) && hours > 0) {
      weightedTotal += (shown.score === null ? 0 : shown.score) * hours;
      totalWeight += hours;
    }
    allOk &&= shown.ok;
    const members = integrated ? (item.memberResults || []).map(member => {
      const score = Number(member.result?.percentScore);
      const ok = Boolean(member.scoring?.complete);
      return {
        subject:member.subject,
        mid:primaryHalfScore(member.halves?.["กลางปี"]),
        end:primaryHalfScore(member.halves?.["ปลายปี"]),
        year:{ score:Number.isFinite(score) ? score : null, ok },
        result:{ label:reportResultLabel(member.result), ok },
        external:Boolean(item.external?.merged)
      };
    }) : [];
    return { subject:item.subject, hours, integrated, missingMemberPeriods, mid, end, year, result, shown, members };
  });
  const average = missingPeriods.length || !totalWeight || (isEnd && sorted.some(item => item.external && !item.scoring?.complete))
    ? null : weightedTotal / totalWeight;
  return { rows, average, allOk, missingPeriods };
}

function primaryHalfScore(half, toScore = score => score) {
  return { score:half ? toScore(half.score) : null, ok:Boolean(half?.complete) };
}

function reportResultLabel(result) {
  return result?.type === "grade" ? result.grade ?? null : result?.type || null;
}
