import { sb, fetchAllRows, fetchAllRowsByIds } from "../supabase-client.js?v=20261227-7";
import { GENERAL_TRANSCRIPT, isInterimPrintMode, DOCUMENT_FIELDS, SCHOOL_FIELDS } from "../shared/transcript.js?v=20261229-5";
import { getRows, groupBy, byId, scopeKey } from "./transcript-data.js?v=20261229-5";
import { loadTraitItems, loadLiteracyCurriculumIds, gradeUsesLiteracy, LITERACY_TITLE } from "./trait-items.js?v=2";

const fields = list => list.map(([key]) => key).join(",");
const documentFields = "student_id," + fields(DOCUMENT_FIELDS);
const schoolFields = "id," + fields(SCHOOL_FIELDS);

export const isCertificateColumnMissing = error => ["42703", "PGRST204"].includes(error?.code);

export function isPrintSetupMissing(error) {
  return isCertificateColumnMissing(error) || ["42P01", "42883", "PGRST202", "PGRST205"].includes(error?.code) ||
    /could not find (?:the )?(?:table|function)|relation .* does not exist|function .* does not exist/i.test(error?.message ?? "");
}

export async function loadSigners() {
  const rows = getRows(await sb.rpc("get_transcript_signers"));
  return rows[0] ?? {};
}

export async function loadPrintDocuments(grade, ids, certificate = false, form = GENERAL_TRANSCRIPT) {
  const columns = certificate ? documentFields + ",cert_no" : documentFields;
  const rows = getRows(await fetchAllRowsByIds(chunk => sb.from("transcript_documents").select(columns)
    .eq("form", form.code).eq("exit_grade", grade).in("student_id", chunk), ids, "student_id"));
  return new Map(rows.map(row => [row.student_id, row]));
}

export async function loadOfficialPrintKeys(grade, ids, mode = "ใบจริง", form = GENERAL_TRANSCRIPT) {
  const rows = getRows(await fetchAllRowsByIds(chunk => sb.from("transcript_prints").select("id,student_id,set_no,doc_no")
    .eq("form", form.code).eq("exit_grade", grade).eq("mode", mode).in("student_id", chunk), ids));
  return new Set(rows.map(row => printKey(row.student_id, row)));
}

async function withCertificateFallback(load, includeCertificate) {
  try {
    return { value:await load(includeCertificate), installed:includeCertificate };
  } catch (error) {
    if (!includeCertificate || !isCertificateColumnMissing(error)) throw error;
    return { value:await load(false), installed:false };
  }
}

export async function loadPrintData(grade, year, cohort, form = GENERAL_TRANSCRIPT) {
  const ids = cohort.students.map(row => row.id);
  const includeCertificate = form.certificate && grade === "ม.3";
  const [school, signers, docs] = await Promise.all([
    withCertificateFallback(async certificate => getRows(await fetchAllRows(() =>
      sb.from("transcript_school").select(certificate ? schoolFields + ",certificate_affiliation" : schoolFields)
        .eq("id", true)))[0], includeCertificate),
    loadSigners(),
    withCertificateFallback(async certificate => {
      if (certificate && !ids.length) getRows(await sb.from("transcript_documents").select("cert_no").limit(0));
      return loadPrintDocuments(grade, ids, certificate, form);
    }, includeCertificate)
  ]);
  if (!school.value) throw Object.assign(new Error("ไม่พบแถวข้อมูลโรงเรียน"), { code:"PGRST205" });
  const [profiles, guardians, results, items, literacyIds] = await Promise.all([
    fetchAllRowsByIds(chunk => sb.from("student_profiles")
      .select("student_id,citizen_id,birth_date,gender,nationality,religion,enrolled_date,previous_school")
      .in("student_id", chunk), ids, "student_id"),
    fetchAllRowsByIds(chunk => sb.from("student_guardians").select("id,student_id,relation,prefix,first_name,last_name,is_primary")
      .in("relation", ["บิดา", "มารดา"]).in("student_id", chunk), ids),
    fetchAllRowsByIds(chunk => sb.from("student_trait_results").select("id,student_id,term,trait_id,level")
      .eq("year", year).in("student_id", chunk), ids),
    loadTraitItems(year), loadLiteracyCurriculumIds()
  ]);
  const usesLiteracy = gradeUsesLiteracy((cohort.generalSubjectsByScope ?? cohort.subjectsByScope).get(scopeKey(grade, year)) ?? [], grade, literacyIds);
  return {
    school:school.value, signers, documents:docs.value, certificateInstalled:school.installed && docs.installed,
    profiles:new Map(getRows(profiles).map(row => [row.student_id, row])),
    guardians:groupBy(getRows(guardians), row => row.student_id),
    assessments:groupBy(getRows(results), row => row.student_id),
    traits:items.traits, usesLiteracy, literacy:usesLiteracy ? items.literacy
      : items.exitItems.find(item => item.name.trim() === LITERACY_TITLE)
  };
}

export const printKey = (studentId, row) => JSON.stringify([studentId, row.set_no, row.doc_no]);

export async function loadPrintHistory(id, grade, form = GENERAL_TRANSCRIPT) {
  const entries = getRows(await fetchAllRows(() => sb.from("transcript_prints")
    .select("id,printed_at,printed_by,mode,set_no,doc_no")
    .eq("form", form.code).eq("exit_grade", grade).eq("student_id", id)));
  const authors = byId(getRows(await fetchAllRowsByIds(chunk => sb.from("profiles").select("id,name")
    .in("id", chunk), entries.map(row => row.printed_by))));
  return entries.sort((a, b) => b.printed_at.localeCompare(a.printed_at) || b.id.localeCompare(a.id))
    .map(row => ({ ...row, author:authors.get(row.printed_by)?.name }));
}

export async function savePrintSchool(row, certificate = false) {
  const { data, error } = await sb.from("transcript_school").update(row).eq("id", true)
    .select(certificate ? schoolFields + ",certificate_affiliation" : schoolFields).single();
  if (error) throw error;
  return data;
}

async function writePrintRpc(name, grade, args, expected, form) {
  const { data, error } = await sb.rpc(name, { p_form:form.code, p_exit_grade:grade, ...args });
  if (error) throw error;
  if (data !== expected) throw new Error("ระบบยืนยันจำนวนรายการไม่ตรง กรุณาตรวจข้อมูลแล้วลองอีกครั้ง");
}

export const savePrintDocuments = (grade, rows, form = GENERAL_TRANSCRIPT) =>
  writePrintRpc("transcript_documents_save", grade, { p_rows:rows }, rows.length, form);

export async function logTranscriptPrint(grade, mode, ids, form = GENERAL_TRANSCRIPT) {
  try {
    await writePrintRpc("transcript_print_log", grade, { p_mode:mode, p_student_ids:ids }, ids.length, form);
  } catch (error) {
    const oldModeConstraint = error.code === "23514" &&
      [error.constraint, error.message].some(value => value?.includes("transcript_prints_mode_ok"));
    if (isInterimPrintMode(mode) && (oldModeConstraint || /ยังไม่มีชุดที่\s*เลขที่/u.test(error.message))) {
      throw new Error(`ยังไม่ได้ติดตั้งข้อมูลสำหรับพิมพ์ ${mode} กรุณาแจ้งผู้ดูแลระบบ`);
    }
    throw error;
  }
}
