import {
  sb, fetchAllRows, fetchAllRowsByIds, listSelectableYears, getActiveYear,
  academicYearOf, bangkokNow, toDateStr, computeStudentSubjectResults, isKindergartenSubject
} from "../supabase-client.js?v=20261227-7";
import {
  TRANSCRIPT_FORMS, GENERAL_TRANSCRIPT, ISLAMIC_TRANSCRIPT, isIslamicColumnMissing, enabledTranscriptForms, EXIT_LEVELS, cohortGrades, courseYears,
  cellKey, resultsBySubject, linkedResult, suggestedActivityGrade, resolveGrade
} from "../shared/transcript.js?v=20261229-6";

export const scopeKey = (grade, year) => grade + "|" + year;

export const courseColumns = "id,form,year,grade_level,term,seq,course_type,code,name,learning_area,hours,updated_at";

export function getRows({ data, error }) {
  if (error) throw error;
  return data ?? [];
}

export function groupBy(rows, keyFor) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

export const byId = rows => new Map(rows.map(row => [row.id, row]));

export async function loadTranscriptCurricula(columns, order) {
  const read = forms => fetchAllRows(() => sb.from("curricula")
    .select(columns + "," + forms.map(form => form.field).join(",")), order);
  let result = await read(TRANSCRIPT_FORMS);
  const islamicInstalled = !isIslamicColumnMissing(result.error);
  if (!islamicInstalled) result = await read(TRANSCRIPT_FORMS.filter(form => form !== ISLAMIC_TRANSCRIPT));
  return { rows:getRows(result), islamicInstalled };
}

export async function loadCatalog(form = GENERAL_TRANSCRIPT) {
  const [scopes, setting, curricula, courseScopes] = await Promise.all([
    fetchAllRows(() => sb.from("student_year_placements").select("id,year,grade_level")
      .in("grade_level", Object.keys(EXIT_LEVELS))),
    sb.from("app_settings").select("value").eq("key", "highest_grade").maybeSingle(),
    loadTranscriptCurricula("id,kind"),
    fetchAllRows(() => sb.from("transcript_courses").select("id,year,grade_level").eq("form", form.code))
  ]);
  if (setting.error) throw setting.error;
  const placements = getRows(scopes);
  const courseYearsInDb = getRows(courseScopes);
  const grades = cohortGrades(setting.data?.value ?? null, new Set(placements.map(row => row.grade_level)));
  const years = (await listSelectableYears([...placements, ...courseYearsInDb]))
    .filter(row => /^[0-9]{4}$/.test(row.year));
  const currentYear = academicYearOf(toDateStr(bangkokNow()), years.filter(row => row.start_date)) ||
    getActiveYear() || years[0]?.year;
  return { grades, years, currentYear, curricula:byId(curricula.rows), islamicInstalled:curricula.islamicInstalled, courseYearsInDb };
}

export async function loadRoster(grade, year, withNames = false) {
  const placements = getRows(await fetchAllRows(() => sb.from("student_year_placements")
    .select("id,classroom,student:student_id(id,student_no,name,left_school" +
      (withNames ? ",prefix,first_name,last_name" : "") + ")")
    .eq("grade_level", grade).eq("year", year)));
  return placements.filter(row => row.student && row.student.left_school !== true)
    .map(row => ({ ...row.student, classroom:row.classroom }))
    .sort((a, b) => String(a.classroom).localeCompare(b.classroom, "th", { numeric:true }) ||
      String(a.student_no).localeCompare(b.student_no, "th", { numeric:true }) || a.id.localeCompare(b.id));
}

async function loadSubjects(years, grades) {
  const rows = getRows(await fetchAllRows(() => sb.from("subjects")
    .select("id,year,grade_level,level,term,subject_type,curriculum_id,code,name,credits,course_type")
    .in("year", years).in("grade_level", grades)));
  return rows.filter(row => !isKindergartenSubject(row));
}

function formsForScope(catalog, subjects) {
  return enabledTranscriptForms(subjects.map(subject => catalog.curricula.get(subject.curriculum_id)));
}

async function loadActivitySuggestions(courses, studentIds, placements) {
  const activities = courses.filter(row => row.course_type === "กิจกรรม");
  const termsFor = course => course.term === null ? [null, "1", "2"] : [course.term];
  const activityKey = (year, term, name) => JSON.stringify([year, term, name]);
  const requirements = new Set(activities.flatMap(row =>
    termsFor(row).map(term => activityKey(row.year, term, row.name))));
  if (!requirements.size || !studentIds.length) return new Map();
  const assessments = getRows(await fetchAllRows(() => sb.from("competency_assessments")
    .select("id,year,term,activity_category").eq("source_type", "กิจกรรม")
    .in("year", [...new Set(activities.map(row => row.year))])));
  const matching = byId(assessments.filter(row =>
    requirements.has(activityKey(row.year, row.term, row.activity_category))));
  if (!matching.size) return new Map();
  const assessmentIds = [...matching.keys()];
  const students = new Set(studentIds);
  const [resultRows, memberRows] = await Promise.all([
    fetchAllRowsByIds(ids => sb.from("activity_pass_results")
      .select("id,assessment_id,student_id,passed").in("assessment_id", ids), assessmentIds),
    fetchAllRowsByIds(ids => sb.from("competency_assessment_members")
      .select("id,assessment_id,student_id").in("assessment_id", ids), assessmentIds)
  ]);
  const members = new Set(getRows(memberRows).map(row => cellKey(row.student_id, row.assessment_id)));
  const results = getRows(resultRows).filter(row =>
    students.has(row.student_id) && members.has(cellKey(row.student_id, row.assessment_id)));
  const resultsByActivity = groupBy(results, row => {
    const assessment = matching.get(row.assessment_id);
    return activityKey(assessment.year, assessment.term, assessment.activity_category);
  });
  const suggestions = new Map();
  for (const course of activities) {
    const relevant = termsFor(course).flatMap(term => resultsByActivity.get(activityKey(course.year, term, course.name)) || []);
    const byStudent = groupBy(relevant, row => row.student_id);
    for (const [studentId, rows] of byStudent) {
      if (placements.get(cellKey(studentId, course.year)) !== course.grade_level) continue;
      if (course.term === null) {
        // ตรวจความครบรายคน: ผลทั้งปีใช้ได้ หรือมีผลของนักเรียนคนเดียวกันครบสองภาค
        const terms = new Set(rows.map(row => matching.get(row.assessment_id).term));
        if (!terms.has(null) && !(terms.has("1") && terms.has("2"))) continue;
      }
      const grade = suggestedActivityGrade(rows.map(row => row.passed));
      if (grade != null) suggestions.set(cellKey(studentId, course.id), grade);
    }
  }
  return suggestions;
}

async function loadSystemResults(courses, sources, studentIds, form) {
  if (!sources.length || !studentIds.length) return new Map();
  const linked = new Set(sources.map(row => row.course_id));
  const scopes = groupBy(courses.filter(row => linked.has(row.id)), row =>
    JSON.stringify([row.grade_level, row.year, row.term]));
  const wanted = new Set(studentIds);
  const subjectIds = [...new Set(sources.map(row => row.subject_id))];
  const enrollments = getRows(await fetchAllRowsByIds(ids => sb.from("enrollments")
    .select("subject_id,student_id").in("subject_id", ids), subjectIds, ["subject_id", "student_id"]));
  const registered = new Set(enrollments.filter(row => wanted.has(row.student_id))
    .map(row => cellKey(row.student_id, row.subject_id)));
  const results = new Map();
  // โหลดตัวคิดเดิมทีละขอบเขต ลดคำขอพร้อมกันและเก็บเฉพาะผลของรุ่นนี้
  for (const key of scopes.keys()) {
    const [grade, year, term] = JSON.parse(key);
    const raw = await computeStudentSubjectResults(form === GENERAL_TRANSCRIPT ? { grade, year, term } :
      { grade, year, term, curriculumScope:form.curriculumScope });
    for (const [studentId, row] of raw) {
      if (!wanted.has(studentId)) continue;
      const entries = resultsBySubject(row.subjects);
      for (const [subjectId, entry] of entries) {
        const key = cellKey(studentId, subjectId);
        if (registered.has(key) || entry.external) results.set(key, entry);
      }
    }
  }
  return results;
}

export async function loadCohort(catalog, grade, year, { withNames = false, form = GENERAL_TRANSCRIPT } = {}) {
  const years = courseYears(grade, year);
  const resultYears = years.map(row => row.year);
  const resultGrades = years.map(row => row.grade);
  const students = await loadRoster(grade, year, withNames);
  const ids = students.map(row => row.id);
  const placements = getRows(await fetchAllRowsByIds(chunk => {
    const relevantYears = [...new Set([...resultYears, catalog.currentYear].filter(Boolean))];
    return sb.from("student_year_placements").select("id,student_id,year,grade_level")
      .in("student_id", chunk).in("year", relevantYears);
  }, ids));
  const currentPlacements = placements.filter(row => row.year === catalog.currentYear);
  const subjects = await loadSubjects(
    [...new Set([...resultYears, ...currentPlacements.map(row => row.year)])],
    [...new Set([...resultGrades, ...currentPlacements.map(row => row.grade_level)])]
  );
  const islamic = form === ISLAMIC_TRANSCRIPT;
  const subjectScope = row => scopeKey(row.grade_level, row.year);
  const isIslamic = row => catalog.curricula.get(row.curriculum_id)?.kind === ISLAMIC_TRANSCRIPT.code;
  const generalSubjectsByScope = groupBy(subjects.filter(row => !isIslamic(row)), subjectScope);
  const subjectsByScope = islamic ? groupBy(subjects.filter(isIslamic), subjectScope) : generalSubjectsByScope;
  const currentScopes = [...new Set(currentPlacements.map(subjectScope))];
  const subjectsForForm = (byScope, scope) => {
    const inScope = byScope.get(scopeKey(scope.grade, scope.year)) || [];
    if (inScope.length) return inScope;
    const current = currentScopes.flatMap(key => byScope.get(key) || []);
    return current.length ? current : byScope.get(scopeKey(grade, year)) || [];
  };
  const scope = { grade, year };
  const islamicSubjectsByScope = islamic ? subjectsByScope : groupBy(subjects.filter(isIslamic), subjectScope);
  const forms = formsForScope(catalog, [
    ...subjectsForForm(generalSubjectsByScope, scope),
    ...subjectsForForm(islamicSubjectsByScope, scope)
  ]);
  const supportedYears = new Set(years.filter(scope =>
    formsForScope(catalog, subjectsForForm(subjectsByScope, scope)).includes(form)
  ).map(scope => scope.year));

  const base = { form, students, years, forms, supportedYears, subjectsByScope, generalSubjectsByScope,
    placements:new Map(placements.map(row => [cellKey(row.student_id, row.year), row.grade_level])) };
  if (!forms.includes(form)) return base;
  const [courseResult, criteriaResult, onetResult, islamicTraits] = await Promise.all([
    fetchAllRows(() => sb.from("transcript_courses").select(courseColumns).eq("form", form.code)
      .in("year", resultYears).in("grade_level", resultGrades), ["seq", "id"]),
    sb.from("transcript_criteria").select("*").eq("form", form.code).eq("level", EXIT_LEVELS[grade].level).maybeSingle(),
    // O-NET ใช้คะแนนเดียวต่อเด็ก ชั้น และวิชา ตามคีย์ของตาราง
    fetchAllRowsByIds(chunk => {
      const query = sb.from("transcript_onet_scores").select("student_id,subject,score")
        .eq("grade_level", grade).in("student_id", chunk);
      return islamic ? query.in("subject", form.examSubjects) : query;
    }, ids, ["student_id", "subject"]),
    islamic && ["ป.6", "ม.3"].includes(grade) ? loadIslamicTraits(form, grade, ids) : null
  ]);
  if (criteriaResult.error) throw criteriaResult.error;
  const gradeForYear = new Map(years.map(row => [row.year, row.grade]));
  const courses = getRows(courseResult).filter(row => row.grade_level === gradeForYear.get(row.year));
  const courseIds = courses.map(row => row.id);
  const [sourceResult, gradeResult] = await Promise.all([
    fetchAllRowsByIds(chunk => sb.from("transcript_course_sources").select("course_id,subject_id,hours")
      .eq("form", form.code).in("course_id", chunk), courseIds, ["course_id", "subject_id"]),
    fetchAllRowsByIds(chunk => sb.from("transcript_course_grades")
      .select("id,student_id,course_id,grade,source_note,updated_by,updated_at,course:transcript_courses!inner(form)")
      .eq("course.form", form.code).in("student_id", chunk)
      .gte("course.year", resultYears[0]).lte("course.year", year), ids)
  ]);
  const sources = getRows(sourceResult);
  const scopedCourses = new Set(courseIds);
  const grades = getRows(gradeResult).filter(row => scopedCourses.has(row.course_id));
  const writers = [...new Set(grades.map(row => row.updated_by).filter(Boolean))];
  const [authorResult, activity, system] = await Promise.all([
    fetchAllRowsByIds(chunk => sb.from("profiles").select("id,name").in("id", chunk), writers),
    islamic ? new Map() : loadActivitySuggestions(courses, ids, base.placements),
    loadSystemResults(courses, sources, ids, form)
  ]);
  return { ...base, islamicTraits, coursesByYear:groupBy(courses, row => row.year), courseById:byId(courses),
    cellCache:new Map(),
    gradesByCell:new Map(grades.map(row => [cellKey(row.student_id, row.course_id), row])),
    onetByCell:new Map(getRows(onetResult).filter(row => form.examSubjects.includes(row.subject)).map(row => [cellKey(row.student_id, row.subject), row.score])),
    authors:byId(getRows(authorResult)), sources:groupBy(sources, row => row.course_id),
    activity, system, criteria:criteriaResult.data };
}

async function loadIslamicTraits(form, grade, ids) {
  const items = getRows(await fetchAllRows(() => sb.from("transcript_traits").select("id,seq,name")
    .eq("form", form.code).eq("active", true), ["seq", "id"]));
  const levels = getRows(await fetchAllRowsByIds(chunk => sb.from("transcript_trait_results")
    .select("student_id,trait_id,level").eq("exit_grade", grade)
    .in("student_id", chunk).in("trait_id", items.map(item => item.id)), items.length ? ids : [], ["student_id", "trait_id"]));
  return { items, levels:new Map(levels.map(row => [cellKey(row.student_id, row.trait_id), row.level])) };
}

export async function writeIslamicTraits(grade, changes, remove = false) {
  const table = sb.from("transcript_trait_results");
  const query = remove
    ? table.delete().eq("exit_grade", grade).or(changes.map(({ student_id, trait_id }) =>
      `and(student_id.eq.${student_id},trait_id.eq.${trait_id})`).join(","))
    : table.upsert(changes.map(row => ({ ...row, exit_grade:grade })), { onConflict:"student_id,trait_id,exit_grade" });
  return getRows(await query.select("student_id,trait_id,level"));
}

export function getCohortCell(model, studentId, course) {
  if (!model.supportedYears.has(course.year)) {
    return { mode:"blocked", grade:null, ready:false, reason:"ชั้นนี้ยังไม่ได้เปิดใช้ " + model.form.label };
  }
  const key = cellKey(studentId, course.id);
  if (model.cellCache.has(key)) return model.cellCache.get(key);
  const sources = model.sources.get(course.id) || [];
  const results = new Map(sources.map(row => [row.subject_id, model.system.get(cellKey(studentId, row.subject_id))])
    .filter(([, result]) => result));
  const system = linkedResult(sources, results);
  const cell = resolveGrade(system, model.gradesByCell.get(key), model.placements.get(cellKey(studentId, course.year)), course);
  model.cellCache.set(key, cell);
  return cell;
}
