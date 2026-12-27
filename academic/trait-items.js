import { sb, fetchAllRows } from "../supabase-client.js?v=20261227-2";

export const LITERACY_TITLE = "การอ่าน คิดวิเคราะห์ และเขียน";
export const LITERACY_ITEM_NAME = "ผลการประเมินรวม";
export const EXIT_ITEMS_TITLE = "ประเมินเพิ่มสำหรับชั้น ป.6 และ ม.3";

export function traitUsedInYear(item, year) {
  return item.active === true && (!item.start_year || item.start_year <= year) &&
    (!item.end_year || item.end_year >= year);
}

// ผู้เรียกส่งวิชาของปีเดียวกันมาทั้งปี ไม่จำกัดภาคเรียน
export function gradeUsesLiteracy(subjects, grade, literacyIds) {
  return literacyIds.size > 0 && subjects.some(subject =>
    subject.grade_level === grade && subject.curriculum_id != null && literacyIds.has(subject.curriculum_id));
}

export function gradeUsesExitItems(grade, term, usesLiteracy) {
  return term === "2" && !usesLiteracy && (grade === "ป.6" || grade === "ม.3");
}

let traitCatalogRequest;
let literacyCurriculaRequest;

export function loadTraitCatalog({ refresh = false } = {}) {
  if (refresh) traitCatalogRequest = undefined;
  if (!traitCatalogRequest) {
    const request = fetchAllRows(() => sb.from("core_traits")
      .select("id,name,description,seq,active,category,standard,start_year,end_year"), ["seq", "id"])
      .then(({ data, error }) => {
        if (error) throw new Error("โหลดรายการคุณลักษณะไม่สำเร็จ: " + error.message);
        return data || [];
      });
    traitCatalogRequest = request;
    request.catch(() => {
      if (traitCatalogRequest === request) traitCatalogRequest = undefined;
    });
  }
  return traitCatalogRequest;
}

export async function loadTraitItems(year) {
  const items = (await loadTraitCatalog()).filter(item => traitUsedInYear(item, year));
  return {
    traits: items.filter(item => item.category === "คุณลักษณะ"),
    literacy: items.find(item => item.category === "อ่านคิดเขียน") || null,
    exitItems: items.filter(item => item.category === "ประเมินเพิ่ม")
  };
}

export function loadLiteracyCurriculumIds() {
  literacyCurriculaRequest ??= fetchAllRows(() => sb.from("curricula").select("id").eq("uses_literacy", true))
    .then(({ data, error }) => {
      if (error) throw new Error("โหลดการตั้งค่าอ่าน คิดวิเคราะห์ และเขียนไม่สำเร็จ: " + error.message);
      return new Set((data || []).map(row => row.id));
    }).catch(error => {
      literacyCurriculaRequest = undefined;
      throw error;
    });
  return literacyCurriculaRequest;
}
